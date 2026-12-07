// Entradas: teclado, joystick/botones táctiles y mando. readControls() las mezcla en `ctl` una vez por frame.
// Teclas: B boost infinito · R reset balón · C cámara. Boost infinito: ?infboost=0/1 (se recuerda en localStorage).
import { pollGamepad } from './gamepad.js';
import { query } from '../config.js';
import { cameraSettings } from '../scene/camera-rig.js';

export function createControls({ cam, doResetBall }) {
  // ---------- controles (teclado + mobile UI) ----------
  const keys = new Set();
  // Modo boost infinito: ?infboost=0/1 en la URL, tecla B, o el botón del HUD. Se recuerda entre visitas.
  let infBoost = (() => {
    const q = query.get('infboost');
    if (q !== null) return q !== '0';
    try { return localStorage.getItem('infboost') !== '0'; } catch (_) { return true; }
  })();
  const infBtn = document.createElement('button');
  infBtn.id = 'infBoostBtn';
  infBtn.style.cssText = 'margin-left:6px';
  const refreshInfBtn = () => { infBtn.textContent = 'Boost ∞: ' + (infBoost ? 'ON' : 'OFF'); };
  const toggleInfBoost = () => {
    infBoost = !infBoost; refreshInfBoost();
  };
  function refreshInfBoost() {
    refreshInfBtn();
    try { localStorage.setItem('infboost', infBoost ? '1' : '0'); } catch (_) {}
  }
  refreshInfBtn();
  infBtn.addEventListener('click', toggleInfBoost);
  const copyBtnEl = document.getElementById('copyLogBtn');
  if (copyBtnEl) copyBtnEl.insertAdjacentElement('afterend', infBtn);

  window.addEventListener('keydown', e => {
    keys.add(e.code);
    if (e.code === 'KeyB') toggleInfBoost();
    if (e.code === 'KeyR') doResetBall();
    if (e.code === 'KeyC' && !e.repeat) cam.ballCam = cameraSettings.toggleBallCam ? !cam.ballCam : true;
  });
  window.addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyC' && !cameraSettings.toggleBallCam) cam.ballCam = false; });

  // Objeto de controles reutilizado (no se crea uno nuevo cada frame).
  const ctl = { throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false };

  // ---- Mobile touch state (shared with keyboard; mobile overrides when active) ----
  const mobile = {
    // joystick: -1..1
    joyX: 0,   // steer
    joyY: 0,   // throttle (up = accel)
    // discrete buttons
    accel: false,
    decel: false,
    jump: false,
    boost: false,
    handbrake: false,
    airRollL: false,
    airRollR: false,
    // tracking
    joyActive: false,
    joyPointerId: null,
  };

  // Detect / force mobile UI
  const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) ||
    window.matchMedia('(pointer: coarse)').matches;
  if (isTouchDevice) document.body.classList.add('show-mobile-ui');

  // ---- Virtual joystick ----
  const joyZone = document.getElementById('joystick-zone');
  const joyBase = document.getElementById('joystick-base');
  const joyKnob = document.getElementById('joystick-knob');
  const JOY_RADIUS = 55; // px max travel of knob center

  function setKnob(dx, dy) {
    const len = Math.hypot(dx, dy);
    let nx = dx, ny = dy;
    if (len > JOY_RADIUS) {
      nx = (dx / len) * JOY_RADIUS;
      ny = (dy / len) * JOY_RADIUS;
    }
    joyKnob.style.transform = `translate(${nx}px, ${ny}px)`;
    // Normalize to -1..1
    mobile.joyX = nx / JOY_RADIUS;
    mobile.joyY = -ny / JOY_RADIUS; // up = positive throttle
  }

  function resetKnob() {
    joyKnob.style.transform = 'translate(0px, 0px)';
    joyKnob.classList.remove('active');
    mobile.joyX = 0;
    mobile.joyY = 0;
    mobile.joyActive = false;
    mobile.joyPointerId = null;
  }

  function joyStart(e) {
    e.preventDefault();
    e.stopPropagation();
    const t = e.changedTouches ? e.changedTouches[0] : e;
    mobile.joyPointerId = t.identifier !== undefined ? t.identifier : 'mouse';
    mobile.joyActive = true;
    joyKnob.classList.add('active');
    const rect = joyBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    setKnob(t.clientX - cx, t.clientY - cy);
  }

  function joyMove(e) {
    if (!mobile.joyActive) return;
    e.preventDefault();
    const touches = e.changedTouches || [e];
    for (const t of touches) {
      const id = t.identifier !== undefined ? t.identifier : 'mouse';
      if (id !== mobile.joyPointerId) continue;
      const rect = joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      setKnob(t.clientX - cx, t.clientY - cy);
    }
  }

  function joyEnd(e) {
    if (!mobile.joyActive) return;
    const touches = e.changedTouches || [e];
    for (const t of touches) {
      const id = t.identifier !== undefined ? t.identifier : 'mouse';
      if (id === mobile.joyPointerId) {
        resetKnob();
        break;
      }
    }
  }

  if (joyZone) {
    joyZone.addEventListener('touchstart', joyStart, { passive: false });
    joyZone.addEventListener('touchmove', joyMove, { passive: false });
    joyZone.addEventListener('touchend', joyEnd, { passive: false });
    joyZone.addEventListener('touchcancel', joyEnd, { passive: false });
    // mouse support for desktop testing
    joyZone.addEventListener('mousedown', joyStart);
    window.addEventListener('mousemove', joyMove);
    window.addEventListener('mouseup', joyEnd);
  }

  // ---- Action & throttle buttons (pointer events so multi-touch works) ----
  function bindButton(el, onDown, onUp) {
    if (!el) return;
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      onDown();
    };
    const up = (e) => {
      e.preventDefault();
      el.classList.remove('pressed');
      onUp();
    };
    el.addEventListener('touchstart', down, { passive: false });
    el.addEventListener('touchend', up, { passive: false });
    el.addEventListener('touchcancel', up, { passive: false });
    el.addEventListener('mousedown', down);
    el.addEventListener('mouseup', up);
    el.addEventListener('mouseleave', up);
  }

  bindButton(document.getElementById('btn-jump'),
    () => { mobile.jump = true; },
    () => { mobile.jump = false; });
  bindButton(document.getElementById('btn-boost'),
    () => { mobile.boost = true; },
    () => { mobile.boost = false; });
  bindButton(document.getElementById('btn-powerslide'),
    () => { mobile.handbrake = true; },
    () => { mobile.handbrake = false; });
  bindButton(document.getElementById('btn-airroll-l'),
    () => { mobile.airRollL = true; },
    () => { mobile.airRollL = false; });
  bindButton(document.getElementById('btn-airroll-r'),
    () => { mobile.airRollR = true; },
    () => { mobile.airRollR = false; });
  bindButton(document.getElementById('btn-accel'),
    () => { mobile.accel = true; },
    () => { mobile.accel = false; });
  bindButton(document.getElementById('btn-decel'),
    () => { mobile.decel = true; },
    () => { mobile.decel = false; });

  // Prevent the canvas from stealing touches that should go to controls
  const canvasEl = document.getElementById('c');
  if (canvasEl) {
    canvasEl.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  }

  function readControls() {
    // Keyboard base
    let throttle = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    let steer = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);   // + = derecha (la vista ya no está en espejo)
    let roll = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
    let jump = keys.has('Space');
    let boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
    let handbrake = keys.has('ControlLeft') || keys.has('ControlRight');

    // Mobile overrides / additions (combine with keyboard so both work)
    if (mobile.joyActive) {
      // Deadzone
      const dead = 0.12;
      const jx = Math.abs(mobile.joyX) < dead ? 0 : mobile.joyX;
      const jy = Math.abs(mobile.joyY) < dead ? 0 : mobile.joyY;
      steer = jx;           // derecha = +
      throttle = jy;
    }
    // Discrete accel/decel can reinforce or replace stick Y
    if (mobile.accel) throttle = Math.max(throttle, 1);
    if (mobile.decel) throttle = Math.min(throttle, -1);

    if (mobile.airRollL) roll = Math.min(roll, -1);
    if (mobile.airRollR) roll = Math.max(roll, 1);

    jump = jump || mobile.jump;
    boost = boost || mobile.boost;
    handbrake = handbrake || mobile.handbrake;

    let pitch = -throttle;
    let yaw = steer;

    // Mando (PS4 / gamepad estándar)
    const gp = pollGamepad();
    if (gp.connected) {
      if (gp.throttle !== 0) throttle = gp.throttle;
      if (gp.steer !== 0) { steer = gp.steer; yaw = gp.yaw; }
      if (gp.pitch !== 0) pitch = gp.pitch;
      if (gp.roll !== 0) roll = gp.roll;
      jump = jump || gp.jump;
      boost = boost || gp.boost;
      handbrake = handbrake || gp.handbrake;
      if (gp.resetPressed) doResetBall();
      if (gp.camPressed) cam.ballCam = cameraSettings.toggleBallCam ? !cam.ballCam : true;
    }

    ctl.throttle = throttle;
    ctl.steer = steer;
    ctl.roll = roll;
    ctl.pitch = pitch;
    ctl.yaw = yaw;
    ctl.jump = jump;
    ctl.boost = boost;
    ctl.handbrake = handbrake;
  }

  return {
    ctl, keys, readControls,
    getInfBoost: () => infBoost,
    setInfBoost: (v) => { infBoost = !!v; refreshInfBoost(); },
  };
}
