// Audio del juego (pack RocketLeague-Audio). Capa de solo lectura sobre RS: no toca la física.
//   RLAudio.hit(intensidad 0..1, 'ball'|'wall') · RLAudio.bump(i) · RLAudio.demolish() · RLAudio.pad(grande, distUU) · RLAudio.padBack(grande, distUU)
//   RLAudio.goal() · RLAudio.countdown(n) · RLAudio.overtime() · RLAudio.matchEnd() · RLAudio.ui(nombre) · RLAudio.play(grupo|id, {gain, rate, delay, bus})
// Qué sonido es cuál se define en audio/manifest.json (lo genera tools/audio/build_audio.py: cada "grupo" tiene varias variantes).
// ?audio=0 lo desactiva. Tecla M = silenciar. Todo lo que no es un evento explícito se deduce de RS.getState() (motor, boost, viento, derrape, saltos, rebotes, multitud...).
(function () {
  'use strict';
  const NOOP = function () {};
  const api = { hit: NOOP, bump: NOOP, demolish: NOOP, pad: NOOP, padBack: NOOP, goal: NOOP, countdown: NOOP, overtime: NOOP, matchEnd: NOOP, ui: NOOP, play: NOOP };
  window.RLAudio = api;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || new URLSearchParams(location.search).get('audio') === '0') return;

  const LEVELS = [1, 0.55, 0.25, 0], ICONS = ['🔊', '🔉', '🔈', '🔇'];
  let lvl = 0; try { const s = parseInt(localStorage.getItem('rl_audio_lv'), 10); if (s >= 0 && s < LEVELS.length) lvl = s; } catch (e) { /* sin storage */ }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const rnd = () => Math.random();
  let ctx = null, master = null, buses = {};
  const raw = {}, buf = {};            // raw: ArrayBuffer descargado · buf: AudioBuffer decodificado
  const groups = {};                   // grupo -> [ids de variantes]
  let btn = null;
  // DEV-ONLY (temporal): con ?audiodev=1 se carga audio_dev.js y se aplica el mapeo sonido=efecto guardado en localStorage. Se borra tras fijar los defaults.
  const DEV = !!new URLSearchParams(location.search).get('audiodev') && new URLSearchParams(location.search).get('audiodev') !== '0';
  const DEV_KEY = 'rl_audio_map_v1';
  const defaults = {}, vols = {}, meta = {}, loops = {};   // defaults: grupo -> ids originales · vols: multiplicador por efecto · meta: id -> {file, src}

  // ---------------------------------------------------------------- carga
  const BUILD = ((document.querySelector('meta[name="build-id"]') || {}).content) || 'dev';   // lo reemplaza el workflow en cada deploy
  const fetching = fetch('audio/manifest.json?v=' + BUILD).then((r) => r.json()).then((m) => {
    const jobs = [];
    Object.keys(m).forEach((g) => {
      groups[g] = m[g].variants.map((v) => v.id); defaults[g] = groups[g].slice(); loops[g] = !!m[g].loop;
      m[g].variants.forEach((v) => meta[v.id] = { file: v.file, src: v.src });
      m[g].variants.forEach((v) => jobs.push(fetch('audio/' + v.file + '?v=' + BUILD).then((r) => r.arrayBuffer()).then((ab) => { raw[v.id] = ab; })));
    });
    groups.super_start = ['boost_start']; defaults.super_start = ['boost_start']; loops.super_start = false;   // slot propio (antes reutilizaba boost_start)
    if (DEV) devLoad();
    return Promise.all(jobs);
  }).catch((e) => console.warn('[audio] no se pudo cargar audio/:', e));


  // ---------------------------------------------------------------- DEV-ONLY: mapeo sonido=efecto (se elimina al fijar los defaults)
  function devSave() {
    const out = {}; Object.keys(groups).forEach((g) => { out[g] = { sounds: groups[g].slice(), volume: volOf(g) }; });
    try { localStorage.setItem(DEV_KEY, JSON.stringify(out)); } catch (e) { /* sin storage */ }
  }
  function devApply(map) {
    Object.keys(map || {}).forEach((g) => {
      if (!groups[g] || !map[g]) return;
      if (Array.isArray(map[g].sounds)) groups[g] = map[g].sounds.filter((id) => meta[id]);
      if (typeof map[g].volume === 'number' && isFinite(map[g].volume)) vols[g] = clamp(map[g].volume, 0, 3);
    });
  }
  function devLoad() { try { devApply(JSON.parse(localStorage.getItem(DEV_KEY) || '{}')); } catch (e) { console.warn('[audio] mapeo dev inválido', e); } }

  const decode = (ab) => new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
  function decodeAll() {
    fetching.then(() => Promise.all(Object.keys(raw).map((k) => decode(raw[k]).then((b) => { buf[k] = b; delete raw[k]; }).catch((e) => console.warn('[audio] decode', k, e)))));
  }

  function ensure() {
    if (ctx) return;
    ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain(); master.gain.value = LEVELS[lvl] * 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
    master.connect(comp); comp.connect(ctx.destination);
    // buses: sfx (auto, golpes) · crowd (público) · ui (menús) · music (stingers)
    [['sfx', 1], ['crowd', 0.8], ['ui', 0.9], ['music', 0.55]].forEach(([n, g]) => { const b = ctx.createGain(); b.gain.value = g; b.connect(master); buses[n] = b; });
    decodeAll();
  }
  function unlock() {
    ensure();
    if (ctx.state === 'suspended') ctx.resume();
    if (ctx.state === 'running') ['pointerdown', 'keydown', 'touchend'].forEach((e) => window.removeEventListener(e, unlock, true));
  }
  ['pointerdown', 'keydown', 'touchend'].forEach((e) => window.addEventListener(e, unlock, true));
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); });

  function setLevel(i) {
    lvl = i; try { localStorage.setItem('rl_audio_lv', String(i)); } catch (e) { /* sin storage */ }
    if (master) master.gain.setTargetAtTime(LEVELS[i] * 0.9, ctx.currentTime, 0.03);
    if (btn) btn.textContent = ICONS[i];
  }
  function buildButton() {
    btn = document.createElement('button'); btn.id = 'rl-snd'; btn.type = 'button'; btn.title = 'Sonido (M)'; btn.textContent = ICONS[lvl];
    btn.addEventListener('click', () => setLevel((lvl + 1) % LEVELS.length));
    document.body.appendChild(btn);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildButton); else buildButton();
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey) setLevel(lvl === LEVELS.length - 1 ? 0 : LEVELS.length - 1); });

  // ---------------------------------------------------------------- reproducción
  const last = {};                       // última variante de cada grupo (para no repetir)
  let active = 0;
  function pick(name) {
    const g = groups[name]; if (!g) return buf[name] ? name : null;      // acepta grupo o id de variante
    if (!g.length) return null;
    if (g.length === 1) return g[0];
    let id, n = 0; do { id = g[(rnd() * g.length) | 0]; } while (id === last[name] && ++n < 6);
    last[name] = id; return id;
  }
  function play(name, o) {
    if (!ctx || ctx.state !== 'running') return null;
    o = o || {};
    const id = o.raw ? (buf[name] ? name : null) : pick(name); if (!id || !buf[id]) return null;
    if (active > 28 && !o.force) return null;                               // tope de voces simultáneas
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf[id]; if (o.rate) s.playbackRate.value = o.rate;
    g.gain.value = (o.gain == null ? 1 : o.gain) * (o.raw ? 1 : volOf(name));
    let node = g;
    if (o.pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(o.pan, -1, 1); g.connect(p); node = p; }
    s.connect(g); node.connect(buses[o.bus || 'sfx']);
    active++; s.onended = () => { active--; };
    s.start(ctx.currentTime + (o.delay || 0));
    return s;
  }
  function mkLoop(name, startAt) {
    const id = groups[name] && groups[name][0]; if (!id || !buf[id]) return null;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf[id]; s.loop = true; g.gain.value = 0; s.connect(g); g.connect(buses[name.indexOf('crowd') === 0 ? 'crowd' : 'sfx']);
    s.start(0, startAt == null ? rnd() * buf[id].duration : startAt);
    return { s, g, gain: 0, rate: 1, name };
  }
  function volOf(name) { const v = vols[name]; return v == null ? 1 : v; }
  function loopReady(name) { const id = groups[name] && groups[name][0]; return !!(id && buf[id]); }
  function setLoop(l, gain, rate) {
    if (!l) return;
    gain *= volOf(l.name);
    if (Math.abs(gain - l.gain) > 0.004) { l.gain = gain; l.g.gain.setTargetAtTime(gain, ctx.currentTime, 0.06); }
    if (rate != null && Math.abs(rate - l.rate) > 0.004) { l.rate = rate; l.s.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.1); }
  }

  // ---------------------------------------------------------------- eventos explícitos
  let lastHit = 0, lastBump = 0, swellUntil = 0, duckUntil = 0, lastExplicit = 0;
  api.hit = function (intensity, kind) {
    const now = performance.now(); if (now - lastHit < 70) return; lastHit = now; lastExplicit = now;
    const k = clamp(intensity == null ? 0.5 : intensity, 0, 1);
    if (kind === 'wall') {       // auto contra pared: choque seco; si es fuerte, crujido pesado
      play(k > 0.4 ? 'car_wall' : 'ball_wall', { gain: 0.25 + 0.75 * k, rate: 0.9 + rnd() * 0.12 });
    } else {                     // toque de pelota: suave / medio / fuerte
      play(k < 0.3 ? 'ball_soft' : k < 0.65 ? 'ball_med' : 'ball_hard', { gain: 0.3 + 0.7 * k, rate: 0.95 + rnd() * 0.1 });
      if (k > 0.85) play('crowd_ooh', { bus: 'crowd', gain: 0.35, delay: 0.25 });         // tiro fuerte: el público reacciona
    }
  };
  api.bump = function (intensity) { const now = performance.now(); if (now - lastBump < 150) return; lastBump = now; play('car_bump', { gain: 0.25 + 0.75 * clamp(intensity == null ? 0.5 : intensity, 0, 1), rate: 0.92 + rnd() * 0.12 }); };
  api.demolish = function () { play('demolish', { gain: 0.95, force: true }); play('crowd_ooh', { bus: 'crowd', gain: 0.5, delay: 0.2 }); };
  api.pad = function (big, distUU) {          // se recoge un pad (distUU: distancia a TU auto; 0 = lo tomaste tú)
    const att = 1 / (1 + (distUU || 0) / 1200); if (att < 0.2) return;
    const s = window.RS && window.RS.getState && window.RS.getState(), full = !!(s && s.boost >= 99 && !(window.RS.getInfBoost && window.RS.getInfBoost()));
    play(full && !distUU ? 'pad_full' : big ? 'pad_big' : 'pad_small', { gain: (big ? 0.85 : 0.6) * att, rate: 0.97 + rnd() * 0.06, force: true });
  };
  api.padBack = function (big, distUU) {      // un pad grande vuelve a aparecer cerca de ti: aviso discreto
    if (!big || distUU > 2600) return; play('pad_respawn', { gain: 0.35 * (1 - distUU / 2600), rate: 1 });
  };
  api.goal = function () {
    play('goal_boom', { gain: 0.85, force: true }); play('goal_horn', { gain: 0.5, delay: 0.05, force: true });
    play('crowd_goal', { bus: 'crowd', gain: 0.9, delay: 0.15, force: true }); play('goal_vo', { gain: 0.7, delay: 0.7, force: true });
    play('goal_stinger', { bus: 'music', gain: 0.8, delay: 0.3, force: true });
    swellUntil = performance.now() + 6000; duckUntil = performance.now() + 2200;
  };
  api.countdown = function (n) {
    if (n > 0) play('cd_tick', { gain: 0.7, rate: 1 + (3 - clamp(n, 1, 3)) * 0.05, bus: 'ui' });
    else if (n === 0) { play('cd_go', { gain: 0.85, bus: 'ui' }); play('engine_rev', { gain: 0.45, delay: 0.05 }); }
  };
  api.overtime = function () { play('overtime', { gain: 0.8, bus: 'ui' }); };
  api.matchEnd = function () { play('match_end', { gain: 0.8, bus: 'ui' }); play('crowd_goal', { bus: 'crowd', gain: 0.5, delay: 0.2 }); };
  let lastUi = 0;
  api.ui = function (name) { const now = performance.now(); if (name === 'hover' && now - lastUi < 60) return; lastUi = now; play('ui_' + name, { gain: name === 'hover' ? 0.35 : 0.6, bus: 'ui' }); };
  api.play = play;
  api.debug = () => ({ state: ctx && ctx.state, decoded: Object.keys(buf).length, pending: Object.keys(raw).length, groups: Object.keys(groups).length });   // diagnóstico

  const UI_SEL = '#start-menu button, #gym button, #cui-root button';
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest(UI_SEL); if (!b || b.disabled) return;
    api.ui(b.classList.contains('alt') || b.classList.contains('on') || b.classList.contains('cui-tab') ? 'click' : 'confirm');
  }, true);
  let hovered = null;
  if (window.matchMedia && window.matchMedia('(hover: hover)').matches) {
    document.addEventListener('mouseover', (e) => {
      const b = e.target.closest && e.target.closest(UI_SEL); if (b === hovered) return; hovered = b;
      if (b && !b.disabled) api.ui('hover');
    }, true);
  }

  // ---------------------------------------------------------------- sonidos continuos y eventos deducidos del estado (por frame)
  let eng = null, boostL = null, windL = null, superL = null, rollL = null, skidL = null, skidH = null, crowd = null;
  let prevJump = false, prevGround = true, prevVz = 0, airUsed = false, prevBoosting = false, lastLand = 0, prevSuper = false;
  let pbv = null, lastBounce = 0, duck = 1, excite = 0;

  // ---------------------------------------------------------------- DEV-ONLY: API para audio_dev.js
  function resetLoops() {
    [].concat(eng || [], [boostL, windL, superL, rollL, skidL, skidH], crowd || []).forEach((l) => { if (l) { try { l.s.stop(); l.s.disconnect(); l.g.disconnect(); } catch (e) { /* ya parado */ } } });
    eng = boostL = windL = superL = rollL = skidL = skidH = crowd = null;
  }
  if (DEV) api._dev = {
    ready: () => fetching,
    effects: () => Object.keys(groups).map((g) => ({ name: g, loop: !!loops[g], sounds: groups[g].slice(), defaults: defaults[g].slice(), volume: volOf(g) })),
    sounds: () => Object.keys(meta).map((id) => ({ id, file: meta[id].file, src: meta[id].src })),
    set(name, sounds, volume) {
      if (!groups[name]) return;
      if (sounds) groups[name] = sounds.filter((id) => meta[id]);
      if (volume != null) vols[name] = clamp(volume, 0, 3);
      if (loops[name]) resetLoops();
      devSave();
    },
    reset(name) { if (!groups[name]) return; groups[name] = defaults[name].slice(); delete vols[name]; if (loops[name]) resetLoops(); devSave(); },
    resetAll() { Object.keys(defaults).forEach((g) => { groups[g] = defaults[g].slice(); }); Object.keys(vols).forEach((g) => delete vols[g]); resetLoops(); devSave(); },
    exportMap() { const out = {}; Object.keys(groups).forEach((g) => { out[g] = { sounds: groups[g].slice(), volume: volOf(g) }; }); return { version: 1, effects: out }; },
    importMap(obj) { devApply(obj && obj.effects ? obj.effects : obj); resetLoops(); devSave(); },
    preview(id) { return play(id, { raw: true, gain: 0.9, force: true, bus: 'ui' }); },
    test(name) {
      const bus = name.indexOf('crowd') === 0 ? 'crowd' : (name.indexOf('ui_') === 0 || name.indexOf('cd_') === 0 || name === 'overtime' || name === 'match_end') ? 'ui' : name === 'goal_stinger' ? 'music' : 'sfx';
      return play(name, { gain: 0.9, force: true, bus });
    },
  };
  (function frame() {
    requestAnimationFrame(frame);
    if (!ctx || ctx.state !== 'running') return;
    const RS = window.RS; if (!RS || !RS.getState) return;
    if (!eng && loopReady('engine_idle') && loopReady('engine_mid') && loopReady('engine_high')) eng = [mkLoop('engine_idle'), mkLoop('engine_mid'), mkLoop('engine_high')];
    if (!boostL) boostL = mkLoop('boost_loop');
    if (!windL) windL = mkLoop('wind_loop');
    if (!superL) superL = mkLoop('supersonic_loop');
    if (!rollL) rollL = mkLoop('tire_roll');
    if (!skidL) skidL = mkLoop('skid_loop');
    if (!skidH) skidH = mkLoop('skid_hard');
    if (!crowd && loopReady('crowd_low') && loopReady('crowd_mid') && loopReady('crowd_high')) crowd = [mkLoop('crowd_low'), mkLoop('crowd_mid'), mkLoop('crowd_high')];

    const gym = window.__gym, phase = gym && gym.state ? gym.state.phase : null;
    const live = !document.getElementById('start-menu') && (!gym || phase === 'match' || phase === 'review');
    const paused = !!(RS.sim && RS.sim.paused) || (RS.isGoalPause && RS.isGoalPause());
    const s = RS.getState(), c = RS.ctl || {}, v = s.carVel, speed = Math.hypot(v.x, v.y, v.z);
    const sp = Math.min(speed / 2300, 1), thr = Math.abs(c.throttle) || 0, ground = !!s.isOnGround;
    const infB = RS.getInfBoost && RS.getInfBoost();
    const boosting = live && !paused && !!c.boost && (infB || s.boost > 0.5);
    const now = performance.now();
    duck += ((now < duckUntil ? 0.35 : 1) - duck) * 0.08;          // tras un gol el motor baja para que se oiga la celebración

    // motor: 3 capas (ralentí / medio / alto) mezcladas por RPM, con el tono subiendo con la velocidad
    let rpm = ground ? 0.12 + 0.68 * sp + 0.12 * thr : 0.2 + 0.5 * thr + 0.2 * sp;
    if (boosting) rpm += 0.12; rpm = clamp(rpm, 0, 1);
    const E = live ? 0.55 * duck : 0;
    if (eng) {
      setLoop(eng[0], clamp(1 - rpm * 2.2, 0, 1) * E, 0.85 + 0.5 * rpm);
      setLoop(eng[1], clamp(1 - Math.abs(rpm - 0.45) * 2.6, 0, 1) * E, 0.75 + 0.7 * rpm);
      setLoop(eng[2], clamp((rpm - 0.35) * 2.2, 0, 1) * E, 0.8 + 0.55 * rpm);
    }
    // boost: bucle + arranque / cierre
    setLoop(boostL, boosting ? 0.5 * duck : 0, 1);
    if (boosting && !prevBoosting) play('boost_start', { gain: 0.5 });
    if (!boosting && prevBoosting && live) play('boost_end', { gain: 0.35 });
    prevBoosting = boosting;
    // viento (crece con la velocidad), zumbido supersónico, rodadura y derrape
    const run = live && !paused;
    setLoop(windL, run ? Math.pow(sp, 1.6) * 0.55 * duck : 0, 0.8 + 0.5 * sp);
    const sup = run && (s.isSupersonic || speed > 2200);
    setLoop(superL, sup ? 0.3 * duck : 0, 0.9 + 0.2 * sp);
    if (sup && !prevSuper) play('super_start', { gain: 0.25, rate: 1.4 });                 // "entra" el supersónico
    prevSuper = sup;
    setLoop(rollL, run && ground ? clamp(speed / 1400, 0, 1) * 0.5 * duck : 0, 0.7 + 0.6 * sp);
    const slide = run && c.handbrake && ground && speed > 350;
    setLoop(skidL, slide ? Math.min(1, speed / 1500) * 0.5 : 0, 1);
    setLoop(skidH, slide && speed > 1400 ? Math.min(1, (speed - 1400) / 900) * 0.4 : 0, 1);

    // público: tres capas según la emoción del juego (pelota cerca de un arco y rápida) + oleada tras un gol
    const bp = s.ballPos, bv = s.ballVel;
    const dGoal = Math.min(Math.hypot(bp.x, bp.y - 5120), Math.hypot(bp.x, bp.y + 5120)), bsp = Math.hypot(bv.x, bv.y, bv.z);
    const target = clamp((1 - dGoal / 4500) * 0.8 + Math.min(bsp / 6000, 0.4), 0, 1);
    excite += (target - excite) * 0.02;
    const swell = now < swellUntil ? 1 : 0;
    if (crowd) {
      const L = live ? 1 : 0;
      setLoop(crowd[0], L * (0.22 + 0.0 * excite) * (1 - 0.6 * smooth(0.3, 0.7, excite)), 1);
      setLoop(crowd[1], L * 0.3 * smooth(0.1, 0.55, excite), 1);
      setLoop(crowd[2], L * (0.38 * smooth(0.5, 0.95, excite) + 0.35 * swell), 1);
    }

    if (run) {
      // salto / flip (dodge) / aterrizaje (fuerte o suave)
      const jump = !!c.jump;
      if (jump && !prevJump) {
        if (prevGround) { play('jump', { gain: 0.55 }); airUsed = false; }
        else if (!airUsed) { play('dodge', { gain: 0.6 }); airUsed = true; }
      }
      prevJump = jump;
      if (ground && !prevGround && prevVz < -350 && now - lastLand > 200) {
        lastLand = now; const k = clamp(-prevVz / 1800, 0.15, 1);
        play(prevVz < -900 ? 'land_hard' : 'land_soft', { gain: k * 0.75, rate: 0.95 + rnd() * 0.1 });
      }
      if (ground) airUsed = false;

      // rebotes de la pelota (suelo / paredes / techo) deducidos del cambio de velocidad; los toques de auto ya los avisa sparks.js
      if (pbv && now - lastBounce > 120 && now - lastExplicit > 120) {
        const dvz = bv.z - pbv.z, dvx = bv.x - pbv.x, dvy = bv.y - pbv.y;
        let kind = null, mag = 0;
        if (bp.z < 160 && pbv.z < -300 && dvz > 250) { kind = 'ball_bounce'; mag = -pbv.z / 2600; }
        else if (Math.abs(bp.x) > 3900 && Math.sign(pbv.x) !== Math.sign(bv.x) && Math.abs(dvx) > 500) { kind = 'ball_wall'; mag = Math.abs(dvx) / 3500; }
        else if (Math.abs(bp.y) > 4900 && Math.abs(bp.x) > 950 && Math.sign(pbv.y) !== Math.sign(bv.y) && Math.abs(dvy) > 500) { kind = 'ball_wall'; mag = Math.abs(dvy) / 3500; }
        else if (bp.z > 1900 && pbv.z > 300 && dvz < -500) { kind = 'ball_wall'; mag = dvz / -3500; }
        if (kind) { lastBounce = now; play(kind, { gain: 0.15 + 0.6 * clamp(mag, 0, 1), rate: 0.95 + rnd() * 0.1 }); }
      }
    } else prevJump = !!c.jump;
    pbv = { x: bv.x, y: bv.y, z: bv.z };
    prevGround = ground; prevVz = v.z;
  })();
})();
