// Capa de efectos de Malik (boost, humo de escape, dodge trail, supersonic trail) en un canvas transparente SOBRE el juego.
// Archivos en public/map (sin Vite, three r180). ?fx=0 la desactiva. Si falla, quedan los efectos propios de RocketGym.
import { query } from '../config.js';
import { malikPose } from './camera-rig.js';

export async function createFxLayer({ renderer, camera, Module, carId }) {
  if (query.get('fx') === '0' || query.get('malikcam') === '0') return null;
  const gameCanvas = renderer.domElement;
  const canvas = document.createElement('canvas');
  canvas.id = 'rg-fx';
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;z-index:2;pointer-events:none';
  gameCanvas.parentNode.insertBefore(canvas, gameCanvas.nextSibling);
  const COARSE = window.matchMedia('(pointer: coarse)').matches;
  try {
    const url = new URL('map/rg-fx.js', document.baseURI).href;
    const { createRGFx } = await import(/* @vite-ignore */ url);
    const fx = await createRGFx({ canvas, pixelRatio: COARSE ? 0.75 : 1 });
    const fit = () => fx.setSize(window.innerWidth, window.innerHeight);
    fit(); window.addEventListener('resize', fit);

    // Eventos de salto/flip: contadores (serials) como los del sim de Malik. Se consulta el estado solo justo después de pulsar salto.
    const serials = [0, 0, 0];             // salto, flip (dodge), doble salto
    const seen = { j: false, f: false, d: false };
    let tick = 0, watch = 0, prevJump = false, prevGround = true, lastBoost = false;
    const inp = { dt: 0, tick: 0, pos: [0, 0, 0], fwd: [0, 0, 0], right: [0, 0, 0], up: [0, 0, 0], vel: [0, 0, 0],
      onGround: false, supersonic: false, boosting: false, throttling: false, demolished: false, serials };
    function pollEvents(ctl, onGround) {
      if (onGround && !prevGround) { seen.j = seen.f = seen.d = false; }   // aterrizó: se reinician los usos
      prevGround = onGround;
      if (ctl.jump && !prevJump) watch = 8;                                 // ventana de frames para leer el resultado en el sim
      prevJump = !!ctl.jump;
      if (watch <= 0) return;
      watch--;
      try {
        const cs = Module.getCarState(carId);
        if (!cs) return;
        if (cs.hasJumped && !seen.j) { seen.j = true; serials[0]++; }
        if (cs.hasFlipped && !seen.f) { seen.f = true; serials[1]++; }
        if (cs.hasDoubleJumped && !seen.d) { seen.d = true; serials[2]++; }
      } catch (_) { /* sin eventos, nada grave */ }
    }
    return {
      /** Una vez por frame de física local. rot9 = [forward, right, up] (RocketSim). */
      update({ dt, ticks, carPos, rot9, carVel, state, ctl, boosting }) {
        if (!malikPose.valid) return;
        tick += Math.max(0, ticks | 0);
        pollEvents(ctl, state.curr.isOnGround);
        inp.dt = dt; inp.tick = tick;
        for (let i = 0; i < 3; i++) { inp.pos[i] = carPos[i]; inp.fwd[i] = rot9[i]; inp.right[i] = rot9[3 + i]; inp.up[i] = rot9[6 + i]; inp.vel[i] = carVel[i]; }
        inp.onGround = !!state.curr.isOnGround; inp.supersonic = !!state.curr.isSupersonic;
        inp.boosting = !!boosting; inp.throttling = Math.abs(ctl.throttle) > 0.01;
        fx.update(inp);
        lastBoost = !!boosting;
      },
      render() { if (malikPose.valid) fx.render(malikPose.pos, malikPose.quat, malikPose.fov, camera.aspect); },
      reset() { fx.reset(); seen.j = seen.f = seen.d = false; },
    };
  } catch (err) {
    console.error('Efectos de Malik no disponibles, uso los de RocketGym:', err);
    canvas.remove();
    return null;
  }
}
