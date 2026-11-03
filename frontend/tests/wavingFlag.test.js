import test from 'node:test';
import assert from 'node:assert/strict';
import { createWavingFlagGeometry } from '../src/game/wavingFlag.js';

test('flag cloth stays attached to its pole while its free edge waves', () => {
  const { geometry, update } = createWavingFlagGeometry();
  const position = geometry.getAttribute('position');
  const anchored = [];
  const free = [];
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(position.getX(i) + 0.25) < 1e-6) anchored.push(i);
    if (Math.abs(position.getX(i) - 0.25) < 1e-6) free.push(i);
  }
  assert.ok(anchored.length > 1);
  assert.ok(free.length > 1);

  update(0);
  const first = free.map((i) => position.getZ(i));
  for (const i of anchored) {
    assert.ok(Math.abs(position.getZ(i)) < 1e-8);
    assert.ok(Math.abs(position.getY(i)) <= 0.165001);
  }

  update(0.5);
  assert.ok(free.some((i, n) => Math.abs(position.getZ(i) - first[n]) > 0.01));
  for (const i of anchored) assert.ok(Math.abs(position.getZ(i)) < 1e-8);
  assert.equal(position.count, geometry.getAttribute('normal').count);
});
