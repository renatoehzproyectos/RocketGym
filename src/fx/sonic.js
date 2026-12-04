// Estela supersónica (azul) al alcanzar la velocidad máxima.
import * as THREE from 'three';
import { UU_TO_M } from '../config.js';

export function createSonicFx({ scene, hb, carMesh, trailTex }) {
  const _bwd = new THREE.Vector3(), _side = new THREE.Vector3(), _tmpC = new THREE.Color();
  // ---------- Estela supersónica (estilo Rocket League al alcanzar vel. máx.) ----------
  const sonicFx = new THREE.Group();
  sonicFx.position.set(-hb.x * 0.5 * UU_TO_M, -hb.z * 0.1 * UU_TO_M, 0);
  carMesh.add(sonicFx);
  const sonicTex = trailTex;
  const SONIC_N = 120, SONIC_LIFE = 0.35, SONIC_RATE = 320;
  const SONIC_SIZE0 = 12 * UU_TO_M, SONIC_SIZE1 = 70 * UU_TO_M;
  const cSonicY = new THREE.Color(0xb8f0ff), cSonicM = new THREE.Color(0x40c8ff), cSonicO = new THREE.Color(0x2080ff);
  const sonicTrail = [];
  for (let i = 0; i < SONIC_N; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sonicTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0,
    }));
    sp.visible = false; scene.add(sp);
    sonicTrail.push({ sp, age: SONIC_LIFE, vx: 0, vy: 0, vz: 0, rot: 0 });
  }
  let sonicIdx = 0, sonicSpawnAcc = 0, sonicSide = 1, sonicHavePrev = false;
  const _sonicPrev = new THREE.Vector3(), _sonicCur = new THREE.Vector3();
  function updateSonicFx(active, dt) {
    sonicFx.updateWorldMatrix(true, false);
    sonicFx.getWorldPosition(_sonicCur);
    if (active) {
      _bwd.set(-1, 0, 0).transformDirection(carMesh.matrixWorld);
      _side.set(0, 0, 1).transformDirection(carMesh.matrixWorld);
      if (!sonicHavePrev) _sonicPrev.copy(_sonicCur);
      sonicSpawnAcc += SONIC_RATE * dt;
      const n = Math.min(Math.floor(sonicSpawnAcc), 12);
      sonicSpawnAcc -= Math.floor(sonicSpawnAcc);
      for (let k = 0; k < n; k++) {
        const p = sonicTrail[sonicIdx++ % SONIC_N];
        const f = (k + 0.5) / n;
        sonicSide = -sonicSide;
        p.sp.position.lerpVectors(_sonicPrev, _sonicCur, f).addScaledVector(_side, sonicSide * hb.y * 0.12 * UU_TO_M);
        p.sp.position.x += (Math.random() - 0.5) * 0.06;
        p.sp.position.y += (Math.random() - 0.5) * 0.06;
        p.sp.position.z += (Math.random() - 0.5) * 0.06;
        const sp = 1.5 + Math.random() * 2.5;
        p.vx = _bwd.x * sp + (Math.random() - 0.5) * 0.8;
        p.vy = _bwd.y * sp + (Math.random() - 0.3) * 0.8;
        p.vz = _bwd.z * sp + (Math.random() - 0.5) * 0.8;
        p.rot = Math.random() * 6.28;
        p.age = f * dt; p.sp.visible = true;
      }
    } else sonicSpawnAcc = 0;
    sonicHavePrev = active;
    _sonicPrev.copy(_sonicCur);
    for (const p of sonicTrail) {
      if (p.age >= SONIC_LIFE) continue;
      p.age += dt;
      if (p.age >= SONIC_LIFE) { p.sp.visible = false; continue; }
      const t = p.age / SONIC_LIFE;
      p.sp.position.x += p.vx * dt; p.sp.position.y += p.vy * dt; p.sp.position.z += p.vz * dt;
      p.vx *= 1 - dt * 4; p.vy *= 1 - dt * 4; p.vz *= 1 - dt * 4;
      p.sp.scale.setScalar(SONIC_SIZE0 + (SONIC_SIZE1 - SONIC_SIZE0) * Math.pow(t, 0.5));
      if (t < 0.35) _tmpC.copy(cSonicY).lerp(cSonicM, t / 0.35); else _tmpC.copy(cSonicM).lerp(cSonicO, (t - 0.35) / 0.65);
      p.sp.material.color.copy(_tmpC);
      p.sp.material.rotation = p.rot + t * 2.0;
      p.sp.material.opacity = 0.65 * Math.min(t * 14, 1) * Math.pow(1 - t, 0.85);
    }
  }

  return { updateSonicFx };
}
