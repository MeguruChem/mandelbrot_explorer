#!/usr/bin/env node
// Runs one of the famous-point dives in headless Chromium and logs its progress until it
// arrives: zoom, engine, iteration limit and status every --every seconds, screenshots at
// chosen depths, and any page errors.
//
//   node tools/verify/browser-dive.js <name or index> [--speed V] [--every S] [--shots L1,L2,...]
//        [--out-dir dir] [--max-minutes M] [--quality exact|std|lite] [--page file]
//
//   name     part of the dive's name as shown on its button (e.g. ミニジュリア), or its index
//   --speed  the zoom speed slider (0.3 .. 5; per second x2^V; the page's default is 1.2)
//   --shots  log10 depths at which to save dive_<L>.png (panels hidden), plus dive_end.png
// Example: the 1e687 dive takes about 30 min at the default speed and 8 min at --speed 5.
'use strict';
const path = require('path');
const { parseArgs } = require('./lib/common');
const B = require('./lib/browser');

(async () => {
  const a = parseArgs(process.argv.slice(2));
  if (a._[0] === undefined) { console.error('usage: browser-dive.js <name or index> [options]'); process.exit(2); }
  const every = +(a.every || 10), maxMin = +(a['max-minutes'] || 60), outDir = a['out-dir'] || '.';
  const shots = (a.shots || '').split(',').filter(Boolean).map(Number).sort((p, q) => p - q);
  const { chromium } = B.loadPlaywright();
  const browser = await chromium.launch();
  const page = await B.openPage(browser, B.preparePage(a.page), { quality: a.quality || null });
  if (a.speed !== undefined) await B.setRange(page, 'speed', a.speed);
  await page.$eval('#tab-dest', (el) => el.click());
  const names = await page.$$eval('.dive b', (bs) => bs.map((b) => b.textContent));
  const key = a._[0];
  const idx = /^\d+$/.test(key) ? +key : names.findIndex((n) => n.includes(key));
  if (!(idx >= 0 && idx < names.length)) { console.error('dives: ' + names.map((n, i) => `${i}: ${n}`).join(', ')); process.exit(2); }
  console.log(`dive ${idx}: ${names[idx]}`);
  await page.$$eval('.dive', (bs, i) => bs[i].click(), idx);
  const t0 = Date.now();
  let hidden = false, si = 0;
  const shot = async (name) => {
    if (!hidden) { await page.addStyleTag({ content: '#panel,#hud,aside{display:none!important}' }); hidden = true; }
    await page.screenshot({ path: path.join(outDir, name) });
  };
  for (;;) {
    await page.waitForTimeout(every * 1000);
    const h = await B.hud(page);
    const m = /×([\d.]+)\s*×\s*10\s*(\d+)/.exec(h.zoom);
    const L = m ? Math.log10(+m[1]) + +m[2] : 0;
    console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s | ${h.zoom} | ${h.engine} | iterations ${h.iter} | ${h.status}` + (page.errors.length ? ' | ERRORS: ' + page.errors.join('; ') : ''));
    while (si < shots.length && L >= shots[si]) { await shot(`dive_${shots[si]}.png`); si++; }
    if (h.note.includes('到着しました')) { console.log('arrived: ' + h.note); break; }
    if (Date.now() - t0 > maxMin * 60000) { console.log('stopped: time limit'); break; }
  }
  await B.waitDone(page, 120000);
  await shot('dive_end.png');
  const h = await B.hud(page);
  console.log(`final: ${h.zoom} | iterations ${h.iter} | ${h.status}` + (page.errors.length ? '\npage errors:\n' + page.errors.join('\n') : ''));
  await browser.close();
})();
