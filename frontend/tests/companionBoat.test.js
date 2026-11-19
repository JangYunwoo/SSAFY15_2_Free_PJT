import test from 'node:test';
import assert from 'node:assert/strict';
import { boatFollowStep, BOAT_FOLLOW_GAP } from '../src/game/companionBoat.js';

test('the companion boat starts beside the user on water and then trails behind at the gap', () => {
  const trail = []; let me = null;
  const user = { x: 0, z: 0, heading: 0, speed: 6 };
  me = boatFollowStep(me, user, trail, 0.1);
  assert.ok(Math.hypot(me.x, me.z) > 1, 'not on top of the user boat');
  for (let i = 0; i < 400; i++) { user.z += 6 * 0.05; me = boatFollowStep(me, user, trail, 0.05); }
  const d = Math.hypot(user.x - me.x, user.z - me.z);
  assert.ok(d > BOAT_FOLLOW_GAP * 0.6 && d < BOAT_FOLLOW_GAP * 2.2, `keeps a gap behind: ${d}`);
  assert.ok(me.z < user.z, 'behind, not ahead');
});

test('it never leaves the water: a step onto land is refused and it waits', () => {
  const nav = (x) => x < 5; // water only west of x=5
  const trail = []; let me = { x: 0, z: 0, heading: Math.PI / 2, v: 0 };
  const user = { x: 30, z: 0, heading: Math.PI / 2, speed: 6 }; // the user boat went (impossibly) over land
  for (let i = 0; i < 200; i++) me = boatFollowStep(me, user, trail, 0.1, nav);
  assert.ok(me.x < 5, `stayed on water: ${me.x}`);
});

test('it slows to a stop when the user stops (no overlap, no jump)', () => {
  const trail = []; let me = null; const user = { x: 0, z: 0, heading: 0, speed: 0 };
  me = boatFollowStep(me, user, trail, 0.1);
  let maxStep = 0;
  for (let i = 0; i < 300; i++) { const before = { ...me }; me = boatFollowStep(me, user, trail, 0.05); maxStep = Math.max(maxStep, Math.hypot(me.x - before.x, me.z - before.z)); }
  assert.ok(Math.hypot(user.x - me.x, user.z - me.z) > 1, 'not on the user');
  assert.ok(maxStep < 1, `smooth: ${maxStep}`);
});
