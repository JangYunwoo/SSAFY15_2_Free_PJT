import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FieldingPhysics } from '../src/game/minigames/fieldingPhysics.js';

test('pop flies land near the indicated reachable target', (t) => {
  // Cannon's real-time frame budget must not drop simulated steps on a throttled CI runner.
  t.mock.method(performance, 'now', () => 0);
  for (const x of [-5, 0, 5]) {
    const physics = new FieldingPhysics(); physics.launch({ x, z: -21 }, 'pop');
    let peak = 0;
    for (let i = 0; i < 120; i++) { physics.step(1 / 60); peak = Math.max(peak, physics.ball.position.y); }
    assert(peak > 5); assert(Math.abs(physics.ball.position.x - x) < 0.3);
    assert(Math.abs(physics.ball.position.z + 21) < 0.6); assert(physics.ball.position.y < 0.6);
  }
});
test('ground balls bounce, stay finite and reset for the next play', (t) => {
  t.mock.method(performance, 'now', () => 0);
  const physics = new FieldingPhysics(); physics.launch({ x: 4, z: -20 }, 'ground');
  let bounced = false;
  for (let i = 0; i < 150; i++) {
    physics.step(1 / 60);
    if (physics.ball.velocity.y > 0.5) bounced = true;
    assert(Number.isFinite(physics.ball.position.x)); assert(physics.ball.position.y > 0.05);
  }
  assert(bounced); physics.reset();
  assert.equal(physics.ball.position.z, 5); assert.equal(physics.ball.velocity.length(), 0);
});

