/**
 * Pruebas unitarias del PlayerManager y Session (sin PeerJS ni WASM).
 * Cubren límites 4v4, slots, IDs, migración, desconexiones y fuzz del núcleo.
 */
import { createPlayerManager, createPlayer } from '../player.js';
import { createSession } from '../session.js';
import {
  TEAM_BLUE, TEAM_ORANGE, MAX_PLAYERS, MAX_PER_TEAM, PlayerStatus, RejectReason,
} from '../constants.js';
import {
  packControls, unpackControls, packState, unpackState,
  createInterpBuffer, createSeqGate,
} from '../sync.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

function test(name, fn) {
  try {
    fn();
    console.log('  OK', name);
    return true;
  } catch (e) {
    console.error('  FAIL', name, '—', e.message);
    return false;
  }
}

let passed = 0, failed = 0;
function run(name, fn) {
  if (test(name, fn)) passed++; else failed++;
}

// ---------------------------------------------------------------------------
console.log('=== PlayerManager — límites y slots ===');
// ---------------------------------------------------------------------------

run('acepta 4 azules + 4 naranjas', () => {
  const pm = createPlayerManager();
  for (let i = 0; i < 4; i++) {
    const r = pm.addPlayer({ id: 'b' + i, team: TEAM_BLUE });
    assert(r.ok, 'blue ' + i + ' ' + (r.reason || ''));
  }
  for (let i = 0; i < 4; i++) {
    const r = pm.addPlayer({ id: 'o' + i, team: TEAM_ORANGE });
    assert(r.ok, 'orange ' + i + ' ' + (r.reason || ''));
  }
  assert(pm.globalCount() === 8);
  assert(pm.countTeam(TEAM_BLUE) === 4);
  assert(pm.countTeam(TEAM_ORANGE) === 4);
});

run('rechaza el 9o jugador', () => {
  const pm = createPlayerManager();
  for (let i = 0; i < 8; i++) {
    pm.addPlayer({ id: 'p' + i, team: i < 4 ? TEAM_BLUE : TEAM_ORANGE });
  }
  const r = pm.addPlayer({ id: 'ninth', team: TEAM_BLUE });
  assert(!r.ok);
  assert(r.reason === 'full' || r.reason === 'team_full' || r.reason === 'dup_slot');
});

run('rechaza IDs duplicados', () => {
  const pm = createPlayerManager();
  assert(pm.addPlayer({ id: 'same' }).ok);
  const r = pm.addPlayer({ id: 'same' });
  assert(!r.ok && r.reason === 'dup_id');
});

run('slots unicos 0-7', () => {
  const pm = createPlayerManager();
  const slots = new Set();
  for (let i = 0; i < 8; i++) {
    const r = pm.addPlayer({ id: 'p' + i, team: i < 4 ? TEAM_BLUE : TEAM_ORANGE });
    assert(r.ok);
    assert(r.player.slot >= 0 && r.player.slot < 8);
    assert(!slots.has(r.player.slot), 'slot duplicado ' + r.player.slot);
    slots.add(r.player.slot);
  }
  assert(slots.size === 8);
});

run('rechaza slot duplicado explícito', () => {
  const pm = createPlayerManager();
  assert(pm.addPlayer({ id: 'a', team: TEAM_BLUE, slot: 0 }).ok);
  const r = pm.addPlayer({ id: 'b', team: TEAM_BLUE, slot: 0 });
  assert(!r.ok && r.reason === 'dup_slot');
});

run('balanceo de equipo al llenar azul', () => {
  const pm = createPlayerManager();
  for (let i = 0; i < 4; i++) pm.addPlayer({ id: 'b' + i, team: TEAM_BLUE });
  const r = pm.addPlayer({ id: 'overflow', team: TEAM_BLUE });
  assert(r.ok);
  assert(r.player.team === TEAM_ORANGE);
});

run('rechaza id vacío', () => {
  const pm = createPlayerManager();
  const r = pm.addPlayer({ id: '' });
  assert(!r.ok && r.reason === 'invalid');
});

run('nextHostCandidate orden slots', () => {
  const pm = createPlayerManager();
  // Forzar slots: 3 y 5
  pm.addPlayer({ id: 'a', team: TEAM_BLUE, slot: 3 });
  pm.addPlayer({ id: 'b', team: TEAM_ORANGE, slot: 5 });
  const next = pm.nextHostCandidate(null);
  assert(next && next.id === 'a', 'esperado slot 3 primero');
});

run('nextHostCandidate excluye id', () => {
  const pm = createPlayerManager();
  pm.addPlayer({ id: 'a', team: TEAM_BLUE, slot: 0 });
  pm.addPlayer({ id: 'b', team: TEAM_BLUE, slot: 1 });
  const next = pm.nextHostCandidate('a');
  assert(next && next.id === 'b');
});

run('removePlayer libera slot', () => {
  const pm = createPlayerManager();
  pm.addPlayer({ id: 'x', team: TEAM_BLUE });
  assert(pm.globalCount() === 1);
  pm.removePlayer('x');
  assert(pm.globalCount() === 0);
  // Reutilizar slot
  const r = pm.addPlayer({ id: 'y', team: TEAM_BLUE });
  assert(r.ok);
});

run('markDisconnected libera slot y no cuenta', () => {
  const pm = createPlayerManager();
  pm.addPlayer({ id: 'd', team: TEAM_BLUE, slot: 0 });
  pm.markDisconnected('d');
  assert(pm.globalCount() === 0);
  assert(pm.getBySlot(0) == null);
});

run('changeTeam respeta límite 4', () => {
  const pm = createPlayerManager();
  for (let i = 0; i < 4; i++) pm.addPlayer({ id: 'o' + i, team: TEAM_ORANGE });
  pm.addPlayer({ id: 'b0', team: TEAM_BLUE });
  const r = pm.changeTeam('b0', TEAM_ORANGE);
  assert(!r.ok && r.reason === 'team_full');
});

run('changeTeam mueve slot correctamente', () => {
  const pm = createPlayerManager();
  pm.addPlayer({ id: 'p', team: TEAM_BLUE, slot: 0 });
  const r = pm.changeTeam('p', TEAM_ORANGE);
  assert(r.ok);
  assert(r.player.team === TEAM_ORANGE);
  assert(r.player.slot >= 4);
});

run('getByPeerId', () => {
  const pm = createPlayerManager();
  pm.addPlayer({ id: 'p', peerId: 'peer-xyz', team: TEAM_BLUE });
  assert(pm.getByPeerId('peer-xyz').id === 'p');
  assert(pm.getByPeerId('nope') == null);
});

run('active filtra desconectados', () => {
  const pm = createPlayerManager();
  pm.addPlayer({ id: 'a', team: TEAM_BLUE });
  pm.addPlayer({ id: 'b', team: TEAM_BLUE });
  pm.setStatus('b', PlayerStatus.DISCONNECTED);
  // setStatus no libera slot; globalCount cuenta no-disconnected
  assert(pm.active().length === 1);
});

run('byTeam', () => {
  const pm = createPlayerManager();
  pm.addPlayer({ id: 'b0', team: TEAM_BLUE });
  pm.addPlayer({ id: 'o0', team: TEAM_ORANGE });
  assert(pm.byTeam(TEAM_BLUE).length === 1);
  assert(pm.byTeam(TEAM_ORANGE).length === 1);
});

run('clear vacía todo', () => {
  const pm = createPlayerManager();
  for (let i = 0; i < 4; i++) pm.addPlayer({ id: 'p' + i });
  pm.clear();
  assert(pm.globalCount() === 0);
  assert(pm.slotToId().every(x => x == null));
});

run('createPlayer defaults', () => {
  const p = createPlayer({ id: 'x' });
  assert(p.id === 'x');
  assert(p.team === TEAM_BLUE);
  assert(p.name === 'Player');
  assert(p.lastControls.throttle === 0);
});

// ---------------------------------------------------------------------------
console.log('=== Session — salas, join, migración ===');
// ---------------------------------------------------------------------------

run('createRoom host slot 0', () => {
  const s = createSession({ localId: 'host1', localName: 'Host' });
  const r = s.createRoom('12345');
  assert(r.ok);
  assert(s.isHost);
  assert(s.hostId === 'host1');
  assert(s.roomCode === '12345');
  assert(s.pm.get('host1').slot === 0);
});

run('acceptJoin hasta 8 y rechaza 9', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  for (let i = 0; i < 7; i++) {
    const r = s.acceptJoin({ id: 'g' + i, name: 'G' + i });
    assert(r.ok, 'join ' + i + ' ' + (r.reason || ''));
  }
  assert(s.pm.globalCount() === 8);
  const r = s.acceptJoin({ id: 'tooMany', name: 'X' });
  assert(!r.ok);
  assert(r.reason === RejectReason.FULL || r.reason === 'full');
});

run('acceptJoin balancea equipos', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom(); // host en azul slot 0
  // Forzar 3 más en azul
  for (let i = 0; i < 3; i++) {
    s.acceptJoin({ id: 'b' + i, name: 'B', preferredTeam: TEAM_BLUE });
  }
  assert(s.pm.countTeam(TEAM_BLUE) === 4);
  // Preferir azul debe ir a naranja
  const r = s.acceptJoin({ id: 'g', name: 'G', preferredTeam: TEAM_BLUE });
  assert(r.ok);
  assert(r.player.team === TEAM_ORANGE);
});

run('migrateHost elige siguiente slot', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  s.acceptJoin({ id: 'g1', name: 'G1' });
  s.acceptJoin({ id: 'g2', name: 'G2' });
  const next = s.migrateHost('h');
  assert(next && next.id === 'g1');
  assert(s.hostId === 'g1');
  assert(s.pm.get('g1').isHost === true);
  assert(s.pm.get('h') == null || s.pm.get('h').isHost === false);
});

run('migrateHost sin candidatos cierra', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  // Solo el host; al migrar sin otros -> host-lost
  let lost = false;
  s.on('host-lost', () => { lost = true; });
  const next = s.migrateHost('h');
  assert(next == null);
  assert(lost);
  assert(s.closed);
});

run('leave de guest notifica y no cierra host', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  s.acceptJoin({ id: 'g1', name: 'G1' });
  s.leave('g1');
  assert(!s.closed);
  assert(s.pm.globalCount() === 1);
  assert(s.isHost);
});

run('leave remoto del host migra en sesión guest', () => {
  // Simula el punto de vista de un guest: el host se va y el guest ejecuta migrateHost
  const s = createSession({ localId: 'g1', localName: 'G1' });
  s.joinRoom('11111');
  // Forzar estado como si hubiera recibido snapshot con host + g1 + g2
  s.applyRemoteSnapshot({
    code: '11111',
    hostId: 'h',
    isHost: false,
    matchStarted: false,
    players: [
      { id: 'h', name: 'H', team: 0, slot: 0, isHost: true, status: 'ready' },
      { id: 'g1', name: 'G1', team: 0, slot: 1, isHost: false, status: 'ready' },
      { id: 'g2', name: 'G2', team: 1, slot: 4, isHost: false, status: 'ready' },
    ],
  });
  // Corregir isHost local
  s.setLocalHost(false);
  let migrated = null;
  s.on('host-migrated', (d) => { migrated = d; });
  s.leave('h'); // host remoto se va
  assert(migrated && migrated.newHostId === 'g1');
  assert(s.hostId === 'g1');
});

run('leave local cierra sesión', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  s.leave('h');
  assert(s.closed);
});

run('snapshot roundtrip', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom('99999');
  s.acceptJoin({ id: 'g1', name: 'Guest' });
  const snap = s.snapshot();
  assert(snap.players.length === 2);
  assert(snap.code === '99999');

  const s2 = createSession({ localId: 'g1', localName: 'Guest' });
  s2.joinRoom('99999');
  s2.applyRemoteSnapshot(snap);
  assert(s2.pm.globalCount() === 2);
  assert(s2.hostId === 'h');
});

run('startMatch marca PLAYING', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  s.acceptJoin({ id: 'g', name: 'G' });
  s.startMatch();
  assert(s.matchStarted);
  for (const p of s.pm.active()) assert(p.status === PlayerStatus.PLAYING);
});

run('joinRoom código limpia no-dígitos', () => {
  const s = createSession({ localId: 'g', localName: 'G' });
  const r = s.joinRoom('ab12cd345');
  assert(r.ok);
  assert(s.roomCode === '12345');
});

run('acceptJoin rechaza si no es host', () => {
  const s = createSession({ localId: 'g', localName: 'G' });
  s.joinRoom('11111');
  const r = s.acceptJoin({ id: 'x', name: 'X' });
  assert(!r.ok);
});

run('sala vacía tras leave de todos', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  s.acceptJoin({ id: 'g', name: 'G' });
  s.leave('g');
  assert(s.pm.globalCount() === 1);
  s.leave('h');
  assert(s.closed);
});

run('sala parcialmente llena (3 jugadores)', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  s.acceptJoin({ id: 'g1', name: 'G1' });
  s.acceptJoin({ id: 'g2', name: 'G2' });
  assert(s.pm.globalCount() === 3);
  assert(s.pm.countTeam(TEAM_BLUE) >= 1);
});

// ---------------------------------------------------------------------------
console.log('=== Sync — pack/unpack, seq gate, interpolación ===');
// ---------------------------------------------------------------------------

run('pack/unpack controls roundtrip', () => {
  const ctl = { throttle: 0.5, steer: -0.3, pitch: 0.1, yaw: 0, roll: -1, jump: true, boost: false, handbrake: true };
  const packed = packControls(ctl, 'pid1', 42);
  const u = unpackControls(packed);
  assert(u && u.playerId === 'pid1' && u.seq === 42);
  assert(Math.abs(u.controls.throttle - 0.5) < 0.02);
  assert(Math.abs(u.controls.steer - (-0.3)) < 0.02);
  assert(u.controls.jump === true);
  assert(u.controls.handbrake === true);
  assert(u.controls.boost === false);
});

run('pack/unpack state con 8 coches', () => {
  const cars = [];
  for (let i = 0; i < 8; i++) {
    cars.push({
      id: 'p' + i,
      state: {
        pos: { x: i * 100, y: 200, z: 17 },
        vel: { x: 1, y: 2, z: 0 },
        boost: 33,
        isOnGround: true,
        rot: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      },
    });
  }
  const ball = { pos: { x: 0, y: 0, z: 92 }, vel: { x: 0, y: 0, z: 0 } };
  const packed = packState({ ball, cars, seq: 7, tick: 100 });
  const u = unpackState(packed);
  assert(u && u.seq === 7 && u.tick === 100);
  assert(u.cars.length === 8);
  assert(u.cars[7].id === 'p7');
  assert(Math.abs(u.cars[3].state.pos.x - 300) < 0.01);
  assert(Math.abs(u.ball.pos.z - 92) < 0.01);
});

run('seqGate descarta obsoletos', () => {
  const gate = createSeqGate();
  assert(gate.accept('a', 1) === true);
  assert(gate.accept('a', 2) === true);
  assert(gate.accept('a', 2) === false);
  assert(gate.accept('a', 1) === false);
  assert(gate.accept('a', 5) === true);
  assert(gate.accept('b', 1) === true); // otro jugador independiente
});

run('interp buffer sample', () => {
  const buf = createInterpBuffer(8);
  const s0 = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, boost: 0, isOnGround: true, rot: [1,0,0,0,1,0,0,0,1] };
  const s1 = { pos: { x: 10, y: 0, z: 0 }, vel: { x: 1, y: 0, z: 0 }, boost: 10, isOnGround: true, rot: [1,0,0,0,1,0,0,0,1] };
  buf.push(1000, s0);
  buf.push(1100, s1);
  const mid = buf.sample(1050);
  assert(mid && Math.abs(mid.pos.x - 5) < 0.01);
});

run('unpackControls rechaza datos basura', () => {
  assert(unpackControls(null) == null);
  assert(unpackControls({}) == null);
  assert(unpackControls(['x']) == null);
});

run('unpackState rechaza datos basura', () => {
  assert(unpackState(null) == null);
  assert(unpackState([1, 2, 3]) == null);
});

// ---------------------------------------------------------------------------
console.log('=== Fuzz del núcleo multijugador ===');
// ---------------------------------------------------------------------------

run('fuzz: 200 operaciones aleatorias sin corromper', () => {
  const pm = createPlayerManager();
  const ids = [];
  for (let i = 0; i < 200; i++) {
    const op = i % 5;
    if (op === 0 || ids.length === 0) {
      const id = 'f' + i + '_' + Math.random().toString(36).slice(2, 6);
      const team = Math.random() < 0.5 ? TEAM_BLUE : TEAM_ORANGE;
      const r = pm.addPlayer({ id, team });
      if (r.ok) ids.push(id);
    } else if (op === 1 && ids.length) {
      const id = ids[Math.floor(Math.random() * ids.length)];
      pm.removePlayer(id);
      const idx = ids.indexOf(id);
      if (idx >= 0) ids.splice(idx, 1);
    } else if (op === 2 && ids.length) {
      const id = ids[Math.floor(Math.random() * ids.length)];
      pm.markDisconnected(id);
      const idx = ids.indexOf(id);
      if (idx >= 0) ids.splice(idx, 1);
    } else if (op === 3 && ids.length) {
      const id = ids[Math.floor(Math.random() * ids.length)];
      pm.changeTeam(id, Math.random() < 0.5 ? TEAM_BLUE : TEAM_ORANGE);
    } else {
      pm.nextHostCandidate(ids[0] || null);
    }
    // Invariantes
    assert(pm.globalCount() <= MAX_PLAYERS);
    assert(pm.countTeam(TEAM_BLUE) <= MAX_PER_TEAM);
    assert(pm.countTeam(TEAM_ORANGE) <= MAX_PER_TEAM);
    const slots = pm.slotToId().filter(x => x != null);
    assert(new Set(slots).size === slots.length, 'slots duplicados tras fuzz');
  }
});

run('fuzz: sesión con joins/leaves masivos', () => {
  const s = createSession({ localId: 'host', localName: 'Host' });
  s.createRoom('55555');
  const guests = [];
  for (let i = 0; i < 50; i++) {
    if (Math.random() < 0.6 && s.pm.globalCount() < 8) {
      const id = 'g' + i;
      const r = s.acceptJoin({ id, name: id });
      if (r.ok) guests.push(id);
    } else if (guests.length) {
      const id = guests.pop();
      s.leave(id);
    }
    assert(s.pm.globalCount() <= 8);
  }
});

run('simulación 8 clientes lógicos (in-process)', () => {
  // Host + 7 guests como sesiones independientes sincronizadas por snapshot
  const host = createSession({ localId: 'p0', localName: 'Host' });
  host.createRoom('88888');
  const guests = [];
  for (let i = 1; i < 8; i++) {
    const g = createSession({ localId: 'p' + i, localName: 'P' + i });
    g.joinRoom('88888');
    const join = host.acceptJoin({ id: 'p' + i, name: 'P' + i, preferredTeam: i < 4 ? TEAM_BLUE : TEAM_ORANGE });
    assert(join.ok, 'join p' + i);
    guests.push(g);
  }
  assert(host.pm.globalCount() === 8);
  const snap = host.snapshot();
  for (const g of guests) {
    g.applyRemoteSnapshot(snap);
    assert(g.pm.globalCount() === 8);
  }
  // Rechazar 9º
  const r = host.acceptJoin({ id: 'p8', name: 'P8' });
  assert(!r.ok);
  // Desconectar 2, verificar conteo
  host.leave('p7');
  host.leave('p6');
  assert(host.pm.globalCount() === 6);
  // Migración
  const next = host.migrateHost('p0');
  assert(next != null);
  assert(host.hostId === next.id);
});

run('nunca dos jugadores mismo ID en snapshot', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  for (let i = 0; i < 7; i++) s.acceptJoin({ id: 'g' + i, name: 'G' + i });
  const ids = s.snapshot().players.map(p => p.id);
  assert(new Set(ids).size === ids.length);
});

run('nunca dos jugadores mismo slot en snapshot', () => {
  const s = createSession({ localId: 'h', localName: 'H' });
  s.createRoom();
  for (let i = 0; i < 7; i++) s.acceptJoin({ id: 'g' + i, name: 'G' + i });
  const slots = s.snapshot().players.map(p => p.slot);
  assert(new Set(slots).size === slots.length);
});

// ---------------------------------------------------------------------------
console.log('=== Physics adapter (mock Module) ===');
// ---------------------------------------------------------------------------

run('physics adapter pool 8 coches sin fantasma', async () => {
  // Mock mínimo del Module WASM
  let nextId = 10;
  const poses = new Map();
  const Module = {
    addCar(team) { const id = nextId++; poses.set(id, { team }); return id; },
    setCarPose(id, x, y, z) { poses.set(id, { ...(poses.get(id) || {}), x, y, z }); },
    setCarBoost() {},
    setCarControls() {},
    getCarState(id) {
      const p = poses.get(id) || { x: 0, y: 0, z: 0 };
      return { pos: { x: p.x || 0, y: p.y || 0, z: p.z || 0 }, vel: { x: 0, y: 0, z: 0 }, boost: 33, isOnGround: true, rot: [1,0,0,0,1,0,0,0,1] };
    },
    getBallState() { return { pos: { x: 0, y: 0, z: 92 }, vel: { x: 0, y: 0, z: 0 } }; },
    setCarState() {},
  };
  const { createPhysicsAdapter } = await import('../physics-adapter.js');
  const phys = createPhysicsAdapter({ Module, scene: null, carMeshTemplate: null });
  const players = [];
  for (let i = 0; i < 8; i++) {
    players.push({
      id: 'p' + i,
      team: i < 4 ? 0 : 1,
      slot: i,
      spawnIndex: i % 4,
    });
  }
  phys.ensurePlayers(players);
  assert(phys.carCount === 8);
  // Liberar 3
  phys.releaseCar('p0');
  phys.releaseCar('p1');
  phys.releaseCar('p2');
  assert(phys.carCount === 5);
  // Reañadir — debe reutilizar pool
  phys.ensurePlayers(players);
  assert(phys.carCount === 8);
  phys.clear();
  assert(phys.carCount === 0);
});

// ---------------------------------------------------------------------------
console.log('Passed:', passed, 'Failed:', failed);
if (failed > 0) process.exit(1);
console.log('Nucleo multijugador 4v4: todas las pruebas pasaron.');
