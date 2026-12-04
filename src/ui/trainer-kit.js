// Kit común de los entrenadores (mechanics, shots): ciclo de vida sobre la API de modos (window.RS), botón de menú,
// helpers DOM y pop-ups. El air roll trainer es anterior y trae su propia copia; los nuevos usan esto.
import '../styles/trainer.css';

export const $ = (id) => document.getElementById(id);
export function h(tag, attrs, html) {
  const e = document.createElement(tag);
  if (attrs) Object.assign(e, attrs);
  if (html != null) e.innerHTML = html;
  return e;
}
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Ejecuta cb cuando window.RS existe (el juego lo publica y lanza 'rs-ready'). */
export function whenRS(cb) {
  if (window.RS) cb(window.RS); else window.addEventListener('rs-ready', () => cb(window.RS), { once: true });
}

/** Botón en el menú de inicio. slot = posición en la pila (0 = JUGAR SOLO); color = gradiente CSS. */
export function addMenuButton({ id, label, slot, from, to, onClick }) {
  const menu = $('start-menu');
  if (!menu) return null;
  const b = h('button', { type: 'button', id, className: 'tk-menu-btn' }, `<span>${esc(label)}</span>`);
  b.style.bottom = `calc(var(--stack-base) + ${slot} * (var(--bh) + var(--bgap)))`;
  b.style.background = `linear-gradient(180deg, ${from}, ${to})`;
  const sec = h('div', { className: 'menu-section' });
  sec.appendChild(b); menu.appendChild(sec);
  b.addEventListener('click', () => { menu.remove(); onClick(); });
  return b;
}

/** Pop-up grande reiniciable (clase .tk-pop / .tk-count). */
export function flash(el, html) {
  el.innerHTML = html;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

/**
 * Engancha `fn` al tick de física SIN pisar al dueño actual del hook. bots.js instala RS.hooks.tick de forma asíncrona
 * (tras cargar su manifest) y, si el trainer ya estaba abierto, lo reemplazaba: por eso RS.hooks.tick pasa a ser un
 * accesor: el setter solo cambia la base (bots), y nuestro callback sigue ejecutándose después. Devuelve la función de limpieza.
 */
function chainTick(RS, fn) {
  const h = RS.hooks;
  let base = h.tick || null, sub = fn;
  const composed = () => { if (base) base(); if (sub) sub(); };
  Object.defineProperty(h, 'tick', { configurable: true, enumerable: true, get: () => composed, set: (v) => { base = v; } });
  return () => { sub = null; Object.defineProperty(h, 'tick', { configurable: true, enumerable: true, writable: true, value: base }); };
}

/**
 * Sesión de un entrenador: guarda/restaura el estado del simulador y engancha hooks.
 * handlers: { controls(ctl, dt), tick(), frame(dt, state), reset() }. Mientras dura: sin goles ni saque automático.
 */
export function createSession(handlers) {
  let RS = null, saved = null, active = false, unchain = null;
  return {
    get active() { return active; },
    get RS() { return RS; },
    enter() {
      if (active) return false;
      RS = window.RS; active = true;
      saved = { sim: Object.assign({}, RS.sim), controls: RS.hooks.controls, frame: RS.hooks.frame, resetBall: RS.hooks.resetBall, ballVisible: RS.ball.visible };
      RS.sim.noGoal = true; RS.sim.holdKickoff = true; RS.sim.paused = false; RS.sim.lockInput = false; RS.sim.timeScale = 1;
      RS.hooks.controls = handlers.controls || null;
      unchain = handlers.tick ? chainTick(RS, handlers.tick) : null;
      RS.hooks.frame = handlers.frame || null;
      RS.hooks.resetBall = handlers.reset || null;
      document.body.classList.add('tk-on');
      return true;
    },
    exit() {
      if (!active) return;
      active = false;
      Object.assign(RS.sim, saved.sim);
      if (unchain) { unchain(); unchain = null; }
      RS.hooks.controls = saved.controls; RS.hooks.frame = saved.frame; RS.hooks.resetBall = saved.resetBall;
      RS.ball.visible = saved.ballVisible;
      document.body.classList.remove('tk-on');
      try { RS.kickoff(); } catch (e) { console.warn('[trainer] kickoff falló:', e); }
    },
  };
}

/** Persistencia simple en localStorage (nunca lanza). */
export function store(key) {
  return {
    load(def) { try { return JSON.parse(localStorage.getItem(key)) || def; } catch (e) { return def; } },
    save(v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } },
  };
}
