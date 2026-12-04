// Carga de texturas (sRGB, repetición, anisotropía), mapeo triplanar y fondo de cielo.
import * as THREE from 'three';

export function createTextures({ renderer, scene }) {
  // ---------- texturas ----------
  const MAX_ANISO = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  function loadTex(url, { srgb = true, repeat = null, onLoad = null } = {}) {
    const t = new THREE.TextureLoader().load(url, onLoad || undefined);
    if (srgb) t.encoding = THREE.sRGBEncoding;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    t.anisotropy = MAX_ANISO;
    return t;
  }
  // Promedio de brillo de una textura (0-1, en valores crudos) para usarla solo como "detalle" sobre un color base.
  function texAverage(tex, cb) {
    const img = tex.image; if (!img) return;
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data; let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    cb(Math.max(sum / 64, 0.02));
  }
  // Mapeo triplanar (sin UV): sirve para el estadio (sin UVs) y para piezas del auto. Multiplica el
  // color base por el detalle de la textura (normalizado por su promedio, acotado para no explotar).
  //   space 'world': escala en repeticiones por metro · space 'object': repeticiones por unidad local.
  function triplanar(mat, tex, { scale = 0.25, amount = 0.8, space = 'world' } = {}) {
    const U = { uTpTex: { value: tex }, uTpScale: { value: scale }, uTpAmount: { value: amount }, uTpAvg: { value: 0.5 } };
    const setAvg = () => texAverage(tex, v => { U.uTpAvg.value = v; });
    if (tex.image) setAvg(); else { const prev = tex.onUpdate; tex.onUpdate = function () { setAvg(); tex.onUpdate = prev; }; }
    mat.customProgramCacheKey = () => 'tp_' + space;
    mat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, U);
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'varying vec3 vTpP; varying vec3 vTpN;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (space === 'world'
          ? 'vTpP = (modelMatrix * vec4(position, 1.0)).xyz; vTpN = normalize(mat3(modelMatrix) * normal);'
          : 'vTpP = position; vTpN = normalize(normal);'));
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform sampler2D uTpTex; uniform float uTpScale; uniform float uTpAmount; uniform float uTpAvg;\nvarying vec3 vTpP; varying vec3 vTpN;\nvoid main() {')
        .replace('#include <map_fragment>', '#include <map_fragment>\n' +
          'vec3 tpW = pow(abs(vTpN), vec3(4.0)); tpW /= (tpW.x + tpW.y + tpW.z + 1e-5);\n' +
          'vec3 tpC = texture2D(uTpTex, vTpP.zy * uTpScale).rgb * tpW.x + texture2D(uTpTex, vTpP.xz * uTpScale).rgb * tpW.y + texture2D(uTpTex, vTpP.xy * uTpScale).rgb * tpW.z;\n' +
          'float tpL = dot(tpC, vec3(0.3, 0.59, 0.11)) / uTpAvg;\n' +
          'diffuseColor.rgb *= mix(1.0, clamp(tpL, 0.5, 1.8), uTpAmount);');
    };
    return mat;
  }
  // Cielo (equirectangular) como fondo; también da reflejos neutros a los metales.
  let skyEnvTex = null;
  loadTex('assets/sky.webp', { onLoad: t => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = t;
    try {
      const pm = new THREE.PMREMGenerator(renderer);
      skyEnvTex = pm.fromEquirectangular(t).texture; pm.dispose();
      metalMats.forEach(m => { m.envMap = skyEnvTex; m.needsUpdate = true; });
    } catch (_) {}
  } });
  const metalMats = [];

  return {
    loadTex, texAverage, triplanar, MAX_ANISO, metalMats,
    /** Mapa de entorno del cielo; null hasta que carga assets/sky.webp. */
    get skyEnvTex() { return skyEnvTex; },
  };
}
