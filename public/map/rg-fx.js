// Efectos de Malik para RocketGym: boost (cono + estela + humo de escape al acelerar), dodge trail y supersonic trail.
// Corre en three r180 en un canvas transparente ENCIMA del juego, con la misma cámara que el mapa (pose de Malik).
// Marco del mapa: x, z, y en metros de 100 uu; el auto vive dentro de un grupo con escala 0.01 (igual que rocket-play.js).
import * as THREE from 'three';
import {createVehicleEffects} from './vehicle-effects.js';
import {createOriginalBoost} from './original-boost.js';

const OCTANE = {wheels: [
  {connectionXYZ: [51.25, -25.9, 20.755], radius: 12.5, suspensionRestLength: 38.755},
  {connectionXYZ: [51.25, 25.9, 20.755], radius: 12.5, suspensionRestLength: 38.755},
  {connectionXYZ: [-33.75, -29.5, 20.755], radius: 15, suspensionRestLength: 38},
  {connectionXYZ: [-33.75, 29.5, 20.755], radius: 15, suspensionRestLength: 38},
]};

// Canvas transparente: el blending aditivo estándar también suma alfa y los texels negros del flare/sprites salen como cuadros negros.
// Se deja el alfa intacto: color = src*alfa + dst, alfa = dst.
function keepAlphaOnAdditive(root) {
  root.traverse((o) => {
    const m = o.material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      if (mat.blending !== THREE.AdditiveBlending) continue;
      mat.blending = THREE.CustomBlending;
      mat.blendEquation = THREE.AddEquation; mat.blendEquationAlpha = THREE.AddEquation;
      mat.blendSrc = THREE.SrcAlphaFactor; mat.blendDst = THREE.OneFactor;
      mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneFactor;
      mat.needsUpdate = true;
    }
  });
}

export async function createRGFx({canvas, pixelRatio = 1} = {}) {
  const renderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: false, powerPreference: 'high-performance'});
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(110, 1, 0.05, 20000);
  const root = new THREE.Group(); root.scale.setScalar(0.01); scene.add(root);
  const car = new THREE.Object3D(); root.add(car);
  const boost = await createOriginalBoost(); car.add(boost.object);
  const effects = await createVehicleEffects(scene, car, camera, OCTANE);

  keepAlphaOnAdditive(scene);

  // Estado en el formato que espera vehicle-effects.js (índices de rocket-play.js).
  const s = new Float64Array(100);
  const f = new THREE.Vector3(), u = new THREE.Vector3(), r = new THREE.Vector3(), basis = new THREE.Matrix4();
  let w = 0, h = 0, drewLast = false;

  const anyVisible = () => boost.object.visible || effects.object.children.some(c => c.visible);
  return {
    setSize(width, height) { w = width; h = height; renderer.setSize(width, height, false); },
    setPixelRatio(v) { renderer.setPixelRatio(v); if (w && h) renderer.setSize(w, h, false); },
    reset() { effects.reset(); boost.reset(); },
    /** in: dt, tick, pos[3] (uu, RocketSim), fwd/right/up[3], vel[3], onGround, supersonic, boosting, throttling, demolished, serials[3]. */
    update(i) {
      car.position.set(i.pos[0], i.pos[2], i.pos[1]);
      f.set(i.fwd[0], i.fwd[2], i.fwd[1]); r.set(i.right[0], i.right[2], i.right[1]); u.set(i.up[0], i.up[2], i.up[1]);
      car.quaternion.setFromRotationMatrix(basis.makeBasis(f, u, r));
      car.updateMatrixWorld(true);
      s[0] = i.tick; s[22] = i.pos[0]; s[23] = i.pos[1]; s[24] = i.pos[2];
      s[34] = i.vel[0]; s[35] = i.vel[1]; s[36] = i.vel[2];
      s[41] = i.onGround ? 1 : 0; s[42] = i.supersonic ? 1 : 0; s[43] = i.demolished ? 1 : 0; s[45] = i.boosting ? 1 : 0;
      for (let k = 0; k < 4; k++) s[50 + k * 3] = i.onGround ? 1 : 0;
      s[63] = i.serials[0]; s[64] = i.serials[1]; s[65] = i.serials[2];
      effects.update(i.dt, s);
      boost.update(i.dt, !!i.boosting, !!i.throttling);
    },
    /** pose de la cámara de Malik (marco del mapa). */
    render(pos, quat, fov, aspect) {
      camera.position.set(pos.x, pos.y, pos.z); camera.quaternion.set(quat.x, quat.y, quat.z, quat.w);
      camera.fov = fov; camera.aspect = aspect; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
      const show = anyVisible();
      if (!show && !drewLast) return;       // nada que dibujar: no gastar GPU
      drewLast = show;
      renderer.render(scene, camera);
    },
  };
}
