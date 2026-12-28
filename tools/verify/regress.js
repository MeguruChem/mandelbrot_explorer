#!/usr/bin/env node
// Compares what two versions of the pages render, e.g. the working copy against the last commit.
// Meant for refactoring: a change that should not alter the pictures must pass with 0 differences.
//
//   node tools/verify/regress.js [--page mb|bs|bulb|all] [--old <git rev or dir>] [--new <dir>] [coords files ...]
//
//   --page  which page: mb = Mandelbrot explorer (default), bs = Burning Ship explorer,
//           bulb = Mandelbulb, all = the three in turn (default coordinates only)
//   --old   a git revision or a directory holding the pages (mandelbrot/index.html, ...); default HEAD
//   --new   a directory holding the pages; default the working copy
//   coords  coordinate files (default: the page's set below)
//   --no-ui skip the interface screenshots of the explorers; --ui-only: only those
//
// Explorers (mb, bs): exact quality, automatic iteration limit off. Compares the value buffer bit
// by bit (the smooth escape value of every pixel), the colour density the page measures from the
// picture, and the canvas. The automatic colour density is off for the run (its easing towards the
// measured value stops at a timing-dependent point), so the canvas uses the fixed default density.
// Their interface (panel tabs, help; wide and narrow screens) is compared as screenshots.
// Mandelbulb: reduced motion (no auto-rotation), a few fixed views, compares screenshots.
//
// When a picture differs, the old version is rendered a second time: perturbation + BLA can
// differ in a few pixels between runs of the same page (the workers build the BLA tables in a
// varying order), and that run-to-run noise is printed next to the difference.
// Exit status 1 when a difference exceeds the noise or a page reports an error.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT, parseArgs } = require('./lib/common');
const B = require('./lib/browser');

const C = (f) => path.join(__dirname, 'coords', f);
// Look of the explorers' interface (panel tabs, help), on a wide and a narrow (phone) screen.
// The canvas is hidden and the status line (it shows the render time) masked.
const tab = (id) => async (pg) => { await pg.click('#' + id); };
const UI_VIEWS = [
  ['wide: 探索', { width: 1280, height: 800 }, async () => {}],
  ['wide: 行き先', { width: 1280, height: 800 }, tab('tab-dest')],
  ['wide: 計算', { width: 1280, height: 800 }, tab('tab-calc')],
  ['wide: help 使い方', { width: 1280, height: 800 }, tab('helpBtn')],
  ['wide: help しくみ', { width: 1280, height: 800 }, async (pg) => { await pg.click('#helpBtn'); await pg.click('#ht-how'); }],
  ['narrow: panel closed', { width: 400, height: 820 }, async () => {}],
  ['narrow: 探索', { width: 400, height: 820 }, tab('toggle')],
  ['narrow: 表示', { width: 400, height: 820 }, async (pg) => { await pg.click('#toggle'); await pg.click('#tab-look'); }],
  ['narrow: 行き先', { width: 400, height: 820 }, async (pg) => { await pg.click('#toggle'); await pg.click('#tab-dest'); }],
  ['narrow: help', { width: 400, height: 820 }, tab('helpBtn')],
];
const PAGES = {
  mb: {
    file: 'mandelbrot/index.html', prefix: 'mb',
    // double, perturbation + BLA, extended exponent (two), Julia set in extended exponent, periodic reference
    coords: ['seahorse-1e6.txt', 'spiral-1e40.txt', 'user-disk-4.556e334.txt', 'c-i-1e400.txt', 'julia-c-i-1e400.txt', 'nucleus-p2288.txt'].map(C),
  },
  bs: {
    file: 'burningship/index.html', prefix: 'bs',
    coords: ['abs-ship-p40.txt', 'abs-ship-p230.txt', 'abs-celtic-p100.txt', 'abs-buffalo-p100.txt'].map(C),
  },
  bulb: {
    file: 'mandelbulb/index.html', prefix: 'bulb',
    // views: [name, steps before the screenshot]
    views: [
      ['default', async () => {}],
      ['julia', async (pg) => { await pg.click('#kindJulia'); }],
      ['power 3, palette 3, high quality', async (pg) => {
        await B.setRange(pg, 'power', 3);
        await pg.selectOption('#palette', { index: 2 });
        await pg.selectOption('#quality', 'high');
      }],
    ],
  },
};

const a = parseArgs(process.argv.slice(2), ['no-ui', 'ui-only']);
const which = a.page || 'mb';
const keys = which === 'all' ? Object.keys(PAGES) : [which];
if (!keys.every((k) => PAGES[k])) { console.error(`unknown --page ${which}`); process.exit(2); }
if (which === 'all' && a._.length) { console.error('coordinate files need a single --page'); process.exit(2); }
const oldSpec = a.old || 'HEAD';

// path of a page in the old version (a directory, or extracted from git)
function oldPage(rel) {
  if (fs.existsSync(oldSpec) && fs.statSync(oldSpec).isDirectory()) return path.join(oldSpec, rel);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mb-old-')), path.basename(rel));
  fs.writeFileSync(f, execFileSync('git', ['show', `${oldSpec}:${rel}`], { cwd: ROOT, maxBuffer: 1 << 28 }));
  return f;
}
const newPage = (rel) => path.join(a.new || ROOT, rel);
const countDiff = (x, y, step) => {
  if (x.length !== y.length) return Infinity;
  let d = 0;
  for (let i = 0; i < x.length; i += step) for (let j = 0; j < Math.min(step, 3); j++) if (x[i + j] !== y[i + j]) { d++; break; }
  return d;
};

(async () => {
  const { chromium } = B.loadPlaywright();
  const browser = await chromium.launch();
  let bad = false;
  const report = (name, n, total, noise, errors) => {
    const extra = n > 0 && noise !== undefined ? ` (old vs old: ${noise})` : '';
    console.log(`  ${name}: ${n} of ${total} differ${extra}`);
    if (n > 0 && !(noise >= n)) bad = true;
  };
  const diffPng = async (p, q) => {
    if (p.equals(q)) return 0;
    const page = await browser.newPage();
    const n = await page.evaluate(async ([x, y]) => {
      const load = async (b64) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); return im; };
      const px = (im) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height).data; };
      const A = px(await load(x)), Bb = px(await load(y));
      if (A.length !== Bb.length) return -1;
      let d = 0; for (let i = 0; i < A.length; i += 4) if (A[i] !== Bb[i] || A[i + 1] !== Bb[i + 1] || A[i + 2] !== Bb[i + 2]) d++;
      return d;
    }, [p.toString('base64'), q.toString('base64')]);
    await page.close();
    return n < 0 ? Infinity : n;
  };
  // fonts and MathJax come from CDNs that may be unreachable (sandbox): not an error of the page
  const external = /ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED|ERR_PROXY/;
  const showErrors = (tag, errs) => { for (const e of errs.filter((x) => !external.test(x))) { console.log(`  ERROR ${tag}: ${e}`); bad = true; } };

  for (const key of keys) {
    const P = PAGES[key];
    console.log(`== ${P.file}  (old ${oldSpec}, new ${a.new || 'working copy'})`);
    if (key === 'bulb') {
      const files = { old: B.preparePage(oldPage(P.file), 'old', { hook: false, assetsFrom: path.dirname(newPage(P.file)) }), new: B.preparePage(newPage(P.file), 'new', { hook: false }) };
      const shot = async (file, steps) => {
        const page = await B.openPage(browser, file, { prefix: P.prefix, quality: 'mid', reducedMotion: 'reduce' });
        await steps(page);
        await page.waitForTimeout(1500);
        const png = await page.locator('#gl').screenshot();
        const errors = page.errors;
        await page.close();
        return { png, errors };
      };
      for (const [name, steps] of P.views) {
        const o = await shot(files.old, steps), n = await shot(files.new, steps);
        const d = await diffPng(o.png, n.png);
        const noise = d > 0 ? await diffPng(o.png, (await shot(files.old, steps)).png) : undefined;
        console.log(`${name}`);
        report('screenshot pixels', d, '?', noise);
        showErrors('old', o.errors); showErrors('new', n.errors);
      }
      continue;
    }
    const files = { old: B.preparePage(oldPage(P.file), 'old', { assetsFrom: path.dirname(newPage(P.file)) }), new: B.preparePage(newPage(P.file), 'new') };
    const run = async (file, text) => {
      const page = await B.openPage(browser, file, { prefix: P.prefix, settings: { [P.prefix + '.autoDens']: '0' } });
      await B.setCheckbox(page, 'autoIter', false);
      await B.goToCoords(page, text);
      const done = await B.waitDone(page);
      const bits = await B.valueBits(page), dens = await page.evaluate(() => window.__measure());
      const px = await B.settledPixels(page), h = await B.hud(page), errors = page.errors;
      if (!done) errors.push('picture not finished in time');
      await page.close();
      return { bits, dens, px, h, errors };
    };
    for (const c of (a['ui-only'] ? [] : a._.length ? a._ : P.coords)) {
      const text = fs.readFileSync(c, 'utf8');
      const o = await run(files.old, text), n = await run(files.new, text);
      const dv = countDiff(o.bits, n.bits, 1), dp = countDiff(o.px, n.px, 4);
      let again;
      if (dv > 0 || dp > 0) again = await run(files.old, text);
      console.log(`${path.basename(c)}`);
      console.log(`  old: ${o.h.status} | ${o.h.engine} | ${o.h.iter}`);
      console.log(`  new: ${n.h.status} | ${n.h.engine} | ${n.h.iter}`);
      report('values', dv, o.bits.length, again && countDiff(o.bits, again.bits, 1));
      console.log(`  measured density: old ${o.dens}, new ${n.dens}`);
      if (o.dens !== n.dens) bad = true;
      report('canvas pixels', dp, o.px.length / 4, again && countDiff(o.px, again.px, 4));
      showErrors('old', o.errors); showErrors('new', n.errors);
    }
    if (a['no-ui']) continue;
    const ui = async (file, size, steps) => {
      const page = await B.openPage(browser, file, { prefix: P.prefix, ...size, settings: { [P.prefix + '.autoDens']: '0' } });
      await B.waitDone(page);
      await steps(page);
      await page.waitForTimeout(800);
      // hide the canvas (a mask would paint over everything above it) and mask the status line;
      // no backdrop blur (with nothing behind the panels it only adds run-to-run noise)
      await page.addStyleTag({ content: '#view { visibility: hidden !important; } * { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }' });
      const png = await page.screenshot({ mask: [page.locator('#status')], animations: 'disabled' });
      const errors = page.errors;
      await page.close();
      return { png, errors };
    };
    for (const [name, size, steps] of UI_VIEWS) {
      const o = await ui(files.old, size, steps), n = await ui(files.new, size, steps);
      const d = await diffPng(o.png, n.png);
      const noise = d > 0 ? await diffPng(o.png, (await ui(files.old, size, steps)).png) : undefined;
      console.log(`UI ${name}`);
      report('screenshot pixels', d, size.width * size.height, noise);
      showErrors('old', o.errors); showErrors('new', n.errors);
    }
  }
  await browser.close();
  console.log(bad ? 'RESULT: differences or errors' : 'RESULT: identical');
  process.exit(bad ? 1 : 0);
})();
