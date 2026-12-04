// Constantes compartidas. Unidades: UU = unidades de Unreal (RocketSim); la escena three.js usa metros (UU_TO_M).
export const TICK_RATE = 120;
export const TICK_TIME = 1 / TICK_RATE;
export const UU_TO_M = 1 / 50;     // solo cosmético: escala cómoda para three.js
export const DEG = Math.PI / 180;

// Cancha estándar competitiva (solo la usa el render y la contención; la física es la del .wasm).
export const FIELD_HALF_X = 4096, FIELD_HALF_Y = 5120, CEILING_Z = 2048;
export const CORNER_CUT = 1629.174 * Math.SQRT1_2;   // ≈ 1152 uu
export const GOAL_HALF_WIDTH = 892.755, GOAL_HEIGHT = 642.775, GOAL_DEPTH = 880;
export const GOAL_BACK = 6000;                       // fondo de la caja de contención del arco

/** Parámetros de la URL (?fov=, ?stadium=0, ?infboost=, ?dbgcam=, ?blue=, ?orange=, ...). */
export const query = new URLSearchParams(location.search);
