// Chispas de golpe (pelota/pared), estallido de fuego en golpes fuertes y chispas de salto.
// checkHits() detecta impactos con heurística de cambio brusco de velocidad (solo visual/sonido).
import * as THREE from 'three';
import { UU_TO_M, FIELD_HALF_X, FIELD_HALF_Y, query } from '../config.js';
import { rsToThreeInto } from '../core/coords.js';

export function createSparks({ Module, scene, hb, ballState0, state }) {
  const bp3 = { x: 0, y: 0, z: 0 };
  const BALL_RADIUS_UU = ballState0.radius || 91.25;
  const CAR_HIT_RADIUS_UU = Math.max(hb.x, hb.y) * 0.55; // approx outer radius of hitbox
  const SPARK_POOL = 8;
  const sparkTex = new THREE.TextureLoader().load('assets/spark.webp');
  sparkTex.encoding = THREE.sRGBEncoding;
  const sparkMat = new THREE.SpriteMaterial({
    map: sparkTex,
    color: 0xffffff,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const sparks = [];
  for (let i = 0; i < SPARK_POOL; i++) {
    const s = new THREE.Sprite(sparkMat.clone());
    s.visible = false;
    s.scale.set(0.01, 0.01, 1);
    scene.add(s);
    sparks.push({
      sprite: s,
      life: 0,
      maxLife: 0.42,
      baseScale: 5.0,
      rotSpeed: 0,
    });
  }
  // Estallido de fuego en golpes fuertes: cuadros recortados de la hoja de sprites (fila amarilla/naranja).
  const FX_COLS = 26, FX_W = 578, FX_H = 292, FX_CELL = FX_W / FX_COLS, FX_Y0 = 47, FX_HH = 28, FX_FRAMES = 17;
  const bursts = [];
  for (let i = 0; i < 4; i++) {
    const t = new THREE.TextureLoader().load('assets/fx_sheet.png'); t.encoding = THREE.sRGBEncoding;
    t.repeat.set(FX_CELL / FX_W, FX_HH / FX_H);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 1 }));
    sp.visible = false; scene.add(sp);
    bursts.push({ sp, t, life: 0, max: 0.5, size: 4 });
  }
  let burstIdx = 0;
  function spawnBurst(x, y, z, intensity) {
    const b = bursts[burstIdx++ % bursts.length];
    rsToThreeInto(x, y, z, bp3);
    b.sp.position.set(bp3.x, bp3.y, bp3.z);
    b.size = 1.8 + intensity * 2.0; b.life = b.max; b.sp.visible = true;
  }
  function updateBursts(dt) {
    for (const b of bursts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) { b.sp.visible = false; continue; }
      const f = Math.min(FX_FRAMES - 1, Math.floor((1 - b.life / b.max) * FX_FRAMES));
      b.t.offset.set(f * FX_CELL / FX_W, 1 - (FX_Y0 + FX_HH) / FX_H);
      b.sp.scale.set(b.size * (FX_CELL / FX_HH), b.size, 1);
      b.sp.material.opacity = 0.85 * Math.min(1, b.life / b.max * 2.2);
    }
  }
  if (query.get('dbgsparks')) setInterval(() => spawnSpark(0, 0, 150, 1), 1200);
  // Strong flash light for heavy bloom-like overexposure
  const sparkLight = new THREE.PointLight(0xffeebb, 0, 28, 1.4);
  scene.add(sparkLight);
  let sparkLightLife = 0;

  // Hit detection state (UU space)
  let prevBallVel = { x: 0, y: 0, z: 0 };
  let prevCarVel = { x: 0, y: 0, z: 0 };
  let hitCooldown = 0; // seconds

  function spawnSpark(x, y, z, intensity = 1) {
    // Find free or oldest spark
    let best = sparks[0];
    for (const sp of sparks) {
      if (sp.life <= 0) { best = sp; break; }
      if (sp.life < best.life) best = sp;
    }
    const sp = best;
    rsToThreeInto(x, y, z, bp3); // reuse bp3 temp
    sp.sprite.position.set(bp3.x, bp3.y, bp3.z);
    sp.life = sp.maxLife;
    // Doubled size + extra intensity for strong bloom
    sp.baseScale = 0.9 + intensity * 1.5;
    sp.rotSpeed = (Math.random() - 0.5) * 12;
    sp.sprite.material.opacity = 1;
    sp.sprite.material.color.setHex(intensity > 0.7 ? 0xffffff : 0xfff0c0);
    sp.sprite.visible = true;
    sp.sprite.scale.set(sp.baseScale * 0.5, sp.baseScale * 0.5, 1);
    // Very strong flash light for heavy bloom overbright
    sparkLight.position.copy(sp.sprite.position);
    sparkLight.intensity = 1.2 + intensity * 3;
    sparkLight.distance = 14;
    sparkLightLife = 0.32;
  }

  function updateSparks(dt) {
    hitCooldown = Math.max(0, hitCooldown - dt);
    updateBursts(dt);
    sparkLightLife = Math.max(0, sparkLightLife - dt);
    if (sparkLightLife <= 0) sparkLight.intensity = 0;
    else sparkLight.intensity *= Math.max(0, 1 - dt * 6);

    for (const sp of sparks) {
      if (sp.life <= 0) {
        if (sp.sprite.visible) sp.sprite.visible = false;
        continue;
      }
      sp.life -= dt;
      const t = 1 - Math.max(sp.life, 0) / sp.maxLife; // 0→1
      // Longer bright hold then fade (stronger bloom feel)
      const fade = t < 0.18 ? 1 : Math.pow(1 - (t - 0.18) / 0.82, 1.4);
      sp.sprite.material.opacity = fade;
      const sc = sp.baseScale * (0.55 + t * 1.2);
      sp.sprite.scale.set(sc, sc, 1);
      sp.sprite.material.rotation += sp.rotSpeed * dt;
      if (sp.life <= 0) sp.sprite.visible = false;
    }
  }

  // Chispas de salto: las mismas chispas del golpe a la pelota (spawnSpark), pero bajo el auto.
  // Dos destellos, uno por eje, asomando por los costados de la carrocería. rot = 9 floats (fila 0 frente, 3 derecha, 6 arriba).
  function spawnJumpSparks(x, y, z, rot) {
    const fx = rot[0], fy = rot[1], fz = rot[2];
    const rx = rot[3], ry = rot[4], rz = rot[5];
    const ux = rot[6], uy = rot[7], uz = rot[8];
    const drop = hb.z * 0.5 - 4;            // hasta la base del auto
    const ax = hb.x * 0.28, side = hb.y * 0.42;
    const bx = x - ux * drop, by = y - uy * drop, bz = z - uz * drop;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      spawnSpark(
        bx + fx * ax * s + rx * side * s,
        by + fy * ax * s + ry * side * s,
        Math.max(bz + fz * ax * s + rz * side * s, 26),   // no hundir el sprite en el piso
        0.5
      );
    }
  }
  // Solo si el salto "pega": no si ya gastó el doble salto / flip.
  function jumpSparksFor(id, pos, rot) {
    try {
      const cs = Module.getCarState(id);
      if (!cs || cs.hasDoubleJumped || cs.hasFlipped) return;
      spawnJumpSparks(pos.x, pos.y, pos.z, rot);
    } catch (e) { /* sin chispas, nada grave */ }
  }

  // ---------- Contención: tapa los huecos de la colisión del .wasm ----------
  // El módulo deja la zona del arco (x entre ~-800 y 800) como un hueco de TODA la altura en la pared de fondo
  // y no hay piso detrás: un auto podía salir del mapa y caer al vacío. El .wasm no se puede modificar, así que
  // aquí se aplica el volumen legal real de la cancha: octágono + techo + piso + caja del arco

  function checkHits() {
    const bx = state.curr.ballPos.x, by = state.curr.ballPos.y, bz = state.curr.ballPos.z;
    const cx = state.curr.carPos.x, cy = state.curr.carPos.y, cz = state.curr.carPos.z;
    const dx = bx - cx, dy = by - cy, dz = bz - cz;
    const dist = Math.hypot(dx, dy, dz);
    const contactDist = BALL_RADIUS_UU + CAR_HIT_RADIUS_UU;

    // --- car ↔ ball ---
    // Relative velocity + sudden change while close = impact (thresholds relaxed for reliable sparks)
    const rvx = state.curr.ballVel.x - state.curr.carVel.x;
    const rvy = state.curr.ballVel.y - state.curr.carVel.y;
    const rvz = state.curr.ballVel.z - state.curr.carVel.z;
    const relSpeed = Math.hypot(rvx, rvy, rvz);
    const prevRvx = prevBallVel.x - prevCarVel.x;
    const prevRvy = prevBallVel.y - prevCarVel.y;
    const prevRvz = prevBallVel.z - prevCarVel.z;
    const prevRel = Math.hypot(prevRvx, prevRvy, prevRvz);
    const velDelta = Math.abs(relSpeed - prevRel);
    const carSpeed = Math.hypot(state.curr.carVel.x, state.curr.carVel.y, state.curr.carVel.z);
    const ballSpeed = Math.hypot(state.curr.ballVel.x, state.curr.ballVel.y, state.curr.ballVel.z);

    // Golpe real = la pelota cambia de velocidad de golpe mientras está tocando el auto.
    // (Antes bastaba con ir rápido cerca de la pelota, y salían chispas sin tocarla.)
    const dBall = Math.hypot(state.curr.ballVel.x - prevBallVel.x, state.curr.ballVel.y - prevBallVel.y, state.curr.ballVel.z - prevBallVel.z);
    const touching = dist < contactDist + 45;
    if (hitCooldown <= 0 && touching && dBall > 260) {
      const t = Math.min(1, BALL_RADIUS_UU / (dist || 1));
      const hx = bx - dx * t * 0.6, hy = by - dy * t * 0.6, hz = bz - dz * t * 0.6;
      const intensity = Math.min(1, 0.12 + dBall / 3200);   // toque suave ≈ 0.2 · tiro fuerte ≈ 1
      spawnSpark(hx, hy, hz, intensity);
      if (window.RLAudio) window.RLAudio.hit(intensity, 'ball');
      hitCooldown = 0.3;
    }

    // --- car ↔ wall (side / back) ---
    const wallMargin = 90;
    const speedInto = Math.hypot(state.curr.carVel.x, state.curr.carVel.y);
    if (speedInto > 900) {
      let wallHit = false;
      let wx = cx, wy = cy, wz = cz;
      if (Math.abs(cx) > FIELD_HALF_X - wallMargin) {
        wallHit = true;
        wx = Math.sign(cx) * (FIELD_HALF_X - 20);
      } else if (Math.abs(cy) > FIELD_HALF_Y - wallMargin) {
        wallHit = true;
        wy = Math.sign(cy) * (FIELD_HALF_Y - 20);
      }
      // Detect impact by velocity component reversing or high speed near wall
      if (wallHit) {
        const intoX = Math.abs(cx) > FIELD_HALF_X - wallMargin && Math.sign(state.curr.carVel.x) === Math.sign(cx);
        const intoY = Math.abs(cy) > FIELD_HALF_Y - wallMargin && Math.sign(state.curr.carVel.y) === Math.sign(cy);
        const prevInto = (Math.abs(prevCarVel.x) > 400 && Math.sign(prevCarVel.x) === Math.sign(cx)) ||
                         (Math.abs(prevCarVel.y) > 400 && Math.sign(prevCarVel.y) === Math.sign(cy));
        if ((intoX || intoY) || (prevInto && speedInto > 1200)) {
          const intensity = Math.min(0.7, speedInto / 4000);
          spawnSpark(wx, wy, wz + 40, intensity);
          if (window.RLAudio) window.RLAudio.hit(intensity, 'wall');
          hitCooldown = 0.4;
        }
      }
    }

    prevBallVel.x = state.curr.ballVel.x; prevBallVel.y = state.curr.ballVel.y; prevBallVel.z = state.curr.ballVel.z;
    prevCarVel.x = state.curr.carVel.x; prevCarVel.y = state.curr.carVel.y; prevCarVel.z = state.curr.carVel.z;
  }

  return { spawnSpark, updateSparks, checkHits, spawnJumpSparks, jumpSparksFor };
}
