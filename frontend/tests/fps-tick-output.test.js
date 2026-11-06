import assert from 'node:assert/strict';
import test from 'node:test';
import { createFpsWorld } from '../src/game/fps/core.js';
import { getFpsMap } from '../src/game/fps/maps.js';

test('simulation-only ticks retain the movement, shot events and combat state of snapshot ticks', async t => {
  const arena = getFpsMap('aurora');
  const worlds = await Promise.all([createFpsWorld(arena), createFpsWorld(arena)]);
  for (const world of worlds) { world.addPlayer('a'); t.after(() => world.dispose()); }
  for (let tick = 0; tick < 90; tick++) {
    const input = { a: { moveX: .3, fireHeld: tick > 20 } };
    const reference = worlds[0].step(input);
    assert.deepEqual(worlds[1].step(input, { snapshot: false }), { events: reference.events });
  }
  assert.deepEqual(worlds[1].snapshot(), worlds[0].snapshot());
});
