#!/usr/bin/env node
// Compares the rendered pictures of two versions of the page pixel by pixel (exact quality,
// automatic iteration limit off), e.g. the working copy against the last commit.
//
//   node tools/verify/regress.js [--old <git rev or file>] [--new <file>] [coords files ...]
//
//   --old   a git revision (its mandelbrot/index.html) or an HTML file; default HEAD
//   --new   an HTML file; default the working copy's mandelbrot/index.html
//   coords  default: coords/seahorse-1e6.txt (double) and coords/spiral-1e40.txt (perturbation)
// Expected: 0 differing pixels in double; perturbation + BLA can differ in a few dozen pixels
// between runs, because the order in which workers build the BLA tables varies.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT, DEFAULT_PAGE, parseArgs } = require('./lib/common');
const B = require('./lib/browser');

(async () => {
  const a = parseArgs(process.argv.slice(2));
  const oldSpec = a.old || 'HEAD';
  let oldSrc = oldSpec;
  if (!fs.existsSync(oldSpec)) {
    oldSrc = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mb-old-')), 'index.html');
    fs.writeFileSync(oldSrc, execFileSync('git', ['show', `${oldSpec}:mandelbrot/index.html`], { cwd: ROOT, maxBuffer: 1 << 28 }));
  }
  const files = { old: B.preparePage(oldSrc, 'old'), new: B.preparePage(a.new || DEFAULT_PAGE, 'new') };
  const coords = a._.length ? a._ : ['seahorse-1e6.txt', 'spiral-1e40.txt'].map((f) => path.join(__dirname, 'coords', f));
  const { chromium } = B.loadPlaywright();
  const browser = await chromium.launch();
  const run = async (file, text) => {
    const page = await B.openPage(browser, file);
    await B.setCheckbox(page, 'autoIter', false);
    await B.goToCoords(page, text);
    await B.waitDone(page);
    const px = await B.canvasPixels(page), h = await B.hud(page), errors = page.errors;
    await page.close();
    return { px, h, errors };
  };
  let bad = false;
  for (const c of coords) {
    const text = fs.readFileSync(c, 'utf8');
    const o = await run(files.old, text), n = await run(files.new, text);
    let diff = 0;
    for (let i = 0; i < o.px.length; i += 4) if (o.px[i] !== n.px[i] || o.px[i + 1] !== n.px[i + 1] || o.px[i + 2] !== n.px[i + 2]) diff++;
    console.log(`${path.basename(c)}: ${diff} of ${o.px.length / 4} pixels differ`);
    console.log(`  old (${oldSpec}): ${o.h.status} | ${o.h.engine}`);
    console.log(`  new: ${n.h.status} | ${n.h.engine}`);
    for (const e of [...o.errors.map((x) => 'old: ' + x), ...n.errors.map((x) => 'new: ' + x)]) { console.log('  ERROR ' + e); bad = true; }
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
