// Núcleo del multijugador (sin DOM ni red): sala con límite por equipo, validación de nombres y paquetes,
// codecs compactos de controles/estado y buffer de interpolación. UMD: el navegador lo carga como
// `window.MPCore`; los tests lo importan con `require` (tests/mp/*.mjs).
(function (root) {
  'use strict';

  const MAX_PER_TEAM = 4;
  const MAX_PLAYERS = MAX_PER_TEAM * 2;   // 4 vs 4
  const PROTO = 2;                        // versión del protocolo (1 = el viejo 1v1)
  const POS_LIM = 30000, VEL_LIM = 12000, ANG_LIM = 100;

  // ---------------------------------------------------------------- utilidades
  function num(v, lo, hi, d) {
    v = +v;
    if (!Number.isFinite(v)) return d === undefined ? 0 : d;
    return v < lo ? lo : v > hi ? hi : v;
  }
  /** Nombre visible: sin caracteres de control ni < > & " ', espacios colapsados, máx. 20. */
  function cleanName(s, fallback) {
    let t = typeof s === 'string' ? s : (s == null ? '' : String(s));
    t = t.replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20).trim();
    return t.length >= 1 ? t : (fallback || 'Jugador');
  }
  function randomId() {
    const c = root.crypto;
    if (c && c.getRandomValues) { const a = new Uint32Array(3); c.getRandomValues(a); return Array.from(a, (n) => n.toString(36)).join('').slice(0, 14); }
    return (Math.random().toString(36) + Math.random().toString(36)).replace(/\./g, '').slice(0, 14);
  }
  const validId = (s) => typeof s === 'string' && /^[a-z0-9]{4,20}$/.test(s);

  // ---------------------------------------------------------------- sala
  // Jugador: {id, name, slot 0..7 (índice global estable), team 0|1, teamIdx 0..3 (hueco de saque dentro del equipo)}
  function createRoster() {
    let players = [];
    let hostId = null;
    const byId = (id) => players.find((p) => p.id === id) || null;
    const count = (team) => players.reduce((n, p) => n + (p.team === team ? 1 : 0), 0);
    const lowestFree = (used, max) => { for (let i = 0; i < max; i++) if (!used.has(i)) return i; return -1; };

    function uniqueName(name, selfId) {
      let n = cleanName(name), k = 2;
      const taken = (x) => players.some((p) => p.id !== selfId && p.name.toLowerCase() === x.toLowerCase());
      if (!taken(n)) return n;
      for (; k < 20; k++) {
        const suf = ' (' + k + ')', cand = n.slice(0, 20 - suf.length) + suf;
        if (!taken(cand)) return cand;
      }
      return n.slice(0, 15) + ' ' + randomId().slice(0, 4);
    }

    return {
      get hostId() { return hostId; },
      set hostId(v) { hostId = v; },
      get size() { return players.length; },
      isFull() { return players.length >= MAX_PLAYERS; },
      count,
      get(id) { return byId(id); },
      bySlot(slot) { return players.find((p) => p.slot === slot) || null; },
      list() { return players.slice().sort((a, b) => a.slot - b.slot); },
      /** Añade un jugador. Equipo con menos gente (empate -> azul); nunca más de 4 por equipo. */
      add(id, name) {
        if (!validId(id)) return { ok: false, reason: 'id' };
        const ex = byId(id);
        if (ex) return { ok: true, player: ex, existed: true };
        if (players.length >= MAX_PLAYERS) return { ok: false, reason: 'full' };
        const c0 = count(0), c1 = count(1);
        let team = c0 <= c1 ? 0 : 1;
        if (count(team) >= MAX_PER_TEAM) team = 1 - team;
        if (count(team) >= MAX_PER_TEAM) return { ok: false, reason: 'full' };
        const slot = lowestFree(new Set(players.map((p) => p.slot)), MAX_PLAYERS);
        const teamIdx = lowestFree(new Set(players.filter((p) => p.team === team).map((p) => p.teamIdx)), MAX_PER_TEAM);
        if (slot < 0 || teamIdx < 0) return { ok: false, reason: 'full' };
        const player = { id, name: uniqueName(name, id), slot, team, teamIdx };
        players.push(player);
        return { ok: true, player, existed: false };
      },
      remove(id) {
        const i = players.findIndex((p) => p.id === id);
        if (i < 0) return null;
        return players.splice(i, 1)[0];
      },
      rename(id, name) { const p = byId(id); if (p) p.name = uniqueName(name, id); return p; },
      /** Equipos de la sala sin huecos: lo usa el host tras salir alguien para que los saques queden ordenados. */
      toWire() { return { h: hostId, p: this.list().map((p) => [p.id, p.name, p.slot, p.team, p.teamIdx]) }; },
      /** Reemplaza la sala por la que manda el host. Devuelve false (y no toca nada) si el mensaje es inválido. */
      fromWire(w) {
        if (!w || !Array.isArray(w.p) || w.p.length > MAX_PLAYERS || w.p.length < 1) return false;
        const out = [], ids = new Set(), slots = new Set(), idx = [new Set(), new Set()];
        for (const e of w.p) {
          if (!Array.isArray(e) || e.length < 5) return false;
          const [id, name, slot, team, teamIdx] = e;
          if (!validId(id) || ids.has(id)) return false;
          if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_PLAYERS || slots.has(slot)) return false;
          if (team !== 0 && team !== 1) return false;
          if (!Number.isInteger(teamIdx) || teamIdx < 0 || teamIdx >= MAX_PER_TEAM || idx[team].has(teamIdx)) return false;
          ids.add(id); slots.add(slot); idx[team].add(teamIdx);
          out.push({ id, name: cleanName(name), slot, team, teamIdx });
        }
        if (out.some((p, _, a) => a.filter((q) => q.team === p.team).length > MAX_PER_TEAM)) return false;
        players = out;
        hostId = validId(w.h) ? w.h : null;
        return true;
      },
    };
  }

  // ---------------------------------------------------------------- codecs
  const NEUTRAL = Object.freeze({ throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false });

  /** ['c', thr, str, pitch, yaw, roll (x100), flags (1 salto, 2 boost, 4 freno de mano)] */
  function packControls(ctl) {
    const g = (k) => Math.round(num(ctl && ctl[k], -1, 1) * 100);
    return ['c', g('throttle'), g('steer'), g('pitch'), g('yaw'), g('roll'),
      (ctl && ctl.jump ? 1 : 0) | (ctl && ctl.boost ? 2 : 0) | (ctl && ctl.handbrake ? 4 : 0)];
  }
  function unpackControls(a) {
    if (!Array.isArray(a) || a[0] !== 'c' || a.length < 7) return null;
    const f = num(a[6], 0, 7, 0) | 0;
    return {
      throttle: num(a[1], -100, 100) / 100, steer: num(a[2], -100, 100) / 100, pitch: num(a[3], -100, 100) / 100,
      yaw: num(a[4], -100, 100) / 100, roll: num(a[5], -100, 100) / 100,
      jump: !!(f & 1), boost: !!(f & 2), handbrake: !!(f & 4),
    };
  }

  // Estado: ['s', seq, ht, bx,by,bz, bvx,bvy,bvz, bwx,bwy,bwz, n, (slot,x,y,z,vx,vy,vz,r0..r8,boost,flags)*n]
  const HDR = 13, PER_CAR = 18;
  /** snap: {seq, ht, ball:{x,y,z,vx,vy,vz,wx,wy,wz}, cars:[{slot,x,y,z,vx,vy,vz,rot:[9],boost,ground,sup}]} */
  function packState(snap) {
    const b = snap.ball, cars = snap.cars;
    const out = ['s', snap.seq | 0, Math.round(snap.ht || 0),
      Math.round(b.x), Math.round(b.y), Math.round(b.z), Math.round(b.vx), Math.round(b.vy), Math.round(b.vz),
      Math.round(num(b.wx, -ANG_LIM, ANG_LIM) * 100), Math.round(num(b.wy, -ANG_LIM, ANG_LIM) * 100), Math.round(num(b.wz, -ANG_LIM, ANG_LIM) * 100),
      cars.length];
    for (const c of cars) {
      out.push(c.slot, Math.round(c.x), Math.round(c.y), Math.round(c.z), Math.round(c.vx), Math.round(c.vy), Math.round(c.vz));
      for (let k = 0; k < 9; k++) out.push(Math.round(num(c.rot[k], -1, 1) * 1000));
      out.push(Math.round(num(c.boost, 0, 100)), (c.ground ? 1 : 0) | (c.sup ? 2 : 0));
    }
    return out;
  }
  /** Devuelve null si el paquete es inválido (longitud, tipos, slots repetidos...). Todo valor se limita a rangos físicos. */
  function unpackState(a) {
    if (!Array.isArray(a) || a[0] !== 's' || a.length < HDR) return null;
    const n = a[12];
    if (!Number.isInteger(n) || n < 0 || n > MAX_PLAYERS || a.length !== HDR + n * PER_CAR) return null;
    const P = (v) => num(v, -POS_LIM, POS_LIM), V = (v) => num(v, -VEL_LIM, VEL_LIM);
    const snap = {
      seq: num(a[1], 0, 4294967295) | 0, ht: num(a[2], 0, 1e12),
      ball: { x: P(a[3]), y: P(a[4]), z: P(a[5]), vx: V(a[6]), vy: V(a[7]), vz: V(a[8]),
        wx: num(a[9], -ANG_LIM * 100, ANG_LIM * 100) / 100, wy: num(a[10], -ANG_LIM * 100, ANG_LIM * 100) / 100, wz: num(a[11], -ANG_LIM * 100, ANG_LIM * 100) / 100 },
      cars: [], bySlot: new Array(MAX_PLAYERS).fill(null),
    };
    let i = HDR;
    for (let k = 0; k < n; k++, i += PER_CAR) {
      const slot = a[i];
      if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_PLAYERS || snap.bySlot[slot]) return null;
      const rot = new Array(9);
      for (let r = 0; r < 9; r++) rot[r] = num(a[i + 7 + r], -1000, 1000) / 1000;
      const f = num(a[i + 17], 0, 3, 0) | 0;
      const car = { slot, x: P(a[i + 1]), y: P(a[i + 2]), z: P(a[i + 3]), vx: V(a[i + 4]), vy: V(a[i + 5]), vz: V(a[i + 6]),
        rot, boost: num(a[i + 16], 0, 100), ground: !!(f & 1), sup: !!(f & 2) };
      snap.cars.push(car); snap.bySlot[slot] = car;
    }
    return snap;
  }

  /** Normaliza lo que llega por el canal (string JSON, o ya objeto/array). Devuelve null si no se puede leer. */
  function decode(raw) {
    if (raw == null) return null;
    let d = raw;
    if (typeof d === 'string') {
      if (d.length > 20000) return null;
      try { d = JSON.parse(d); } catch (e) { return null; }
    }
    if (d && typeof d === 'object' && !Array.isArray(d) && d[0] !== undefined) {   // array-like {0:'c',1:..} que entrega PeerJS a veces
      const a = []; for (let i = 0; i < 64 && d[i] !== undefined; i++) a.push(d[i]); d = a;
    }
    return d !== null && typeof d === 'object' ? d : null;
  }

  // ---------------------------------------------------------------- interpolación
  // Guarda los últimos estados con su hora de llegada y devuelve el par (a, b, t) para pintar "algo en el pasado"
  // (retardo adaptativo ≈ 2 intervalos entre paquetes), lo que da movimiento suave aunque la red tenga jitter.
  function createInterp() {
    const buf = [];
    let lastSeq = -1, gap = 33, lastAt = 0;
    const out = { a: null, b: null, t: 0, age: 0 };
    return {
      get delay() { return Math.min(180, Math.max(60, gap * 2.2)); },
      get last() { return buf.length ? buf[buf.length - 1].snap : null; },
      reset() { buf.length = 0; lastSeq = -1; lastAt = 0; },
      get size() { return buf.length; },
      push(snap, now) {
        if (!snap || snap.seq <= lastSeq) return false;      // duplicado o llegado fuera de orden
        if (lastAt) { const g = now - lastAt; if (g > 0 && g < 1000) gap += (g - gap) * 0.1; }
        lastAt = now; lastSeq = snap.seq;
        buf.push({ snap, at: now });
        if (buf.length > 24) buf.shift();
        return true;
      },
      sample(now) {
        const n = buf.length;
        if (!n) return null;
        const rt = now - this.delay;
        out.age = now - buf[n - 1].at;
        if (rt <= buf[0].at) { out.a = out.b = buf[0].snap; out.t = 0; return out; }
        if (rt >= buf[n - 1].at) { out.a = out.b = buf[n - 1].snap; out.t = 0; return out; }
        for (let i = n - 1; i > 0; i--) {
          if (buf[i - 1].at <= rt) {
            const A = buf[i - 1], B = buf[i], span = B.at - A.at;
            out.a = A.snap; out.b = B.snap; out.t = span > 0 ? (rt - A.at) / span : 1;
            return out;
          }
        }
        out.a = out.b = buf[0].snap; out.t = 0; return out;
      },
    };
  }

  const api = { MAX_PER_TEAM, MAX_PLAYERS, PROTO, NEUTRAL, num, cleanName, randomId, validId, createRoster,
    packControls, unpackControls, packState, unpackState, decode, createInterp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MPCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
