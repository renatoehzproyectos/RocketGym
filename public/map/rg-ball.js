// Pelota original de Malik (Ball_DefaultBall00 + material recuperado con reflejos y luz propia), dentro de la escena del mapa
// para que use su iluminación y su cubemap de reflejos. Marco del mapa: x, z, y; el grupo raíz tiene escala 0.01 (uu -> m).
import * as THREE from 'three';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {createRecoveredVehicle, prepareVehicleGeometry} from './recovered-vehicles.js';
import {detailReflection, setDetailReflection} from './recovered-details.js';

// El color de la pelota viene casi por completo del cubemap de reflejos. Si la captura del césped sale negra (GPU móvil, pasada DOF sin soporte),
// la pelota queda negra: se detecta leyendo unos píxeles y, si es el caso, se usa un cubemap procedural (cielo / horizonte / césped).
function captureLooksBlack(renderer, target) {
  try {
    const size = target.width, n = 8, buf = new Uint8Array(n * n * 4);
    let peak = 0;
    for (let face = 0; face < 6; face++) {
      renderer.readRenderTargetPixels(target, (size >> 1) - (n >> 1), (size >> 1) - (n >> 1), n, n, buf, face);
      for (let i = 0; i < buf.length; i += 4) peak = Math.max(peak, buf[i], buf[i + 1], buf[i + 2]);
    }
    return peak < 12;
  } catch (_) { return true; }
}
function proceduralCube() {
  const S = 128, faces = [];
  const make = (paint) => { const c = document.createElement('canvas'); c.width = c.height = S; paint(c.getContext('2d')); return c; };
  const side = () => make((g) => {   // arriba = cielo, centro = horizonte brumoso, abajo = césped
    const gr = g.createLinearGradient(0, 0, 0, S);
    gr.addColorStop(0, '#5f9be8'); gr.addColorStop(0.42, '#bcd6f2'); gr.addColorStop(0.5, '#d9dfd2'); gr.addColorStop(0.56, '#6f7f55'); gr.addColorStop(1, '#2f4a24');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  });
  const flat = (a, b) => make((g) => { const gr = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S * 0.75); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, S, S); });
  faces.push(side(), side(), flat('#ffffff', '#6fa3ea'), flat('#3c5a2c', '#26401c'), side(), side());   // +x -x +y(cielo) -y(suelo) +z -z
  const t = new THREE.CubeTexture(faces); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
}

export async function createRGBall(scene, {renderer = null, captureTarget = null} = {}) {
  const [asset, material] = await Promise.all([
    new GLTFLoader().loadAsync('./map/assets/original/ball/Ball_DefaultBall00.gltf'),
    createRecoveredVehicle('Ball'),
  ]);
  if (renderer && captureTarget && captureLooksBlack(renderer, captureTarget)) {
    console.warn('Captura de reflejos negra: uso cubemap procedural para la pelota');
    setDetailReflection(proceduralCube());
  }
  // Fuerza la subida de uniformes en cada frame (el parpadeo de la luz depende del tiempo).
  const origBefore = material.onBeforeRender;
  material.onBeforeRender = function (...a) { origBefore.apply(this, a); this.uniformsNeedUpdate = true; };
  const ball = asset.scene; ball.name = 'Rocket League ball'; ball.updateMatrixWorld(true);
  let radius = 0; const v = new THREE.Vector3();
  ball.traverse(n => {
    if (!n.isMesh) return;
    n.geometry = prepareVehicleGeometry(n.geometry.clone()); n.material = material; n.frustumCulled = false;
    const a = n.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(n.matrixWorld); radius = Math.max(radius, v.length()); }
  });
  ball.scale.multiplyScalar(92.75 / radius);   // radio visual 92.75 uu (la colisión de RocketSim usa 91.25)
  const root = new THREE.Group(); root.scale.setScalar(0.01); root.add(ball); root.visible = false; scene.add(root);
  return {
    /** pos: uu en ejes RocketSim; q: orientación de RocketGym (marco three.js); se pasa al marco del mapa (reflejo en Z). */
    set(pos, q, visible) {
      root.visible = visible;
      ball.position.set(pos.x, pos.z, pos.y);
      ball.quaternion.set(-q.x, -q.y, q.z, q.w);
    },
  };
}
