import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COFFEE_MS, COFFEE_SPEED, drinkCoffee, coffeeSpeed, coffeeSecondsLeft, coffeeClock } from '../src/game/coffeeBuff.js';

// 커피 한 잔 = 1분 동안 걷기 2배 · 각성 중에 또 마시면 남은 시간에 1분 더함
test('a coffee doubles walking for a minute and a second cup adds a minute', () => {
  const t0 = 1000, until = drinkCoffee(0, t0);
  assert.equal(until, t0 + COFFEE_MS);
  assert.equal(coffeeSpeed(until, t0 + 59_999), COFFEE_SPEED);
  assert.equal(coffeeSpeed(until, until), 1);
  assert.equal(drinkCoffee(until, t0 + 20_000), t0 + 2 * COFFEE_MS); // 40초 남았을 때 → 100초
  assert.equal(drinkCoffee(until, until + 5_000), until + 5_000 + COFFEE_MS); // 끝난 뒤엔 지금부터 1분
});

test('the badge counts whole seconds down to zero', () => {
  assert.equal(coffeeSecondsLeft(61_000, 0), 61);
  assert.equal(coffeeSecondsLeft(61_000, 60_500), 1);
  assert.equal(coffeeSecondsLeft(61_000, 70_000), 0);
  assert.equal(coffeeClock(61), '1:01');
  assert.equal(coffeeClock(42), '0:42');
});
