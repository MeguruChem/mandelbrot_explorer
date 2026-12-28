/* ================= Panels =================
   The main panel collapses to its header; its tabs work with the arrow keys. On narrow screens the
   display options move from their own panel (top right) into a fourth tab of the bottom panel, and
   the HUD starts compact, so nothing overlaps at the top of the screen. The HUD's button shrinks it
   to zoom + status. Uses the page's $ and store. */
const panel = $('panel'), toggle = $('toggle');
function setPanel(open) {
  panel.classList.toggle('collapsed', !open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.textContent = open ? 'たたむ' : 'ひらく';
}
toggle.addEventListener('click', () => setPanel(panel.classList.contains('collapsed')));

const tabs = [...document.querySelectorAll('#ptabs [role="tab"]')];
function selectTab(id, focus) {
  for (const t of tabs) {
    const on = t.id === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
    if (on && focus) t.focus();
  }
  $('pbody').scrollTop = 0;
  store.set('tab', id);
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t.id));
  t.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (d) {
      e.preventDefault();
      const vis = tabs.filter((x) => !x.hidden), j = vis.indexOf(t);
      selectTab(vis[(j + d + vis.length) % vis.length].id, true);
    }
  });
});

const look = $('look'), lookToggle = $('lookToggle');
function setLook(open) {
  look.classList.toggle('collapsed', !open);
  lookToggle.setAttribute('aria-expanded', String(open));
  store.set('look', open ? '1' : '0');
}
lookToggle.addEventListener('click', () => setLook(look.classList.contains('collapsed')));
// HUD: a small button shrinks it to zoom + status
const hud = $('hud'), hudToggle = $('hudToggle');
function setHud(open) {
  hud.classList.toggle('compact', !open);
  hudToggle.setAttribute('aria-expanded', String(open));
  hudToggle.textContent = open ? '−' : '+';
  hudToggle.setAttribute('aria-label', open ? '座標表示を小さくする' : '座標表示を広げる');
}
hudToggle.addEventListener('click', () => { const open = hud.classList.contains('compact'); setHud(open); store.set('hud', open ? '1' : '0'); });

// Narrow screens: the display options move into a fourth tab of the bottom panel,
// and the HUD starts compact, so nothing overlaps at the top of the screen.
const mq = window.matchMedia('(max-width: 640px)');
const lookBody = $('lookBody'), paneLook = $('pane-look'), tabLook = $('tab-look');
function applyNarrow(n) {
  const from = n ? lookBody : paneLook, to = n ? paneLook : lookBody;
  while (from.firstChild) to.appendChild(from.firstChild);
  look.hidden = n;
  tabLook.hidden = !n;
  if (!n && tabLook.getAttribute('aria-selected') === 'true') selectTab('tab-explore');
  const savedHud = store.get('hud');
  setHud(savedHud ? savedHud === '1' : !n);
}
applyNarrow(mq.matches);
if (mq.addEventListener) mq.addEventListener('change', (e) => applyNarrow(e.matches));
if (mq.matches) setPanel(false);
const savedLook = store.get('look');
setLook(savedLook ? savedLook === '1' : true);
