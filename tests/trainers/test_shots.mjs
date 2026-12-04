// ShotsCore contra el .wasm real: geometría de la cuadrícula, validez de cada punto de salida y detección de un gol de verdad.
import assert from 'node:assert/strict';
import { makeWorld, loadShots } from './harness.mjs';
const Sh = loadShots();
let n = 0;
const ok = (c, msg) => { assert.ok(c, msg); n++; };

// ---- cuadrícula
ok(Sh.cellAt(0, Sh.GOAL_H / 2) === 4, 'centro del arco = celda 4');
ok(Sh.cellAt(-Sh.GOAL_HW + 10, Sh.GOAL_H - 10) === 0, 'esquina superior izquierda = 0 (izquierda = -X)');
ok(Sh.cellAt(Sh.GOAL_HW - 10, 10) === 8, 'esquina inferior derecha = 8');
ok(Sh.cellAt(Sh.GOAL_HW + 5, 100) === -1 && Sh.cellAt(0, Sh.GOAL_H + 5) === -1, 'fuera de la boca = -1');
for (let i = 0; i < 9; i++) { const c = Sh.cellCenter(i); ok(Sh.cellAt(c.x, c.z) === i, 'centro de celda ' + i); }

// ---- detección de cruce con interpolación
const shot = Sh.createShot(Sh.SPOTS[0], 4);
shot.push({ x: 0, y: 5000, z: 300 }, 1, { x: 0, y: 3000, z: 0 });
const r = shot.push({ x: 0, y: 5240, z: 300 }, 1.02, { x: 0, y: 3000, z: 0 });
ok(r && r.outcome === 'hit' && r.cell === 4, 'cruce al centro con objetivo 4 = hit');
const shot2 = Sh.createShot(Sh.SPOTS[0], 0);
shot2.push({ x: 0, y: 5000, z: 300 }, 1); const r2 = shot2.push({ x: 0, y: 5240, z: 300 }, 1.02);
ok(r2.outcome === 'goal' && r2.cell === 4, 'gol en otra celda = goal');
const shot3 = Sh.createShot(Sh.SPOTS[0], 'any');
ok(shot3.push({ x: 0, y: 100, z: 92 }, 9.5) && shot3.done.outcome === 'timeout', 'timeout');

// ---- estadísticas
let st = Sh.emptyStats();
st = Sh.addResult(st, { outcome: 'hit', cell: 4 }); st = Sh.addResult(st, { outcome: 'hit', cell: 4 }); st = Sh.addResult(st, { outcome: 'wide', cell: -1 });
ok(st.att === 3 && st.hit === 2 && st.cells[4] === 2 && st.bestStreak === 2 && Sh.pct(st) === 67, 'estadísticas');

// ---- cada punto de salida es válido en la física real
const w = await makeWorld(); const { M, id } = w;
const spots = [Sh.FREE_SPOT].concat(Sh.SPOTS);
for (const sp of spots) {
  ok(Math.abs(sp.car.x) < 3900 && Math.abs(sp.car.y) < 5000 && Math.abs(sp.ball.x) < 3950 && Math.abs(sp.ball.y) < 5000, sp.id + ': dentro de la cancha');
  const d = Math.hypot(sp.car.x - sp.ball.x, sp.car.y - sp.ball.y, (sp.car.z || 17) - sp.ball.z);
  ok(d > 300, sp.id + ': auto y pelota no se solapan (' + Math.round(d) + ' uu)');
  M.resetBall(); Sh.applySpot(M, id, sp); M.setCarControls(id, 0, 0, 0, 0, 0, false, false, false); M.step(2);
  const b0 = M.getBallState();
  const tol = 5 + 0.02 * Math.hypot(sp.ball.vx, sp.ball.vy, sp.ball.vz);   // 2 ticks de movimiento
  ok(Math.abs(b0.pos.x - sp.ball.x) < tol && Math.abs(b0.pos.y - sp.ball.y) < tol && Math.abs(b0.pos.z - sp.ball.z) < tol, sp.id + ': la pelota queda donde se pidió');
  // auto inactivo: la pelota no debe meter gol sola ni salir de la cancha
  const shot = Sh.createShot(sp, 'any', { maxTime: 8 });
  let res = null;
  for (let k = 0; k < 8 * 120 && !res; k++) { M.step(1); const b = M.getBallState(); ok(Number.isFinite(b.pos.x) && Number.isFinite(b.pos.z), 'finito'); res = shot.push(b.pos, k / 120, b.vel); }
  ok(!res || (res.outcome !== 'hit' && res.outcome !== 'goal'), sp.id + ': no se anota sola (' + (res && res.outcome) + ')');
}

// ---- gol real: desde "Centro" conducir recto y empujar la pelota al arco
const center = Sh.SPOTS[0];
M.resetBall(); Sh.applySpot(M, id, center); M.setCarControls(id, 0, 0, 0, 0, 0, false, false, false); M.step(2);
const sh = Sh.createShot(center, 'any', { maxTime: 12 });
let end = null;
for (let k = 0; k < 12 * 120 && !end; k++) { M.setCarControls(id, 1, 0, 0, 0, 0, false, true, false); M.step(1); const b = M.getBallState(); end = sh.push(b.pos, k / 120, b.vel); }
ok(end && end.outcome === 'hit', 'empujar recto desde el centro mete gol (' + (end && end.outcome) + ')');
ok(end.cell >= 0 && end.speed > 500, 'el gol registra celda y velocidad (' + end.cell + ', ' + Math.round(end.speed) + ')');
console.log(`shots ok: ${n} comprobaciones (gol real en celda ${end.cell}, ${Math.round(end.speed)} uu/s)`);
