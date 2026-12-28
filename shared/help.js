/* ================= Help window =================
   A floating window, not modal: the panel stays usable, so a tutorial can be followed while it is
   open. Opening it pauses automatic zoom. MathJax (SVG output, so no web fonts) is loaded the
   first time the window opens, and each pane is typeset when it is first shown.
   Uses the page's $, store, autozoom and setAuto. */
const MATHJAX_URL = 'https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-svg.js';
const help = $('help'), helpBtn = $('helpBtn');
// until the help has been opened once, its button is highlighted
if (store.get('helpSeen') !== '1') { helpBtn.classList.add('first'); helpBtn.title = 'はじめての方は、ここで使い方を見られます'; }
const helpTabs = [...help.querySelectorAll('[role="tab"]')];
let mathState = 0;                    // 0 not loaded, 1 loading, 2 ready
const typeset = new Set();
function typesetVisible() {
  if (mathState !== 2 || help.hidden) return;
  for (const t of helpTabs) {
    const pane = $(t.getAttribute('aria-controls'));
    if (pane.hidden || typeset.has(pane.id)) continue;
    typeset.add(pane.id);
    window.MathJax.typesetPromise([pane]).catch(() => { $('mjNote').hidden = false; });
  }
}
function loadMath() {
  if (mathState) return;
  mathState = 1;
  window.MathJax = {
    tex: { inlineMath: [['\\(', '\\)']], displayMath: [['\\[', '\\]']] },
    svg: { fontCache: 'global' },
    options: { enableMenu: false },
    startup: {
      typeset: false,
      ready() { window.MathJax.startup.defaultReady(); window.MathJax.startup.promise.then(() => { mathState = 2; typesetVisible(); }); },
    },
  };
  const s = document.createElement('script');
  s.src = MATHJAX_URL; s.async = true;
  s.onerror = () => { $('mjNote').hidden = false; };
  document.head.appendChild(s);
}
function selectHelpTab(id, focus) {
  for (const t of helpTabs) {
    const on = t.id === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
    if (on && focus) t.focus();
  }
  $('helpBody').scrollTop = 0;
  typesetVisible();
}
helpTabs.forEach((t, i) => {
  t.addEventListener('click', () => selectHelpTab(t.id));
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    selectHelpTab(helpTabs[(i + (e.key === 'ArrowRight' ? 1 : helpTabs.length - 1)) % helpTabs.length].id, true);
  });
});
function openHelp() {
  if (autozoom) setAuto(false);
  if (helpBtn.classList.contains('first')) { helpBtn.classList.remove('first'); helpBtn.title = ''; store.set('helpSeen', '1'); }
  help.hidden = false;
  helpBtn.setAttribute('aria-expanded', 'true');
  loadMath();
  typesetVisible();
  $('helpClose').focus();
}
function closeHelp() {
  help.hidden = true;
  helpBtn.setAttribute('aria-expanded', 'false');
  helpBtn.focus();
}
helpBtn.addEventListener('click', () => (help.hidden ? openHelp() : closeHelp()));
$('helpClose').addEventListener('click', closeHelp);
