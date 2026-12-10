/**
 * Empaquetado / desempaquetado de estado e inputs.
 * Formato compacto para 8 jugadores + pelota.
 * Incluye secuencia para descartar mensajes obsoletos e interpolación básica.
 */
import { MsgType } from './constants.js';

/** Empaqueta controles a array corto. */
export function packControls(ctl, playerId, seq) {
  return [
    MsgType.CONTROLS,
    playerId,
    seq | 0,
    Math.round((+ctl.throttle || 0) * 100),
    Math.round((+ctl.steer || 0) * 100),
    Math.round((+ctl.pitch || 0) * 100),
    Math.round((+ctl.yaw || 0) * 100),
    Math.round((+ctl.roll || 0) * 100),
    ctl.jump ? 1 : 0,
    ctl.boost ? 1 : 0,
    ctl.handbrake ? 1 : 0,
  ];
}

export function unpackControls(data) {
  if (!Array.isArray(data) || data[0] !== MsgType.CONTROLS) return null;
  return {
    type: MsgType.CONTROLS,
    playerId: String(data[1]),
    seq: data[2] | 0,
    controls: {
      throttle: (data[3] || 0) / 100,
      steer: (data[4] || 0) / 100,
      pitch: (data[5] || 0) / 100,
      yaw: (data[6] || 0) / 100,
      roll: (data[7] || 0) / 100,
      jump: !!data[8],
      boost: !!data[9],
      handbrake: !!data[10],
    },
  };
}

/**
 * Estado de un coche: pos(3) + vel(3) + boost + onGround + rot9 = 17 números.
 */
function packCar(cs) {
  if (!cs || !cs.pos) return [0, 0, 17, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
  const r = cs.rot;
  let rot = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (r) {
    if (typeof r.get === 'function') {
      for (let i = 0; i < 9; i++) rot[i] = r.get(i);
    } else if (Array.isArray(r)) {
      rot = r.slice(0, 9);
    }
  }
  return [
    cs.pos.x, cs.pos.y, cs.pos.z,
    cs.vel ? cs.vel.x : 0, cs.vel ? cs.vel.y : 0, cs.vel ? cs.vel.z : 0,
    cs.boost || 0,
    cs.isOnGround ? 1 : 0,
    ...rot,
  ];
}

function unpackCar(arr, offset = 0) {
  const a = arr;
  return {
    pos: { x: a[offset], y: a[offset + 1], z: a[offset + 2] },
    vel: { x: a[offset + 3], y: a[offset + 4], z: a[offset + 5] },
    boost: a[offset + 6],
    isOnGround: !!a[offset + 7],
    rot: a.slice(offset + 8, offset + 17),
  };
}

/**
 * packState: host genera el estado completo.
 * cars: array de { id, carState } ordenado por slot.
 */
export function packState({ ball, cars, seq, tick }) {
  const out = [MsgType.STATE, seq | 0, tick | 0];
  // ball: pos3 + vel3
  if (ball && ball.pos) {
    out.push(ball.pos.x, ball.pos.y, ball.pos.z,
      ball.vel ? ball.vel.x : 0, ball.vel ? ball.vel.y : 0, ball.vel ? ball.vel.z : 0);
  } else {
    out.push(0, 0, 92, 0, 0, 0);
  }
  out.push(cars.length);
  for (const c of cars) {
    out.push(c.id);
    out.push(...packCar(c.state));
  }
  return out;
}

export function unpackState(data) {
  if (!Array.isArray(data) || data[0] !== MsgType.STATE) return null;
  let i = 1;
  const seq = data[i++] | 0;
  const tick = data[i++] | 0;
  const ball = {
    pos: { x: data[i++], y: data[i++], z: data[i++] },
    vel: { x: data[i++], y: data[i++], z: data[i++] },
  };
  const n = data[i++] | 0;
  const cars = [];
  for (let k = 0; k < n; k++) {
    const id = String(data[i++]);
    const state = unpackCar(data, i);
    i += 17;
    cars.push({ id, state });
  }
  return { type: MsgType.STATE, seq, tick, ball, cars };
}

/**
 * Buffer de interpolación simple por jugador.
 * Guarda los últimos N estados y permite sample(t).
 */
export function createInterpBuffer(maxSamples = 32) {
  const samples = [];
  function push(t, state) {
    samples.push({ t, state });
    while (samples.length > maxSamples) samples.shift();
  }
  function sample(renderTime) {
    if (samples.length === 0) return null;
    if (samples.length === 1) return samples[0].state;
    // Buscar el par que rodea renderTime
    let i = samples.length - 1;
    while (i > 0 && samples[i].t > renderTime) i--;
    if (i >= samples.length - 1) return samples[samples.length - 1].state;
    const a = samples[i];
    const b = samples[i + 1];
    const span = b.t - a.t;
    const alpha = span > 0 ? Math.min(1, Math.max(0, (renderTime - a.t) / span)) : 0;
    return lerpState(a.state, b.state, alpha);
  }
  function clear() { samples.length = 0; }
  return { push, sample, clear, get length() { return samples.length; } };
}

function lerpState(a, b, t) {
  if (!a || !b) return b || a;
  return {
    pos: {
      x: a.pos.x + (b.pos.x - a.pos.x) * t,
      y: a.pos.y + (b.pos.y - a.pos.y) * t,
      z: a.pos.z + (b.pos.z - a.pos.z) * t,
    },
    vel: b.vel, // no interpolamos velocidad
    boost: b.boost,
    isOnGround: b.isOnGround,
    rot: lerpRot(a.rot, b.rot, t),
  };
}

function lerpRot(r0, r1, t) {
  // Lerp simple de matriz 3x3 (suficiente para corrección suave; slerp de quat sería mejor)
  if (!r0 || !r1) return r1 || r0 || [1,0,0,0,1,0,0,0,1];
  const out = new Array(9);
  for (let i = 0; i < 9; i++) out[i] = r0[i] + (r1[i] - r0[i]) * t;
  return out;
}

/** Valida y descarta mensajes con seq obsoleto por jugador. */
export function createSeqGate() {
  const last = new Map();
  function accept(playerId, seq) {
    const prev = last.get(playerId) || -1;
    if (seq <= prev) return false;
    last.set(playerId, seq);
    return true;
  }
  function reset(playerId) {
    if (playerId) last.delete(playerId);
    else last.clear();
  }
  return { accept, reset };
}
