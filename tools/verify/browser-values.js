#!/usr/bin/env node
// Opens the explorer in headless Chromium, jumps to a coordinate file and prints the values
// the page computed at the given pixels (compare with truth.js / kernel.js).
//
//   node tools/verify/browser-values.js <coords> --points x,y [x,y ...]
//        [--auto-iter] [--iters V] [--quality exact|std|lite] [--no-wasm] [--size 800x560] [--shot out.png] [--page file]
//
//   --auto-iter   keep the automatic iteration limit on (default off, so the depth rule is used)
//   --iters V     the iteration multiplier slider (-1 .. 3, i.e. x0.5 .. x8)
//   --no-wasm     compute with the JavaScript kernels (the page's WebAssembly checkbox off)
//   --shot F      save a screenshot with the panels hidden
// Julia coordinate files (first line "julia") work here too.
'use strict';
const fs = require('fs');
const { parseArgs, parsePoints } = require('./lib/common');
const B = require('./lib/browser');

(async () => {
  const a = parseArgs(process.argv.slice(2), ['auto-iter', 'no-wasm']);
  if (!a._[0] || !a.points) { console.error('usage: browser-values.js <coords> --points x,y [x,y ...] [options]'); process.exit(2); }
  const pts = parsePoints([a.points, ...a._.slice(1)]);
  const [width, height] = (a.size || '800x560').split('x').map(Number);
  const { chromium } = B.loadPlaywright();
  const file = B.preparePage(a.page);
  const browser = await chromium.launch();
  const page = await B.openPage(browser, file, { width, height, quality: a.quality || 'exact' });
  await B.setCheckbox(page, 'autoIter', !!a['auto-iter']);
  if (a.iters !== undefined) await B.setRange(page, 'iters', a.iters);
  if (a['no-wasm']) await B.setCheckbox(page, 'useWasm', false);
  const t0 = Date.now();
  await B.goToCoords(page, fs.readFileSync(a._[0], 'utf8'));
  const done = await B.waitDone(page);
  const h = await B.hud(page);
  console.log(`${done ? 'done' : 'TIMEOUT'} in ${((Date.now() - t0) / 1000).toFixed(1)} s | ${h.zoom} | ${h.engine} | iterations ${h.iter} | ${h.status}`);
  const v = await page.evaluate((p) => p.map(([x, y]) => window.__getv(x, y)), pts);
  pts.forEach(([x, y], i) => console.log(`${x},${y} ${v[i] === -1 ? 'no escape' : v[i].toFixed(3)}`));
  if (a.shot) {
    await page.addStyleTag({ content: '#panel,#hud,aside{display:none!important}' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: a.shot });
    console.log(`wrote ${a.shot}`);
  }
  if (page.errors.length) console.log('page errors:\n' + page.errors.join('\n'));
  await browser.close();
})();
