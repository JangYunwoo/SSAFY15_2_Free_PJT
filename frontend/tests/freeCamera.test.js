import test from 'node:test';
import assert from 'node:assert/strict';
import { freeCameraLookGlideStep, freeCameraLookSpeedRadians, freeCameraLookStep, freeCameraStep, isFreeCameraLookKey, isFreeCameraMoveKey } from '../src/game/freeCamera.js';

test('free camera moves in the view direction and strafes at the same speed', () => {
  const origin = { x: 0, y: 5, z: 0 };
  assert.deepEqual(freeCameraStep(origin, 0, new Set(['KeyW']), 1), { x: 0, y: 5, z: -12 });
  assert.deepEqual(freeCameraStep(origin, 0, new Set(['KeyD']), 1), { x: 12, y: 5, z: 0 });
  const turned = freeCameraStep(origin, Math.PI / 2, new Set(['KeyW']), 1);
  assert.ok(Math.abs(turned.x + 12) < 1e-10);
  assert.ok(Math.abs(turned.z) < 1e-10);
});

test('Space raises, either Shift lowers, and opposite keys cancel', () => {
  const origin = { x: 2, y: 5, z: 3 };
  assert.deepEqual(freeCameraStep(origin, 0, new Set(['Space']), 1), { x: 2, y: 17, z: 3 });
  for (const shift of ['ShiftLeft', 'ShiftRight'])
    assert.deepEqual(freeCameraStep(origin, 0, new Set([shift]), 1), { x: 2, y: -7, z: 3 });
  assert.equal(freeCameraStep(origin, 0, new Set(['Space', 'ShiftLeft']), 1), origin);
  assert.equal(freeCameraStep(origin, 0, new Set(['KeyW', 'KeyS']), 1), origin);
});

test('diagonal movement is normalized and inactive frames do not move', () => {
  const origin = { x: 0, y: 0, z: 0 };
  const next = freeCameraStep(origin, 0, new Set(['KeyW', 'KeyD', 'Space']), 1);
  assert.ok(Math.abs(Math.hypot(next.x, next.y, next.z) - 12) < 1e-10);
  assert.equal(freeCameraStep(origin, 0, new Set(), 1), origin);
  assert.equal(freeCameraStep(origin, 0, new Set(['KeyW']), 0), origin);
  assert.equal(isFreeCameraMoveKey('Space'), true);
  assert.equal(isFreeCameraMoveKey('KeyE'), false);
});

test('four arrow keys rotate the view without changing camera position', () => {
  const look = { yaw: 0, pitch: 0 };
  const position = { x: 3, y: 5, z: 7 };
  const cases = [
    ['ArrowLeft', { yaw: 1.4, pitch: 0 }],
    ['ArrowRight', { yaw: -1.4, pitch: 0 }],
    ['ArrowUp', { yaw: 0, pitch: -1.2 }],
    ['ArrowDown', { yaw: 0, pitch: 1.2 }],
  ];
  for (const [key, expected] of cases) {
    assert.deepEqual(freeCameraLookStep(look, new Set([key]), 1), expected);
    assert.equal(freeCameraStep(position, 0, new Set([key]), 1), position);
    assert.equal(isFreeCameraLookKey(key), true);
    assert.equal(isFreeCameraMoveKey(key), false);
  }
});

test('opposite arrows cancel and vertical look remains within the camera limit', () => {
  const look = { yaw: 0.3, pitch: 0.4 };
  assert.equal(freeCameraLookStep(look, new Set(['ArrowLeft', 'ArrowRight']), 1), look);
  assert.equal(freeCameraLookStep(look, new Set(['ArrowUp', 'ArrowDown']), 1), look);
  assert.equal(freeCameraLookStep(look, new Set(['ArrowLeft']), 0), look);
  assert.equal(freeCameraLookStep(look, new Set(['ArrowDown']), 10).pitch, 1.2);
  assert.equal(freeCameraLookStep(look, new Set(['ArrowUp']), 10).pitch, -1.2);
});

test('numeric filming speed changes arrow rotation and invalid values use the default', () => {
  const look = { yaw: 0, pitch: 0 };
  const left = new Set(['ArrowLeft']);
  assert.ok(Math.abs(freeCameraLookStep(look, left, 1, freeCameraLookSpeedRadians('180')).yaw - Math.PI) < 1e-10);
  assert.equal(freeCameraLookStep(look, left, 1, freeCameraLookSpeedRadians('0')).yaw, 0);
  assert.ok(Math.abs(freeCameraLookSpeedRadians('') - 80 * Math.PI / 180) < 1e-10);
  assert.ok(Math.abs(freeCameraLookSpeedRadians('invalid') - 80 * Math.PI / 180) < 1e-10);
  assert.ok(Math.abs(freeCameraLookSpeedRadians('999') - 2 * Math.PI) < 1e-10);
});

test('releasing an arrow coasts briefly, then stops without accumulating drift', () => {
  const empty = new Set();
  const start = freeCameraLookGlideStep({ yaw: 0, pitch: 0 }, { yaw: 0, pitch: 0 }, new Set(['ArrowLeft']), 0.25);
  assert.equal(start.look.yaw, 0.35);
  assert.equal(start.velocity.yaw, 1.4);
  let state = freeCameraLookGlideStep(start.look, start.velocity, empty, 1 / 60);
  assert.ok(state.look.yaw > start.look.yaw);
  for (let i = 0; i < 120; i++) state = freeCameraLookGlideStep(state.look, state.velocity, empty, 1 / 60);
  assert.ok(state.look.yaw < start.look.yaw + 0.121);
  assert.equal(state.velocity.yaw, 0);
  assert.deepEqual(freeCameraLookGlideStep(state.look, state.velocity, empty, 1).look, state.look);
});

test('glide is frame-rate independent and never pushes past the pitch limit', () => {
  const empty = new Set();
  const held = freeCameraLookGlideStep({ yaw: 0, pitch: 0 }, { yaw: 0, pitch: 0 }, new Set(['ArrowRight']), 0.1, 3);
  const oneFrame = freeCameraLookGlideStep(held.look, held.velocity, empty, 0.4, 3);
  let manyFrames = held;
  for (let i = 0; i < 24; i++) manyFrames = freeCameraLookGlideStep(manyFrames.look, manyFrames.velocity, empty, 1 / 60, 3);
  assert.ok(Math.abs(oneFrame.look.yaw - manyFrames.look.yaw) < 0.001);
  assert.ok(held.look.yaw - oneFrame.look.yaw < 0.121);

  const limited = freeCameraLookGlideStep({ yaw: 0, pitch: 1.19 }, { yaw: 0, pitch: 0 }, new Set(['ArrowDown']), 0.1);
  assert.equal(limited.look.pitch, 1.2);
  assert.equal(limited.velocity.pitch, 0);
  assert.equal(freeCameraLookGlideStep(limited.look, limited.velocity, empty, 0.5).look.pitch, 1.2);
  assert.equal(freeCameraLookGlideStep(held.look, held.velocity, new Set(['ArrowLeft', 'ArrowRight']), 0.1).velocity.yaw, 0);
});
