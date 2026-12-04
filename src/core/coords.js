// Conversión de coordenadas RocketSim (Z-arriba, unidades UU) -> three.js (Y-arriba, metros).
import * as THREE from 'three';
import { UU_TO_M } from '../config.js';

// ---------- conversión de coordenadas RocketSim (Z-arriba) -> three.js (Y-arriba) ----------
// Nota: todas estas funciones escriben en un objeto/array que se les pasa (out), en vez de
// crear uno nuevo, para no generar basura en el loop de cada frame.
export function rsToThreeInto(x, y, z, out) {
  out.x = x * UU_TO_M; out.y = z * UU_TO_M; out.z = -y * UU_TO_M;
  return out;
}
export function rsDirToThreeInto(x, y, z, out) {
  out.x = x; out.y = z; out.z = -y;
  return out;
}

const _tmpMat = new THREE.Matrix4();
const _tmpX = new THREE.Vector3();
const _tmpY = new THREE.Vector3();
const _tmpZ = new THREE.Vector3();
const _dirTmp = { x: 0, y: 0, z: 0 };
// rot9: Float32Array(9) = [forward(3), right(3), up(3)] en espacio RocketSim.
// El mesh del auto (placeholder BoxGeometry(hb.x, hb.z, hb.y) y el GLB, cuya altura es Y) vive en
// un marco three.js con X = largo (adelante), Y = ALTO (arriba), Z = ancho. La base anterior usaba
// (forward, right, up) como columnas X, Y, Z, o sea que el "arriba" del auto caía sobre el eje
// del ancho: el auto se dibujaba acostado 90° sobre un costado. Ahora se arma con (forward, up,
// forward × up). El tercer eje se calcula con el producto cruz para que la base siempre sea una
// rotación propia (det = +1), sin depender de la lateralidad de `right` en RocketSim.
const _tmpF = new THREE.Vector3(), _tmpU = new THREE.Vector3(), _tmpS = new THREE.Vector3();
export function rsRotToThreeQuat(rot9, outQuat) {
  rsDirToThreeInto(rot9[0], rot9[1], rot9[2], _dirTmp);
  _tmpF.set(_dirTmp.x, _dirTmp.y, _dirTmp.z).normalize();
  rsDirToThreeInto(rot9[6], rot9[7], rot9[8], _dirTmp);
  _tmpU.set(_dirTmp.x, _dirTmp.y, _dirTmp.z);
  // Gram-Schmidt: up exactamente perpendicular a forward (corrige deriva numérica de float32)
  _tmpU.addScaledVector(_tmpF, -_tmpU.dot(_tmpF)).normalize();
  _tmpS.crossVectors(_tmpF, _tmpU);
  _tmpMat.makeBasis(_tmpF, _tmpU, _tmpS);
  outQuat.setFromRotationMatrix(_tmpMat);
  return outQuat;
}
