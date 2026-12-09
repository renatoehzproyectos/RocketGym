# Rocket Gym — guía para Claude (único mantenedor)

Simulador de Rocket League en el navegador: física RocketSim (WASM) + three.js. Modos: solo, multijugador (PeerJS),
bots (Pyodide), gimnasio (jugar → perder → analizar con rlcoach → practicar), air roll trainer.

## Comandos (todo desde la raíz)
- `npm run dev` servidor con recarga · `npm run build` → `dist/` · `npm run check` build + manifest + tamaños
- `npm test` todo (reglas, mecánicas, tiros, pytest rlcoach, check, UI jsdom, ciclo wasm+Pyodide) · `npm run test:fast` sin Pyodide
- `npm run smoke` Firefox real con WebGL por software: carga, conduce, lee `window.__errors`, comprueba modos
  (capturas en `tests/e2e/out/`; **míralas con `view`** tras tocar render/escena).

## Verificar en el sandbox (se pierde entre sesiones)
Firefox/geckodriver: bajar micromamba de conda.anaconda.org (único dominio permitido), `micromamba create -n br -c conda-forge firefox geckodriver`;
`pip install selenium`; `apt-get install -y libgl1-mesa-dri libegl1 libglx-mesa0 xvfb`; exportar `FIREFOX_BIN` y `GECKODRIVER_BIN`.
Sin pantalla (xvfb) Firefox no da WebGL. Pyodide/PeerJS/Google reales no son accesibles: multijugador y bots no se prueban de extremo a extremo.

## Mapa
- `src/main.js` entrada · `src/game.js` cablea módulos y publica `window.RS` · `src/config.js` constantes y `query` (URL)
- `src/core/` coords, physics-state (snapshot prev/curr), containment, match (gol/saque), loop (orden por frame)
- `src/scene/` setup, textures, vehicles, camera-rig · `src/fx/` boost, sonic, world, shadows, sparks
- `src/input/` controls (teclado/táctil/mando), gamepad · `src/ui/` loading, debug-log, error-log, start-menu
- `src/modes/` multiplayer (+ `mp_core/mp_world/mp_session`), bots, recorder, nametags, rl_hud, airroll_*, gym_rules/core/ui (IIFEs que se enganchan a `window.RS`)
- Entrenadores nuevos (patrón: `*_core.js` UMD puro y testeable + `*_trainer.js` UI): `mechanics_*` (Fast Aerial, Half Flip, Speed Flip) y `shots_*` (Shot Maps). Comparten `src/ui/trainer-kit.js` + `src/styles/trainer.css`. Guía de uso: `docs/TRAINERS.md`
- `public/` assets, audio, webbots (workers + bots Python): se sirven tal cual · `tools/rlcoach` Python del análisis · `tests/` gym (node) y e2e

## Entrenadores: lo que hay que saber
- Scoring = `mechanics_core.js` (`TUNING`). **Los umbrales salen de física real**: `tests/trainers/test_mechanics.mjs` corre guiones ideales y erróneos contra el .wasm; si cambias TUNING o una regla, corre ese test (y recalibra con `harness.mjs`, no a ojo).
- El .wasm NO puede reiniciar los pads de boost (pequeños: 4 s en reaparecer). Entre intentos que cruzan pads hay que esperar `PAD_RESPAWN` (4.6 s) o los resultados cambian. El trainer lo hace con la cuenta atrás; los tests lo hacen en `harness.place()`.
- `RS.hooks.tick` lo pisaba `bots.js` (instala su hook async tras cargar su manifest). El kit usa `chainTick` (accesor): úsalo siempre en modos nuevos; nunca asignes `RS.hooks.tick` directo.
- Gancho de pruebas: `window.__trainerInput = (tSegundos) => ({jump, boost, pitch, ...})` inyecta controles en un intento (lo usa smoke.py). Los controles se aplican 1 vez por frame, no por tick.
- `setCarPose` solo fija yaw (no pitch/roll) y `setBallState` no fija giro de la pelota: los puntos propios no guardan esos datos.
- Añadir un botón al menú: `addMenuButton({slot})` (la pila usa `--stack-base` en customui.css).

## Cámara (de Malik)
`src/scene/camera-rig.js` usa la cámara de Malik (WASM recuperado en `public/map/camera/legacy-camera.js`, controlador `public/map/rg-camera.js`,
colisión del estadio en `public/map/assets/arena/collision`). Ajustes persistentes (`rocketgym.camera.v1`) en la pestaña «Cámara» del engranaje.
C = ball cam, clic central/R3 = vista trasera, stick derecho = swivel. `?malikcam=0` vuelve a la cámara anterior (`updateCameraLegacy`).
El FOV lo fija el WASM (ya no hay +10° supersónico). `updateCamera` conserva la firma antigua (multiplayer.js).

## Contratos que no hay que romper
- `window.RS` (game.js) es la API de los modos; sus modos esperan el evento `rs-ready`. Globals públicos: Bots, Recorder, Gym, NameTags, AirRollTrainer.
- Orden de `frame()` en core/loop.js: controles → HOOKS.controls → setCarControls → ticks (containCar, HOOKS.tick, HOOKS.record) → snapshot → checkBall → render.
- Sin asignar memoria por frame en loop/fx (buffers reutilizados). Coordenadas: RocketSim Z-arriba en UU; three.js Y-arriba en metros (`core/coords.js`).
- `gym_rules.js`/`gym_core.js` son UMD: se importan en el navegador y los tests los cargan con `require`. No añadas `"type":"module"` a package.json.
- `public/webbots/gym_manifest.json` lo genera `tools/gym/build_manifest.py` (lo verifica `npm run check`).
- Pyodide se carga desde CDN jsdelivr dentro de los workers (no vendorizado).

## Efectos de Malik (boost, humo, dodge/supersonic trail)
`src/scene/fx-layer.js` + `public/map/rg-fx.js` (three r180, canvas transparente z=2 sobre el juego, misma pose de cámara que el mapa).
Módulos originales: `public/map/original-boost.js` (cono + estela + humo de escape al acelerar/retroceder) y `public/map/vehicle-effects.js`
(dodge trail, supersonic trail, polvo de salto). Assets en `public/map/assets/original/{alpha-boost,vehicle-effects}`. `?fx=0` los apaga (vuelven los efectos propios).
## Orientación (espejo)
La cámara de Malik trabaja en el marco (x,z,y); RocketGym en (x,z,-y). El canvas del juego va con `scaleX(-1)` y la cámara del juego se refleja en Z
(ver `updateMalikCamera`). Por eso steer/yaw ya NO se invierten en controls.js / gamepad.js. Nametags compensan con `window.__rgCanvasFlipped`.

## Multijugador 4v4 (hasta 8 jugadores)
- Lógica pura y testeable: `mp_core.js` (sala: máx. 4 por equipo, codecs validados, interpolación), `mp_world.js` (un coche por jugador, pool: el .wasm no puede borrar coches), `mp_session.js` (host/invitados/migración sobre un transporte abstracto). `multiplayer.js` es solo UI + adaptador PeerJS + dibujado.
- Topología en estrella: el host simula y difunde el estado (60/40/30 Hz según nº de jugadores); los invitados mandan controles. Si el host se va, hereda el de menor slot vivo (dirección `rp<code>g<gen>s<slot>`; el código original se reclama de nuevo con reintentos).
- Con la pestaña del host oculta, un Worker-reloj llama a `window.__rsBgFrame` (loop.js `frame(now, true)`: simula sin dibujar).
- Contrato con el bucle: `window.__mp = {active, simulates, players(), tagTargets(), controlsOf(slot)}`; `window.__mpRole` solo informa (menú de pausa).
- Pruebas: `node tests/mp/test_mp.mjs` (8 clientes + .wasm real + red con latencia/pérdida, migración, abusos) y `tests/mp/test_ui.mjs` (jsdom). PeerJS real no se puede probar en el sandbox: solo el adaptador `createPeerTransport` queda sin cubrir.
- Emparejamiento sin código (`mp_match.js`): salas públicas en un pool fijo `90000-90015` (códigos aleatorios van en 10000-89999). "JUGAR MULTIJUGADOR" sondea las 16 (mensaje `['i']` → `['I', n, max]`), mide ping y entra a la de menos ms con hueco; si no hay, crea en la primera libre. La carrera (dos crean a la vez) se resuelve re-sondeando. Sin servidor propio: solo el broker público de PeerJS.
