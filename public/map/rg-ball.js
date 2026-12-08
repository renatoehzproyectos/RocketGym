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

// Alternativa simple (?ballmat=std): MeshStandardMaterial con la textura difusa + normal originales, reflejos del cubemap y luz que parpadea cada segundo.
async function createStdBall(cube) {
  const L = new THREE.TextureLoader(), base = './map/assets/original/NativeVehicle__Ball_Default_Textures__Textures__Ball_Default00_';
  const tex = async (n, srgb) => { const t = await L.loadAsync(base + n + '.png'); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t; };
  const [d, n, m] = await Promise.all([tex('D', true), tex('N', false), tex('RGB', false)]);
  const pulse = {value: 0};
  const mat = new THREE.MeshStandardMaterial({map: d, normalMap: n, emissiveMap: m, emissive: new THREE.Color(1, 1, 1), metalness: 0.6, roughness: 0.3, envMap: cube, envMapIntensity: 1.6, color: new THREE.Color(2.2, 2.2, 2.2)});
  mat.onBeforeCompile = (s) => {
    s.uniforms.rgPulse = pulse;
    s.fragmentShader = 'uniform float rgPulse;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>',
      'vec4 em=texture2D(emissiveMap,vEmissiveMapUv);float glow=smoothstep(.3,.55,min(em.g,em.b));totalEmissiveRadiance=vec3(.1,1.,.9)*glow*(.15+3.*rgPulse);');
  };
  mat.onBeforeRender = () => { const t = performance.now() / 1000; pulse.value = Math.min(1, Math.max(0, (t % 1 - 0.875) * 8)); };
  return mat;
}

export async function createRGBall(scene, {renderer = null, captureTarget = null} = {}) {
  const [asset, material] = await Promise.all([
    new GLTFLoader().loadAsync('./map/assets/original/ball/Ball_DefaultBall00.gltf'),
    createRecoveredVehicle('Ball'),
  ]);
  const useStd = new URLSearchParams(location.search).get('ballmat') === 'std';
  // Reflejos: la captura original de Malik; solo si sale negra se usa un cubemap procedural (cielo / horizonte / césped).
  const ballCube = {value: proceduralCube()};
  const forceProc = new URLSearchParams(location.search).get('ballenv') === 'proc';
  const useProcCube = forceProc || (renderer && captureTarget && captureLooksBlack(renderer, captureTarget));
  // "Half in net": el material original de Malik ya sabe oscurecer la parte de la pelota que pasó el plano de gol (GoalPlaneLocation/Normal en el
  // buffer de constantes, en ejes RocketSim). Aquí se mueve ese plano a la línea de gol del arco más cercano y se hace temblar esa parte.
  let cbRef = null;
  const goalUni = {rgGoalSign: {value: 0}, rgTime: {value: 0}, rgAmp: {value: 0}};
  const origCompile = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, r) {
    origCompile.call(this, shader, r);
    cbRef = shader.uniforms.surfaceCB.value;
    if (useProcCube) shader.uniforms.surface_t4 = ballCube;
    Object.assign(shader.uniforms, goalUni);
    shader.vertexShader = 'uniform float rgGoalSign, rgTime, rgAmp;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       vec3 rgW=(modelMatrix*vec4(position,1.)).xyz;
       float rgIn=step(5120.,rgGoalSign*rgW.z*100.)*abs(rgGoalSign);
       transformed+=rgIn*rgAmp*vec3(sin(rgTime*97.+position.y*3.1),sin(rgTime*83.+position.z*2.7),sin(rgTime*71.+position.x*3.9));`);
  };
  material.customProgramCacheKey = () => 'native-vehicle-surface-Ball-v1-rggoal';
  // Fuerza la subida de uniformes en cada frame (el parpadeo de la luz depende del tiempo).
  const origBefore = material.onBeforeRender;
  material.onBeforeRender = function (...a) { origBefore.apply(this, a); this.uniformsNeedUpdate = true; };
  let ballMaterial = material;
  if (useStd) ballMaterial = await createStdBall(ballCube.value);
  const ball = asset.scene; ball.name = 'Rocket League ball'; ball.updateMatrixWorld(true);
  let radius = 0; const v = new THREE.Vector3();
  ball.traverse(n => {
    if (!n.isMesh) return;
    n.geometry = prepareVehicleGeometry(n.geometry.clone()); n.material = ballMaterial; n.frustumCulled = false;
    const a = n.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(n.matrixWorld); radius = Math.max(radius, v.length()); }
  });
  ball.scale.multiplyScalar(92.75 / radius);   // radio visual 92.75 uu (la colisión de RocketSim usa 91.25)
  const root = new THREE.Group(); root.scale.setScalar(0.01); root.add(ball); root.visible = false; scene.add(root);
  return {
    /** pos: uu en ejes RocketSim; q: orientación de RocketGym (marco three.js); se pasa al marco del mapa (reflejo en Z). */
    set(pos, q, visible) {
      root.visible = visible;
      const GOAL_Y = 5120, inMouth = Math.abs(pos.x) < 893 + 95 && pos.z < 643 + 95;
      const sign = inMouth && Math.abs(pos.y) > GOAL_Y - 100 ? Math.sign(pos.y) : 0;
      if (cbRef) {
        if (sign) { cbRef[58].set(0, sign * GOAL_Y, 0, 1); cbRef[59].set(0, -sign, 0, 1); }
        else { cbRef[58].set(0, 0, -1024, 1); cbRef[59].set(0, 0, 1, 1); }
      }
      goalUni.rgGoalSign.value = sign; goalUni.rgTime.value = performance.now() / 1000; goalUni.rgAmp.value = sign ? radius * 0.035 : 0;
      ball.position.set(pos.x, pos.z, pos.y);
      ball.quaternion.set(-q.x, -q.y, q.z, q.w);
    },
  };
}
