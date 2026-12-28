/* Colour lookup table: LUT_N colours along one cycle of a palette, either colour stops joined by
   smoothstep (repeating, the last stop blends back into the first) or the hue wheel (hsl). */
const LUT_N = 2048;
function hex(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function buildLUT(p) {
  const out = new Uint8Array(LUT_N * 3);
  if (p.hsl) {
    for (let i = 0; i < LUT_N; i++) {
      const h = i / LUT_N * 6, c = 0.85, x = c * (1 - Math.abs(h % 2 - 1)), m = 0.12;
      let r = 0, g = 0, b = 0;
      if (h < 1) [r, g, b] = [c, x, 0]; else if (h < 2) [r, g, b] = [x, c, 0]; else if (h < 3) [r, g, b] = [0, c, x];
      else if (h < 4) [r, g, b] = [0, x, c]; else if (h < 5) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
      out[i * 3] = (r + m) * 255; out[i * 3 + 1] = (g + m) * 255; out[i * 3 + 2] = (b + m) * 255;
    }
    return out;
  }
  const st = p.stops.map(hex), k = st.length;
  for (let i = 0; i < LUT_N; i++) {
    const t = i / LUT_N * k, j = Math.floor(t), f = t - j;
    const a = st[j % k], b = st[(j + 1) % k];
    const sf = f * f * (3 - 2 * f);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = a[c] + (b[c] - a[c]) * sf;
  }
  return out;
}
