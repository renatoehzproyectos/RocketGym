// Mechanics Trainer: Fast Aerial, Half Flip y Speed Flip. Coloca el auto en un escenario fijo, cuenta 3-2-1, graba cada
// tick de física (entradas + estado) y puntúa con MechanicsCore (src/modes/mechanics_core.js, probado contra el .wasm real).
import './mechanics_core.js';
import { $, h, esc, whenRS, addMenuButton, createSession, flash, store } from '../ui/trainer-kit.js';

const Core = window.MechanicsCore;
const STORE = store('rocketgym.mechanics.v1');
const PAD_RESPAWN = 4.6;          // s: los pads de boost pequeños tardan 4 s en reaparecer y el .wasm no puede reiniciarlos
const COUNTDOWN = 3;
const KEYS_HELP = 'W/S: acelerar o inclinar · A/D: girar · Q/E: air roll · ESPACIO: salto · SHIFT: boost';

let THREE = null, RS = null;
let S = null;                      // estado de la sesión

const session = createSession({
  controls: (ctl, dt) => onControls(ctl, dt),
  tick: () => onTick(),
  frame: () => onFrame(),
  reset: () => retry(),
});

// ---------------------------------------------------------------- escenario en el mundo
function placeScenario(sc) {
  const M = RS.Module, id = RS.carId, c = sc.car;
  M.resetBall();
  M.setBallState(sc.ball.x, sc.ball.y, sc.ball.z, 0, 0, 0);
  M.setCarPose(id, c.x, c.y, 17, c.yawRad, Math.cos(c.yawRad) * c.v, Math.sin(c.yawRad) * c.v, 0);
  M.setCarBoost(id, c.boost);
  M.setCarControls(id, 0, 0, 0, 0, 0, false, false, false);
}

// ---------------------------------------------------------------- marcadores 3D (UU -> metros, Y arriba)
function uuToWorld(x, y, z, out) { return RS.rsToThreeInto(x, y, z, out); }
function clearMarkers() {
  if (!S || !S.markers) return;
  S.markers.forEach((m) => { RS.scene.remove(m); m.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); });
  S.markers = [];
}
function buildMarkers(sc) {
  clearMarkers();
  const U = RS.UU_TO_M, tmp = { x: 0, y: 0, z: 0 };
  const m = sc.marker || {};
  const mat = (color, op) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide });
  if (m.kind === 'pillar' && sc.target) {
    const g = new THREE.CylinderGeometry(0.9, 0.9, 40 * U * 20, 24, 1, true);
    const mesh = new THREE.Mesh(g, mat(0xff9a1f, 0.35));
    uuToWorld(sc.car.x + sc.target.x * m.dist, sc.car.y + sc.target.y * m.dist, 400, tmp);
    mesh.position.set(tmp.x, tmp.y, tmp.z);
    RS.scene.add(mesh); S.markers.push(mesh);
  }
  if (m.kind === 'ring') {
    // medidor de altura al costado del auto: poste con marcas cada 250 uu y banda verde desde la altura objetivo
    const grp = new THREE.Group();
    const px = sc.car.x + 650, py = sc.car.y + 400;
    uuToWorld(px, py, 0, tmp); grp.position.set(tmp.x, tmp.y, tmp.z);
    const poleH = 1200 * U;
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.12, poleH, 0.12), mat(0x9ed8ff, 0.7)); pole.position.y = poleH / 2; grp.add(pole);
    for (let a = 250; a <= 1250; a += 250) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.08), mat(a === 1000 ? 0x4ade80 : 0x9ed8ff, a === 1000 ? 1 : 0.7));
      tick.position.y = a * U; grp.add(tick);
    }
    const band = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.06 * 40), mat(0x4ade80, 0.18)); band.position.y = 1000 * U; band.rotation.x = Math.PI / 2; grp.add(band);
    RS.scene.add(grp); S.markers.push(grp);
  }
}

// ---------------------------------------------------------------- UI
function buildUI() {
  const root = h('div', { id: 'mt-root', className: 'tk-root' });
  root.innerHTML = `
    <div id="mt-card" class="tk-card"></div>
    <button id="mt-exit" class="tk-btn alt tk-exit"><span>SALIR</span></button>
    <div id="mt-hud" class="tk-hud tk-hidden"><div id="mt-hud-main" class="tk-hud-main"></div><div id="mt-hud-sub" class="tk-hud-sub"></div></div>
    <div id="mt-pop" class="tk-pop"></div><div id="mt-count" class="tk-count"></div>`;
  document.body.appendChild(root);
  $('mt-exit').addEventListener('click', exitTrainer);
}
const card = () => $('mt-card');
const hud = (main, sub) => { $('mt-hud').classList.remove('tk-hidden'); $('mt-hud-main').textContent = main; $('mt-hud-sub').textContent = sub || ''; };

function statsOf(id) { const all = STORE.load({}); return all[id] || { best: 0, attempts: 0, recent: [] }; }
function recordScore(id, score) {
  const all = STORE.load({});
  const s = all[id] || { best: 0, attempts: 0, recent: [] };
  s.attempts++; s.best = Math.max(s.best, score); s.recent = s.recent.concat(score).slice(-10);
  all[id] = s; STORE.save(all);
  return s;
}
const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);

function showMenu() {
  S.phase = 'menu';
  clearMarkers();
  RS.sim.lockInput = true; RS.sim.timeScale = 1;
  $('mt-hud').classList.add('tk-hidden');
  const cur = Core.MECHANICS[S.mech];
  const st = statsOf(S.mech);
  const mechs = Object.values(Core.MECHANICS);
  card().innerHTML = `
    <div class="tk-title">MECHANICS TRAINER</div>
    <div class="tk-sub">${esc(cur.desc)}</div>
    <div class="tk-row" id="mt-tabs">${mechs.map((m) => `<button class="tk-btn ${m.id === S.mech ? 'sel' : 'alt'}" data-m="${m.id}"><span>${m.label}<small>${esc(m.short)}</small></span></button>`).join('')}</div>
    <ol class="tk-steps">${cur.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    <div class="tk-stats"><div><b>${st.best}</b><small>MEJOR</small></div><div><b>${avg(st.recent)}</b><small>PROM. 10</small></div><div><b>${st.attempts}</b><small>INTENTOS</small></div><div><b>${S.slow ? '×0.5' : '×1'}</b><small>VELOCIDAD</small></div></div>
    <div class="tk-row"><button id="mt-go" class="tk-btn go"><span>EMPEZAR</span></button><button id="mt-slow" class="tk-btn alt"><span>SLOW-MO</span></button></div>
    <div class="tk-hint">${KEYS_HELP}. R = repetir al instante.</div>`;
  card().classList.remove('tk-hidden');
  card().querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { S.mech = b.dataset.m; showMenu(); }));
  $('mt-go').addEventListener('click', () => startCountdown());
  $('mt-slow').addEventListener('click', () => { S.slow = !S.slow; showMenu(); });
}

function showResult(r) {
  const g = Core.GRADE[r.grade];
  const st = recordScore(S.mech, r.score);
  $('mt-hud').classList.add('tk-hidden');   // el resultado ya muestra la nota; el HUD taparía la tarjeta
  card().innerHTML = `
    <div class="tk-row" style="margin-top:0;align-items:center"><div class="tk-letter" style="color:${g.color}">${g.label}</div>
      <div style="flex:none;text-align:right"><div class="tk-title">${r.score}<small style="font-size:14px"> / 100</small></div><div class="tk-sub">MEJOR ${st.best} · PROM. ${avg(st.recent)}</div></div></div>
    <div class="tk-checks">${r.checks.map((c) => `<div class="${c.state}"><span>${c.state === 'ok' ? '✔' : c.state === 'fail' ? '✖' : '◐'} ${esc(c.label)}<small>${esc(c.detail)}</small></span><span>${c.pts}/${c.max}</span></div>`).join('')}</div>
    ${r.tips.length ? `<div class="tk-tips">${r.tips.slice(0, 3).map(esc).join('<br>')}</div>` : ''}
    <div class="tk-row"><button id="mt-again" class="tk-btn go"><span>REINTENTAR (R)</span></button><button id="mt-change" class="tk-btn alt"><span>CAMBIAR</span></button></div>`;
  card().classList.remove('tk-hidden');
  $('mt-again').addEventListener('click', retry);
  $('mt-change').addEventListener('click', showMenu);
}

// ---------------------------------------------------------------- flujo de intentos
function nextSide() {
  const m = Core.MECHANICS[S.mech];
  if (!m.scenario.mirror) return 'left';
  S.side = S.side === 'left' ? 'right' : 'left';
  return S.side;
}

function startCountdown() {
  const side = nextSide();
  S.scenario = Core.buildScenario(S.mech, side);
  S.attempt = null; S.phase = 'countdown';
  card().classList.add('tk-hidden');
  RS.sim.lockInput = true; RS.sim.timeScale = 1;
  placeScenario(S.scenario);
  buildMarkers(S.scenario);
  RS.ball.visible = true;
  S.cdLeft = COUNTDOWN; S.cdShown = null;
  // los pads de boost del saque se vuelven a llenar solo con el tiempo: esperar si el último intento fue reciente
  S.padWait = S.mech === 'speedflip' ? Math.max(0, PAD_RESPAWN - (S.simT - S.lastGoT)) : 0;
  hud(Core.MECHANICS[S.mech].label, S.scenario.side === 'right' && Core.MECHANICS[S.mech].scenario.mirror ? 'SAQUE DERECHO' : (Core.MECHANICS[S.mech].scenario.mirror ? 'SAQUE IZQUIERDO' : ''));
}

function retry() {
  if (!S || S.phase === 'menu') return;
  startCountdown();
}

function go() {
  S.phase = 'run';
  S.lastGoT = S.simT;
  S.attempt = Core.createAttempt(S.mech, S.scenario);
  S.runTicks = 0;
  RS.sim.lockInput = false;
  RS.sim.timeScale = S.slow ? 0.5 : 1;
  flash($('mt-count'), 'GO!');
  hud(Core.MECHANICS[S.mech].label, 'EN CURSO');
}

function finishAttempt() {
  S.phase = 'result';
  RS.sim.timeScale = 1;
  const r = S.attempt.result();
  r.side = S.scenario.side;
  S.last = r;
  const g = Core.GRADE[r.grade];
  flash($('mt-pop'), `<b style="color:${g.color}">${g.label}</b><small>${r.score} PUNTOS</small>`);
  showResult(r);
}

// ---------------------------------------------------------------- hooks (controls -> tick -> frame)
function onControls(ctl, dt) {
  if (!S) return;
  if (S.phase === 'countdown') {
    // sin entradas durante la cuenta (lockInput) y cuenta regresiva en tiempo real
    if (S.padWait > 0) { S.padWait -= dt; hud(Core.MECHANICS[S.mech].label, 'ESPERANDO BOOSTS…'); return; }
    S.cdLeft -= dt;
    const n = Math.ceil(S.cdLeft);
    if (n !== S.cdShown && n > 0) { S.cdShown = n; flash($('mt-count'), String(n)); }
    if (S.cdLeft <= 0) go();
  } else if (S.phase === 'run' && window.__trainerInput) {
    Object.assign(ctl, window.__trainerInput(S.attempt.frames.length / 120));   // gancho de pruebas (tests/e2e/smoke.py)
  }
}

function onTick() {
  if (!S) return;
  S.simT += 1 / 120;
  if (S.phase !== 'run') return;
  const t = S.runTicks++ / 120;
  const f = Core.snapshotFrame(RS.Module, RS.carId, RS.ctl, t);
  if (S.attempt.push(f)) finishAttempt();
}

function onFrame() {
  if (!S || S.phase !== 'run') return;
  const fr = S.attempt.frames;
  const last = fr[fr.length - 1];
  if (!last) return;
  if (S.mech === 'fastaerial') hud('FAST AERIAL', 'ALTURA ' + Math.round(last.pos.z) + ' / 1000 UU');
  else hud(Core.MECHANICS[S.mech].label, last.onGround ? 'EN EL SUELO' : 'EN EL AIRE ' + (S.attempt.jumped ? '' : ''));
}

// ---------------------------------------------------------------- ciclo de vida
function enter() {
  RS = window.RS; THREE = RS.THREE;
  if (!session.enter()) return;
  S = { phase: 'menu', mech: 'fastaerial', side: 'right', slow: false, markers: [], simT: 0, lastGoT: -99, runTicks: 0 };
  buildUI();
  RS.ball.visible = true;
  showMenu();
}

function exitTrainer() {
  if (!session.active) return;
  clearMarkers();
  const root = $('mt-root'); if (root) root.remove();
  S = null;
  session.exit();
}

function boot() {
  addMenuButton({ id: 'mech-button', label: 'MECHANICS TRAINER', slot: 3, from: 'rgba(200,60,150,.96)', to: 'rgba(120,30,95,.96)', onClick: () => whenRS(enter) });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

window.MechanicsTrainer = { launch: () => whenRS(enter), exit: exitTrainer, isActive: () => session.active, state: () => S };
