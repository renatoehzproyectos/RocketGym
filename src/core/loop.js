// Bucle principal: controles -> ticks de física (120 Hz) -> snapshot -> interpolación -> render.
// Orden dentro de frame() = contrato con los modos (HOOKS.controls / tick / record / frame). No lo cambies sin leer docs/ARCHITECTURE.md.
import * as THREE from 'three';
import { TICK_TIME, UU_TO_M } from '../config.js';
import { rsToThreeInto, rsRotToThreeQuat } from './coords.js';
import { fixAdditiveBlending } from '../scene/alpha-fix.js';
import { cam, updateCamera, updateMalikCamera, lastCameraPlane, DBG_CAM } from '../scene/camera-rig.js';
import { loadingUI } from '../ui/loading.js';

export function startLoop(ctx) {
  const {
    mapLayer, fxLayer, Module, carId, view, state, input, vehicles, boost, sonic, world, shadows, sparks, containment, match,
    sim: SIM, hooks: HOOKS,
  } = ctx;
  const { renderer, scene, camera } = view;
  const { ball, carMesh } = vehicles;
  const { ctl, readControls } = input;
  const { containCar } = containment;
  const { checkBall } = match;
  const { updateBoostFx } = boost, { updateSonicFx } = sonic, { updateWorldFx } = world;
  const { updateShadows } = shadows, { checkHits, updateSparks, jumpSparksFor } = sparks;
  let prevJumpBtn = false;

  // Ball visual orientation: RocketSim disables sphere orientation updates by default
  // (expensive). We integrate angVel ourselves so the ball spins exactly like RL.
  const ballVisQuat = new THREE.Quaternion();
  const _ballOmega = new THREE.Vector3();
  const _ballDq = new THREE.Quaternion();
  const carQuatPrev = new THREE.Quaternion();
  const carQuatCurr = new THREE.Quaternion();
  const ballPosUU = { x: 0, y: 0, z: 0 };
  let fixTick = 0, hideTick = 0;
  const _mapBall = { x: 0, y: 0, z: 0 };
  const carPosUU = { x: 0, y: 0, z: 0 };
  const bp3 = { x: 0, y: 0, z: 0 };
  const cp3 = { x: 0, y: 0, z: 0 };
  const carFwdBuf = [0, 0, 0];
  const carVelBuf = [0, 0, 0];
  const ballPosBuf = [0, 0, 0];
  const carPosBuf = [0, 0, 0];

  function lerpInto(a, b, t, out) {
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
  }

  let acc = 0;
  let last = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    dt = Math.min(dt, 0.25);
    if (!SIM.paused) acc += dt * SIM.timeScale;

    readControls();
    if (SIM.lockInput) { ctl.throttle = 0; ctl.steer = 0; ctl.pitch = 0; ctl.yaw = 0; ctl.roll = 0; ctl.jump = false; ctl.boost = false; ctl.handbrake = false; }
    if (HOOKS.controls) HOOKS.controls(ctl, dt);
    // Multijugador: el visitante no aplica controles locales a la física (el host es autoridad).
    // Soporta 1v1 legacy (carId2) y sistema 4v4 (window.__mp4Active / __mpPhys).
    // 'host'/'guest' es la identidad; quien tiene la autoridad (mpSim) corre la física.
    const mp4 = window.__mp4Active;
    const mpRole = window.__mpRole || (mp4 ? (window.__mp4IsHost ? 'host' : 'guest') : null);
    const mpSim = !mpRole || window.__mpSimulates !== false || (mp4 && !!window.__mp4IsHost);
    if (ctl.jump && !prevJumpBtn && !SIM.paused && mpRole !== 'guest') jumpSparksFor(carId, state.curr.carPos, state.curr.carRot);
    prevJumpBtn = ctl.jump;
    const mpDraw = !!mpRole && !(mpRole === 'host' && mpSim);
    if (mpSim) {
      if (mp4 && window.__mpPhys && window.__mpSession) {
        // 4v4: host aplica controles de todos vía physics-adapter
        const phys = window.__mpPhys;
        for (const p of window.__mpSession.pm.active()) {
          if (p.isLocal) phys.applyControls(p.id, ctl);
          else if (p.lastControls) phys.applyControls(p.id, p.lastControls);
        }
      } else {
        // Legacy 1v1
        const rc = window.__mpRemoteControls;
        const id2 = window.__mpCarId2;
        if (mpRole === 'guest') {
          if (id2 != null) Module.setCarControls(id2, ctl.throttle, ctl.steer, ctl.pitch, ctl.yaw, ctl.roll, ctl.jump, ctl.boost, ctl.handbrake);
          if (rc) Module.setCarControls(carId, rc.throttle, rc.steer, rc.pitch, rc.yaw, rc.roll, rc.jump, rc.boost, rc.handbrake);
        } else {
          Module.setCarControls(carId, ctl.throttle, ctl.steer, ctl.pitch, ctl.yaw, ctl.roll, ctl.jump, ctl.boost, ctl.handbrake);
          if (mpRole === 'host' && rc && id2 != null) Module.setCarControls(id2, rc.throttle, rc.steer, rc.pitch, rc.yaw, rc.roll, rc.jump, rc.boost, rc.handbrake);
        }
      }
    }

    const dtMs = dt * 1000;
    const stepStart = performance.now();
    let ticks = 0;
    // FIX GC: solo hacemos Module.step() dentro del while. snapshotInto() se llama
    // UNA sola vez por frame (después del while). Antes se llamaba getBallState +
    // getCarState en CADA tick (2-4 veces/frame) → embind creaba objetos JS nuevos
    // constantemente → presión de GC → spikes de dt ~32ms. Con 1 snapshot/frame la
    // basura baja ~3-4x y los tirones casi desaparecen.
    // Trade-off: cuando hay catch-up de varios ticks, state.prev queda a más de 1 tick
    // de distancia de state.curr. La interpolación con alpha (fracción de UN tick) no
    // es perfecta en esos frames raros, pero es mucho mejor que tener GC spikes
    // visibles. La mayoría de frames siguen teniendo ticks=1 o 2 y se ven fluidos.
    // Visitante: no simula física local (el host es autoridad). Solo acumula dt para render.
    if (mpSim) {
      while (acc >= TICK_TIME && ticks < 8) {
        Module.step(1);
        containCar();
        if (HOOKS.tick) HOOKS.tick();
        if (HOOKS.record) HOOKS.record();   // recorder.js (solo lectura; exporta partidas para rlcoach)
        // Multijugador: coches remotos también deben quedar dentro de la cancha.
        if (mp4 && window.__mpPhys) {
          for (const [, cid] of window.__mpPhys.playerToCar) {
            if (cid === carId) continue;
            try {
              const c2 = Module.getCarState(cid);
              if (c2 && c2.pos) containCar(cid, c2.pos);
            } catch (_) {}
          }
        } else if (mpRole && window.__mpCarId2 != null) {
          const c2 = Module.getCarState(window.__mpCarId2);
          if (c2 && c2.pos) containCar(window.__mpCarId2, c2.pos);
        }
        acc -= TICK_TIME;
        ticks++;
      }
      if (ticks > 0) state.advance();
    } else {
      acc = 0; // evitar catch-up al reconectar
    }
    if (!SIM.noGoal) checkBall(dt);
    // Boost infinito: el motor no deja fijar el boost, así que cuando se le acaba aplicamos
    // nosotros el mismo empuje (991.667 uu/s² hacia adelante, tope 2300 uu/s) vía setCarState.
    if (input.getInfBoost() && ticks > 0 && ctl.boost && state.curr.boost < 1) {
      const dtB = ticks * TICK_TIME, v = state.curr.carVel, r = state.curr.carRot;
      let nvx = v.x + r[0] * 991.667 * dtB, nvy = v.y + r[1] * 991.667 * dtB, nvz = v.z + r[2] * 991.667 * dtB;
      const sp = Math.hypot(nvx, nvy, nvz);
      if (sp > 2300) { const k = 2300 / sp; nvx *= k; nvy *= k; nvz *= k; }
      Module.setCarState(carId, state.curr.carPos.x, state.curr.carPos.y, state.curr.carPos.z, nvx, nvy, nvz);
      v.x = nvx; v.y = nvy; v.z = nvz;
    }
    const stepMs = performance.now() - stepStart;
    const alpha = Math.min(Math.max(acc / TICK_TIME, 0), 1);

    // Posición/rotación RENDERIZADAS = interpolación entre el último tick y el anterior.
    lerpInto(state.prev.ballPos, state.curr.ballPos, alpha, ballPosUU);
    lerpInto(state.prev.carPos, state.curr.carPos, alpha, carPosUU);
    rsRotToThreeQuat(state.prev.carRot, carQuatPrev);
    rsRotToThreeQuat(state.curr.carRot, carQuatCurr);
    // Un quaternion `q` y su opuesto `-q` representan exactamente la misma rotación, pero
    // setFromRotationMatrix puede "elegir" signos distintos para dos matrices casi iguales
    // (es una ambigüedad matemática conocida, pasa cerca de ciertos ángulos). Si eso ocurre
    // entre prevQuat y currQuat, el slerp interpola por el camino LARGO en vez del corto,
    // y se ve como un tirón/spin brusco en la orientación -- independiente del dispositivo o
    // del timing de frames, por eso aparecía igual en PC y celular. Forzamos que currQuat
    // quede siempre en el mismo "hemisferio" que prevQuat antes de mezclar.
    let flipped = 0;
    if (carQuatPrev.dot(carQuatCurr) < 0) {
      carQuatCurr.set(-carQuatCurr.x, -carQuatCurr.y, -carQuatCurr.z, -carQuatCurr.w);
      flipped |= 2;
    }

    // Integrar angVel de la pelota → orientación visual (RocketSim no actualiza rot de esfera).
    // angVel en espacio RocketSim (Z-arriba, rad/s). Convertimos a Three.js y aplicamos
    // dq = 0.5 * dt * omega_world * q  →  q += dq  (luego normalizar).
    if (ticks > 0) {
      const av = state.curr.ballAngVel;
      // RocketSim (x,y,z) → Three (x, z, -y)
      _ballOmega.set(av.x, av.z, -av.y);
      const halfDt = 0.5 * ticks * TICK_TIME;
      // omega_quat * q  (producto a izquierda, omega en mundo)
      _ballDq.set(
        _ballOmega.x * halfDt,
        _ballOmega.y * halfDt,
        _ballOmega.z * halfDt,
        0
      );
      _ballDq.multiply(ballVisQuat); // (0.5 dt omega) * q
      ballVisQuat.x += _ballDq.x;
      ballVisQuat.y += _ballDq.y;
      ballVisQuat.z += _ballDq.z;
      ballVisQuat.w += _ballDq.w;
      ballVisQuat.normalize();
    }

    // Multijugador 4v4: actualizar pelota + todos los meshes desde el adaptador de física.
    // El visitante no simula (mpSim=false) pero el host ya empujó estado al Module vía setBallState/setCarState.
    if (mp4 && window.__mpPhys) {
      try {
        const bs = Module.getBallState();
        if (bs && bs.pos) {
          rsToThreeInto(bs.pos.x, bs.pos.y, bs.pos.z, bp3);
          ball.position.set(bp3.x, bp3.y, bp3.z);
        }
        const phys = window.__mpPhys;
        if (typeof phys.updateMeshes === 'function') {
          phys.updateMeshes(rsToThreeInto, rsRotToThreeQuat);
        }
        // Cámara sigue al coche local
        const localId = window.__mpSession && window.__mpSession.localId;
        const localSt = localId ? phys.getCarState(localId) : null;
        if (localSt && localSt.pos) {
          carPosBuf[0] = localSt.pos.x; carPosBuf[1] = localSt.pos.y; carPosBuf[2] = localSt.pos.z;
          ballPosBuf[0] = bs && bs.pos ? bs.pos.x : 0;
          ballPosBuf[1] = bs && bs.pos ? bs.pos.y : 0;
          ballPosBuf[2] = bs && bs.pos ? bs.pos.z : 0;
          const rot = localSt.rot;
          if (rot) {
            carFwdBuf[0] = rot[0]; carFwdBuf[1] = rot[1]; carFwdBuf[2] = rot[2];
            carVelBuf[0] = localSt.vel ? localSt.vel.x : 0;
            carVelBuf[1] = localSt.vel ? localSt.vel.y : 0;
            carVelBuf[2] = localSt.vel ? localSt.vel.z : 0;
            if (!updateMalikCamera(camera, carPosBuf, rot, carVelBuf, ballPosBuf, !!localSt.isOnGround, false, !!ctl.boost, dt)) {
              updateCamera(camera, carPosBuf, carFwdBuf, rot[8] || 0, ballPosBuf, !!localSt.isOnGround, dt);
            }
          }
        }
        updateSparks(dt);
      } catch (e) {
        console.warn('[loop mp4 render]', e);
      }
    } else if (!mpDraw) {
      // Single-player / host 1v1 que simula: ruta normal
      rsToThreeInto(ballPosUU.x, ballPosUU.y, ballPosUU.z, bp3);
      ball.position.set(bp3.x, bp3.y, bp3.z);
      ball.quaternion.copy(ballVisQuat);

      rsToThreeInto(carPosUU.x, carPosUU.y, carPosUU.z, cp3);
      carMesh.position.set(cp3.x, cp3.y, cp3.z);
      carMesh.quaternion.copy(carQuatPrev).slerp(carQuatCurr, alpha);
      const boostingNow = !!ctl.boost && (input.getInfBoost() || state.curr.boost > 0);
      const sonicOn = !!state.curr.isSupersonic;
      // Con la capa de efectos de Malik activa, se apagan el boost y la estela supersónica propios (evita duplicados).
      updateBoostFx(fxLayer ? false : boostingNow, dt);
      updateSonicFx(fxLayer ? false : sonicOn, dt);
      if (sonicOn !== view.sonicFov) view.setSonicFov(sonicOn);
      updateShadows();

      // Hit sparks (car-ball / car-wall)
      if (ticks > 0) checkHits();
      updateSparks(dt);

      vehicles.updateWheels(dt, state.curr, ctl);

      // Cámara: cálculo en espacio RocketSim (UU), convertido a three.js solo al final.
      carFwdBuf[0] = state.curr.carRot[0]; carFwdBuf[1] = state.curr.carRot[1]; carFwdBuf[2] = state.curr.carRot[2];
      carVelBuf[0] = state.curr.carVel.x; carVelBuf[1] = state.curr.carVel.y; carVelBuf[2] = state.curr.carVel.z;
      ballPosBuf[0] = ballPosUU.x; ballPosBuf[1] = ballPosUU.y; ballPosBuf[2] = ballPosUU.z;
      carPosBuf[0] = carPosUU.x; carPosBuf[1] = carPosUU.y; carPosBuf[2] = carPosUU.z;
      const boosting = boostingNow;
      if (!updateMalikCamera(camera, carPosBuf, state.curr.carRot, carVelBuf, ballPosBuf, state.curr.isOnGround, !!state.curr.isSupersonic, boosting, dt)) {
        updateCamera(camera, carPosBuf, carFwdBuf, state.curr.carRot[8], ballPosBuf, state.curr.isOnGround, dt);
      }
      if (fxLayer) fxLayer.update({ dt, ticks, carPos: carPosBuf, rot9: state.curr.carRot, carVel: carVelBuf, state, ctl, boosting });
    }
    if (DBG_CAM === 'top') { camera.position.set(0, 330, 0.001); camera.up.set(0, 0, -1); camera.lookAt(0, 0, 0); camera.up.set(0, 1, 0); }
    else if (DBG_CAM === 'ball') { camera.position.set(ball.position.x + 1.2, ball.position.y + 1.2, ball.position.z + 5.5); camera.lookAt(ball.position); }
    else if (DBG_CAM === 'goal') { camera.position.set(14, 7, -72); camera.lookAt(0, 5, -104); }
    else if (DBG_CAM === 'car') { camera.position.set(carMesh.position.x + 2.3, carMesh.position.y + 1.5, carMesh.position.z - 3.6); camera.lookAt(carMesh.position.x, carMesh.position.y + 0.6, carMesh.position.z); }
    else if (DBG_CAM === 'carside') { camera.position.set(carMesh.position.x + 9, carMesh.position.y + 2.2, carMesh.position.z + 1.5); camera.lookAt(carMesh.position.x, carMesh.position.y + 0.8, carMesh.position.z + 2.5); }
    else if (DBG_CAM === 'side') { camera.position.set(260, 40, 0); camera.lookAt(0, 40, 0); }
    else if (DBG_CAM === 'corner') { camera.position.set(75, 12, -102); camera.lookAt(60, 8, -90); }

    if (HOOKS.frame) HOOKS.frame(dt, state.curr);
    updateWorldFx(dt, now);
    if ((fixTick++ % 90) === 0) fixAdditiveBlending(view.scene);   // FX creados tarde (chispas, halos) también
    if (mapLayer && mapLayer.hasBall) {
      // La malla de RocketGym puede recibir hijos tarde o recrearse: se vuelve a ocultar (capa 1) periódicamente.
      if ((hideTick++ % 30) === 0) ball.traverse((o) => { if (o.layers.mask !== 2) o.layers.set(1); });
      // desde la malla (sirve también para el visitante en multijugador): three.js (x, y, z) m -> RocketSim (x, -z, y) uu
      _mapBall.x = ball.position.x / UU_TO_M; _mapBall.y = -ball.position.z / UU_TO_M; _mapBall.z = ball.position.y / UU_TO_M;
      mapLayer.setBall(_mapBall, ball.quaternion, ball.visible);
    }
    if (mapLayer) mapLayer.render(lastCameraPlane);
    if (fxLayer && !DBG_CAM) fxLayer.render();
    renderer.render(scene, camera);
    if (!window.__loaded) {
      window.__loaded = true;
      loadingUI.finish();
    }
  }

  requestAnimationFrame(frame);
}
