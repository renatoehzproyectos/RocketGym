/**
 * Orquestador multijugador 4v4.
 * Host autoritativo, guests envían inputs, reciben estado.
 * Soporta migración de host, desconexiones y hasta 8 jugadores.
 */
import {
  MAX_PLAYERS, TEAM_BLUE, TEAM_ORANGE, PlayerStatus,
  MsgType, RejectReason, TICK_RATE, CONTROLS_RATE, HOST_TIMEOUT_MS,
} from './constants.js';
import { createSession } from './session.js';
import { createPeerAdapter } from './peer-adapter.js';
import { createPhysicsAdapter } from './physics-adapter.js';
import {
  packControls, unpackControls, packState, unpackState,
  createInterpBuffer, createSeqGate,
} from './sync.js';

function genId() {
  return 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function createMultiplayer() {
  let localId = localStorage.getItem('rp-mp-id') || genId();
  localStorage.setItem('rp-mp-id', localId);
  let username = localStorage.getItem('rp-username') || 'Player';
  let session = null;
  let peerAd = null;
  let phys = null;
  let rs = null; // window.RS
  let netTimer = null;
  let ctrlTimer = null;
  let stateSeq = 0;
  let ctrlSeq = 0;
  const seqGate = createSeqGate();
  const interpBuffers = new Map(); // playerId -> buffer
  let lastHostStateAt = 0;
  let linked = false;
  let running = false;

  function dbg(...args) {
    console.log('[mp4]', ...args);
    const el = document.getElementById('mp-debug');
    if (el) el.textContent = args.join(' ');
  }

  function waitRS() {
    return new Promise((resolve) => {
      if (window.RS) return resolve(window.RS);
      window.addEventListener('rs-ready', () => resolve(window.RS), { once: true });
    });
  }

  function ensurePhys() {
    if (phys || !rs) return;
    const localPlayerId = session ? session.localId : localId;
    phys = createPhysicsAdapter({
      Module: rs.Module,
      scene: rs.scene,
      carMeshTemplate: rs.carMesh,
      localCarId: rs.carId != null ? rs.carId : null,
      localMesh: rs.carMesh || null,
      localPlayerId,
    });
    // Asegurar binding del coche local aunque se creara después
    if (rs.carId != null && localPlayerId) {
      phys.bindLocal(localPlayerId, rs.carId, rs.carMesh || null);
    }
  }

  // ---------- mensajes ----------
  function handleMessage({ peerId, data }) {
    if (!session || !data) return;

    // Controles de un guest (solo host procesa)
    const ctl = unpackControls(data);
    if (ctl) {
      if (!session.isHost) return;
      if (!seqGate.accept(ctl.playerId, ctl.seq)) return;
      const p = session.pm.get(ctl.playerId);
      if (p) {
        p.lastControls = ctl.controls;
        p.lastSeenAt = performance.now();
        if (phys) phys.applyControls(ctl.playerId, ctl.controls);
      }
      return;
    }

    const st = unpackState(data);
    if (st) {
      if (session.isHost) return; // host no aplica estado remoto
      if (!seqGate.accept('host', st.seq)) return;
      lastHostStateAt = performance.now();
      applyRemoteState(st);
      return;
    }

    // Mensajes objeto
    if (typeof data !== 'object' || !data.type) return;

    switch (data.type) {
      case MsgType.HELLO:
      case 'hello':
        onHello(peerId, data);
        break;
      case MsgType.WELCOME:
      case 'welcome':
        onWelcome(data);
        break;
      case MsgType.REJECT:
      case 'reject':
        dbg('rejected:', data.reason);
        setTopStatus('Rechazado: ' + (data.reason || 'desconocido'));
        stop();
        break;
      case MsgType.LEAVE:
      case 'leave':
        session.leave(data.id);
        if (phys) phys.releaseCar(data.id);
        updateLobbyUI();
        break;
      case MsgType.AUTH:
      case 'auth':
        onAuth(data);
        break;
      case MsgType.SLOT_UPDATE:
      case 'slot_update':
        session.applyRemoteSnapshot(data.snap);
        ensurePhys();
        if (phys) phys.ensurePlayers(session.pm.active());
        updateLobbyUI();
        break;
      case MsgType.TEAM:
      case 't':
        if (session.isHost && data.id) {
          const res = session.pm.changeTeam(data.id, data.team);
          if (res.ok) {
            if (phys) phys.ensurePlayers(session.pm.active());
            peerAd.broadcast({ type: MsgType.SLOT_UPDATE, snap: session.snapshot() });
            updateLobbyUI();
          } else {
            peerAd.sendTo(peerId, { type: MsgType.REJECT, reason: res.reason || RejectReason.TEAM_FULL });
          }
        }
        break;
      case MsgType.HOST_ANNOUNCE:
      case 'ha':
        // Nuevo host anuncia su peer id tras migración (best-effort)
        if (data.newHostId && data.peerId) {
          dbg('host announce', data.newHostId, data.peerId);
          setTopStatus('Nuevo anfitrión: ' + (data.name || data.newHostId));
        }
        break;
      default:
        break;
    }
  }

  function onHello(peerId, data) {
    if (!session.isHost) return;
    const res = session.acceptJoin({
      id: data.id || peerId,
      name: data.name || 'Player',
      preferredTeam: data.team,
      peerId,
    });
    if (!res.ok) {
      peerAd.sendTo(peerId, { type: MsgType.REJECT, reason: res.reason || RejectReason.FULL });
      return;
    }
    // Bienvenida con snapshot
    peerAd.sendTo(peerId, {
      type: MsgType.WELCOME,
      yourId: res.player.id,
      snap: session.snapshot(),
    });
    // Notificar a todos
    peerAd.broadcast({ type: MsgType.SLOT_UPDATE, snap: session.snapshot() });
    ensurePhys();
    if (phys) phys.ensurePlayers(session.pm.active());
    updateLobbyUI();
    dbg('accepted', res.player.name, 'slot', res.player.slot);
  }

  function onWelcome(data) {
    if (session.isHost) return;
    linked = true;
    if (data.yourId) {
      // el host puede haber reasignado id/slot
    }
    session.applyRemoteSnapshot(data.snap);
    ensurePhys();
    if (phys) phys.ensurePlayers(session.pm.active());
    updateLobbyUI();
    setTopStatus('Conectado · ' + session.pm.globalCount() + '/' + MAX_PLAYERS);
    startLoops();
  }

  function onAuth(data) {
    // Transferencia de autoridad
    if (data.newHostId === session.localId) {
      session.setLocalHost(true);
      window.__mp4IsHost = true;
      window.__mpSimulates = true;
      window.__mpRole = 'host';
      dbg('I am the new host');
      setTopStatus('Ahora eres el anfitrión');
    } else {
      session.setLocalHost(false);
      window.__mp4IsHost = false;
      window.__mpSimulates = false;
      window.__mpRole = 'guest';
    }
    if (data.snap) session.applyRemoteSnapshot(data.snap);
  }

  function applyRemoteState(st) {
    if (!phys || !rs) return;
    // Guardar último estado para el render del loop (fallback si Module no refleja set*)
    window.__mpLastState = st;
    // Pelota: intentar API WASM + actualizar mesh directamente
    if (st.ball && st.ball.pos) {
      try {
        if (typeof rs.Module.setBallState === 'function') {
          rs.Module.setBallState(
            st.ball.pos.x, st.ball.pos.y, st.ball.pos.z,
            st.ball.vel ? st.ball.vel.x : 0, st.ball.vel ? st.ball.vel.y : 0, st.ball.vel ? st.ball.vel.z : 0
          );
        }
      } catch (_) {}
      // Mesh de la pelota (inmediato; el loop también lo refresca)
      if (rs.ball) {
        try {
          // RocketSim UU (Z-up) -> three.js metros (Y-up)
          const UU = 0.01;
          rs.ball.position.set(st.ball.pos.x * UU, st.ball.pos.z * UU, -st.ball.pos.y * UU);
        } catch (_) {}
      }
    }
    // Coches
    for (const c of st.cars) {
      let buf = interpBuffers.get(c.id);
      if (!buf) {
        buf = createInterpBuffer();
        interpBuffers.set(c.id, buf);
      }
      buf.push(performance.now(), c.state);
      // Aplicación inmediata suave (corrección)
      phys.applyCarState(c.id, c.state);
    }
  }

  // ---------- bucles de red ----------
  function startLoops() {
    if (running) return;
    running = true;
    const stateInterval = 1000 / TICK_RATE;
    const ctrlInterval = 1000 / CONTROLS_RATE;

    netTimer = setInterval(() => {
      if (!session || !peerAd) return;
      if (session.isHost) {
        // Host: empaquetar y broadcast estado
        ensurePhys();
        if (!phys) return;
        const cars = [];
        for (const p of session.pm.active()) {
          const st = phys.getCarState(p.id);
          if (st) cars.push({ id: p.id, state: st });
        }
        const ball = phys.getBallState();
        stateSeq++;
        const payload = packState({ ball, cars, seq: stateSeq, tick: stateSeq });
        peerAd.broadcast(payload);
      } else {
        // Guest: watchdog de host
        const age = performance.now() - lastHostStateAt;
        if (linked && age > HOST_TIMEOUT_MS) {
          dbg('host timeout, attempting migration');
          const oldHost = session.hostId;
          const next = session.migrateHost(oldHost);
          if (!next) {
            setTopStatus('Host perdido · partida no recuperable');
            return;
          }
          if (session.isHost) {
            // Este cliente se convierte en autoridad
            window.__mp4IsHost = true;
            window.__mpSimulates = true;
            window.__mpRole = 'host';
            setTopStatus('Eres el nuevo anfitrión');
            // Anunciar a los peers que aún estén conectados (limitado en estrella)
            if (peerAd) {
              peerAd.broadcast({
                type: MsgType.AUTH,
                newHostId: session.localId,
                snap: session.snapshot(),
              });
              peerAd.broadcast({
                type: MsgType.HOST_ANNOUNCE,
                newHostId: session.localId,
                peerId: peerAd.myPeerId,
                name: username,
              });
            }
            updateLobbyUI();
          } else {
            setTopStatus('Host perdido · esperando nuevo anfitrión…');
          }
        }
      }
    }, stateInterval);

    ctrlTimer = setInterval(() => {
      if (!session || !peerAd || session.isHost) return;
      // Guest envía controles al host
      const local = session.pm.get(session.localId);
      if (!local || !rs) return;
      const ctl = (rs && rs.ctl) || window.__mpLocalControls || {
        throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false,
      };
      ctrlSeq++;
      const msg = packControls(ctl, session.localId, ctrlSeq);
      // Enviar al host (única conexión del guest)
      for (const [, c] of peerAd.connections) {
        try { c.send(msg); } catch (_) {}
      }
    }, ctrlInterval);
  }

  function stopLoops() {
    running = false;
    if (netTimer) { clearInterval(netTimer); netTimer = null; }
    if (ctrlTimer) { clearInterval(ctrlTimer); ctrlTimer = null; }
  }

  // ---------- UI mínima ----------
  function ensureHud() {
    if (document.getElementById('mp-top-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'mp-top-bar';
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:90;display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;padding:8px 12px;background:rgba(6,12,22,.92);border-bottom:1px solid rgba(140,200,255,.25);font:600 13px system-ui,sans-serif;color:#e8f0f8;';
    document.body.appendChild(bar);

    if (!document.getElementById('mp-debug')) {
      const d = document.createElement('div');
      d.id = 'mp-debug';
      d.style.cssText = 'position:fixed;bottom:4px;left:4px;z-index:90;font:11px monospace;color:#8cf;background:rgba(0,0,0,.5);padding:4px 6px;max-width:40vw;white-space:pre-wrap;';
      document.body.appendChild(d);
    }

    if (!document.getElementById('mp-lobby')) {
      const lobby = document.createElement('div');
      lobby.id = 'mp-lobby';
      lobby.style.cssText = 'position:fixed;top:48px;right:8px;z-index:90;width:240px;background:rgba(6,12,22,.92);border:1px solid rgba(140,200,255,.3);border-radius:8px;padding:10px;font:12px system-ui;color:#e8f0f8;max-height:70vh;overflow:auto;';
      lobby.innerHTML = '<div style="font-weight:700;margin-bottom:6px">Lobby 4v4</div><div id="mp-lobby-list"></div>';
      document.body.appendChild(lobby);
    }
  }

  function setTopStatus(text) {
    ensureHud();
    let st = document.querySelector('#mp-top-bar [data-mp-status]');
    if (!st) {
      const bar = document.getElementById('mp-top-bar');
      if (bar) {
        st = document.createElement('span');
        st.dataset.mpStatus = '1';
        bar.appendChild(st);
      }
    }
    if (st) st.textContent = text;
  }

  function showTopBar(html, code) {
    ensureHud();
    const bar = document.getElementById('mp-top-bar');
    if (bar) {
      bar.innerHTML = html + (code ? ' <button id="mp-copy" style="margin-left:8px">Copiar</button>' : '');
      if (code) {
        const btn = document.getElementById('mp-copy');
        if (btn) btn.onclick = () => navigator.clipboard.writeText(code).then(() => { btn.textContent = '¡Copiado!'; });
      }
    }
  }

  function updateLobbyUI() {
    ensureHud();
    const list = document.getElementById('mp-lobby-list');
    if (!list || !session) return;
    const blue = [];
    const orange = [];
    for (let s = 0; s < 4; s++) {
      const pb = session.pm.getBySlot(s);
      blue.push(pb);
      const po = session.pm.getBySlot(s + 4);
      orange.push(po);
    }
    function row(p, teamLabel) {
      if (!p) {
        return `<div style="display:flex;align-items:center;gap:6px;margin:2px 0;opacity:.45">
          <span style="width:8px;height:8px;border-radius:50%;border:1px solid #666"></span>
          <span>—</span>
          <span style="opacity:.5;margin-left:auto">libre</span>
        </div>`;
      }
      const teamColor = p.team === TEAM_ORANGE ? '#e67e22' : '#4a9eff';
      const hostMark = p.isHost ? ' ★' : '';
      const localMark = p.isLocal ? ' (tú)' : '';
      const status = p.status === 'connecting' ? '…' : (p.status === 'disconnected' ? '✗' : '');
      return `<div style="display:flex;align-items:center;gap:6px;margin:2px 0">
        <span style="width:8px;height:8px;border-radius:50%;background:${teamColor}"></span>
        <span>${escapeHtml(p.name)}${hostMark}${localMark}${status}</span>
        <span style="opacity:.55;margin-left:auto">S${p.slot}</span>
      </div>`;
    }
    function escapeHtml(s) {
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    }
    const count = session.pm.globalCount();
    list.innerHTML =
      `<div style="font-size:11px;opacity:.7;margin-bottom:4px">${count}/${MAX_PLAYERS} jugadores</div>` +
      `<div style="color:#4a9eff;font-weight:700;margin:4px 0 2px">Azul (${session.pm.countTeam(TEAM_BLUE)}/4)</div>` +
      blue.map(p => row(p)).join('') +
      `<div style="color:#e67e22;font-weight:700;margin:8px 0 2px">Naranja (${session.pm.countTeam(TEAM_ORANGE)}/4)</div>` +
      orange.map(p => row(p)).join('') +
      (session.isHost
        ? `<button id="mp-start-match" style="margin-top:8px;width:100%;padding:6px;background:#1a6;border:0;border-radius:4px;color:#fff;font-weight:700;cursor:pointer">Iniciar partida</button>`
        : '') +
      `<div style="margin-top:6px;display:flex;gap:4px">
        <button id="mp-team-blue" style="flex:1;padding:4px;background:#2a6fd6;border:0;border-radius:4px;color:#fff;font-size:11px;cursor:pointer">Azul</button>
        <button id="mp-team-orange" style="flex:1;padding:4px;background:#e67e22;border:0;border-radius:4px;color:#fff;font-size:11px;cursor:pointer">Naranja</button>
      </div>`;

    const btnBlue = document.getElementById('mp-team-blue');
    const btnOrange = document.getElementById('mp-team-orange');
    if (btnBlue) btnBlue.onclick = () => requestTeamChange(TEAM_BLUE);
    if (btnOrange) btnOrange.onclick = () => requestTeamChange(TEAM_ORANGE);
    const btnStart = document.getElementById('mp-start-match');
    if (btnStart) btnStart.onclick = () => {
      if (!session || !session.isHost) return;
      session.startMatch();
      if (phys) phys.resetAllToSpawns(session.pm.active());
      peerAd.broadcast({ type: MsgType.SLOT_UPDATE, snap: session.snapshot() });
      setTopStatus('Partida en curso · ' + session.pm.globalCount() + '/' + MAX_PLAYERS);
    };
  }

  function requestTeamChange(team) {
    if (!session) return;
    if (session.isHost) {
      const res = session.changeLocalTeam(team);
      if (res.ok) {
        if (phys) phys.ensurePlayers(session.pm.active());
        peerAd.broadcast({ type: MsgType.SLOT_UPDATE, snap: session.snapshot() });
        updateLobbyUI();
      } else {
        setTopStatus('Equipo lleno');
      }
    } else {
      // Guest pide cambio; el host debe validar (mensaje TEAM)
      peerAd.broadcast({ type: MsgType.TEAM, id: session.localId, team });
    }
  }

  // ---------- API pública ----------
  async function startHost() {
    username = localStorage.getItem('rp-username') || username;
    session = createSession({ localId, localName: username });
    const room = session.createRoom();
    if (!room.ok) {
      dbg('createRoom failed', room.reason);
      return;
    }
    ensureHud();
    showTopBar(
      `<span style="opacity:.75">Sala</span>
       <span style="font:700 20px ui-monospace,monospace;letter-spacing:.15em;color:#7dffc8">${room.code}</span>
       <span data-mp-status>Creando…</span>`,
      room.code
    );

    rs = await waitRS();
    ensurePhys();
    if (phys) phys.ensurePlayers(session.pm.active());

    peerAd = createPeerAdapter({
      onMessage: handleMessage,
      onConnect: ({ peerId }) => {
        dbg('peer connected', peerId);
        linked = true;
        setTopStatus('Jugador conectando…');
      },
      onDisconnect: ({ peerId }) => {
        dbg('peer disconnected', peerId);
        const p = session.pm.getByPeerId(peerId);
        if (p) {
          session.leave(p.id);
          if (phys) phys.releaseCar(p.id);
          peerAd.broadcast({ type: MsgType.LEAVE, id: p.id });
          updateLobbyUI();
        }
      },
      onError: ({ error }) => dbg('peer error', error && error.type),
    });

    try {
      const { code } = await peerAd.startAsHost(room.code);
      if (code !== room.code) {
        // se regeneró el código
        showTopBar(
          `<span style="opacity:.75">Sala</span>
           <span style="font:700 20px ui-monospace,monospace;letter-spacing:.15em;color:#7dffc8">${code}</span>
           <span data-mp-status>Esperando jugadores…</span>`,
          code
        );
      } else {
        setTopStatus('Esperando jugadores…');
      }
      updateLobbyUI();
      startLoops();
      window.__mpSession = session;
      window.__mpPhys = phys;
      window.__mp4Active = true;
      window.__mp4IsHost = true;
      window.__mpSimulates = true;
      window.__mpRole = 'host';
    } catch (e) {
      dbg('host start failed', e);
      setTopStatus('Error al crear sala');
    }
  }

  async function startGuest(code) {
    username = localStorage.getItem('rp-username') || username;
    session = createSession({ localId, localName: username });
    const join = session.joinRoom(code);
    if (!join.ok) {
      dbg('join failed', join.reason);
      return;
    }
    ensureHud();
    showTopBar(`<span data-mp-status>Conectando a ${code}…</span>`);

    rs = await waitRS();
    ensurePhys();

    peerAd = createPeerAdapter({
      onMessage: handleMessage,
      onConnect: () => {
        // Enviar hello
        peerAd.broadcast({
          type: MsgType.HELLO,
          id: localId,
          name: username,
          team: TEAM_BLUE,
        });
      },
      onDisconnect: () => {
        linked = false;
        setTopStatus('Desconectado del host');
      },
      onError: ({ error }) => dbg('guest error', error && error.type),
    });

    try {
      await peerAd.connectToHost(code);
      setTopStatus('Esperando bienvenida…');
      window.__mpSession = session;
      window.__mpPhys = phys;
      window.__mp4Active = true;
      window.__mp4IsHost = false;
      window.__mpSimulates = false;
      window.__mpRole = 'guest';
    } catch (e) {
      dbg('guest connect failed', e);
      setTopStatus('No se pudo conectar');
    }
  }

  function stop() {
    stopLoops();
    if (peerAd) peerAd.destroy();
    if (phys) phys.clear();
    if (session) session.leave();
    peerAd = null;
    phys = null;
    session = null;
    linked = false;
    running = false;
    window.__mp4Active = false;
    window.__mp4IsHost = false;
    window.__mpSession = null;
    window.__mpPhys = null;
    window.__mpRole = null;
    window.__mpSimulates = undefined;
    const lobby = document.getElementById('mp-lobby');
    if (lobby) lobby.remove();
    const bar = document.getElementById('mp-top-bar');
    if (bar) bar.remove();
  }

  // Exponer controles locales para el bucle de guest
  function setLocalControls(ctl) {
    window.__mpLocalControls = ctl;
  }

  return {
    startHost,
    startGuest,
    stop,
    setLocalControls,
    get session() { return session; },
    get isHost() { return session ? session.isHost : false; },
    get playerCount() { return session ? session.pm.globalCount() : 0; },
  };
}

// API global de conveniencia (compatible con el menú existente)
let _mp = null;
export function getMP() {
  if (!_mp) _mp = createMultiplayer();
  return _mp;
}

if (typeof window !== 'undefined') {
  window.__createMP4 = createMultiplayer;
  window.__getMP4 = getMP;
}
