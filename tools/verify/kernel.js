#!/usr/bin/env node
// Runs the explorer's own pixel kernels (from mandelbrot/index.html) in Node, the way one
// render worker would, so their values can be compared with truth.js.
//
//   node tools/verify/kernel.js <coords> [--row Y] [--points x,y ...] [--image out.png]
//        [--max-iter N] [--size 800x560] [--engine js|wasm|simd] [--no-bla] [--no-wrap]
//        [--ref dx,dy] [--interior] [--page path/to/index.html]
//
//   --row Y        compute row Y and print the values at --points (x only is enough) and a summary
//   --points       pixels to print; "x,y" or just "x" for the --row row
//   --image F      compute the whole frame and write a PNG (black = no escape)
//   --engine       kernel for zooms shallower than ~1e270 (deeper ones always use the JS
//                  extended-range kernel, as in the page); default js
//   --no-bla       skip the BLA tables
//   --no-wrap      never cut a periodic reference to one period
//   --ref dx,dy    put the reference dx, dy pixels from the centre (dy up), as after a pan
//
// Values follow the explorer's smooth convention; -1 = no escape, -2 = the reference ran out.
'use strict';
const fs = require('fs');
const zlib = require('zlib');
const { readCoords, toFixed, scaleFixed, bitsFor, LOG2_10, loadApp, parseArgs } = require('./lib/common');

const a = parseArgs(process.argv.slice(2), ['no-bla', 'no-wrap', 'interior']);
if (!a._[0] || (a.row === undefined && !a.image)) {
  console.error('usage: kernel.js <coords> (--row Y [--points x ...] | --image out.png) [options]');
  process.exit(2);
}
const C = readCoords(a._[0]);
const [W, H] = (a.size || '800x560').split('x').map(Number);
const maxIter = +(a['max-iter'] || 200000);
const engine = a.engine || 'js';
const app = loadApp(a.page);

// view scale in units of 2^G, as the page keeps it (G < 0 only beyond ~1e270)
const ls = Math.log2(3 / H) - C.L * LOG2_10;
const G = ls < -900 ? Math.floor(ls) : 0, sU = Math.pow(2, ls - G);
const [rdx, rdy] = (a.ref || '0,0').split(',').map(Number);

// reference orbit
const PB = bitsFor(C.L, H);
let rx = toFixed(C.re, PB), ry = toFixed(C.im, PB);
if (rdx || rdy) {
  const s = scaleFixed(C.zoom, H, PB);
  rx += (BigInt(Math.round(rdx * 1024)) * s) >> 10n;
  ry += (BigInt(Math.round(rdy * 1024)) * s) >> 10n;
}
const wrap = G < 0 && !a['no-wrap'] ? ls - 40 : undefined;
let t0 = Date.now();
const ref = app.reference({ x: rx, y: ry, P: PB, maxIter: Math.ceil(maxIter * 1.5), wrap });
console.log(`reference: ${ref.len - 1} iterations, ${ref.escaped ? 'escaped' : ref.periodic ? 'periodic (cut to one period)' : 'bounded'}, ` +
  `${ref.tinyN ? ref.tinyN.length : 0} values below 1e-280, ${PB} bit, ${Date.now() - t0} ms`);
app.loadOrbit(ref);

const ox = -rdx * sU, oy = -rdy * sU;
const job = (y0, y1) => ({
  pert: true, refId: ref.id, ox, oy, scale: sU, G, maxIter, W, H, gen: 1,
  wasm: engine !== 'js', simd: engine === 'simd', bla: !a['no-bla'],
  cmax: Math.hypot(Math.abs(ox) + W / 2 * sU, Math.abs(oy) + H / 2 * sU),
  interior: !!a.interior, dens: 0.056, julia: false, y0, y1, grid: 1, tol: 0,
});
const row = (y) => Array.from(app.render(job(y, y + 1)).buf);
console.log(`kernel: ${G < 0 ? `JS extended range (G = ${G})` : engine}, BLA ${a['no-bla'] ? 'off' : 'on'}, max ${maxIter} iterations`);

if (a.row !== undefined) {
  const y = +a.row;
  t0 = Date.now();
  const v = row(y);
  const ms = Date.now() - t0;
  const list = a.points ? [a.points, ...a._.slice(1)] : ['0', '100', '200', '300', '400', '500', '600', '700', String(W - 1)];
  for (const p of list) {
    const [x, yy] = p.split(',').map(Number);
    if (yy !== undefined && yy !== y) { console.log(`${p}: not on row ${y}`); continue; }
    console.log(`${x},${y} ${v[x] < 0 ? (v[x] === -1 ? 'no escape' : 'reference ran out (-2)') : v[x].toFixed(3)}`);
  }
  const esc = v.filter((x) => x >= 0).sort((p, q) => p - q);
  console.log(`row ${y}: ${ms} ms, ${esc.length}/${v.length} escaped` + (esc.length ? `, median ${esc[esc.length >> 1].toFixed(0)}, max ${esc[esc.length - 1].toFixed(0)}` : ''));
}

if (a.image) {
  t0 = Date.now();
  const vals = [];
  for (let y = 0; y < H; y++) vals.push(row(y));
  console.log(`frame ${W}x${H}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  writePng(a.image, W, H, (x, y) => {
    const v = vals[y][x];
    if (v < 0) return [0, 0, 0];
    const u = 0.5 + 0.5 * Math.cos(Math.log(v + 1) * 12);
    return [Math.round(255 * u), Math.round(170 * u + 40 * (1 - u)), Math.round(255 * (1 - u))];
  });
  console.log(`wrote ${a.image}`);
}

// minimal RGB PNG writer
function writePng(file, w, h, px) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) { const c = px(x, y), o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
