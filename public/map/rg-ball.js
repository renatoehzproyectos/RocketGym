// Pelota original de Malik (Ball_DefaultBall00 + material recuperado con reflejos y luz propia), dentro de la escena del mapa
// para que use su iluminación y su cubemap de reflejos. Marco del mapa: x, z, y; el grupo raíz tiene escala 0.01 (uu -> m).
import * as THREE from 'three';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {createRecoveredVehicle, prepareVehicleGeometry} from './recovered-vehicles.js';

export async function createRGBall(scene) {
  const [asset, material] = await Promise.all([
    new GLTFLoader().loadAsync('./map/assets/original/ball/Ball_DefaultBall00.gltf'),
    createRecoveredVehicle('Ball'),
  ]);
  const ball = asset.scene; ball.name = 'Rocket League ball'; ball.updateMatrixWorld(true);
  let radius = 0; const v = new THREE.Vector3();
  ball.traverse(n => {
    if (!n.isMesh) return;
    n.geometry = prepareVehicleGeometry(n.geometry.clone()); n.material = material; n.frustumCulled = false;
    const a = n.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(n.matrixWorld); radius = Math.max(radius, v.length()); }
  });
  ball.scale.multiplyScalar(92.75 / radius);   // radio visual 92.75 uu (la colisión de RocketSim usa 91.25)
  const root = new THREE.Group(); root.scale.setScalar(0.01); root.add(ball); root.visible = false; scene.add(root);
  return {
    /** pos: uu en ejes RocketSim; q: orientación de RocketGym (marco three.js); se pasa al marco del mapa (reflejo en Z). */
    set(pos, q, visible) {
      root.visible = visible;
      ball.position.set(pos.x, pos.z, pos.y);
      ball.quaternion.set(-q.x, -q.y, q.z, q.w);
    },
  };
}
