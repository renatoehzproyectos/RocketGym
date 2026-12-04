// Recolecta errores en `window.__errors` (para depurar/verificar sin abrir la consola: tests/e2e/smoke.py lo lee).
window.__errors = [];
const push = (kind, msg) => { if (window.__errors.length < 50) window.__errors.push(kind + ': ' + msg); };
window.addEventListener('error', (e) => push('error', (e.message || '') + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno));
window.addEventListener('unhandledrejection', (e) => push('rejection', String(e.reason && e.reason.stack ? e.reason.stack.split('\n')[0] : e.reason)));
const origError = console.error;
console.error = (...a) => { push('console.error', a.map(String).join(' ').slice(0, 300)); origError.apply(console, a); };
