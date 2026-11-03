import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORLD_TARGET_FPS,
  sampleWorldResolution,
} from '../src/game/worldResolution.js';

const sample = (patch = {}) => sampleWorldResolution({
  fps: WORLD_TARGET_FPS - 1,
  span: 1000,
  pixelRatio: 1.5,
  slowSamples: 0,
  active: true,
  ...patch,
});

test('world resolution drops after two consecutive samples below 55 FPS', () => {
  const first = sample();
  assert.deepEqual(first, { pixelRatio: 1.5, slowSamples: 1, changed: false });
  assert.deepEqual(sample({ slowSamples: first.slowSamples }), { pixelRatio: 1.25, slowSamples: 0, changed: true });
});

test('world resolution keeps quality at target FPS and resets slow samples', () => {
  assert.deepEqual(sample({ fps: WORLD_TARGET_FPS, slowSamples: 1 }), { pixelRatio: 1.5, slowSamples: 0, changed: false });
});

test('world resolution never drops below one', () => {
  assert.deepEqual(sample({ pixelRatio: 1.1, slowSamples: 1 }), { pixelRatio: 1, slowSamples: 0, changed: true });
  assert.deepEqual(sample({ pixelRatio: 1, slowSamples: 1 }), { pixelRatio: 1, slowSamples: 2, changed: false });
});

test('world resolution ignores mode transitions and suspended frames', () => {
  assert.deepEqual(sample({ active: false, slowSamples: 1 }), { pixelRatio: 1.5, slowSamples: 0, changed: false });
  assert.deepEqual(sample({ span: 1600, slowSamples: 1 }), { pixelRatio: 1.5, slowSamples: 0, changed: false });
});
