// Capa de mapa: Beckwith Park (proyecto de Malik, three r180) en un canvas propio DETRÁS del canvas del juego.
// Reemplaza la cancha/estadio originales. Los archivos viven en public/map (se cargan sin Vite, con su three propio
// vía el importmap de index.html). ?map=0 lo desactiva; ?quality=low|balanced|realistic; ?mapscale=0.4..1 (resolución).
import { query } from '../config.js';

export async function createMapLayer({ renderer, camera, onStatus }) {
  if (query.get('map') === '0') return null;
  const gameCanvas = renderer.domElement;
  const mapCanvas = document.createElement('canvas');
  mapCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;z-index:0';
  gameCanvas.parentNode.insertBefore(mapCanvas, gameCanvas);
  gameCanvas.style.position = 'fixed'; gameCanvas.style.inset = '0'; gameCanvas.style.zIndex = '1';
  const COARSE = window.matchMedia('(pointer: coarse)').matches;
  const scale = Math.min(1, Math.max(0.4, Number(query.get('mapscale')) || (COARSE ? 0.5 : 0.6)));
  try {
    const url = new URL('map/rg-map.js', document.baseURI).href;
    const { createRGMap } = await import(/* @vite-ignore */ url);
    const map = await createRGMap({ canvas: mapCanvas, pixelRatio: scale, onStatus });
    const fit = () => map.setSize(window.innerWidth, window.innerHeight);
    fit(); window.addEventListener('resize', fit);
    const pos = { x: 0, y: 0, z: 0 }, quat = { x: 0, y: 0, z: 0, w: 1 };
    return {
      render(plane) {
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
