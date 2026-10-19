import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findWalkingRoute, clearSegment, routeProgress, reachedDestination } from '../src/game/navigation.js';

const bounds = { width: 20, height: 20 };
function verify(path, canWalk, target) {
  assert(path?.length >= 2);
  for (let i = 1; i < path.length; i++) assert(clearSegment(canWalk, path[i - 1], path[i]), 'every route segment must avoid obstacles');
  assert(Math.hypot(path.at(-1).x - target.x, path.at(-1).z - target.z) <= 1.3);
}
test('finds a route around a building instead of drawing through it', () => {
  const walk = (x, z) => !(Math.abs(x) < 2 && Math.abs(z) < 3);
  const target = { x: 7, z: 0 };
  const path = findWalkingRoute(walk, { x: -7, z: 0 }, target, bounds);
  verify(path, walk, target);
  assert(path.some((p) => Math.abs(p.z) >= 3));
});
test('crosses the river using a narrow bridge', () => {
  const walk = (x, z) => Math.abs(z) >= 2 || Math.abs(x - 4) <= 0.6;
  const target = { x: -4, z: 7 };
  const path = findWalkingRoute(walk, { x: -4, z: -7 }, target, bounds);
  verify(path, walk, target);
  assert(path.some((p) => Math.abs(p.x - 4) <= 0.6));
});
test('chooses an accessible approach beside a blocked sign', () => {
  const walk = (x, z) => Math.hypot(x - 4, z) > 0.8;
  const target = { x: 4, z: 0 };
  const path = findWalkingRoute(walk, { x: -4, z: 0 }, target, bounds);
  verify(path, walk, target);
  assert(walk(path.at(-1).x, path.at(-1).z));
});
test('disconnected destinations and invalid starting points fail safely', () => {
  assert.equal(findWalkingRoute((x) => Math.abs(x) > 1, { x: -5, z: 0 }, { x: 5, z: 0 }, bounds), null);
  assert.equal(findWalkingRoute(() => false, { x: 0, z: 0 }, { x: 5, z: 0 }, bounds), null);
});
test('remaining route decreases, detects deviation, and ends at zero', () => {
  const path = [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 5 }];
  assert.equal(routeProgress(path, path[0]).remaining, 10);
  assert.equal(routeProgress(path, { x: 5, z: 2 }).remaining, 3);
  assert.equal(routeProgress(path, path.at(-1)).remaining, 0);
  assert(routeProgress(path, { x: -4, z: -4 }).offRoute > 3);
});
test('diagonal routes do not cut through blocked corners', () => {
  const walk = (x, z) => !(x > 0 && x < 2 && z > -2 && z < 0);
  const target = { x: 4, z: 3 };
  const path = findWalkingRoute(walk, { x: -4, z: -3 }, target, bounds);
  verify(path, walk, target);
});
test('arrival triggers near the accessible endpoint, but not across a wall', () => {
  const path = [{ x: -3, z: 0 }, { x: 0, z: 0 }];
  assert.equal(reachedDestination(path, { x: -1, z: 0 }, () => true), false);
  assert.equal(reachedDestination(path, { x: -0.5, z: 0 }, () => true), true);
  assert.equal(reachedDestination(path, path.at(-1), () => true), true);
  assert.equal(reachedDestination(path, { x: -0.5, z: 0 }, (x) => !(x > -0.4 && x < -0.1)), false);
  assert.equal(reachedDestination([], { x: 0, z: 0 }, () => true), false);
});
