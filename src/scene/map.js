// Capa de mapa: Beckwith Park (proyecto de Malik, three r180) en un canvas propio DETRÁS del canvas del juego.
// Reemplaza la cancha/estadio originales. Los archivos viven en public/map (se cargan sin Vite, con su three propio
// vía el importmap de index.html). ?map=0 lo desactiva; ?quality=low|balanced|realistic; ?mapscale=50..200 (resolución en %; también el slider de Ajustes → Cámara).
import { query } from '../config.js';
import { malikPose } from './camera-rig.js';

// Resolución del mapa: 50%–200% (relación de píxeles interna respecto a píxeles CSS). Persistente.
const MAP_KEY = 'rocketgym.mapscale.v1';
export const MAP_SCALE_MIN = 50, MAP_SCALE_MAX = 200;
const COARSE_DEFAULT = window.matchMedia('(pointer: coarse)').matches;
export const MAP_SCALE_DEFAULT = COARSE_DEFAULT ? 50 : 60;
const clampPct = (v) => Math.min(MAP_SCALE_MAX, Math.max(MAP_SCALE_MIN, Math.round(Number(v) || MAP_SCALE_DEFAULT)));
let mapScalePct = (() => {
  const qv = Number(query.get('mapscale'));   // compatibilidad: ?mapscale=0.5 (fracción) o ?mapscale=80 (porcentaje)
  if (qv > 0) return clampPct(qv <= 4 ? qv * 100 : qv);
  try { const v = Number(localStorage.getItem(MAP_KEY)); if (v > 0) return clampPct(v); } catch (_) {}
  return MAP_SCALE_DEFAULT;
})();
let mapApi = null;
export const getMapScale = () => mapScalePct;
export function setMapScale(pct, save = true) {
  mapScalePct = clampPct(pct);
  if (save) { try { localStorage.setItem(MAP_KEY, String(mapScalePct)); } catch (_) {} }
  if (mapApi) mapApi.setPixelRatio(mapScalePct / 100);
  return mapScalePct;
}

export async function createMapLayer({ renderer, camera, onStatus }) {
  if (query.get('map') === '0') return null;
  const gameCanvas = renderer.domElement;
  const mapCanvas = document.createElement('canvas');
  mapCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;z-index:0';
  gameCanvas.parentNode.insertBefore(mapCanvas, gameCanvas);
  gameCanvas.style.position = 'fixed'; gameCanvas.style.inset = '0'; gameCanvas.style.zIndex = '1';
  try {
    const url = new URL('map/rg-map.js', document.baseURI).href;
    const { createRGMap } = await import(/* @vite-ignore */ url);
    const map = await createRGMap({ canvas: mapCanvas, pixelRatio: mapScalePct / 100, onStatus });
    const fit = () => map.setSize(window.innerWidth, window.innerHeight);
    fit(); window.addEventListener('resize', fit);
    mapApi = map;
    const pos = { x: 0, y: 0, z: 0 }, quat = { x: 0, y: 0, z: 0, w: 1 };
    return {
      hasBall: map.hasBall,
      setBall: (pos, q, visible) => map.setBall(pos, q, visible),
      render(plane) {
        if (malikPose.valid && !query.get('dbgcam')) {   // cámara de Malik: el mapa usa su pose original (marco del mapa)
          map.render(malikPose.pos, malikPose.quat, malikPose.fov, camera.aspect, camera.near, camera.far, plane, true);
          return;
        }
        camera.updateMatrixWorld();
        pos.x = camera.position.x; pos.y = camera.position.y; pos.z = camera.position.z;
        quat.x = camera.quaternion.x; quat.y = camera.quaternion.y; quat.z = camera.quaternion.z; quat.w = camera.quaternion.w;
        map.render(pos, quat, camera.fov, camera.aspect, camera.near, camera.far, plane);
      },
    };
  } catch (err) {
    console.error('No se pudo cargar el mapa:', err);
    mapCanvas.remove(); gameCanvas.style.position = ''; gameCanvas.style.zIndex = '';
    renderer.setClearColor(0x9eb7c9, 1);
    return null;
  }
}
