/**
 * Multijugador P2P (PeerJS), hasta 4 vs 4. Host autoritativo, invitados terminales.
 * La lógica (sala, red, migración de host) vive en mp_core.js / mp_world.js / mp_session.js y se prueba en Node
 * (tests/mp). Este archivo solo hace: adaptador PeerJS, menús, HUD y dibujado de los coches/cámara.
 */
(function () {
  'use strict';

  const PEER_OPTS = {
    debug: 1,
    host: '0.peerjs.com',
    port: 443,
    path: '/',
    secure: true,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
        { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
        { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' },
      ],
    },
  };
  const TEAM_HEX = ['#4d9bff', '#ff9a3c'];
  const TEAM_MESH = [0x3c8cff, 0xff9a3c];
  const NEUTRAL = { throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false };

  let sess = null, transport = null, world = null, rsRef = null, mm = null, mmText = '';
  let username = '';
  try { username = localStorage.getItem('rp-username') || ''; } catch (e) { /* almacenamiento bloqueado */ }
  let statusText = '';
  let hooksInstalled = false;
  let bg = null;                       // worker-reloj: mantiene viva la simulación del host con la pestaña oculta
  let lastCtlSend = 0;
  const latch = { jump: false, boost: false };
  const meshes = new Map();            // slot -> Object3D
  const meshPool = [];
  let ownTinted = false;
  let uiTimer = 0, lastBarKey = '';

  const $ = (id) => document.getElementById(id);
  const now = () => performance.now();

  // ---------------------------------------------------------------- utilidades de UI
  function dbg(msg) {
    const el = $('mp-debug');
    if (el && sess) {
      const s = sess.stats;
      el.textContent = [msg || '', 'role=' + (sess.role || '-') + ' phase=' + sess.phase + ' gen=' + sess.gen,
        'in=' + s.in + ' out=' + s.out + ' bad=' + s.bad + ' rtt=' + Math.round(sess.rtt) + 'ms'].join('\n');
    }
    if (msg) console.log('[mp]', msg);
  }
  function toast(msg, secs) { try { if (rsRef) rsRef.showToast(msg, secs || 2); } catch (e) { /* sin RS */ } }
  function closeMenu() { const m = $('start-menu'); if (m) m.remove(); }
  function el(tag, css, text) { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }

  function ensureHud() {
    if (!$('mp-top-bar')) {
      const bar = el('div');
      bar.id = 'mp-top-bar';
      bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:90;display:none;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;padding:8px 16px;background:rgba(6,12,22,.92);border-bottom:1px solid rgba(140,200,255,.25);font:600 14px system-ui,sans-serif;color:#e8f0f8;';
      document.body.appendChild(bar);
    }
    if (!$('mp-roster')) {
      const r = el('div');
      r.id = 'mp-roster';
      r.style.cssText = 'position:fixed;top:48px;left:8px;z-index:89;display:none;gap:10px;padding:6px 10px;background:rgba(6,12,22,.72);border:1px solid rgba(140,200,255,.18);font:600 12px system-ui,sans-serif;color:#e8f0f8;pointer-events:none;max-width:60vw;';
      document.body.appendChild(r);
    }
    if (!$('mp-debug')) {
      const d = el('div');
      d.id = 'mp-debug';
      d.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:90;max-width:min(420px,92vw);padding:8px 12px;background:rgba(0,0,0,.82);color:#8f8;font:12px ui-monospace,monospace;border-radius:4px;pointer-events:none;white-space:pre-wrap;line-height:1.35;border:1px solid rgba(100,200,120,.35);display:none;';
      document.body.appendChild(d);
    }
  }

  function statusLabel() {
    if (!sess) return '';
    if (statusText) return statusText;
    if (sess.role === 'host') return sess.peerCount() ? '¡a jugar!' : 'Esperando jugadores…';
    return 'jugando';
  }
  /** Barra superior: código, jugadores y estado. Solo se reconstruye si algo cambió. */
  function renderBar(force) {
    ensureHud();
    const bar = $('mp-top-bar'), rp = $('mp-roster');
    if (mm && mm.busy && !(sess && sess.active)) {   // buscando partida (aún sin sala)
      rp.style.display = 'none';
      const k = 'mm~' + mmText;
      if (!force && k === lastBarKey) return;
      lastBarKey = k; bar.style.display = 'flex'; bar.textContent = '';
      bar.appendChild(el('span', 'color:#7dffc8', mmText || 'Buscando partida…'));
      const cx = el('button', 'padding:4px 12px;border:1px solid rgba(255,120,120,.5);border-radius:4px;background:rgba(70,20,20,.9);color:#fcc;font:600 12px system-ui;cursor:pointer;', 'Cancelar');
      cx.type = 'button'; cx.onclick = () => { mm.cancel(); mm = null; mmText = ''; renderBar(true); };
      bar.appendChild(cx);
      return;
    }
    if (!sess || !sess.active) {
      rp.style.display = 'none';
      if (statusText && (!sess || sess.phase === 'ended' || sess.phase === 'idle')) {   // error final (sala llena, no existe...): se queda visible hasta cerrarlo
        const k = 'err~' + statusText;
        if (!force && k === lastBarKey) return;
        lastBarKey = k; bar.style.display = 'flex'; bar.textContent = '';
        bar.appendChild(el('span', 'color:#ffb4a8', statusText));
        const ok = el('button', 'padding:4px 12px;border:1px solid rgba(140,200,255,.45);border-radius:4px;background:rgba(20,40,70,.9);color:#cde;font:600 12px system-ui;cursor:pointer;', 'Cerrar');
        ok.type = 'button'; ok.onclick = () => { statusText = ''; renderBar(true); };
        bar.appendChild(ok);
      } else { bar.style.display = 'none'; lastBarKey = ''; }
      return;
    }
    const list = sess.roster.list();
    const key = [sess.role, sess.phase, sess.code, sess.gen, statusLabel(), Math.round(sess.rtt / 10), list.map((p) => p.id + p.name + p.team + p.slot).join('|')].join('~');
    if (!force && key === lastBarKey) return;
    lastBarKey = key;
    bar.style.display = 'flex'; bar.textContent = '';
    const n0 = sess.roster.count(0), n1 = sess.roster.count(1);
    bar.appendChild(el('span', 'opacity:.75', /^900\d\d$/.test(sess.code) ? 'Partida pública' : (sess.role === 'host' ? 'Privada' : 'Sala')));
    bar.appendChild(el('span', 'font:700 22px ui-monospace,monospace;letter-spacing:.2em;color:#7dffc8', sess.code));
    bar.appendChild(el('span', 'opacity:.75', username || sess.name));
    const cnt = el('span', 'opacity:.95');
    cnt.appendChild(el('b', 'color:' + TEAM_HEX[0], String(n0)));
    cnt.appendChild(document.createTextNode(' vs '));
    cnt.appendChild(el('b', 'color:' + TEAM_HEX[1], String(n1)));
    cnt.appendChild(el('span', 'opacity:.6', '  (' + list.length + '/' + MPCore.MAX_PLAYERS + ')'));
    bar.appendChild(cnt);
    bar.appendChild(el('span', 'opacity:.85', statusLabel() + (sess.role === 'guest' && sess.phase === 'playing' && sess.rtt ? ' · ' + Math.round(sess.rtt) + ' ms' : '')));
    if (sess.role === 'host') {
      const copy = el('button', 'padding:4px 12px;border:1px solid rgba(140,200,255,.45);border-radius:4px;background:rgba(20,40,70,.9);color:#cde;font:600 12px system-ui;cursor:pointer;', 'Copiar');
      copy.type = 'button';
      copy.onclick = () => {
        const done = () => { copy.textContent = '¡Copiado!'; setTimeout(() => { copy.textContent = 'Copiar'; }, 1200); };
        try { navigator.clipboard.writeText(String(sess.code)).then(done).catch(() => {}); } catch (e) { /* sin portapapeles */ }
      };
      bar.appendChild(copy);
    }
    const out = el('button', 'padding:4px 12px;border:1px solid rgba(255,120,120,.5);border-radius:4px;background:rgba(70,20,20,.9);color:#fcc;font:600 12px system-ui;cursor:pointer;', 'Salir');
    out.type = 'button';
    out.onclick = leaveRoom;
    bar.appendChild(out);

    // lista de jugadores por equipo
    rp.textContent = ''; rp.style.display = 'flex';
    [0, 1].forEach((t) => {
      const col = el('div', 'min-width:90px;border-left:3px solid ' + TEAM_HEX[t] + ';padding-left:6px;');
      list.filter((p) => p.team === t).forEach((p) => {
        const isMe = sess.me && p.id === sess.me.id, isHost = p.id === sess.roster.hostId;
        col.appendChild(el('div', 'white-space:nowrap;line-height:1.5;' + (isMe ? 'color:#fff;' : 'color:#c6d6ea;'), (isHost ? '★ ' : '') + p.name + (isMe ? ' (tú)' : '')));
      });
      if (!col.childNodes.length) col.appendChild(el('div', 'opacity:.4', '—'));
      rp.appendChild(col);
    });
  }

  function leaveRoom() { try { if (sess) sess.leave(); } catch (e) { /* ya cerrada */ } location.reload(); }

  // ---------------------------------------------------------------- transporte PeerJS
  function createPeerTransport() {
    let guestPeer = null, guestOpen = false, destroyed = false;
    const waiting = [];     // wrappers esperando que el peer del invitado esté listo
    const wrappers = new Set();

    function makeWrap() {
      let dc = null;
      const w = {
        open: false, onopen: null, onmessage: null, onclose: null, onerror: null, addr: '', failed: false,
        send(s) { try { if (!dc || !dc.open) return false; dc.send(s); return true; } catch (e) { return false; } },
        close() { try { if (dc) dc.close(); } catch (e) { /* ya cerrada */ } w.open = false; wrappers.delete(w); },
        backlog() { try { return dc && dc.dataChannel ? dc.dataChannel.bufferedAmount : 0; } catch (e) { return 0; } },
        attach(c) {
          dc = c;
          c.on('open', () => { w.open = true; if (w.onopen) w.onopen(); });
          c.on('data', (d) => { if (w.onmessage) w.onmessage(d); });
          c.on('close', () => { w.open = false; wrappers.delete(w); if (w.onclose) w.onclose(); });
          c.on('error', (e) => { if (w.onerror) w.onerror({ type: e && e.type, message: e && e.message }); });
          if (c.open) { w.open = true; Promise.resolve().then(() => { if (w.onopen) w.onopen(); }); }
        },
        fail(err) {
          if (w.failed) return; w.failed = true; w.open = false; wrappers.delete(w);
          if (w.onerror) w.onerror(err);
          if (w.onclose) w.onclose();
        },
      };
      return w;
    }

    function ensureGuestPeer() {
      if (guestPeer || destroyed) return;
      guestPeer = new Peer(PEER_OPTS);
      guestPeer.on('open', () => { guestOpen = true; waiting.splice(0).forEach((fn) => fn()); });
      guestPeer.on('error', (err) => {
        const type = err && err.type;
        if (type === 'peer-unavailable') {
          const m = /peer\s+(\S+)/.exec((err && err.message) || '');
          const target = m ? m[1] : null;
          for (const w of [...wrappers]) if (!w.open && (!target || w.addr === target)) w.fail({ type: 'peer-unavailable' });
        } else {
          for (const w of [...wrappers]) if (!w.open) w.fail({ type: type || 'network' });
        }
        if (!guestOpen) { /* el peer nunca abrió: se recreará en el próximo connect */ try { guestPeer.destroy(); } catch (e) { /* ya destruido */ } guestPeer = null; waiting.length = 0; }
      });
      guestPeer.on('disconnected', () => { try { if (guestPeer && !guestPeer.destroyed) guestPeer.reconnect(); } catch (e) { /* sin red */ } });
    }

    return {
      listen(addr, h) {
        let peer;
        try { peer = new Peer(addr, PEER_OPTS); } catch (e) { setTimeout(() => h.onError && h.onError({ type: 'peer-create', message: String(e) }), 0); return { close() {} }; }
        peer.on('open', () => { if (h.onOpen) h.onOpen(); });
        peer.on('connection', (dc) => {
          const w = makeWrap(); w.attach(dc);
          if (h.onConnection) h.onConnection(w);
        });
        peer.on('error', (e) => { if (h.onError) h.onError({ type: e && e.type, message: e && e.message }); });
        // El servidor de señalización puede cortar al host: reconectar para que los nuevos aún puedan entrar.
        peer.on('disconnected', () => { try { if (!peer.destroyed) peer.reconnect(); } catch (e) { /* sin red */ } });
        return { close() { try { peer.destroy(); } catch (e) { /* ya destruido */ } } };
      },
      connect(addr) {
        const w = makeWrap(); w.addr = addr; wrappers.add(w);
        const go = () => {
          if (w.failed || destroyed) return;
          try { w.attach(guestPeer.connect(addr, { reliable: true, serialization: 'json' })); }
          catch (e) { w.fail({ type: 'connect', message: String(e) }); }
        };
        ensureGuestPeer();
        if (guestPeer && guestOpen) go(); else waiting.push(go);
        return w;
      },
      dispose() {
        destroyed = true;
        try { if (guestPeer) guestPeer.destroy(); } catch (e) { /* ya destruido */ }
        guestPeer = null; waiting.length = 0; wrappers.clear();
      },
    };
  }

  // ---------------------------------------------------------------- sesión
  function waitRS() {
    return new Promise((resolve) => {
      if (window.RS) return resolve(window.RS);
      window.addEventListener('rs-ready', () => resolve(window.RS), { once: true });
    });
  }

  const REJECT_TEXT = {
    poolfull: 'Todas las salas públicas están llenas: crea una privada', nomatch: 'No se pudo emparejar, inténtalo de nuevo',
    full: 'Sala llena (4 vs 4 completo)', notfound: 'No existe una sala con ese código', timeout: 'No se pudo conectar a la sala (tiempo agotado)',
    version: 'Esa sala usa una versión incompatible del juego', code: 'El código debe tener 5 dígitos', id: 'Conexión rechazada',
    kicked: 'Te sacaron de la sala', nohost: 'Se perdió la conexión con la sala',
  };

  function onSessionEvent(ev) {
    switch (ev.type) {
      case 'code': statusText = ''; break;
      case 'status':
        if (/^error:/.test(ev.text)) statusText = 'Error de conexión (' + ev.text.slice(6) + ')';
        else if (ev.text === 'waiting') statusText = '';
        break;
      case 'joined': toast(ev.player.name + ' se unió (' + (ev.player.team ? 'naranja' : 'azul') + ')', 2.2); break;
      case 'rejoined': toast(ev.player.name + ' volvió', 1.8); break;
      case 'left': toast(ev.player.name + ' salió', 2); break;
      case 'welcome':
        closeMenu(); statusText = ''; tintOwnMesh(); resetBallSpin();
        toast(ev.rejoined ? 'Reconectado a la sala' : 'Conectado a la sala', 2);
        syncHostServices();
        break;
      case 'hostLost': statusText = 'El host se fue… reconectando'; toast('El host se desconectó: buscando nuevo host…', 3); break;
      case 'promoted':
        statusText = ''; tintOwnMesh();
        try { if (rsRef.refreshState) rsRef.refreshState(); } catch (e) { /* sin estado */ }
        toast('Ahora tú llevas la partida', 3); syncHostServices();
        break;
      case 'rejected':
      case 'ended': {
        const why = ev.reason;
        if (why === 'left') break;
        statusText = REJECT_TEXT[why] || ('Desconectado (' + why + ')');
        toast(statusText, 4); syncHostServices();
        if (ev.type === 'rejected') hideOthers();
        break;
      }
      default: break;
    }
    dbg(ev.type + (ev.reason ? ' ' + ev.reason : ''));
    renderBar(true);
  }

  function setupServices() {
    ensureHud();
    if (!uiTimer) {
      // Reloj de la sesión: timeouts, latidos y refresco del HUD. (En pestañas ocultas el navegador lo frena a ~1 Hz: basta.)
      uiTimer = setInterval(() => {
        if (!sess) return;
        const t = now();
        try {
          if (mm) mm.update(t);
          sess.update(t);
          if (sess.role === 'guest' && sess.phase === 'playing' && (document.hidden || t - lastCtlSend > 250)) { sess.sendControls(NEUTRAL); lastCtlSend = t; }
        } catch (e) { console.error('[mp] update', e); }
        renderBar(false);
        const dbgEl = $('mp-debug'); if (dbgEl && dbgEl.style.display !== 'none') dbg();
      }, 50);
    }
  }

  async function makeSession() {
    if (sess) { try { sess.leave(); } catch (e) { /* ya cerrada */ } }
    if (transport) { try { transport.dispose(); } catch (e) { /* ya cerrado */ } }
    if (mm) { mm.cancel(); mm = null; }
    const rs = rsRef = await waitRS();
    if (!world) world = MPWorld.createWorld(rs.Module, rs.carId, { spawns: window.RLSpawns });
    transport = createPeerTransport();
    ownTinted = false; statusText = ''; mmText = '';
    sess = MPSession.createSession({
      transport, world, name: username || 'Jugador', clock: now,
      emit: (ev) => { if (mm && mm.onSessionEvent(ev)) { renderBar(true); return; } onSessionEvent(ev); },
      contain: (id, pos) => rs.containCar(id, pos),
    });
    window.__mp.session = sess;
    installHooks(rs);
    setupServices();
    return rs;
  }

  /** Sala privada (código aleatorio) o unirse con código. */
  async function startSession(kind, code) {
    await makeSession();
    if (kind === 'host') { sess.host(); closeMenu(); statusText = 'Creando sala…'; }
    else { statusText = 'Conectando…'; if (!sess.join(code)) return; }
    syncRole(); renderBar(true);
  }

  /** JUGAR MULTIJUGADOR: sin código. Se une a la sala pública de menor ping con hueco o crea una. */
  async function startQuick() {
    await makeSession();
    closeMenu();
    mm = MPMatch.createMatchmaker({
      transport, session: sess, clock: now,
      say: (t) => { mmText = t; renderBar(true); },
      onFail: (reason) => { statusText = REJECT_TEXT[reason] || 'No se pudo emparejar'; toast(statusText, 4); mm = null; renderBar(true); },
    });
    mm.start();
    renderBar(true);
  }

  function syncRole() { window.__mpRole = sess && sess.active ? sess.role : null; }

  /** Servicios que dependen de ser host: el reloj en segundo plano. */
  function syncHostServices() {
    syncRole();
    const needBg = !!(sess && sess.active && sess.role === 'host');
    if (needBg && !bg) startBg(); else if (!needBg && bg) stopBg();
  }
  function startBg() {
    // Con la pestaña oculta el navegador detiene requestAnimationFrame (y la física con él). Un Worker no se frena:
    // su reloj empuja el mismo `frame()` del juego (sin dibujar) para que la partida siga viva para los invitados.
    try {
      const src = 'let t=0;onmessage=function(e){if(e.data==="go"){if(!t)t=setInterval(function(){postMessage(0)},8)}else{clearInterval(t);t=0}}';
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      bg = new Worker(url);
      bg.onmessage = () => { if (document.hidden && typeof window.__rsBgFrame === 'function') { try { window.__rsBgFrame(performance.now()); } catch (e) { console.error('[mp] bg', e); } } };
      bg.postMessage('go');
    } catch (e) { bg = null; console.warn('[mp] sin reloj en segundo plano:', e); }
  }
  function stopBg() { try { if (bg) { bg.postMessage('stop'); bg.terminate(); } } catch (e) { /* ya cerrado */ } bg = null; }

  // ---------------------------------------------------------------- hooks del juego
  function chain(hooks, name, fn) {
    let user = hooks[name] || null;
    Object.defineProperty(hooks, name, {
      configurable: true, enumerable: true,
      get() { return function (a, b) { if (user) user(a, b); fn(a, b); }; },
      set(v) { user = v; },
    });
  }
  function installHooks(rs) {
    if (hooksInstalled) return;
    hooksInstalled = true;
    // Todo se encadena con accesores: lo que otros modos asignen a RS.hooks.* se ejecuta ANTES y no nos pisa.
    chain(rs.hooks, 'controls', (ctl) => {
      if (!sess || !sess.active) return;
      const t = now();
      if (sess.role === 'host') sess.applyControls(t);
      else if (sess.role === 'guest' && sess.phase === 'playing') {
        // Pulsaciones cortas (un toque de salto) no deben perderse entre envíos: se "enganchan" hasta el próximo paquete.
        if (ctl.jump) latch.jump = true;
        if (ctl.boost) latch.boost = true;
        if (t - lastCtlSend >= 16) {
          lastCtlSend = t;
          const c = document.hidden ? NEUTRAL : { throttle: ctl.throttle, steer: ctl.steer, pitch: ctl.pitch, yaw: ctl.yaw, roll: ctl.roll, jump: ctl.jump || latch.jump, boost: ctl.boost || latch.boost, handbrake: ctl.handbrake };
          latch.jump = latch.boost = false;
          sess.sendControls(c);
        }
      }
    });
    chain(rs.hooks, 'tick', () => { if (sess && sess.role === 'host') sess.tick(); });
    chain(rs.hooks, 'kickoff', () => { if (sess && sess.role === 'host') sess.placeAll(); });
    chain(rs.hooks, 'frame', (dt) => { if (sess && sess.active) drawFrame(rs, dt); });
  }

  // ---------------------------------------------------------------- dibujado
  let _q = null;
  const Q = { a: [], b: [], o: [] };   // por slot
  const _p = { x: 0, y: 0, z: 0 }, _pb = { x: 0, y: 0, z: 0 };
  const _camPos = [0, 0, 0], _camFwd = [1, 0, 0], _camBall = [0, 0, 0];
  const tmpC = {};
  let ballQ = null, ballOmega = null, ballDq = null, lastDrawT = 0;
  function ensureThree(rs) {
    if (_q) return;
    const T = rs.THREE;
    _q = new T.Quaternion();
    for (let i = 0; i < 8; i++) { Q.a[i] = new T.Quaternion(); Q.b[i] = new T.Quaternion(); Q.o[i] = new T.Quaternion(); }
    ballQ = new T.Quaternion(); ballOmega = new T.Vector3(); ballDq = new T.Quaternion();
  }
  function resetBallSpin() { if (ballQ) ballQ.set(0, 0, 0, 1); }

  function modelReady(rs) { let n = 0; rs.carMesh.traverse(() => { n++; }); return n >= 3; }
  function tint(mesh, team) {
    mesh.traverse((o) => {
      if (o.isMesh && o.material) {
        if (!o.__mpOwnMat) { o.material = o.material.clone(); o.__mpOwnMat = true; }
        if (o.material.color) o.material.color.setHex(TEAM_MESH[team]);
      }
    });
  }
  function tintOwnMesh() {
    // Mi coche conserva su aspecto azul de siempre; solo se tiñe si me toca el equipo naranja.
    if (!rsRef || !sess || !sess.me || ownTinted) return;
    if (sess.me.team === 1) { tint(rsRef.carMesh, 1); ownTinted = true; }
  }
  function meshFor(rs, slot, team) {
    let m = meshes.get(slot);
    if (m) { if (m.__team !== team) { tint(m, team); m.__team = team; } return m; }
    if (!modelReady(rs)) return null;
    m = meshPool.pop();
    if (!m) { m = rs.carMesh.clone(true); m.name = 'mpCar'; rs.scene.add(m); }
    tint(m, team); m.__team = team; m.visible = true;
    meshes.set(slot, m);
    return m;
  }
  function dropMesh(slot) {
    const m = meshes.get(slot); if (!m) return;
    m.visible = false; meshes.delete(slot); meshPool.push(m);
  }
  function hideOthers() { for (const s of [...meshes.keys()]) dropMesh(s); }
  function placeMesh(rs, mesh, x, y, z, rot9OrQuat) {
    rs.rsToThreeInto(x, y, z, _p);
    mesh.position.set(_p.x, _p.y, _p.z);
    if (rot9OrQuat) mesh.quaternion.copy(rot9OrQuat);
  }

  function drawFrame(rs, dt) {
    ensureThree(rs);
    const roster = sess.roster, me = sess.me;
    if (!me) return;
    // coches que ya no están en la sala
    for (const s of [...meshes.keys()]) { const p = roster.bySlot(s); if (!p || p.id === me.id) dropMesh(s); }
    if (sess.role === 'host') {
      // El juego ya dibuja pelota, mi coche y cámara desde su propia física; yo dibujo a los demás.
      for (const p of roster.list()) {
        if (p.id === me.id) continue;
        const mesh = meshFor(rs, p.slot, p.team);
        if (!mesh) continue;
        if (!world.read(p.slot, tmpC)) { mesh.visible = false; continue; }
        mesh.visible = true;
        rs.rsRotToThreeQuat(tmpC.rot, _q);
        placeMesh(rs, mesh, tmpC.x, tmpC.y, tmpC.z, _q);
      }
      return;
    }
    if (sess.role !== 'guest' || (sess.phase !== 'playing' && sess.phase !== 'electing')) return;
    const smp = sess.interp.sample(now());
    if (!smp) return;
    const a = smp.a, b = smp.b, t = smp.t;
    const T = rs.THREE;
    // pelota
    if (rs.ball) {
      const A = a.ball, B = b.ball;
      rs.rsToThreeInto(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t, A.z + (B.z - A.z) * t, _pb);
      rs.ball.position.set(_pb.x, _pb.y, _pb.z);
      // giro visual: se integra la velocidad angular del estado (igual que hace el bucle principal en solitario)
      const ddt = Math.min(0.05, Math.max(0, dt));
      ballOmega.set(B.wx, B.wz, -B.wy);
      const h = 0.5 * ddt;
      ballDq.set(ballOmega.x * h, ballOmega.y * h, ballOmega.z * h, 0).multiply(ballQ);
      ballQ.set(ballQ.x + ballDq.x, ballQ.y + ballDq.y, ballQ.z + ballDq.z, ballQ.w + ballDq.w).normalize();
      rs.ball.quaternion.copy(ballQ);
    }
    // coches
    let mineCar = null, mineRot = null;
    for (const p of roster.list()) {
      const cb = b.bySlot[p.slot];
      if (!cb) { const mm = p.id === me.id ? rs.carMesh : meshes.get(p.slot); if (mm && p.id !== me.id) mm.visible = false; continue; }
      const ca = a.bySlot[p.slot] || cb;
      const mesh = p.id === me.id ? rs.carMesh : meshFor(rs, p.slot, p.team);
      if (!mesh) continue;
      mesh.visible = true;
      rs.rsRotToThreeQuat(ca.rot, Q.a[p.slot]); rs.rsRotToThreeQuat(cb.rot, Q.b[p.slot]);
      Q.o[p.slot].copy(Q.a[p.slot]).slerp(Q.b[p.slot], t);
      const x = ca.x + (cb.x - ca.x) * t, y = ca.y + (cb.y - ca.y) * t, z = ca.z + (cb.z - ca.z) * t;
      placeMesh(rs, mesh, x, y, z, Q.o[p.slot]);
      if (p.id === me.id) { mineCar = { x, y, z, g: cb.ground }; mineRot = cb.rot; }
    }
    // cámara y HUD de mi coche
    if (mineCar) {
      const st = rs.getState && rs.getState();
      const cb = b.bySlot[me.slot];
      if (st && cb) { st.boost = cb.boost; st.isSupersonic = cb.sup; st.isOnGround = cb.ground; }
      if (rs.updateCamera) {
        _camPos[0] = mineCar.x; _camPos[1] = mineCar.y; _camPos[2] = mineCar.z;
        _camFwd[0] = mineRot[0]; _camFwd[1] = mineRot[1]; _camFwd[2] = mineRot[2];
        _camBall[0] = b.ball.x; _camBall[1] = b.ball.y; _camBall[2] = b.ball.z;
        rs.updateCamera(rs.camera, _camPos, _camFwd, mineRot[8] || 0, _camBall, !!mineCar.g, Math.min(0.05, dt || 0.016));
      }
    }
  }

  // ---------------------------------------------------------------- API para otros modos
  window.__mp = {
    session: null,
    get active() { return !!(sess && sess.active && (sess.role === 'host' || sess.phase === 'playing' || sess.phase === 'electing')); },
    get role() { return sess ? sess.role : null; },
    get simulates() { return !sess || sess.role !== 'guest'; },
    /** Jugadores de la sala: [{slot, name, team, isMe, carId (solo host), mesh}] */
    players() {
      if (!sess || !sess.active) return [];
      return sess.roster.list().map((p) => ({ slot: p.slot, id: p.id, name: p.name, team: p.team, isMe: !!(sess.me && p.id === sess.me.id),
        carId: sess.role === 'host' ? world.carOf(p.slot) : null, mesh: meshes.get(p.slot) || null }));
    },
    /** Etiquetas de nombre (nametags.js): todos menos yo. */
    tagTargets() {
      if (!sess || !sess.active || !sess.me) return [];
      const out = [];
      for (const p of sess.roster.list()) {
        if (p.id === sess.me.id) continue;
        const mesh = meshes.get(p.slot);
        if (mesh && mesh.visible) out.push({ key: 'mp' + p.slot, name: p.name, team: p.team, mesh });
      }
      return out;
    },
    controlsOf(slot) { return sess ? sess.controlsOf(slot) : null; },
  };
  window.__mpRole = null;

  // ---------------------------------------------------------------- menús
  // Diálogo propio (mismo aspecto que el resto de la UI) en lugar del prompt()/alert() nativo. def === null → solo aviso.
  function rlAsk(msg, def, done) {
    const old = $('rl-ask'); if (old) old.remove();
    const w = el('div'); w.id = 'rl-ask';
    const card = el('div'); card.className = 'mmp-card';
    const head = el('div'); head.className = 'mmp-head'; const h = el('h2', '', def === null ? 'Aviso' : 'Usuario'); head.appendChild(h);
    const body = el('div'); body.className = 'mmp-body';
    const p = el('div', '', msg); p.className = 'mmp-ask-msg'; body.appendChild(p);
    let inp = null;
    if (def !== null) { inp = el('input'); inp.type = 'text'; inp.maxLength = 20; inp.value = def; inp.setAttribute('aria-label', msg); body.appendChild(inp); }
    const act = el('div'); act.className = 'mmp-actions mmp-ask-act';
    const ok = el('button', '', 'OK'); ok.type = 'button'; ok.className = 'primary'; act.appendChild(ok);
    if (def !== null) { const no = el('button', '', 'Cancelar'); no.type = 'button'; no.onclick = function () { close(null); }; act.appendChild(no); }
    body.appendChild(act); card.append(head, body); w.appendChild(card); document.body.appendChild(w);
    function close(v) { w.remove(); window.removeEventListener('keydown', key, true); if (done) done(v); }
    function key(e) { if (e.code === 'Enter' || e.code === 'NumpadEnter') { close(inp ? inp.value : ''); e.preventDefault(); e.stopPropagation(); } else if (e.code === 'Escape') { close(null); e.preventDefault(); e.stopPropagation(); } }
    window.addEventListener('keydown', key, true);
    ok.onclick = function () { close(inp ? inp.value : ''); };
    if (inp) { inp.focus(); inp.select(); }
  }
  function saveName(v) { username = MPCore.cleanName(v, ''); try { localStorage.setItem('rp-username', username); } catch (e) { /* sin almacenamiento */ } }
  function ensureUsername(cb) {
    if (username && username.trim().length >= 2) { if (cb) cb(); return; }
    rlAsk('Elige un nombre de usuario (se guardará permanentemente):', username || '', function (name) {
      if (name && name.trim().length >= 2) { saveName(name); if (cb) cb(); }
      else if (name !== null) rlAsk('Necesitas un nombre de al menos 2 caracteres.', null);
    });
  }

  function closeMatchPanel() { const p = $('mp-match-panel'); if (p) p.remove(); }
  function openMatchPanel() {
    closeMatchPanel();
    ensureUsername(function () {
      const panel = el('div'); panel.id = 'mp-match-panel';
      const card = el('div'); card.className = 'mmp-card';
      const head = el('div'); head.className = 'mmp-head';
      head.appendChild(el('h2', '', 'Multijugador'));
      const x = el('button', '', '×'); x.type = 'button'; x.className = 'mmp-close'; x.setAttribute('aria-label', 'Cerrar'); x.onclick = closeMatchPanel; head.appendChild(x);
      const body = el('div'); body.className = 'mmp-body';

      const user = el('div'); user.className = 'mmp-user';
      const nameIn = el('input'); nameIn.type = 'text'; nameIn.maxLength = 20; nameIn.value = username; nameIn.placeholder = 'Nombre de usuario';
      const save = el('button', '', 'Guardar'); save.type = 'button';
      const msg = el('div', 'font-size:.85em;min-height:1.2em;opacity:.8;margin-top:.3em', '');
      save.onclick = function () {
        const v = MPCore.cleanName(nameIn.value, '');
        if (v.length >= 2) { saveName(v); nameIn.value = username; msg.textContent = 'Nombre guardado: ' + username; } else msg.textContent = 'Mínimo 2 caracteres.';
      };
      user.append(nameIn, save); body.append(user, msg);

      function section(title) { const s = el('div'); s.className = 'mmp-sec'; const t = el('div', '', title); t.className = 'mmp-sec-title'; s.appendChild(t); body.appendChild(s); return s; }
      const sq = section('Partida rápida (hasta 4 vs 4)');
      const play = el('button', 'width:100%;font-size:1.15em;padding:.7em', 'JUGAR MULTIJUGADOR'); play.type = 'button'; play.className = 'primary';
      play.onclick = () => { saveName(nameIn.value.length >= 2 ? nameIn.value : username); closeMatchPanel(); startQuick(); };
      sq.appendChild(play);
      sq.appendChild(el('div', 'font-size:.8em;opacity:.65;margin-top:.4em', 'Te une a la sala pública de menor ping con hueco, o crea una si no hay.'));

      const sc = section('Sala privada');
      const acts = el('div'); acts.className = 'mmp-actions';
      const priv = el('button', '', 'Crear sala privada'); priv.type = 'button';
      priv.onclick = () => { saveName(nameIn.value.length >= 2 ? nameIn.value : username); closeMatchPanel(); startSession('host'); };
      acts.append(priv); sc.appendChild(acts);

      const sj = section('Unirse con código');
      const row = el('div'); row.className = 'mmp-code-row';
      const code = el('input'); code.type = 'text'; code.inputMode = 'numeric'; code.pattern = '[0-9]*'; code.maxLength = 5; code.placeholder = 'CÓDIGO'; code.autocomplete = 'off';
      const join = el('button', '', 'Unirse'); join.type = 'button';
      const doJoin = () => {
        const c = code.value.replace(/\D/g, '');
        if (c.length !== 5) { msg.textContent = 'El código tiene 5 dígitos.'; return; }
        saveName(nameIn.value.length >= 2 ? nameIn.value : username);
        closeMatchPanel(); startSession('guest', c);
      };
      join.onclick = doJoin;
      code.addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
      row.append(code, join); sj.appendChild(row);

      card.append(head, body); panel.appendChild(card); document.body.appendChild(panel);
      panel.addEventListener('click', function (e) { if (e.target === panel) closeMatchPanel(); });
    });
  }

  function bindUI() {
    ensureHud();
    const matchBtn = $('mp-match-button');
    if (matchBtn) matchBtn.addEventListener('click', openMatchPanel);
    // Al cerrar o recargar la pestaña se avisa a la sala (si no, tardarían segundos en notarlo).
    window.addEventListener('pagehide', () => { try { if (sess && sess.active) sess.leave(); } catch (e) { /* cerrando */ } });
    document.addEventListener('visibilitychange', () => {
      if (!sess || !sess.active) return;
      if (document.hidden) { if (sess.role === 'guest' && sess.phase === 'playing') sess.sendControls(NEUTRAL); }
      else { latch.jump = latch.boost = false; lastDrawT = 0; }
    });
    dbg('ui bound, Peer=' + (typeof Peer !== 'undefined' ? 'ok' : 'MISSING') + ', user=' + (username || '(none)'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUI);
  else bindUI();
})();
