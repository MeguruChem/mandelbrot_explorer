#!/usr/bin/env node
// Finds the minibrot (hyperbolic component) nearest to a view and its depth: how the
// coordinates of the deep minibrot dives were obtained.
//
//   node tools/verify/minibrot.js <coords> [--period P] [--bits B] [--out file] [--max-iter N]
//
// 1. Without --period: candidate periods are the iterations where the centre's orbit comes
//    closer to 0 than ever before (atom domains); the last one is used.
// 2. Newton's method on z_P(c) = 0, starting from the view centre, in BigInt fixed point.
// 3. Size estimate s = 1 / |beta lambda^2| with lambda = prod 2 z_k, beta = sum 1/prod_{j<=k} 2 z_j
//    (k = 1 .. P-1). The minibrot about fills the screen at zoom ~ 1/s.
// --out writes a coordinate file (nucleus, zoom 1/s) that the other tools and the page accept.
'use strict';
const fs = require('fs');
const { readCoords, toFixed, fixedToDecimal, fixedToNumber, log2Fixed, scaleFixed, bitsFor, pow2, loadApp, parseArgs } = require('./lib/common');

const a = parseArgs(process.argv.slice(2));
if (!a._[0]) { console.error('usage: minibrot.js <coords> [--period P] [--bits B] [--out file] [--max-iter N]'); process.exit(2); }
const C = readCoords(a._[0]);
const H = 560;
const LOG10_2 = Math.log10(2);

// --- 1. period ---
let per = a.period ? +a.period : 0;
if (!per) {
  const app = loadApp(a.page);
  const PB = bitsFor(C.L, H);
  const ref = app.reference({ x: toFixed(C.re, PB), y: toFixed(C.im, PB), P: PB, maxIter: +(a['max-iter'] || 1000000) });
  const tiny = new Map();
  if (ref.tinyN) ref.tinyN.forEach((n, i) => tiny.set(n, ref.tinyV[3 * i + 2] + Math.log2(Math.abs(ref.tinyV[3 * i]) + Math.abs(ref.tinyV[3 * i + 1]))));
  let best = Infinity;
  const cand = [];
  for (let n = 1; n < ref.len; n++) {
    const zr = ref.Z[2 * n], zi = ref.Z[2 * n + 1];
    const l = tiny.has(n) ? tiny.get(n) : Math.log2(Math.hypot(zr, zi));
    if (l < best) { best = l; cand.push([n, l]); }
  }
  console.log(`centre orbit: ${ref.len - 1} iterations (${ref.escaped ? 'escaped' : 'bounded'})`);
  console.log('closest approaches to 0 (period candidates): ' + cand.slice(-8).map(([n, l]) => `${n} (|z| ~ 1e${(l * LOG10_2).toFixed(0)})`).join(', '));
  per = cand[cand.length - 1][0];
  if (per <= 1) { console.log('no candidate beyond period 1'); process.exit(1); }
}
console.log(`period ${per}`);

// --- 2. Newton ---
// the nucleus can lie far deeper than the view: by default use about twice the view's bits
const PB = +(a.bits || Math.max(512, 2 * bitsFor(C.L, H))), P = BigInt(PB), ONE = 1n << P;
const cr0 = toFixed(C.re, PB), ci0 = toFixed(C.im, PB);
let cr = cr0, ci = ci0, conv = false;
for (let it = 0; it < 80; it++) {
  let zr = 0n, zi = 0n, dr = 0n, di = 0n;
  for (let n = 0; n < per; n++) {
    const ndr = ((zr * dr - zi * di) >> (P - 1n)) + ONE, ndi = (zr * di + zi * dr) >> (P - 1n);
    const nzr = ((zr * zr - zi * zi) >> P) + cr, nzi = ((zr * zi) >> (P - 1n)) + ci;
    zr = nzr; zi = nzi; dr = ndr; di = ndi;
  }
  const den = (dr * dr + di * di) >> P;
  if (den === 0n) { console.log('derivative vanished; try another start or --bits'); process.exit(1); }
  const sr = (((zr * dr + zi * di) >> P) << P) / den, si = (((zi * dr - zr * di) >> P) << P) / den;
  cr -= sr; ci -= si;
  const ls = Math.max(log2Fixed(sr, PB), log2Fixed(si, PB));
  console.log(`newton ${it}: |step| ~ 2^${ls}, |dz/dc| ~ 1e${(Math.max(log2Fixed(dr, PB), log2Fixed(di, PB)) * LOG10_2).toFixed(1)}`);
  if (ls < -PB + 48) { conv = true; break; }
}
if (!conv) { console.log('Newton did not converge (the start may be outside the atom domain; try --period)'); process.exit(1); }
const s = scaleFixed(C.zoom, H, PB);
console.log(`nucleus offset from the view centre: ${(Number(((cr - cr0) * 1000n) / s) / 1000).toFixed(1)} px right, ${(Number(((ci - ci0) * 1000n) / s) / 1000).toFixed(1)} px up (800x560 view)`);

// --- 3. size ---
let lr = 1, li = 0, le = 0, br = 0, bi = 0, be = -Infinity;
const norm = (r, i, e) => { const m = Math.max(Math.abs(r), Math.abs(i)); if (m === 0) return [0, 0, e]; const k = Math.floor(Math.log2(m)); return [r * pow2(-k), i * pow2(-k), e + k]; };
{
  let zr = 0n, zi = 0n;
  for (let n = 1; n < per; n++) {
    const nzr = ((zr * zr - zi * zi) >> P) + cr, nzi = ((zr * zi) >> (P - 1n)) + ci;
    zr = nzr; zi = nzi;
    const x = 2 * fixedToNumber(zr, PB), y = 2 * fixedToNumber(zi, PB);
    [lr, li, le] = norm(lr * x - li * y, lr * y + li * x, le);
    const d = lr * lr + li * li, ir = lr / d, ii = -li / d, ie = -le;      // 1 / lambda_n
    if (be === -Infinity || ie - be > 60) [br, bi, be] = [ir, ii, ie];
    else if (be - ie < 60) { const f = pow2(ie - be); [br, bi, be] = norm(br + ir * f, bi + ii * f, be); }
  }
}
const llam = le + Math.log2(Math.hypot(lr, li)), lbeta = be + Math.log2(Math.hypot(br, bi));
const lsize = -(lbeta + 2 * llam) * LOG10_2;
console.log(`size ~ 1e${lsize.toFixed(1)}: the minibrot about fills the screen near zoom 1e${(-lsize).toFixed(1)}`);

const digits = Math.floor((PB - 32) * LOG10_2);
const re = fixedToDecimal(cr, PB, digits), im = fixedToDecimal(ci, PB, digits);
console.log(`nucleus (${digits} digits):\n${re.slice(0, 60)}...\n${im.slice(0, 60)}...`);
if (a.out) {
  const zl = -lsize, e = Math.floor(zl);
  fs.writeFileSync(a.out, `${re}\n${im}\n${Math.pow(10, zl - e).toFixed(2)}e+${e}\n`);
  console.log(`wrote ${a.out}`);
}
