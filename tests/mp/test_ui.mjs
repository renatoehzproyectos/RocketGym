// multiplayer.js en jsdom (DOM real, física real, Peer simulado): menú, crear sala, HUD, hooks, dibujado del host y rechazo al unirse.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import { loadPhysics } from '../gym/sim.mjs';
import * as spawns from '../../src/core/spawns.js';
globalThis.location = { search: '' };
const { createContainment } = await import('../../src/core/containment.js');
const { rsToThreeInto, rsRotToThreeQuat } = await import('../../src/core/coords.js');
const THREE = await import('three');

const dom = new JSDOM('<body><button id="mp-match-button"></button><div id="start-menu"></div></body>', { pretendToBeVisual: true, url: 'http://localhost/' });
const w = dom.window;
const errors = []; w.addEventListener('error', (e) => errors.push(e.error || e.message));
for (const k of ['document', 'navigator']) Object.defineProperty(globalThis, k, { value: w[k], configurable: true });
Object.assign(globalThis, { window: w, localStorage: w.localStorage, requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 16) });
w.localStorage.setItem('rp-username', 'Tester');
w.RLSpawns = spawns;

// Peer simulado: escuchar con id fijo funciona; connect a un id inexistente -> error peer-unavailable
const listeners = new Map(); let bridge = null;
class FakePeer {
  constructor(id) { this.h = {}; this.id = id; if (id) { if (listeners.has(id)) setTimeout(() => this.h.error && this.h.error({ type: 'unavailable-id' }), 1); else { listeners.set(id, this); } } setTimeout(() => this.h.open && this.h.open(this.id || 'x'), 1); }
  on(ev, f) { this.h[ev] = f; }
  connect(addr) {
    if (bridge) {
      const c = bridge.connect(addr), d = { get open() { return c.open; }, send: (m) => c.send(m), close: () => c.close(), on(ev, f) { if (ev === 'open') c.onopen = f; else if (ev === 'data') c.onmessage = f; else if (ev === 'close') c.onclose = f; } };
      c.onerror = (e) => this.h.error && this.h.error({ type: e.type, message: 'Could not connect to peer ' + addr });
      return d;
    }
    const c = { open: false, on() {} }; setTimeout(() => this.h.error && this.h.error({ type: 'peer-unavailable', message: 'Could not connect to peer ' + addr }), 5); return c; }
  destroy() { if (this.id && listeners.get(this.id) === this) listeners.delete(this.id); this.destroyed = true; }
}
w.Peer = FakePeer; globalThis.Peer = FakePeer;

const M = await loadPhysics(); const carId = M.addCar(0);
const carMesh = new THREE.Group(); for (let i = 0; i < 3; i++) carMesh.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
const scene = new THREE.Scene(); scene.add(carMesh);
const { containCar } = createContainment({ Module: M, carId, state: { curr: { carPos: { x: 0, y: 0, z: 17 } } } });
const toasts = [];
w.RS = { THREE, scene, camera: new THREE.PerspectiveCamera(), Module: M, carId, carMesh, ball: new THREE.Group(), hooks: { controls: null, frame: null, tick: null, kickoff: null },
  rsToThreeInto, rsRotToThreeQuat, showToast: (m) => toasts.push(m), containCar, getState: () => ({ boost: 0 }), updateCamera() {}, refreshState() {} };

for (const f of ['mp_core', 'mp_world', 'mp_session', 'mp_match']) { const m = await import(`../../src/modes/${f}.js`); }
Object.assign(globalThis, { MPCore: w.MPCore, MPWorld: w.MPWorld, MPSession: w.MPSession, MPMatch: w.MPMatch });   // los módulos UMD cuelgan de window (jsdom)
assert.ok(globalThis.MPCore && globalThis.MPSession && globalThis.MPWorld, 'módulos cargados');
await import('../../src/modes/multiplayer.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => w.document.getElementById(id);

$('mp-match-button').click(); await sleep(50);
assert.ok($('mp-match-panel'), 'panel abierto');
assert.match($('mp-match-panel').textContent, /4 vs 4/);
[...$('mp-match-panel').querySelectorAll('button')].find((b) => b.textContent === 'Crear sala privada').click(); await sleep(100);
assert.ok(w.__mp.active && w.__mp.role === 'host'); assert.equal(w.__mpRole, 'host');
assert.ok(!$('start-menu'), 'menú cerrado');
assert.match($('mp-top-bar').textContent, /\d{5}/); assert.match($('mp-top-bar').textContent, /1\/8/);
assert.match($('mp-roster').textContent, /Tester/);
// hooks: un frame y varios ticks de host sin errores
for (let i = 0; i < 300; i++) { w.RS.hooks.controls({ throttle: 1 }, 0.016); M.step(1); w.RS.hooks.tick(); if (i % 50 === 0) w.RS.hooks.frame(0.016, {}); }
w.RS.hooks.kickoff();
assert.equal(w.__mp.players().length, 1); assert.deepEqual(w.__mp.tagTargets(), []);
// nombre malicioso: se muestra como texto, nunca como HTML
w.localStorage.setItem('rp-username', '<img src=x onerror=alert(1)>');
$('mp-top-bar').querySelectorAll('button').forEach((b) => { if (b.textContent === 'Copiar') b.click(); });
assert.equal($('mp-top-bar').querySelectorAll('img').length, 0);
console.log('ok - host: menú → crear sala → HUD, hooks controls/tick/kickoff/frame sin errores');

// unirse a una sala inexistente: mensaje claro, el juego solo sigue vivo (no se congela)
w.__mp.session.leave();
$('mp-match-button').click(); await sleep(30);
const inp = $('mp-match-panel').querySelector('.mmp-code-row input'); inp.value = '99999';
[...$('mp-match-panel').querySelectorAll('button')].find((b) => b.textContent === 'Unirse').click();
await sleep(100);
assert.equal(w.__mp.simulates, true, 'mientras conecta sigue la física local');
await sleep(2500);
assert.match($('mp-top-bar').textContent, /No existe una sala/, $('mp-top-bar').textContent);
assert.equal(w.__mp.active, false);
console.log('ok - unirse a sala inexistente: "No existe una sala con ese código" y el juego sigue funcionando');

// ---- invitado real (multiplayer.js) contra un host real (sesión + .wasm) con 3 jugadores más, por la red simulada
const { createNet } = await import('./net.mjs');
const { makeClient, stepClient, randomInput } = await import('./cluster.mjs');
const net = createNet({ latency: 30, jitter: 10, loss: 0.02, seed: 4 });
net.now = performance.now(); bridge = net.transport('ui');
const hostC = await makeClient(net, 'H'); const others = [await makeClient(net, 'O1'), await makeClient(net, 'O2'), await makeClient(net, 'O3')];
const code = hostC.sess.host('31337'); net.advance(net.now + 50);
others.forEach((o) => o.sess.join(code));
const all = [hostC, ...others]; let last = performance.now(), k = 0;
const pump = setInterval(() => { const t = performance.now(), dt = t - last; last = t; net.advance(t); if (k++ % 30 === 0) all.forEach(randomInput); all.forEach((c) => stepClient(c, net, dt)); }, 8);
$('mp-match-button').click(); await sleep(30);
$('mp-match-panel').querySelector('.mmp-code-row input').value = code;
[...$('mp-match-panel').querySelectorAll('button')].find((b) => b.textContent === 'Unirse').click();
await sleep(1500);
assert.equal(w.__mp.role, 'guest'); assert.equal(w.__mp.simulates, false);
assert.match($('mp-top-bar').textContent, /5\/8/, $('mp-top-bar').textContent);
assert.equal(hostC.sess.roster.size, 5);
const hostBefore = w.RS.carMesh.position.clone();
for (let i = 0; i < 90; i++) { w.RS.hooks.controls({ throttle: 1, boost: true }, 0.016); w.RS.hooks.frame(0.016, {}); await sleep(16); }
const vis = w.RS.scene.children.filter((o) => o.name === 'mpCar' && o.visible);
assert.equal(vis.length, 4, 'se dibujan los 4 coches ajenos');
assert.ok(vis.every((m) => Number.isFinite(m.position.x + m.position.y + m.position.z)));
assert.equal(w.__mp.tagTargets().length, 4);
assert.ok(w.RS.carMesh.position.distanceTo(hostBefore) > 0.5, 'mi coche se mueve con el estado de red');
const myTeam = hostC.sess.roster.list().find((p) => p.name === 'Tester').team;
assert.ok(myTeam === 0 || myTeam === 1);
console.log('ok - invitado real: 5/8 en sala, dibuja 4 coches ajenos + el propio interpolados, nombres y cámara sin errores');
// el host se va: el invitado de la UI (o un bot) hereda y todo sigue sin errores
hostC.sess.leave(); hostC.alive = false;
await sleep(9000);
assert.ok(w.__mp.active, 'sigue en partida tras la migración');
for (let i = 0; i < 30; i++) { w.RS.hooks.controls({ throttle: 1 }, 0.016); w.RS.hooks.frame(0.016, {}); await sleep(16); }
console.log('ok - el host cierra: el invitado de la UI sobrevive a la migración (rol ' + w.__mp.role + ') sin errores');
// ---- JUGAR MULTIJUGADOR sin código: sin salas crea una pública (90000) y aparece la barra con su código
w.__mp.session.leave(); await sleep(50);
net.listeners.clear();   // la red simulada queda sin salas
$('mp-match-button').click(); await sleep(30);
assert.match($('mp-match-panel').textContent, /JUGAR MULTIJUGADOR/);
[...$('mp-match-panel').querySelectorAll('button')].find((b) => b.textContent === 'JUGAR MULTIJUGADOR').click();
await sleep(300);
assert.match($('mp-top-bar').textContent, /Buscando|Creando|Partida pública/);
await sleep(2500);
assert.equal(w.__mp.role, 'host'); assert.match($('mp-top-bar').textContent, /Partida pública/); assert.match($('mp-top-bar').textContent, /90000/);
console.log('ok - JUGAR MULTIJUGADOR sin salas: barra "Buscando…" y crea la sala pública 90000');
clearInterval(pump);
for (const c of all) assert.deepEqual(c.errors, [], c.name);
assert.deepEqual(errors, [], 'sin errores no capturados');
process.exit(0);
