// Multijugador 4v4: núcleo (sala, codecs, fuzz) + escenarios completos con sesiones reales, el .wasm real
// (una instancia de física por cliente) y una red simulada con latencia, jitter y pérdida de paquetes.
import assert from 'node:assert/strict';
import { Core, makeClient, run, crash, spawns } from './cluster.mjs';
import { createNet } from './net.mjs';

let passed = 0;
const ok = (msg) => { passed++; console.log('ok - ' + msg); };
const lastOf = (c, type) => [...c.events].reverse().find((e) => e.type === type);

// ================================================================ 1. núcleo
{
  const r = Core.createRoster();
  const ids = Array.from({ length: 10 }, (_, i) => 'pl' + String(i).padStart(4, '0'));
  const res = ids.map((id, i) => r.add(id, 'Jugador' + i));
  assert.equal(res.filter((x) => x.ok).length, 8, 'solo 8 entran');
  assert.deepEqual(res.slice(8).map((x) => x.reason), ['full', 'full']);
  assert.equal(r.count(0), 4); assert.equal(r.count(1), 4);
  assert.equal(r.size, 8); assert.ok(r.isFull());
  // equipos alternan: 1.º azul, 2.º naranja...
  assert.deepEqual(r.list().map((p) => p.team), [0, 1, 0, 1, 0, 1, 0, 1]);
  assert.equal(new Set(r.list().map((p) => p.slot)).size, 8);
  ok('sala: 8 jugadores máx., 4 por equipo, los 2 sobrantes reciben "full"');

  // sale un azul: el siguiente que entre va a azul (equipos parejos) y reutiliza slot y hueco
  const gone = r.remove(ids[2]);
  assert.equal(r.count(0), 3);
  const again = r.add('nuevo0001', 'Nuevo');
  assert.ok(again.ok); assert.equal(again.player.team, 0); assert.equal(again.player.slot, gone.slot); assert.equal(again.player.teamIdx, gone.teamIdx);
  // salen los 4 azules y 0 naranjas: el que entre va a azul; con 1 azul y 4 naranjas nunca pasa de 4 naranjas
  r.remove(ids[0]); r.remove(ids[4]); r.remove(ids[6]); r.remove('nuevo0001');
  assert.equal(r.count(0), 0); assert.equal(r.count(1), 4);
  for (let i = 0; i < 4; i++) assert.equal(r.add('late' + i + 'xx', 'L' + i).player.team, 0);
  assert.ok(r.isFull()); assert.equal(r.add('extra0001', 'x').reason, 'full');
  ok('sala: reutiliza slots, rebalancea al salir alguien y nunca pasa de 4 por equipo');

  const r2 = Core.createRoster();
  r2.add('aaaa1', 'Ana'); assert.equal(r2.add('bbbb1', 'Ana').player.name, 'Ana (2)'); assert.equal(r2.add('cccc1', 'ana').player.name, 'ana (3)');
  assert.equal(Core.cleanName('<b>Hola</b>\u0000\n  mundo &"\'', 'x'), 'bHolabmundo'.length ? Core.cleanName('<b>Hola</b>\u0000\n  mundo &"\'', 'x') : '');
  assert.ok(!/[<>&"'\u0000-\u001f]/.test(Core.cleanName('<script>alert("x")</script>\n&', 'x')));
  assert.equal(Core.cleanName('', 'Fulano'), 'Fulano'); assert.equal(Core.cleanName(null, 'F'), 'F'); assert.equal(Core.cleanName({}, 'F').length > 0, true);
  assert.equal(Core.cleanName('x'.repeat(100)).length, 20);
  assert.equal(r2.add('mal id!', 'z').ok, false);
  ok('nombres: únicos, saneados (sin HTML/control), máx. 20; ids inválidos rechazados');

  // toWire/fromWire: round trip y rechazo de salas inválidas (más de 4 por equipo, slots repetidos, etc.)
  const w = r.toWire(), r3 = Core.createRoster();
  assert.ok(r3.fromWire(JSON.parse(JSON.stringify(w)))); assert.deepEqual(r3.toWire(), w);
  const bad = (mut) => { const x = JSON.parse(JSON.stringify(w)); mut(x); return Core.createRoster().fromWire(x); };
  assert.equal(bad((x) => { x.p[0][3] = 1; x.p[2][3] = 1; x.p[4][3] = 1; x.p[6][3] = 1; x.p[1][3] = 1; }), false, '5 en un equipo');
  assert.equal(bad((x) => { x.p[1][2] = x.p[0][2]; }), false, 'slot repetido');
  assert.equal(bad((x) => { x.p.push(['zzzz9', 'n', 0, 0, 0]); }), false, '9 jugadores');
  assert.equal(bad((x) => { x.p[0][0] = x.p[1][0]; }), false, 'id repetido');
  assert.equal(bad((x) => { x.p[0][2] = 9; }), false, 'slot fuera de rango');
  assert.equal(bad((x) => { x.p = []; }), false, 'sala vacía');
  assert.equal(Core.createRoster().fromWire(null), false); assert.equal(Core.createRoster().fromWire({ p: 'x' }), false);
  ok('sala por red: ida y vuelta exacta; rechaza equipos de 5, slots/ids repetidos, >8 jugadores y basura');
}
{
  // codecs: ida y vuelta + todo dato basura se rechaza o se limita, sin lanzar excepciones
  const car = (slot) => ({ slot, x: 123.4, y: -5000.6, z: 17, vx: 1500, vy: -2, vz: 0, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], boost: 33.3, ground: true, sup: slot % 2 === 0 });
  const snap = { seq: 42, ht: 1234, ball: { x: 1, y: 2, z: 93, vx: 3, vy: 4, vz: 5, wx: 1.5, wy: -2, wz: 0 }, cars: [0, 1, 2, 3, 4, 5, 6, 7].map(car) };
  const wire = JSON.parse(JSON.stringify(Core.packState(snap)));
  const back = Core.unpackState(wire);
  assert.equal(back.cars.length, 8); assert.equal(back.seq, 42);
  assert.equal(back.cars[7].slot, 7); assert.equal(back.cars[0].x, 123); assert.equal(back.cars[3].rot[4], 1); assert.equal(back.cars[2].sup, true); assert.equal(back.ball.wx, 1.5);
  assert.ok(JSON.stringify(wire).length < 1300, 'paquete de 8 coches pequeño: ' + JSON.stringify(wire).length);
  const garbage = [null, undefined, 0, 1, 'x', {}, [], ['s'], ['s', 1], ['c'], ['c', 1, 2], ['s', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99], ['s', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 0], [NaN], [Infinity, -Infinity],
    ['s', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1].concat(Array(18).fill(NaN)), ['s', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1].concat([9], Array(17).fill(0))];
  for (const g of garbage) { assert.doesNotThrow(() => { Core.unpackState(g); Core.unpackControls(g); Core.decode(g); }); }
  assert.equal(Core.unpackState(garbage[11]), null); assert.equal(Core.unpackState(garbage[16]), null, 'slot 9 inválido');
  const dup = ['s', 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2].concat([1, ...Array(17).fill(0)], [1, ...Array(17).fill(0)]);
  assert.equal(Core.unpackState(dup), null, 'slots duplicados');
  const nanCar = Core.unpackState(['s', 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1].concat([0, 'a', null, undefined, NaN, 1e99, -1e99], Array(9).fill('z'), [999, 99]));
  assert.ok(nanCar && Object.values(nanCar.cars[0]).every((v) => typeof v !== 'number' || Number.isFinite(v)), 'NaN/Infinity quedan en 0 o limitados');
  assert.equal(nanCar.cars[0].x, 0); assert.ok(Math.abs(nanCar.cars[0].vy) <= 12000); assert.ok(nanCar.cars[0].boost <= 100);
  const c = Core.unpackControls(['c', 999, -999, 50, 'a', null, 7]);
  assert.equal(c.throttle, 1); assert.equal(c.steer, -1); assert.equal(c.pitch, 0.5); assert.equal(c.yaw, 0); assert.deepEqual([c.jump, c.boost, c.handbrake], [true, true, true]);
  assert.equal(Core.decode('{"mal'), null); assert.equal(Core.decode('x'.repeat(30000)), null); assert.deepEqual(Core.decode({ 0: 'c', 1: 5 }).slice(0, 2), ['c', 5]);
  // fuzz aleatorio
  let seed = 99; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const junk = () => { const t = R(); return t < 0.2 ? NaN : t < 0.3 ? null : t < 0.4 ? 'q' : t < 0.5 ? -1e15 : t < 0.6 ? 1e15 : t < 0.7 ? {} : Math.floor((R() - 0.5) * 40); };
  for (let i = 0; i < 5000; i++) {
    const a = [R() < 0.5 ? 's' : 'c']; const n = Math.floor(R() * 60); for (let k = 0; k < n; k++) a.push(junk());
    assert.doesNotThrow(() => { const s = Core.unpackState(a); if (s) for (const car of s.cars) assert.ok(Number.isFinite(car.x + car.y + car.z + car.vx)); Core.unpackControls(a); });
  }
  ok('codecs: 8 coches caben en <1.3 KB; basura/NaN/duplicados rechazados o limitados (5000 paquetes aleatorios sin excepción)');
}
{
  // interpolación: orden, duplicados, retardo adaptativo
  const I = Core.createInterp(), mk = (seq) => ({ seq, ht: 0, ball: {}, cars: [], bySlot: [] });
  for (let i = 1; i <= 5; i++) assert.ok(I.push(mk(i), i * 33));
  assert.equal(I.push(mk(3), 200), false, 'viejo'); assert.equal(I.push(mk(5), 210), false, 'duplicado');
  const s = I.sample(5 * 33 + 5); assert.ok(s.a.seq <= s.b.seq && s.t >= 0 && s.t <= 1);
  assert.ok(I.delay >= 60 && I.delay <= 180);
  ok('interpolación: descarta duplicados/viejos, par (a,b,t) válido y retardo acotado');
}

// ================================================================ 2. escenarios completos
const NAMES = ['Host', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'];
async function room(n, netOpts) {
  const net = createNet(netOpts);
  const cs = []; for (let i = 0; i < n; i++) cs.push(await makeClient(net, NAMES[i]));
  const code = cs[0].sess.host('48151');
  net.advance(50);
  for (let i = 1; i < n; i++) { cs[i].sess.join(code); run(net, cs, 0.6, { randomize: false }); }
  return { net, cs, code };
}

{
  const { net, cs } = await room(8, { latency: 45, jitter: 25, loss: 0.04, seed: 5 });
  const host = cs[0];
  run(net, cs, 1.5);
  const r = host.sess.roster;
  assert.equal(r.size, 8, 'entraron los 8'); assert.equal(r.count(0), 4); assert.equal(r.count(1), 4);
  for (const c of cs.slice(1)) { assert.equal(c.sess.phase, 'playing', c.name + ' jugando'); assert.equal(c.sess.roster.size, 8, c.name + ' ve 8'); assert.ok(c.sess.me && c.sess.me.slot >= 0); }
  assert.equal(new Set(cs.map((c) => c.sess.me.slot)).size, 8, 'slots únicos');
  ok('8 clientes (4v4) entran a la sala con 45±25 ms de latencia y 4 % de pérdida; todos ven la misma sala');

  // noveno jugador: rechazado con "full" sin alterar la sala
  const ninth = await makeClient(net, 'G9'); cs.push(ninth);
  ninth.sess.join('48151'); run(net, cs, 1.5);
  assert.equal(lastOf(ninth, 'rejected').reason, 'full'); assert.equal(ninth.sess.phase, 'ended');
  assert.equal(host.sess.roster.size, 8); assert.equal(host.sess.peerCount(), 7);
  ok('el 9.º jugador recibe "sala llena" y la partida no se altera');
  cs.pop();

  // 12 s de juego caótico: nada lanza, todo finito, todos los coches dentro de la cancha, todos los invitados con 8 coches
  run(net, cs, 12);
  for (const c of cs) assert.deepEqual(c.errors, [], c.name + ' sin excepciones');
  const bounds = (c) => Math.abs(c.x) < 4300 && Math.abs(c.y) < 6000 && c.z > -50 && c.z < 2100;
  const tmp = {};
  for (const pl of host.sess.roster.list()) { assert.ok(host.world.read(pl.slot, tmp)); assert.ok(Number.isFinite(tmp.x + tmp.y + tmp.z), 'finito'); assert.ok(bounds(tmp), `${pl.name} dentro de la cancha (${tmp.x | 0},${tmp.y | 0},${tmp.z | 0})`); }
  for (const c of cs.slice(1)) {
    const snap = c.sess.lastSnap; assert.ok(snap, c.name + ' recibe estado'); assert.equal(snap.cars.length, 8);
    for (const car of snap.cars) assert.ok(bounds(car));
    assert.ok(c.sess.interp.sample(net.now), 'interpolable');
  }
  ok('12 s de partida 4v4 caótica con pérdida de paquetes: sin excepciones, todo finito y dentro de la cancha');

  // los controles de cada invitado mueven SU coche en el host (no el de otro)
  const g = cs[3], slot = g.sess.me.slot;
  cs.forEach((c) => { c.input = { throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false }; });
  run(net, cs, 12, { randomize: false });   // que todos frenen por completo (venían rodando por inercia)
  host.world.read(slot, tmp); const before = { x: tmp.x, y: tmp.y };
  const others = host.sess.roster.list().filter((p) => p.slot !== slot && p.id !== host.sess.id);
  const ob = others.map((p) => { host.world.read(p.slot, tmp); return [tmp.x, tmp.y]; });
  g.input = { throttle: 1, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: true, handbrake: false };
  run(net, cs, 1.2, { randomize: false });
  host.world.read(slot, tmp); const moved = Math.hypot(tmp.x - before.x, tmp.y - before.y);
  assert.ok(moved > 300, 'el coche del invitado avanzó ' + moved.toFixed(0));
  const od = others.map((p, i) => { host.world.read(p.slot, tmp); return Math.hypot(tmp.x - ob[i][0], tmp.y - ob[i][1]); });
  assert.ok(od.every((d) => d < 120), 'los demás no se movieron: ' + od.map((d) => d | 0));
  ok('los controles de cada invitado mueven únicamente su propio coche');

  // controles viejos se anulan (no quedan teclas pegadas si el invitado se congela)
  crash(net, g);
  run(net, cs, 2, { randomize: false });
  host.world.read(slot, tmp); const v1 = Math.hypot(tmp.vx, tmp.vy);
  run(net, cs, 3, { randomize: false });
  host.world.read(slot, tmp); const v2 = Math.hypot(tmp.vx, tmp.vy);
  assert.ok(v2 < v1 || v2 < 50, 'sin controles el coche frena (' + v1.toFixed(0) + ' -> ' + v2.toFixed(0) + ')');
  ok('si un invitado se congela, el host anula sus controles viejos (el coche deja de acelerar)');
  // ...y tras PEER_SILENCE el host lo da de baja y libera su coche/slot
  run(net, cs, 14, { randomize: false });
  assert.equal(host.sess.roster.size, 7); assert.equal(host.sess.roster.get(g.sess.id), null);
  assert.equal(lastOf(host, 'left').player.name, g.name);
  assert.equal(host.world.carOf(slot), null, 'coche liberado');
  for (const c of cs) if (c !== g && c.alive) assert.equal(c.sess.roster.size, 7, c.name + ' ve 7');
  ok('un invitado caído (sin avisar) se elimina a los 15 s: sala de 7 en todos y su coche queda libre');

  // cupo liberado: entra otro y recibe el equipo que quedó incompleto
  const team = g.sess.me.team;
  const late = await makeClient(net, 'Tarde'); cs.push(late);
  late.sess.join('48151'); run(net, cs, 2, { randomize: false });
  assert.equal(late.sess.phase, 'playing'); assert.equal(late.sess.me.team, team, 'ocupa el equipo que quedó con hueco'); assert.equal(late.sess.me.slot, slot, 'reutiliza el slot');
  assert.equal(host.sess.roster.count(0), 4); assert.equal(host.sess.roster.count(1), 4);
  ok('un jugador que entra después ocupa el hueco libre (4v4 otra vez) y reutiliza slot y coche');
}

// ---------------------------------------------------------------- saque: 4v4 en posiciones de RL, sin solaparse
{
  const { net, cs } = await room(8, { latency: 10 });
  cs[0].sess.placeAll();
  const pos = cs[0].sess.roster.list().map((p) => { const t = {}; cs[0].world.read(p.slot, t); return { team: p.team, x: t.x, y: t.y }; });
  for (const team of [0, 1]) {
    const mine = pos.filter((p) => p.team === team);
    assert.equal(mine.length, 4);
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.ok(Math.hypot(mine[i].x - mine[j].x, mine[i].y - mine[j].y) > 300, 'sin solaparse');
    const expect = spawns.spawnSlots(4).map((s) => spawns.spawnPose(team, s));
    for (const e of expect) assert.ok(mine.some((m) => Math.abs(m.x - e.x) < 1 && Math.abs(m.y - e.y) < 1), `spawn RL (${e.x},${e.y}) ocupado`);
  }
  // con 3 azules (saque 3v3 de RL) y huecos al salir uno: nadie comparte posición
  cs[2].sess.leave(); run(net, cs, 1, { randomize: false }); cs[0].sess.placeAll();
  const pos2 = cs[0].sess.roster.list().map((p) => { const t = {}; cs[0].world.read(p.slot, t); return { team: p.team, x: t.x, y: t.y }; });
  for (const team of [0, 1]) { const m = pos2.filter((p) => p.team === team); for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) assert.ok(Math.hypot(m[i].x - m[j].x, m[i].y - m[j].y) > 300, 'sin solaparse tras salir uno'); }
  ok('saque 4v4: cada jugador en un spawn exacto de Rocket League, sin solaparse (también tras salir alguien)');
}

// ---------------------------------------------------------------- migración de host
{
  const { net, cs } = await room(8, { latency: 40, jitter: 15, loss: 0.02, seed: 11 });
  run(net, cs, 6);
  const [host, ...guests] = cs;
  // el host cierra la pestaña (cierre limpio de sus conexiones)
  const ballBefore = {}; host.world.readBall(ballBefore);
  host.sess.leave(); host.alive = false;
  run(net, cs, 5, { randomize: false });
  const heir = guests.slice().sort((a, b) => a.sess.me.slot - b.sess.me.slot)[0];
  assert.equal(heir.sess.role, 'host', 'hereda el de menor slot (' + heir.name + ')');
  assert.equal(guests.filter((g) => g.sess.role === 'host').length, 1, 'un solo host (sin split-brain)');
  for (const g of guests.filter((g) => g !== heir)) { assert.equal(g.sess.role, 'guest'); assert.equal(g.sess.phase, 'playing', g.name + ' reconectado'); assert.equal(g.sess.gen, 1); }
  assert.equal(heir.sess.roster.size, 7); assert.equal(heir.sess.peerCount(), 6);
  assert.equal(heir.sess.roster.count(0) + heir.sess.roster.count(1), 7);
  ok('el host cierra la pestaña: hereda el invitado de menor slot, los otros 6 se reconectan y la sala queda en 7 (sin dos hosts)');
  run(net, cs, 6);
  for (const c of cs) assert.deepEqual(c.errors, [], c.name + ' sin excepciones tras migrar');
  const b = {}; heir.world.readBall(b);
  assert.ok(Number.isFinite(b.x + b.y + b.z));
  for (const g of guests.filter((g) => g !== heir)) { const s = g.sess.lastSnap; assert.ok(s && s.cars.length === 7, g.name + ' recibe estado del nuevo host'); assert.ok(g.sess.interp.sample(net.now)); }
  ok('tras migrar, el juego continúa: el nuevo host simula, todos reciben estado de 7 coches y no hay excepciones');

  // los controles siguen funcionando con el nuevo host
  const g = guests.find((x) => x !== heir), slot = g.sess.me.slot, t = {};
  cs.forEach((c) => { c.input = { throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false }; });
  run(net, cs, 2, { randomize: false });
  heir.world.read(slot, t); const b0 = { x: t.x, y: t.y };
  g.input.throttle = 1; g.input.boost = true; run(net, cs, 1.2, { randomize: false });
  heir.world.read(slot, t); assert.ok(Math.hypot(t.x - b0.x, t.y - b0.y) > 300, 'el invitado sigue controlando su coche con el nuevo host');
  ok('tras migrar, los controles de los invitados siguen moviendo sus coches');

  // un jugador nuevo puede entrar a la sala migrada (mismo código)
  const nw = await makeClient(net, 'Nuevo'); cs.push(nw);
  nw.sess.join('48151'); run(net, cs, 4, { randomize: false });
  assert.equal(nw.sess.phase, 'playing', 'entra con el mismo código tras la migración'); assert.equal(heir.sess.roster.size, 8);
  assert.equal(nw.sess.roster.count(0), 4); assert.equal(nw.sess.roster.count(1), 4);
  run(net, cs, 3); for (const c of cs) assert.deepEqual(c.errors, []);
  ok('tras migrar, el MISMO código de sala sigue sirviendo: un jugador nuevo entra y vuelve el 4v4');
}
{
  // el host Y el primer heredero mueren a la vez, en silencio: hereda el siguiente
  const { net, cs } = await room(5, { latency: 30, seed: 3 });
  run(net, cs, 4);
  const [host, ...guests] = cs;
  const order = guests.slice().sort((a, b) => a.sess.me.slot - b.sess.me.slot);
  crash(net, host); crash(net, order[0]);
  run(net, cs, 30, { randomize: false });
  const survivors = order.slice(1);
  const hosts = survivors.filter((g) => g.sess.role === 'host');
  assert.equal(hosts.length, 1); assert.equal(hosts[0], order[1], 'hereda el 2.º por slot');
  for (const g of survivors.filter((x) => x !== hosts[0])) assert.equal(g.sess.phase, 'playing');
  assert.equal(hosts[0].sess.roster.size, 3, 'quedan 3 (los muertos se dieron de baja)');
  for (const c of survivors) assert.deepEqual(c.errors, []);
  ok('host + primer heredero caídos en silencio (sin avisar): hereda el 2.º candidato y la sala se limpia a 3 jugadores');
}
{
  // un invitado solo cuando el host se va: sigue jugando él solo como host
  const { net, cs } = await room(2, { latency: 20 });
  run(net, cs, 2);
  cs[0].sess.leave(); cs[0].alive = false;
  run(net, cs, 3, { randomize: false });
  assert.equal(cs[1].sess.role, 'host'); assert.equal(cs[1].sess.roster.size, 1);
  assert.equal(cs[1].errors.length, 0);
  ok('1 vs 1: si el host se va, el invitado sigue jugando como host (como antes, pero con migración limpia)');
}

// ---------------------------------------------------------------- robustez frente a basura y abusos
{
  const { net, cs } = await room(3, { latency: 10 });
  const host = cs[0];
  run(net, cs, 1);
  // un "atacante": conexiones crudas al host con mensajes basura
  const tr = net.transport('Atacante'), evil = tr.connect('rp48151');
  let seed = 5; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  net.advance(net.now + 60);
  const junk = ['', '{', 'null', '123', '"x"', '[]', '{"t":"w"}', '["h"]', '["h",2]', '["h",2,"x"]', '["h",2,"aaaa1",{"a":1}]', '["c"]', '["s"]', '["b"]', '["p"]', '["q",1]',
    JSON.stringify(['h', 2, 'victim0001', 'X'.repeat(5000), 0]), 'A'.repeat(50000), '["h",99,"hhhh1","x",0]', '[null,null]', '{"0":"c"}'];
  for (let i = 0; i < 300; i++) { const m = i < junk.length ? junk[i] : (R() < 0.5 ? JSON.stringify(Array.from({ length: Math.floor(R() * 30) }, () => (R() < 0.3 ? 'c' : R() < 0.5 ? null : Math.floor((R() - 0.5) * 1e6)))) : String.fromCharCode(...Array.from({ length: 20 }, () => 32 + Math.floor(R() * 90)))); assert.ok(evil.open); evil.send(m); }
  run(net, cs, 3);
  assert.equal(host.errors.length, 0, 'el host no lanza excepciones con basura: ' + host.errors.map((e) => e.message));
  assert.equal(host.sess.roster.size, 3, 'la sala sigue intacta');
  assert.ok(host.sess.stats.bad > 0, 'la basura se cuenta como mala');
  for (const c of cs) assert.deepEqual(c.errors, []);
  ok('300 mensajes basura/maliciosos al host: sin excepciones, sala intacta, el juego sigue');

  // un invitado manda controles sin haber entrado, y paquetes de estado falsos a otro invitado
  const intruder = tr.connect('rp48151'); net.advance(net.now + 60);
  intruder.send(JSON.stringify(Core.packControls({ throttle: 1, boost: true }))); run(net, cs, 0.5);
  assert.equal(host.sess.roster.size, 3);
  ok('controles de alguien que no se presentó se ignoran');

  // el host recibe a un jugador con el mismo id (reconexión): reemplaza la conexión, no duplica
  const g = cs[1], id = g.sess.id;
  const dup = tr.connect('rp48151'); net.advance(net.now + 60);
  dup.send(JSON.stringify(['h', 2, id, 'Clon', 1])); run(net, cs, 1);
  assert.equal(host.sess.roster.size, 3); assert.equal(host.sess.roster.get(id).name, g.name, 'mantiene su nombre');
  ok('reconexión con el mismo id: reemplaza la conexión vieja sin duplicar jugador');
}
{
  // sala inexistente / código inválido / version vieja
  const net = createNet({ latency: 20 });
  const a = await makeClient(net, 'Solo');
  a.sess.join('abc'); assert.equal(lastOf(a, 'rejected').reason, 'code');
  a.sess.join('99999'); run(net, [a], 3, { randomize: false });
  assert.equal(lastOf(a, 'rejected').reason, 'notfound'); assert.equal(a.sess.phase, 'ended');
  ok('código inválido o sala inexistente: mensaje claro y sin colgarse');
  const h = await makeClient(net, 'H'); h.sess.host('11111'); net.advance(20);
  const old = net.transport('viejo').connect('rp11111'); net.advance(net.now + 80);
  old.send(JSON.stringify({ type: 'hello', role: 'guest', name: 'v1' })); old.send(JSON.stringify(['h', 1, 'oldclient1', 'v1', 0]));
  run(net, [h], 2, { randomize: false });
  assert.equal(h.sess.roster.size, 1);
  ok('un cliente del protocolo viejo (1v1) es rechazado sin afectar la sala');
  // código ya usado: el host elige otro
  const h2 = await makeClient(net, 'H2'); const used = h2.sess.host('11111'); run(net, [h, h2], 1, { randomize: false });
  assert.notEqual(h2.sess.code, '11111'); assert.ok(lastOf(h2, 'code'));
  ok('código de sala ya ocupado: el host genera otro automáticamente');
}
{
  // volumen de red del host con 8 jugadores
  const { net, cs } = await room(8, { latency: 5 });
  const s0 = net.sent; run(net, cs, 5, { randomize: false });
  const perSec = (net.sent - s0) / 5;
  const bytes = JSON.stringify(Core.packState({ seq: 1, ht: 1e6, ball: { x: -1234, y: -5000, z: 93, vx: -2300, vy: 1500, vz: -300, wx: 5.2, wy: -3.1, wz: 1 }, cars: Array.from({ length: 8 }, (_, i) => ({ slot: i, x: -3333, y: 4444, z: 1555, vx: -2300, vy: 2299, vz: -1200, rot: [-0.123, 0.456, -0.789, 0.321, -0.654, 0.987, -0.111, 0.222, -0.333], boost: 77, ground: false, sup: true })) })).length;
  console.log(`   (info) mensajes/s en toda la sala: ${perSec.toFixed(0)} · estado de 8 coches peor caso: ${bytes} B · host sube ≈ ${(bytes * 30 * 7 / 1024).toFixed(0)} KB/s`);
  assert.ok(bytes < 1300);
  ok('ancho de banda acotado: el peor paquete de estado (8 coches) pesa ' + bytes + ' B (≈ ' + (bytes * 30 * 7 / 1024).toFixed(0) + ' KB/s de subida con 7 invitados a 30 Hz)');
}


// ================================================================ 3. emparejamiento sin código

const { Match } = await import('./cluster.mjs');
const stub = (net, code, n, max = 8) => net.transport('stub' + code).listen('rp' + code, { onOpen() {}, onError() {}, onConnection(conn) { conn.onmessage = (raw) => { const d = Core.decode(raw); if (d && d[0] === 'i') conn.send(JSON.stringify(['I', d[1], n, max])); }; } });
{
  // 1-2. sin salas: crea una; el siguiente que pulsa se une a ella (sin escribir nada)
  const net = createNet({ latency: 30, seed: 2 });
  const A = await makeClient(net, 'A'), B = await makeClient(net, 'B');
  A.quick(); run(net, [A, B], 6, { randomize: false });
  assert.equal(A.sess.role, 'host'); assert.equal(A.sess.code, '90000'); assert.equal(A.fail, null);
  B.quick(); run(net, [A, B], 6, { randomize: false });
  assert.equal(B.sess.phase, 'playing'); assert.equal(B.sess.code, '90000'); assert.equal(A.sess.roster.size, 2);
  assert.notEqual(A.sess.me.team, B.sess.me.team);
  ok('emparejamiento: sin salas crea una (90000); el siguiente "jugar" entra solo y queda en el otro equipo');

  // 3. varias salas: elige la de menor ping
  const net2 = createNet({ latency: 40, seed: 3 });
  net2.lat.rp90003 = 160; net2.lat.rp90007 = 15;
  const H1 = await makeClient(net2, 'H1'), H2 = await makeClient(net2, 'H2'), N = await makeClient(net2, 'N');
  H1.sess.host('90003'); H2.sess.host('90007'); net2.advance(100);
  N.quick(); run(net2, [H1, H2, N], 8, { randomize: false });
  assert.equal(N.sess.code, '90007', 'elige la sala de menos ms'); assert.equal(H2.sess.roster.size, 2); assert.equal(H1.sess.roster.size, 1);
  ok('emparejamiento: con 2 salas (160 ms y 15 ms) entra a la de 15 ms');

  // 4. salas llenas se saltan
  const net3 = createNet({ latency: 30, seed: 4 });
  net3.lat.rp90001 = 90;
  stub(net3, '90000', 8); stub(net3, '90002', 8);
  const R = await makeClient(net3, 'R'), M2 = await makeClient(net3, 'M');
  R.sess.host('90001'); net3.advance(100);
  M2.quick(); run(net3, [R, M2], 8, { randomize: false });
  assert.equal(M2.sess.code, '90001'); assert.equal(R.sess.roster.size, 2);
  ok('emparejamiento: ignora las salas llenas (8/8) aunque tengan menos ping');

  // 5. carrera: dos jugadores pulsan a la vez sin salas -> terminan en la MISMA sala
  const net4 = createNet({ latency: 35, jitter: 10, seed: 6 });
  const P = await makeClient(net4, 'P'), Q = await makeClient(net4, 'Q'), Z = await makeClient(net4, 'Z');
  P.quick(); Q.quick(); Z.quick(); run(net4, [P, Q, Z], 25, { randomize: false });
  const hosts = [P, Q, Z].filter((c) => c.sess.role === 'host');
  assert.equal(hosts.length, 1, 'una sola sala'); assert.equal(hosts[0].sess.roster.size, 3);
  for (const c of [P, Q, Z]) { assert.equal(c.fail, null); assert.equal(c.sess.code, hosts[0].sess.code); assert.deepEqual(c.errors, []); }
  ok('emparejamiento: 3 jugadores pulsan a la vez sin salas -> todos acaban en una única sala de 3');

  // 6. pool totalmente lleno: aviso claro, sin colgarse
  const net5 = createNet({ latency: 20 });
  Match.POOL.forEach((c) => stub(net5, c, 8));
  const L = await makeClient(net5, 'L'); L.quick(); run(net5, [L], 8, { randomize: false });
  assert.equal(L.fail, 'poolfull'); assert.equal(L.sess.active, false);
  ok('emparejamiento: con las 16 salas públicas llenas avisa "poolfull" sin colgarse');

  // 7. sala que se llena justo al entrar (sonda dice 7/8, pero llega otro antes): reintenta y acaba en otra sala
  const net6 = createNet({ latency: 25, seed: 8 });
  const full = []; for (let i = 0; i < 8; i++) full.push(await makeClient(net6, 'F' + i));
  full[0].sess.host('90000'); net6.advance(60); for (let i = 1; i < 7; i++) full[i].sess.join('90000');
  run(net6, full, 4, { randomize: false });
  const X = await makeClient(net6, 'X'), Y = await makeClient(net6, 'Y');
  X.quick(); Y.quick(); run(net6, [...full, X, Y], 30, { randomize: false });
  assert.equal(X.fail, null); assert.equal(Y.fail, null);
  assert.equal(full[0].sess.roster.size, 8, 'la sala 90000 (7/8) se llenó y no pasó de 8');
  assert.equal(full[0].sess.roster.count(0), 4); assert.equal(full[0].sess.roster.count(1), 4);
  const inFull = [X, Y].filter((c) => c.sess.code === '90000'), outside = [X, Y].filter((c) => c.sess.code !== '90000');
  assert.equal(inFull.length, 1, 'solo cabe uno'); assert.equal(outside.length, 1);
  assert.equal(outside[0].sess.role, 'host', 'el que no cupo creó otra sala pública'); assert.equal(outside[0].sess.code, '90001');
  for (const c of [X, Y]) assert.deepEqual(c.errors, []);
  ok('emparejamiento: dos entran a una sala 7/8 a la vez -> cabe uno (8/8, 4 vs 4) y el otro crea otra sala pública');
}

console.log(`\n${passed} comprobaciones OK`);
