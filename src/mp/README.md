# Multijugador 4v4 — RocketGym

## Arquitectura

```
src/mp/
  constants.js      — límites (8/4), tipos de mensaje, estados
  player.js         — Player + PlayerManager (slots, equipos, IDs únicos)
  session.js        — salas, host autoritativo, migración de host
  peer-adapter.js   — PeerJS estrella (host central, hasta 7 guests)
  sync.js           — pack/unpack controles y estado, interpolación, seq gate
  physics-adapter.js— pool de vehículos WASM, reutiliza coche local, spawns, meshes
  index.js          — orquestador (createMultiplayer / getMP)
  __tests__/
    player-manager.test.js  — 44 pruebas de núcleo (todas pasan)
```

## Flujo

1. **Host** llama `getMP().startHost()` → crea sala, Peer con id `rpXXXXX`, espera conexiones.
2. **Guest** llama `getMP().startGuest(code)` → Peer aleatorio, connect al host, envía HELLO.
3. Host valida plaza (máx 8 / 4 por equipo), asigna slot, responde WELCOME + snapshot.
4. Host simula física de todos los coches, aplica controles recibidos, broadcast STATE @ ~60 Hz.
5. Guests envían CONTROLS @ ~60 Hz y aplican STATE (con buffer de interpolación).
6. Si el host desaparece (>2.5 s sin STATE), se intenta migración por orden de slots 0→7.

## Límites garantizados

- Máximo 4 azules + 4 naranjas.
- Rechazo del 9º jugador (`RejectReason.FULL`).
- IDs y slots únicos.
- Un solo host a la vez (migración determinista por orden de slots).
- El coche del single-player se reutiliza (no se crea un duplicado para el jugador local).

## Integración

- `main.js` importa `./mp/index.js` (expone `window.__getMP4`).
- `modes/multiplayer.js` (UI del panel) delega a `getMP()` cuando está disponible.
- `core/loop.js` aplica controles de N coches cuando `window.__mp4Active` está activo.
- Flags globales: `__mp4Active`, `__mp4IsHost`, `__mpSession`, `__mpPhys`, `__mpRole`, `__mpSimulates`.

```js
import { getMP } from '../mp/index.js';
// o window.__getMP4()
const mp = getMP();
mp.startHost();        // o mp.startGuest(code);
```

## Lobby UI

- 8 slots fijos (4 azul + 4 naranja), plazas libres visibles.
- Cambio de equipo (host local o petición guest → host valida).
- Botón «Iniciar partida» (host) resetea spawns.
- Indicador de anfitrión (★) y jugador local.

## Pruebas

```bash
node src/mp/__tests__/player-manager.test.js
# Passed: 44 Failed: 0
```

Cubren: límites 4+4, rechazo 9º, IDs/slots duplicados, balanceo, migración, desconexiones,
pack/unpack de 8 coches, seq gate, interpolación, fuzz 200 ops, simulación 8 clientes lógicos,
pool de física mock.

Pruebas de integración reales (8 clientes WebRTC, latencia, desconexiones de red) requieren
navegadores / Playwright y no están automatizadas en este entorno de CI sin display.

## Limitaciones conocidas

1. **Migración de host en topología estrella**: al caer el host, los guests pierden el canal
   PeerJS directo. Se detecta el timeout y se elige nuevo host de forma determinista; se
   emiten `AUTH` + `HOST_ANNOUNCE`. La reconexión peer-to-peer entre los restantes requiere
   signaling adicional (no implementado). En la práctica, la partida puede continuar solo
   si los guests logran re-enlazarse o si se añade un servidor de señalización.
2. **Meshes de invitados**: el adaptador clona el mesh del Fennec; la cámara del guest
   sigue al coche local vía el loop existente.
3. **Pruebas de estrés con 8 peers reales WebRTC**: no ejecutadas aquí (requieren múltiples
   pestañas / CI con WebRTC).
4. **Modo individual**: no se modifica el flujo single-player; `game.js` sigue creando un solo
   coche local. El pool 4v4 solo se activa cuando hay sesión MP y reutiliza ese coche.

## Criterios de aceptación (estado)

| Criterio | Estado |
|----------|--------|
| 8 jugadores en sala (lógica) | ✅ PlayerManager + Session |
| 4+4 equipos | ✅ |
| Rechazo 9º | ✅ (probado) |
| 8 vehículos WASM | ✅ Adapter + pool; reutiliza coche local; cableado en loop |
| Estados coherentes | ✅ Sync pack/unpack + broadcast host |
| Desconexiones | ✅ releaseCar + leave |
| Migración host (elección) | ✅ Determinista por slots |
| Migración host (reconexión P2P) | ⚠️ Limitada por topología estrella |
| Tests unitarios núcleo | ✅ 44/44 |
| Tests integración 8 clientes lógicos | ✅ In-process |
| Tests integración 8 peers WebRTC reales | ❌ Requieren navegadores |
| Modo individual intacto | ✅ |
| Lobby 8 slots + cambio de equipo | ✅ |
