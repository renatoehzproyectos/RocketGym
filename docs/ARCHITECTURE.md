# Arquitectura

Arranque: `main.js` → estilos, `window.THREE`/`window.Peer` → `game.js` (`startGame`) → modos.
`startGame`: wasm → precarga assets → física (`createPhysicsState`) → escena (`createScene`, `createTextures`, `buildField`, `buildStadium`,
`createVehicles`) → fx → reglas/entradas → `window.RS` + `rs-ready` → `startLoop`.

Cada módulo es una fábrica `createX({deps})` sin globals; sólo `game.js` conoce todas las piezas. Los modos no importan nada del núcleo:
usan `RS.sim` (pausa, timeScale, lockInput, holdKickoff) y `RS.hooks` (controls, tick, record, kickoff, frame, resetBall).

Build: Vite (`base './'`). `public/` se copia sin hash (assets, audio, webbots); lo demás lleva hash. `BUILD_ID` (CI) alimenta `version.json`
y el auto-recarga. Los .py de rlcoach que Pyodide necesita se copian según `gym_manifest.json`.
Otros detalles de modos: README-gym.md, README-bots.md, README-airroll.md (en esta carpeta; las rutas antiguas `game.js`/`dist/` ahora son `src/...`).
