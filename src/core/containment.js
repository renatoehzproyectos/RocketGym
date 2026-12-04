import { GOAL_HALF_WIDTH, GOAL_HEIGHT, GOAL_BACK } from '../config.js';

export function createContainment({ Module, carId, state }) {
  // ---------- Contención: tapa los huecos de la colisión del .wasm ----------
  // El módulo deja la zona del arco (x entre ~-800 y 800) como un hueco de TODA la altura en la pared de fondo
  // y no hay piso detrás: un auto podía salir del mapa y caer al vacío. El .wasm no se puede modificar, así que
  // aquí se aplica el volumen legal real de la cancha: octágono + techo + piso + caja del arco
  // (892.755 de semiancho, 642.775 de alto, 880 de fondo). Si el auto lo viola, se devuelve y rebota.
  const GOAL_HW = GOAL_HALF_WIDTH, GOAL_H = GOAL_HEIGHT;
  function containCar(id = carId, cp = state.curr.carPos) {
    const risk = Math.abs(cp.y) > 4300 || cp.z > 1700 || cp.z < 120 || Math.abs(cp.x) > 3700;
    if (!risk) return;
    const cs = Module.getCarState(id);
    let x = cs.pos.x, y = cs.pos.y, z = cs.pos.z, vx = cs.vel.x, vy = cs.vel.y, vz = cs.vel.z, ch = false;
    const ay = Math.abs(y), sy = y < 0 ? -1 : 1, E = 0.35;
    const mouth = Math.abs(x) < GOAL_HW - 30 && z < GOAL_H - 25;
    if (ay > 5200) {                                     // dentro de la caja del arco
      const lim = GOAL_HW - 30;
      if (Math.abs(x) > lim) { x = Math.sign(x) * lim; if (vx * Math.sign(x) > 0) vx = -vx * E; ch = true; }
      if (z > GOAL_H - 25) { z = GOAL_H - 25; if (vz > 0) vz = -vz * E; ch = true; }
      if (ay > GOAL_BACK - 70) { y = sy * (GOAL_BACK - 70); if (vy * sy > 0) vy = -vy * E; ch = true; }
    } else if (ay > 5105 && !mouth) {                    // cruzó la línea de gol por donde no hay arco
      y = sy * 5105; if (vy * sy > 0) vy = -vy * E; ch = true;
    }
    if (Math.abs(x) > 4150 && ay <= 5105) { x = Math.sign(x) * 4150; if (vx * Math.sign(x) > 0) vx = -vx * E; ch = true; }
    if (z < 12) { z = 12; if (vz < 0) vz = 0; ch = true; }          // piso
    if (z > 2040) { z = 2040; if (vz > 0) vz = -vz * E; ch = true; } // techo
    if (ch) Module.setCarState(id, x, y, z, vx, vy, vz);
  }

  return { containCar };
}
