// Efectos del mundo: 34 pads de boost (layout oficial), explosión de gol y onda de choque.
import * as THREE from 'three';
import { UU_TO_M } from '../config.js';

export function createWorldFx({ scene, ball, carMesh, boostFx }) {
  // ===== RL fidelity: pads de boost (34, layout oficial), llama de boost, explosión de gol =====
  const addTex = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; };
  const glowT = addTex(g => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
  const hexT = addTex(g => { const hx = (r) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i; g[i ? 'lineTo' : 'moveTo'](64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } g.closePath(); };
    hx(58); g.fillStyle = 'rgba(255,255,255,.22)'; g.fill(); g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke(); hx(36); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.7)'; g.stroke(); });
  const addMat = (map, color, op) => new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false });
  const PADS = [];
  function addPad(x, y, big) {
    const R = (big ? 150 : 92) * UU_TO_M, col = big ? 0xff9a1a : 0xffc24a;
    const g = new THREE.Group(); g.position.set(x * UU_TO_M, 0.05, -y * UU_TO_M);
    const hex = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, 2 * R), addMat(hexT, col, 0.9)); hex.rotation.x = -Math.PI / 2; hex.renderOrder = 4; g.add(hex);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(3 * R, 3 * R), addMat(glowT, col, 0.45)); gl.rotation.x = -Math.PI / 2; gl.position.y = 0.01; gl.renderOrder = 4; g.add(gl);
    let orb = null, halo = null;
    if (big) {
      orb = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })); g.add(orb);
      halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: 0xff9a1a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })); halo.scale.set(5.2, 5.2, 1); g.add(halo);
    } else {
      orb = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 6), new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })); g.add(orb);
    }
    scene.add(g); PADS.push({ g, hex, gl, orb, halo, big, R: big ? 208 * UU_TO_M : 144 * UU_TO_M, t: 0, ph: Math.random() * 6 });
  }
  [[-3072,-4096],[3072,-4096],[-3584,0],[3584,0],[-3072,4096],[3072,4096]].forEach(([x, y]) => addPad(x, y, true));
  [[0,-4240],[-1792,-4184],[1792,-4184],[-940,-3308],[940,-3308],[0,-2816],[-3584,-2484],[3584,-2484],[-1788,-2300],[1788,-2300],[-2048,-1036],[0,-1024],[2048,-1036],[-1024,0],[1024,0],[-2048,1036],[0,1024],[2048,1036],[-1788,2300],[1788,2300],[-3584,2484],[3584,2484],[0,2816],[-940,3308],[940,3308],[-1792,4184],[1792,4184],[0,4240]].forEach(([x, y]) => addPad(x, y, false));


  // Explosión de gol: chispas + onda de choque con el color del equipo que anotó.
  const GN = 120, gparts = [];
  for (let i = 0; i < GN; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); sp.visible = false; scene.add(sp); gparts.push({ sp, v: new THREE.Vector3(), life: 0 }); }
  const gwave = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); gwave.visible = false; scene.add(gwave);
  let gwaveT = 0;
  function goalExplode(blue) {
    const col = new THREE.Color(blue ? 0x2a8bff : 0xff8a1f);
    gparts.forEach(p => { p.sp.position.copy(ball.position); p.v.set(Math.random() - .5, Math.random() * .8, Math.random() - .5).normalize().multiplyScalar(12 + Math.random() * 38);
      p.life = 1.2 + Math.random() * .8; p.sp.material.color.copy(col).lerp(new THREE.Color(0xffffff), Math.random() * .4); p.sp.visible = true; });
    gwave.position.copy(ball.position); gwave.material.color.copy(col); gwaveT = 1; gwave.visible = true;
    const f = document.getElementById('rl-flash'); if (f) { f.style.setProperty('--fc', blue ? '42,139,255' : '255,138,31'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
  }
  function updateWorldFx(dt, now) {
    const t = now / 1000, cars = [carMesh, window.RS && window.RS.carMesh2].filter(Boolean);
    for (const p of PADS) {
      if (p.t > 0) { p.t -= dt; if (p.t <= 0) p.t = 0; }
      else for (const c of cars) { const dx = c.position.x - p.g.position.x, dz = c.position.z - p.g.position.z;
        if (c.position.y < 3.3 && dx * dx + dz * dz < p.R * p.R) { p.t = p.big ? 10 : 4; break; } }
      const on = p.t === 0, k = on ? 1 : 0.22;
      p.hex.material.opacity += (0.9 * k - p.hex.material.opacity) * Math.min(dt * 10, 1);
      p.gl.material.opacity += (0.45 * k - p.gl.material.opacity) * Math.min(dt * 10, 1);
      if (p.orb) { p.orb.visible = on; p.orb.rotation.y = t * 1.6 + p.ph; p.orb.position.y = (p.big ? 1.6 : 0.8) + Math.sin(t * 2.2 + p.ph) * (p.big ? 0.18 : 0.08); if (p.big) p.orb.scale.setScalar(1 + Math.sin(t * 4 + p.ph) * 0.06); }
      if (p.halo) { p.halo.visible = on; p.halo.position.y = p.orb.position.y; p.halo.material.opacity = 0.65 + Math.sin(t * 3 + p.ph) * 0.15; }
    }
    boostFx.updateFlame();
    for (const p of gparts) { if (p.life <= 0) continue; p.life -= dt; if (p.life <= 0) { p.sp.visible = false; continue; }
      p.v.y -= 14 * dt; p.sp.position.addScaledVector(p.v, dt); p.sp.scale.setScalar(0.5 + p.life * 0.8); p.sp.material.opacity = Math.min(1, p.life); }
    if (gwaveT > 0) { gwaveT -= dt * 1.6; if (gwaveT <= 0) gwave.visible = false; else { gwave.scale.setScalar(4 + (1 - gwaveT) * 60); gwave.material.opacity = gwaveT * 0.8; } }
  }

  return { goalExplode, updateWorldFx };
}
