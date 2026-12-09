// Soporte de mando (PS4 DualShock 4 / mapeo estándar de Gamepad API) + menú de ajustes
// estilo Rocket League dibujado con la estética ImGui de CustomUI.

import { getMapScale, setMapScale, MAP_SCALE_MIN, MAP_SCALE_MAX, MAP_SCALE_DEFAULT } from '../scene/map.js';
import { cameraSettings, saveCameraSettings, restoreCameraDefaults, resetMalikCamera, cam as camState } from '../scene/camera-rig.js';

const PS4_BUTTONS = ['Cross ✕', 'Circle ○', 'Square □', 'Triangle △', 'L1', 'R1', 'L2', 'R2',
  'Share', 'Options', 'L3', 'R3', 'D-Pad ↑', 'D-Pad ↓', 'D-Pad ←', 'D-Pad →', 'PS', 'Touchpad'];
const btnName = (i) => (i < 0 ? '— Unbound —' : PS4_BUTTONS[i] ?? `Button ${i}`);

const ACTIONS = [
  ['throttle', 'Accelerate'],
  ['reverse', 'Brake / Reverse'],
  ['jump', 'Jump'],
  ['boost', 'Boost'],
  ['powerslide', 'Powerslide'],
  ['airroll', 'Air Roll (Free)'],
  ['airrollL', 'Air Roll Left'],
  ['airrollR', 'Air Roll Right'],
  ['ballcam', 'Ball Cam'],
  ['reset', 'Reset Ball'],
  ['menu', 'Pause Menu'],
];

const DEFAULTS = {
  deadzone: 0.15,
  dodgeDeadzone: 0.5,
  steerSens: 1.0,
  aerialSens: 1.0,
  invertPitch: false,
  vibration: true,
  vibrationIntensity: 0.6,
  bindings: {
    throttle: 7, reverse: 6, jump: 0, boost: 1, powerslide: 2, airroll: 2,
    airrollL: 4, airrollR: 5, ballcam: 3, reset: 8, menu: 9,
  },
};

const STORE_KEY = 'rocketsim.controller.v1';
let settings = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (s) return { ...DEFAULTS, ...s, bindings: { ...DEFAULTS.bindings, ...(s.bindings || {}) } };
  } catch (_) {}
  return structuredClone(DEFAULTS);
}
function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)); } catch (_) {} }

// ---------- lectura del mando ----------
const out = {
  connected: false, id: '', throttle: 0, steer: 0, yaw: 0, pitch: 0, roll: 0,
  jump: false, boost: false, handbrake: false, resetPressed: false, camPressed: false,
  raw: { lx: 0, ly: 0, rx: 0, ry: 0, buttons: [] },
};
let prevButtons = [];
let menuOpen = false;
let rebinding = null; // nombre de acción esperando botón
let lastBoost = false;

function applyDeadzone(x, y, dz) {
  const mag = Math.hypot(x, y);
  if (mag < dz) return [0, 0];
  const scaled = Math.min((mag - dz) / (1 - dz), 1) / mag;
  return [x * scaled, y * scaled];
}
const pressedVal = (gp, i) => (i >= 0 && gp.buttons[i] ? gp.buttons[i].value || (gp.buttons[i].pressed ? 1 : 0) : 0);
const isDown = (gp, i) => i >= 0 && !!gp.buttons[i]?.pressed;

function getPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) if (p && p.connected) return p;
  return null;
}

export function pollGamepad() {
  const gp = getPad();
  out.resetPressed = false; out.camPressed = false;
  if (!gp) {
    if (out.connected) { out.connected = false; updateStatus(); }
    return out;
  }
  if (!out.connected || out.id !== gp.id) { out.connected = true; out.id = gp.id; updateStatus(); }

  const b = settings.bindings;
  const justPressed = (i) => isDown(gp, i) && !prevButtons[i];

  // Reasignación: el primer botón nuevo presionado se asigna a la acción.
  if (rebinding) {
    for (let i = 0; i < gp.buttons.length; i++) {
      if (justPressed(i)) { b[rebinding] = i; rebinding = null; save(); renderMenu(); break; }
    }
  } else if (justPressed(b.menu)) {
    if (menuOpen || !window.RLMenus) toggleMenu(); else window.RLMenus.escape();
  }

  if (menuOpen && !rebinding) { if (justPressed(4)) switchTab(-1); else if (justPressed(5)) switchTab(1); if (justPressed(1)) toggleMenu(false); }

  const [lx, ly] = applyDeadzone(gp.axes[0] || 0, gp.axes[1] || 0, settings.deadzone);
  out.raw.lx = gp.axes[0] || 0; out.raw.ly = gp.axes[1] || 0;
  out.raw.rx = gp.axes[2] || 0; out.raw.ry = gp.axes[3] || 0;
  out.raw.buttons = gp.buttons.map((x) => x.pressed);

  if (menuOpen) {
    zero();
  } else {
    const steerIn = Math.max(-1, Math.min(1, lx * settings.steerSens));
    const aerX = Math.max(-1, Math.min(1, lx * settings.aerialSens));
    const aerY = Math.max(-1, Math.min(1, ly * settings.aerialSens));
    out.throttle = pressedVal(gp, b.throttle) - pressedVal(gp, b.reverse);
    out.steer = steerIn;
    const freeRoll = isDown(gp, b.airroll);
    out.yaw = freeRoll ? 0 : aerX;
    out.roll = freeRoll ? aerX : 0;
    if (isDown(gp, b.airrollL)) out.roll = -1;
    if (isDown(gp, b.airrollR)) out.roll = 1;
    out.pitch = settings.invertPitch ? -aerY : aerY;
    out.jump = isDown(gp, b.jump);
    out.boost = isDown(gp, b.boost);
    out.handbrake = isDown(gp, b.powerslide);
    out.resetPressed = justPressed(b.reset);
    out.camPressed = justPressed(b.ballcam);
    // si no hay stick, deja que el teclado mande (steer/yaw 0 → no override)
    if (out.steer === 0) out.yaw = out.yaw || 0;

    if (out.boost && !lastBoost) rumble(0.15, 0.5, 80);
    if (out.resetPressed) rumble(0.6, 0.6, 160);
  }
  lastBoost = out.boost;
  prevButtons = gp.buttons.map((x) => x.pressed);
  if (menuOpen) drawVisualizer();
  return out;
}
function zero() {
  out.throttle = out.steer = out.yaw = out.pitch = out.roll = 0;
  out.jump = out.boost = out.handbrake = false;
}

function rumble(weak, strong, ms) {
  if (!settings.vibration) return;
  const gp = getPad();
  const act = gp && gp.vibrationActuator;
  if (!act || !act.playEffect) return;
  const k = settings.vibrationIntensity;
  act.playEffect('dual-rumble', { duration: ms, weakMagnitude: weak * k, strongMagnitude: strong * k }).catch(() => {});
}

// ---------- UI estilo CustomUI (ImGui) ----------
let root, body, descEl, statusEl, activeTab = 'gameplay';
const TABS = [['gameplay', 'Gameplay'], ['camera', 'Camera'], ['controls', 'Controls'], ['bindings', 'Bindings'], ['pad', 'Controller'], ['interface', 'Interface'], ['video', 'Video']];
function switchTab(d) { const i = TABS.findIndex((t) => t[0] === activeTab); activeTab = TABS[(i + d + TABS.length) % TABS.length][0]; rebinding = null; renderMenu(); }

// Ajustes de interfaz (Interface/Video): se guardan aparte y se aplican con clases/variables CSS.
const UI_KEY = 'rocketgym.ui.v1', UI_DEFAULTS = { scale: 1, boost: true, ballcam: true, vignette: true };
let uiSet = (() => { try { return { ...UI_DEFAULTS, ...(JSON.parse(localStorage.getItem(UI_KEY) || 'null') || {}) }; } catch (_) { return { ...UI_DEFAULTS }; } })();
function applyUi() {
  const r = document.documentElement;
  r.style.setProperty('--hud-scale', uiSet.scale);
  document.body.classList.toggle('ui-noboost', !uiSet.boost);
  document.body.classList.toggle('ui-noballcam', !uiSet.ballcam);
  document.body.classList.toggle('ui-novig', !uiSet.vignette);
  try { localStorage.setItem(UI_KEY, JSON.stringify(uiSet)); } catch (_) {}
}
if (document.body) applyUi(); else document.addEventListener('DOMContentLoaded', applyUi);
const DESC = {
  infboost: 'Infinite boost for training. Also toggled with the B key.',
  deadzone: 'Stick movement below this value is ignored.', dodgeDeadzone: 'How far the stick must move to dodge in a direction.',
  steerSens: 'Adjusts how sensitive steering is on the ground.', aerialSens: 'Adjusts how sensitive the stick is in the air.',
  invertPitch: 'Inverts the up and down direction of aerial pitch.', vibration: 'Turns controller vibration on or off.', vibrationIntensity: 'Adjusts the strength of controller vibration.',
  fov: 'Adjusts the field of view of the camera.', distance: 'Adjusts how far the camera sits from the car.', height: 'Adjusts how high the camera sits above the car.',
  angle: 'Adjusts the tilt of the camera.', stiffness: 'Adjusts how tightly the camera follows the car.', swivelSpeed: 'Adjusts how fast the camera swivels.',
  transitionSpeed: 'Adjusts how fast the camera moves between ball cam and car cam.', invertSwivel: 'Inverts the vertical direction of camera swivel.',
  shake: 'Turns camera shake on or off.', toggleBallCam: 'Ball cam toggles with one press instead of being held.', ballCam: 'Starts each session with ball cam enabled.',
  mapscale: 'Adjusts the resolution of the arena. Lower it if the game runs slowly.',
  uiscale: 'Adjusts the overall size of the HUD elements.', uiboost: 'Shows or hides the boost meter.', uiballcam: 'Shows or hides the ball cam indicator.', uivig: 'Shows or hides the darkened screen edges.',
};
const D = (k) => ` data-desc="${(DESC[k] || '').replace(/"/g, '&quot;')}"`;
function uiSliderHTML(key, label, min, max, step, fmt) {
  const v = uiSet[key], pct = ((v - min) / (max - min)) * 100;
  return `<div class="cui-row"${D('uiscale')}><label>${label}</label><div class="cui-slider" style="--p:${pct}%"><input type="range" data-ui="${key}" min="${min}" max="${max}" step="${step}" value="${v}"><span class="cui-val">${fmt(v)}</span></div></div>`;
}
function uiCheckHTML(key, label, dk) { return `<label class="cui-check"${D(dk)}><span class="lb">${label}</span><input type="checkbox" data-ui="${key}" ${uiSet[key] ? 'checked' : ''}><span></span></label>`; }

function updateStatus() {
  if (!statusEl) statusEl = document.getElementById('pad-status');
  if (!statusEl) return;
  statusEl.textContent = out.connected ? `🎮 ${out.id.split('(')[0].trim()} conectado` : '';
  statusEl.style.display = out.connected ? 'block' : 'none';
  if (out.connected) rumble(0.3, 0.3, 120);
}

export const isOptionsOpen = () => menuOpen;
export function toggleMenu(force) {
  menuOpen = force ?? !menuOpen;
  rebinding = null;
  root.classList.toggle('open', menuOpen);
  if (menuOpen) renderMenu();
}

const SLIDERS = {
  controls: [
    ['deadzone', 'Controller Deadzone', 0, 0.5, 0.01],
    ['dodgeDeadzone', 'Dodge Deadzone', 0, 1, 0.01],
    ['steerSens', 'Steering Sensitivity', 0.1, 5, 0.05],
    ['aerialSens', 'Aerial Sensitivity', 0.1, 5, 0.05],
  ],
  pad: [['vibrationIntensity', 'Vibration Intensity', 0, 1, 0.05]],
};

function sliderHTML([key, label, min, max, step]) {
  const v = settings[key];
  const pct = ((v - min) / (max - min)) * 100;
  return `<div class="cui-row"${D(key)}><label>${label}</label>
    <div class="cui-slider" style="--p:${pct}%">
      <input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${v}">
      <span class="cui-val">${Number(v).toFixed(2)}</span>
    </div></div>`;
}
const CAM_SLIDERS = [['fov', 'FOV', 60, 110, 1], ['distance', 'Distance', 100, 400, 10], ['height', 'Height', 40, 200, 10], ['angle', 'Angle', -15, 0, 1],
  ['stiffness', 'Stiffness', 0, 1, 0.05], ['swivelSpeed', 'Swivel Speed', 1, 10, 0.1], ['transitionSpeed', 'Transition Speed', 0.1, 2, 0.1]];
const CAM_CHECKS = [['invertSwivel', 'Invert Swivel Pitch'], ['shake', 'Camera Shake'], ['toggleBallCam', 'Toggle Ball Cam'], ['ballCam', 'Ball Cam Default']];
function camSliderHTML([key, label, min, max, step]) {
  const v = cameraSettings[key], pct = ((v - min) / (max - min)) * 100;
  return `<div class="cui-row"${D(key)}><label>${label}</label><div class="cui-slider" style="--p:${pct}%">
    <input type="range" data-cam="${key}" min="${min}" max="${max}" step="${step}" value="${v}"><span class="cui-val">${Number(v).toFixed(step < 1 ? 2 : 0)}</span></div></div>`;
}
function camCheckHTML(key, label) {
  return `<label class="cui-check"${D(key)}><span class="lb">${label}</span><input type="checkbox" data-cam="${key}" ${cameraSettings[key] ? 'checked' : ''}><span></span></label>`;
}
function checkHTML(key, label) {
  return `<label class="cui-check"${D(key)}><span class="lb">${label}</span><input type="checkbox" data-key="${key}" ${settings[key] ? 'checked' : ''}><span></span></label>`;
}

function renderMenu() {
  if (!body) return;
  root.querySelectorAll('.cui-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === activeTab));
  if (descEl) descEl.textContent = '';
  let h = '';
  if (activeTab === 'gameplay') {
    h += `<div class="cui-sep">Gameplay</div>`;
    h += `<label class="cui-check"${D('infboost')}><span class="lb">Infinite Boost (B)</span><input type="checkbox" data-infboost="1" ${window.RGInfBoost && window.RGInfBoost.get() ? 'checked' : ''}><span></span></label>`;
    h += camCheckHTML('ballCam', 'Ball Cam Default') + camCheckHTML('toggleBallCam', 'Toggle Ball Cam');
  } else if (activeTab === 'camera') {
    h += `<div class="cui-sep">Camera</div>`;
    h += CAM_SLIDERS.map(camSliderHTML).join('') + camCheckHTML('invertSwivel', 'Invert Swivel Pitch') + camCheckHTML('shake', 'Camera Shake');
    h += `<div class="cui-info">C = ball cam · middle click or R3 = rear view · right stick = look around.</div>`;
  } else if (activeTab === 'controls') {
    h += `<div class="cui-sep">Controls</div>`;
    h += SLIDERS.controls.map(sliderHTML).join('');
    h += checkHTML('invertPitch', 'Invert Aerial Pitch');
    h += `<div class="cui-sep">Input Viewer</div><canvas id="cui-vis" width="440" height="130"></canvas>`;
  } else if (activeTab === 'bindings') {
    h += `<div class="cui-sep">Button Mapping</div>`;
    h += ACTIONS.map(([k, l]) => `<div class="cui-bind"><span>${l}</span>
      <button class="cui-btn ${rebinding === k ? 'waiting' : ''}" data-bind="${k}">
      ${rebinding === k ? 'Press a button…' : btnName(settings.bindings[k])}</button>
      <button class="cui-btn small" data-unbind="${k}" title="Clear">✕</button></div>`).join('');
  } else if (activeTab === 'pad') {
    h += `<div class="cui-sep">Controller</div>`;
    h += `<div class="cui-info">${out.connected ? `Connected: <b>${out.id}</b>` : 'No controller detected. Connect your PS4 controller by USB or Bluetooth and press any button.'}</div>`;
    h += checkHTML('vibration', 'Controller Vibration');
    h += SLIDERS.pad.map(sliderHTML).join('');
    h += `<button class="cui-btn" data-test="1">Test Vibration</button>`;
  } else if (activeTab === 'interface') {
    h += `<div class="cui-sep">Interface</div>`;
    h += uiSliderHTML('scale', 'HUD Scale', 0.6, 1.4, 0.05, (v) => Math.round(v * 100) + '%');
    h += uiCheckHTML('boost', 'Show Boost Meter', 'uiboost') + uiCheckHTML('ballcam', 'Show Ball Cam Indicator', 'uiballcam');
  } else {
    h += `<div class="cui-sep">Video</div>`;
    { const m = getMapScale(), pct = ((m - MAP_SCALE_MIN) / (MAP_SCALE_MAX - MAP_SCALE_MIN)) * 100;
      h += `<div class="cui-row"${D('mapscale')}><label>Map Resolution</label><div class="cui-slider" style="--p:${pct}%">
        <input type="range" data-mapscale="1" min="${MAP_SCALE_MIN}" max="${MAP_SCALE_MAX}" step="10" value="${m}"><span class="cui-val">${m}%</span></div></div>`; }
    h += uiCheckHTML('vignette', 'Screen Vignette', 'uivig');
  }
  body.innerHTML = h;
  const act = root.querySelector('.cui-tab.active'); if (act && act.scrollIntoView) act.scrollIntoView({ inline: 'center', block: 'nearest' });
  drawVisualizer();
}

function drawVisualizer() {
  const c = document.getElementById('cui-vis');
  if (!c) return;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  const stick = (cx, x, y, label) => {
    g.strokeStyle = 'rgba(118,142,178,.5)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(cx, 60, 45, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(44,128,214,.55)';
    g.beginPath(); g.arc(cx, 60, 45 * settings.deadzone, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#dce8f7';
    g.beginPath(); g.arc(cx + x * 45, 60 + y * 45, 7, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#8ea3bd'; g.font = '11px system-ui'; g.textAlign = 'center';
    g.fillText(label, cx, 122);
  };
  stick(60, out.raw.lx, out.raw.ly, 'Left Stick');
  stick(170, out.raw.rx, out.raw.ry, 'Right Stick');
  const bs = out.raw.buttons || [];
  for (let i = 0; i < 16; i++) {
    const x = 240 + (i % 6) * 33, y = 18 + Math.floor(i / 6) * 34;
    g.fillStyle = bs[i] ? '#dce8f7' : '#08111f';
    g.strokeStyle = 'rgba(118,142,178,.5)';
    g.fillRect(x, y, 29, 26); g.strokeRect(x, y, 29, 26);
    g.fillStyle = bs[i] ? '#0a2344' : '#8ea3bd'; g.font = '9px system-ui';
    g.fillText((PS4_BUTTONS[i] || '').split(' ')[0].slice(0, 5), x + 14.5, y + 16);
  }
}

export function initControllerUI() {
  if (root) return;
  root = document.createElement('div');
  root.id = 'cui-root';
  root.innerHTML = `<div class="cui-window">
    <div class="cui-title"><span>Options</span><button data-close="1" aria-label="Close"><svg viewBox="0 0 16 16" width="1em" height="1em"><path d="M2 2l12 12M14 2L2 14" stroke="currentColor" stroke-width="1.4" fill="none"/></svg></button></div>
    <div class="cui-tabs"><i class="cui-hint">L1</i>${TABS.map(([k, l]) => `<button class="cui-tab" data-tab="${k}">${l}</button>`).join('')}<i class="cui-hint">R1</i></div>
    <div class="cui-body"></div>
    <div class="cui-footer"><button class="cui-act" data-close="1"><b class="dot b"></b>Back</button><button class="cui-act" data-reset="1"><b class="dot r"></b>Default</button><span class="cui-desc"></span></div></div>`;
  document.body.appendChild(root);
  body = root.querySelector('.cui-body'); descEl = root.querySelector('.cui-desc');
  applyUi();

  const gear = document.createElement('button');
  gear.id = 'cui-gear'; gear.textContent = '⚙'; gear.title = 'Pause';
  gear.addEventListener('click', () => { if (window.RLMenus) window.RLMenus.escape(); else toggleMenu(); });
  document.body.appendChild(gear);

  root.addEventListener('input', (e) => {
    if (e.target.dataset.infboost) { if (window.RGInfBoost) window.RGInfBoost.set(e.target.checked); return; }
    if (e.target.dataset.mapscale) {
      const v = setMapScale(parseFloat(e.target.value)), sl = e.target.parentElement;
      sl.style.setProperty('--p', ((v - MAP_SCALE_MIN) / (MAP_SCALE_MAX - MAP_SCALE_MIN)) * 100 + '%');
      sl.querySelector('.cui-val').textContent = v + '%';
      return;
    }
    if (e.target.dataset.ui) {
      const uk = e.target.dataset.ui;
      if (e.target.type === 'checkbox') uiSet[uk] = e.target.checked;
      else { uiSet[uk] = parseFloat(e.target.value); const sl = e.target.parentElement; sl.style.setProperty('--p', ((uiSet[uk] - e.target.min) / (e.target.max - e.target.min)) * 100 + '%'); sl.querySelector('.cui-val').textContent = Math.round(uiSet[uk] * 100) + '%'; }
      applyUi(); return;
    }
    const ck = e.target.dataset.cam;
    if (ck) {
      if (e.target.type === 'checkbox') cameraSettings[ck] = e.target.checked;
      else {
        cameraSettings[ck] = parseFloat(e.target.value);
        const sl = e.target.parentElement;
        sl.style.setProperty('--p', ((cameraSettings[ck] - e.target.min) / (e.target.max - e.target.min)) * 100 + '%');
        sl.querySelector('.cui-val').textContent = cameraSettings[ck].toFixed(e.target.step < 1 ? 2 : 0);
      }
      saveCameraSettings(); resetMalikCamera();
      if (ck === 'ballCam') camState.ballCam = cameraSettings.ballCam;
      return;
    }
    const k = e.target.dataset.key; if (!k) return;
    if (e.target.type === 'checkbox') settings[k] = e.target.checked;
    else {
      settings[k] = parseFloat(e.target.value);
      const s = e.target.parentElement;
      s.style.setProperty('--p', ((settings[k] - e.target.min) / (e.target.max - e.target.min)) * 100 + '%');
      s.querySelector('.cui-val').textContent = settings[k].toFixed(2);
    }
    save();
  });
  root.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.tab) { activeTab = t.dataset.tab; rebinding = null; renderMenu(); }
    else if (t.dataset.close) toggleMenu(false);
    else if (t.dataset.bind) { rebinding = t.dataset.bind; renderMenu(); }
    else if (t.dataset.unbind) { settings.bindings[t.dataset.unbind] = -1; save(); renderMenu(); }
    else if (t.dataset.reset) { if (activeTab === 'camera' || activeTab === 'gameplay') restoreCameraDefaults(); else if (activeTab === 'video') { setMapScale(MAP_SCALE_DEFAULT); uiSet.vignette = true; applyUi(); } else if (activeTab === 'interface') { uiSet = { ...UI_DEFAULTS }; applyUi(); } else { settings = structuredClone(DEFAULTS); save(); } renderMenu(); }
    else if (t.dataset.test) rumble(1, 1, 400);
  });
  const showDesc = (e) => { const r = e.target.closest && e.target.closest('[data-desc]'); if (descEl) descEl.textContent = r ? r.dataset.desc : ''; };
  root.addEventListener('mouseover', showDesc); root.addEventListener('focusin', showDesc);
  window.addEventListener('keydown', (e) => { if (menuOpen && !rebinding && (e.code === 'KeyQ' || e.code === 'KeyE' || e.code === 'PageUp' || e.code === 'PageDown')) { switchTab(e.code === 'KeyQ' || e.code === 'PageUp' ? -1 : 1); e.preventDefault(); } });
  window.addEventListener('keydown', (e) => { if (e.code === 'Escape') { if (menuOpen || !window.RLMenus) toggleMenu(); else window.RLMenus.escape(); } });
  window.addEventListener('gamepadconnected', () => pollGamepad());
  window.addEventListener('gamepaddisconnected', () => pollGamepad());
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initControllerUI);
else initControllerUI();
