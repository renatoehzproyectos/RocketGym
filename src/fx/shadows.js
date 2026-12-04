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
  const ringTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 9; g.shadowColor = 'rgba(160,220,255,0.9)'; g.shadowBlur = 10;
    g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.stroke();
    const t = new THREE.CanvasTexture(c); t.anisotropy = MAX_ANISO; return t;
  })();
  const groundMat = (map, extra = {}) => new THREE.MeshBasicMaterial(Object.assign({
    map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }, extra));
  const flat = new THREE.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2);
  const ballShadow = new THREE.Mesh(flat, groundMat(blobTex)); ballShadow.renderOrder = 2; scene.add(ballShadow);
  const ballRing = new THREE.Mesh(flat, groundMat(ringTex, { color: 0xffffff })); ballRing.renderOrder = 3; scene.add(ballRing);
  const carShadowG = new THREE.Group(); scene.add(carShadowG);
  const carShadow = new THREE.Mesh(flat, groundMat(blobTex)); carShadow.renderOrder = 2; carShadowG.add(carShadow);
  const _fwdV = new THREE.Vector3();
  const BALL_R_M = ballState0.radius * UU_TO_M;
  function updateShadows() {
    // --- pelota: la sombra se agranda y se aclara con la altura; el aro se achica al acercarse al suelo
    const hb_m = Math.max(ball.position.y - BALL_R_M, 0);                 // altura sobre el piso (m)
    const hUU = hb_m / UU_TO_M;
    ballShadow.position.set(ball.position.x, 0.02, ball.position.z);
    const sh = BALL_R_M * 2 * (1.25 + Math.min(hUU, 1800) / 1800 * 1.1);
    ballShadow.scale.set(sh, 1, sh);
    ballShadow.material.opacity = 0.75 * (1 - Math.min(hUU, 1800) / 1800 * 0.65);
    ballRing.position.set(ball.position.x, 0.03, ball.position.z);
    const rr = BALL_R_M * 2 * (1.05 + Math.min(hUU, 1800) / 1800 * 3.4);  // diámetro del aro
    ballRing.scale.set(rr, 1, rr);
    ballRing.material.opacity = Math.min(1, hUU / 90) * 0.9;              // desaparece cuando la pelota toca el piso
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
