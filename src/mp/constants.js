/**
 * Constantes del sistema multijugador 4v4 RocketGym.
 * Máximos y códigos de equipo fijos para validación determinista.
 */
export const MAX_PLAYERS = 8;
export const MAX_PER_TEAM = 4;
export const TEAM_BLUE = 0;
export const TEAM_ORANGE = 1;
export const TEAM_NAMES = ['blue', 'orange'];

/** Estados de conexión de un jugador. */
export const PlayerStatus = Object.freeze({
  CONNECTING: 'connecting',
  READY: 'ready',
  PLAYING: 'playing',
  DISCONNECTED: 'disconnected',
  RECONNECTING: 'reconnecting',
});

/** Tipos de mensaje de red (compactos). */
export const MsgType = Object.freeze({
  HELLO: 'h',
  WELCOME: 'w',
  CONTROLS: 'c',
  STATE: 's',
  JOIN: 'j',
  LEAVE: 'l',
  TEAM: 't',
  AUTH: 'a',           // transferencia de autoridad
  PING: 'p',
  PONG: 'o',
  REJECT: 'r',
  SLOT_UPDATE: 'u',
  CHAT: 'm',
  HOST_ANNOUNCE: 'ha', // nuevo host anuncia su peer id tras migración
  RECONNECT: 'rc',
});

/** Rechazo de unión. */
export const RejectReason = Object.freeze({
  FULL: 'full',
  TEAM_FULL: 'team_full',
  DUPLICATE_ID: 'dup_id',
  DUPLICATE_SLOT: 'dup_slot',
  INVALID: 'invalid',
  CLOSED: 'closed',
});

export const TICK_RATE = 60;          // Hz de sincronización de estado (host -> clients)
export const CONTROLS_RATE = 60;      // Hz de envío de inputs
export const INTERP_DELAY_MS = 100;   // buffer de interpolación
export const HOST_TIMEOUT_MS = 2500;  // sin estado del host -> posible migración
export const RECONNECT_WINDOW_MS = 15000;
export const PING_INTERVAL_MS = 2000;
export const MAX_MESSAGE_AGE_MS = 500; // mensajes más viejos se descartan en fuzz/validación
