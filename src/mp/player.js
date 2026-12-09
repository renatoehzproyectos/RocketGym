/**
 * Representación de un jugador en la sesión 4v4.
 * Estructura dinámica — sin carId2 ni variables fijas por jugador.
 */
import { TEAM_BLUE, TEAM_ORANGE, PlayerStatus, MAX_PER_TEAM, MAX_PLAYERS } from './constants.js';

export function createPlayer({
  id,
  peerId = null,
  name = 'Player',
  team = TEAM_BLUE,
  slot = -1,
  isHost = false,
  isLocal = false,
  status = PlayerStatus.CONNECTING,
}) {
  return {
    id: String(id),
    peerId,
    name: String(name || 'Player').slice(0, 20),
    team: team === TEAM_ORANGE ? TEAM_ORANGE : TEAM_BLUE,
    slot: Number(slot),
    isHost: !!isHost,
    isLocal: !!isLocal,
    status,
    // Física
    carId: null,          // ID en el motor WASM (solo host o local)
    mesh: null,           // THREE.Object3D clonado
    // Estado de red
    lastControls: {
      throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0,
      jump: false, boost: false, handbrake: false,
    },
    lastState: null,      // último snapshot recibido o generado
    lastSeenAt: 0,
    rtt: 0,
    // Reaparición
    spawnIndex: -1,
    // Secuencia para descartar mensajes obsoletos
    seq: 0,
  };
}

/**
 * Gestor de jugadores, slots y equipos.
 * Garantiza:
 * - Máx 4 por equipo, 8 globales.
 * - IDs y slots únicos.
 * - Rechazo del 9º jugador.
 * - Orden determinista de slots para migración de host.
 */
export function createPlayerManager() {
  /** @type {Map<string, ReturnType<typeof createPlayer>>} */
  const players = new Map();
  /** slot -> playerId  (0-3 blue, 4-7 orange) */
  const slotToId = new Array(MAX_PLAYERS).fill(null);

  function countTeam(team) {
    let n = 0;
    for (const p of players.values()) {
      if (p.team === team && p.status !== PlayerStatus.DISCONNECTED) n++;
    }
    return n;
  }

  function globalCount() {
    let n = 0;
    for (const p of players.values()) {
      if (p.status !== PlayerStatus.DISCONNECTED) n++;
    }
    return n;
  }

  function findFreeSlot(team) {
    const base = team === TEAM_ORANGE ? MAX_PER_TEAM : 0;
    for (let i = 0; i < MAX_PER_TEAM; i++) {
      if (slotToId[base + i] == null) return base + i;
    }
    return -1;
  }

  /**
   * Intenta añadir un jugador. Devuelve { ok, player, reason }.
   */
  function addPlayer(opts) {
    const id = String(opts.id || '');
    if (!id) return { ok: false, reason: 'invalid' };
    if (players.has(id)) return { ok: false, reason: 'dup_id' };

    if (globalCount() >= MAX_PLAYERS) return { ok: false, reason: 'full' };

    let team = opts.team === TEAM_ORANGE ? TEAM_ORANGE : TEAM_BLUE;
    if (countTeam(team) >= MAX_PER_TEAM) {
      // Intentar el otro equipo si el preferido está lleno
      const other = team === TEAM_BLUE ? TEAM_ORANGE : TEAM_BLUE;
      if (countTeam(other) >= MAX_PER_TEAM) return { ok: false, reason: 'full' };
      team = other;
    }

    let slot;
    if (opts.slot != null && opts.slot >= 0 && opts.slot < MAX_PLAYERS) {
      if (slotToId[opts.slot] != null) return { ok: false, reason: 'dup_slot' };
      slot = opts.slot;
      // Corregir equipo según slot
      team = slot < MAX_PER_TEAM ? TEAM_BLUE : TEAM_ORANGE;
      if (countTeam(team) >= MAX_PER_TEAM) return { ok: false, reason: 'team_full' };
    } else {
      slot = findFreeSlot(team);
      if (slot < 0) return { ok: false, reason: 'dup_slot' };
    }

    const player = createPlayer({
      ...opts,
      id,
      team,
      slot,
    });
    players.set(id, player);
    slotToId[slot] = id;
    player.spawnIndex = slot % MAX_PER_TEAM;
    return { ok: true, player };
  }

  function removePlayer(id) {
    const p = players.get(String(id));
    if (!p) return false;
    if (p.slot >= 0 && p.slot < MAX_PLAYERS) slotToId[p.slot] = null;
    players.delete(String(id));
    return true;
  }

  function markDisconnected(id) {
    const p = players.get(String(id));
    if (!p) return false;
    p.status = PlayerStatus.DISCONNECTED;
    // Liberar slot para que otro pueda ocuparlo
    if (p.slot >= 0 && p.slot < MAX_PLAYERS) slotToId[p.slot] = null;
    p.slot = -1;
    return true;
  }

  function get(id) {
    return players.get(String(id)) || null;
  }

  function getBySlot(slot) {
    const id = slotToId[slot];
    return id ? players.get(id) : null;
  }

  function getByPeerId(peerId) {
    for (const p of players.values()) {
      if (p.peerId === peerId) return p;
    }
    return null;
  }

  function all() {
    return Array.from(players.values());
  }

  function active() {
    return all().filter(p => p.status !== PlayerStatus.DISCONNECTED);
  }

  function byTeam(team) {
    return active().filter(p => p.team === team);
  }

  /**
   * Orden determinista de slots para elegir el próximo host:
   * slot 0 (azul 0) -> 1 -> 2 -> 3 -> 4 (naranja 0) -> ...
   */
  function nextHostCandidate(excludeId = null) {
    for (let s = 0; s < MAX_PLAYERS; s++) {
      const id = slotToId[s];
      if (!id || id === excludeId) continue;
      const p = players.get(id);
      if (p && p.status !== PlayerStatus.DISCONNECTED) return p;
    }
    // Fallback: cualquier activo no excluido
    for (const p of active()) {
      if (p.id !== excludeId) return p;
    }
    return null;
  }

  function setStatus(id, status) {
    const p = get(id);
    if (p) p.status = status;
  }

  function changeTeam(id, team) {
    const p = get(id);
    if (!p || p.status === PlayerStatus.DISCONNECTED) return { ok: false, reason: 'invalid' };
    const t = team === TEAM_ORANGE ? TEAM_ORANGE : TEAM_BLUE;
    if (p.team === t) return { ok: true, player: p };
    if (countTeam(t) >= MAX_PER_TEAM) return { ok: false, reason: 'team_full' };
    // Liberar slot actual
    if (p.slot >= 0 && p.slot < MAX_PLAYERS) slotToId[p.slot] = null;
    p.team = t;
    const slot = findFreeSlot(t);
    if (slot < 0) {
      // Rollback imposible en práctica; devolver error
      return { ok: false, reason: 'dup_slot' };
    }
    p.slot = slot;
    p.spawnIndex = slot % MAX_PER_TEAM;
    slotToId[slot] = p.id;
    return { ok: true, player: p };
  }

  function clear() {
    players.clear();
    slotToId.fill(null);
  }

  return {
    addPlayer,
    removePlayer,
    markDisconnected,
    get,
    getBySlot,
    getByPeerId,
    all,
    active,
    byTeam,
    countTeam,
    globalCount,
    nextHostCandidate,
    setStatus,
    changeTeam,
    clear,
    slotToId: () => slotToId.slice(),
  };
}
