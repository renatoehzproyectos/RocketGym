// Puente: corre el mapa de Malik (Beckwith Park, three r180) en su propio canvas, detrás del canvas de RocketGym.
// La cámara de RocketGym (three r128, 1 unidad = 50uu) se convierte a coordenadas del mapa (1 unidad = 100uu,
// rotado 180° en Y para que el lado azul coincida con el de la física de RocketGym).
import * as THREE from 'three';
import {addOriginalDaylight} from './original-environment.js';
import {addArena} from './arena.js';
import {addScenery} from './scenery.js';
import {originalGround} from './recovered-ground.js';
import {sourceAssets} from './source-materials.js';
import {createParkToneMapper} from './park-tonemapping.js';
import {createGrassCapture} from './grass-capture.js';
import {updateNetTime} from './recovered-net.js';
import {setDetailReflection,updateDetailTime} from './recovered-details.js';
import {createQualityPresets} from './quality-presets.js';
import {optimizeSceneUniforms} from './compact-uniforms.js';
import {setCameraVisibility} from './camera-visibility.js';
import {createRGBall} from './rg-ball.js';

export async function createRGMap({canvas, pixelRatio = 0.6, onStatus = () => {}} = {}) {
  // Elementos que espera quality-presets (ocultos).
  const host = document.createElement('div'); host.hidden = true;
  host.innerHTML = '<select id="quality-preset"><option value="realistic"></option><option value="balanced"></option><option value="low"></option></select><div id="quality-description"></div>';
  document.body.appendChild(host);
  canvas.id = 'scene';

  const renderer = new THREE.WebGLRenderer({canvas, antialias: false, powerPreference: 'high-performance'});
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false;
  renderer.setClearColor('#9eb7c9');
  renderer.debug.onShaderError = (gl, program, vs, fs) => console.error('Map shader failed:', gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs));
  const toneMapper = createParkToneMapper(renderer);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 20000);
  const grassCaptureReady = createGrassCapture(renderer);
  const daylight = addOriginalDaylight(scene, renderer);

  onStatus('Cargando mapa…');
  const ground = await originalGround({reflectionTexture: (await grassCaptureReady).texture});
  scene.add(ground);
  await addArena(scene, renderer);
  const sceneryDone = addScenery(scene, camera).then(async () => {
    await daylight; await (await sourceAssets()).whenTexturesReady();
    if (ground.userData.fieldShaderQuality === 'full') {
      const capture = await grassCaptureReady; await capture.capture(scene, ground); setDetailReflection(capture.texture);
    }
    renderer.shadowMap.needsUpdate = true;
  });
  await sceneryDone;
  camera.far = 20000; camera.updateProjectionMatrix();
  optimizeSceneUniforms(scene);
  // Calidad (por defecto 'low'; ?quality=balanced|realistic). La simplificación de geometría sigue en segundo plano.
  createQualityPresets(scene, ground, canvas, {onTextureQuality: async q => {
    if (q === 'realistic') await (await grassCaptureReady).capture(scene, ground, {force: true});
  }}).catch(console.error);

  // Pelota de Malik (se agrega al final para no pasar por el optimizador de uniformes ni las simplificaciones de calidad).
  let ball = null;
  try { { const cap = await grassCaptureReady; ball = await createRGBall(scene, {renderer, captureTarget: cap.target}); } } catch (err) { console.error('Pelota de Malik no disponible, uso la anterior:', err); }

  const t0 = performance.now();
  const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  const q = new THREE.Quaternion();
  let w = 0, h = 0;
  return {
    renderer, scene, camera, hasBall: !!ball,
    setBall(pos, q, visible) { if (ball) ball.set(pos, q, visible); },
    setSize(width, height) { w = width; h = height; renderer.setSize(width, height, false); },
    /** Resolución interna: relación de píxeles respecto a píxeles CSS (0.5 = 50%, 2 = 200%). */
    setPixelRatio(r) { renderer.setPixelRatio(r); if (w && h) renderer.setSize(w, h, false); },
    /** pos/quat de la cámara de RocketGym; fov vertical en grados. */
    render(pos, quat, fov, aspect, near, far, plane, direct = false) {
      if (direct) {   // pose ya en el marco del mapa (cámara de Malik): sin giro ni escala
        camera.position.set(pos.x, pos.y, pos.z); camera.quaternion.set(quat.x, quat.y, quat.z, quat.w);
      } else {
        camera.position.set(-pos.x / 2, pos.y / 2, -pos.z / 2);
        q.set(quat.x, quat.y, quat.z, quat.w); camera.quaternion.copy(qY).multiply(q);
      }
      camera.fov = fov; camera.aspect = aspect; camera.near = Math.max(0.05, near / 2); camera.far = 20000;
      camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
      setCameraVisibility(camera, plane || null);   // corte de vallas/pancartas del lado de la cámara (como en el juego de Malik)
      const t = (performance.now() - t0) / 1000;
      updateNetTime(t); updateDetailTime(t);
      toneMapper.render(scene, camera);
    },
  };
}
