// Reglas mínimas de partido: gol, pelota fuera, saque inicial y banner (toast).
// El gimnasio las extiende con SIM.holdKickoff / HOOKS.kickoff.
import { GOAL_HALF_WIDTH, GOAL_HEIGHT } from '../config.js';
import { spawnPose } from './spawns.js';

export function createMatchFlow({ Module, carId, sim: SIM, hooks: HOOKS, state, goalExplode }) {
  const GOAL_HW = GOAL_HALF_WIDTH, GOAL_H = GOAL_HEIGHT;
  // Gol y pelota fuera: no hay forma de fijar la pelota en el .wasm (solo resetBall), así que si cruza la línea
  // dentro del arco es gol, y si se escapa por un hueco se reinicia el saque.
  let goalTimer = 0, stuckT = 0;
  const toast = document.createElement('div');
  toast.id = 'rs-toast';   // estilo de banner de gol en rl_look.css
  toast.style.cssText = 'position:fixed;top:14%;left:50%;transform:translateX(-50%);z-index:40;padding:10px 26px;border-radius:8px;' +
    'font:700 28px sans-serif;letter-spacing:3px;color:#fff;background:rgba(0,0,0,0.45);text-shadow:0 0 12px #6cf;display:none;pointer-events:none';
  document.body.appendChild(toast);
  let toastT = 0;
  function showToast(msg, secs) { toast.textContent = msg; toast.className = /GOL|GOAL/i.test(msg) ? 'goal' : 'note'; toast.style.display = 'block'; toastT = secs; }
  function kickoff() {
    if (SIM.holdKickoff) return;   // gimnasio: partido terminado (forfeit incluido) o práctica; nada reinicia el juego
    Module.resetBall();
    { const p = spawnPose(0, 0); Module.setCarPose(carId, p.x, p.y, p.z, p.yaw, 0, 0, 0); }   // spawn exacto de RL (el de bots/gimnasio lo recoloca en el hook)
    // Refrescar el snapshot ya: si el sim está en pausa (cuenta regresiva) no habría ticks y checkBall
    // seguiría viendo la pelota vieja dentro del arco -> gol repetido -> la cuenta se reiniciaba (3-2-3-2...).
    try { state.snapshotBoth(); } catch (e) { /* sin snapshot: queda el guard de pausa */ }
    if (HOOKS.kickoff) HOOKS.kickoff();
  }
  function checkBall(dt) {
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) toast.style.display = 'none'; }
    if (goalTimer > 0) { goalTimer -= dt; if (goalTimer <= 0) kickoff(); return; }
    if (SIM.paused) return;   // cuenta regresiva del saque: no evaluar gol/pelota fuera con estado viejo
    const b = state.curr.ballPos, r = 91.25, ay = Math.abs(b.y);
    const inMouth = Math.abs(b.x) < GOAL_HW && b.z < GOAL_H;
    // En el .wasm una rampa tapa la entrada del arco a ras de piso (la pelota se frena en |y|≈5100),
    // así que el gol se cuenta al llegar a la línea dentro de la boca del arco.
    // Regla de Rocket League: la pelota ENTERA debe cruzar la línea de gol (centro más allá de 5120 + radio). Mientras está a medias
    // ("half in net") sigue viva. Excepción por el quirk del .wasm: si queda casi quieta a medias dentro de la boca más de 1.2 s se da por gol.
    const v = state.curr.ballVel, speed = Math.hypot(v.x, v.y, v.z);
    const full = inMouth && ay > 5120 + r;
    if (inMouth && ay > 5035 && speed < 150) stuckT += dt; else stuckT = 0;
    if (full || stuckT > 1.2) { stuckT = 0; showToast('¡GOL!', 1.6); goalTimer = 1.6; goalExplode(b.y > 0); }
    else if (inMouth && ay > 5035) { /* half in net: sigue el juego */ }
    else if (ay > 5120 + r) { showToast('Pelota fuera: nuevo saque', 1.2); kickoff();
    } else if (Math.abs(b.x) > 4400 || b.z > 2400 || b.z < -150) {
      showToast('Pelota fuera: nuevo saque', 1.2); kickoff();
    }
  }

  return { kickoff, checkBall, showToast, isGoalPause: () => goalTimer > 0 };
}
