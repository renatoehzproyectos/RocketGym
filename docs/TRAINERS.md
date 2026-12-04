# Entrenadores

Se abren desde el menú de inicio. Todos guardan sus récords en `localStorage` (por navegador).

## Mechanics Trainer
Fast Aerial, Half Flip y Speed Flip. Cuenta 3-2-1, intento, y una tarjeta con nota (PERFECT/GREAT/GOOD/MISS), puntos por
comprobación (tiempos entre saltos, dirección del flip, cancelación, orientación al aterrizar...) y consejos. R repite;
SLOW-MO ×0.5 disponible. El Speed Flip alterna saque izquierdo/derecho. Las notas se calibran en
`tests/trainers/test_mechanics.mjs` con la física real. (Wavedash no está incluido.)

## Shot Maps (estilo mapas del workshop de BakkesMod)
Elige el punto de SALIDA (10 incluidos + "Libre" + tus puntos guardados) y la ZONA del arco (cuadrícula 3×3 pintada en el arco,
"cualquiera" o "aleatorio"). Cada intento dice si diste en el blanco, marcó otra zona o falló; hay % por punto, racha y mapa de
calor de goles. En "Libre" pulsa **P** para guardar el instante actual (auto + pelota con sus velocidades) como punto propio.
Teclas: R repetir · N siguiente punto · P guardar. Los puntos son datos en `src/modes/shots_core.js` (`SPOTS`).
