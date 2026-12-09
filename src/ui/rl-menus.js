// Menús de Rocket League: menú principal (lista izquierda + submenú + NEWS), TRAINING, pausa (Esc) y marcador (Tab).
// Son una "fachada": los botones reales de cada modo siguen en el DOM (ocultos) y estos menús les hacen click().
import { toggleMenu } from '../input/gamepad.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const press = (id) => { const b = $(id); if (b) b.click(); };
const has = (id) => !!$(id);

const ICON = {
  free: '<svg viewBox="0 0 48 48"><path d="M6 36l14-6 4-14 4 14 14 6-14 2-4 8-4-8z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>',
  custom: '<svg viewBox="0 0 48 48"><path d="M12 38L34 10M30 8l10 10M8 34l6 6" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>',
  aerial: '<svg viewBox="0 0 48 48"><path d="M24 6c-4 6-12 8-18 6 2 8 8 12 12 12l6 10 6-10c4 0 10-4 12-12-6 2-14 0-18-6z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>',
  mech: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="8" fill="none" stroke="currentColor" stroke-width="4"/><path d="M24 4v8M24 36v8M4 24h8M36 24h8M10 10l6 6M32 32l6 6M38 10l-6 6M16 32l-6 6" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>',
  gym: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="16" fill="none" stroke="currentColor" stroke-width="3"/><path d="M24 14l9 7-3 11H18l-3-11z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>',
};

// ---------------------------------------------------------------- menú principal
function initMain() {
  const menu = $('start-menu'); if (!menu) return;
  const mp = $('mp-status'); if (mp) menu.appendChild(mp);          // el estado del multijugador se queda visible
  const ITEMS = [
    { label: 'PLAY', sub: [['FREE PLAY', 'play-button'], ['PLAY ONLINE', 'mp-match-button'], ['BOTS + COACH', 'gym-button']] },
    { label: 'TRAINING', run: () => openTraining() },
    { label: 'OPTIONS', run: () => toggleMenu(true) },
  ];
  const root = el('div', 'rl-mm'), left = el('div', 'rl-mm-l'), right = el('div', 'rl-mm-r');
  root.append(left, right); menu.appendChild(root);
  let sel = 0, subSel = -1;
  const run = (it) => { if (it.run) it.run(); };
  function draw() {
    left.innerHTML = ''; right.innerHTML = '';
    ITEMS.forEach((it, i) => {
      const b = el('button', 'rl-mi' + (i === sel && subSel < 0 ? ' sel' : '') + (i === sel ? ' cur' : ''), '<span>' + it.label + '</span>');
      b.onmouseenter = () => { if (sel !== i || subSel >= 0) { sel = i; subSel = -1; draw(); } };
      b.onclick = () => { if (it.sub) { sel = i; subSel = 0; draw(); } else run(it); };
      left.appendChild(b);
    });
    const it = ITEMS[sel];
    (it.sub || []).filter(([, id]) => has(id)).forEach(([label, id], j) => {
      const b = el('button', 'rl-si' + (j === subSel ? ' sel' : ''), '<span>' + label + '</span>');
      b.onmouseenter = () => { if (subSel !== j) { subSel = j; draw(); } };
      b.onclick = () => press(id);
      right.appendChild(b);
    });
  }
  draw();
  // NEWS (derecha): controles del juego
  const rows = [['W A S D', 'Drive'], ['SPACE', 'Jump / Dodge'], ['SHIFT', 'Boost'], ['Q / E', 'Air Roll'], ['CTRL', 'Powerslide'], ['C', 'Ball Cam'], ['R', 'Reset Ball'], ['B', 'Infinite Boost'], ['ESC', 'Pause']];
  menu.appendChild(el('div', 'rl-news', '<div class="nw-tab">NEWS</div><div class="nw-hd"><b>ROCKET GYM</b><span>Train like a pro</span></div><div class="nw-body"><h4>CONTROLS</h4>' +
    rows.map(([k, v]) => '<div class="nw-r"><kbd>' + k + '</kbd><span>' + v + '</span></div>').join('') + '</div>'));
  window.addEventListener('keydown', (e) => {
    if (!$('start-menu') || document.querySelector('#cui-root.open') || $('rl-train')) return;
    const subs = (ITEMS[sel].sub || []).filter(([, id]) => has(id));
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      const d = e.code === 'ArrowDown' ? 1 : -1;
      if (subSel >= 0) subSel = (subSel + d + subs.length) % subs.length; else { sel = (sel + d + ITEMS.length) % ITEMS.length; }
      draw(); e.preventDefault();
    } else if ((e.code === 'ArrowRight') && subs.length) { subSel = 0; draw(); }
    else if (e.code === 'ArrowLeft' || e.code === 'Escape') { subSel = -1; draw(); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (subSel >= 0 && subs[subSel]) press(subs[subSel][1]); else if (subs.length) { subSel = 0; draw(); } else run(ITEMS[sel]);
      e.preventDefault();
    }
  });
}

// ---------------------------------------------------------------- TRAINING (ventana con mosaicos)
function openTraining() {
  if ($('rl-train')) return;
  const wide = [['FREE PLAY', 'play-button', 'free'], ['CUSTOM TRAINING', 'shots-button', 'custom']].filter(([, id]) => has(id));
  const small = [['AERIAL', 'ar-button', 'aerial'], ['MECHANICS', 'mech-button', 'mech'], ['GYM', 'gym-button', 'gym']].filter(([, id]) => has(id));
  const tile = ([label, id, ic], cls) => '<button class="tr-t ' + cls + '" data-id="' + id + '"><i>' + ICON[ic] + '</i><span>' + label + '</span></button>';
  const m = el('div', 'rl-modal'); m.id = 'rl-train';
  m.innerHTML = '<div class="rl-win"><div class="w-t"><span>TRAINING</span><button class="w-x" data-x="1" aria-label="Close">&#10005;</button></div><div class="tr-g">' +
    wide.map((t, i) => tile(t, 'wide' + (i === 0 ? ' sel' : ''))).join('') + small.map((t) => tile(t, 'small')).join('') + '</div></div>';
  m.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) { if (e.target === m) m.remove(); return; }
    if (b.dataset.x) m.remove(); else { m.remove(); press(b.dataset.id); }
  });
  const tiles = [...m.querySelectorAll('.tr-t')];
  const setSel = (t) => { tiles.forEach((x) => x.classList.toggle('sel', x === t)); };
  tiles.forEach((t) => { t.onmouseenter = () => setSel(t); });
  const nearest = (dir) => {
    const cur = m.querySelector('.tr-t.sel') || tiles[0], c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    let best = null, bd = 1e9;
    tiles.forEach((t) => { if (t === cur) return; const r = t.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, dx = x - cx, dy = y - cy;
      const ok = dir === 'R' ? dx > 4 && Math.abs(dy) < c.height / 2 : dir === 'L' ? dx < -4 && Math.abs(dy) < c.height / 2 : dir === 'D' ? dy > 4 : dy < -4;
      if (!ok) return; const d = (dir === 'R' || dir === 'L') ? Math.abs(dx) : Math.abs(dy) * 4 + Math.abs(dx); if (d < bd) { bd = d; best = t; } });
    return best;
  };
  const onKey = (e) => {
    const dir = { ArrowRight: 'R', ArrowLeft: 'L', ArrowDown: 'D', ArrowUp: 'U' }[e.code];
    if (e.code === 'Escape') { m.remove(); window.removeEventListener('keydown', onKey, true); e.stopPropagation(); }
    else if (dir) { const n = nearest(dir); if (n) setSel(n); e.preventDefault(); e.stopPropagation(); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { const t = m.querySelector('.tr-t.sel'); if (t) { m.remove(); window.removeEventListener('keydown', onKey, true); press(t.dataset.id); } e.preventDefault(); e.stopPropagation(); }
  };
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(m);
}

// ---------------------------------------------------------------- PAUSA (Esc)
let paused = false, prevPaused = false, pauseEl = null, pSel = 0;
const mpActive = () => !!window.__mpRole;
function pauseItems() { return [['RESUME GAME', resume], ['RESET BALL', () => { if (window.RS) window.RS.resetBall(); resume(); }], ['OPTIONS', () => toggleMenu(true)], ['EXIT TO MAIN MENU', () => location.reload()]]; }
function drawPause() {
  pauseEl.querySelector('.p-list').innerHTML = '';
  pauseItems().forEach(([label, fn], i) => {
    const b = el('button', 'rl-pi' + (i === pSel ? ' sel' : ''), '<span>' + label + '</span>');
    b.onmouseenter = () => { if (pSel !== i) { pSel = i; drawPause(); } };
    b.onclick = fn; pauseEl.querySelector('.p-list').appendChild(b);
  });
}
function openPause() {
  if (paused || $('start-menu')) return;
  paused = true; pSel = 0;
  const RS = window.RS; if (RS && !mpActive()) { prevPaused = RS.sim.paused; RS.sim.paused = true; }
  pauseEl = el('div', 'rl-pause', '<div class="p-hint">PRESS R TO RESET BALL</div><div class="rl-win p-win"><div class="w-t"><span>PAUSED</span></div><div class="p-list"></div></div>');
  document.body.appendChild(pauseEl); drawPause();
}
function resume() {
  if (!paused) return; paused = false;
  const RS = window.RS; if (RS && !mpActive()) RS.sim.paused = prevPaused;
  if (pauseEl) pauseEl.remove(); pauseEl = null;
}
window.addEventListener('keydown', (e) => {
  if (!paused || document.querySelector('#cui-root.open')) return;
  if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { const n = pauseItems().length; pSel = (pSel + (e.code === 'ArrowDown' ? 1 : n - 1)) % n; drawPause(); e.preventDefault(); }
  else if (e.code === 'Enter' || e.code === 'NumpadEnter') { pauseItems()[pSel][1](); e.preventDefault(); }
});

// ---------------------------------------------------------------- MARCADOR (mantener Tab)
let sbd = null;
function readMatch() {
  const q = (s) => { const n = document.querySelector('#gym .rl-sb ' + s); return n ? n.textContent.trim() : null; };
  const sub = document.querySelector('#gym .rl-sub'), opp = sub ? sub.textContent.split(' · ')[0].split(' + ').filter(Boolean) : [];
  return { b: parseInt(q('.tm.b'), 10) || 0, o: parseInt(q('.tm.o'), 10) || 0, clock: q('.clock') || '5:00', opp };
}
function sbRows(name, goals, cls) {
  return '<div class="sb-r ' + cls + '"><i></i><span class="n">' + name + '</span><span>' + goals * 100 + '</span><span>' + goals + '</span><span>0</span><span>0</span><span>0</span><span>&mdash;</span></div>';
}
function showSb() {
  if (sbd || paused || $('start-menu')) return;
  const m = readMatch(), me = (localStorage.getItem('rp-username') || 'PLAYER').toUpperCase();
  const head = '<div class="sb-h"><span class="n"></span><span>SCORE</span><span>GOALS</span><span>ASSISTS</span><span>SAVES</span><span>SHOTS</span><span>PING</span></div>';
  sbd = el('div', 'rl-sbd', '<div class="sb-top"><b class="b">' + m.b + '</b><span>' + m.clock + '</span><b class="o">' + m.o + '</b></div>' +
    '<div class="sb-team b"><h3><em>1</em> BLUE</h3>' + head + sbRows(me, m.b, 'b') + '</div>' +
    '<div class="sb-team o"><h3><em>2</em> ORANGE</h3>' + head + (m.opp.length ? m.opp.map((n) => sbRows(n.toUpperCase(), m.o, 'o')).join('') : '') + '</div>');
  document.body.appendChild(sbd);
}
function hideSb() { if (sbd) sbd.remove(); sbd = null; }
window.addEventListener('keydown', (e) => { if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) showSb(); } });
window.addEventListener('keyup', (e) => { if (e.code === 'Tab') hideSb(); });
window.addEventListener('blur', hideSb);

// Esc / botón Options del mando / ⚙ táctil
window.RLMenus = { escape() { if ($('start-menu')) return; if (paused) resume(); else openPause(); }, isPaused: () => paused };

export function initRlMenus() { initMain(); }
