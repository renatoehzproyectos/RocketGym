// Todas las pruebas con un comando:  npm test  (o `npm run test:fast` sin Pyodide ni navegador).
import { spawnSync } from 'node:child_process';
const fast = process.argv.includes('--fast');
const steps = [
  ['spawns exactos de RL', 'node', ['tests/gym/test_spawns.mjs']],
  ['reglas del gimnasio', 'node', ['tests/gym/test_rules.mjs']],
  ['multijugador 4v4 (red simulada + .wasm)', 'node', ['tests/mp/test_mp.mjs']],
  ['multijugador: UI + invitado real (jsdom)', 'node', ['tests/mp/test_ui.mjs']],
  ['mecánicas (guiones vs .wasm)', 'node', ['tests/trainers/test_mechanics.mjs']],
  ['tiros (puntos y goles vs .wasm)', 'node', ['tests/trainers/test_shots.mjs']],
  ['rlcoach (pytest)', 'python3', ['-m', 'pytest', 'tools/rlcoach/tests', '-q']],
  ['check (build + manifest)', 'node', ['tools/check.mjs']],
];
if (!fast) steps.push(['UI del gimnasio (jsdom)', 'node', ['tests/gym/test_ui.mjs']], ['ciclo completo (wasm + Pyodide)', 'node', ['tests/gym/test_cycle.mjs']]);
let bad = 0;
for (const [name, cmd, args] of steps) {
  process.stdout.write(`\n== ${name}\n`);
  let r = spawnSync(cmd, args, { stdio: 'inherit' });
  if (r.status !== 0 && name.startsWith('ciclo')) { console.log('(reintento: el primer arranque en frío de Pyodide es intermitente)'); r = spawnSync(cmd, args, { stdio: 'inherit' }); }
  if (r.status !== 0) { bad++; console.log(`FALLÓ: ${name}`); }
}
console.log(bad ? `\n${bad} paso(s) fallaron` : '\nTODO OK');
process.exit(bad ? 1 : 0);
