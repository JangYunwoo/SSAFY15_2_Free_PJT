import test from 'node:test';
import assert from 'node:assert/strict';
import { singleFlight } from '../src/vehicle/singleFlight.js';
import { clampZoom, dragAzimuth, orbitCamera, pinchZoom, START_AZIMUTH, VIEWS, wheelZoom, ZOOM } from '../src/vehicle/viewControls.js';

const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const close = (a, b) => Math.abs(a - b) < 1e-9;

test('a double click on save sends one request; the next click after it finishes goes through', async () => {
  const once = singleFlight();
  const calls = [];
  const gate = deferred();
  const save = once(async (v) => { calls.push(v); await gate.promise; return `saved:${v}`; });
  const first = save(3);
  const second = save(3); // same frame, before React disables the button
  assert.equal(await second, null);
  gate.resolve();
  assert.equal(await first, 'saved:3');
  assert.deepEqual(calls, [3]);
  assert.equal(await save(4), 'saved:4');
  assert.deepEqual(calls, [3, 4]);
});

test('save and equip share one lock, and a failed action releases it', async () => {
  const once = singleFlight();
  const gate = deferred();
  const save = once(async () => { await gate.promise; return 'saved'; });
  const equip = once(async () => 'equipped');
  const s = save();
  assert.equal(await equip(), null, 'equip while saving is ignored');
  gate.resolve(); await s;
  const boom = once(async () => { throw new Error('VERSION_CONFLICT'); });
  await assert.rejects(boom(), /VERSION_CONFLICT/);
  assert.equal(await equip(), 'equipped', 'lock released after an error');
});

test('view buttons put the camera in front of, beside and behind the car (front is +Z, left side is +X)', () => {
  const at = (v) => orbitCamera(VIEWS[v], 1, 3);
  assert.ok(at('front').z > 0 && close(at('front').x, 0), 'front: camera on +Z');
  assert.ok(at('rear').z < 0 && Math.abs(at('rear').x) < 1e-9, 'rear: camera on -Z');
  assert.ok(at('left').x > 0 && Math.abs(at('left').z) < 1e-9, 'left side: camera on +X');
  assert.ok(at('right').x < 0, 'right side: camera on -X');
  const start = orbitCamera(START_AZIMUTH, 1, 2);
  assert.ok(close(start.x, 1.25 * 2) && close(start.z, 1.5 * 2) && close(start.y, 0.7 * 2), 'same first view as the old fixed camera');
});

test('zoom stays within limits and drag/pinch/wheel are sane', () => {
  assert.equal(clampZoom(99), ZOOM.max);
  assert.equal(clampZoom(0), ZOOM.min);
  assert.equal(clampZoom(NaN), ZOOM.start);
  assert.ok(orbitCamera(0, 1.5, 3).z < orbitCamera(0, 1, 3).z, 'zooming in moves the camera closer');
  assert.ok(wheelZoom(1, -100) > 1 && wheelZoom(1, 100) < 1);
  assert.equal(pinchZoom(1, 100, 1000), ZOOM.max);
  assert.equal(pinchZoom(1.2, 0, 50), 1.2, 'no start distance keeps the zoom');
  assert.equal(dragAzimuth(10, 0), 0);
  assert.ok(dragAzimuth(100, 300) < 0, 'dragging right turns the camera the other way so the car seems to turn right');
});

test('a new sticker goes to the first spot that fits the body, judged on the new sticker alone', async () => {
  const { placeDecal, DEFAULT_SPOT } = await import('../src/vehicle/decalPlacement.js');
  const decal = { ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', scale: 0.15, rotation: 0, flipX: false, opacity: 1 };
  const seen = [];
  // a low body: only y <= 0.55 fits (like the sports car where the old (0.5, 0.6) spot was half outside)
  const low = (doc) => { seen.push(doc.decals.length); return doc.decals[0].y <= 0.55; };
  const d = placeDecal({ decals: [{ ...decal, x: 0.1, y: 0.9 }] }, decal, low);
  assert.deepEqual([d.x, d.y], [0.5, 0.55]);
  assert.ok(seen.every((n) => n === 1), 'an existing bad sticker does not block finding a spot');
  const nowhere = placeDecal({ decals: [] }, decal, () => false);
  assert.deepEqual([nowhere.x, nowhere.y], DEFAULT_SPOT, 'falls back to the old default spot');
  assert.deepEqual([placeDecal({ decals: [] }, decal, () => true).x, placeDecal({ decals: [] }, decal, () => true).y], DEFAULT_SPOT, 'bodies where the old spot fits keep it');
});
