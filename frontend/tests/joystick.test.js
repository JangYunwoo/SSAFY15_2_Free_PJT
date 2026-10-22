import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stickFrom, stickKeys } from '../src/game/joystick.js';

test('조이스틱: 가운데는 멈춤, 위로 끝까지 밀면 앞으로 1', () => {
  assert.deepEqual(stickFrom(3, -3, 60), { x: 0, y: 0 });
  const up = stickFrom(0, -60, 60);
  assert.ok(Math.abs(up.x) < 1e-9 && Math.abs(up.y - 1) < 1e-9);
  const far = stickFrom(200, 0, 60);
  assert.ok(Math.abs(far.x - 1) < 1e-9, '바깥으로 나가도 길이 1');
  const half = stickFrom(0, 30, 60);
  assert.ok(half.y < 0 && half.y > -0.5, '절반 밀면 절반보다 조금 약하게 (데드존)');
});

test('조이스틱 → 차 키 (가속·브레이크·핸들)', () => {
  assert.deepEqual([...stickKeys(new Set(), { x: 0.8, y: 0.9 })].sort(), ['KeyD', 'KeyW']);
  assert.deepEqual([...stickKeys(new Set(), { x: -0.6, y: -0.5 })].sort(), ['KeyA', 'KeyS']);
  assert.equal(stickKeys(new Set(), { x: 0.1, y: 0.2 }).size, 0);
  const keys = new Set(['ShiftLeft']);
  assert.equal(stickKeys(keys, null), keys);
  assert.ok(stickKeys(keys, { x: 0, y: 1 }).has('ShiftLeft'));
});
