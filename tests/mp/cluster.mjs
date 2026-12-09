// Clientes completos (sesión real + física real del .wasm, una instancia por cliente) sobre la red simulada.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPhysics } from '../gym/sim.mjs';
import * as spawns from '../../src/core/spawns.js';
globalThis.location = globalThis.location || { search: '' };   // config.js lee location al cargar
const { createContainment } = await import('../../src/core/containment.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const req = createRequire(import.meta.url);
export const Core = req(path.join(ROOT, 'src/modes/mp_core.js'));
export const World = req(path.join(ROOT, 'src/modes/mp_world.js'));
export const Session = req(path.join(ROOT, 'src/modes/mp_session.js'));
export const Match = req(path.join(ROOT, 'src/modes/mp_match.js'));

export { spawns };

let n = 0;
export async function makeClient(net, name) {
  const M = await loadPhysics();
  const ownId = M.addCar(0);
  const world = World.createWorld(M, ownId, { spawns });
  const { containCar } = createContainment({ Module: M, carId: ownId, state: { curr: { carPos: { x: 0, y: 0, z: 17 } } } });
  const events = [], errors = [];
  const c = { name, M, ownId, world, events, errors, input: { throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false }, acc: 0, alive: true, tmp: {}, seed: 7 + ++n * 13, conns: [] };
  c.transport = net.transport(name);
  c.sess = Session.createSession({
    transport: c.transport, world, name, clock: () => net.now, contain: containCar,
    emit: (e) => { if (c.mm && c.mm.onSessionEvent(e)) return; events.push(e); },
  });
  /** "Jugar multijugador": emparejamiento automático sin código. */
  c.quick = (pool) => { c.fail = null; c.mm = Match.createMatchmaker({ transport: c.transport, session: c.sess, clock: () => net.now, pool, onFail: (r) => { c.fail = r; } }); c.mm.start(); };
  c.contain = (id) => { if (world.readId(id, c.tmp)) containCar(id, c.tmp); };
  return c;
}

const rnd = (c) => { c.seed = (c.seed * 1103515245 + 12345) >>> 0; return c.seed / 4294967296; };
export function randomInput(c) {
  c.input = { throttle: rnd(c) < 0.8 ? 1 : -1, steer: (rnd(c) - 0.5) * 2, pitch: (rnd(c) - 0.5) * 2, yaw: (rnd(c) - 0.5) * 2, roll: 0, jump: rnd(c) < 0.15, boost: rnd(c) < 0.6, handbrake: false };
}

/** Un frame de 1/60 s de un cliente (mismo orden que core/loop.js). */
export function stepClient(c, net, dtMs) {
  if (!c.alive) return;
  try {
    const s = c.sess, now = net.now;
    if (s.role === 'host') {
      s.applyControls(now);
      const i = c.input; c.M.setCarControls(c.ownId, i.throttle, i.steer, i.pitch, i.yaw, i.roll, i.jump, i.boost, i.handbrake);
      c.acc += dtMs / 1000;
      while (c.acc >= 1 / 120) { c.M.step(1); c.contain(c.ownId); s.tick(); c.acc -= 1 / 120; }
    } else if (s.role === 'guest') s.sendControls(c.input);
    s.update(now);
    if (c.mm) c.mm.update(now);
  } catch (e) { c.errors.push(e); }
}

/** Corre `seconds` de tiempo simulado con entradas aleatorias que cambian cada ~0.5 s. */
export function run(net, clients, seconds, { randomize = true } = {}) {
  const dt = 1000 / 60, end = net.now + seconds * 1000;
  let k = 0;
  while (net.now < end) {
    net.advance(net.now + dt);
    if (randomize && k % 30 === 0) clients.forEach((c) => c.alive && randomInput(c));
    for (const c of clients) stepClient(c, net, dt);
    k++;
  }
}

/** Muerte silenciosa (corte de red / pestaña congelada): no se entrega ni se recibe nada, nadie recibe 'close'. */
export function crash(net, c) { c.alive = false; net.dead.add(c.name); }
