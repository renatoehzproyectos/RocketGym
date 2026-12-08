// Cámara de Malik para RocketGym: el cálculo original (WASM recuperado, ball cam/chase cam), colisión contra el
// estadio para el corte exterior, normal de contacto en paredes y separación del suelo. Todo en el marco del mapa
// (three r180, metros, Y arriba). RocketGym solo entrega números (UU, ejes RocketSim) y aplica el resultado.
import * as THREE from 'three';
import {jC} from './camera/legacy-camera.js';
import {loadCameraBoundary} from './camera-obstruction.js';
import {createCameraContact} from './camera-contact.js';
import {keepCameraAboveGround} from './chase-ground.js';

// Valores por defecto del perfil de Malik (TAGame verificados).
export const DEFAULT_CAMERA = {fov: 110, distance: 270, height: 100, angle: -5, stiffness: 0.4, swivelSpeed: 10,
  transitionSpeed: 1.5, invertSwivel: true, shake: false, toggleBallCam: true, ballCam: true};
// Ruedas del Octane (RocketSim) para recuperar la superficie que toca el auto.
const OCTANE = {wheels: [
  {connectionXYZ: [51.25, -25.9, 20.755], radius: 12.5, suspensionRestLength: 38.755},
  {connectionXYZ: [51.25, 25.9, 20.755], radius: 12.5, suspensionRestLength: 38.755},
  {connectionXYZ: [-33.75, -29.5, 20.755], radius: 15, suspensionRestLength: 38},
  {connectionXYZ: [-33.75, 29.5, 20.755], radius: 15, suspensionRestLength: 38},
]};

export async function createRGCamera() {
  const [wasm, boundary] = await Promise.all([jC(), loadCameraBoundary()]);
  const contactNormal = createCameraContact(boundary, OCTANE);
  const viewPtr = wasm._v0();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1000);
  const car = new THREE.Object3D(); // posición en UU (marco del mapa) + orientación
  const f = new THREE.Vector3(), u = new THREE.Vector3(), r = new THREE.Vector3(), basis = new THREE.Matrix4();
  const groundNormal = new THREE.Vector3(0, 1, 0), carUp = new THREE.Vector3(), carForward = new THREE.Vector3();
  const anchor = new THREE.Vector3(), aim = new THREE.Vector3(), dir = new THREE.Vector3();
  const ballPos = new THREE.Vector3();
  let view = null, time = 0;
  const out = {x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, fov: 110, plane: null, floorLift: 0, ballCam: true};

  /** in: dt, aspect, ballCam, settings, rear, lookX, lookY, car{pos,fwd,right,up,vel}, ball{pos}, onGround, supersonic, boosting. */
  function update(i) {
    const s = i.settings, dt = Math.min(i.dt || 1 / 60, 0.05);
    time += dt;
    // RocketSim (x,y,z) -> marco del mapa (x,z,y), igual que rocket-play.js de Malik.
    car.position.set(i.pos[0], i.pos[2], i.pos[1]);
    f.set(i.fwd[0], i.fwd[2], i.fwd[1]); r.set(i.right[0], i.right[2], i.right[1]); u.set(i.up[0], i.up[2], i.up[1]);
    car.quaternion.setFromRotationMatrix(basis.makeBasis(f, u, r));
    ballPos.set(i.ball[0], i.ball[2], i.ball[1]);
    // Normal de contacto: solo en el suelo (se recupera con rayos de las ruedas contra la malla de colisión).
    if (i.onGround) {
      contactNormalFromWheels(car, groundNormal);
    }
    view = new Float64Array(wasm.HEAPF64.buffer, viewPtr, 42);
    view[0] = dt; view[1] = i.ballCam ? 1 : 0;
    view.set(car.position.toArray(), 2); view.set(car.quaternion.toArray(), 5); view.set(ballPos.toArray(), 9);
    view[12] = 15; view[13] = i.onGround ? 1 : 0; view.set(groundNormal.toArray(), 14);
    view.set([i.vel[0], i.vel[2], i.vel[1]], 17); view[20] = i.supersonic ? 1 : 0;
    view.set([s.fov, s.distance, s.height, s.angle, s.stiffness, s.transitionSpeed, i.aspect, i.lookX || 0, i.lookY || 0,
      s.swivelSpeed, s.invertSwivel ? 1 : 0], 21);
    wasm._v1();
    const v = view;
    camera.aspect = i.aspect;
    camera.position.set(v[32] / 100, v[33] / 100, v[34] / 100);
    camera.up.set(v[38], v[39], v[40]).normalize();
    carUp.set(0, 1, 0).applyQuaternion(car.quaternion); carForward.set(1, 0, 0).applyQuaternion(car.quaternion);
    anchor.copy(car.position).multiplyScalar(0.01).addScaledVector(carUp, 0.22);
    dir.set(v[35], v[36], v[37]).normalize();
    aim.copy(camera.position).addScaledVector(dir, Math.max(0.2, camera.position.distanceTo(anchor)));
    if (i.rear) { // vista trasera: cámara delante del auto mirándolo
      camera.position.copy(car.position).multiplyScalar(0.01).addScaledVector(carForward, s.distance * 0.01).addScaledVector(carUp, s.height * 0.01);
      aim.copy(anchor);
    }
    if (camera.fov !== v[41]) { camera.fov = v[41]; }
    camera.updateProjectionMatrix();
    dir.subVectors(aim, camera.position).normalize();
    if (Math.abs(dir.dot(camera.up)) > 0.98) camera.up.copy(carUp);
    if (Math.abs(dir.dot(camera.up)) > 0.98) camera.up.set(0, 0, 1);
    if (s.shake && i.boosting) camera.position.addScaledVector(camera.up, Math.sin(time * 1000 * 0.09) * 0.012);
    out.floorLift = keepCameraAboveGround(camera, aim);
    camera.lookAt(aim); camera.updateMatrixWorld(true);
    out.plane = boundary.exteriorPlane(anchor, camera.position);
    (globalThis.__rgChaseAnchor ||= [0, 0, 0]); globalThis.__rgChaseAnchor[0] = anchor.x; globalThis.__rgChaseAnchor[1] = anchor.y; globalThis.__rgChaseAnchor[2] = anchor.z;
    out.x = camera.position.x; out.y = camera.position.y; out.z = camera.position.z;
    out.qx = camera.quaternion.x; out.qy = camera.quaternion.y; out.qz = camera.quaternion.z; out.qw = camera.quaternion.w;
    out.fov = camera.fov;
    return out;
  }
  // Rayos de las 4 ruedas (la API de Malik usa banderas de contacto por rueda; aquí todas cuentan si está en el suelo).
  const flags = new Float32Array(80).fill(1);
  function contactNormalFromWheels(carObj, target) { return contactNormal(carObj, flags, target); }
  function reset() { wasm._v2(); view = null; time = 0; }
  return {update, reset, camera};
}
