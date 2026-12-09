// Sesión multijugador (sin DOM, sin PeerJS): host autoritativo + invitados, hasta 4 por equipo (8 en total).
// Todo lo externo entra por `env`, así se prueba en Node con la física real y un transporte en memoria
// (tests/mp/*.mjs). El tiempo lo dicta quien llama (`update(now)`): ningún setTimeout interno.
//
//   env.transport  {listen(addr, {onOpen,onConnection,onError}) -> {close()}, connect(addr) -> conn}
//                  conn: {open, send(str)->bool, close(), backlog()->bytes, onopen, onmessage, onclose, onerror}
//   env.world      MPWorld.createWorld(...)           env.contain(carId, pos)  limita el coche a la cancha
//   env.clock      () => ms                           env.emit(ev)             avisos para la UI
//
// Topología en estrella: el host simula y retransmite el estado; los invitados mandan sus controles.
// Si el host desaparece, el jugador con menor slot que siga vivo pasa a ser el host y los demás se reconectan.
(function (root) {
  'use strict';
  const C = root.MPCore || require('./mp_core.js');

  const T = {
    JOIN: 15000,        // máximo esperando entrar a una sala
    HOST_SILENCE: 4000, // sin estado del host -> se considera perdido
    PEER_SILENCE: 15000,// el host da de baja a quien no manda nada (una pestaña oculta sigue mandando latidos)
    HELLO: 8000,        // una conexión nueva debe presentarse en este tiempo
    ELECT: 6000,        // tiempo por candidato a nuevo host
    GRACE: 14000,       // tras migrar, plazo para que los demás se reconecten
    CTL_STALE: 600,     // controles más viejos que esto se anulan (no dejar teclas pegadas)
    PING: 1000,
  };
  const NEUTRAL = C.NEUTRAL;

  function addrOf(code, gen, slot) { return 'rp' + code + (gen ? 'g' + gen + 's' + slot : ''); }
  const makeCode = () => String(10000 + Math.floor(Math.random() * 80000));   // 10000-89999: el 90000-90015 es el pool de salas públicas (mp_match.js)
  const cleanCode = (c) => String(c || '').replace(/\D/g, '').slice(0, 5);

  function createSession(env) {
    const { transport, world } = env;
    const clock = env.clock || (() => Date.now());
    const emit = (ev) => { try { if (env.emit) env.emit(ev); } catch (e) { /* un fallo de UI no debe tumbar la red */ } };
    const myId = env.id && C.validId(env.id) ? env.id : C.randomId();
    const myName = C.cleanName(env.name, 'Jugador');

    let role = null, phase = 'idle';   // phase: idle | hosting | joining | playing | electing | ended
    let code = '', gen = 0;
    let roster = C.createRoster();
    let me = null;
    let listener = null, listenTries = 0, hostPool = null;
    let pubListener = null, pubNext = 0, pubTries = 0;   // tras migrar, el nuevo host también reclama la dirección original del código
    const stats = { in: 0, out: 0, bad: 0 };
    const tmpCar = {}, tmpBall = {};

    // host
    let peers = [];
    let ticks = 0, seq = 0;
    const grace = new Map();           // id -> límite (jugadores que debían reconectarse tras una migración)
    // invitado
    let hostConn = null, lastRx = 0, lastPing = 0, rtt = 0, joinStart = 0, lastTry = 0, everWelcomed = false;
    let interp = C.createInterp(), elect = null, lastSnap = null;

    // ---------------------------------------------------------------- envío
    function send(conn, msg) {
      if (!conn || !conn.open) return false;
      try { const ok = conn.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); if (ok !== false) { stats.out++; return true; } } catch (e) { /* canal roto: llegará onclose */ }
      return false;
    }
    const readyPeers = () => peers.filter((p) => p.ready && !p.dying);
    const rankInTeam = (pl) => roster.list().filter((p) => p.team === pl.team).sort((a, b) => a.teamIdx - b.teamIdx).findIndex((p) => p.id === pl.id);
    function placeOne(pl) { world.place(pl.slot, pl.team, Math.max(0, rankInTeam(pl)), roster.count(pl.team)); }

    function reset() {
      closeAll();
      role = null; phase = 'idle'; code = ''; gen = 0; roster = C.createRoster(); me = null; seq = 0; ticks = 0;
      peers = []; grace.clear(); hostConn = null; elect = null; lastSnap = null; interp = C.createInterp();
      rtt = 0; everWelcomed = false; listenTries = 0; pubNext = 0; pubTries = 0;
      stats.in = stats.out = stats.bad = 0;
    }
    function closeAll() {
      for (const p of peers) { try { p.conn.close(); } catch (e) { /* ya cerrada */ } }
      peers = [];
      if (hostConn) { try { hostConn.close(); } catch (e) { /* ya cerrada */ } hostConn = null; }
      if (elect && elect.conn) { try { elect.conn.close(); } catch (e) { /* ya cerrada */ } }
      if (listener) { try { listener.close(); } catch (e) { /* ya cerrada */ } listener = null; }
    }
    function end(reason) {
      if (phase === 'ended') return;
      closeAll();
      phase = 'ended'; role = null;
      emit({ type: 'ended', reason });
    }

    // ---------------------------------------------------------------- host
    function host(codeIn, opts) {
      reset();
      hostPool = opts && Array.isArray(opts.pool) ? opts.pool.slice() : null;   // códigos de reserva si el primero ya está ocupado
      role = 'host'; phase = 'hosting'; code = cleanCode(codeIn) || makeCode(); gen = 0;
      roster.hostId = myId;
      const r = roster.add(myId, myName); me = r.player;
      world.acquire(me.slot, me.team, true);
      listen();
      return code;
    }
    function listen() {
      const addr = addrOf(code, gen, me.slot);
      let l = null;
      l = transport.listen(addr, {
        onOpen() { emit({ type: 'status', text: 'waiting' }); emit({ type: 'roster' }); },
        onConnection: onIncoming,
        onError(err) {
          if (l !== listener) return;
          const type = err && (err.type || err.message);
          if (type === 'unavailable-id' && hostPool && gen === 0) {   // sala pública: probar el siguiente código del pool
            try { l.close(); } catch (e) { /* ya cerrado */ }
            listener = null;
            const nxt = hostPool.shift();
            if (nxt) { code = nxt; emit({ type: 'code', code }); listen(); }
            else { closeAll(); phase = 'ended'; role = null; emit({ type: 'poolTaken' }); }
            return;
          }
          if (type === 'unavailable-id' && listenTries < 6) {   // el código ya existe en el servidor: probar otro
            listenTries++;
            try { l.close(); } catch (e) { /* ya cerrado */ }
            listener = null;
            if (gen === 0) { code = makeCode(); emit({ type: 'code', code }); }
            listen();
            return;
          }
          emit({ type: 'status', text: 'error:' + type });
        },
      });
      listener = l;
    }
    /** Tras migrar, el código de 5 cifras (dirección original) debe seguir sirviendo para entrar. Si el servidor aún
     *  la tiene reservada por el host caído, se reintenta cada 5 s hasta que la libere. */
    function listenPublic() {
      let l = null;
      l = transport.listen(addrOf(code, 0, null), {
        onOpen() { emit({ type: 'status', text: 'public-open' }); },
        onConnection: onIncoming,
        onError() {
          if (l !== pubListener) return;
          try { l.close(); } catch (e) { /* ya cerrado */ }
          pubListener = null; pubNext = clock() + 5000;
        },
      });
      pubListener = l;
    }
    function onIncoming(conn) {
      if (role !== 'host' || peers.length >= 24) { try { conn.close(); } catch (e) { /* nada */ } return; }
      const rec = { conn, id: null, ready: false, dying: false, replaced: false, born: clock(), lastRx: clock(), rx: 0, ctl: NEUTRAL, dieAt: 0 };
      peers.push(rec);
      conn.onmessage = (raw) => hostOnMessage(rec, raw);
      conn.onclose = () => hostDropPeer(rec, 'cerró la conexión');
      conn.onerror = () => { /* el cierre llega por onclose */ };
    }
    function reject(rec, reason) {
      send(rec.conn, { t: 'x', r: reason });
      rec.dying = true; rec.dieAt = clock() + 800;   // deja salir el mensaje antes de cerrar
    }
    function hostOnMessage(rec, raw) {
      if (role !== 'host' || rec.dying) return;
      const d = C.decode(raw);
      if (!d || !Array.isArray(d)) { stats.bad++; return; }
      rec.lastRx = clock(); stats.in++;
      switch (d[0]) {
        case 'c': {
          if (!rec.ready) return;
          const c = C.unpackControls(d);
          if (c) { rec.ctl = c; rec.rx = rec.lastRx; } else stats.bad++;
          return;
        }
        case 'i':   // sondeo del emparejamiento: "¿cuánta gente hay?" (sin entrar a la sala)
          send(rec.conn, ['I', C.num(d[1], 0, 1e13, 0), roster.size, C.MAX_PLAYERS]);
          rec.dying = true; rec.dieAt = clock() + 1000; return;
        case 'h': hostHello(rec, d); return;
        case 'p': if (rec.ready) send(rec.conn, ['q', C.num(d[1], 0, 1e13, 0)]); return;
        case 'b': hostDropPeer(rec, 'salió', true); return;
        default: stats.bad++;
      }
    }
    function hostHello(rec, d) {
      if (rec.ready) return;
      if (d[1] !== C.PROTO) { reject(rec, 'version'); return; }
      const id = d[2];
      if (!C.validId(id) || id === myId) { reject(rec, 'id'); return; }
      const old = peers.find((p) => p !== rec && p.id === id);
      if (old) { old.replaced = true; old.dying = true; old.dieAt = clock(); }   // reconexión: la conexión vieja ya no vale
      let pl = roster.get(id), isNew = false;
      if (!pl) {
        const r = roster.add(id, d[3]);
        if (!r.ok) { reject(rec, r.reason); return; }
        pl = r.player; isNew = true;
      }
      rec.id = id; rec.ready = true; rec.rx = 0; rec.ctl = NEUTRAL; grace.delete(id);
      world.acquire(pl.slot, pl.team, false);
      if (isNew) placeOne(pl);
      send(rec.conn, { t: 'w', gen, code, roster: roster.toWire() });
      broadcastRoster();
      emit({ type: isNew ? 'joined' : 'rejoined', player: pl });
    }
    function hostDropPeer(rec, why, voluntary) {
      const i = peers.indexOf(rec);
      if (i >= 0) peers.splice(i, 1);
      try { rec.conn.close(); } catch (e) { /* ya cerrada */ }
      if (!rec.ready || rec.replaced || !rec.id) return;
      removePlayer(rec.id, voluntary ? 'salió' : why);
    }
    function removePlayer(id, why) {
      const pl = roster.remove(id);
      if (!pl) return;
      world.release(pl.slot);
      grace.delete(id);
      broadcastRoster();
      emit({ type: 'left', player: pl, why });
    }
    function broadcastRoster() {
      const msg = JSON.stringify({ t: 'r', gen, roster: roster.toWire() });
      for (const p of readyPeers()) send(p.conn, msg);
      emit({ type: 'roster' });
    }

    /** Antes de cada frame de física: aplica los controles de los invitados a sus coches (anula los viejos). */
    function applyControls(now) {
      if (role !== 'host') return;
      for (const p of peers) {
        if (!p.ready || p.dying) continue;
        const pl = roster.get(p.id); if (!pl) continue;
        world.setControls(pl.slot, now - p.rx > T.CTL_STALE ? NEUTRAL : p.ctl);
      }
    }
    /** Después de cada tick de física (120 Hz): contención, coches libres aparcados y difusión del estado. */
    function tick() {
      if (role !== 'host') return;
      ticks++;
      for (const pl of roster.list()) {
        if (pl.id === myId) continue;
        const id = world.carOf(pl.slot);
        if (id != null && env.contain && world.readId(id, tmpCar)) env.contain(id, tmpCar);
      }
      world.parkFree();
      const n = roster.size, every = n <= 2 ? 2 : n <= 4 ? 3 : 4;   // 60 / 40 / 30 Hz según la carga
      if (ticks % every === 0) broadcastState();
    }
    function buildSnapshot() {
      if (!world.readBall(tmpBall)) return null;
      const cars = [];
      for (const pl of roster.list()) {
        const c = { slot: pl.slot };
        if (!world.read(pl.slot, c)) continue;
        cars.push(c);
      }
      return { seq: ++seq, ht: clock(), ball: { x: tmpBall.x, y: tmpBall.y, z: tmpBall.z, vx: tmpBall.vx, vy: tmpBall.vy, vz: tmpBall.vz, wx: tmpBall.wx, wy: tmpBall.wy, wz: tmpBall.wz }, cars };
    }
    function broadcastState() {
      const rp = readyPeers();
      if (!rp.length) return;
      const snap = buildSnapshot(); if (!snap) return;
      const str = JSON.stringify(C.packState(snap));
      for (const p of rp) {
        if (p.conn.backlog && p.conn.backlog() > 262144) continue;   // canal atascado: no apilar más (se salta este paquete)
        send(p.conn, str);
      }
    }
    /** Saque: coloca a todos en sus posiciones de Rocket League (lo llama el hook de kickoff del host). */
    function placeAll() { if (role === 'host') for (const pl of roster.list()) placeOne(pl); }

    // ---------------------------------------------------------------- invitado
    function join(codeIn) {
      const c = cleanCode(codeIn);
      reset();
      if (c.length !== 5) { emit({ type: 'rejected', reason: 'code' }); phase = 'ended'; return false; }
      role = 'guest'; phase = 'joining'; code = c; joinStart = clock();
      connectToHost(addrOf(code, 0, null), false);
      return true;
    }
    function connectToHost(addr, rejoin) {
      lastTry = clock();
      let conn;
      try { conn = transport.connect(addr); } catch (e) { hostConn = null; return; }
      hostConn = conn; lastRx = clock();
      conn.onopen = () => { if (hostConn === conn) send(conn, ['h', C.PROTO, myId, myName, rejoin ? 1 : 0]); };
      conn.onmessage = (raw) => guestOnMessage(conn, raw);
      conn.onclose = () => guestConnClosed(conn);
      conn.onerror = (err) => { if (hostConn === conn && err && err.type === 'peer-unavailable' && phase === 'joining' && !everWelcomed) conn.__missing = true; };
      return conn;
    }
    function guestOnMessage(conn, raw) {
      if (conn !== hostConn || (role !== 'guest')) return;
      const d = C.decode(raw);
      if (!d) { stats.bad++; return; }
      lastRx = clock(); stats.in++;
      if (Array.isArray(d)) {
        if (d[0] === 's') {
          if (phase !== 'playing') return;
          const snap = C.unpackState(d);
          if (snap) { interp.push(snap, clock()); lastSnap = snap; } else stats.bad++;
        } else if (d[0] === 'q') {
          const t = +d[1]; if (Number.isFinite(t)) rtt = Math.max(0, clock() - t);
        }
        return;
      }
      switch (d.t) {
        case 'w': {
          if (phase !== 'joining' && phase !== 'electing') return;
          const r = C.createRoster();
          if (!r.fromWire(d.roster) || !r.get(myId)) { stats.bad++; return; }
          roster = r; me = r.get(myId);
          gen = C.num(d.gen, 0, 1000, 0) | 0; code = cleanCode(d.code) || code;
          world.acquire(me.slot, me.team, true);
          interp.reset(); phase = 'playing'; elect = null; everWelcomed = true;
          emit({ type: 'welcome', me, rejoined: gen > 0 });
          emit({ type: 'roster' });
          return;
        }
        case 'r': {
          if (phase !== 'playing') return;
          const before = roster.list(), r = C.createRoster();
          if (!r.fromWire(d.roster)) { stats.bad++; return; }
          const mine = r.get(myId);
          if (!mine) { end('kicked'); return; }
          roster = r; me = mine;
          for (const p of r.list()) if (!before.some((b) => b.id === p.id)) emit({ type: 'joined', player: p });
          for (const b of before) if (!r.get(b.id)) emit({ type: 'left', player: b });
          emit({ type: 'roster' });
          return;
        }
        case 'x': {
          if (phase === 'electing') return;   // un candidato que no era host: el reintento sigue
          const reason = String(d.r || 'rejected');
          closeAll(); phase = 'ended'; role = null;
          emit({ type: 'rejected', reason });
          return;
        }
        default: stats.bad++;
      }
    }
    function guestConnClosed(conn) {
      if (conn !== hostConn) return;
      hostConn = null;
      if (phase === 'joining') {
        if (conn.__missing) { phase = 'ended'; role = null; closeAll(); emit({ type: 'rejected', reason: 'notfound' }); }
        return;   // otro error: update() reintenta hasta T.JOIN
      }
      if (phase === 'playing') onHostLost('close');
      else if (phase === 'electing' && elect) elect.conn = null;
    }
    function sendControls(ctl) {
      if (role === 'guest' && phase === 'playing') send(hostConn, C.packControls(ctl));
    }

    // ---------------------------------------------------------------- migración de host
    function onHostLost(why) {
      if (role !== 'guest' || phase !== 'playing') return;
      const old = hostConn; hostConn = null;
      if (old) { try { old.close(); } catch (e) { /* ya cerrada */ } }
      const cands = roster.list().filter((p) => p.id !== roster.hostId);
      phase = 'electing';
      elect = { cands, i: 0, conn: null, lastTry: -1e9, t0: clock(), gen: gen + 1 };
      emit({ type: 'hostLost', why });
    }
    function updateElect(now) {
      const e = elect; if (!e) return;
      const c = e.cands[e.i];
      if (!c) { end('nohost'); return; }
      if (c.id === myId) { promote(now); return; }
      if (!e.conn && now - e.lastTry >= 1200) {
        e.lastTry = now;
        e.conn = connectToHost(addrOf(code, e.gen, c.slot), true) || null;
      }
      if (now - e.t0 > T.ELECT) {   // este candidato no apareció: probar con el siguiente
        e.i++; e.t0 = now;
        if (e.conn) { const cn = e.conn; e.conn = null; if (hostConn === cn) hostConn = null; try { cn.close(); } catch (er) { /* ya cerrada */ } }
      }
    }
    function promote(now) {
      const e = elect;
      if (hostConn) { try { hostConn.close(); } catch (er) { /* ya cerrada */ } hostConn = null; }
      role = 'host'; phase = 'hosting'; gen = e.gen; elect = null;
      roster.remove(roster.hostId); roster.hostId = myId; me = roster.get(myId);
      for (const pl of roster.list()) {
        world.acquire(pl.slot, pl.team, pl.id === myId);
        if (pl.id !== myId) grace.set(pl.id, now + T.GRACE);
      }
      world.applySnapshot(lastSnap);
      listenTries = 0; pubTries = 0; pubNext = 0;
      listen();
      listenPublic();
      emit({ type: 'promoted', gen });
      emit({ type: 'roster' });
    }

    // ---------------------------------------------------------------- reloj
    function update(now) {
      if (role === 'host') {
        for (const p of peers.slice()) {
          if (p.dying) { if (now >= p.dieAt) hostDropPeer(p, 'rechazado'); continue; }
          if (!p.ready && now - p.born > T.HELLO) hostDropPeer(p, 'sin presentarse');
          else if (p.ready && now - p.lastRx > T.PEER_SILENCE) hostDropPeer(p, 'sin respuesta');
        }
        for (const [id, dl] of grace) if (now > dl) removePlayer(id, 'no reconectó');
        if (gen > 0 && !pubListener && now >= pubNext && pubTries < 40) { pubTries++; listenPublic(); }
      } else if (role === 'guest') {
        if (phase === 'joining') {
          if (now - joinStart > T.JOIN) { closeAll(); phase = 'ended'; role = null; emit({ type: 'rejected', reason: 'timeout' }); return; }
          if (!hostConn && now - lastTry >= 1500) connectToHost(addrOf(code, 0, null), false);
        } else if (phase === 'playing') {
          if (now - lastRx > T.HOST_SILENCE) onHostLost('silence');
          else if (now - lastPing >= T.PING) { lastPing = now; send(hostConn, ['p', now]); }
        } else if (phase === 'electing') updateElect(now);
      }
    }

    function leave() {
      if (role === 'guest' && phase === 'playing') send(hostConn, ['b']);
      if (phase !== 'idle' && phase !== 'ended') end('left');
    }

    return {
      host, join, leave, update, tick, applyControls, sendControls, placeAll,
      get id() { return myId; }, get name() { return myName; },
      get role() { return role; }, get phase() { return phase; }, get code() { return code; }, get gen() { return gen; },
      get me() { return me; }, get roster() { return roster; }, get stats() { return stats; }, get rtt() { return rtt; },
      get interp() { return interp; }, get lastSnap() { return lastSnap; },
      get linked() { return role === 'host' ? readyPeers().length > 0 : phase === 'playing'; },
      get active() { return role !== null && phase !== 'ended' && phase !== 'idle'; },
      peerCount() { return readyPeers().length; },
      controlsOf(slot) { const pl = roster.bySlot(slot); const p = pl && peers.find((x) => x.id === pl.id && x.ready); return p ? p.ctl : null; },
    };
  }

  const api = { createSession, addrOf, T };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MPSession = api;
})(typeof window !== 'undefined' ? window : globalThis);
