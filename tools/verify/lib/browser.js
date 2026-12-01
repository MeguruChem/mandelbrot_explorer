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

// Copy of the page with a hook to read the computed values: window.__getv(x, y) returns the
// smooth escape value of pixel (x, y) (-1 no escape). Written to a temporary directory.
function preparePage(src = DEFAULT_PAGE, name = 'page') {
  let html = fs.readFileSync(src, 'utf8');
  const anchor = '  let vals = new Float32Array(1);';
  if (!html.includes(anchor)) throw new Error(`${src}: value buffer not found (the page changed; update lib/browser.js)`);
  html = html.replace(anchor, anchor + '\n  window.__getv = (x, y) => vals[y * W + x];');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-verify-'));
  const file = path.join(dir, name + '.html');
  fs.writeFileSync(file, html);
  return file;
}

// Open the page with stored settings: quality 'exact' (no interpolation), 'std' or 'lite'
// (null = the page's own default for this machine); power saving off.
async function openPage(browser, file, { width = 800, height = 560, quality = 'exact', settings = {} } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  await page.addInitScript((s) => { try { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); } catch (e) {} },
    { ...(quality ? { 'mb.quality': quality } : {}), 'mb.power': '0', ...settings });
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
async function canvasPixels(page) {
  return page.evaluate(() => { const c = document.getElementById('view'); return Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data); });
}

module.exports = { loadPlaywright, preparePage, openPage, setCheckbox, setRange, goToCoords, waitDone, hud, canvasPixels };
