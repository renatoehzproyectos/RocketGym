// Renderer, escena, luces, mapa de entorno procedural (reflejos del auto) y cámara con FOV Hor+.
import * as THREE from 'three';
import { CAM_CFG } from './camera-rig.js';
import { DEG } from '../config.js';

export function createScene() {
  const canvas = document.getElementById('c');
  // Móvil: sin antialias, pixelRatio=1 (ahorra memoria). Escritorio: antialias + pixelRatio hasta 1.5 (bordes limpios como en RL).
  const COARSE = window.matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !COARSE,
    powerPreference: COARSE ? 'low-power' : 'high-performance',
    alpha: true,
    stencil: false,
    depth: true,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(COARSE ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputEncoding = THREE.sRGBEncoding;

  const scene = new THREE.Scene();
  scene.background = null;   // el fondo lo dibuja el canvas del mapa

  // Hemisphere + soft directional so MeshStandardMaterial (Fennec body/wheels) is not pitch-black
  scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x3a5a3a, 0.8));
  const dirLight = new THREE.DirectionalLight(0xfff0d8, 0.95);
  dirLight.position.set(8, 18, 6);
  scene.add(dirLight);

  // Mapa de entorno procedural (cielo + paneles de luz) para que la pintura tenga reflejos.
  const carEnvMap = (() => {
    const envScene = new THREE.Scene();
    // Cielo con colores por vértice (MeshBasicMaterial pasa por la codificación correcta del PMREM;
    // un ShaderMaterial propio no, y daba valores enormes -> el auto salía blanco/saturado).
    const skyGeo = new THREE.SphereGeometry(50, 32, 16);
    const skyCols = [];
    const topC = new THREE.Color(1.0, 0.45, 0.72), horC = new THREE.Color(0.75, 0.28, 0.45), botC = new THREE.Color(0.10, 0.03, 0.05);
    const tmpC = new THREE.Color();
    const sp = skyGeo.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const h = sp.getY(i) / 50;
      if (h > 0) tmpC.copy(horC).lerp(topC, Math.pow(h, 0.6));
      else tmpC.copy(horC).lerp(botC, Math.pow(-h, 0.5));
      skyCols.push(tmpC.r, tmpC.g, tmpC.b);
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyCols, 3));
    const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
    envScene.add(sky);
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xff8fc4, side: THREE.DoubleSide });
    [[0, 30, 0, -Math.PI / 2, 0], [30, 12, 10, 0, -Math.PI / 2], [-30, 12, -10, 0, Math.PI / 2], [0, 14, -32, 0, 0]].forEach(([x, y, z, rx, ry]) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(26, 8), panelMat);
      p.position.set(x, y, z); p.rotation.set(rx, ry, 0);
      envScene.add(p);
    });
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.02);
    pmrem.dispose();
    return rt.texture;
  })();

  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 500);
  // El FOV de Rocket League es horizontal (Hor+): se fija a 16:9 y en pantallas más anchas se ve más a los lados.
  let sonicFovActive = false;
  function applyCameraFov() {
    camera.aspect = window.innerWidth / window.innerHeight;
    if (window.__rgCamActive) { camera.updateProjectionMatrix(); return; }   // la cámara de Malik fija su propio FOV
    const effAspect = Math.min(camera.aspect, 16 / 9);
    const baseFov = CAM_CFG.fov + (sonicFovActive ? 10 : 0);
    camera.fov = 2 * Math.atan(Math.tan(baseFov * DEG / 2) / effAspect) / DEG;
    camera.updateProjectionMatrix();
  }
  applyCameraFov();

  window.addEventListener('resize', () => {
    applyCameraFov();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  return {
    canvas, renderer, scene, camera, carEnvMap, applyCameraFov,
    /** El FOV sube 10° en supersónico. */
    setSonicFov(v) { sonicFovActive = !!v; applyCameraFov(); },
    get sonicFov() { return sonicFovActive; },
  };
}
