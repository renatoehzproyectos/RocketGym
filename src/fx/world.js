// Efectos del mundo: glow de los 34 pads de boost (layout oficial; el pad lo dibuja el mapa), orbe de lava y brillo blanco de reaparición del boost grande, explosión de gol y onda de choque.
import * as THREE from 'three';
import { UU_TO_M } from '../config.js';

export function createWorldFx({ scene, ball, carMesh, boostFx, ballOccluderRadius = 0 }) {
  // ===== RL fidelity: pads de boost (34, layout oficial), llama de boost, explosión de gol =====
  const addTex = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; };
  const glowT = addTex(g => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
  const addMat = (map, color, op) => new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false });

  // Textura de lava (sin costuras): corteza oscura con vetas rojas/naranjas/amarillas. Se desplaza para que "fluya".
  const lavaT = (() => {
    const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), img = g.createImageData(W, H), d = img.data, TAU = Math.PI * 2;
    const oct = [[2, 1, 0.0, 1.0, 0.55], [3, 2, 1.7, 2.3, 0.3], [5, 3, 4.1, 0.6, 0.18], [8, 5, 2.9, 5.2, 0.1]];   // [fx, fy, fase1, fase2, amp]
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let n = 0;
      for (const [fx, fy, p1, p2, amp] of oct) n += amp * Math.sin(TAU * fx * x / W + p1 + 1.6 * Math.sin(TAU * fy * y / H + p2));
      const v = Math.pow(1 - Math.min(1, Math.abs(n) * 1.15), 2.2);          // 1 = veta caliente, 0 = corteza
      const r = 40 + 215 * Math.min(1, v * 1.5), gg = 4 + 215 * Math.max(0, v * 1.25 - 0.1), bb = 120 * Math.max(0, v * 1.6 - 0.9);
      const i = (y * W + x) * 4; d[i] = r; d[i + 1] = gg; d[i + 2] = bb; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  })();
  const BIG_RESPAWN = 10, SMALL_RESPAWN = 4;
  // La pelota se dibuja en el canvas del mapa (debajo del canvas del juego), así que el orbe/glow de los pads se veían a través de ella.
  // Esfera invisible que solo escribe profundidad en el canvas del juego: tapa lo que queda detrás de la pelota (pads, auto, sombras).
  let ballOcc = null;
  if (ballOccluderRadius > 0) {
    ballOcc = new THREE.Mesh(new THREE.SphereGeometry(ballOccluderRadius, 24, 16), new THREE.MeshBasicMaterial({ colorWrite: false }));
    ballOcc.renderOrder = -10; ballOcc.frustumCulled = false; scene.add(ballOcc);
  }
  // Audio de pads: RLAudio.pad(grande, distUU a tu auto; 0 = lo tomaste tú) y RLAudio.padBack al reaparecer un pad grande cerca.
  const distToMe = (p) => { const dx = carMesh.position.x - p.g.position.x, dz = carMesh.position.z - p.g.position.z; return Math.hypot(dx, dz) / UU_TO_M; };
  const padSound = (p, c) => { if (window.RLAudio) window.RLAudio.pad(p.big, c === carMesh ? 0 : Math.max(1, distToMe(p))); };
  const padBackSound = (p) => { if (window.RLAudio) window.RLAudio.padBack(p.big, distToMe(p)); };
  const PADS = [];
  function addPad(x, y, big) {
    const R = (big ? 150 : 92) * UU_TO_M, col = big ? 0xff7a14 : 0xffb43a;
    const g = new THREE.Group(); g.position.set(x * UU_TO_M, 0.05, -y * UU_TO_M);
    // Glow suave sobre el suelo (el pad en sí ya lo dibuja el mapa).
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(3.2 * R, 3.2 * R), addMat(glowT, col, 0.4)); gl.rotation.x = -Math.PI / 2; gl.position.y = 0.01; gl.renderOrder = 4; g.add(gl);
    let orb = null, halo = null, wgl = null, wsp = null;
    if (big) {
      // Orbe de lava (opaco, con textura animada) + halo naranja.
      orb = new THREE.Mesh(new THREE.SphereGeometry(0.75, 24, 16), new THREE.MeshBasicMaterial({ map: lavaT })); orb.renderOrder = 5; g.add(orb);
      halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: 0xff6a10, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })); halo.scale.set(5.2, 5.2, 1); g.add(halo);
      // Brillo blanco de reaparición: crece desde que se toma hasta que está por volver.
      wgl = new THREE.Mesh(new THREE.PlaneGeometry(3.4 * R, 3.4 * R), addMat(glowT, 0xffffff, 0)); wgl.rotation.x = -Math.PI / 2; wgl.position.y = 0.02; wgl.renderOrder = 6; g.add(wgl);
      wsp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); wsp.position.y = 1.6; wsp.visible = false; g.add(wsp);
    } else {
      orb = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 6), new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })); g.add(orb);
    }
    scene.add(g); PADS.push({ g, gl, orb, halo, wgl, wsp, big, wasOn: true, pop: 0, R: big ? 208 * UU_TO_M : 144 * UU_TO_M, t: 0, ph: Math.random() * 6 });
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
    if (ballOcc) { ballOcc.position.copy(ball.position); ballOcc.visible = ball.visible; }
    const t = now / 1000, cars = [carMesh, window.RS && window.RS.carMesh2].filter(Boolean);
    lavaT.offset.x = (t * 0.035) % 1; lavaT.offset.y = Math.sin(t * 0.4) * 0.03;
    for (const p of PADS) {
      if (p.t > 0) { p.t -= dt; if (p.t <= 0) p.t = 0; }
      else for (const c of cars) { const dx = c.position.x - p.g.position.x, dz = c.position.z - p.g.position.z;
        if (c.position.y < 3.3 && dx * dx + dz * dz < p.R * p.R) { p.t = p.big ? BIG_RESPAWN : SMALL_RESPAWN; padSound(p, c); break; } }
      const on = p.t === 0, k = on ? 1 : 0.12, fade = Math.min(dt * 10, 1);
      if (on && !p.wasOn) { p.pop = 1; padBackSound(p); }                                  // acaba de reaparecer: destello + orbe que "salta"
      p.wasOn = on; if (p.pop > 0) p.pop = Math.max(0, p.pop - dt * 2.2);
      p.gl.material.opacity += ((0.4 + Math.sin(t * 2 + p.ph) * 0.06) * k - p.gl.material.opacity) * fade;
      if (p.orb) {
        p.orb.visible = on; p.orb.rotation.y = t * (p.big ? 0.9 : 1.6) + p.ph; p.orb.position.y = (p.big ? 1.6 : 0.8) + Math.sin(t * 2.2 + p.ph) * (p.big ? 0.18 : 0.08);
        if (p.big) { p.orb.scale.setScalar((1 + Math.sin(t * 4 + p.ph) * 0.05) * (1 + p.pop * 0.35)); p.orb.material.color.setScalar(0.9 + Math.sin(t * 3 + p.ph) * 0.1); }
      }
      if (p.halo) { p.halo.visible = on; p.halo.position.y = p.orb.position.y; p.halo.material.opacity = 0.6 + Math.sin(t * 3 + p.ph) * 0.15 + p.pop * 0.4; }
      if (p.wgl) {
        // Brillo blanco de reaparición (solo boost grande): q = 0 al tomarlo → 1 justo antes de volver.
        const q = on ? 1 : 1 - p.t / BIG_RESPAWN, pulse = 0.85 + 0.15 * Math.sin(t * (5 + q * 12) + p.ph);
        const tgt = on ? 0 : Math.pow(q, 1.6) * pulse;
        p.wgl.material.opacity += (tgt * 0.75 - p.wgl.material.opacity) * Math.min(dt * (on ? 14 : 8), 1);
        const so = p.wsp.material.opacity + (tgt * 0.9 - p.wsp.material.opacity) * Math.min(dt * (on ? 14 : 8), 1);
        p.wsp.material.opacity = so; p.wsp.visible = so > 0.01; p.wsp.scale.setScalar(1.2 + q * 3.4 + p.pop * 2);
      }
    }
    boostFx.updateFlame();
    for (const p of gparts) { if (p.life <= 0) continue; p.life -= dt; if (p.life <= 0) { p.sp.visible = false; continue; }
      p.v.y -= 14 * dt; p.sp.position.addScaledVector(p.v, dt); p.sp.scale.setScalar(0.5 + p.life * 0.8); p.sp.material.opacity = Math.min(1, p.life); }
    if (gwaveT > 0) { gwaveT -= dt * 1.6; if (gwaveT <= 0) gwave.visible = false; else { gwave.scale.setScalar(4 + (1 - gwaveT) * 60); gwave.material.opacity = gwaveT * 0.8; } }
  }

  return { goalExplode, updateWorldFx };
}
