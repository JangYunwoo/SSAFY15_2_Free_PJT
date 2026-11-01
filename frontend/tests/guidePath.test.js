import test from 'node:test';
import assert from 'node:assert/strict';
import { findWalkingRoute, smoothWalkingRoute, remainingCorners, routeTo } from '../src/game/navigation.js';
import { createGuideCost, GUIDE_COST } from '../src/game/guideCost.js';

// 20×20 열린 땅 · x 가 −1 ~ 1 인 세로 띠는 선로(걸을 수 있지만 비쌈) · z 0 근처 한 칸만 선로를 건너는 육교 대신 "싼 건널목"
const OPEN = { width: 20, height: 20, step: 0.5, radius: 0.5 };
const walkAll = (x, z) => Math.abs(x) < 9.5 && Math.abs(z) < 9.5;
const railBand = (x, z) => Math.abs(x) < 1 && Math.abs(z - 6) > 1;
const length = (path) => path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - path[i].x, p.z - path[i].z), 0);
const onRail = (path, step = 0.1) => {
  let hits = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step);
    for (let k = 0; k <= n; k++) if (railBand(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n)) hits++;
  }
  return hits * step;
};

test('guide cost charges rails, wall edges and decor but never blocks', () => {
  const cost = createGuideCost({ canWalk: (x, z, rad) => x + rad < 5, isRail: (x) => x < -5, nearDecor: (x, z) => z > 5 });
  assert.equal(cost(0, 0), 1);
  assert.equal(cost(-6, 0), GUIDE_COST.rail);
  assert.equal(cost(4.5, 0), GUIDE_COST.wall, 'within clearance of a wall');
  assert.equal(cost(0, 6), GUIDE_COST.decor);
  assert.equal(cost(-6, 6), GUIDE_COST.rail, 'the highest charge wins');
});

test('guide route crosses the rail band straight (or at the crossing) instead of running along it', () => {
  const cost = createGuideCost({ canWalk: walkAll, isRail: railBand });
  const start = { x: -2, z: -8 }, target = { x: 2, z: 8 };
  const plain = findWalkingRoute(walkAll, start, target, OPEN);
  const guided = findWalkingRoute(walkAll, start, target, { ...OPEN, cost, smooth: true });
  assert.ok(onRail(plain) > 4, `a plain route runs ${onRail(plain).toFixed(2)} along the rails`);
  assert.ok(onRail(guided) <= 2.2, `guided route spends ${onRail(guided).toFixed(2)} on the rails`);
});

test('smoothing pulls a zigzag straight without cutting through blocked ground', () => {
  const zigzag = [{ x: 0, z: 0 }, { x: 0.5, z: 0.5 }, { x: 1, z: 0 }, { x: 1.5, z: 0.5 }, { x: 2, z: 0 }, { x: 2.5, z: 0.5 }, { x: 3, z: 0 }];
  assert.deepEqual(smoothWalkingRoute(zigzag, walkAll), [zigzag[0], zigzag.at(-1)]);
  const wall = (x, z) => walkAll(x, z) && !(Math.abs(x - 1.5) < 0.3 && z < 0.4);
  const around = smoothWalkingRoute(zigzag, wall);
  assert.ok(around.length > 2, 'keeps a corner where the straight line is blocked');
  for (let i = 1; i < around.length; i++) {
    const a = around[i - 1], b = around[i];
    for (let k = 0; k <= 20; k++) assert.ok(wall(a.x + (b.x - a.x) * k / 20, a.z + (b.z - a.z) * k / 20));
  }
  assert.ok(length(smoothWalkingRoute(zigzag, walkAll)) < length(zigzag));
});

test('a guide route is one forward line: corners already passed are not walked back to', () => {
  const corners = [{ x: -8, z: 0 }, { x: -8, z: -8 }, { x: 0, z: -8 }];
  const target = corners.at(-1);
  assert.deepEqual(remainingCorners({ x: -9, z: 3 }, corners, target), corners);
  assert.deepEqual(remainingCorners({ x: -7, z: -8 }, corners, target), [{ x: 0, z: -8 }]);
  const path = routeTo(walkAll, { x: -7, z: -8 }, target, { ...OPEN, smooth: true });
  for (let i = 1; i < path.length; i++) assert.ok(path[i].x >= path[i - 1].x - 1e-6, 'never turns back');
});
