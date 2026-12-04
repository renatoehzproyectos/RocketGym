// three.js r128 (npm) + GLTFLoader. Se exporta como objeto mutable y también como `window.THREE`,
// porque los modos heredados (multiplayer, nametags...) usan el global `THREE` y `RS.THREE`.
import * as ThreeNS from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const THREE = { ...ThreeNS, GLTFLoader };
window.THREE = THREE;
export * from 'three';
export { GLTFLoader };
export default THREE;
