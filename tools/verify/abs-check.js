#!/usr/bin/env node
// Checks the Burning Ship explorer (burningship/index.html) against exact arithmetic: runs the
// page's own reference-orbit worker and pixel worker (perturbation, JS and WASM) on a grid of
// pixels and compares them with z iterated directly in BigInt fixed point (no approximation).
//
//   node tools/verify/abs-check.js <coords> [--size 40x28] [--max-iter N] [--pixels N] [--no-bla] [--page file]
//
//   coords   a file as the page's 「現在地を書き出す」 writes it: kind (ship / celtic / buffalo),
//            real part, imaginary part, zoom (e.g. 1.0e+118)
//
// The Burning Ship family has regions where a pixel's value changes completely when c moves by a
// tiny fraction of the pixel (the speckled areas): there no method gives a meaningful value, and
// different correct computations disagree. A pixel is compared only when its exact value at c and at
// c + 1e-6 pixel (--shift) agree to 1e-3 ("stable"); the others are counted as sub-pixel noise.
// With BLA, values may differ within about 1e-5 pixel of the boundary (its relative error 2^-24
// of the deviation acts like moving c by that much): use --shift 1e-4 to leave those out.
// Expected: perturbation = exact to about 1e-11 on every stable pixel; JS = WASM on every pixel.
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, parseArgs, log10Of } = require('./lib/common');

const a = parseArgs(process.argv.slice(2), ['no-bla']);
if (!a._[0]) { console.error('usage: abs-check.js <coords> [--size 40x28] [--max-iter N] [--pixels N]'); process.exit(2); }
const lines = fs.readFileSync(a._[0], 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const KINDS = ['ship', 'celtic', 'buffalo'];
const kind = KINDS.indexOf(lines[0]);
if (kind < 0) throw new Error(`${a._[0]}: the first line must be ship, celtic or buffalo`);
const [re, im, zoom] = lines.slice(1);
const L = log10Of(zoom);
const [W, H] = (a.size || '40x28').split('x').map(Number);
const maxIter = +(a['max-iter'] || 30000), npx = +(a.pixels || 40), shift = +(a.shift || 1e-6);
const P = Math.ceil(L * 3.33) + 300, s = 3 / (H * Math.pow(10, L)), flip = kind === 1 ? 1 : -1;

// the page's workers
const html = fs.readFileSync(a.page || path.join(ROOT, 'burningship', 'index.html'), 'utf8');
const wsrc = /const workerSrc = `([\s\S]*?)`;\n/.exec(html)[1], rsrc = /const refSrc = `([\s\S]*?)`;\n/.exec(html)[1];
const atob = (x) => Buffer.from(x, 'base64').toString('binary');
let wout = null, rout = null;
const won = new Function('postMessage', 'atob', 'let onmessage;\n' + wsrc + '\nreturn onmessage;')((m) => { wout = m; }, atob);
const ron = new Function('postMessage', 'let onmessage;\n' + rsrc + '\nreturn onmessage;')((m) => { if (m.Z) rout = m; });

// BigInt fixed point
function decToFixed(str, p) {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(str.trim());
  const digits = (m[2] || '') + (m[3] || ''), e10 = (m[4] ? parseInt(m[4], 10) : 0) - (m[3] || '').length;
  let v = BigInt(digits || '0') << BigInt(p);
  if (e10 >= 0) v *= 10n ** BigInt(e10); else v /= 10n ** BigInt(-e10);
  return m[1] === '-' ? -v : v;
}
function dblToFixed(d) {
  if (d === 0) return 0n;
  const e = Math.floor(Math.log2(Math.abs(d))) - 52, m = BigInt(Math.round(d / Math.pow(2, e))), sh = e + P;
  return sh >= 0 ? m << BigInt(sh) : m >> BigInt(-sh);
}
const pow2 = (e) => Math.pow(2, Math.trunc(e / 2)) * Math.pow(2, e - Math.trunc(e / 2));
function toD(v) { if (v === 0n) return 0; const neg = v < 0n, b = (neg ? -v : v).toString(2).length, sh = Math.max(0, b - 60); return (neg ? -1 : 1) * Number((neg ? -v : v) >> BigInt(sh)) * pow2(sh - P); }
function exact(ca, cb) {
  const Pb = BigInt(P), ax = (v) => (v < 0n ? -v : v);
  let zx = 0n, zy = 0n;
  for (let n = 0; n < maxIter; n++) {
    const x2 = (zx * zx) >> Pb, y2 = (zy * zy) >> Pb, xy = (zx * zy) >> Pb, r = x2 - y2;
    if (kind === 0) { zx = r + ca; zy = 2n * ax(xy) + cb; } else if (kind === 1) { zx = ax(r) + ca; zy = 2n * xy + cb; } else { zx = ax(r) + ca; zy = 2n * ax(xy) + cb; }
    const X = toD(zx), Y = toD(zy), mag = X * X + Y * Y;
    if (mag > 1e6) { const v = n + 1 - Math.log(Math.log(mag) * 0.5 / Math.LN2) / Math.LN2; return Math.fround(v > 0 ? v : 0); }
  }
  return -1;
}

const cx = decToFixed(re, P), cy = decToFixed(im, P);
let t0 = Date.now();
ron({ data: { id: 1, x: cx.toString(), y: cy.toString(), P, maxIter: Math.ceil(maxIter * 1.5), kind } });
console.log(`${KINDS[kind]} at 1e${L.toFixed(2)}: reference ${rout.len - 1} iterations${rout.escaped ? ' (escaped)' : ''}, ${P} bit, ${Date.now() - t0} ms`);
won({ data: { type: 'orbit', slot: 'main', id: 1, Z: rout.Z, len: rout.len } });
const frame = (wasm) => {
  const v = new Float32Array(W * H);
  for (let y0 = 0; y0 < H; y0 += 16) {
    won({ data: { gen: 1, kind, julia: false, flip: flip < 0, pert: true, refId: 1, ox: 0, oy: 0, scale: s, maxIter, W, H, y0, y1: Math.min(H, y0 + 16), grid: 1, wasm, simd: false,
      bla: !a['no-bla'], cmax: Math.hypot(W / 2 * s, H / 2 * s) } });
    v.set(wout.buf, y0 * W);
    v.iters = (v.iters || 0) + wout.iters; v.skipped = (v.skipped || 0) + wout.skipped; v.bla = wout.bla;
  }
  return v;
};
t0 = Date.now(); const js = frame(false); const tj = Date.now() - t0;
t0 = Date.now(); const wa = frame(true); const tw = Date.now() - t0;
let jw = 0; for (let i = 0; i < js.length; i++) if (js[i] !== wa[i]) jw++;
console.log(`page kernels: JS ${tj} ms, WASM ${tw} ms; JS vs WASM: ${jw} of ${js.length} pixels differ; ` +
  (a['no-bla'] ? 'BLA off' : wa.bla ? `BLA skipped ${(wa.skipped / wa.iters * 100).toFixed(1)}% of the iterations` : 'BLA not used (under 10% skippable for this reference)'));

let stable = 0, noise = 0, worst = 0, bad = 0, glitch = 0;
for (let j = 0; j < npx; j++) {
  const x = (j * 7 + 3) % W, y = (j * 5 + 2) % H, i = y * W + x;
  const da = (x + 0.5 - W / 2) * s, db = -flip * (y + 0.5 - H / 2) * s;
  const t = exact(cx + dblToFixed(da), cy + dblToFixed(db));
  const t2 = exact(cx + dblToFixed(da + shift * s), cy + dblToFixed(db + shift * s));
  if (Math.abs(t - t2) > 1e-3) { noise++; continue; }
  if (wa[i] === -2) { glitch++; continue; }
  const d = wa[i] < 0 || t < 0 ? (wa[i] === t ? 0 : Infinity) : Math.abs(wa[i] - t);
  stable++; worst = Math.max(worst, d); if (d > 1e-3) { bad++; console.log(`  pixel ${x},${y}: page ${wa[i] === -1 ? 'no escape' : wa[i].toFixed(4)}, exact ${t === -1 ? 'no escape' : t.toFixed(4)}`); }
}
console.log(`exact comparison: ${stable} stable pixels, ${noise} sub-pixel noise${glitch ? `, ${glitch} reference ran out` : ''}; max |page - exact| ${worst.toExponential(2)}, > 1e-3: ${bad}`);
