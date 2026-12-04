// Snapshot del estado físico (pelota + auto local) en dos casillas fijas prev/curr, sin asignar memoria por frame.
// Usa get*StatePtr + HEAPF32 si el WASM lo ofrece; si no, cae a get*State (legacy, asigna objetos).
// Una sola lectura por frame (después del while de ticks): menos basura -> menos tirones por GC.

export function createPhysicsState({ Module, carId }) {
  // ---------- estado físico (dos "casillas" fijas prev/curr) ----------
  // FIX GC: 1 snapshot/frame.
  // Prefer get*StatePtr + HEAPF32 (zero-alloc). If HEAPF32 missing or Ptr fails → legacy.
  function makeStateSlot() {
    return {
      ballPos: { x: 0, y: 0, z: 0 }, ballVel: { x: 0, y: 0, z: 0 },
      ballAngVel: { x: 0, y: 0, z: 0 }, ballRot: new Float32Array(9),
      carPos: { x: 0, y: 0, z: 0 }, carVel: { x: 0, y: 0, z: 0 }, carRot: new Float32Array(9),
      boost: 0, isOnGround: false, isSupersonic: false,
    };
  }
  function readVectorInto(embindVec, out) {
    for (let i = 0; i < 9; i++) out[i] = embindVec.get(i);
    embindVec.delete();
  }

  // Detect Ptr API + usable heap view.
  // Recent Emscripten keeps HEAPF32 private unless EXPORTED_RUNTIME_METHODS includes it.
  function getHeapF32() {
    if (Module.HEAPF32) return Module.HEAPF32;
    if (Module.HEAP8) return new Float32Array(Module.HEAP8.buffer);
    if (Module.HEAPU8) return new Float32Array(Module.HEAPU8.buffer);
    if (Module.wasmMemory) return new Float32Array(Module.wasmMemory.buffer);
    // Last resort: dig into wasm exports
    try {
      const mem = Module.asm?.memory || Module.wasmExports?.memory
        || Module.instance?.exports?.memory;
      if (mem && mem.buffer) return new Float32Array(mem.buffer);
    } catch (_) {}
    return null;
  }
  let _heapF32 = getHeapF32();
  // Re-resolve once more after a tick in case memory views are filled late
  if (!_heapF32 && typeof Module.getBallStatePtr === 'function') {
    try { Module.getBallStatePtr(); _heapF32 = getHeapF32(); } catch (_) {}
  }
  const hasPtr = typeof Module.getBallStatePtr === 'function'
              && typeof Module.getCarStatePtr === 'function'
              && _heapF32 != null;
  console.log('[RocketSim] HEAPF32 available:', !!_heapF32, 'hasPtr:', hasPtr);

  let _ballView = null, _carView = null, _heapBuf = null, _ballPtr = 0, _carPtr = 0;
  function viewAt(ptr, isBall) {
    // Refresh heap view if memory grew (ALLOW_MEMORY_GROWTH)
    // Layout (same as get*State): pos[0..2] vel[3..5] angVel[6..8] rot[9..17]
    // ball: +radius[18]  → need 19 floats
    // car:  +boost[18] isOnGround[19] ... isSupersonic[25] → need 26 floats
    const h = _heapF32 || getHeapF32();
    if (!h) throw new Error('no HEAPF32');
    const buf = h.buffer;
    if (buf !== _heapBuf) {
      _heapBuf = buf; _heapF32 = new Float32Array(buf);
      _ballView = null; _carView = null; _ballPtr = 0; _carPtr = 0;
    }
    if (isBall) {
      if (!_ballView || _ballPtr !== ptr) { _ballView = new Float32Array(buf, ptr, 19); _ballPtr = ptr; }
      return _ballView;
    }
    if (!_carView || _carPtr !== ptr) { _carView = new Float32Array(buf, ptr, 26); _carPtr = ptr; }
    return _carView;
  }

  function snapshotIntoLegacy(slot) {
    const bs = Module.getBallState();
    const cs = Module.getCarState(carId);
    slot.ballPos.x = bs.pos.x; slot.ballPos.y = bs.pos.y; slot.ballPos.z = bs.pos.z;
    if (bs.vel) {
      slot.ballVel.x = bs.vel.x; slot.ballVel.y = bs.vel.y; slot.ballVel.z = bs.vel.z;
    } else {
      slot.ballVel.x = slot.ballVel.y = slot.ballVel.z = 0;
    }
    if (bs.angVel) {
      slot.ballAngVel.x = bs.angVel.x; slot.ballAngVel.y = bs.angVel.y; slot.ballAngVel.z = bs.angVel.z;
    } else {
      slot.ballAngVel.x = slot.ballAngVel.y = slot.ballAngVel.z = 0;
    }
    readVectorInto(bs.rot, slot.ballRot);
    slot.carPos.x = cs.pos.x; slot.carPos.y = cs.pos.y; slot.carPos.z = cs.pos.z;
    slot.carVel.x = cs.vel.x; slot.carVel.y = cs.vel.y; slot.carVel.z = cs.vel.z;
    readVectorInto(cs.rot, slot.carRot);
    slot.boost = cs.boost;
    slot.isOnGround = cs.isOnGround;
    slot.isSupersonic = cs.isSupersonic;
  }

  function snapshotInto(slot) {
    if (hasPtr) {
      try {
        const bp = Module.getBallStatePtr();
        const cp = Module.getCarStatePtr(carId);
        if (bp && cp) {
          const b = viewAt(bp, true), c = viewAt(cp, false);
          // Layout: 0 pos, 3 vel, 6 angVel, 9 rot (9 floats), 18 extras
          slot.ballPos.x = b[0]; slot.ballPos.y = b[1]; slot.ballPos.z = b[2];
          slot.ballVel.x = b[3]; slot.ballVel.y = b[4]; slot.ballVel.z = b[5];
          slot.ballAngVel.x = b[6]; slot.ballAngVel.y = b[7]; slot.ballAngVel.z = b[8];
          for (let i = 0; i < 9; i++) slot.ballRot[i] = b[9 + i];
          slot.carPos.x = c[0]; slot.carPos.y = c[1]; slot.carPos.z = c[2];
          slot.carVel.x = c[3]; slot.carVel.y = c[4]; slot.carVel.z = c[5];
          for (let i = 0; i < 9; i++) slot.carRot[i] = c[9 + i];
          slot.boost = c[18];
          slot.isOnGround = c[19] !== 0;
          slot.isSupersonic = c[25] !== 0;
          return;
        }
      } catch (e) {
        console.warn('get*StatePtr failed, falling back to legacy:', e);
      }
    }
    snapshotIntoLegacy(slot);
  }

  const slotA = makeStateSlot();
  const slotB = makeStateSlot();
  snapshotInto(slotA);
  snapshotInto(slotB);
  let prevState = slotA, currState = slotB, useA = true;
  console.log('[RocketSim] state API:', hasPtr ? 'get*StatePtr (zero-alloc)' : 'legacy get*State');

  function advance() {
    const nextSlot = useA ? slotA : slotB;
    snapshotInto(nextSlot);
    prevState = currState;
    currState = nextSlot;
    useA = !useA;
  }
  /** Refresca ambas casillas con el estado actual (p. ej. tras un saque con el sim en pausa). */
  function snapshotBoth() { snapshotInto(currState); snapshotInto(prevState); }

  return {
    get curr() { return currState; },
    get prev() { return prevState; },
    advance, snapshotBoth, snapshotInto, hasPtr,
  };
}
