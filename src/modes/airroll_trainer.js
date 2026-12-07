// Modo "Air Roll Trainer" (recreado de RL Playground). Usa la interfaz de modos de game.js (window.RS):
// pausa la física de RocketSim, deja el auto flotando sobre el mediocampo y lo rota con el modelo de
// rotación de RL Playground (airroll_core.js). Autos fantasma translúcidos vuelan hacia el auto con una
// orientación objetivo; al llegar se compara la orientación del jugador y se da PERFECT / GREAT / GOOD / MISS.
(function () {
  'use strict';

  const Core = window.AirRollCore;
  if (!Core) { console.warn('[AirRoll] airroll_core.js no cargó'); return; }

  const BEST_KEY = 'rocketgym.airroll.best.v1';
  const GRADE_LABEL = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS' };
  const GRADE_COLOR = { perfect: '#ffe066', great: '#4ade80', good: '#38bdf8', miss: '#f87171' };
  const COUNTDOWN = 3;            // segundos de cuenta regresiva
  const END_DELAY = 0.9;          // pausa tras el último objetivo antes de mostrar resultados
  const CAM = { distUU: 270, heightUU: 100, angleDeg: -4 };   // cámara de RL (misma que usa el trainer original)
  const ALT_UU = 600;             // altura a la que flota el auto
  const LANE_X_CARS = 2.63, LANE_Z_CARS = 6.5;               // carriles y distancia de aparición, en largos de auto

  let RS = null, THREE = null;
  let active = false;
  let S = null;                   // estado de la sesión

  // ---------------------------------------------------------------- estilos
  const css = `
  #ar-root{position:fixed;inset:0;z-index:70;pointer-events:none;font-family:var(--rl-font,"Barlow Condensed","Arial Narrow",Impact,sans-serif);font-style:italic;font-weight:900;color:#f5fbff;text-transform:uppercase;user-select:none;-webkit-user-select:none}
  #ar-root .ar-card{pointer-events:auto;position:absolute;left:50%;top:max(10px,env(safe-area-inset-top));transform:translateX(-50%);width:min(92vw,440px);padding:14px 16px 16px;background:linear-gradient(180deg,rgba(6,20,40,.92),rgba(3,10,22,.94));border:1px solid rgba(120,200,255,.55);border-top:3px solid #ff8a1f;box-shadow:0 14px 40px rgba(0,0,0,.55);max-height:calc(100vh - 20px);overflow:auto}
  #ar-root .ar-title{font-size:clamp(26px,5vw,38px);letter-spacing:2px;line-height:1}
  #ar-root .ar-sub{font-size:13px;letter-spacing:1px;color:#9ec8e8;font-weight:700;margin-top:4px}
  #ar-root .ar-row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
  #ar-root .ar-btn{pointer-events:auto;cursor:pointer;flex:1;min-width:0;padding:10px 12px;border:1px solid rgba(193,236,255,.8);background:linear-gradient(180deg,rgba(10,153,221,.95),rgba(4,91,158,.95));color:#fff;font:inherit;font-size:18px;letter-spacing:1px;text-transform:uppercase;transform:skewX(-9deg);box-shadow:0 6px 16px rgba(0,10,28,.5)}
  #ar-root .ar-btn>span{display:inline-block;transform:skewX(9deg)}
  #ar-root .ar-btn:hover{filter:brightness(1.12)}
  #ar-root .ar-btn.alt{background:linear-gradient(180deg,rgba(40,60,90,.95),rgba(18,30,52,.95));border-color:rgba(150,180,210,.6)}
  #ar-root .ar-btn.go{background:linear-gradient(180deg,#ff9a2a,#c25a00);border-color:#ffd9a8}
  #ar-root .ar-btn.sel{outline:2px solid #ffd9a8;filter:brightness(1.18)}
  #ar-root .ar-diff{flex:1 1 45%}
  #ar-root .ar-diff small{display:block;font-size:11px;letter-spacing:.5px;font-weight:700;opacity:.85}
  #ar-root .ar-hint{margin-top:10px;font-size:12px;letter-spacing:.5px;color:#9ec8e8;font-weight:700;line-height:1.35;text-transform:none}
  #ar-exit{position:absolute;left:max(12px,env(safe-area-inset-left));top:max(12px,env(safe-area-inset-top));flex:none!important;width:auto;padding:6px 14px!important;font-size:15px!important}
  #ar-hud{position:absolute;left:50%;top:max(8px,env(safe-area-inset-top));transform:translateX(-50%);text-align:center;filter:drop-shadow(0 4px 10px rgba(0,0,0,.6));display:none}
  #ar-score{font-size:clamp(30px,6vw,46px);line-height:1;letter-spacing:2px}
  #ar-combo{font-size:15px;letter-spacing:2px;color:#ff9a1f;min-height:18px}
  #ar-prog{width:min(60vw,260px);height:5px;background:rgba(10,40,70,.8);margin:4px auto 0;border:1px solid rgba(120,200,255,.4)}
  #ar-prog>i{display:block;height:100%;width:0;background:linear-gradient(90deg,#00b8ff,#ff8a1f)}
  #ar-pop{position:absolute;left:50%;top:24%;transform:translate(-50%,-50%);text-align:center;opacity:0;white-space:nowrap}
  #ar-pop b{display:block;font-size:clamp(34px,9vw,64px);letter-spacing:3px;line-height:1;text-shadow:0 0 18px currentColor,0 4px 12px rgba(0,0,0,.7)}
  #ar-pop small{display:block;font-size:14px;letter-spacing:1px;color:#dff3ff;margin-top:4px}
  #ar-pop.show{animation:arPop .85s ease-out both}
  @keyframes arPop{0%{opacity:0;transform:translate(-50%,-40%) scale(.6)}15%{opacity:1;transform:translate(-50%,-50%) scale(1.1)}30%{transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-62%) scale(1)}}
  #ar-count{position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);font-size:clamp(70px,18vw,140px);line-height:1;text-shadow:0 0 30px rgba(0,184,255,.7),0 6px 18px rgba(0,0,0,.7);opacity:0}
  #ar-count.show{animation:arCount 1s ease-out both}
  @keyframes arCount{0%{opacity:0;transform:translate(-50%,-50%) scale(1.6)}25%{opacity:1;transform:translate(-50%,-50%) scale(1)}85%{opacity:1}100%{opacity:0}}
  #ar-results .ar-letter{font-size:clamp(70px,16vw,110px);line-height:.9;color:#ffe066;text-shadow:0 0 24px rgba(255,200,60,.5)}
  #ar-results .ar-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:10px;text-align:center}
  #ar-results .ar-stats div{background:rgba(20,50,85,.7);padding:6px 2px;border:1px solid rgba(120,200,255,.3)}
  #ar-results .ar-stats b{display:block;font-size:22px}
  #ar-results .ar-stats small{font-size:11px;letter-spacing:1px;font-weight:700}
  #ar-root .hidden{display:none!important}
  body.ar-on #hud,body.ar-on #version-tag,body.ar-on #kb-hint,body.ar-on #btn-jump,body.ar-on #btn-powerslide{display:none!important}
  #ar-button{bottom:calc(var(--stack-base) + 2 * (var(--bh) + var(--bgap)));animation-delay:.1s;background:linear-gradient(180deg,rgba(255,150,40,.96),rgba(200,90,0,.96))!important}
  #ar-button::after{background:rgba(220,110,10,.45)!important}
  #ar-button:hover,#ar-button:focus-visible{background:linear-gradient(180deg,rgba(255,170,70,.98),rgba(215,105,10,.98))!important}
  `;

  const el = (tag, attrs, html) => { const e = document.createElement(tag); if (attrs) Object.assign(e, attrs); if (html != null) e.innerHTML = html; return e; };
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => Math.round(n).toLocaleString('en-US');

  function loadBest() { try { return JSON.parse(localStorage.getItem(BEST_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveBest(b) { try { localStorage.setItem(BEST_KEY, JSON.stringify(b)); } catch (e) { /* sin almacenamiento */ } }

  // ---------------------------------------------------------------- escena
  // El template del fantasma es el hijo de carMesh que contiene el modelo real del Fennec
  // (no el placeholder BoxGeometry, ni luces, ni efectos de boost).
  function findCarModel() {
    let best = null, bestN = 0;
    for (const c of RS.carMesh.children) {
      if (c.isLight) continue;
      let n = 0;
      c.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        // Ignorar placeholder (caja) y FX aditivos
        if (o.geometry.type === 'BoxGeometry' || o.geometry.type === 'ConeGeometry') return;
        if (o.material && (o.material.blending === THREE.AdditiveBlending || o.material.userData.rgAdditive)) return;
        n++;
      });
      if (n > bestN) { best = c; bestN = n; }
    }
    return best;
  }

  // Copia exacta y opaca del auto del jugador (mismos materiales/texturas, sin transparencia).
  function makeGhost(template) {
    const g = new THREE.Group();
    const body = template.clone(true);
    const mats = [];
    body.traverse((o) => {
      if (!o.isMesh) return;
      const src = o.material;
      if (Array.isArray(src)) {
        o.material = src.map((m) => {
          const c = m.clone();
          c.transparent = false;
          c.opacity = 1;
          c.depthWrite = true;
          c.depthTest = true;
          if ('blending' in c) c.blending = THREE.NormalBlending;
          c.needsUpdate = true;
          mats.push(c);
          return c;
        });
      } else if (src) {
        const c = src.clone();
        c.transparent = false;
        c.opacity = 1;
        c.depthWrite = true;
        c.depthTest = true;
        if ('blending' in c) c.blending = THREE.NormalBlending;
        c.needsUpdate = true;
        o.material = c;
        mats.push(c);
      }
      o.castShadow = false;
      o.receiveShadow = false;
      o.frustumCulled = false;
    });
    g.add(body);
    g.visible = false;
    g.userData.mats = mats;
    RS.scene.add(g);
    return g;
  }

  function stashSceneState() {
    const scene = RS.scene, ball = RS.ball;
    const hidden = [];
    // sombra y aro de la pelota (quedarían pegados al piso sin pelota)
    scene.children.forEach((o) => {
      if (o.isMesh && o.visible && o.position.y < 0.1 && Math.abs(o.position.x - ball.position.x) < 0.01 && Math.abs(o.position.z - ball.position.z) < 0.01) hidden.push(o);
    });
    let carShadow = null;
    scene.children.forEach((o) => {
      if (o.isGroup && o.children.length === 1 && o.children[0].isMesh && o.children[0].renderOrder === 2 && Math.abs(o.position.y - 0.02) < 1e-3) carShadow = o;
    });
    return { hidden, carShadow, ballVisible: ball.visible, hudNodes: [] };
  }

  // ---------------------------------------------------------------- UI
  function buildUI() {
    const root = el('div', { id: 'ar-root' });
    root.innerHTML = `
      <button id="ar-exit" class="ar-btn alt" type="button"><span>✕ Exit</span></button>
      <div id="ar-hud"><div id="ar-score">0</div><div id="ar-combo"></div><div id="ar-prog"><i></i></div></div>
      <div id="ar-pop"><b></b><small></small></div>
      <div id="ar-count"></div>
      <div id="ar-panel" class="ar-card">
        <div class="ar-title">Air Roll Trainer</div>
        <div class="ar-sub" id="ar-best"></div>
        <div class="ar-row" id="ar-diffs"></div>
        <div class="ar-row"><button id="ar-start" class="ar-btn go" type="button"><span>▶ Start</span></button></div>
        <div class="ar-hint">Match the ghost car's orientation as it reaches you.<br>W/S pitch · A/D yaw · Q/E air roll · Mobile: stick + AR L / AR R · Gamepad supported</div>
      </div>
      <div id="ar-results" class="ar-card hidden">
        <div class="ar-sub" id="ar-res-ctx"></div>
        <div class="ar-letter" id="ar-res-letter">S</div>
        <div class="ar-title" id="ar-res-score">0</div>
        <div class="ar-sub" id="ar-res-best"></div>
        <div class="ar-stats" id="ar-res-stats"></div>
        <div class="ar-row"><button id="ar-again" class="ar-btn go" type="button"><span>↻ Again</span></button><button id="ar-change" class="ar-btn" type="button"><span>Difficulty</span></button></div>
      </div>`;
    document.body.appendChild(root);

    const diffs = $('ar-diffs');
    Object.keys(Core.DIFFICULTIES).forEach((k) => {
      const d = Core.DIFFICULTIES[k];
      const b = el('button', { type: 'button', className: 'ar-btn ar-diff alt' }, `<span>${d.label}<small>${d.axes} axis${d.axes > 1 ? 'es' : ''} · ${d.notes} targets · ${d.approachTime.toFixed(1)}s</small></span>`);
      b.dataset.diff = k;
      b.addEventListener('click', () => selectDifficulty(k));
      diffs.appendChild(b);
    });
    $('ar-start').addEventListener('click', startRound);
    $('ar-again').addEventListener('click', startRound);
    $('ar-change').addEventListener('click', showPanel);
    $('ar-exit').addEventListener('click', exitTrainer);
    return root;
  }

  function selectDifficulty(k) {
    S.diff = k;
    document.querySelectorAll('#ar-diffs .ar-diff').forEach((b) => b.classList.toggle('sel', b.dataset.diff === k));
    const best = loadBest()[k];
    $('ar-best').textContent = best ? `Best ${Core.DIFFICULTIES[k].label}: ${best.letter} · ${fmt(best.score)}` : `No best yet on ${Core.DIFFICULTIES[k].label}`;
  }

  function showPanel() {
    S.phase = 'ready';
    $('ar-results').classList.add('hidden');
    $('ar-panel').classList.remove('hidden');
    $('ar-hud').style.display = 'none';
    clearGhosts();
    selectDifficulty(S.diff);
  }

  function updateHud() {
    $('ar-score').textContent = fmt(S.total);
    $('ar-combo').textContent = S.combo >= 2 ? `COMBO x${S.combo}` : '';
    $('ar-prog').firstElementChild.style.width = (S.chart.length ? (S.graded / S.chart.length) * 100 : 0) + '%';
  }

  function popGrade(res) {
    const pop = $('ar-pop');
    pop.querySelector('b').textContent = GRADE_LABEL[res.grade];
    pop.querySelector('b').style.color = GRADE_COLOR[res.grade];
    pop.querySelector('small').textContent = res.grade === 'miss' ? `nose ${res.forwardDegrees}° off` : `nose ${res.forwardDegrees}° · roll ${res.rollDegrees}°`;
    pop.classList.remove('show'); void pop.offsetWidth; pop.classList.add('show');
  }

  function flashCount(text) {
    const c = $('ar-count');
    c.textContent = text;
    c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
  }

  // ---------------------------------------------------------------- ronda
  function clearGhosts() {
    if (!S) return;
    S.ghosts.forEach((g) => { g.visible = false; });
    S.active = [];
  }

  function startRound() {
    const cfg = Core.DIFFICULTIES[S.diff];
    S.cfg = cfg;
    S.chart = Core.generateChart(S.diff).map((n) => Object.assign(n, { graded: false, ghost: null }));
    S.total = 0; S.combo = 0; S.maxCombo = 0; S.graded = 0;
    S.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    S.active = [];
    Core.resetRotation(S.rot); S.prevQ.copy(S.rot.q); S.acc = 0; S.simT = 0;
    clearGhosts();
    $('ar-panel').classList.add('hidden');
    $('ar-results').classList.add('hidden');
    $('ar-hud').style.display = 'block';
    updateHud();
    S.phase = 'countdown'; S.cdLeft = COUNTDOWN; S.cdShown = 0;
  }

  function acquireGhost() {
    return S.ghosts.find((g) => !g.visible) || null;
  }

  function applyGrade(note, res) {
    note.graded = true; S.graded++;
    S.counts[res.grade]++; S.total += res.points;
    if (res.grade !== 'miss') { S.combo++; S.maxCombo = Math.max(S.maxCombo, S.combo); } else S.combo = 0;
    popGrade(res); updateHud();
    if (note.ghost) { note.ghost.visible = false; note.ghost = null; }
  }

  function endRound() {
    S.phase = 'results';
    const max = S.chart.length * 300;
    const pct = max > 0 ? Math.round((S.total / max) * 100) : 0;
    const letter = Core.pctToLetter(pct);
    const best = loadBest(), prev = best[S.diff];
    const isNew = !prev || S.total > prev.score;
    if (isNew) { best[S.diff] = { score: S.total, letter, pct }; saveBest(best); }
    $('ar-res-ctx').textContent = `Air Roll · ${S.cfg.label}`;
    $('ar-res-letter').textContent = letter;
    $('ar-res-score').textContent = `${pct}% · ${fmt(S.total)}`;
    $('ar-res-best').textContent = isNew ? 'NEW BEST!' : `Best: ${prev.letter} · ${fmt(prev.score)}`;
    $('ar-res-stats').innerHTML = ['perfect', 'great', 'good', 'miss'].map((g) => `<div><b style="color:${GRADE_COLOR[g]}">${S.counts[g]}</b><small>${GRADE_LABEL[g]}</small></div>`).join('')
      + `<div style="grid-column:1/-1"><small>MAX COMBO </small><b style="display:inline">${S.maxCombo}</b></div>`;
    $('ar-hud').style.display = 'none';
    $('ar-results').classList.remove('hidden');
  }

  // ---------------------------------------------------------------- entrada y bucle
  const _input = { pitch: 0, yaw: 0, roll: 0 };

  // Se ejecuta tras readControls: toma pitch/yaw/roll y neutraliza lo demás (motor, salto, derrape) mientras se entrena.
  function onControls(ctl) {
    _input.pitch = ctl.pitch; _input.yaw = ctl.yaw; _input.roll = ctl.roll;
    ctl.throttle = 0; ctl.steer = 0; ctl.jump = false; ctl.handbrake = false;
  }

  let _qRender = null, _fwd = null, _anchor = null, _base = null, _eul = null;

  function stepSim(dt) {
    S.acc += dt;
    while (S.acc >= Core.PHYS_DT) {
      S.prevQ.copy(S.rot.q);
      Core.stepRotation(S.rot, _input, Core.PHYS_DT);
      S.acc -= Core.PHYS_DT;
      if (S.phase === 'playing') {
        S.simT += Core.PHYS_DT;
        gradeDue();
      }
    }
  }

  // Califica los objetivos cuyo instante cayó dentro del paso de física recién calculado (interpolando prev→curr).
  function gradeDue() {
    for (const n of S.active) {
      if (n.graded || S.simT < n.time) continue;
      const a = Math.min(1, Math.max(0, 1 - (S.simT - n.time) / Core.PHYS_DT));
      _qRender.copy(S.prevQ).slerp(S.rot.q, a);
      applyGrade(n, Core.evaluateGrade(_qRender, n.q));
    }
    S.active = S.active.filter((n) => !n.graded);
  }

  function spawnDue() {
    const lead = S.cfg.approachTime;
    for (const n of S.chart) {
      if (n.graded || n.ghost || S.active.includes(n)) continue;
      if (S.simT >= n.time - lead) {
        const g = acquireGhost();
        if (!g) break;
        g.visible = true; n.ghost = g; S.active.push(n);
      }
    }
  }

  function placeGhosts() {
    const lead = S.cfg.approachTime;
    const visT = S.simT + S.acc;
    for (const n of S.active) {
      const p = Math.min(1, Math.max(0, 1 - (n.time - visT) / lead));
      const lane = (n.lane - 1) * S.laneX;
      n.ghost.position.set(_anchor.x + lane * (1 - p), _anchor.y, _anchor.z - S.laneZ * (1 - p));
      n.ghost.quaternion.copy(_base).multiply(n.q);
    }
  }

  function onFrame(dt) {
    if (!active || !S) return;
    dt = Math.min(dt, 0.1);

    // física de rotación (siempre, para poder practicar con el panel abierto)
    stepSim(dt);

    if (S.phase === 'countdown') {
      S.cdLeft -= dt;
      const shown = Math.ceil(S.cdLeft);
      if (shown !== S.cdShown && shown >= 1) { S.cdShown = shown; flashCount(String(shown)); }
      if (S.cdLeft <= 0) { S.phase = 'playing'; S.simT = 0; flashCount('GO'); }
    } else if (S.phase === 'playing') {
      spawnDue();
      if (S.chart.every((n) => n.graded)) { S.phase = 'ending'; S.endT = END_DELAY; }
    } else if (S.phase === 'ending') {
      S.endT -= dt;
      if (S.endT <= 0) endRound();
    }
    placeGhosts();

    // auto: posición fija, orientación = base * relativa (interpolada)
    _qRender.copy(S.prevQ).slerp(S.rot.q, S.acc / Core.PHYS_DT);
    RS.carMesh.position.copy(_anchor);
    RS.carMesh.quaternion.copy(_base).multiply(_qRender);

    // sombra del auto flotando (game.js la calculó con la posición física vieja)
    if (S.scene.carShadow) {
      const U = RS.UU_TO_M, k = Math.min(_anchor.y / 15, 1);
      _fwd.set(1, 0, 0).applyQuaternion(RS.carMesh.quaternion);
      S.scene.carShadow.position.set(_anchor.x, 0.02, _anchor.z);
      S.scene.carShadow.rotation.y = Math.atan2(-_fwd.z, _fwd.x);
      const m = S.scene.carShadow.children[0];
      m.scale.set(RS.hb.x * U * (1.3 + k * 0.6), 1, RS.hb.y * U * (1.35 + k * 0.6));
      if (m.material) m.material.opacity = 0.7 * (1 - k * 0.8);
    }

    // cámara fija detrás del auto, mirando hacia -Z (donde viajan los fantasmas)
    const U = RS.UU_TO_M;
    RS.camera.position.set(_anchor.x, _anchor.y + CAM.heightUU * U, _anchor.z + CAM.distUU * U);
    _eul.set(THREE.MathUtils.degToRad(CAM.angleDeg), 0, 0);
    RS.camera.quaternion.setFromEuler(_eul);
  }

  // ---------------------------------------------------------------- ciclo de vida
  function enter() {
    if (active) return;
    RS = window.RS; THREE = RS.THREE;
    active = true;

    _qRender = new THREE.Quaternion(); _fwd = new THREE.Vector3();
    _anchor = new THREE.Vector3(0, ALT_UU * RS.UU_TO_M, 0);
    _base = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);   // X local (nariz) → -Z del mundo
    _eul = new THREE.Euler();

    const carLen = RS.hb.x * RS.UU_TO_M;
    S = {
      phase: 'ready', diff: 'medium', cfg: Core.DIFFICULTIES.medium,
      rot: Core.createRotation(), prevQ: new THREE.Quaternion(), acc: 0, simT: 0,
      chart: [], active: [], ghosts: [], total: 0, combo: 0, maxCombo: 0, graded: 0, counts: {},
      laneX: LANE_X_CARS * carLen, laneZ: LANE_Z_CARS * carLen,
      saved: { paused: RS.sim.paused, noGoal: RS.sim.noGoal },
      scene: stashSceneState(),
    };

    RS.sim.paused = true; RS.sim.noGoal = true;
    RS.ball.visible = false;
    S.scene.hidden.forEach((o) => { o.visible = false; });
    document.body.classList.add('ar-on');

    function buildGhostPool() {
      const template = findCarModel();
      if (!template) return false;
      const need = Math.ceil(Core.DIFFICULTIES.easy.approachTime / 1.1) + 2;
      for (let i = 0; i < Math.min(need, 7); i++) S.ghosts.push(makeGhost(template));
      return true;
    }
    if (!buildGhostPool()) {
      // El GLB del Fennec aún no terminó de cargar: reintentar un rato
      let tries = 0;
      const wait = setInterval(() => {
        if (!active || !S) { clearInterval(wait); return; }
        if (buildGhostPool() || ++tries > 40) clearInterval(wait);
      }, 250);
    }

    buildUI();
    RS.hooks.controls = onControls;
    RS.hooks.frame = onFrame;
    selectDifficulty('medium');
  }

  function exitTrainer() {
    if (!active) return;
    active = false;
    RS.hooks.controls = null; RS.hooks.frame = null;
    S.ghosts.forEach((g) => { RS.scene.remove(g); (g.userData.mats || []).forEach((m) => m.dispose()); });
    S.scene.hidden.forEach((o) => { o.visible = true; });
    RS.ball.visible = S.scene.ballVisible;
    RS.sim.paused = S.saved.paused; RS.sim.noGoal = S.saved.noGoal;
    document.body.classList.remove('ar-on');
    const root = $('ar-root'); if (root) root.remove();
    try { RS.kickoff(); } catch (e) { console.warn('[AirRoll] kickoff falló:', e); }
    S = null;
  }

  function launch() {
    const go = () => enter();
    if (window.RS) go(); else window.addEventListener('rs-ready', go, { once: true });
  }

  // ---------------------------------------------------------------- arranque: botón en el menú de inicio
  function boot() {
    document.head.appendChild(el('style', null, css));
    const menu = $('start-menu');
    if (!menu) return;
    const b = el('button', { type: 'button', id: 'ar-button' }, '<span>AIR ROLL TRAINER</span>');
    const sec = el('div', { className: 'menu-section' });
    sec.appendChild(b); menu.appendChild(sec);
    b.addEventListener('click', () => { menu.remove(); launch(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.AirRollTrainer = { launch, exit: exitTrainer, isActive: () => active };
})();
