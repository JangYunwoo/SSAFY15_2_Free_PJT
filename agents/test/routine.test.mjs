import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextMultiplier, repetitionMultiplier, Routine } from '../routine.mjs';

test('한동안 섬에서 활동한 뒤 집에서 쉬고 다시 돌아온다', () => {
  let now = 0;
  const routine = new Routine({ rng: () => 0, now: () => now, minuteMs: 1 });
  assert.equal(routine.shouldGoHome({}, 44), false);
  assert.equal(routine.shouldGoHome({ busy: true }, 45), false);
  assert.equal(routine.shouldGoHome({}, 45), true);
  assert.equal(routine.goHome(45), 65);
  assert.equal(routine.atHome(64), true);
  assert.equal(routine.atHome(65), false);
});

test('같은 행동 반복은 크게 낮추고 시간대에 맞는 활동은 높인다', () => {
  assert.equal(repetitionMultiplier('fishing', ['explore', 'fishing']), 0.2);
  assert.equal(repetitionMultiplier('fishing', ['fishing', 'explore']), 0.55);
  assert.ok(contextMultiplier('social', 20) > contextMultiplier('social', 10));
  assert.ok(contextMultiplier('explore', 14) > contextMultiplier('explore', 2));
});
