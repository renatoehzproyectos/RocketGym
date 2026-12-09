/**
 * Núcleo de sesión: salas, host autoritativo, migración de host.
 * No conoce PeerJS ni física — solo estado lógico de la partida.
 */
import {
  MAX_PLAYERS, TEAM_BLUE, TEAM_ORANGE, PlayerStatus,
  RejectReason, MsgType, HOST_TIMEOUT_MS,
} from './constants.js';
import { createPlayerManager } from './player.js';

export function createSession({ localId, localName = 'Player' }) {
  const pm = createPlayerManager();
  let roomCode = null;
  let isHost = false;
  let hostId = null;
  let closed = false;
  let matchStarted = false;
  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map();

  function emit(ev, data) {
    const set = listeners.get(ev);
    if (set) for (const fn of set) try { fn(data); } catch (e) { console.error('[session]', e); }
  }

  function on(ev, fn) {
    if (!listeners.has(ev)) listeners.set(ev, new Set());
    listeners.get(ev).add(fn);
    return () => listeners.get(ev).delete(fn);
  }

  function makeCode() {
    return String(10000 + Math.floor(Math.random() * 90000));
  }

  /**
   * Crea sala como host.
   */
  function createRoom(code = null) {
    if (closed) return { ok: false, reason: RejectReason.CLOSED };
    roomCode = code || makeCode();
    isHost = true;
    hostId = localId;
    const res = pm.addPlayer({
      id: localId,
      name: localName,
      team: TEAM_BLUE,
      slot: 0,
      isHost: true,
      isLocal: true,
      status: PlayerStatus.READY,
    });
    if (!res.ok) return res;
    emit('room', { code: roomCode, host: true });
    return { ok: true, code: roomCode, player: res.player };
  }

  /**
   * Unirse a sala existente (como guest). El host validará.
   */
  function joinRoom(code, preferredTeam = TEAM_BLUE) {
    if (closed) return { ok: false, reason: RejectReason.CLOSED };
    roomCode = String(code).replace(/\D/g, '').slice(0, 5);
    isHost = false;
    // El jugador local se añade provisionalmente; el host confirma slot/equipo.
    const res = pm.addPlayer({
      id: localId,
      name: localName,
      team: preferredTeam,
      isHost: false,
      isLocal: true,
      status: PlayerStatus.CONNECTING,
    });
    if (!res.ok) return res;
    emit('joining', { code: roomCode });
    return { ok: true, code: roomCode, player: res.player };
  }

  /**
   * Host acepta o rechaza un join remoto.
   * @returns {{ ok: boolean, player?: any, reason?: string }}
   */
  function acceptJoin({ id, name, preferredTeam, peerId }) {
    if (!isHost || closed) return { ok: false, reason: RejectReason.CLOSED };
    if (pm.globalCount() >= MAX_PLAYERS) return { ok: false, reason: RejectReason.FULL };

    // Balanceo simple: preferir el equipo con menos jugadores
    let team = preferredTeam === TEAM_ORANGE ? TEAM_ORANGE : TEAM_BLUE;
    if (pm.countTeam(team) >= 4) {
      team = team === TEAM_BLUE ? TEAM_ORANGE : TEAM_BLUE;
      if (pm.countTeam(team) >= 4) return { ok: false, reason: RejectReason.FULL };
    }

    const res = pm.addPlayer({
      id,
      name: name || 'Player',
      team,
      peerId,
      isHost: false,
      isLocal: false,
      status: PlayerStatus.READY,
    });
    if (!res.ok) return res;
    emit('player-joined', res.player);
    return res;
  }

  function leave(id = localId) {
    const p = pm.get(id);
    if (!p) return;
    const wasHost = p.isHost || id === hostId;
    pm.removePlayer(id);
    emit('player-left', { id, wasHost });

    if (id === localId) {
      closed = true;
      emit('closed', { reason: 'left' });
      return;
    }

    // Si el host se fue, migrar
    if (wasHost) {
      migrateHost(id);
    }
  }

  /**
   * Migración de host: elige el siguiente slot ocupado en orden 0..7.
   * Determinista: todos los clientes que vean el mismo estado eligen el mismo nuevo host.
   */
  function migrateHost(oldHostId) {
    const next = pm.nextHostCandidate(oldHostId);
    if (!next) {
      emit('host-lost', { recoverable: false });
      closed = true;
      return null;
    }
    // Limpiar flags de host anteriores
    for (const p of pm.all()) p.isHost = false;
    next.isHost = true;
    hostId = next.id;
    isHost = (next.id === localId);
    emit('host-migrated', { newHostId: next.id, isLocalHost: isHost, player: next });
    return next;
  }

  function setLocalHost(v) {
    isHost = !!v;
    if (isHost) {
      hostId = localId;
      const p = pm.get(localId);
      if (p) {
        for (const x of pm.all()) x.isHost = false;
        p.isHost = true;
      }
    }
  }

  function snapshot() {
    return {
      code: roomCode,
      hostId,
      isHost,
      matchStarted,
      players: pm.active().map(p => ({
        id: p.id,
        name: p.name,
        team: p.team,
        slot: p.slot,
        isHost: p.isHost,
        status: p.status,
        spawnIndex: p.spawnIndex,
        peerId: p.peerId || null,
      })),
    };
  }

  function applyRemoteSnapshot(snap) {
    if (!snap || !Array.isArray(snap.players)) return;
    // Reconstruir manager desde snapshot del host (solo guests)
    if (isHost) return;
    pm.clear();
    for (const rp of snap.players) {
      pm.addPlayer({
        id: rp.id,
        name: rp.name,
        team: rp.team,
        slot: rp.slot,
        isHost: rp.isHost,
        isLocal: rp.id === localId,
        status: rp.status || PlayerStatus.READY,
        peerId: rp.peerId || null,
      });
    }
    hostId = snap.hostId;
    matchStarted = !!snap.matchStarted;
    emit('synced', snapshot());
  }

  function startMatch() {
    matchStarted = true;
    for (const p of pm.active()) p.status = PlayerStatus.PLAYING;
    emit('match-start', snapshot());
  }

  function changeLocalTeam(team) {
    const res = pm.changeTeam(localId, team);
    if (res.ok) emit('team-changed', res.player);
    return res;
  }

  return {
    pm,
    get roomCode() { return roomCode; },
    get isHost() { return isHost; },
    get hostId() { return hostId; },
    get closed() { return closed; },
    get matchStarted() { return matchStarted; },
    get localId() { return localId; },
    createRoom,
    joinRoom,
    acceptJoin,
    leave,
    migrateHost,
    setLocalHost,
    snapshot,
    applyRemoteSnapshot,
    startMatch,
    changeLocalTeam,
    on,
    emit,
  };
}
