// Pantalla de carga con progreso exacto en bytes. Tamaños de LOADING_ASSETS = tamaños reales (fallback si no hay Content-Length).
// Si cambias un archivo grande de public/assets, actualiza su `size` aquí (solo afecta la barra de progreso).

// ---------- Loading progress (byte-accurate) ----------
export const LOADING_ASSETS = [
  // name, url, sizeBytes (from actual files — used as fallback if no Content-Length)
  { name: 'Física WASM', url: 'dist/rocketsim.wasm', size: 841316 },
  { name: 'Fennec', url: 'assets/fennec.glb', size: 2780032 },
  { name: 'Estadio', url: 'assets/champions.glb', size: 6676848 },
  { name: 'Pelota', url: 'assets/ball.glb', size: 111276 },
  { name: 'Textura pelota', url: 'assets/ball_d.webp', size: 71312 },
  { name: 'Chasis D', url: 'assets/Chassis_Grain_D.webp', size: 110830 },
  { name: 'Chasis N', url: 'assets/Chassis_Grain_N.webp', size: 165808 },
  { name: 'Ruedas D', url: 'assets/Alpha_D.webp', size: 84596 },
  { name: 'Ruedas N', url: 'assets/Alpha_N.webp', size: 91916 },
  { name: 'Césped D', url: 'assets/grass_d.webp', size: 245232 },
  { name: 'Césped N', url: 'assets/grass_n.webp', size: 430096 },
  { name: 'Césped R', url: 'assets/grass_r.webp', size: 59888 },
  { name: 'Suelo', url: 'assets/ground_d.webp', size: 198752 },
  { name: 'Cielo', url: 'assets/sky.webp', size: 4282 },
];
export const TOTAL_BYTES = LOADING_ASSETS.reduce((s, a) => s + a.size, 0);

export const loadingUI = {
  bar: null, pct: null, status: null, el: null,
  loaded: 0,
  init() {
    this.el = document.getElementById('loading');
    this.bar = document.getElementById('loading-bar');
    this.pct = document.getElementById('loading-pct');
    this.status = document.getElementById('loading-status');
  },
  set(loadedBytes, statusText) {
    this.loaded = Math.min(loadedBytes, TOTAL_BYTES);
    const p = TOTAL_BYTES > 0 ? (this.loaded / TOTAL_BYTES) * 100 : 0;
    const rounded = Math.min(100, Math.round(p * 10) / 10); // 1 decimal for smoothness, exact
    if (this.bar) this.bar.style.width = rounded + '%';
    if (this.pct) this.pct.textContent = (rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)) + '%';
    if (statusText && this.status) this.status.textContent = statusText;
  },
  add(bytes, statusText) {
    this.set(this.loaded + bytes, statusText);
  },
  finish() {
    this.set(TOTAL_BYTES, 'Listo');
    if (this.el) {
      this.el.classList.add('done');
      setTimeout(() => { if (this.el && this.el.parentNode) this.el.remove(); }, 400);
    }
  }
};

/** Fetch a URL and report exact byte progress via onProgress(loaded, total). Returns ArrayBuffer. */
export function fetchWithProgress(url, knownSize, onProgress) {
  return fetch(url).then(res => {
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
    const total = Number(res.headers.get('Content-Length')) || knownSize || 0;
    if (!res.body || !res.body.getReader) {
      return res.arrayBuffer().then(buf => {
        onProgress(buf.byteLength, buf.byteLength);
        return buf;
      });
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    function pump() {
      return reader.read().then(({ done, value }) => {
        if (done) {
          const buf = new Uint8Array(received);
          let offset = 0;
          for (const c of chunks) { buf.set(c, offset); offset += c.length; }
          return buf.buffer;
        }
        chunks.push(value);
        received += value.length;
        onProgress(received, total || received);
        return pump();
      });
    }
    return pump();
  });
}
