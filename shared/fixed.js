/* ================= Arbitrary precision helpers (BigInt fixed point) =================
   A number x is held as the BigInt x * 2^P (P fraction bits). */
const F64 = new Float64Array(1), U64 = new BigUint64Array(F64.buffer);
function dblToFixed(d, P) {
  if (d === 0 || !isFinite(d)) return 0n;
  F64[0] = d;
  const bits = U64[0];
  const neg = (bits >> 63n) === 1n;
  const ex = Number((bits >> 52n) & 0x7ffn);
  let mant = bits & 0xfffffffffffffn, e;
  if (ex === 0) e = -1074; else { mant |= 1n << 52n; e = ex - 1075; }
  const s = e + P;
  const r = s >= 0 ? mant << BigInt(s) : mant >> BigInt(-s);
  return neg ? -r : r;
}
function bitLen(x) { const h = x.toString(16); return (h.length - 1) * 4 + (32 - Math.clz32(parseInt(h[0], 16))); }
function fixedToDbl(x, P) {
  if (x === 0n) return 0;
  const neg = x < 0n; if (neg) x = -x;
  const sh = bitLen(x) - 60;
  const r = sh > 0 ? Number(x >> BigInt(sh)) * Math.pow(2, sh - P) : Number(x) * Math.pow(2, -P);
  return neg ? -r : r;
}
// rounded to the nearest last digit (truncating showed -0.6 as -0.5999, its double being -0.59999999...)
function fixedToDec(x, P, digits) {
  const neg = x < 0n; if (neg) x = -x;
  const Pb = BigInt(P), D = 10n ** BigInt(digits);
  const n = (x * D + (1n << Pb >> 1n)) >> Pb;          // |x| 10^digits, rounded
  const ip = n / D, f = n - ip * D;
  return (neg && n !== 0n ? '-' : '+') + ip.toString() + '.' + f.toString().padStart(digits, '0');
}
function decToFixed(s, P) {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(s).trim());
  if (!m || (!m[2] && !m[3])) return null;
  const digits = (m[2] || '') + (m[3] || '');
  const e10 = (m[4] ? parseInt(m[4], 10) : 0) - (m[3] || '').length;
  let v = BigInt(digits || '0') << BigInt(P);
  if (e10 >= 0) v *= 10n ** BigInt(e10); else v /= 10n ** BigInt(-e10);
  return m[1] === '-' ? -v : v;
}
