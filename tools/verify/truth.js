#!/usr/bin/env node
// Exact escape values by direct iteration in BigInt fixed point (no perturbation, no BLA):
// the ground truth the explorer's kernels are checked against.
//
//   node tools/verify/truth.js <coords> --points x,y [x,y ...] [--max-iter N] [--size 800x560] [--bits B]
//
// Prints one line per pixel: "x,y value" in the explorer's smooth convention (see
// lib/common.js), or "x,y no escape" when the orbit stays bounded for N iterations.
// Several points can be computed in parallel by running several processes.
'use strict';
const { readCoords, toFixed, scaleFixed, pixelC, bitsFor, smooth, parseArgs, parsePoints } = require('./lib/common');

const a = parseArgs(process.argv.slice(2));
if (!a._[0] || !a.points) {
  console.error('usage: truth.js <coords> --points x,y [x,y ...] [--max-iter N] [--size WxH] [--bits B]');
  process.exit(2);
}
// --points takes the next argument; further positional arguments are more points
const pts = parsePoints([a.points, ...a._.slice(1)]);
const C = readCoords(a._[0]);
const [W, H] = (a.size || '800x560').split('x').map(Number);
const maxIter = +(a['max-iter'] || 200000);
const PB = +(a.bits || bitsFor(C.L, H)), P = BigInt(PB), P1 = BigInt(PB - 1);
// only the bailout test reads the orbit as doubles, so 60 bits of fraction are plenty
const S60 = BigInt(PB - 60), INV60 = Math.pow(2, -60);
const cr0 = toFixed(C.re, PB), ci0 = toFixed(C.im, PB), s = scaleFixed(C.zoom, H, PB);

for (const [x, y] of pts) {
  const t0 = Date.now();
  const [cr, ci] = pixelC(cr0, ci0, s, W, H, x, y);
  let zr = 0n, zi = 0n, val = null, n = 0;
  for (; n < maxIter; n++) {
    const nzr = (((zr + zi) * (zr - zi)) >> P) + cr;
    zi = ((zr * zi) >> P1) + ci;
    zr = nzr;
    const fr = Number(zr >> S60) * INV60, fi = Number(zi >> S60) * INV60, mag2 = fr * fr + fi * fi;
    if (mag2 > 1e6) { val = smooth(n, mag2); break; }
  }
  console.log(`${x},${y} ${val === null ? 'no escape' : val.toFixed(3)}  (${PB} bit, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
