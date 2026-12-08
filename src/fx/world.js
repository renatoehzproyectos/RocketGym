// Efectos del mundo: llama de boost, explosión de gol y onda de choque. (Sin efectos de boost pads.)
import * as THREE from 'three';

export function createWorldFx({ scene, ball, carMesh, boostFx, ballOccluderRadius = 0 }) {
  const addTex = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; };
  const glowT = addTex(g => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
  
  // La pelota se dibuja en el canvas del mapa (debajo del canvas del juego), así que el orbe/glow de los pads se veían a través de ella.
  // Esfera invisible que solo escribe profundidad en el canvas del juego: tapa lo que queda detrás de la pelota (pads, auto, sombras).
  let ballOcc = null;
  if (ballOccluderRadius > 0) {
    ballOcc = new THREE.Mesh(new THREE.SphereGeometry(ballOccluderRadius, 24, 16), new THREE.MeshBasicMaterial({ colorWrite: false }));
    ballOcc.renderOrder = -10; ballOcc.frustumCulled = false; scene.add(ballOcc);
  }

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
        boostFx.updateFlame();
    for (const p of gparts) { if (p.life <= 0) continue; p.life -= dt; if (p.life <= 0) { p.sp.visible = false; continue; }
      p.v.y -= 14 * dt; p.sp.position.addScaledVector(p.v, dt); p.sp.scale.setScalar(0.5 + p.life * 0.8); p.sp.material.opacity = Math.min(1, p.life); }
    if (gwaveT > 0) { gwaveT -= dt * 1.6; if (gwaveT <= 0) gwave.visible = false; else { gwave.scale.setScalar(4 + (1 - gwaveT) * 60); gwave.material.opacity = gwaveT * 0.8; } }
  }

  return { goalExplode, updateWorldFx };
}
