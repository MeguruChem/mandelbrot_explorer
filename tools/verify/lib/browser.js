// Helpers for driving the explorer page in headless Chromium (Playwright).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULT_PAGE } = require('./common');

function loadPlaywright() {
  try { return require('playwright'); } catch (e) {
    console.error('Playwright is needed for the browser tools:\n  npm install --no-save playwright\n  npx playwright install chromium');
    process.exit(2);
  }
}

// Copy of the page with hooks to read the computed values: window.__getv(x, y) returns the
// smooth escape value of pixel (x, y) (-1 no escape), window.__vals() the whole value buffer,
// window.__measure() the colour density the page would pick for the picture (automatic density).
// Written to a temporary directory. Works for the Mandelbrot and the Burning Ship explorer;
// other pages (hook: false) are copied unchanged.
// Subdirectories next to the page (help/ images) are linked into the temporary directory, from
// assetsFrom when given (a page extracted from git sits alone in its own temporary directory).
function preparePage(src = DEFAULT_PAGE, name = 'page', { hook = true, assetsFrom = path.dirname(src) } = {}) {
  let html = fs.readFileSync(src, 'utf8');
  const anchor = '  let vals = new Float32Array(1);';
  if (hook) {
    if (!html.includes(anchor)) throw new Error(`${src}: value buffer not found (the page changed; update lib/browser.js)`);
    html = html.replace(anchor, anchor + '\n  window.__getv = (x, y) => vals[y * W + x];\n  window.__vals = () => vals;\n  window.__measure = () => measurePicture();');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-verify-'));
  for (const e of fs.readdirSync(assetsFrom, { withFileTypes: true })) {
    if (fs.statSync(path.join(assetsFrom, e.name)).isDirectory()) fs.symlinkSync(path.join(assetsFrom, e.name), path.join(dir, e.name));
  }
  const file = path.join(dir, name + '.html');
  fs.writeFileSync(file, html);
  return file;
}

// Open the page with stored settings: quality 'exact' (no interpolation), 'std' or 'lite'
// (null = the page's own default for this machine); power saving off. prefix is the page's
// localStorage prefix ('mb' explorer, 'bs' Burning Ship, 'bulb' Mandelbulb).
async function openPage(browser, file, { width = 800, height = 560, quality = 'exact', settings = {}, prefix = 'mb', reducedMotion } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, ...(reducedMotion ? { reducedMotion } : {}) });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  await page.addInitScript((s) => { try { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); } catch (e) {} },
    { ...(quality ? { [prefix + '.quality']: quality } : {}), [prefix + '.power']: '0', ...settings });
  await page.goto('file://' + file);
  await page.waitForTimeout(1000);
  return page;
}

async function setCheckbox(page, id, on) {
  await page.$eval('#' + id, (el, v) => { if (el.checked !== v) { el.checked = v; el.dispatchEvent(new Event('change')); } }, on);
}
async function setRange(page, id, value) {
  await page.$eval('#' + id, (el, v) => { el.value = String(v); el.dispatchEvent(new Event('input')); }, value);
}
// Paste coordinates (the text of a coordinate file) into the coordinate box and jump there.
async function goToCoords(page, text) {
  await page.$eval('#tab-dest', (el) => el.click());
  await page.$eval('#coordIn', (el, v) => { el.value = v; }, text);
  await page.$eval('#goCoord', (el) => el.click());
}
// Wait until the status line reports a finished picture (完了).
async function waitDone(page, timeoutMs = 600000) {
  await page.waitForTimeout(400);
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(200);
    if ((await page.textContent('#status')).includes('完了')) return true;
  }
  return false;
}
async function hud(page) {
  const t = async (id) => ((await page.textContent('#' + id).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { zoom: await t('zoomOut'), engine: await t('engHud'), iter: await t('iterOut'), status: await t('status'), note: await t('diveNote') };
}
// The whole value buffer as raw 32-bit words (bitwise comparison, NaN included).
async function valueBits(page) {
  return page.evaluate(() => Array.from(new Uint32Array(window.__vals().slice().buffer)));
}
// Canvas pixels once the colouring has settled: the page eases the colour density towards its
// target over many frames, so wait until two reads 300 ms apart agree. With the automatic colour
// density on, where the easing stops depends on timing: turn it off for exact comparisons.
async function settledPixels(page, timeoutMs = 20000) {
  let prev = await canvasPixels(page);
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(300);
    const cur = await canvasPixels(page);
    if (cur.length === prev.length && cur.every((v, i) => v === prev[i])) return cur;
    prev = cur;
  }
  return prev;
}
async function canvasPixels(page) {
  return page.evaluate(() => { const c = document.getElementById('view'); return Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data); });
}

module.exports = { loadPlaywright, preparePage, openPage, setCheckbox, setRange, goToCoords, waitDone, hud, canvasPixels, valueBits, settledPixels };
