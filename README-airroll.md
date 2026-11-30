# Air Roll Trainer (modo recreado de RL Playground)

Menú de inicio → **AIR ROLL TRAINER**. El auto flota sobre el mediocampo (física de RocketSim en pausa) y rota con el
modelo de rotación de RL Playground (torque/amortiguación/ω máx. ajustados con telemetría de RL). Autos fantasma translúcidos
vuelan hacia ti con una orientación objetivo; al llegar se compara tu orientación:

| Nota | Condición (nariz / roll / total) |
|---|---|
| PERFECT | ≤7° / ≤12° / ≤12° |
| GREAT | ≤16° / ≤30° / ≤30° |
| GOOD | nariz ≤38° |
| MISS | el resto |

Dificultades (de RL Playground): Easy 1 eje, 15 objetivos, 5 s · Medium 2 ejes, 25, 3.5 s · Hard 3 ejes, 38, 2.5 s · Expert 3 ejes, 50, 2 s.
Controles: los mismos del juego (W/S pitch · A/D yaw · Q/E air roll · mando · joystick + AR L / AR R en móvil). Con el panel abierto puedes practicar libremente.
Mejor puntaje por dificultad en localStorage (`rocketgym.airroll.best.v1`).

Archivos: `airroll_core.js` (física, notas, calificación; sin DOM) y `airroll_trainer.js` (escena, HUD, menú; usa `window.RS`).
Los objetivos se generan al azar en cada ronda (RL Playground usa gráficos fijos por canción, aquí no hay música).

# Fix de orientación del auto
`rsRotToThreeQuat` (game.js) armaba la base como (forward, right, up) → X, Y, Z, pero el mesh del auto tiene X = largo, **Y = alto**, Z = ancho.
El techo del auto caía sobre el eje del ancho y se dibujaba acostado 90°. Ahora la base es (forward, up, forward × up).
Corrige también bots y multijugador, que usan la misma función. `game.js?v=27` → `v=28` para invalidar la caché.
