import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HomerunPhysics } from '../src/game/minigames/homerunPhysics.js';

const from = { x: 0, y: 0.9, z: 0.35 };
test('home-run trajectories clear the outfield fence and record a real landing distance', () => {
  const physics = new HomerunPhysics(); physics.launch(from, 'hr', 0, () => 0.5);
  let cleared = false;
  for (let i = 0; i < 240; i++) {
    const { position } = physics.step(1 / 60);
    if (position.z < -32 && position.y > 1.65) cleared = true;
    assert(Number.isFinite(position.x) && Number.isFinite(position.y));
  }
  assert(cleared); assert(physics.distance > 100 && physics.distance < 160);
  const first = physics.distance;
  for (let i = 0; i < 60; i++) physics.step(1 / 60);
  assert.equal(physics.distance, first);
});
test('hits land within the outfield and timing controls left/right direction', () => {
  for (const timing of [-0.08, 0.08]) {
    const physics = new HomerunPhysics(); physics.launch(from, 'hit', timing, () => 0.5);
    for (let i = 0; i < 150; i++) physics.step(1 / 60);
    assert(physics.distance > 30 && physics.distance < 90);
    assert.equal(Math.sign(physics.body.position.x), Math.sign(timing));
  }
});
test('low balls rebound from the same oval fence used by the stadium', () => {
  const physics = new HomerunPhysics(); physics.launch({ x: 0, y: 0.7, z: -30 }, 'hit', 0, () => 0.5);
  physics.body.velocity.set(0, 0, -16);
  let bounced = false;
  for (let i = 0; i < 40; i++) { physics.step(1 / 60); if (physics.body.velocity.z > 1) bounced = true; }
  assert(bounced);
});
test('flight is consistent across 30 and 120 fps and reset clears motion', () => {
  const a = new HomerunPhysics(), b = new HomerunPhysics();
  for (const physics of [a, b]) {
    const internalStep = physics.world.internalStep.bind(physics.world);
    physics.world.internalStep = (dt) => {
      internalStep(dt);
      const delayedUntil = performance.now() + 9;
      while (performance.now() < delayedUntil) { /* simulate a loaded shared runner */ }
    };
  }
  a.launch(from, 'hr', 0, () => 0.5); b.launch(from, 'hr', 0, () => 0.5);
  for (let i = 0; i < 30; i++) a.step(1 / 30);
  for (let i = 0; i < 120; i++) b.step(1 / 120);
  assert(a.body.position.distanceTo(b.body.position) < 1e-9);
  a.reset(); assert.equal(a.active, false); assert.equal(a.distance, null);
  assert.equal(a.body.velocity.length(), 0); assert.equal(a.body.angularVelocity.length(), 0);
  assert.equal(a.world.accumulator, 0);
});
