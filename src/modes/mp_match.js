// Emparejamiento sin servidor ni códigos: las salas públicas viven en un pool fijo de 16 direcciones (90000-90015).
// "Jugar multijugador" sondea las 16 a la vez (¿existe? ¿cuánta gente? ¿cuántos ms?), se une a la de menor ping con hueco
// y, si no hay ninguna, crea una en la primera dirección libre. Las carreras (dos jugadores creando a la vez) se resuelven
// solas: quien pierde la dirección vuelve a sondear y entra a la sala del ganador. UMD: se prueba en tests/mp.
//   env: {transport, session, clock, say(text), onFail(reason), pool?}   session.emit debe llamar a mm.onSessionEvent(ev)
(function (root) {
  'use strict';
  const C = root.MPCore || require('./mp_core.js');
  const S = root.MPSession || require('./mp_session.js');
  const POOL = Array.from({ length: 16 }, (_, i) => String(90000 + i));
  const T = { PROBE: 3500, RETRIES: 5 };

  function createMatchmaker(env) {
    const clock = env.clock, say = env.say || (() => {}), pool = env.pool || POOL;
    let phase = 'idle', probes = [], deadline = 0, cands = [], free = [], attempt = 0, retryAt = 0, tried = null;
    const suspect = new Set();   // direcciones que no responden al sondeo pero el servidor dice ocupadas (sala caída aún reservada)

    function closeProbes() {
      for (const r of probes) { const c = r.conn; if (!c) continue; c.onopen = c.onmessage = c.onclose = c.onerror = null; try { c.close(); } catch (e) { /* ya cerrada */ } }
      probes = [];
    }
    function probe() {
      closeProbes(); phase = 'probing'; deadline = clock() + T.PROBE; say('Buscando partida…');
      for (const code of pool) {
        const rec = { code, rtt: null, n: 0, max: C.MAX_PLAYERS, done: false, t0: 0, conn: null };
        probes.push(rec);
        let conn;
        try { conn = env.transport.connect(S.addrOf(code, 0, null)); } catch (e) { rec.done = true; continue; }
        rec.conn = conn;
        conn.onopen = () => { rec.t0 = clock(); try { conn.send(JSON.stringify(['i', rec.t0])); } catch (e) { rec.done = true; } };
        conn.onmessage = (raw) => {
          const d = C.decode(raw);
          if (Array.isArray(d) && d[0] === 'I' && rec.t0 && !rec.done) {
            rec.rtt = clock() - rec.t0; rec.n = C.num(d[2], 0, 64, 0); rec.max = C.num(d[3], 1, 64, C.MAX_PLAYERS); rec.done = true;
            try { conn.close(); } catch (e) { /* ya cerrada */ }
          }
        };
        conn.onclose = () => { rec.done = true; };
        conn.onerror = () => {};
      }
    }
    function finishProbe() {
      const answered = new Set(probes.filter((r) => r.rtt != null).map((r) => r.code));
      cands = probes.filter((r) => r.rtt != null && r.n < r.max).sort((a, b) => a.rtt - b.rtt || b.n - a.n);
      free = pool.filter((c) => !answered.has(c) && !suspect.has(c));
      closeProbes();
      if (cands.length) tryJoin(); else tryHost();
    }
    function tryJoin() {
      const c = cands.shift();
      phase = 'joining'; say('Entrando a una sala (' + Math.round(c.rtt) + ' ms)…');
      env.session.join(c.code);
    }
    function tryHost() {
      if (!free.length) { fail('poolfull'); return; }
      phase = 'hosting'; say('Creando sala…'); tried = free[0];
      // Si la dirección ya está ocupada es casi seguro que otro jugador acaba de crear la sala: se vuelve a sondear
      // para entrar a ella (no se crea otra). Solo en el último intento se usan las direcciones de reserva.
      env.session.host(free[0], { pool: attempt >= T.RETRIES - 1 ? free.slice(1) : [] });
    }
    function retry() {
      if (++attempt >= T.RETRIES) { fail(phase === 'hosting' ? 'poolfull' : 'nomatch'); return; }
      phase = 'wait'; retryAt = clock() + 250 + Math.random() * 700;   // desfase aleatorio: evita que dos jugadores vuelvan a chocar
    }
    function fail(reason) { phase = 'failed'; closeProbes(); if (env.onFail) env.onFail(reason); }

    return {
      get phase() { return phase; },
      get busy() { return phase === 'probing' || phase === 'wait' || phase === 'joining' || phase === 'hosting'; },
      start() { attempt = 0; suspect.clear(); probe(); },
      cancel() { closeProbes(); phase = 'idle'; },
      update(now) {
        if (phase === 'probing' && (now >= deadline || probes.every((r) => r.done))) finishProbe();
        else if (phase === 'wait' && now >= retryAt) probe();
      },
      /** Devuelve true si el evento es parte del emparejamiento y la UI no debe mostrarlo como error. */
      onSessionEvent(ev) {
        if (phase === 'joining') {
          if (ev.type === 'welcome') { phase = 'done'; return false; }
          if (ev.type === 'rejected') { if (cands.length) tryJoin(); else retry(); return true; }
        } else if (phase === 'hosting') {
          if (ev.type === 'poolTaken') { suspect.add(tried); retry(); return true; }
          if (ev.type === 'status' && ev.text === 'waiting') { phase = 'done'; return false; }
        }
        return false;
      },
    };
  }

  const api = { createMatchmaker, POOL, T };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MPMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
