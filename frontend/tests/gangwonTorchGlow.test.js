import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zone, tikiTorch, FLAME_GLOW_LIFT } from '../src/game/gangwonBeach.js';

// 2026-11-06: 강원 아일랜드 횃불의 빛 번짐이 높이 0.4 에 고정돼 불이 바닥에 떨어진 것처럼 보였다 → 불꽃 높이(기둥 꼭대기)에
test('tiki torch glow sits on the flame at the top of the pole, not on the ground', () => {
  const world = { glowSpots: [], interactables: [], addCollider() {} };
  const lights = { bulbs: [], flames: [] };
  const Z = zone(world, 10, 20, 0, lights);
  tikiTorch(Z, 1, 2);
  assert.equal(lights.flames.length, 1);
  const [fx, fy, fz] = lights.flames[0];
  assert.ok(fy > 1.5, 'flame on the pole top');
  assert.equal(world.glowSpots.length, 1);
  const [gx, gy, gz, size, , real] = world.glowSpots[0];
  assert.deepEqual([gx, gz], [fx, fz]);
  assert.equal(gy, fy + FLAME_GLOW_LIFT, 'glow at the flame height');
  assert.ok(gy > 1.5, 'not on the ground');
  assert.ok(size <= 1.6, 'small halo on the pole top');
  assert.deepEqual(real, [fx, fz]);
});
