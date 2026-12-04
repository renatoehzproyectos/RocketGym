# Rocket Gym — guía para Claude (único mantenedor)

Simulador de Rocket League en el navegador: física RocketSim (WASM) + three.js. Modos: solo, multijugador (PeerJS),
bots (Pyodide), gimnasio (jugar → perder → analizar con rlcoach → practicar), air roll trainer.

## Comandos (todo desde la raíz)
- `npm run dev` servidor con recarga · `npm run build` → `dist/` · `npm run check` build + manifest + tamaños
- `npm test` todo (reglas, pytest rlcoach, check, UI jsdom, ciclo wasm+Pyodide) · `npm run test:fast` sin Pyodide
- `npm run smoke` Firefox real con WebGL por software: carga, conduce, lee `window.__errors`, comprueba modos
  (capturas en `tests/e2e/out/`; **míralas con `view`** tras tocar render/escena).

## Verificar en el sandbox (se pierde entre sesiones)
Firefox/geckodriver: bajar micromamba de conda.anaconda.org (único dominio permitido), `micromamba create -n br -c conda-forge firefox geckodriver`;
`pip install selenium`; `apt-get install -y libgl1-mesa-dri libegl1 libglx-mesa0 xvfb`; exportar `FIREFOX_BIN` y `GECKODRIVER_BIN`.
Sin pantalla (xvfb) Firefox no da WebGL. Pyodide/PeerJS/Google reales no son accesibles: multijugador y bots no se prueban de extremo a extremo.

## Mapa
- `src/main.js` entrada · `src/game.js` cablea módulos y publica `window.RS` · `src/config.js` constantes y `query` (URL)
- `src/core/` coords, physics-state (snapshot prev/curr), containment, match (gol/saque), loop (orden por frame)
- `src/scene/` setup, textures, field, stadium, vehicles, camera-rig · `src/fx/` boost, sonic, world, shadows, sparks
- `src/input/` controls (teclado/táctil/mando), gamepad · `src/ui/` loading, debug-log, error-log, start-menu
- `src/modes/` multiplayer, bots, recorder, nametags, audio, rl_hud, airroll_*, gym_rules/core/ui (IIFEs que se enganchan a `window.RS`)
- `public/` assets, audio, webbots (workers + bots Python): se sirven tal cual · `tools/rlcoach` Python del análisis · `tests/` gym (node) y e2e

## Contratos que no hay que romper
- `window.RS` (game.js) es la API de los modos; sus modos esperan el evento `rs-ready`. Globals públicos: Bots, Recorder, Gym, RLAudio, NameTags, AirRollTrainer.
- Orden de `frame()` en core/loop.js: controles → HOOKS.controls → setCarControls → ticks (containCar, HOOKS.tick, HOOKS.record) → snapshot → checkBall → render.
- Sin asignar memoria por frame en loop/fx (buffers reutilizados). Coordenadas: RocketSim Z-arriba en UU; three.js Y-arriba en metros (`core/coords.js`).
- `gym_rules.js`/`gym_core.js` son UMD: se importan en el navegador y los tests los cargan con `require`. No añadas `"type":"module"` a package.json.
- `public/webbots/gym_manifest.json` lo genera `tools/gym/build_manifest.py` (lo verifica `npm run check`).
- Pyodide se carga desde CDN jsdelivr dentro de los workers (no vendorizado).
