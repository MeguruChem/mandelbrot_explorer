// Shared helpers for the verification tools: coordinate files, the screen convention of the
// explorer, BigInt fixed point, and loading the explorer's Web Worker code into Node.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const DEFAULT_PAGE = path.join(ROOT, 'mandelbrot', 'index.html');
const LOG2_10 = Math.log2(10);

// Coordinate file: three lines "re", "im", "zoom" (zoom like 4.5560e+334), as the explorer's
// coordinate box writes them. Julia files (first line "julia") are only for the browser tools.
function readCoords(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (lines[0] === 'julia') throw new Error(`${file}: Julia coordinates work only with the browser tools`);
  const [re, im, zoom] = lines;
  return { re, im, zoom, L: log10Of(zoom) };
}
function log10Of(s) {
  const m = /^([0-9]*\.?[0-9]+)(?:e\+?(-?\d+))?$/i.exec(s.trim());
  if (!m) throw new Error(`bad zoom: ${s}`);
  return Math.log10(parseFloat(m[1])) + (m[2] ? parseInt(m[2], 10) : 0);
}

// decimal string (optionally with an exponent) -> BigInt fixed point with P fraction bits
function toFixed(s, P) {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s.trim());
  if (!m || (!m[2] && !m[3])) throw new Error(`bad number: ${s.slice(0, 40)}`);
  const digits = (m[2] || '') + (m[3] || '');
  const e10 = (m[4] ? parseInt(m[4], 10) : 0) - (m[3] || '').length;
  let v = BigInt(digits || '0') << BigInt(P);
  if (e10 >= 0) v *= 10n ** BigInt(e10); else v /= 10n ** BigInt(-e10);
  return m[1] === '-' ? -v : v;
}
// BigInt fixed point -> double (full relative precision, also for values below 1e-308)
function fixedToNumber(v, P) {
  if (v === 0n) return 0;
  const a = v < 0n ? -v : v, b = a.toString(2).length, sh = Math.max(0, b - 60);
  return (v < 0n ? -1 : 1) * Number(a >> BigInt(sh)) * pow2(sh - P);
}
function fixedToDecimal(v, P, digits) {
  const neg = v < 0n, a = neg ? -v : v, Pb = BigInt(P);
  const ip = a >> Pb, frac = a - (ip << Pb);
  const f = (frac * 10n ** BigInt(digits)) >> Pb;
  return (neg ? '-' : '') + ip.toString() + '.' + f.toString().padStart(digits, '0');
}
// log2 |v| of a BigInt fixed-point value (integer accuracy)
function log2Fixed(v, P) { const a = v < 0n ? -v : v; return a === 0n ? -Infinity : a.toString(2).length - P; }
function pow2(e) { const h = Math.trunc(e / 2); return Math.pow(2, h) * Math.pow(2, e - h); }

// The explorer's screen: pixel (x, y) of a W x H canvas samples
//   c = centre + ((x + 0.5 - W/2) s, -(y + 0.5 - H/2) s),  s = 3 / (H * zoom)
// so the full height spans 3 / zoom. scaleFixed is s in BigInt fixed point.
function scaleFixed(zoom, H, P) {
  const m = /^([0-9]*)\.?([0-9]*)(?:e\+?(-?\d+))?$/i.exec(zoom.trim());
  const mant = BigInt((m[1] || '') + (m[2] || '')), e10 = (m[3] ? parseInt(m[3], 10) : 0) - (m[2] || '').length;
  const num = 3n << BigInt(P);
  return e10 >= 0 ? num / (BigInt(H) * mant * 10n ** BigInt(e10)) : (num * 10n ** BigInt(-e10)) / (BigInt(H) * mant);
}
function pixelC(cr0, ci0, s, W, H, x, y) {
  return [cr0 + (BigInt(2 * x + 1 - W) * s) / 2n, ci0 - (BigInt(2 * y + 1 - H) * s) / 2n];
}
// Bits needed to resolve pixels at log10 zoom L, with guard bits.
function bitsFor(L, H) { return Math.ceil(L * LOG2_10 + Math.log2(H / 3)) + 128; }

// Smooth escape value in the explorer's convention: n + 1 - log2(ln|z|) - 0.52876637...
// (the constant makes it equal to n - log2(log2|z|) at the bailout |z|^2 > 1e6).
const SMOOTH_OFFSET = 0.5287663729448977;
function smooth(n, mag2) { return n + 1 - Math.log2(Math.log(Math.sqrt(mag2))) - SMOOTH_OFFSET; }

// Load the explorer's reference-orbit worker and pixel worker into this process. The workers'
// sources are template strings in the page; they are run with postMessage captured.
function loadApp(page = process.env.MB_PAGE || DEFAULT_PAGE) {
  const html = fs.readFileSync(page, 'utf8');
  const refSrc = /const refSrc = `([\s\S]*?)`;/.exec(html);
  const workerSrc = /const workerSrc = `([\s\S]*?)`;\n/.exec(html);
  if (!refSrc || !workerSrc) throw new Error(`${page}: worker sources not found`);
  let refOut = null, out = null;
  const atob = (s) => Buffer.from(s, 'base64').toString('binary');
  const refOn = new Function('postMessage', 'let onmessage;\n' + refSrc[1] + '\nreturn onmessage;')((m) => { if (m.Z) refOut = m; });
  const workOn = new Function('postMessage', 'atob', 'let onmessage;\n' + workerSrc[1] + '\nreturn onmessage;')((m) => { out = m; }, atob);
  let nextId = 1;
  return {
    page,
    // reference orbit at (x, y) (BigInt fixed point with P bits); wrap = log2 threshold that
    // allows cutting a periodic orbit (see chooseMainRef in the page), undefined = never
    reference({ x, y, P, maxIter, wrap }) {
      refOut = null;
      const msg = { id: nextId++, x: x.toString(), y: y.toString(), P, maxIter };
      if (wrap !== undefined) msg.wrap = wrap;
      refOn({ data: msg });
      return refOut;
    },
    // hand an orbit to the pixel worker, as the page does for every worker
    loadOrbit(ref, slot = 'main') {
      workOn({ data: { type: 'orbit', slot, id: ref.id, Z: ref.Z, len: ref.len, periodic: !!ref.periodic, tinyN: ref.tinyN, tinyV: ref.tinyV } });
    },
    // one render job (rows y0..y1-1); returns the worker's reply, values in reply.buf
    render(job) { out = null; workOn({ data: job }); return out; },
  };
}

// --name value / --flag parsing (positional arguments are returned in _)
function parseArgs(argv, flags = []) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t.startsWith('--')) {
      const k = t.slice(2);
      if (flags.includes(k)) a[k] = true; else a[k] = argv[++i];
    } else a._.push(t);
  }
  return a;
}
function parsePoints(list) {
  return list.map((s) => { const [x, y] = s.split(',').map(Number); if (!(x >= 0 && y >= 0)) throw new Error(`bad point: ${s}`); return [x, y]; });
}

module.exports = {
  ROOT, DEFAULT_PAGE, LOG2_10, readCoords, log10Of, toFixed, fixedToNumber, fixedToDecimal, log2Fixed, pow2,
  scaleFixed, pixelC, bitsFor, smooth, SMOOTH_OFFSET, loadApp, parseArgs, parsePoints,
};
