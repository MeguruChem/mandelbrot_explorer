// Tutorial screenshots for the help windows: node tools/help-shots.js mb|bs [tour]
// Writes <page>/help/tut-*.jpg (1000 x 640, JPEG) from the real page, with the controls a step
// refers to outlined.
const path = require('path'), fs = require('fs');
const REPO = path.join(__dirname, '..');
const B = require(path.join(REPO, 'tools/verify/lib/browser'));
const which = process.argv[2];
const PAGE = path.join(REPO, which === 'bs' ? 'burningship/index.html' : 'mandelbrot/index.html');
const OUT = path.join(path.dirname(PAGE), 'help');
fs.mkdirSync(OUT, { recursive: true });
const HL = '.tut-hl { outline: 3px solid #4fd1ff !important; outline-offset: 3px; border-radius: 8px; box-shadow: 0 0 0 7px rgba(79, 209, 255, 0.25) !important; }';

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    try {
      for (const k of ['mb', 'bs']) {
        localStorage.setItem(k + '.quality', 'std'); localStorage.setItem(k + '.power', '0');
        localStorage.setItem(k + '.helpSeen', '1'); localStorage.setItem(k + '.look', '0'); localStorage.setItem(k + '.hud', '0');
      }
    } catch (e) {}
  });
  const page = await ctx.newPage();
  page.errs = []; page.on('pageerror', (e) => page.errs.push(e.message));
  await page.goto('file://' + PAGE);
  await page.addStyleTag({ content: HL });
  await page.waitForTimeout(2500);
  return page;
}
const mark = (page, sels) => page.evaluate((s) => {
  document.querySelectorAll('.tut-hl').forEach((e) => e.classList.remove('tut-hl'));
  for (const x of s) {
    let el;
    if (x.startsWith('dive:')) el = [...document.querySelectorAll('button.dive')].find((b) => b.textContent.includes(x.slice(5)));
    else el = document.querySelector(x);
    if (el) el.classList.add('tut-hl');
  }
}, sels);
const shot = async (page, name) => { await page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 82 }); console.log('saved', name); };
const zoomL = (page) => page.$eval('#zoomOut', (e) => e.textContent).then((t) => {
  const m = /×\s*([\d.]+)\s*(?:×\s*10\s*(\d+))?/.exec(t.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)));
  return m ? Math.log10(+m[1]) + (m[2] ? +m[2] : 0) : 0;
});
async function untilL(page, L, maxS) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxS * 1000) { if (await zoomL(page) >= L) return true; await page.waitForTimeout(250); }
  return false;
}
async function untilArrived(page, maxS) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxS * 1000) {
    const t = await page.$eval('#diveNote', (e) => e.textContent);
    if (t.includes('到着')) return true;
    await page.waitForTimeout(1000);
  }
  return false;
}

(async () => {
  const { chromium } = B.loadPlaywright();
  const browser = await chromium.launch();
  const diveName = which === 'bs' ? '周期40の小船' : 'タツノオトシゴの谷のミニブロ';

  let page;
  if (process.argv[3] !== 'tour') {
  // 1. the destination tab with the dive button
  page = await open(browser);
  if (which === 'bs') await page.click('#kind-0');
  await page.click('#tab-dest');
  await mark(page, ['dive:' + diveName]);
  await page.$$eval('button.dive', (bs, n) => { const b = bs.find((x) => x.textContent.includes(n)); if (b) b.scrollIntoView({ block: 'center' }); }, diveName);
  await page.waitForTimeout(500);
  await shot(page, 'tut-dest.jpg');

  // 2. diving, 3. arrived
  await mark(page, []);
  await B.setRange(page, 'speed', which === 'bs' ? 5 : 3);
  await page.$$eval('button.dive', (bs, n) => bs.find((x) => x.textContent.includes(n)).click(), diveName);
  if (which !== 'bs') {
    await untilL(page, 8, 120);
    await page.waitForTimeout(300);
    await shot(page, 'tut-dive.jpg');
    await B.setRange(page, 'speed', 5);
  }
  console.log('arrived:', await untilArrived(page, 900));
  await page.waitForTimeout(1500);
  await B.waitDone(page, 120000);
  await page.waitForTimeout(1500);
  await shot(page, 'tut-arrive.jpg');
  await page.context().close();
  }

  // 4. random tour with the speed slider, 5. the mode switched to "straight"
  page = await open(browser);
  await B.setRange(page, 'speed', 2);
  if (which === 'bs') {
    // random tours here often end in the sub-pixel noise: start from the fleet preset instead
    await page.click('#kind-0');
    await page.$eval('#preset', (sel) => { sel.value = [...sel.options].find((o) => o.textContent.includes('船団')).value; sel.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(1500);
    await page.click('#auto');
  } else await page.click('#tour');
  await page.waitForTimeout(+(process.env.TOUR_WAIT || 9000));
  await mark(page, ['#tour', '.speedrow']);
  await page.waitForTimeout(200);
  await shot(page, 'tut-tour.jpg');
  if (which !== 'bs') {
    await page.selectOption('#mode', 'straight');
    await page.waitForTimeout(4000);
    await mark(page, ['#mode']);
    await page.waitForTimeout(200);
    await shot(page, 'tut-mode.jpg');
    // 6. the display panel
    await page.click('#auto');
    await B.waitDone(page, 60000);
    await page.click('#lookToggle');
    await mark(page, ['#look']);
    await page.waitForTimeout(300);
    await shot(page, 'tut-look.jpg');
  }
  console.log('errors:', page.errs.join('; ') || 'none');
  await browser.close();
})();
