/* ================= Automatic colour density =================
   The colour is sqrt(nu) * density taken cyclically along the palette (nu = smooth escape count).
   How much density a view needs varies by orders of magnitude with the place (near an embedded Julia
   set the values change fast from pixel to pixel; deeper, at its centre, the whole screen spans a
   tiny range), so it can be set from the picture: the per-pixel change of sqrt(nu) for the steepest
   10% of neighbouring pixel pairs (per CSS pixel) and the spread of sqrt(nu) over the screen
   (2nd..98th percentile). The density is the smaller of 0.25 colour cycles per pixel on that steep
   10% (more turns into "sand") and 4 cycles over the spread (more gives tight stripes; much less
   shows nothing). The slider then multiplies it (its default position = x1).
   The page provides: DENS_SLIDER0 (slider position of x1), autoDens, density, W, H, vals, $,
   colorRows(y0, y1), densityPaused() (true while something else colours the screen) and
   measurePicture() (calls densityFor with the picture's samples). */
const DENS_STEEP = 0.25, DENS_CYCLES = 4;
let densAuto = 0;
let densMed = 0, aGoal = 0, aShown = 0, psi = 0, offPainted = 0;
const densMult = () => Math.pow(10, (+$('density').value - DENS_SLIDER0) / 2);
function densityFor(steps, ts) {
  densMed = 0;
  if (ts.length < 200 || steps.length < 100) return 0;
  steps.sort((a, b) => a - b); ts.sort((a, b) => a - b);
  const q = (a, f) => a[Math.min(a.length - 1, Math.floor(f * a.length))];
  const steep = q(steps, 0.9), spread = q(ts, 0.98) - q(ts, 0.02);
  densMed = q(ts, 0.5);   // middle value: the pivot of the colours (smoothDensity)
  const dSteep = steep > 0 ? DENS_STEEP / steep : Infinity, dSpread = spread > 0 ? DENS_CYCLES / spread : Infinity;
  const d = Math.min(dSteep, dSpread);
  return isFinite(d) ? Math.min(1e4, Math.max(1e-4, d)) : 0;
}
// The measured density becomes the goal; the shown density follows it continuously (in log, with
// time constant DENS_TAU, every animation frame), so a jump d in the measurement is spread over about
// a second instead of landing at once. Only the very first measurement is applied at once (true).
const DENS_TAU = 0.5;
function applyDensity(target) {
  if (densMed) aGoal = densMed;
  if (!autoDens || !target) return false;
  const first = !densAuto;
  densAuto = target;
  if (!first) return false;
  density = densAuto * densMult();
  $('densityOut').textContent = densityLabel();
  return true;
}
const densityLabel = () => (autoDens ? `×${densMult().toFixed(2)}（${density.toPrecision(2)}）` : density.toFixed(3));
// rows of the picture being drawn that already hold this render's values (only those are
// recoloured while the density moves: the others still show the previous picture, scaled)
let rowDone = new Uint8Array(0), densPainted = 0, densPaintT = 0, densPaintMs = 0;
function repaintDoneRows() {
  const t0 = performance.now();
  for (let y = 0; y < H && y < rowDone.length;) {
    if (!rowDone[y]) { y++; continue; }
    let y1 = y;
    while (y1 < H && rowDone[y1]) y1++;
    colorRows(y, y1);
    y = y1;
  }
  markPainted();
  densPaintMs = performance.now() - t0;
}
// Colour phase = (sqrt(nu) - aShown) * density + psi, aShown = the median sqrt(nu) of the screen.
// sqrt(nu) runs into the thousands when deep, so with plain sqrt(nu) * density the slightest change
// of density swept every colour band along the spiral arms many times over ("a spinning top").
// Here a change of density pivots about the screen's middle value; a move of aShown changes psi
// with it, so for a fixed density the colours stay tied to nu (they move with the shapes while
// zooming). Pinning the colours to the screen instead (psi fixed) was tried and looked worse: the
// bands then slide across the turning shapes.
const colOff = () => psi - aShown * density;
function markPainted() { densPainted = density; offPainted = colOff(); }
function smoothDensity(dt, t) {
  const k = 1 - Math.exp(-dt / DENS_TAU);
  if (autoDens && densAuto) {
    const goal = densAuto * densMult(), e = Math.log(goal / density);
    if (e !== 0) {
      density = Math.abs(e) < 1e-3 ? goal : density * Math.exp(e * k);
      const lab = densityLabel(), o = $('densityOut');
      if (o.textContent !== lab) o.textContent = lab;
    }
  }
  if (aGoal && aGoal !== aShown) {
    psi = aShown ? psi + (aGoal - aShown) * density : aGoal * density;   // same colours, new pivot
    aShown = aGoal;
    psi -= Math.floor(psi);
  }
  if (!densPainted) return;
  if (densityPaused()) return;   // e.g. the Mandelbrot dive's map, coloured by its shader
  // repaint the finished rows several times a second (less often when that is slow) when the
  // colours moved: the slope (density) or the phase at the middle value
  let dp = psi - (aShown * densPainted + offPainted);
  dp -= Math.round(dp);
  if (Math.abs(Math.log(density / densPainted)) < 2e-3 && Math.abs(dp) < 2e-3) return;
  if (t - densPaintT < Math.max(50, 4 * densPaintMs)) return;
  densPaintT = t;
  repaintDoneRows();
}
