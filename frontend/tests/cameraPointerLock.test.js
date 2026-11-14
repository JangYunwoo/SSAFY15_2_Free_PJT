import test from 'node:test';
import assert from 'node:assert/strict';
import { createCameraPointerLock } from '../src/game/cameraPointerLock.js';

function setup() {
  const doc = new EventTarget(), turns = [], errors = [];
  let allowed = true, requests = 0, releases = 0;
  const canvas = { requestPointerLock() { requests++; doc.pointerLockElement = canvas; } };
  doc.exitPointerLock = () => { releases++; doc.pointerLockElement = null; };
  const control = createCameraPointerLock({ canvas, doc, canLock: () => allowed,
    onMove: (x, y) => turns.push([x, y]), onError: (error) => errors.push(error) });
  const move = (x, y) => { const e = new Event('mousemove'); e.movementX = x; e.movementY = y; doc.dispatchEvent(e); };
  return { control, canvas, doc, turns, errors, move, setAllowed: (value) => { allowed = value; },
    get requests() { return requests; }, get releases() { return releases; } };
}

test('same toggle key locks and unlocks; mouse moves rotate only while locked', async () => {
  const h = setup();
  h.move(5, 2);
  await h.control.toggle();
  h.move(7, -4);
  assert.equal(h.control.locked, true);
  assert.equal(h.requests, 1);
  assert.deepEqual(h.turns, [[7, -4]]);
  await h.control.toggle();
  h.move(3, 3);
  assert.equal(h.control.locked, false);
  assert.equal(h.releases, 1);
  assert.deepEqual(h.turns, [[7, -4]]);
  h.control.dispose();
});

test('blocked view cannot lock and an active lock releases when the view becomes blocked', async () => {
  const h = setup();
  h.setAllowed(false);
  await h.control.toggle();
  assert.equal(h.requests, 0);
  h.setAllowed(true);
  await h.control.toggle();
  h.setAllowed(false);
  h.move(5, 5);
  assert.equal(h.control.locked, false);
  assert.equal(h.releases, 1);
  assert.deepEqual(h.turns, []);
  h.control.dispose();
});

test('browser Escape release and unsupported pointer lock leave mouse look inactive', async () => {
  const h = setup();
  await h.control.toggle();
  h.doc.pointerLockElement = null; // Escape is handled by the browser.
  h.move(4, 1);
  assert.deepEqual(h.turns, []);
  h.canvas.requestPointerLock = null;
  await h.control.toggle();
  assert.equal(h.errors.length, 1);
  h.control.dispose();
});
