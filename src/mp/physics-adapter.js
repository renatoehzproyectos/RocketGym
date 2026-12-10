/**
 * Adaptador de física WASM para hasta 8 vehículos.
 * - Crea/reutiliza carIds vía Module.addCar(team).
 * - Reutiliza el coche local del single-player (rs.carId + rs.carMesh) para el host/local.
 * - Asigna spawns según equipo y slot.
 * - Limpia vehículos fantasma en desconexión (pool, no destruye el motor).
 * - No deja coches fantasma ni duplicados.
 */
import { TEAM_BLUE, TEAM_ORANGE, MAX_PLAYERS } from './constants.js';
import { spawnPose } from '../core/spawns.js';

export function createPhysicsAdapter({ Module, scene, carMeshTemplate, localCarId = null, localMesh = null, localPlayerId = null }) {
  /** carId (number) -> playerId */
  const carToPlayer = new Map();
  /** playerId -> carId */
  const playerToCar = new Map();
  /** playerId -> THREE.Object3D */
  const meshes = new Map();
  /** pool de carIds libres (si el motor no permite remove) */
  const freeCars = [];
  /** carIds que pertenecen al single-player y no deben ir al pool libre al soltar */
  const reservedCars = new Set();

  if (localCarId != null && localPlayerId) {
    // Reservar el coche ya creado por game.js para el jugador local.
    reservedCars.add(localCarId);
    playerToCar.set(localPlayerId, localCarId);
    carToPlayer.set(localCarId, localPlayerId);
    if (localMesh) {
      meshes.set(localPlayerId, localMesh);
    }
  }

  function tintMesh(mesh, team) {
    if (!mesh) return;
    try {
      mesh.traverse((o) => {
        if (o.isMesh && o.material) {
          if (!o.material.__mpCloned) {
            o.material = o.material.clone();
            o.material.__mpCloned = true;
          }
          if (o.material.color) {
            o.material.color.setHex(team === TEAM_ORANGE ? 0xe67e22 : 0x2a6fd6);
          }
        }
      });
    } catch (_) {}
  }

  function getOrCreateCar(player) {
    if (playerToCar.has(player.id)) {
      const existing = playerToCar.get(player.id);
      // Actualizar tint si cambió de equipo
      const mesh = meshes.get(player.id);
      if (mesh) tintMesh(mesh, player.team);
      return existing;
    }

    let carId = freeCars.pop();
    if (carId == null) {
      try {
        carId = Module.addCar(player.team);
      } catch (e) {
        console.error('[phys] addCar failed', e);
        return null;
      }
    }
    playerToCar.set(player.id, carId);
    carToPlayer.set(carId, player.id);
    player.carId = carId;

    // Spawn
    const pose = spawnPose(player.team, player.spawnIndex >= 0 ? player.spawnIndex : (player.slot % 4));
    try {
      Module.setCarPose(carId, pose.x, pose.y, pose.z, pose.yaw, 0, 0, 0);
      if (typeof Module.setCarBoost === 'function') Module.setCarBoost(carId, 33);
    } catch (e) {
      console.warn('[phys] setCarPose', e);
    }

    // Mesh (clon del Fennec; el local ya tiene el suyo)
    if (scene && carMeshTemplate && !meshes.has(player.id)) {
      try {
        const mesh = carMeshTemplate.clone(true);
        mesh.name = 'car_' + player.id;
        tintMesh(mesh, player.team);
        scene.add(mesh);
        meshes.set(player.id, mesh);
        player.mesh = mesh;
      } catch (e) {
        console.warn('[phys] mesh clone', e);
      }
    } else if (meshes.has(player.id)) {
      tintMesh(meshes.get(player.id), player.team);
      player.mesh = meshes.get(player.id);
    }
    return carId;
  }

  function releaseCar(playerId) {
    const carId = playerToCar.get(playerId);
    if (carId == null) return;
    playerToCar.delete(playerId);
    carToPlayer.delete(carId);

    // Mover fuera del campo y desactivar controles
    try {
      Module.setCarPose(carId, 0, 0, -500, 0, 0, 0, 0);
      Module.setCarControls(carId, 0, 0, 0, 0, 0, false, false, false);
    } catch (_) {}

    // Solo devolver al pool si no es el coche reservado del single-player
    if (!reservedCars.has(carId)) {
      freeCars.push(carId);
    }

    const mesh = meshes.get(playerId);
    if (mesh) {
      // No eliminar el mesh local del single-player
      if (!(localMesh && mesh === localMesh)) {
        try { scene.remove(mesh); } catch (_) {}
      }
      meshes.delete(playerId);
    }
  }

  function applyControls(playerId, ctl) {
    const carId = playerToCar.get(playerId);
    if (carId == null || !ctl) return;
    try {
      Module.setCarControls(
        carId,
        ctl.throttle || 0, ctl.steer || 0, ctl.pitch || 0,
        ctl.yaw || 0, ctl.roll || 0,
        !!ctl.jump, !!ctl.boost, !!ctl.handbrake
      );
    } catch (e) {
      console.warn('[phys] setCarControls', e);
    }
  }

  function getCarState(playerId) {
    const carId = playerToCar.get(playerId);
    if (carId == null) return null;
    try {
      return Module.getCarState(carId);
    } catch (_) {
      return null;
    }
  }

  function getBallState() {
    try {
      return Module.getBallState();
    } catch (_) {
      return null;
    }
  }

  /**
   * Aplica un estado remoto a un coche (solo guests o corrección).
   */
  function applyCarState(playerId, st) {
    const carId = playerToCar.get(playerId);
    if (carId == null || !st || !st.pos) return;
    try {
      // Yaw aproximado desde rot[0],rot[1] (forward X,Y en RocketSim)
      let yaw = 0;
      if (st.rot && st.rot.length >= 2) {
        yaw = Math.atan2(st.rot[1], st.rot[0]);
      }
      if (typeof Module.setCarState === 'function') {
        Module.setCarState(
          carId,
          st.pos.x, st.pos.y, st.pos.z,
          st.vel ? st.vel.x : 0, st.vel ? st.vel.y : 0, st.vel ? st.vel.z : 0
        );
      }
      // setCarPose asegura orientación visual aunque setCarState no toque la rotación
      if (typeof Module.setCarPose === 'function') {
        Module.setCarPose(carId, st.pos.x, st.pos.y, st.pos.z, yaw, 0, 0, 0);
      }
      if (typeof Module.setCarBoost === 'function' && st.boost != null) {
        Module.setCarBoost(carId, st.boost);
      }
    } catch (e) {
      // Algunos builds no tienen setCarState completo; se ignora.
    }
  }

  const _meshPos = { x: 0, y: 0, z: 0 };
  let _meshQuat = null;

  function updateMeshes(rsToThreeInto, rsRotToThreeQuat) {
    const THREE = typeof window !== 'undefined' ? window.THREE : null;
    if (THREE && !_meshQuat) _meshQuat = new THREE.Quaternion();
    for (const [pid, mesh] of meshes) {
      if (!mesh) continue;
      const st = getCarState(pid);
      if (!st || !st.pos) continue;
      if (rsToThreeInto) {
        rsToThreeInto(st.pos.x, st.pos.y, st.pos.z, _meshPos);
        mesh.position.set(_meshPos.x, _meshPos.y, _meshPos.z);
      } else {
        mesh.position.set(st.pos.x * 0.01, st.pos.z * 0.01, -st.pos.y * 0.01);
      }
      // rot: Float32Array(9), array JS, o objeto con .get
      let rot9 = null;
      if (st.rot) {
        if (typeof st.rot.get === 'function') {
          rot9 = new Array(9);
          for (let i = 0; i < 9; i++) rot9[i] = st.rot.get(i);
        } else if (st.rot.length >= 9) {
          rot9 = st.rot;
        }
      }
      if (rot9 && rsRotToThreeQuat && _meshQuat) {
        try {
          rsRotToThreeQuat(rot9, _meshQuat);
          mesh.quaternion.copy(_meshQuat);
        } catch (_) {}
      }
      mesh.visible = true;
    }
  }

  function ensurePlayers(players) {
    const want = new Set(players.map(p => p.id));
    // Liberar los que ya no están
    for (const pid of [...playerToCar.keys()]) {
      if (!want.has(pid)) releaseCar(pid);
    }
    // Crear los nuevos
    for (const p of players) {
      getOrCreateCar(p);
    }
  }

  function resetAllToSpawns(players) {
    for (const p of players) {
      const carId = playerToCar.get(p.id);
      if (carId == null) continue;
      const pose = spawnPose(p.team, p.spawnIndex >= 0 ? p.spawnIndex : (p.slot % 4));
      try {
        Module.setCarPose(carId, pose.x, pose.y, pose.z, pose.yaw, 0, 0, 0);
        if (typeof Module.setCarBoost === 'function') Module.setCarBoost(carId, 33);
      } catch (_) {}
    }
  }

  function clear() {
    for (const pid of [...playerToCar.keys()]) {
      // No liberar el coche reservado del single-player al detener MP
      if (localPlayerId && pid === localPlayerId) {
        playerToCar.delete(pid);
        // dejar carToPlayer limpio del mapping MP pero no tocar el coche
        for (const [cid, p] of [...carToPlayer]) {
          if (p === pid) carToPlayer.delete(cid);
        }
        continue;
      }
      releaseCar(pid);
    }
    freeCars.length = 0;
  }

  /**
   * Vincula el coche ya existente del single-player al jugador local.
   * Útil si ensurePhys se llama antes de conocer el localId.
   */
  function bindLocal(playerId, carId, mesh) {
    if (playerId == null || carId == null) return;
    // Quitar mapping anterior de ese carId si existía
    const prev = carToPlayer.get(carId);
    if (prev && prev !== playerId) {
      playerToCar.delete(prev);
    }
    playerToCar.set(playerId, carId);
    carToPlayer.set(carId, playerId);
    reservedCars.add(carId);
    if (mesh) meshes.set(playerId, mesh);
  }

  return {
    getOrCreateCar,
    releaseCar,
    applyControls,
    getCarState,
    getBallState,
    applyCarState,
    updateMeshes,
    ensurePlayers,
    resetAllToSpawns,
    clear,
    bindLocal,
    get playerToCar() { return playerToCar; },
    get carToPlayer() { return carToPlayer; },
    get carCount() { return playerToCar.size; },
  };
}
