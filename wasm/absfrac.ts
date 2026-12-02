// Inner loops of the Burning Ship / Celtic / Buffalo viewer (burningship/index.html).
// z = x + iy, c = a + ib, iterated in plain double precision:
//   kind 0  Burning Ship   x' = x^2 - y^2 + a      y' = 2|xy| + b
//   kind 1  Celtic         x' = |x^2 - y^2| + a    y' = 2xy + b
//   kind 2  Buffalo        x' = |x^2 - y^2| + a    y' = 2|xy| + b
// Mandelbrot type: z0 = 0, c = pixel. Julia type: z0 = pixel, c fixed (jr, ji).
// Values: smooth escape count n - log2(log2|z|) (escape at |z|^2 > 1e6), or -1 when the orbit
// did not escape or returned exactly to an earlier point (Brent's cycle check: interior).
export let statIters: f64 = 0;
export function heapBase(): usize { return __heap_base; }
export function resetStats(): void { statIters = 0; }

// @ts-ignore
@inline function smooth(n: f64, mag: f64): f64 {
  const v = n - Math.log(Math.log(mag) * 0.5 / Math.LN2) / Math.LN2;
  return v > 0 ? v : 0;
}

function pt(kind: i32, julia: bool, a0: f64, b0: f64, maxIter: i32, jr: f64, ji: f64): f64 {
  let x = julia ? a0 : 0, y = julia ? b0 : 0;
  const a = julia ? jr : a0, b = julia ? ji : b0;
  let px: f64 = x, py: f64 = y, per: i32 = 0, perLen: i32 = 8, n: i32 = 0;
  for (; n < maxIter; n++) {
    const x2 = x * x, y2 = y * y, xy = x * y;
    if (kind == 0) { x = x2 - y2 + a; y = 2 * Math.abs(xy) + b; }
    else if (kind == 1) { x = Math.abs(x2 - y2) + a; y = 2 * xy + b; }
    else { x = Math.abs(x2 - y2) + a; y = 2 * Math.abs(xy) + b; }
    const mag = x * x + y * y;
    if (mag > 1e6) { statIters += <f64>n; return smooth(<f64>(n + 1), mag); }
    if (x == px && y == py) { statIters += <f64>n; return -1; }
    if (++per > perLen) { per = 0; perLen <<= 1; px = x; py = y; }
  }
  statIters += <f64>n;
  return -1;
}

// n points of a row: real part cx + (p0 + i step) s for i < n (p0 + i step is a pixel number plus
// 1/2 - W/2, an exact value, so a pixel gets the same coordinate however its row is split up),
// imaginary part y; values as f32 at out
export function row(kind: i32, julia: i32, cx: f64, s: f64, p0: f64, step: f64, y: f64, n: i32, maxIter: i32, jr: f64, ji: f64, out: usize): void {
  for (let i = 0; i < n; i++) store<f32>(out + (<usize>i << 2), <f32>pt(kind, julia != 0, cx + (p0 + <f64>i * step) * s, y, maxIter, jr, ji));
}

// ===================== SIMD: two pixels in lockstep =====================
// A pixel that is done (escaped or caught in a cycle) keeps its last values (bitselect) while the
// other runs on; the pair stops when both are done.
// @ts-ignore
@inline function S(x: f64): v128 { return f64x2.splat(x); }

function pair(kind: i32, julia: bool, a0: f64, b0: f64, a1: f64, b1: f64, maxIter: i32, jr: f64, ji: f64, out: usize): void {
  let x = julia ? f64x2(a0, a1) : S(0), y = julia ? f64x2(b0, b1) : S(0);
  const a = julia ? S(jr) : f64x2(a0, a1), b = julia ? S(ji) : f64x2(b0, b1);
  let px = x, py = y, per: i32 = 0, perLen: i32 = 8, n: i32 = 0;
  let active = f64x2.eq(S(0), S(0));           // all ones
  let resN = S(0), resM = S(0), escd = f64x2.ne(S(0), S(0));   // escape count and |z|^2; lanes that escaped
  const two = S(2), big = S(1e6);
  for (; n < maxIter; n++) {
    const x2 = f64x2.mul(x, x), y2 = f64x2.mul(y, y), xy = f64x2.mul(x, y);
    let nx: v128, ny: v128;
    if (kind == 0) { nx = f64x2.add(f64x2.sub(x2, y2), a); ny = f64x2.add(f64x2.mul(two, f64x2.abs(xy)), b); }
    else if (kind == 1) { nx = f64x2.add(f64x2.abs(f64x2.sub(x2, y2)), a); ny = f64x2.add(f64x2.mul(two, xy), b); }
    else { nx = f64x2.add(f64x2.abs(f64x2.sub(x2, y2)), a); ny = f64x2.add(f64x2.mul(two, f64x2.abs(xy)), b); }
    x = v128.bitselect(nx, x, active); y = v128.bitselect(ny, y, active);
    const mag = f64x2.add(f64x2.mul(x, x), f64x2.mul(y, y));
    const esc = v128.and(f64x2.gt(mag, big), active);
    if (v128.any_true(esc)) {
      resN = v128.bitselect(S(<f64>(n + 1)), resN, esc);
      resM = v128.bitselect(mag, resM, esc);
      escd = v128.or(escd, esc);
      active = v128.andnot(active, esc);
    }
    const cyc = v128.and(v128.and(f64x2.eq(x, px), f64x2.eq(y, py)), active);
    if (v128.any_true(cyc)) active = v128.andnot(active, cyc);
    if (!v128.any_true(active)) { n++; break; }
    if (++per > perLen) { per = 0; perLen <<= 1; px = x; py = y; }
  }
  statIters += 2 * <f64>n;
  store<f32>(out, <f32>(i64x2.extract_lane(escd, 0) != 0 ? smooth(f64x2.extract_lane(resN, 0), f64x2.extract_lane(resM, 0)) : -1));
  store<f32>(out, <f32>(i64x2.extract_lane(escd, 1) != 0 ? smooth(f64x2.extract_lane(resN, 1), f64x2.extract_lane(resM, 1)) : -1), 4);
}

// as row(), two points at a time
export function row2(kind: i32, julia: i32, cx: f64, s: f64, p0: f64, step: f64, y: f64, n: i32, maxIter: i32, jr: f64, ji: f64, out: usize): void {
  let i = 0;
  for (; i + 1 < n; i += 2) pair(kind, julia != 0, cx + (p0 + <f64>i * step) * s, y, cx + (p0 + <f64>(i + 1) * step) * s, y, maxIter, jr, ji, out + (<usize>i << 2));
  if (i < n) store<f32>(out + (<usize>i << 2), <f32>pt(kind, julia != 0, cx + (p0 + <f64>i * step) * s, y, maxIter, jr, ji));
}
// ===================== end SIMD =====================
