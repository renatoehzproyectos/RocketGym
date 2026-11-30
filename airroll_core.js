// Air Roll Trainer — lógica pura (sin DOM). Funciona en el navegador (window.AirRollCore) y en Node (require).
// Portado de RL Playground (rotation-constants/rotation-physics + game.js evaluateGrade + DIFF_CONFIG).
//
// MARCO DE REFERENCIA RELATIVO (el mismo del mesh del auto en game.js):
//   X local = adelante (nariz) · Y local = arriba · Z local = costado derecho
//   pitch → giro alrededor de Z (+ = nariz arriba) · yaw → alrededor de Y (+ = nariz a la izquierda)
//   roll  → giro alrededor de X (+ = inclinar a la derecha, sentido horario visto desde atrás)
// Estos signos coinciden con ctl.pitch / ctl.yaw / ctl.roll de game.js (S = pitch +1, A = yaw +1, E = roll +1).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.AirRollCore = factory(root.THREE);
})(typeof self !== 'undefined' ? self : this, function (THREE) {
  'use strict';

  const DEG = 180 / Math.PI;
  const PHYS_DT = 1 / 120;

  // Modelo de rotación de RL Playground (ajustado con telemetría real de RL).
  const MODEL = Object.freeze({
    tPitch: 12.449647764557717, tYaw: 9.086871068681809, tRoll: 38.334539055265196,
    dPitch: 2.8681491145021165, dYaw: 1.9100730491926972, dRoll: 4.779089854779505,
    maxOmega: 5.5375000000000005,
  });

  const DIFFICULTIES = {
    easy:   { label: 'Easy',   axes: 1, approachTime: 5.0, maxAngle: Math.PI / 4,     notes: 15, spacing: 2.6 },
    medium: { label: 'Medium', axes: 2, approachTime: 3.5, maxAngle: Math.PI * 5 / 6, notes: 25, spacing: 2.0 },
    hard:   { label: 'Hard',   axes: 3, approachTime: 2.5, maxAngle: Math.PI,         notes: 38, spacing: 1.6 },
    expert: { label: 'Expert', axes: 3, approachTime: 2.0, maxAngle: Math.PI,         notes: 50, spacing: 1.3 },
  };

  const AX = {
    X: new THREE.Vector3(1, 0, 0),
    Y: new THREE.Vector3(0, 1, 0),
    Z: new THREE.Vector3(0, 0, 1),
  };
  const FORWARD = AX.X, UP = AX.Y, RIGHT = AX.Z;

  // ---------------------------------------------------------------- física de rotación
  function createRotation() {
    return { q: new THREE.Quaternion(), wx: 0, wy: 0, wz: 0 };   // wx = roll, wy = yaw, wz = pitch (ejes locales)
  }

  function resetRotation(s) {
    s.q.set(0, 0, 0, 1); s.wx = s.wy = s.wz = 0;
    return s;
  }

  const _axis = new THREE.Vector3();
  const _dq = new THREE.Quaternion();

  // inputs: { pitch, yaw, roll } en [-1, 1]
  function stepRotation(s, inputs, dt, model) {
    const m = model || MODEL;
    dt = dt || PHYS_DT;
    const pitch = inputs.pitch || 0, yaw = inputs.yaw || 0, roll = inputs.roll || 0;
    const px = s.wx, py = s.wy, pz = s.wz;

    let nx = px + (roll * m.tRoll - px * m.dRoll) * dt;
    let ny = py + (yaw * m.tYaw - py * m.dYaw * (1 - Math.abs(yaw))) * dt;
    let nz = pz + (pitch * m.tPitch - pz * m.dPitch * (1 - Math.abs(pitch))) * dt;

    const mag = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (mag > m.maxOmega) { const k = m.maxOmega / mag; nx *= k; ny *= k; nz *= k; }
    s.wx = nx; s.wy = ny; s.wz = nz;

    const ax = (px + nx) * 0.5, ay = (py + ny) * 0.5, az = (pz + nz) * 0.5;
    const am = Math.sqrt(ax * ax + ay * ay + az * az);
    if (am > 1e-8) {
      _axis.set(ax / am, ay / am, az / am);
      _dq.setFromAxisAngle(_axis, am * dt);
      s.q.multiply(_dq).normalize();      // multiplicación a la derecha = ejes LOCALES del auto
    }
    return s;
  }

  // ---------------------------------------------------------------- utilidades de ángulos
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const angleBetweenQuats = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));
  const angleBetweenVecsDeg = (a, b) => Math.acos(clamp(a.dot(b), -1, 1)) * DEG;
  const smoothScore = (deg, zeroAt) => { const t = 1 - clamp(deg / zeroAt, 0, 1); return t * t * (3 - 2 * t); };

  const _pf = new THREE.Vector3(), _tf = new THREE.Vector3();
  const _pu = new THREE.Vector3(), _tu = new THREE.Vector3();
  const _pr = new THREE.Vector3(), _tr = new THREE.Vector3();
  const _pp = new THREE.Vector3(), _tp = new THREE.Vector3();

  function projectOntoPlane(primary, fallback, normal, out) {
    out.copy(primary).projectOnPlane(normal);
    if (out.lengthSq() >= 1e-6) return true;
    out.copy(fallback).projectOnPlane(normal);
    return out.lengthSq() >= 1e-6;
  }

  function rollDifferenceDeg(pq, tq, targetForward) {
    _pu.copy(UP).applyQuaternion(pq).normalize();
    _tu.copy(UP).applyQuaternion(tq).normalize();
    _pr.copy(RIGHT).applyQuaternion(pq).normalize();
    _tr.copy(RIGHT).applyQuaternion(tq).normalize();
    if (!projectOntoPlane(_pu, _pr, targetForward, _pp) || !projectOntoPlane(_tu, _tr, targetForward, _tp)) return 180;
    return angleBetweenVecsDeg(_pp.normalize(), _tp.normalize());
  }

  // Misma regla de RL Playground: la dirección de la nariz da la base; el roll es un bonus.
  function evaluateGrade(playerQuat, targetQuat) {
    const fullExact = angleBetweenQuats(playerQuat, targetQuat) * DEG;
    _pf.copy(FORWARD).applyQuaternion(playerQuat).normalize();
    _tf.copy(FORWARD).applyQuaternion(targetQuat).normalize();
    const fwdExact = angleBetweenVecsDeg(_pf, _tf);
    const rollExact = rollDifferenceDeg(playerQuat, targetQuat, _tf);

    const full = Math.round(fullExact), fwd = Math.round(fwdExact), roll = Math.round(rollExact);
    const directionScore = smoothScore(fwdExact, 80);
    const rollScore = smoothScore(rollExact, 110);
    const rollImportance = smoothScore(fwdExact, 60);
    const accuracy = clamp(directionScore * (0.38 + 0.62 * rollScore * rollImportance), 0, 1);
    const points = Math.round(300 * accuracy);

    let grade = 'miss';
    if (fwd <= 7 && roll <= 12 && full <= 12) grade = 'perfect';
    else if (fwd <= 16 && roll <= 30 && full <= 30) grade = 'great';
    else if (fwd <= 38) grade = 'good';

    return { grade, points, degrees: full, forwardDegrees: fwd, rollDegrees: roll, accuracy };
  }

  function pctToLetter(pct) {
    if (pct >= 80) return 'S';
    if (pct >= 65) return 'A';
    if (pct >= 50) return 'B';
    if (pct >= 30) return 'C';
    if (pct >= 20) return 'D';
    return 'F';
  }

  // ---------------------------------------------------------------- generación de objetivos
  // Orden intrínseco yaw → pitch → roll (la nariz apunta con yaw/pitch y el roll gira alrededor de ella).
  const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
  function quatFromAngles(a, out) {
    out = out || new THREE.Quaternion();
    out.setFromAxisAngle(AX.Y, a.yaw);
    out.multiply(_qa.setFromAxisAngle(AX.Z, a.pitch));
    out.multiply(_qb.setFromAxisAngle(AX.X, a.roll));
    return out.normalize();
  }

  const PITCH_CAP = 110 / DEG;

  function randomAngles(cfg, rnd) {
    const mag = () => (0.35 + 0.65 * rnd()) * cfg.maxAngle * (rnd() < 0.5 ? -1 : 1);
    let keys;
    if (cfg.axes === 1) {
      const r = rnd();
      keys = [r < 0.5 ? 'roll' : (r < 0.75 ? 'pitch' : 'yaw')];       // el entrenador es de air roll: el roll pesa más
    } else if (cfg.axes === 2) {
      keys = rnd() < 0.7 ? ['roll', rnd() < 0.5 ? 'pitch' : 'yaw'] : ['pitch', 'yaw'];
    } else {
      keys = ['pitch', 'yaw', 'roll'];
    }
    const a = { pitch: 0, yaw: 0, roll: 0 };
    keys.forEach((k) => { a[k] = mag(); });
    a.pitch = clamp(a.pitch, -PITCH_CAP, PITCH_CAP);
    return { angles: a, axes: keys };
  }

  // Devuelve [{ time, q, lane, angles, axes }] con tiempos absolutos desde el inicio de la ronda.
  function generateChart(diffKey, rnd) {
    rnd = rnd || Math.random;
    const cfg = DIFFICULTIES[diffKey] || DIFFICULTIES.medium;
    const notes = [];
    const prev = new THREE.Quaternion();
    let prevLane = 1;
    let t = cfg.approachTime + 0.6;
    const gaps = [1, 1, 1, 1.25, 0.9];
    for (let i = 0; i < cfg.notes; i++) {
      let pick, q = new THREE.Quaternion(), tries = 0;
      do {
        pick = randomAngles(cfg, rnd);
        quatFromAngles(pick.angles, q);
        tries++;
      } while (angleBetweenQuats(q, prev) < 0.35 && tries < 12);     // al menos ~20° de diferencia con el objetivo anterior
      let lane = Math.floor(rnd() * 3);
      if (lane === prevLane && rnd() < 0.8) lane = (lane + 1 + Math.floor(rnd() * 2)) % 3;
      notes.push({ time: t, q, lane, angles: pick.angles, axes: pick.axes });
      prev.copy(q); prevLane = lane;
      t += cfg.spacing * gaps[Math.floor(rnd() * gaps.length)];
    }
    return notes;
  }

  return {
    PHYS_DT, MODEL, DIFFICULTIES, DEG,
    createRotation, resetRotation, stepRotation,
    evaluateGrade, pctToLetter, generateChart, quatFromAngles, angleBetweenQuats,
  };
});
