// Red simulada en memoria para las pruebas del multijugador: mismo contrato que el adaptador de PeerJS
// (listen/connect + conn con onopen/onmessage/onclose/onerror), con latencia, jitter y pérdida configurables.
export function createNet(opts = {}) {
  const net = { now: 0, latency: opts.latency ?? 0, jitter: opts.jitter ?? 0, loss: opts.loss ?? 0, listeners: new Map(), dead: new Set(), lat: {}, queue: [], seed: opts.seed ?? 1, sent: 0 };
  const rnd = () => { net.seed = (net.seed * 1664525 + 1013904223) >>> 0; return net.seed / 4294967296; };
  const later = (fn, delay) => net.queue.push({ at: net.now + delay, fn, n: net.queue.length });
  function mkConn() {
    return { open: false, peer: null, onopen: null, onmessage: null, onclose: null, onerror: null, closed: false, backlogBytes: 0,
      backlog() { return this.backlogBytes; },
      send(s) {
        if (!this.open || this.closed || net.dead.has(this.owner)) return false;
        const o = this.peer; net.sent++;
        if (net.loss && typeof s === 'string' && (s.startsWith('["s"') || s.startsWith('["c"')) && rnd() < net.loss) return true;   // solo se pierden estado/controles (lo importante va por canal fiable)
        later(() => { if (!o.closed && o.open && o.onmessage && !net.dead.has(o.owner)) o.onmessage(s); }, (this.lat ?? net.latency) + rnd() * net.jitter);
        return true;
      },
      close() {
        if (this.closed) return; this.closed = true; this.open = false;
        const o = this.peer;
        later(() => { if (o && !o.closed) { o.closed = true; o.open = false; if (o.onclose) o.onclose(); } }, net.latency);
        if (this.onclose) { const f = this.onclose; this.onclose = null; later(() => f(), 0); }
      } };
  }
  net.transport = (label) => ({
    listen(addr, h) {
      if (net.listeners.has(addr)) { later(() => h.onError({ type: 'unavailable-id' }), 1); return { close() {} }; }
      const L = { h, addr, label };
      net.listeners.set(addr, L);
      later(() => h.onOpen && h.onOpen(), 1);
      return { close() { if (net.listeners.get(addr) === L) net.listeners.delete(addr); } };
    },
    connect(addr) {
      const c = mkConn(), s = mkConn(); c.peer = s; s.peer = c; c.owner = label; c.lat = s.lat = net.lat[addr] ?? net.latency;
      later(() => {
        const L = net.listeners.get(addr);
        if (!L) { if (c.onerror) c.onerror({ type: 'peer-unavailable' }); c.closed = true; if (c.onclose) c.onclose(); return; }
        s.owner = L.label; c.open = s.open = true;
        L.h.onConnection(s);
        if (c.onopen) c.onopen();
      }, (net.lat[addr] ?? net.latency) + 1);
      return c;
    },
  });
  /** Avanza el reloj de la red hasta `t` entregando todo lo pendiente en orden. */
  net.advance = (t) => {
    for (;;) {
      net.queue.sort((a, b) => a.at - b.at || a.n - b.n);
      if (!net.queue.length || net.queue[0].at > t) break;
      const e = net.queue.shift(); net.now = Math.max(net.now, e.at); e.fn();
    }
    net.now = t;
  };
  return net;
}
