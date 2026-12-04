// Mechanics Trainer — lógica pura (sin DOM): escenarios + puntuación de Fast Aerial, Half Flip y Speed Flip.
// Funciona en el navegador (window.MechanicsCore) y en Node (require); lo prueba tests/trainers/test_mechanics.mjs
// contra el .wasm real con entradas guionizadas (buenas y malas), así que los umbrales de TUNING salen de física real.
//
// Un intento = lista de "frames" (uno por tick de física, 120 Hz), cada uno:
//   { t, ctl:{throttle,steer,pitch,yaw,roll,jump,boost,handbrake}, pos:{x,y,z}, vel:{x,y,z}, fwd:[x,y,z], up:[x,y,z],
//     onGround, hasJumped, hasDoubleJumped, hasFlipped, isFlipping, boost }
// Convención de entradas = la de ctl en game.js: pitch +1 = nariz arriba (tecla S), roll +1 = alabeo a la derecha (E),
// yaw +1 = izquierda. Un dodge se dispara con |pitch|, |yaw| o |roll| >= DODGE_DEADZONE al pulsar el 2.º salto.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MechanicsCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEG = 180 / Math.PI;
  const RAD = Math.PI / 180;
  const DODGE_DEADZONE = 0.5;

  /** Umbrales de puntuación (calibrados con tests/trainers/test_mechanics.mjs; ajústalos ahí, no a ojo). */
  const TUNING = {
    perfect: 88, great: 72, good: 50,
    fastaerial: { window: 1.5, gapIdeal: [0.15, 0.34], gapOk: [0.1, 0.5], altPerfect: 1000, altMin: 550, boostLag: 0.15 },
    halfflip: { headPerfect: 15, headGreat: 35, headGood: 60, airIdeal: 1.6, airMax: 2.2, quickDodge: 0.45 },
    speedflip: { headPerfect: 8, headGreat: 16, headGood: 30, gapIdeal: [0.05, 0.22], speedPerfect: 1500, speedMin: 1150, airMax: 2.1 },
  };

  const MECHANICS = {
    fastaerial: {
      id: 'fastaerial', label: 'FAST AERIAL', short: 'Despegue rápido',
      desc: 'Sube lo más alto posible en 1.5 s: salto + inclinar atrás + segundo salto SIN dirección + boost.',
      steps: [
        'Pulsa y mantén SALTO ~0.2 s mientras inclinas la nariz arriba (S) y activas el BOOST.',
        'Suelta SALTO y vuelve a pulsarlo con el stick en neutro (sin W/S/A/D): eso es un doble salto recto, no un flip.',
        'Sigue inclinando hacia atrás unos 0.3 s más y suelta; mantén el boost todo el tiempo.',
      ],
      scenario: { car: { x: 0, y: -2800, yaw: 90, v: 0, boost: 100 }, ball: { x: 0, y: 4300, z: 92 }, marker: { kind: 'ring', alt: 1000 } },
      startTimeout: 8,
    },
    halfflip: {
      id: 'halfflip', label: 'HALF FLIP', short: 'Dar la vuelta con flip',
      desc: 'Mirando al lado contrario del objetivo: gira 180° en el aire y aterriza mirándolo, listo para acelerar.',
      steps: [
        'SALTO, y enseguida un segundo SALTO tirando atrás (S): es un backflip.',
        'Apenas empiece el flip, empuja adelante (W) para cancelarlo y gira con air roll (Q/E) hasta quedar mirando al objetivo.',
        'Aterriza con las 4 ruedas y acelera con boost hacia el marcador.',
      ],
      scenario: { car: { x: 0, y: 1500, yaw: 90, v: 0, boost: 100 }, ball: { x: 0, y: -4300, z: 92 }, target: { x: 0, y: -1 }, marker: { kind: 'pillar', dist: 2200 } },
      startTimeout: 8,
    },
    speedflip: {
      id: 'speedflip', label: 'SPEED FLIP', short: 'Saque con flip diagonal',
      desc: 'Saque diagonal: flip diagonal cancelado para llegar a la pelota con la nariz alineada y mucha velocidad.',
      steps: [
        'Acelera con BOOST y gira un poco hacia el lado contrario al del flip.',
        'SALTO y, en cuanto despegues, segundo SALTO en diagonal adelante (W + A o D).',
        'Cancela el flip: inclina atrás (S) con air roll al lado contrario y aterriza mirando a la pelota.',
      ],
      scenario: { car: { x: -2048, y: -2560, yaw: 51.34, v: 0, boost: 33.3 }, ball: { x: 0, y: 0, z: 92 }, target: { x: 2048, y: 2560 }, marker: { kind: 'none' }, mirror: true },
      startTimeout: 8,
    },
  };

  /** Escenario concreto (con espejo izquierda/derecha opcional). side: 'left' | 'right'. */
  function buildScenario(id, side) {
    const m = MECHANICS[id];
    const s = JSON.parse(JSON.stringify(m.scenario));
    const mirror = m.scenario.mirror && side === 'right';
    if (mirror) {
      s.car.x = -s.car.x; s.car.yaw = 180 - s.car.yaw;
      if (s.target) s.target.x = -s.target.x;
    }
    if (s.target) { const L = Math.hypot(s.target.x, s.target.y) || 1; s.target.x /= L; s.target.y /= L; }
    s.car.yawRad = s.car.yaw * RAD;
    s.side = mirror ? 'right' : 'left';
    s.id = id;
    return s;
  }

  // ---------------------------------------------------------------- utilidades
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const lerpScore = (v, lo, hi) => clamp01((v - lo) / (hi - lo));          // 0 en lo, 1 en hi
  const rising = (frames, i) => frames[i].ctl.jump && !(i > 0 && frames[i - 1].ctl.jump);
  const headingErr = (fwd, tgt) => {
    const a = Math.atan2(fwd[1], fwd[0]) - Math.atan2(tgt.y, tgt.x);
    return Math.abs(((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * DEG;   // 0..180
  };
  const sec = (n) => n.toFixed(2) + ' s';

  /** Índices clave de un intento: primer salto, segundo salto, despegue y aterrizaje. */
  function scan(frames) {
    let i1 = -1, i2 = -1, iAir = -1, iLand = -1;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (i1 < 0) { if (rising(frames, i)) i1 = i; continue; }
      if (iAir < 0 && !f.onGround) iAir = i;
      if (i2 < 0 && !f.onGround && rising(frames, i)) i2 = i;
      if (iLand < 0 && iAir >= 0 && f.onGround && f.t - frames[iAir].t > 0.25) { iLand = i; break; }
    }
    return { i1, i2, iAir, iLand };
  }

  /** Fracción de frames de [a,b) con boost activo (o sin gasolina: no se penaliza quedarse sin boost). */
  function boostFraction(frames, a, b) {
    let n = 0, ok = 0;
    for (let i = a; i < b; i++) { n++; if (frames[i].ctl.boost || frames[i].boost < 0.5) ok++; }
    return n ? ok / n : 0;
  }

  /** Tiempo (s) con una entrada por encima de umbral en [a,b). */
  function heldTime(frames, a, b, pick, thr) {
    let n = 0;
    for (let i = a; i < b && i < frames.length; i++) if (pick(frames[i].ctl) >= thr) n++;
    return n / 120;
  }

  function dodgeKind(frames, i2) {
    const c = frames[i2].ctl;
    const mag = Math.max(Math.abs(c.pitch), Math.abs(c.yaw), Math.abs(c.roll));
    let flipped = false;
    for (let i = i2; i < Math.min(frames.length, i2 + 14); i++) if (frames[i].hasFlipped || frames[i].isFlipping) { flipped = true; break; }
    return { c, mag, flipped, dodge: mag >= DODGE_DEADZONE || flipped };
  }

  function check(id, label, max, frac, detail) {
    const f = clamp01(frac);
    return { id, label, max, pts: Math.round(max * f * 10) / 10, state: f >= 0.999 ? 'ok' : (f <= 0.001 ? 'fail' : 'part'), detail };
  }

  function finish(mech, checks, extra) {
    const cap = extra && extra.cap != null ? extra.cap : 100;   // p. ej. sin segundo salto no puede ser "bueno"
    const score = Math.min(cap, Math.round(checks.reduce((s, c) => s + c.pts, 0)));
    const grade = score >= TUNING.perfect ? 'perfect' : score >= TUNING.great ? 'great' : score >= TUNING.good ? 'good' : 'miss';
    const tips = checks.filter((c) => c.state !== 'ok' && c.tip).map((c) => c.tip);
    return Object.assign({ mech, score, grade, checks, tips }, extra || {});
  }
  const withTip = (c, tip) => { c.tip = tip; return c; };

  // ---------------------------------------------------------------- Fast Aerial
  function analyzeFastAerial(frames, sc) {
    const T = TUNING.fastaerial;
    const { i1, i2 } = scan(frames);
    if (i1 < 0) return finish('fastaerial', [], { reason: 'nojump' });
    const t1 = frames[i1].t;
    const iEnd = frames.findIndex((f) => f.t - t1 >= T.window);
    const last = iEnd < 0 ? frames.length - 1 : iEnd;
    const alt = frames[last].pos.z;
    const checks = [];

    // 1. segundo salto + 2. su sincronía
    const gap = i2 < 0 ? null : frames[i2].t - t1;
    checks.push(withTip(check('dj', 'Segundo salto', 15, i2 >= 0 ? 1 : 0, i2 >= 0 ? 'hecho' : 'no hubo segundo salto'), 'Vuelve a pulsar SALTO en el aire: ese impulso extra es lo que hace "fast" al aerial.'));
    let gapFrac = 0, gapDetail = '—';
    if (gap != null) {
      gapDetail = sec(gap);
      if (gap >= T.gapIdeal[0] && gap <= T.gapIdeal[1]) gapFrac = 1;
      else if (gap < T.gapIdeal[0]) gapFrac = lerpScore(gap, T.gapOk[0], T.gapIdeal[0]);
      else gapFrac = 1 - lerpScore(gap, T.gapIdeal[1], T.gapOk[1]);
    }
    checks.push(withTip(check('gap', 'Tiempo entre saltos (ideal 0.15–0.34 s)', 20, gapFrac, gapDetail), gap != null && gap < T.gapIdeal[0] ? 'Segundo salto demasiado pronto: mantén el primer salto ~0.2 s.' : 'Segundo salto demasiado tarde: pierdes altura. Suelta y pulsa justo tras ~0.2 s.'));

    // 3. el 2.º salto no debe ser un flip
    let noFlip = 0, flipDetail = '—';
    if (i2 >= 0) { const d = dodgeKind(frames, i2); noFlip = d.dodge ? 0 : 1; flipDetail = d.dodge ? 'hiciste un flip (dirección activa)' : 'doble salto recto'; }
    checks.push(withTip(check('noflip', 'Segundo salto sin dirección', 15, noFlip, flipDetail), 'Suelta W/S/A/D al pulsar el segundo salto; con dirección se convierte en flip y pierdes altura.'));

    // 4. boost desde el principio
    const iBoost = frames.findIndex((f, i) => i >= i1 && f.ctl.boost);
    const lag = iBoost < 0 ? 9 : frames[iBoost].t - t1;
    const bf = boostFraction(frames, i1, last + 1);
    checks.push(withTip(check('boost', 'Boost desde el salto', 15, Math.min(bf, 1 - lerpScore(lag, T.boostLag, 0.5)), iBoost < 0 ? 'sin boost' : `inicio +${sec(lag)}, ${Math.round(bf * 100)}% del tiempo`), 'Mantén BOOST desde el primer salto hasta el final.'));

    // 5. altitud a 1.5 s (el resultado)
    checks.push(withTip(check('alt', 'Altura a 1.5 s (' + T.altPerfect + ' uu = perfecto)', 35, lerpScore(alt, T.altMin, T.altPerfect), Math.round(alt) + ' uu'), 'Si te falta altura: inclina hacia atrás solo ~0.5 s en total y deja que el boost te empuje recto.'));
    return finish('fastaerial', checks, { metrics: { alt, gap, t1 } });
  }

  // ---------------------------------------------------------------- Half Flip
  function analyzeHalfFlip(frames, sc) {
    const T = TUNING.halfflip;
    const { i1, i2, iAir, iLand } = scan(frames);
    if (i1 < 0) return finish('halfflip', [], { reason: 'nojump' });
    const t1 = frames[i1].t;
    const checks = [];
    const tgt = sc.target;

    // 1. backflip: segundo salto con pitch atrás
    let bf = 0, bfDetail = 'no hubo segundo salto';
    if (i2 >= 0) {
      const c = frames[i2].ctl, dt = frames[i2].t - t1;
      const back = c.pitch >= DODGE_DEADZONE, straight = Math.abs(c.yaw) < DODGE_DEADZONE && Math.abs(c.steer) < DODGE_DEADZONE;
      bf = (back ? 0.7 : 0) + (straight ? 0.15 : 0) + (dt <= T.quickDodge ? 0.15 : 0);
      bfDetail = (back ? 'atrás' : 'sin tirar atrás') + ', +' + sec(dt);
    }
    checks.push(withTip(check('back', 'Backflip (2.º salto tirando atrás)', 20, bf, bfDetail), 'Segundo salto con S pulsada (tirar atrás) y sin A/D, y hazlo rápido tras el primero.'));

    // 2. cancelar: empujar adelante tras el flip
    let cancel = 0, cDetail = '—';
    if (i2 >= 0) {
      const held = heldTime(frames, i2 + 1, i2 + 60, (c) => -c.pitch, 0.5);
      cancel = lerpScore(held, 0.03, 0.15); cDetail = sec(held) + ' empujando adelante';
    }
    checks.push(withTip(check('cancel', 'Cancelar el flip (W tras el backflip)', 20, cancel, cDetail), 'Justo después de empezar el flip, mantén W ~0.15 s para cancelar la rotación.'));

    // 3. air roll
    let roll = 0, rDetail = '—';
    if (i2 >= 0) { const h = heldTime(frames, i2, Math.min(frames.length, i2 + 150), (c) => Math.abs(c.roll), 0.5); roll = lerpScore(h, 0.05, 0.25); rDetail = sec(h) + ' de air roll'; }
    checks.push(withTip(check('roll', 'Air roll para girar (Q/E)', 15, roll, rDetail), 'Mantén Q o E mientras cancelas: ese giro es el que te deja mirando al otro lado.'));

    // 4. aterrizaje orientado
    let headFrac = 0, headDetail = 'aún en el aire', head = null, speedToward = null;
    const last = iLand >= 0 ? iLand : frames.length - 1;
    if (iLand >= 0) {
      head = headingErr(frames[last].fwd, tgt);
      headFrac = head <= T.headPerfect ? 1 : head <= T.headGreat ? 0.75 : head <= T.headGood ? 0.4 : 0;
      speedToward = frames[last].vel.x * tgt.x + frames[last].vel.y * tgt.y;
      headDetail = Math.round(head) + '° de error';
    }
    checks.push(withTip(check('head', 'Orientación al aterrizar (≤15° ideal)', 30, headFrac, headDetail), 'Si quedaste cruzado, ajusta cuánto tiempo mantienes el air roll: más tiempo = más giro.'));

    // 5. ruedas abajo y rapidez
    let wheels = 0, wDetail = '—';
    if (iLand >= 0) {
      const air = frames[iLand].t - frames[iAir].t;
      const upOk = frames[last].up[2] >= 0.7;
      wheels = (upOk ? 0.6 : 0) + (air <= T.airIdeal ? 0.4 : air <= T.airMax ? 0.2 : 0);
      wDetail = (upOk ? 'ruedas abajo' : 'aterrizaje torcido') + ', ' + sec(air) + ' en el aire';
    }
    checks.push(withTip(check('land', 'Aterrizaje limpio y rápido', 15, wheels, wDetail), 'Aterriza sobre las 4 ruedas y sin alargar el vuelo (idealmente < 1.6 s).'));
    return finish('halfflip', checks, { cap: i2 < 0 ? 35 : 100, metrics: { head, speedToward, airTime: iLand >= 0 ? frames[iLand].t - frames[iAir].t : null } });
  }

  // ---------------------------------------------------------------- Speed Flip
  function analyzeSpeedFlip(frames, sc) {
    const T = TUNING.speedflip;
    const { i1, i2, iAir, iLand } = scan(frames);
    if (i1 < 0) return finish('speedflip', [], { reason: 'nojump' });
    const t1 = frames[i1].t;
    const checks = [];
    const tgt = sc.target;
    const end = iLand >= 0 ? iLand : frames.length - 1;

    // 1. boost todo el vuelo (y antes de saltar)
    const bf = boostFraction(frames, 0, end + 1);
    checks.push(withTip(check('boost', 'Boost constante', 10, lerpScore(bf, 0.6, 0.95), Math.round(bf * 100) + '%'), 'Mantén BOOST pulsado desde el inicio del saque hasta aterrizar.'));

    // 2. flip diagonal hacia adelante, rápido
    let dFrac = 0, dDetail = 'no hubo segundo salto';
    if (i2 >= 0) {
      const c = frames[i2].ctl, gap = frames[i2].t - t1;
      const fwd = c.pitch <= -DODGE_DEADZONE, side = Math.abs(c.yaw) >= DODGE_DEADZONE || Math.abs(c.steer) >= DODGE_DEADZONE;
      const gapOk = gap >= T.gapIdeal[0] && gap <= T.gapIdeal[1];
      dFrac = (fwd ? 0.4 : 0) + (side ? 0.35 : 0) + (gapOk ? 0.25 : (gap < 0.4 ? 0.1 : 0));
      dDetail = (fwd ? 'adelante' : 'sin W') + ' + ' + (side ? 'lado' : 'sin lado') + ', +' + sec(gap);
    }
    checks.push(withTip(check('diag', 'Flip diagonal adelante (W + A/D)', 25, dFrac, dDetail), 'En el segundo salto pulsa W y A o D a la vez, pegado al primer salto (0.05–0.22 s).'));

    // 3. cancelación (nariz atrás tras el flip)
    let cancel = 0, cDetail = '—';
    if (i2 >= 0) {
      const held = heldTime(frames, i2 + 1, i2 + 80, (c) => c.pitch, 0.5);
      const rolled = heldTime(frames, i2 + 1, i2 + 80, (c) => Math.abs(c.roll), 0.5);
      cancel = 0.7 * lerpScore(held, 0.05, 0.25) + 0.3 * lerpScore(rolled, 0.03, 0.15);
      cDetail = sec(held) + ' tirando atrás, ' + sec(rolled) + ' air roll';
    }
    checks.push(withTip(check('cancel', 'Cancelar el flip (S + air roll)', 20, cancel, cDetail), 'Tras el flip, tira atrás (S) ~0.25 s y añade air roll contrario al lado del flip.'));

    // 4. orientación al aterrizar (hacia la pelota)
    let headFrac = 0, headDetail = 'aún en el aire', head = null, speed = null;
    if (iLand >= 0) {
      head = headingErr(frames[end].fwd, tgt);
      headFrac = head <= T.headPerfect ? 1 : head <= T.headGreat ? 0.7 : head <= T.headGood ? 0.35 : 0;
      headDetail = Math.round(head) + '° de error';
      speed = Math.hypot(frames[end].vel.x, frames[end].vel.y);
    }
    checks.push(withTip(check('head', 'Orientación al aterrizar (≤8° ideal)', 30, headFrac, headDetail), 'Si aterrizas desviado: gira más antes del flip (hacia el lado contrario) o cancela más tiempo.'));

    // 5. aterrizaje limpio y velocidad
    let sFrac = 0, sDetail = '—';
    if (iLand >= 0) {
      const air = frames[end].t - frames[iAir].t, upOk = frames[end].up[2] >= 0.7;
      sFrac = (upOk ? 0.4 : 0) + 0.6 * lerpScore(speed, T.speedMin, T.speedPerfect) * (air <= T.airMax ? 1 : 0.5);
      sDetail = Math.round(speed) + ' uu/s, ' + sec(air) + ' en el aire' + (upOk ? '' : ', torcido');
    }
    checks.push(withTip(check('speed', 'Velocidad al aterrizar', 15, sFrac, sDetail), 'Aterriza antes y recto: cada décima en el aire es velocidad perdida.'));
    return finish('speedflip', checks, { cap: i2 < 0 ? 35 : 100, metrics: { head, speed, airTime: iLand >= 0 ? frames[end].t - frames[iAir].t : null } });
  }

  const ANALYZERS = { fastaerial: analyzeFastAerial, halfflip: analyzeHalfFlip, speedflip: analyzeSpeedFlip };

  /** Evalúa un intento completo. */
  function analyze(mech, frames, scenario) {
    const sc = scenario || buildScenario(mech, 'left');
    const r = ANALYZERS[mech](frames, sc);
    if (r.reason === 'nojump') { r.score = 0; r.grade = 'miss'; r.tips = ['No saltaste: pulsa SALTO para empezar el intento.']; }
    return r;
  }

  /**
   * Intento incremental: push(frame) por tick; devuelve true cuando el intento terminó. result() puntúa.
   * Termina: fast aerial a 1.5 s del salto (o al aterrizar antes); half/speed flip 0.12 s tras aterrizar o a los 3.5 s.
   */
  function createAttempt(mech, scenario) {
    const sc = scenario || buildScenario(mech, 'left');
    const frames = [];
    let i1 = -1, iAir = -1, iLand = -1, done = false, reason = null;
    const fa = TUNING.fastaerial;
    return {
      frames, scenario: sc,
      get done() { return done; }, get reason() { return reason; },
      get jumped() { return i1 >= 0; },
      push(f) {
        if (done) return true;
        frames.push(f);
        const i = frames.length - 1;
        if (i1 < 0) {
          if (rising(frames, i)) i1 = i; else if (f.t > MECHANICS[mech].startTimeout) { done = true; reason = 'timeout'; }
          return done;
        }
        const t1 = frames[i1].t;
        if (iAir < 0 && !f.onGround) iAir = i;
        if (iLand < 0 && iAir >= 0 && f.onGround && f.t - frames[iAir].t > 0.25) iLand = i;
        if (mech === 'fastaerial') {
          if (f.t - t1 >= fa.window) { done = true; reason = 'window'; }
          else if (iLand >= 0) { done = true; reason = 'landed'; }
        } else if (iLand >= 0 && f.t - frames[iLand].t >= 0.12) { done = true; reason = 'landed'; }
        else if (f.t - t1 > 3.5) { done = true; reason = 'air'; }
        return done;
      },
      result() { return analyze(mech, frames, sc); },
    };
  }

  /** Frame de un tick a partir del módulo WASM (lo usan el trainer y los tests: misma ruta de datos). */
  function snapshotFrame(M, id, ctl, t) {
    const s = M.getCarState(id), r = s.rot;
    const fwd = [r.get(0), r.get(1), r.get(2)], up = [r.get(6), r.get(7), r.get(8)];
    if (r.delete) r.delete();
    return {
      t, fwd, up,
      ctl: { throttle: ctl.throttle, steer: ctl.steer, pitch: ctl.pitch, yaw: ctl.yaw, roll: ctl.roll, jump: !!ctl.jump, boost: !!ctl.boost, handbrake: !!ctl.handbrake },
      pos: { x: s.pos.x, y: s.pos.y, z: s.pos.z }, vel: { x: s.vel.x, y: s.vel.y, z: s.vel.z },
      onGround: s.isOnGround, hasJumped: s.hasJumped, hasDoubleJumped: s.hasDoubleJumped, hasFlipped: s.hasFlipped, isFlipping: s.isFlipping, boost: s.boost,
    };
  }

  const GRADE = {
    perfect: { label: 'PERFECT', color: '#ffe066' }, great: { label: 'GREAT', color: '#4ade80' },
    good: { label: 'GOOD', color: '#38bdf8' }, miss: { label: 'MISS', color: '#f87171' },
  };

  return { MECHANICS, TUNING, GRADE, DODGE_DEADZONE, buildScenario, analyze, createAttempt, snapshotFrame, scan, headingErr };
});
