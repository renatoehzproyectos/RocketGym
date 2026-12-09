// Los spawns deben coincidir exactamente con la tabla de Rocket League (X, Y, Z, yaw en grados).
import assert from 'node:assert/strict';
import { spawnPose, spawnSlots } from '../../src/core/spawns.js';
const deg = (r) => Math.round(r * 180 / Math.PI * 1e6) / 1e6;
const BLUE = [[-2048, -2560, 17, 45], [2048, -2560, 17, 135], [-256, -3840, 17, 90], [256, -3840, 17, 90], [0, -4608, 17, 90]];
const ORANGE = [[2048, 2560, 17, -135], [-2048, 2560, 17, -45], [256, 3840, 17, -90], [-256, 3840, 17, -90], [0, 4608, 17, -90]];
[[0, BLUE], [1, ORANGE]].forEach(([team, tbl]) => tbl.forEach((e, i) => {
  const p = spawnPose(team, i);
  assert.deepEqual([p.x + 0, p.y + 0, p.z, deg(p.yaw)].map((v) => (Object.is(v, -0) ? 0 : v)), e, `team ${team} spawn ${i}`);
}));
assert.deepEqual(spawnSlots(3), [0, 1, 4]); assert.deepEqual(spawnSlots(1), [0]); assert.deepEqual(spawnSlots(2), [0, 1]);
console.log('ok - los 10 spawns coinciden exactamente con la tabla de Rocket League');
