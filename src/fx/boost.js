// Boost: ancla del escape, luz, llama (dos conos aditivos) y estela de sprites dorados.
// La estela se arma por código (cientos de sprites que se quedan en el aire y forman un anillo de fuego al girar).
import * as THREE from 'three';
import { UU_TO_M } from '../config.js';

export function createBoostFx({ scene, hb, carMesh }) {
  const boostFx = new THREE.Group();            // ancla del escape (se mueve con el auto)
  boostFx.position.set(-hb.x * 0.5 * UU_TO_M, -hb.z * 0.1 * UU_TO_M, 0);
  carMesh.add(boostFx);
  const boostLight = new THREE.PointLight(0xffb020, 0, 14, 1.6);
  carMesh.add(boostLight);
  let boostLevel = 0;

  // Llama de boost: dos conos aditivos (naranja + núcleo amarillo) que parpadean detrás del escape.
  const flame = new THREE.Group(); boostFx.add(flame);
  [[0xff6a10, 0.6, 1], [0xffe08a, 0.95, 0.5]].forEach(([c, o, k]) => {
    const geo = new THREE.ConeGeometry(1, 1, 14, 1, true); geo.translate(0, 0.5, 0); geo.rotateZ(Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.userData.k = k; flame.add(m);
  });

  const trailTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0.00, 'rgba(255,255,255,1)');
    gr.addColorStop(0.30, 'rgba(255,255,255,0.9)');
    gr.addColorStop(0.65, 'rgba(255,255,255,0.28)');
    gr.addColorStop(1.00, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const TRAIL_N = 150, TRAIL_LIFE = 0.5, TRAIL_RATE = 260;   // partículas, segundos de vida, por segundo
  const SIZE0 = 22 * UU_TO_M, SIZE1 = 105 * UU_TO_M;           // crecen de ~22uu a ~135uu
  const cYoung = new THREE.Color(0xffe27a), cMid = new THREE.Color(0xffae00), cOld = new THREE.Color(0xff5a00);
  const trail = [];
  for (let i = 0; i < TRAIL_N; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: trailTex, blending: THREE.NormalBlending, depthWrite: false, transparent: true, opacity: 0,
    }));
    sp.visible = false; scene.add(sp);
    trail.push({ sp, age: TRAIL_LIFE, vx: 0, vy: 0, vz: 0, rot: 0 });
  }
  let trailIdx = 0, spawnAcc = 0, side = 1, havePrev = false;
  const _prevP = new THREE.Vector3(), _curP = new THREE.Vector3(), _bwd = new THREE.Vector3(), _side = new THREE.Vector3();
  const _tmpC = new THREE.Color();
  function updateBoostFx(active, dt) {
    boostLevel += ((active ? 1 : 0) - boostLevel) * Math.min(dt * 14, 1);
    boostLight.intensity = boostLevel * 3;
    boostFx.updateWorldMatrix(true, false);
    boostFx.getWorldPosition(_curP);
    if (active) {
      // dirección "hacia atrás" y lateral del auto, en el mundo
      _bwd.set(-1, 0, 0).transformDirection(carMesh.matrixWorld);
      _side.set(0, 0, 1).transformDirection(carMesh.matrixWorld);
      if (!havePrev) _prevP.copy(_curP);
      spawnAcc += TRAIL_RATE * dt;
      const n = Math.min(Math.floor(spawnAcc), 10);
      spawnAcc -= Math.floor(spawnAcc);
      for (let k = 0; k < n; k++) {
        const p = trail[trailIdx++ % TRAIL_N];
        const f = (k + 0.5) / n;                                  // reparte las partículas entre el cuadro anterior y este
        side = -side;
        p.sp.position.lerpVectors(_prevP, _curP, f).addScaledVector(_side, side * hb.y * 0.16 * UU_TO_M);
        p.sp.position.x += (Math.random() - 0.5) * 0.12; p.sp.position.y += (Math.random() - 0.5) * 0.12;
        p.sp.position.z += (Math.random() - 0.5) * 0.12;
        const sp = 2 + Math.random() * 3;                         // salen hacia atrás con algo de dispersión
        p.vx = _bwd.x * sp + (Math.random() - 0.5) * 1.5;
        p.vy = _bwd.y * sp + (Math.random() - 0.3) * 1.5;
        p.vz = _bwd.z * sp + (Math.random() - 0.5) * 1.5;
        p.rot = Math.random() * 6.28;
        p.age = f * dt; p.sp.visible = true;
      }
    } else spawnAcc = 0;
    havePrev = active;
    _prevP.copy(_curP);
    for (const p of trail) {
      if (p.age >= TRAIL_LIFE) continue;
      p.age += dt;
      if (p.age >= TRAIL_LIFE) { p.sp.visible = false; continue; }
      const t = p.age / TRAIL_LIFE;                               // 0 = recién nacida, 1 = se apaga
      p.sp.position.x += p.vx * dt; p.sp.position.y += p.vy * dt; p.sp.position.z += p.vz * dt;
      p.vx *= 1 - dt * 3; p.vy *= 1 - dt * 3; p.vz *= 1 - dt * 3;
      p.sp.scale.setScalar(SIZE0 + (SIZE1 - SIZE0) * Math.pow(t, 0.6));
      if (t < 0.4) _tmpC.copy(cYoung).lerp(cMid, t / 0.4); else _tmpC.copy(cMid).lerp(cOld, (t - 0.4) / 0.6);
      p.sp.material.color.copy(_tmpC);
      p.sp.material.rotation = p.rot + t * 1.5;
      p.sp.material.opacity = 0.5 * Math.min(t * 12, 1) * Math.pow(1 - t, 0.9);
    }
  }

  /** Llama detrás del escape; se llama una vez por frame (antes se hacía dentro de updateWorldFx). */
  function updateFlame() {
    flame.visible = boostLevel > 0.03;
    if (flame.visible) flame.children.forEach(m => { const L = boostLevel * (2.3 + Math.random() * 0.7) * m.userData.k, W = boostLevel * 0.5 * (0.9 + Math.random() * 0.2) * m.userData.k; m.scale.set(L, W, W); });
  }

  return { updateBoostFx, updateFlame, trailTex, boostFx, getLevel: () => boostLevel };
}
