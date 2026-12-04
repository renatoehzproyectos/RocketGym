// Chequeos estáticos: build de Vite (resuelve todos los imports), manifest de rlcoach al día y tamaño de módulos.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
let bad = 0;
const b = spawnSync('npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit' });
if (b.status !== 0) { bad++; console.log('build falló'); } else console.log('build ok');
const mf = 'public/webbots/gym_manifest.json', before = fs.readFileSync(mf, 'utf8');
const m = spawnSync('python3', ['tools/gym/build_manifest.py'], { encoding: 'utf8' });
if (m.status !== 0) { bad++; console.log(m.stderr); }
else if (fs.readFileSync(mf, 'utf8') !== before) { bad++; console.log('gym_manifest.json estaba desactualizado (ya regenerado)'); } else console.log('manifest ok');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
for (const f of walk('src').filter((f) => f.endsWith('.js'))) {
  const n = fs.readFileSync(f, 'utf8').split('\n').length;
  if (n > 1000 && !f.includes('vendor')) console.log(`aviso: ${f} tiene ${n} líneas (considera dividirlo)`);
}
process.exit(bad ? 1 : 0);
