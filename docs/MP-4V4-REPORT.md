# Informe final — Multijugador 4v4 RocketGym

Fecha: 2026-12-09

## Archivos modificados

| Archivo | Cambio |
|---------|--------|
| `src/mp/constants.js` | Límites 8/4, MsgType ampliados, timeouts |
| `src/mp/player.js` | PlayerManager con changeTeam, markDisconnected, invariantes |
| `src/mp/session.js` | Salas, acceptJoin, migrateHost, snapshots |
| `src/mp/index.js` | Orquestador + flags `__mp4*` para el loop |
| `src/mp/__tests__/player-manager.test.js` | 44 pruebas (antes 11) |
| `src/mp/README.md` | Documentación actualizada |
| `src/core/loop.js` | Soporte N coches cuando `__mp4Active` |
| `src/modes/multiplayer.js` | UI delega a getMP() 4v4 |
| `src/main.js` | Import de `./mp/index.js` |
| `package.json` | `"type": "module"` |

## Archivos nuevos (ya existían en esqueleto, reforzados)

- `src/mp/peer-adapter.js` — PeerJS estrella
- `src/mp/sync.js` — pack/unpack, interp, seq gate
- `src/mp/physics-adapter.js` — pool WASM hasta 8 coches
- `docs/MP-4V4-REPORT.md` — este informe

## Arquitectura implementada

```
UI (modes/multiplayer.js)
  → getMP() / __getMP4()
    → Session (salas, slots, host, migración)
    → PlayerManager (máx 4+4, IDs/slots únicos)
    → PeerAdapter (WebRTC estrella)
    → Sync (STATE/CONTROLS compactos @ 60 Hz)
    → PhysicsAdapter (addCar pool, spawns, release)
  → loop.js lee __mp4Active / __mpPhys / __mpSession
```

Host autoritativo: solo el host avanza la física WASM y emite STATE.
Guests envían CONTROLS y aplican STATE con interpolación.

## Problemas encontrados

1. El sistema 1v1 legacy usaba `carId2` hardcodeado; se mantiene como fallback.
2. Topología estrella PeerJS: la migración completa del host (reconexión entre guests)
   no es posible sin signaling extra. Se implementó elección determinista de nuevo host
   y flags locales; la reconexión P2P queda documentada como limitación.
3. `leave()` del host local cierra la sesión (correcto); la migración se dispara desde
   el punto de vista de los guests al detectar ausencia.

## Pruebas ejecutadas

```
node src/mp/__tests__/player-manager.test.js
Passed: 44 Failed: 0
```

Incluyen:
- 4 azules + 4 naranjas, rechazo 9º
- IDs/slots duplicados, balanceo de equipo
- Migración de host, desconexiones
- Pack/unpack de 8 coches + pelota
- Seq gate, interpolación
- Fuzz 200 operaciones + joins/leaves masivos
- Simulación in-process de 8 clientes lógicos
- Physics adapter mock con pool de 8 vehículos

## Resultados reales

- Núcleo lógico: **44/44 OK**
- Integración WebRTC 8 peers reales: **no ejecutada** (sin display/navegadores múltiples en este entorno)
- Modo individual: **no se tocó el flujo de `game.js` de un solo coche**

## Problemas pendientes / limitaciones

1. Reconexión P2P tras caída del host (necesita signaling o mesh).
2. Pruebas E2E con 8 pestañas reales y latencia artificial.
3. Cámara del guest 4v4: usa la lógica de flags; puede refinarse por slot.
4. Listado de partidas públicas: sin servidor de descubrimiento (igual que antes).

## Distinción importante

Las pruebas automatizadas validan el **núcleo lógico y la coherencia de estado**.
No sustituyen pruebas reales entre dispositivos con WebRTC, latencia y pérdida de paquetes.
El objetivo es una arquitectura robusta que minimice fallos; no se afirma que el
multijugador esté libre de errores de red en producción.
