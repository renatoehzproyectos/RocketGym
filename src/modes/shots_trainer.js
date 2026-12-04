// Shot Maps (estilo mapas del workshop de BakkesMod): elige DESDE dónde sales (punto de salida) y HACIA qué zona del arco
// tiras (cuadrícula 3×3 pintada en el arco). Cada intento se puntúa; hay estadísticas por punto y mapa de calor de goles.
// Puntos propios: en "Libre" pulsa P (o el botón) para guardar el instante actual (auto + pelota con velocidades).
import './shots_core.js';
import { $, h, esc, whenRS, addMenuButton, createSession, flash, store } from '../ui/trainer-kit.js';

const Sh = window.ShotsCore;
const STORE = store('rocketgym.shots.v1');
const COUNTDOWN = 1.2;            // s de "LISTO" con auto y pelota congelados en su sitio
const NEXT_DELAY = 1.6;           // s entre el resultado y el siguiente intento (auto-repetir)

let THREE = null, RS = null, S = null;

const session = createSession({
  controls: (ctl, dt) => onControls(ctl, dt),
  tick: () => onTick(),
  frame: () => onFrame(),
  reset: () => retry(),
});

// ---------------------------------------------------------------- datos
const data = () => { const d = STORE.load({}); d.stats = d.stats || {}; d.custom = d.custom || []; return d; };
const allSpots = () => [Sh.FREE_SPOT].concat(Sh.SPOTS, data().custom);
const spotById = (id) => allSpots().find((s) => s.id === id) || Sh.SPOTS[0];
const targetLabel = (t) => (t === 'any' ? 'CUALQUIER ZONA' : t === 'rand' ? 'ALEATORIO' : Sh.CELL_NAMES[t]);

// ---------------------------------------------------------------- cuadrícula 3D en el arco
function buildGrid() {
  clearGrid();
  const U = RS.UU_TO_M, g = new THREE.Group();
  const zPlane = -Sh.GOAL_LINE_Y * U + 0.02;
  S.cells = [];
  for (let i = 0; i < 9; i++) {
    const c = Sh.cellCenter(i);
    const mat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.16, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(Sh.CELL_W * U * 0.96, Sh.CELL_H * U * 0.94), mat);
    m.position.set(c.x * U, c.z * U, zPlane);
    m.renderOrder = 20; g.add(m); S.cells.push(m);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0x9ed8ff, transparent: true, opacity: 0.9, depthTest: false }));
    edges.position.copy(m.position); edges.renderOrder = 21; g.add(edges);
  }
  RS.scene.add(g); S.grid = g;
  S.marks = new THREE.Group(); RS.scene.add(S.marks);
  paintTarget();
}
function clearGrid() {
  if (!S) return;
  [S.grid, S.marks].forEach((o) => { if (!o) return; RS.scene.remove(o); o.traverse((x) => { if (x.geometry) x.geometry.dispose(); if (x.material) x.material.dispose(); }); });
  S.grid = S.marks = null; S.cells = [];
}
function paintTarget() {
  if (!S.cells) return;
  S.cells.forEach((m, i) => {
    const isT = S.curTarget === i;
    m.material.color.setHex(isT ? 0x4ade80 : 0x38bdf8);
    m.material.opacity = isT ? 0.6 : 0.16;
  });
}
function addMark(res) {
  if (!S.marks || res.cell == null) return;
  const U = RS.UU_TO_M;
  const ok = res.outcome === 'hit';
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), new THREE.MeshBasicMaterial({ color: ok ? 0x4ade80 : (res.outcome === 'goal' ? 0x38bdf8 : 0xf87171) }));
  m.position.set(res.x * U, Math.max(0.2, res.z * U), -Sh.GOAL_LINE_Y * U + 0.1);
  S.marks.add(m);
  while (S.marks.children.length > 14) { const o = S.marks.children[0]; S.marks.remove(o); o.geometry.dispose(); o.material.dispose(); }
}

// ---------------------------------------------------------------- UI
function buildUI() {
  const root = h('div', { id: 'st-root', className: 'tk-root' });
  root.innerHTML = `
    <div id="st-card" class="tk-card"></div>
    <button id="st-exit" class="tk-btn alt tk-exit"><span>SALIR</span></button>
    <div id="st-hud" class="tk-hud tk-hidden"><div id="st-hud-main" class="tk-hud-main"></div><div id="st-hud-sub" class="tk-hud-sub"></div></div>
    <div id="st-pop" class="tk-pop"></div><div id="st-count" class="tk-count"></div>
    <div id="st-bar" class="tk-bar tk-hidden">
      <button class="tk-btn alt" id="st-b-menu"><span>MENÚ</span></button>
      <button class="tk-btn alt" id="st-b-retry"><span>REPETIR (R)</span></button>
      <button class="tk-btn alt" id="st-b-next"><span>SIGUIENTE (N)</span></button>
      <button class="tk-btn go" id="st-b-save"><span>GUARDAR (P)</span></button>
    </div>`;
  document.body.appendChild(root);
  $('st-exit').addEventListener('click', exitTrainer);
  $('st-b-menu').addEventListener('click', showMenu);
  $('st-b-retry').addEventListener('click', retry);
  $('st-b-next').addEventListener('click', nextSpot);
  $('st-b-save').addEventListener('click', saveSpot);
}
const hud = (main, sub) => { $('st-hud').classList.remove('tk-hidden'); $('st-hud-main').textContent = main; $('st-hud-sub').textContent = sub || ''; };

function heatHtml(stats) {
  const cells = stats ? stats.cells : new Array(9).fill(0);
  const mx = Math.max(1, ...cells);
  return `<div class="tk-heat">${cells.map((c, i) => `<div style="background:rgba(74,222,128,${(0.08 + 0.6 * c / mx).toFixed(2)})" title="${Sh.CELL_NAMES[i]}">${c || '·'}</div>`).join('')}</div>`;
}

function showMenu() {
  S.phase = 'menu'; clearTimeout(S.nextTimer);
  RS.sim.lockInput = true; RS.sim.timeScale = 1;
  $('st-hud').classList.add('tk-hidden'); $('st-bar').classList.add('tk-hidden');
  const d = data(), spots = allSpots(), cur = spotById(S.spotId), st = d.stats[S.spotId];
  const spotBtn = (s) => {
    const x = d.stats[s.id];
    return `<div class="tk-row" style="margin:0;gap:4px"><button class="tk-btn ${s.id === S.spotId ? 'sel' : 'alt'}" data-s="${s.id}" style="text-align:left"><span>${esc(s.name)}<small>${x && x.att ? Sh.pct(x) + '% · ' + x.hit + '/' + x.att + ' en el blanco' : esc(s.desc)}</small></span></button>${s.custom ? `<button class="tk-btn alt tk-spot-del" data-del="${s.id}"><span>✖</span></button>` : ''}</div>`;
  };
  $('st-card').innerHTML = `
    <div class="tk-title">SHOT MAPS</div>
    <div class="tk-sub">1) Elige desde dónde sales · 2) Elige a qué zona del arco tirar</div>
    <div class="tk-list">${spots.map(spotBtn).join('')}</div>
    <div class="tk-sub" style="margin-top:10px">ZONA OBJETIVO — ${esc(targetLabel(S.target))}</div>
    <div class="tk-grid">${Sh.CELL_NAMES.map((n, i) => `<button class="tk-btn ${S.target === i ? 'sel' : 'alt'}" data-t="${i}"><span>${n}</span></button>`).join('')}</div>
    <div class="tk-row"><button class="tk-btn ${S.target === 'any' ? 'sel' : 'alt'}" data-t="any"><span>CUALQUIERA</span></button><button class="tk-btn ${S.target === 'rand' ? 'sel' : 'alt'}" data-t="rand"><span>ALEATORIO</span></button><button class="tk-btn ${S.auto ? 'sel' : 'alt'}" id="st-auto"><span>AUTO-REPETIR</span></button></div>
    ${st && st.att ? `<div class="tk-sub" style="margin-top:10px">GOLES POR ZONA EN ESTE PUNTO (racha máx. ${st.bestStreak})</div>${heatHtml(st)}` : ''}
    <div class="tk-row"><button id="st-go" class="tk-btn go"><span>EMPEZAR · ${esc(cur.name)}</span></button></div>
    <div class="tk-hint">En "Libre" conduce y deja la pelota como quieras (rebote, aire…): pulsa P y ese momento se guarda como punto propio. R repite, N pasa al siguiente punto.</div>`;
  $('st-card').classList.remove('tk-hidden');
  $('st-card').querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => { S.spotId = b.dataset.s; showMenu(); }));
  $('st-card').querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => { const v = b.dataset.t; S.target = (v === 'any' || v === 'rand') ? v : +v; showMenu(); }));
  $('st-card').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); deleteSpot(b.dataset.del); }));
  $('st-auto').addEventListener('click', () => { S.auto = !S.auto; showMenu(); });
  $('st-go').addEventListener('click', () => { S.session = { att: 0, hit: 0 }; startAttempt(); });
}

// ---------------------------------------------------------------- flujo de intentos
function pickTarget() {
  if (S.target === 'rand') return Math.floor(Math.random() * 9);
  return S.target;
}

function startAttempt() {
  clearTimeout(S.nextTimer);
  S.spot = spotById(S.spotId);
  S.curTarget = S.spot.free ? 'any' : pickTarget();
  S.phase = 'countdown'; S.shot = null; S.cd = COUNTDOWN; S.runTicks = 0;
  $('st-card').classList.add('tk-hidden'); $('st-bar').classList.remove('tk-hidden');
  RS.sim.lockInput = true;
  Sh.applySpot(RS.Module, RS.carId, S.spot);
  RS.ball.visible = true;
  paintTarget();
  hud(S.spot.name.toUpperCase(), S.spot.free ? 'JUEGA LIBRE · P GUARDA EL PUNTO' : 'OBJETIVO: ' + targetLabel(S.curTarget));
  flash($('st-count'), 'LISTO');
  if (S.spot.free) go();   // en libre no hay cuenta ni se puntúa
}

function go() {
  S.phase = 'run'; S.runTicks = 0;
  RS.sim.lockInput = false;
  if (!S.spot.free) S.shot = Sh.createShot(S.spot, S.curTarget);
  if (!S.spot.free) flash($('st-count'), 'YA');
}

function retry() { if (S && S.phase !== 'menu') startAttempt(); }
function nextSpot() {
  if (!S || S.phase === 'menu') return;
  const list = allSpots(), i = list.findIndex((s) => s.id === S.spotId);
  S.spotId = list[(i + 1) % list.length].id;
  startAttempt();
}

function finish(res) {
  S.phase = 'result';
  const o = Sh.OUTCOMES[res.outcome];
  const d = data();
  d.stats[S.spotId] = Sh.addResult(d.stats[S.spotId], res);
  STORE.save(d);
  S.session.att++; if (res.outcome === 'hit') S.session.hit++;
  addMark(res);
  const extra = res.cell >= 0 ? Sh.CELL_NAMES[res.cell] + (res.speed ? ' · ' + Math.round(res.speed * 0.036) + ' km/h' : '') : '';
  flash($('st-pop'), `<b style="color:${o.color}">${o.label}</b><small>${esc(extra)}</small>`);
  const st = d.stats[S.spotId];
  hud(S.spot.name.toUpperCase(), `${S.session.hit}/${S.session.att} ESTA SESIÓN · RACHA ${st.streak}`);
  if (S.auto) S.nextTimer = setTimeout(() => { if (S && S.phase === 'result') startAttempt(); }, NEXT_DELAY * 1000);
}

function saveSpot() {
  if (!S) return;
  const d = data();
  const spot = Sh.spotFromState(RS.getState(), 'Mi punto ' + (d.custom.length + 1));
  d.custom.push(spot); STORE.save(d);
  flash($('st-pop'), `<b style="color:#ffd166">PUNTO GUARDADO</b><small>${esc(spot.name)} (aparece en el menú)</small>`);
}
function deleteSpot(id) {
  const d = data();
  d.custom = d.custom.filter((s) => s.id !== id); delete d.stats[id]; STORE.save(d);
  if (S.spotId === id) S.spotId = 'center';
  showMenu();
}

// ---------------------------------------------------------------- hooks
function onControls(ctl, dt) {
  if (S && S.phase === 'run' && window.__trainerInput) Object.assign(ctl, window.__trainerInput(S.runTicks / 120));   // gancho de pruebas
}
function onTick() {
  if (!S) return;
  if (S.phase === 'countdown') {
    Sh.applySpot(RS.Module, RS.carId, S.spot);           // mantener auto y pelota congelados en su sitio
    S.cd -= 1 / 120;
    if (S.cd <= 0) go();
  } else if (S.phase === 'run' && S.shot) {
    const b = RS.Module.getBallState();
    const res = S.shot.push(b.pos, S.runTicks / 120, b.vel);
    S.runTicks++;
    if (res) finish(res);
  } else if (S.phase === 'run') S.runTicks++;
}
function onFrame() {
  if (!S || S.phase !== 'run' || S.spot.free) return;
  const t = Math.pow(Math.sin(performance.now() / 260), 2);
  if (S.cells && typeof S.curTarget === 'number' && S.cells[S.curTarget]) S.cells[S.curTarget].material.opacity = 0.4 + 0.4 * t;
}
function onKey(e) {
  if (!S || e.repeat) return;
  if (e.code === 'KeyN') nextSpot();
  else if (e.code === 'KeyP') saveSpot();
}

// ---------------------------------------------------------------- ciclo de vida
function enter() {
  RS = window.RS; THREE = RS.THREE;
  if (!session.enter()) return;
  const d = data();
  S = { phase: 'menu', spotId: 'center', target: 'any', curTarget: 'any', auto: true, session: { att: 0, hit: 0 }, grid: null, marks: null, cells: [], runTicks: 0 };
  buildUI(); buildGrid();
  window.addEventListener('keydown', onKey);
  RS.ball.visible = true;
  showMenu();
}
function exitTrainer() {
  if (!session.active) return;
  clearTimeout(S.nextTimer);
  window.removeEventListener('keydown', onKey);
  clearGrid();
  const root = $('st-root'); if (root) root.remove();
  S = null;
  session.exit();
}

function boot() {
  addMenuButton({ id: 'shots-button', label: 'SHOT MAPS', slot: 4, from: 'rgba(230,170,30,.96)', to: 'rgba(160,100,0,.96)', onClick: () => whenRS(enter) });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

window.ShotsTrainer = { launch: () => whenRS(enter), exit: exitTrainer, isActive: () => session.active, state: () => S };
