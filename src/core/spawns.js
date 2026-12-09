// Posiciones de saque exactas de Rocket League (UU de RocketSim: X, Y, Z-arriba; yaw 0 = +X, 90° = +Y).
// Equipo azul (y<0). El naranja es la reflexión puntual (x,y) -> (-x,-y) con el yaw girado 180°, que da justo la tabla de RL:
//   naranja: esquina der. (2048, 2560, -135°), esquina izq. (-2048, 2560, -45°), trasero der. (256, 3840, -90°),
//            trasero izq. (-256, 3840, -90°), centro trasero (0, 4608, -90°).
export const BLUE_SPAWNS = [
  { name: 'corner-right', x: -2048, y: -2560, z: 17, yawDeg: 45 },
  { name: 'corner-left', x: 2048, y: -2560, z: 17, yawDeg: 135 },
  { name: 'back-right', x: -256, y: -3840, z: 17, yawDeg: 90 },
  { name: 'back-left', x: 256, y: -3840, z: 17, yawDeg: 90 },
  { name: 'back-center', x: 0, y: -4608, z: 17, yawDeg: 90 },
];

/** Pose del spawn `idx` del equipo `team` (0 azul, 1 naranja). yaw en radianes, normalizado a (-π, π]. */
export function spawnPose(team, idx) {
  const s = BLUE_SPAWNS[((idx % BLUE_SPAWNS.length) + BLUE_SPAWNS.length) % BLUE_SPAWNS.length], sg = team ? -1 : 1;
  let deg = s.yawDeg + (team ? 180 : 0); if (deg > 180) deg -= 360;
  return { x: s.x * sg, y: s.y * sg, z: s.z, yaw: deg * Math.PI / 180 };
}

/** Qué spawns ocupa un equipo de `count` coches: 3 coches = esquina der., esquina izq. y centro trasero (saque 3v3 de RL). */
export function spawnSlots(count) {
  if (count === 3) return [0, 1, 4];
  return [0, 1, 2, 3, 4].slice(0, Math.max(1, count));
}

if (typeof window !== 'undefined') window.RLSpawns = { BLUE_SPAWNS, spawnPose, spawnSlots };
