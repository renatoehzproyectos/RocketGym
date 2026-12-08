// Sombras blob del auto y la pelota + aro marcador de la pelota.
import * as THREE from 'three';
import { UU_TO_M } from '../config.js';

export function createShadows({ scene, ball, carMesh, hb, ballState0, textures }) {
  const { MAX_ANISO } = textures;
  // ---------- Sombras (auto y pelota) + marcador circular de la pelota ----------
  const blobTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  // Marcador de la pelota (como en Rocket League): aro exterior del tamaño EXACTO de la pelota + aro interior partido en 4 cuartos que se achica con la altura.
  const RING_PX = 512;
  const outerTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = RING_PX;
    const g = c.getContext('2d'); const lw = 7, r = RING_PX / 2 - lw / 2 - 2;   // el borde exterior toca el borde del plano (= diámetro de la pelota)
    g.strokeStyle = '#fff'; g.lineWidth = lw; g.shadowColor = 'rgba(190,230,255,0.9)'; g.shadowBlur = 5;
    g.beginPath(); g.arc(RING_PX / 2, RING_PX / 2, r, 0, Math.PI * 2); g.stroke();
    const t = new THREE.CanvasTexture(c); t.anisotropy = MAX_ANISO; return t;
  })();
  const quartersTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = RING_PX;
    const g = c.getContext('2d'); const lw = 6, r = RING_PX / 2 - lw / 2 - 2, gap = 0.16;   // gap: separación angular entre cuartos (rad)
    g.strokeStyle = '#fff'; g.lineWidth = lw; g.shadowColor = 'rgba(190,230,255,0.9)'; g.shadowBlur = 5; g.lineCap = 'butt';
    for (let q = 0; q < 4; q++) {
      const a0 = q * Math.PI / 2 + gap / 2, a1 = (q + 1) * Math.PI / 2 - gap / 2;
      g.beginPath(); g.arc(RING_PX / 2, RING_PX / 2, r, a0, a1); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.anisotropy = MAX_ANISO; return t;
  })();
  const threadTex = (() => {   // cuerda de telaraña: línea fina con borde suave
    const c = document.createElement('canvas'); c.width = 16; c.height = 4;
    const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 16, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 16, 4);
    return new THREE.CanvasTexture(c);
  })();
  const groundMat = (map, extra = {}) => new THREE.MeshBasicMaterial(Object.assign({
    map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }, extra));
  const flat = new THREE.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2);
  const ballShadow = new THREE.Mesh(flat, groundMat(blobTex)); ballShadow.renderOrder = 2; scene.add(ballShadow);
  const ballRing = new THREE.Mesh(flat, groundMat(outerTex, { color: 0xffffff })); ballRing.renderOrder = 3; scene.add(ballRing);
  const ballQuarters = new THREE.Mesh(flat, groundMat(quartersTex, { color: 0xffffff })); ballQuarters.renderOrder = 3; scene.add(ballQuarters);
  // cuerda: dos tiras verticales cruzadas (se ve fina desde cualquier ángulo)
  const threadG = new THREE.Group(); threadG.visible = false; scene.add(threadG);
  const threadMat = new THREE.MeshBasicMaterial({ map: threadTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
  const vert = new THREE.PlaneGeometry(1, 1);
  const tA = new THREE.Mesh(vert, threadMat), tB = new THREE.Mesh(vert, threadMat); tB.rotation.y = Math.PI / 2;
  tA.renderOrder = tB.renderOrder = 3; threadG.add(tA, tB);
  const carShadowG = new THREE.Group(); scene.add(carShadowG);
  const carShadow = new THREE.Mesh(flat, groundMat(blobTex)); carShadow.renderOrder = 2; carShadowG.add(carShadow);
  const _fwdV = new THREE.Vector3();
  const BALL_R_M = ballState0.radius * UU_TO_M;
  const INNER_GAP_UU = 5;   // separación (radio) entre el aro exterior y el interior en el suelo; 1 cm literal (1 uu) se fundiría con el exterior
  const THREAD_W_UU = 1.4;  // grosor de la cuerda
  function updateShadows() {
    // --- pelota: la sombra se agranda y se aclara con la altura; el aro se achica al acercarse al suelo
    const hb_m = Math.max(ball.position.y - BALL_R_M, 0);                 // altura sobre el piso (m)
    const hUU = hb_m / UU_TO_M;
    ballShadow.position.set(ball.position.x, 0.02, ball.position.z);
    const sh = BALL_R_M * 2 * (1.25 + Math.min(hUU, 1800) / 1800 * 1.1);
    ballShadow.scale.set(sh, 1, sh);
    ballShadow.material.opacity = 0.75 * (1 - Math.min(hUU, 1800) / 1800 * 0.65);
    // aro exterior: diámetro exacto de la pelota, siempre visible
    const D = BALL_R_M * 2;
    ballRing.position.set(ball.position.x, 0.03, ball.position.z); ballRing.scale.set(D, 1, D);
    ballRing.material.opacity = 0.95;
    // aro interior (4 cuartos): en el suelo mide el del aro exterior menos INNER_GAP; se achica con la altura
    const kh = Math.min(hUU / 1800, 1);
    const innerD = (D - 2 * INNER_GAP_UU * UU_TO_M) * (1 - 0.85 * Math.pow(kh, 0.75));
    ballQuarters.position.set(ball.position.x, 0.035, ball.position.z); ballQuarters.scale.set(innerD, 1, innerD);
    ballQuarters.material.opacity = 0.95;
    // cuerda de telaraña: aparece suavemente desde 2 alturas de auto y une el centro del aro con la parte baja de la pelota
    const carH = hb.z * UU_TO_M, fade = Math.min(Math.max((hb_m - 2 * carH) / (1.5 * carH), 0), 1);
    const len = Math.max(ball.position.y - BALL_R_M, 0.001);
    threadG.visible = fade > 0.001 && ball.visible;
    if (threadG.visible) {
      threadG.position.set(ball.position.x, len / 2, ball.position.z);
      threadG.scale.set(THREAD_W_UU * UU_TO_M, len, THREAD_W_UU * UU_TO_M);
      threadMat.opacity = 0.7 * fade * fade * (3 - 2 * fade);
    }
    ballRing.visible = ballQuarters.visible = ball.visible;
    // --- auto: elipse orientada con el rumbo, más suave y grande cuanto más alto
    const hc = Math.max(carMesh.position.y, 0);
    const k = Math.min(hc / 15, 1);                                       // 0..1 hasta ~15 m de altura
    _fwdV.set(1, 0, 0).applyQuaternion(carMesh.quaternion);
    carShadowG.rotation.y = Math.atan2(-_fwdV.z, _fwdV.x);
    carShadowG.position.set(carMesh.position.x, 0.02, carMesh.position.z);
    const cL = hb.x * UU_TO_M * (1.3 + k * 0.6), cW = hb.y * UU_TO_M * (1.35 + k * 0.6);
    carShadow.scale.set(cL, 1, cW);
    carShadow.material.opacity = 0.7 * (1 - k * 0.8);
  }

  return { updateShadows };
}
