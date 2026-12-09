// Punto de entrada. Orden: estilos -> globals que esperan los modos (THREE, Peer) -> juego -> modos.
// Los modos (src/modes/*) se enganchan solos: esperan el evento 'rs-ready' que lanza game.js y usan `window.RS`.
import './ui/error-log.js';
import '@fontsource/barlow-condensed/700-italic.css';
import '@fontsource/barlow-condensed/800-italic.css';
import '@fontsource/barlow-condensed/900-italic.css';
import './styles/style.css';
import './styles/customui.css';
import './styles/rl_look.css';
import './styles/rl_ui.css';
import './styles/rl_design.css';      // sistema de diseño final (se carga el último: unifica todos los paneles)           // skin de Rocket League (fuente Bourgeois + paneles/menús)

import './core/spawns.js';             // window.RLSpawns: spawns exactos de Rocket League
import './three-global.js';            // window.THREE (r128 + GLTFLoader)
import { Peer } from 'peerjs';
window.Peer = Peer;                    // multiplayer.js usa el global `Peer`

import { startGame } from './game.js';
import './input/gamepad.js';           // se inicializa solo (menú de ajustes del mando)
import { initStartMenu, initAutoUpdate } from './ui/start-menu.js';
import { initRlMenus } from './ui/rl-menus.js';

// Modos heredados (IIFEs que publican window.Bots, window.Recorder, window.Gym, ...). Orden = el del index.html original.
import './modes/mp_core.js';           // sala/codecs/interpolación (window.MPCore)
import './modes/mp_world.js';          // física de N coches (window.MPWorld)
import './modes/mp_session.js';        // host/invitados/migración (window.MPSession)
import './modes/mp_match.js';          // emparejamiento sin código (window.MPMatch)
import './modes/multiplayer.js';
import './modes/nametags.js';
import './modes/bots.js';
import './modes/recorder.js';
import './modes/gym_rules.js';
import './modes/gym_core.js';
import './modes/gym_ui.js';
import './modes/rl_hud.js';
import './modes/airroll_core.js';
import './modes/airroll_trainer.js';
import './modes/mechanics_trainer.js';
import './modes/shots_trainer.js';

initStartMenu();
initRlMenus();
initAutoUpdate();
startGame();
