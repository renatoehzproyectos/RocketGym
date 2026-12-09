/**
 * Adaptador PeerJS / WebRTC para topología estrella (host central).
 * - Host: un Peer, acepta hasta 7 conexiones.
 * - Guest: un Peer, una conexión al host.
 * Maneja reconexiones básicas y validación de mensajes.
 */
import { MsgType, RejectReason } from './constants.js';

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
      {
        urls: 'turn:openrelay.metered.ca:80',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:openrelay.metered.ca:443',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:openrelay.metered.ca:443?transport=tcp',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ],
  },
};

function peerIdFromCode(code) {
  return 'rp' + String(code).replace(/\D/g, '').slice(0, 5);
}

export function createPeerAdapter({ onMessage, onConnect, onDisconnect, onError }) {
  let peer = null;
  /** @type {Map<string, any>} peerId -> DataConnection */
  const conns = new Map();
  let myPeerId = null;
  let destroyed = false;

  function safeSend(conn, payload) {
    if (!conn || !conn.open) return false;
    try {
      // PeerJS binarypack a veces corrompe arrays/objetos anidados; forzar JSON string
      // (mismo truco que el multiplayer 1v1 original).
      const wire = typeof payload === 'string' ? payload : JSON.stringify(payload);
      conn.send(wire);
      return true;
    } catch (e) {
      console.warn('[peer] send fail', e);
      return false;
    }
  }

  function broadcast(payload, exceptPeerId = null) {
    let n = 0;
    for (const [pid, c] of conns) {
      if (pid === exceptPeerId) continue;
      if (safeSend(c, payload)) n++;
    }
    return n;
  }

  function sendTo(peerId, payload) {
    const c = conns.get(peerId);
    return safeSend(c, payload);
  }

  function wireConn(c, isIncoming) {
    const remotePeerId = c.peer;
    c.on('open', () => {
      conns.set(remotePeerId, c);
      if (onConnect) onConnect({ peerId: remotePeerId, conn: c, incoming: isIncoming });
    });
    c.on('data', (raw) => {
      let data = raw;
      if (typeof raw === 'string') {
        try { data = JSON.parse(raw); } catch (_) { data = raw; }
      }
      if (onMessage) onMessage({ peerId: remotePeerId, data, conn: c });
    });
    c.on('close', () => {
      conns.delete(remotePeerId);
      if (onDisconnect) onDisconnect({ peerId: remotePeerId });
    });
    c.on('error', (err) => {
      if (onError) onError({ peerId: remotePeerId, error: err });
    });
  }

  /**
   * Inicia como host: Peer con id derivado del código de sala.
   */
  function startAsHost(code, attempt = 0) {
    return new Promise((resolve, reject) => {
      if (destroyed) return reject(new Error('destroyed'));
      if (peer) { try { peer.destroy(); } catch (_) {} }
      const useCode = attempt === 0 ? code : String(10000 + Math.floor(Math.random() * 90000));
      const pid = peerIdFromCode(useCode);
      peer = new window.Peer(pid, PEER_OPTS);
      peer.on('open', (id) => {
        myPeerId = id;
        resolve({ peerId: id, code: useCode });
      });
      peer.on('connection', (c) => {
        // Host acepta; el session decide si hay plaza.
        wireConn(c, true);
      });
      peer.on('error', (err) => {
        if (err && err.type === 'unavailable-id' && attempt < 6) {
          startAsHost(code, attempt + 1).then(resolve).catch(reject);
          return;
        }
        if (onError) onError({ error: err });
        reject(err);
      });
    });
  }

  /**
   * Guest se conecta al host.
   */
  function connectToHost(code) {
    return new Promise((resolve, reject) => {
      if (destroyed) return reject(new Error('destroyed'));
      if (peer) { try { peer.destroy(); } catch (_) {} }
      peer = new window.Peer(PEER_OPTS); // id aleatorio
      peer.on('open', (id) => {
        myPeerId = id;
        const hostPid = peerIdFromCode(code);
        const c = peer.connect(hostPid, { reliable: true, serialization: 'json' });
        wireConn(c, false);
        c.on('open', () => resolve({ peerId: id, hostPeerId: hostPid, conn: c }));
        c.on('error', reject);
      });
      peer.on('error', (err) => {
        if (onError) onError({ error: err });
        reject(err);
      });
    });
  }

  function destroy() {
    destroyed = true;
    for (const c of conns.values()) {
      try { c.close(); } catch (_) {}
    }
    conns.clear();
    if (peer) {
      try { peer.destroy(); } catch (_) {}
      peer = null;
    }
  }

  function getConnectionCount() {
    return conns.size;
  }

  return {
    startAsHost,
    connectToHost,
    broadcast,
    sendTo,
    destroy,
    getConnectionCount,
    get myPeerId() { return myPeerId; },
    get connections() { return conns; },
  };
}
