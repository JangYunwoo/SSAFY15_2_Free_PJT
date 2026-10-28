import test from 'node:test';
import assert from 'node:assert/strict';
import { ringHeight } from '../src/game/musicFountain.js';

test('fountain remains valid when clock synchronization moves animation time below zero', () => {
  for (const t of [-100000, -19, -18, -12, -6, -1, -0.001, 0, 0.001, 6, 12, 18, 100000]) {
    for (let jet = 0; jet < 12; jet++) {
      const height = ringHeight(jet, t);
      assert.ok(Number.isFinite(height) && height >= 0.35 && height <= 1.6, `${jet} at ${t}`);
    }
  }
});

test('fountain dance transitions remain continuous across negative and positive phase boundaries', () => {
  for (const t of [-18, -12, -6, 0, 6, 12, 18]) {
    for (let jet = 0; jet < 12; jet++) {
      assert.ok(Math.abs(ringHeight(jet, t - 1e-6) - ringHeight(jet, t + 1e-6)) < 1e-4);
    }
  }
});
