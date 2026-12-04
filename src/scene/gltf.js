// Promesa sobre GLTFLoader (se repetía 3 veces en game.js).
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export function loadGLB(url) {
  return new Promise((resolve, reject) => new GLTFLoader().load(url, resolve, undefined, reject));
}
