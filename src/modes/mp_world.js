// Adaptador de física del multijugador: un coche por jugador (slot), pool reutilizable (el .wasm no puede borrar
// coches: los libres se aparcan lejos), colocación de saque con los spawns exactos de RL y lectura sin asignar memoria.
// Solo depende de `Module` (el mismo objeto en el navegador y en los tests con el .wasm real).
(function (root) {
  'use strict';

  const PARK = { x: 0, y: 30000, z: 3000 };

  /** opts: {spawns: {spawnPose(team, idx), spawnSlots(count)}} */
  function createWorld(Module, ownCarId, opts) {
    const spawns = (opts && opts.spawns) || root.RLSpawns;
    const cars = [{ id: ownCarId, team: 0, slot: null, own: true }];   // el coche del jugador local nunca se aparca
    const bySlot = new Map();
    const views = new Map();   // id -> {buf, ptr, f32}
    const hasPtr = typeof Module.getCarStatePtr === 'function' && Module.memory && Module.memory.buffer;

    function view(id) {
      if (!hasPtr) return null;
      const ptr = Module.getCarStatePtr(id);
      if (!ptr) return null;
      const buf = Module.memory.buffer;
      let v = views.get(id);
      if (!v || v.buf !== buf || v.ptr !== ptr) { v = { buf, ptr, f32: new Float32Array(buf, ptr, 32) }; views.set(id, v); }
      return v.f32;
    }

    const api = {
      get cars() { return cars; },
      carOf(slot) { const c = bySlot.get(slot); return c ? c.id : null; },
      /** Asigna un coche al jugador `slot` (`own`: el coche local). Reutiliza uno libre del mismo equipo si lo hay. */
      acquire(slot, team, own) {
        let c = bySlot.get(slot);
        if (c) return c.id;
        if (own) { c = cars[0]; if (c.slot !== null) { bySlot.delete(c.slot); } }
        else {
          c = cars.find((x) => !x.own && x.slot === null && x.team === team);
          if (!c) { c = { id: Module.addCar(team), team, slot: null, own: false }; cars.push(c); }
        }
        c.slot = slot; bySlot.set(slot, c);
        if (!own) api.park(c, false);   // hasta que se coloque, que no estorbe
        return c.id;
      },
      release(slot) {
        const c = bySlot.get(slot);
        if (!c) return;
        bySlot.delete(slot); c.slot = null;
        if (!c.own) api.park(c, true);
      },
      park(c, ctl) {
        Module.setCarPose(c.id, PARK.x, PARK.y, PARK.z, 0, 0, 0, 0);
        if (ctl) Module.setCarControls(c.id, 0, 0, 0, 0, 0, false, false, false);
      },
      /** Se llama cada tick: los coches libres no deben caer ni acumular velocidad. */
      parkFree() { for (let i = 1; i < cars.length; i++) if (cars[i].slot === null) Module.setCarPose(cars[i].id, PARK.x, PARK.y, PARK.z, 0, 0, 0, 0); },
      /** Saque: posición exacta de RL según el hueco del equipo y cuántos hay en él. */
      place(slot, team, teamIdx, teamCount) {
        const id = api.carOf(slot); if (id == null) return false;
        const sl = spawns.spawnSlots(Math.max(1, teamCount)), p = spawns.spawnPose(team, sl[teamIdx % sl.length]);
        Module.setCarPose(id, p.x, p.y, p.z, p.yaw, 0, 0, 0);
        Module.setCarBoost(id, 33.3);
        Module.setCarControls(id, 0, 0, 0, 0, 0, false, false, false);
        return true;
      },
      setControls(slot, c) {
        const id = api.carOf(slot); if (id == null || !c) return;
        Module.setCarControls(id, c.throttle, c.steer, c.pitch, c.yaw, c.roll, !!c.jump, !!c.boost, !!c.handbrake);
      },
      /** Lee el coche del jugador `slot` en `out` ({x,y,z,vx,vy,vz,rot[9],boost,ground,sup}); false si no existe. */
      read(slot, out) {
        const id = api.carOf(slot); if (id == null) return false;
        return api.readId(id, out);
      },
      readId(id, out) {
        const f = view(id);
        if (f) {
          out.x = f[0]; out.y = f[1]; out.z = f[2]; out.vx = f[3]; out.vy = f[4]; out.vz = f[5];
          if (!out.rot) out.rot = new Array(9);
          for (let i = 0; i < 9; i++) out.rot[i] = f[9 + i];
          out.boost = f[18]; out.ground = f[19] !== 0; out.sup = f[25] !== 0;
          return Number.isFinite(out.x + out.y + out.z);
        }
        const cs = Module.getCarState(id);
        if (!cs || !cs.pos) return false;
        out.x = cs.pos.x; out.y = cs.pos.y; out.z = cs.pos.z; out.vx = cs.vel.x; out.vy = cs.vel.y; out.vz = cs.vel.z;
        if (!out.rot) out.rot = new Array(9);
        for (let i = 0; i < 9; i++) out.rot[i] = cs.rot.get(i);
        out.boost = cs.boost; out.ground = !!cs.isOnGround; out.sup = !!cs.isSupersonic;
        return true;
      },
      readBall(out) {
        const b = Module.getBallState();
        out.x = b.pos.x; out.y = b.pos.y; out.z = b.pos.z; out.vx = b.vel.x; out.vy = b.vel.y; out.vz = b.vel.z;
        out.wx = b.angVel.x; out.wy = b.angVel.y; out.wz = b.angVel.z;
        return Number.isFinite(out.x + out.y + out.z);
      },
      /** Migración de host: reconstruye el mundo desde el último estado de red (el .wasm solo admite yaw, no pitch/roll). */
      applySnapshot(snap) {
        if (!snap) return;
        const b = snap.ball;
        Module.setBallState(b.x, b.y, b.z, b.vx, b.vy, b.vz);
        for (const c of snap.cars) {
          const id = api.carOf(c.slot); if (id == null) continue;
          Module.setCarPose(id, c.x, c.y, Math.max(c.z, 17), Math.atan2(c.rot[1], c.rot[0]), c.vx, c.vy, c.vz);
          Module.setCarBoost(id, c.boost);
        }
      },
    };
    return api;
  }

  const api = { createWorld, PARK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MPWorld = api;
})(typeof window !== 'undefined' ? window : globalThis);
