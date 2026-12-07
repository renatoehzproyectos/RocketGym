// Los FX aditivos (chispas, halos, etc.) usan texturas con fondo negro opaco. Con el canvas del juego transparente (el mapa va detrás),
// el blending aditivo estándar de three también SUMA alfa y esos fondos negros salen como cuadros negros. Aquí se deja el alfa intacto:
// color = src*alfa + dst, alfa = dst.
import * as THREE from 'three';

export function fixAdditiveBlending(root) {
  root.traverse((o) => {
    const m = o.material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      if (mat.blending !== THREE.AdditiveBlending) continue;
      mat.userData.rgAdditive = true;
      mat.blending = THREE.CustomBlending;
      mat.blendEquation = THREE.AddEquation;
      mat.blendSrc = THREE.SrcAlphaFactor; mat.blendDst = THREE.OneFactor;
      mat.blendEquationAlpha = THREE.AddEquation;
      mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneFactor;
      mat.needsUpdate = true;
    }
  });
}
