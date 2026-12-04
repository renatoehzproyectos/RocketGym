// Estadio (Champions Field, GLB). El modelo se escala por eje para que su cancha coincida con la colisión.
// ?stadium=0 lo desactiva.
import * as THREE from 'three';
import { UU_TO_M, FIELD_HALF_X, FIELD_HALF_Y, CEILING_Z, query } from '../config.js';
import { loadGLB } from './gltf.js';

export function buildStadium({ scene, camera, textures }) {
  const { loadTex, triplanar } = textures;
  // ---------- Estadio (Champions Field) ----------
  // El modelo se escala por eje para que SU cancha coincida con la colisión actual:
  //   largo del modelo (X) -> 5120uu (línea de fondo), ancho (Z) -> 4096uu (pared lateral),
  //   alto -> 2048uu (techo). Su piso queda en z=0. La cancha propia del modelo (rampas/vidrio) se
  //   quitó: las paredes de vidrio de arriba son las de la colisión real. ?stadium=0 lo desactiva.
  const stadiumTex = { plastic: loadTex('assets/plastic_d.webp', { repeat: [1, 1] }), concrete: loadTex('assets/concrete_d.webp', { repeat: [1, 1] }), metal: loadTex('assets/metal_d.webp', { repeat: [1, 1] }) };
  Object.values(stadiumTex).forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
  const STADIUM = { halfLong: 1.2745, halfWide: 0.8425, floorY: 0.0155, glassTop: 0.4650 };
  if (query.get('stadium') !== '0') (async () => {
    try {
      const gltf = await loadGLB('assets/champions.glb');
      const kx = FIELD_HALF_Y / STADIUM.halfLong;                       // uu por unidad del modelo (largo)
      const kz = FIELD_HALF_X / STADIUM.halfWide;                       // (ancho)
      const ky = CEILING_Z / (STADIUM.glassTop - STADIUM.floorY);       // (alto)
      const model = gltf.scene;
      model.scale.set(kx * UU_TO_M, ky * UU_TO_M, kz * UU_TO_M);
      model.position.y = -STADIUM.floorY * ky * UU_TO_M;
      model.traverse(o => {
        if (!o.isMesh) return;
        o.frustumCulled = false;
        const m = o.material;
        m.metalness = 0; m.roughness = 0.9; m.side = THREE.DoubleSide;
        const c = m.color, near = (r, g2, b) => Math.abs(c.r - r) < 0.03 && Math.abs(c.g - g2) < 0.03 && Math.abs(c.b - b) < 0.03;
        if (near(0.02, 0.08, 0.40) || near(0.85, 0.28, 0.02)) triplanar(m, stadiumTex.plastic, { scale: 0.45, amount: 0.7 });       // asientos
        else if (near(0.36, 0.40, 0.46) || near(0.62, 0.62, 0.64)) triplanar(m, stadiumTex.concrete, { scale: 0.12, amount: 0.9 }); // concreto
        else if (near(0.09, 0.11, 0.14) || near(0.05, 0.06, 0.13)) { triplanar(m, stadiumTex.metal, { scale: 0.3, amount: 0.8 }); m.roughness = 0.55; }   // metal oscuro
      });
      const holder = new THREE.Group();
      holder.rotation.y = Math.PI / 2;      // largo del modelo (X) -> eje Z de three (= Y de RocketSim)
      holder.add(model);
      scene.add(holder);
      camera.far = 3000; camera.updateProjectionMatrix();
    } catch (err) { console.warn('No se pudo cargar el estadio:', err); }
  })();

}
