// Orquestador del juego base: carga física + escena, cablea los módulos y publica `window.RS` (API para los modos).
// Aquí NO hay lógica de juego: cada pieza vive en su módulo (ver docs/ARCHITECTURE.md).
import THREE from './three-global.js';
import RocketSimModule from './vendor/rocketsim.js';
import wasmUrl from './vendor/rocketsim.wasm?url';

import { TICK_TIME, UU_TO_M } from './config.js';
import { rsToThreeInto, rsRotToThreeQuat } from './core/coords.js';
import { createPhysicsState } from './core/physics-state.js';
import { createContainment } from './core/containment.js';
import { createMatchFlow } from './core/match.js';
import { spawnPose } from './core/spawns.js';
import { startLoop } from './core/loop.js';
import { cam, updateCamera, initMalikCamera } from './scene/camera-rig.js';
import { createScene } from './scene/setup.js';
import { createTextures } from './scene/textures.js';
import { createMapLayer } from './scene/map.js';
import { createFxLayer } from './scene/fx-layer.js';
import { createVehicles } from './scene/vehicles.js';
import { createBoostFx } from './fx/boost.js';
import { createSonicFx } from './fx/sonic.js';
import { createWorldFx } from './fx/world.js';
import { createShadows } from './fx/shadows.js';
import { createSparks } from './fx/sparks.js';
import { createControls } from './input/controls.js';
import { LOADING_ASSETS, TOTAL_BYTES, loadingUI, fetchWithProgress } from './ui/loading.js';

const WASM_BYTES = 841316;   // para la barra de progreso (la física pesa ~0.8 MB)

export async function startGame() {
  loadingUI.init();
  loadingUI.set(0, 'Cargando física…');

  let Module;
  try {
    // El .wasm lo hashea Vite (rocketsim-<hash>.wasm): el navegador nunca usa uno viejo.
    Module = await RocketSimModule({ locateFile: () => wasmUrl });
    loadingUI.set(WASM_BYTES, 'Física lista');
  } catch (err) {
    console.error(err);
    if (loadingUI.status) loadingUI.status.textContent = 'Error: ' + err.message;
    return;
  }

  Module.init();
  Module.createArena();
  const carId = Module.addCar(0);
  { const p = spawnPose(0, 0); Module.setCarPose(carId, p.x, p.y, p.z, p.yaw, 0, 0, 0); }   // spawn exacto de Rocket League

  // Precarga el resto de assets con progreso exacto (la caché del navegador los sirve después).
  {
    let base = WASM_BYTES;
    for (const asset of LOADING_ASSETS) {
      if (asset.url.endsWith('.wasm')) continue;
      try {
        await fetchWithProgress(asset.url, asset.size, (loaded) => {
          loadingUI.set(base + loaded, 'Cargando ' + asset.name + '…');
        });
        base += asset.size;
        loadingUI.set(base, asset.name + ' listo');
      } catch (e) {
        console.warn('Preload falló para', asset.url, e);
        base += asset.size;
        loadingUI.set(base, asset.name + ' (omitido)');
      }
    }
    loadingUI.set(TOTAL_BYTES, 'Preparando escena…');
  }

  const hb = Module.getOctaneHitboxSize();   // {x: largo, y: ancho, z: alto}, en UU

  // ---- física + escena (el orden importa: cada módulo usa lo anterior) ----
  const state = createPhysicsState({ Module, carId });
  const view = createScene();
  const { scene, camera, renderer, carEnvMap } = view;
  const textures = createTextures({ renderer, scene });
  // El mapa (Beckwith Park de Malik) reemplaza la cancha y el estadio originales.
  await initMalikCamera();   // cámara de Malik (WASM + colisión del estadio)
  const mapLayer = await createMapLayer({ renderer, camera, onStatus: (t) => loadingUI.set(loadingUI.loaded, t) });
  const fxLayer = await createFxLayer({ renderer, camera, Module, carId });   // boost / dodge / supersonic / humo de Malik
  const vehicles = createVehicles({ Module, scene, hb, textures, carEnvMap });
  const { ball, carMesh, ballState0, BALL_RADIUS_M } = vehicles;
  // Pelota de Malik: la de RocketGym sigue existiendo (física, sombras, FX) pero deja de dibujarse (capa 1: la cámara solo ve la 0).
  if (mapLayer && mapLayer.hasBall) ball.traverse((o) => o.layers.set(1));

  // ---- efectos ----
  const boost = createBoostFx({ scene, hb, carMesh });
  const world = createWorldFx({ scene, ball, carMesh, boostFx: boost, ballOccluderRadius: (mapLayer && mapLayer.hasBall) ? BALL_RADIUS_M * 0.985 : 0 });
  const sonic = createSonicFx({ scene, hb, carMesh, trailTex: boost.trailTex });
  const shadows = createShadows({ scene, ball, carMesh, hb, ballState0, textures });
  const sparks = createSparks({ Module, scene, hb, ballState0, state });

  // ---- reglas y entradas ----
  const sim = { timeScale: 1, paused: false, lockInput: false, noGoal: false, holdKickoff: false };   // holdKickoff: lo activa el gimnasio (partido terminado / práctica)
  const hooks = { controls: null, frame: null, resetBall: null, tick: null, kickoff: null, record: null };
  const doResetBall = () => { if (hooks.resetBall) hooks.resetBall(); else Module.resetBall(); };
  const containment = createContainment({ Module, carId, state });
  const match = createMatchFlow({ Module, carId, sim, hooks, state, goalExplode: world.goalExplode });
  const input = createControls({ cam, doResetBall });

  // ---- API pública para los modos (multijugador, bots, gimnasio, air roll...) ----
  window.RS = {
    THREE, scene, camera, renderer, Module, carId, ctl: input.ctl, keys: input.keys, cam, hb, carMesh, ball,
    UU_TO_M, TICK_TIME, rsToThreeInto, rsRotToThreeQuat, updateCamera, kickoff: match.kickoff, showToast: match.showToast,
    applyCameraFov: view.applyCameraFov, sim, hooks,
    getState: () => state.curr,
    setInfBoost: input.setInfBoost,
    getInfBoost: input.getInfBoost,
    resetBall: doResetBall,
    containCar: containment.containCar, isGoalPause: match.isGoalPause,
    jumpSparks: sparks.spawnJumpSparks,
    refreshState: () => state.snapshotBoth(),   // el multijugador lo usa al pasar de invitado a host
  };
  window.dispatchEvent(new Event('rs-ready'));

  startLoop({ mapLayer, fxLayer, Module, carId, view, state, input, vehicles, boost, sonic, world, shadows, sparks, containment, match, sim, hooks });
}
