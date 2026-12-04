// Arnés de entrenadores: coloca el auto como lo hace el trainer, ejecuta un guion de entradas contra el .wasm real
// y devuelve el resultado de MechanicsCore. Lo usan test_mechanics.mjs y las búsquedas de calibración.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPhysics } from '../gym/sim.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const Core = createRequire(import.meta.url)(path.join(ROOT, 'src/modes/mechanics_core.js'));
export const loadShots = () => createRequire(import.meta.url)(path.join(ROOT, 'src/modes/shots_core.js'));

export async function makeWorld() {
  const M = await loadPhysics();
  const id = M.addCar(0);
  return { M, id };
}

/** Misma colocación que mechanics_trainer.js:placeScenario */
export function place(world, sc) {
  const { M, id } = world;
  // El .wasm no puede reiniciar los pads de boost y los pequeños tardan 4 s en reaparecer: dejamos pasar 4.6 s
  // (el trainer real lo garantiza con su cuenta atrás, ver PAD_RESPAWN en mechanics_trainer.js).
  M.setCarControls(id, 0, 0, 0, 0, 0, false, false, false);
  M.step(Math.round(4.6 * 120));
  M.resetBall();
  M.setBallState(sc.ball.x, sc.ball.y, sc.ball.z, 0, 0, 0);
  const c = sc.car;
  M.setCarPose(id, c.x, c.y, 17, c.yawRad, Math.cos(c.yawRad) * c.v, Math.sin(c.yawRad) * c.v, 0);
  M.setCarBoost(id, c.boost);
  M.setCarControls(id, 0, 0, 0, 0, 0, false, false, false);
  M.step(2);
}

/** script(t) -> {th,st,p,y,r,j,b} ; devuelve el resultado puntuado. */
export function runScript(world, mech, side, script, maxT = 8) {
  const { M, id } = world;
  const sc = Core.buildScenario(mech, side);
  place(world, sc);
  const att = Core.createAttempt(mech, sc);
  for (let k = 0; k < maxT * 120 && !att.done; k++) {
    const t = k / 120;
    const c = script(t);
    const ctl = { throttle: c.th || 0, steer: c.st || 0, pitch: c.p || 0, yaw: c.y || 0, roll: c.r || 0, jump: !!c.j, boost: !!c.b, handbrake: false };
    M.setCarControls(id, ctl.throttle, ctl.steer, ctl.pitch, ctl.yaw, ctl.roll, ctl.jump, ctl.boost, false);
    M.step(1);
    att.push(Core.snapshotFrame(M, id, ctl, t));
  }
  return att.result();
}
