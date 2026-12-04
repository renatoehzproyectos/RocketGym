// Shot Maps — lógica pura (sin DOM): cuadrícula 3×3 del arco, puntos de salida y detección del resultado de un tiro.
// Funciona en el navegador (window.ShotsCore) y en Node (require); lo prueba tests/trainers/test_shots.mjs contra el .wasm.
//
// Sistema de coordenadas = RocketSim (UU, Z arriba). El equipo azul ataca +Y. Mirando hacia el arco rival (+Y),
// la derecha del jugador es +X. La cuadrícula se numera de arriba-izquierda a abajo-derecha: celda = fila*3 + columna.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShotsCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GOAL_LINE_Y = 5120, GOAL_HW = 892.755, GOAL_H = 642.775, BALL_R = 91.25;
  const COLS = 3, ROWS = 3;
  const CELL_W = (2 * GOAL_HW) / COLS, CELL_H = GOAL_H / ROWS;
  const CELL_NAMES = ['ARRIBA IZQ', 'ARRIBA CENTRO', 'ARRIBA DER', 'MEDIO IZQ', 'CENTRO', 'MEDIO DER', 'ABAJO IZQ', 'ABAJO CENTRO', 'ABAJO DER'];

  /** Celda (0..8) de un punto (x,z) del plano del arco, o -1 si queda fuera de la boca. */
  function cellAt(x, z) {
    if (Math.abs(x) > GOAL_HW || z < 0 || z > GOAL_H) return -1;
    const col = Math.min(COLS - 1, Math.floor((x + GOAL_HW) / CELL_W));
    const row = Math.min(ROWS - 1, Math.floor((GOAL_H - z) / CELL_H));
    return row * COLS + col;
  }
  /** Centro (x,z) de una celda en UU. */
  function cellCenter(i) {
    const col = i % COLS, row = Math.floor(i / COLS);
    return { x: -GOAL_HW + CELL_W * (col + 0.5), z: GOAL_H - CELL_H * (row + 0.5) };
  }

  // ---------------------------------------------------------------- puntos de salida
  // car: x,y,yaw(grados; 90 = mira a +Y), v (uu/s hacia delante) o vel:[vx,vy,vz], boost. ball: x,y,z y vx,vy,vz.
  // Son datos: ajústalos aquí. tests/trainers/test_shots.mjs comprueba que sean válidos (dentro de la cancha, sin solaparse
  // y sin que la pelota meta gol sola).
  const SPOTS = [
    { id: 'center', name: 'Centro · pelota quieta', desc: 'Pelota parada en el círculo central; sales con velocidad.',
      car: { x: 0, y: -1800, yaw: 90, v: 1000, boost: 60 }, ball: { x: 0, y: 0, z: 92, vx: 0, vy: 0, vz: 0 } },
    { id: 'wing-l', name: 'Ala izquierda · quieta', desc: 'Pelota en la banda izquierda; el ángulo cierra el arco.',
      car: { x: -3000, y: -1200, yaw: 70, v: 900, boost: 60 }, ball: { x: -2300, y: 800, z: 92, vx: 0, vy: 0, vz: 0 } },
    { id: 'wing-r', name: 'Ala derecha · quieta', desc: 'Espejo del ala izquierda.',
      car: { x: 3000, y: -1200, yaw: 110, v: 900, boost: 60 }, ball: { x: 2300, y: 800, z: 92, vx: 0, vy: 0, vz: 0 } },
    { id: 'corner-l', name: 'Esquina izquierda · ángulo agudo', desc: 'Tiro desde casi la línea de fondo, a la izquierda.',
      car: { x: -2200, y: 1500, yaw: 85, v: 1100, boost: 60 }, ball: { x: -2500, y: 3300, z: 92, vx: 0, vy: 0, vz: 0 } },
    { id: 'corner-r', name: 'Esquina derecha · ángulo agudo', desc: 'Espejo de la esquina izquierda.',
      car: { x: 2200, y: 1500, yaw: 95, v: 1100, boost: 60 }, ball: { x: 2500, y: 3300, z: 92, vx: 0, vy: 0, vz: 0 } },
    { id: 'pass-back', name: 'Pase desde atrás · rodando', desc: 'La pelota rueda hacia el arco y tú la persigues a toda velocidad.',
      car: { x: -600, y: -2800, yaw: 90, v: 1500, boost: 100 }, ball: { x: 0, y: -1200, z: 92, vx: 0, vy: 900, vz: 0 } },
    { id: 'cross', name: 'Centro cruzado desde la banda', desc: 'La pelota cruza por delante del arco de derecha a izquierda.',
      car: { x: -500, y: 400, yaw: 20, v: 900, boost: 70 }, ball: { x: 3000, y: 1800, z: 92, vx: -900, vy: 300, vz: 0 } },
    { id: 'bounce', name: 'Rebote alto', desc: 'La pelota cae desde 1200 uu: define el momento del golpe.',
      car: { x: 0, y: -1200, yaw: 90, v: 1200, boost: 100 }, ball: { x: 0, y: 500, z: 1200, vx: 0, vy: 400, vz: 0 } },
    { id: 'aerial', name: 'Aéreo bajo', desc: 'La pelota sube a media cancha: requiere saltar y boost.',
      car: { x: -300, y: -600, yaw: 90, v: 800, boost: 100 }, ball: { x: -500, y: 2000, z: 900, vx: 150, vy: 350, vz: 500 } },
    { id: 'wall', name: 'Pelota de pared (izquierda)', desc: 'La pelota sube pegada a la pared; sube por ella y remata.',
      car: { x: -3200, y: -800, yaw: 90, v: 1400, boost: 100 }, ball: { x: -3900, y: 1200, z: 700, vx: 0, vy: 700, vz: 300 } },
  ];

  const FREE_SPOT = {
    id: 'free', name: 'Libre · crea tu punto', desc: 'Conduce y golpea la pelota como quieras; pulsa P para guardar ese instante como punto propio.',
    car: { x: 0, y: -2500, yaw: 90, v: 0, boost: 100 }, ball: { x: 0, y: 0, z: 92, vx: 0, vy: 0, vz: 0 }, free: true,
  };

  /** Punto propio a partir de un snapshot del juego (carPos/carVel/carRot/ballPos/ballVel/boost). */
  function spotFromState(st, name) {
    const yaw = Math.atan2(st.carRot[1], st.carRot[0]) * 180 / Math.PI;
    return {
      id: 'c' + Date.now().toString(36), name, desc: 'Punto guardado por ti.', custom: true,
      car: { x: st.carPos.x, y: st.carPos.y, z: Math.max(17, st.carPos.z), yaw, vel: [st.carVel.x, st.carVel.y, st.carVel.z], boost: Math.round(st.boost) },
      ball: { x: st.ballPos.x, y: st.ballPos.y, z: st.ballPos.z, vx: st.ballVel.x, vy: st.ballVel.y, vz: st.ballVel.z },
    };
  }

  /** Coloca un punto en el mundo (misma función que usa el trainer): fija pelota (pos+vel) y auto (pose+vel+boost). */
  function applySpot(M, carId, spot) {
    const b = spot.ball, c = spot.car, yaw = c.yaw * Math.PI / 180;
    M.setBallState(b.x, b.y, b.z, b.vx, b.vy, b.vz);
    const v = c.vel || [Math.cos(yaw) * (c.v || 0), Math.sin(yaw) * (c.v || 0), 0];
    M.setCarPose(carId, c.x, c.y, c.z || 17, yaw, v[0], v[1], v[2]);
    M.setCarBoost(carId, c.boost);
  }

  // ---------------------------------------------------------------- resultado de un tiro
  const OUTCOMES = {
    hit: { label: '¡EN EL BLANCO!', color: '#4ade80', ok: true },
    goal: { label: 'GOL', color: '#38bdf8', ok: false },
    wide: { label: 'FUERA DEL ARCO', color: '#f87171', ok: false },
    owngoal: { label: 'AUTOGOL', color: '#f87171', ok: false },
    timeout: { label: 'SIN TIRO', color: '#f87171', ok: false },
    stalled: { label: 'PELOTA PARADA', color: '#f87171', ok: false },
  };

  /**
   * Seguimiento incremental de un tiro. push(pos, t, vel) por tick con la pelota en UU; devuelve el resultado al terminar.
   * target: 'any' | celda 0..8. Resultado: { outcome, cell, x, z, t, speed } (x,z = punto donde cruzó el plano del arco).
   */
  function createShot(spot, target, opts) {
    const maxT = (opts && opts.maxTime) || spot.time || 9;
    let prev = null, still = 0, done = null;
    const end = (outcome, p, t, extra) => { done = Object.assign({ outcome, cell: -1, x: p.x, z: p.z, t, speed: 0 }, extra); return done; };
    return {
      get done() { return done; },
      push(p, t, vel) {
        if (done) return done;
        if (prev) {
          if (prev.y < GOAL_LINE_Y && p.y >= GOAL_LINE_Y) {
            const k = (GOAL_LINE_Y - prev.y) / (p.y - prev.y);
            const x = prev.x + (p.x - prev.x) * k, z = prev.z + (p.z - prev.z) * k;
            const cell = cellAt(x, z);
            const speed = vel ? Math.hypot(vel.x, vel.y, vel.z) : 0;
            return end(cell < 0 ? 'wide' : (target === 'any' || cell === target) ? 'hit' : 'goal', { x, z }, t, { cell, speed });
          }
          if (prev.y > -GOAL_LINE_Y && p.y <= -GOAL_LINE_Y && Math.abs(p.x) <= GOAL_HW) return end('owngoal', p, t);
        }
        // choca con la pared de fondo fuera de la boca del arco
        if (p.y >= GOAL_LINE_Y - BALL_R - 4 && (Math.abs(p.x) > GOAL_HW + 30 || p.z > GOAL_H + BALL_R)) return end('wide', p, t);
        const sp = vel ? Math.hypot(vel.x, vel.y, vel.z) : 999;
        still = (sp < 40 && p.z < 120) ? still + 1 : 0;
        if (still > 240 && t > 1) return end('stalled', p, t);
        if (t >= maxT) return end('timeout', p, t);
        prev = { x: p.x, y: p.y, z: p.z };
        return null;
      },
    };
  }

  // ---------------------------------------------------------------- estadísticas
  function emptyStats() { return { att: 0, hit: 0, goals: 0, cells: [0, 0, 0, 0, 0, 0, 0, 0, 0], streak: 0, bestStreak: 0 }; }
  function addResult(stats, res) {
    const s = stats || emptyStats();
    s.att++;
    if (res.outcome === 'hit') { s.hit++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak); } else s.streak = 0;
    if ((res.outcome === 'hit' || res.outcome === 'goal') && res.cell >= 0) { s.goals++; s.cells[res.cell]++; }
    return s;
  }
  const pct = (s) => (s && s.att ? Math.round((100 * s.hit) / s.att) : 0);

  return { GOAL_LINE_Y, GOAL_HW, GOAL_H, BALL_R, CELL_W, CELL_H, CELL_NAMES, SPOTS, FREE_SPOT, OUTCOMES, cellAt, cellCenter, spotFromState, applySpot, createShot, emptyStats, addResult, pct };
});
