// Medidor de boost circular estilo RL. Solo lectura: usa RS.getState() (sin tocar game.js) y solo escribe el DOM cuando cambia el valor.
(function () {
  'use strict';
  const C = 2 * Math.PI * 48, ARC = C * 0.75;   // arco de 270° con la abertura abajo
  const el = document.createElement('div'); el.id = 'rl-boost';
  el.innerHTML = '<svg viewBox="0 0 120 120"><g transform="rotate(135 60 60)" fill="none" stroke-width="11" stroke-linecap="butt">' +
    '<circle class="trk" cx="60" cy="60" r="48" stroke-dasharray="' + ARC + ' ' + C + '"/>' +
    '<circle class="fil" cx="60" cy="60" r="48" stroke-dasharray="0 ' + C + '"/></g></svg><div class="num">0</div><div class="lbl">BOOST</div>';
  document.body.appendChild(el);
  const fil = el.querySelector('.fil'), num = el.querySelector('.num');
  let last = -1, burnT = 0;
  (function loop() {
    requestAnimationFrame(loop);
    const RS = window.RS, g = window.__gym;
    const on = !!(RS && !document.getElementById('start-menu') && !(g && g.state && g.state.phase === 'menu'));
    if (el.classList.contains('show') !== on) el.classList.toggle('show', on);
    if (!on) return;
    let v = RS.getInfBoost && RS.getInfBoost() ? 100 : Math.max(0, Math.min(100, Math.round(RS.getState().boost)));
    if (v === last) { if (burnT && performance.now() - burnT > 120) { burnT = 0; el.classList.remove('burn'); } return; }
    if (v < last) { burnT = performance.now(); el.classList.add('burn'); }
    last = v;
    fil.setAttribute('stroke-dasharray', (ARC * v / 100).toFixed(1) + ' ' + C.toFixed(1));
    num.textContent = v;
    el.classList.toggle('low', v <= 20);
  })();
})();

// Indicador de ball cam (abajo a la izquierda): punto rojo + BALL CAM / PRESS C TO TOGGLE.
(function () {
  const el = document.createElement('div'); el.id = 'rl-ballcam';
  el.innerHTML = '<i></i><div><b>BALL CAM</b><small>PRESS C TO TOGGLE</small></div>';
  document.body.appendChild(el);
  const label = el.querySelector('b');
  let lastOn = null, lastShow = null;
  (function loop() {
    requestAnimationFrame(loop);
    const RS = window.RS, g = window.__gym;
    const show = !!(RS && !document.getElementById('start-menu') && !(g && g.state && g.state.phase === 'menu'));
    if (show !== lastShow) { lastShow = show; el.classList.toggle('show', show); }
    if (!show) return;
    const on = !!RS.cam.ballCam;
    if (on !== lastOn) { lastOn = on; el.classList.toggle('off', !on); label.textContent = on ? 'BALL CAM' : 'CAR CAM'; }
  })();
})();

// Chat estilo RL: abajo a la izquierda, texto pequeño, nombre con el color del equipo, se desvanece solo.
(function () {
  const box = document.createElement('div'); box.id = 'rl-chat'; document.body.appendChild(box);
  window.RLChat = { say(name, team, text) {
    const r = document.createElement('div'); r.className = 'row';
    const n = document.createElement('b'); n.className = team === 0 ? 'b' : 'o'; n.textContent = name + ': ';
    r.appendChild(n); r.appendChild(document.createTextNode(text)); box.appendChild(r);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => r.classList.add('out'), 4200); setTimeout(() => r.remove(), 5000);
  } };
})();
