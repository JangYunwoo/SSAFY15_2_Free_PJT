import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTapTracker, mapTapAction, mapToWorld, worldToMap, isSeaPick } from '../src/game/mapPick.js';

const size = { width: 800, height: 600 };
const near = (a, b, eps = 1e-9) => assert(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('map screen point converts to world x/z at the default view', () => {
  const view = { k: 4, cx: 0, cz: 0 };
  const rect = { left: 100, top: 50, width: 800, height: 600 };
  const center = mapToWorld(view, size, rect, 500, 350);
  near(center.x, 0); near(center.z, 0);
  const p = mapToWorld(view, size, rect, 540, 310);
  near(p.x, 10); near(p.z, -10);
});

test('conversion stays exact on a zoomed, panned map drawn at a different CSS size (DPR)', () => {
  const view = { k: 2.5 * 3, cx: 31.2, cz: -18.4 };
  const rect = { left: 12, top: 40, width: 400, height: 300 }; // canvas is 2x the CSS box
  for (const [x, z] of [[31.2, -18.4], [40, -10], [10.5, -30.25]]) {
    const s = worldToMap(view, size, x, z);
    const w = mapToWorld(view, size, rect, rect.left + s.x * rect.width / size.width, rect.top + s.y * rect.height / size.height);
    near(w.x, x, 1e-9); near(w.z, z, 1e-9);
  }
});

const clock = () => { let t = 0; return { now: () => t, wait: (ms) => { t += ms; } }; };
const ev = (x, y, extra = {}) => ({ pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, ...extra });

test('small minimap tap only opens the big map; big map tap picks a destination', () => {
  const c = clock(), tap = createTapTracker({ now: c.now });
  tap.down(ev(10, 10)); const r = tap.up(ev(11, 10));
  assert.equal(r.tap, true);
  assert.equal(mapTapAction(false, r), 'open');
  assert.equal(mapTapAction(true, r), 'pick');
  assert.deepEqual([r.x, r.y], [11, 10]);
});

test('dragging the map never creates a destination, even if it ends where it started', () => {
  const c = clock(), tap = createTapTracker({ now: c.now });
  tap.down(ev(100, 100));
  assert.deepEqual(tap.move(ev(130, 100)), { dx: 30, dy: 0 });
  tap.move(ev(100, 100));
  const r = tap.up(ev(100, 100));
  assert.equal(r.tap, false);
  assert.equal(mapTapAction(true, r), null);
  assert.equal(mapTapAction(false, r), null);
});

test('a long press is not a click', () => {
  const c = clock(), tap = createTapTracker({ now: c.now });
  tap.down(ev(0, 0)); c.wait(900);
  assert.equal(tap.up(ev(0, 0)).tap, false);
});

test('touch taps tolerate finger jitter while touch drags and pinches are rejected', () => {
  const c = clock(), tap = createTapTracker({ now: c.now });
  const touch = (x, y, id = 7) => ev(x, y, { pointerType: 'touch', pointerId: id });
  tap.down(touch(50, 50)); tap.move(touch(56, 53));
  assert.equal(tap.up(touch(56, 53)).tap, true, 'a 7px wobble on touch is still a tap');
  tap.down(touch(50, 50)); tap.move(touch(80, 60));
  assert.equal(tap.up(touch(80, 60)).tap, false, 'a touch drag pans instead of picking');
  tap.down(touch(50, 50)); tap.down(touch(90, 90, 8));
  assert.equal(tap.up(touch(90, 90, 8)), null, 'second finger is ignored');
  assert.equal(tap.up(touch(50, 50)).tap, false, 'pinch gesture is not a tap');
  // a mouse needs a tighter threshold than a finger
  tap.down(ev(50, 50)); tap.move(ev(56, 53));
  assert.equal(tap.up(ev(56, 53)).tap, false);
});

test('tap duration uses the input timestamps, not when a busy frame finally runs the handler', () => {
  const c = clock(), tap = createTapTracker({ now: c.now });
  tap.down(ev(0, 0, { timeStamp: 1000 })); c.wait(2000); // a slow frame delays the pointerup handler
  assert.equal(tap.up(ev(0, 0, { timeStamp: 1120 })).tap, true);
  tap.down(ev(0, 0, { timeStamp: 3000 }));
  assert.equal(tap.up(ev(0, 0, { timeStamp: 3900 })).tap, false, 'a real long press is still rejected');
});

test('pointercancel clears the press so the next release does nothing', () => {
  const tap = createTapTracker({ now: () => 0 });
  tap.down(ev(0, 0)); tap.cancel();
  assert.equal(tap.active, false);
  assert.equal(tap.up(ev(0, 0)), null);
  assert.equal(mapTapAction(true, null), null);
});

test('isSeaPick: only open boat water with no walkable land nearby is a sea destination', () => {
  const water = (x) => x > 10;
  assert.equal(isSeaPick(water, { x: 50, z: 0 }, null), true);
  assert.equal(isSeaPick(water, { x: 50, z: 0 }, { x: 45, z: 0, snapped: true }), false, 'land nearby: walk there');
  assert.equal(isSeaPick(water, { x: 0, z: 0 }, null), false, 'not boat water (outside the routes)');
  assert.equal(isSeaPick(undefined, { x: 50, z: 0 }, null), false, 'world without boat water');
  assert.equal(isSeaPick(water, null, null), false);
});
