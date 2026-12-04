// Cámara chase/ball-cam (adaptada de rl-replay-viewer). Todo el cálculo en UU/RocketSim; se convierte a three.js al final.
// Parámetros ajustables por URL: ?preset=zen&fov=110&dist=260&height=90&angle=-4&stiff=0.45&swivel=4.3&trans=1.3
import * as THREE from 'three';
import { DEG, query } from '../config.js';
import { rsToThreeInto } from '../core/coords.js';

// ---------- cámara: adaptación de la cámara de rl-replay-viewer (@rlrml/player 1.2.0) ----------
// Unidades en UU y ejes de RocketSim (Z arriba). Solo se convierte a three.js al aplicar la cámara.
// Valores de la referencia: distancia 260 · altura 90 · ángulo -4° · stiffness 0.45 · swivel 4.3 · transición 1.3.
// (La referencia guarda stiffness pero su cálculo de seguimiento no lo usa; aquí se conserva igual.)
// Se pueden ajustar por URL: ?fov=110&dist=260&height=90&angle=-4&stiff=0.45&swivel=4.3&trans=1.3
const CAM_PRESETS = {
  pro: { fov: 110, distance: 260, height: 90, angle: -4.0, stiffness: 0.45, swivel: 4.3, transition: 1.3 },
  zen: { fov: 110, distance: 270, height: 100, angle: -3.0, stiffness: 0.35, swivel: 4.0, transition: 1.2 },
};
export const CAM_CFG = (() => {
  const q = query;
  const cfg = Object.assign({}, CAM_PRESETS[q.get('preset')] || CAM_PRESETS.pro);
  const num = (k, key) => { const v = parseFloat(q.get(k)); if (isFinite(v)) cfg[key] = v; };
  num('fov', 'fov'); num('dist', 'distance'); num('height', 'height'); num('angle', 'angle');
  num('stiff', 'stiffness'); num('swivel', 'swivel'); num('trans', 'transition');
  cfg.stiffness = Math.min(Math.max(cfg.stiffness, 0), 1);
  return cfg;
})();


export const DBG_CAM = query.get('dbgcam'); // vista de depuración: top | side | corner
const CAM_MIN_HEIGHT = 50;        // UU: la cámara nunca baja de esta altura
const CAM_BASE_DURATION = 0.5;    // s: duración base de la transición (se divide por transition)
export const cam = {
  ballCam: true,                  // C / botón del mando lo alternan
  lastIsBallCam: null, blend: 1,  // mezcla Player Cam (0) <-> Ball Cam (1)
  smoothedYaw: 0, hasYaw: false,  // rumbo suavizado de la Player Cam (rad, plano XY de RocketSim)
  lastCarPos: [0, 0, 0], hasLast: false,
  carCamPos: [0, 0, 0], carCamLook: [0, 0, 0],    // candidato Player Cam (UU, RocketSim)
  ballCamPos: [0, 0, 0], ballCamLook: [0, 0, 0],  // candidato Ball Cam (UU, RocketSim)
  pos: [0, 0, 0],                                 // posición final mezclada (UU, RocketSim)
  ready: false,
};
const _cqCar = new THREE.Quaternion(), _cqBall = new THREE.Quaternion(), _cqOut = new THREE.Quaternion();
const _cMat = new THREE.Matrix4();
const _cEye = new THREE.Vector3(), _cTgt = new THREE.Vector3(), _cUp = new THREE.Vector3(0, 1, 0);
const _c3 = { x: 0, y: 0, z: 0 };

// Ángulo más corto de a hacia b (rad), en (-π, π].
function angDiff(a, b) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

// Player Cam: sigue el rumbo del auto; detecta marcha atrás; si el auto está invertido/en el aire usa la dirección de movimiento.
function computePlayerCam(carPos, fwd, upZ, onGround, dt) {
  if (!cam.hasLast) { cam.lastCarPos[0] = carPos[0]; cam.lastCarPos[1] = carPos[1]; cam.lastCarPos[2] = carPos[2]; cam.hasLast = true; }
  let mx = carPos[0] - cam.lastCarPos[0], my = carPos[1] - cam.lastCarPos[1];
  let moved = Math.hypot(mx, my);
  if (moved > 600) moved = 0;                        // teletransporte (saque/reinicio): no usarlo como movimiento
  const heading = Math.atan2(fwd[1], fwd[0]);        // rumbo del frente del auto
  const unstable = upZ < 0.5 || !onGround;           // invertido / de lado / en el aire
  let desired;
  if (unstable && moved > 0.01) {
    desired = Math.atan2(my, mx);                    // dirección de movimiento
  } else if (moved > 0.05) {
    const b = angDiff(heading, Math.atan2(my, mx));
    desired = Math.abs(b) > Math.PI / 2 ? heading + Math.PI : heading;   // marcha atrás: la cámara se queda detrás del movimiento
  } else {
    desired = heading;
  }
  cam.lastCarPos[0] = carPos[0]; cam.lastCarPos[1] = carPos[1]; cam.lastCarPos[2] = carPos[2];
  if (!cam.hasYaw) { cam.smoothedYaw = desired; cam.hasYaw = true; }
  const swivel = unstable ? CAM_CFG.swivel * 0.4 : CAM_CFG.swivel;
  cam.smoothedYaw += angDiff(cam.smoothedYaw, desired) * Math.min(1, swivel * dt);
  const cx = Math.cos(cam.smoothedYaw), cy = Math.sin(cam.smoothedYaw);
  cam.carCamPos[0] = carPos[0] - cx * CAM_CFG.distance;
  cam.carCamPos[1] = carPos[1] - cy * CAM_CFG.distance;
  cam.carCamPos[2] = Math.max(carPos[2] + CAM_CFG.height, CAM_MIN_HEIGHT);
  cam.carCamLook[0] = carPos[0] + cx * 50;
  cam.carCamLook[1] = carPos[1] + cy * 50;
  cam.carCamLook[2] = carPos[2];
}

// Ball Cam: detrás del auto respecto al balón; baja progresivamente si el balón está alto; mira entre balón y auto.
function computeBallCam(carPos, ballPos) {
  const ox = carPos[0] - ballPos[0], oy = carPos[1] - ballPos[1], len = Math.hypot(ox, oy);
  if (len < 1e-3) {                                  // balón justo encima del auto: sin dirección, usar la Player Cam
    for (let i = 0; i < 3; i++) { cam.ballCamPos[i] = cam.carCamPos[i]; cam.ballCamLook[i] = cam.carCamLook[i]; }
    return;
  }
  const l = Math.min(1, Math.max(0, (ballPos[2] - carPos[2]) / 800));   // 0 = balón a la altura del auto, 1 = ≥800 uu más alto
  cam.ballCamPos[0] = carPos[0] + (ox / len) * CAM_CFG.distance;
  cam.ballCamPos[1] = carPos[1] + (oy / len) * CAM_CFG.distance;
  cam.ballCamPos[2] = Math.max(carPos[2] + CAM_CFG.height - l * 100, CAM_MIN_HEIGHT);
  const k = l * 0.6;                                 // punto de mira: del balón hacia (auto + 100 de altura)
  cam.ballCamLook[0] = ballPos[0] + (carPos[0] - ballPos[0]) * k;
  cam.ballCamLook[1] = ballPos[1] + (carPos[1] - ballPos[1]) * k;
  cam.ballCamLook[2] = ballPos[2] + (carPos[2] + 100 - ballPos[2]) * k;
}

// Orientación "mira desde eye hacia target" en three.js (arriba = +Y), a partir de puntos en RocketSim.
function lookQuatFromRS(ex, ey, ez, tx, ty, tz, outQuat) {
  rsToThreeInto(ex, ey, ez, _c3); _cEye.set(_c3.x, _c3.y, _c3.z);
  rsToThreeInto(tx, ty, tz, _c3); _cTgt.set(_c3.x, _c3.y, _c3.z);
  _cMat.lookAt(_cEye, _cTgt, _cUp);
  return outQuat.setFromRotationMatrix(_cMat);
}

// Cada fotograma: dos candidatos (Player/Ball), transición temporal smoothstep, slerp por el camino corto.
export function updateCamera(camera, carPos, fwd, upZ, ballPos, onGround, dt) {
  dt = Math.min(Math.max(dt || 1 / 60, 0), 0.05);
  const isBall = cam.ballCam;
  if (!cam.ready) cam.blend = isBall ? 1 : 0;        // arrancar sin transición
  if (cam.lastIsBallCam !== null && cam.lastIsBallCam !== isBall && !isBall) {
    // Ball -> Player: arrancar el rumbo desde donde está mirando la cámara, para que no salte
    const fx = cam.pos[0] - carPos[0], fy = cam.pos[1] - carPos[1];
    if (Math.hypot(fx, fy) > 0.01) cam.smoothedYaw = Math.atan2(-fy, -fx);
  }
  cam.lastIsBallCam = isBall;

  computePlayerCam(carPos, fwd, upZ, onGround, dt);
  computeBallCam(carPos, ballPos);

  // Transición: duración = clamp(0.5 / transition, 0.15, 0.6) s, curva smoothstep
  const target = isBall ? 1 : 0;
  const dur = Math.max(0.15, Math.min(0.6, CAM_BASE_DURATION / CAM_CFG.transition));
  const step = dt / dur;
  if (cam.blend < target) cam.blend = Math.min(cam.blend + step, target);
  else if (cam.blend > target) cam.blend = Math.max(cam.blend - step, target);
  const sm = cam.blend * cam.blend * (3 - 2 * cam.blend);

  // Posición: interpolación lineal entre candidatos (RocketSim)
  for (let i = 0; i < 3; i++) cam.pos[i] = cam.carCamPos[i] + (cam.ballCamPos[i] - cam.carCamPos[i]) * sm;
  if (cam.pos[2] < CAM_MIN_HEIGHT) cam.pos[2] = CAM_MIN_HEIGHT;

  // Orientación: slerp entre las dos orientaciones candidatas, corrigiendo el signo (camino corto)
  lookQuatFromRS(cam.carCamPos[0], cam.carCamPos[1], cam.carCamPos[2], cam.carCamLook[0], cam.carCamLook[1], cam.carCamLook[2], _cqCar);
  lookQuatFromRS(cam.ballCamPos[0], cam.ballCamPos[1], cam.ballCamPos[2], cam.ballCamLook[0], cam.ballCamLook[1], cam.ballCamLook[2], _cqBall);
  if (_cqCar.dot(_cqBall) < 0) _cqBall.set(-_cqBall.x, -_cqBall.y, -_cqBall.z, -_cqBall.w);
  _cqOut.copy(_cqCar).slerp(_cqBall, sm);

  // Aplicar a three.js (única conversión de ejes) y luego el ángulo de cámara (-4° => sube la mirada 4°)
  rsToThreeInto(cam.pos[0], cam.pos[1], cam.pos[2], _c3);
  camera.position.set(_c3.x, _c3.y, _c3.z);
  camera.quaternion.copy(_cqOut);
  if (CAM_CFG.angle !== 0) camera.rotateX(-CAM_CFG.angle * DEG);
  cam.ready = true;
}
