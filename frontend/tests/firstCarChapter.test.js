import test from 'node:test';
import assert from 'node:assert/strict';
import { GRADE_SPEED, WALK_SPEED, carSpeedLimit, gradeSpeed } from '../src/game/movementSpeed.js';
import { COFFEE_SPEED } from '../src/game/coffeeBuff.js';
import { DEFAULT_TEMPLATE } from '../src/game/car.js';
import { GRADES } from '../src/game/vehicleModels.js';
import { tierSpeed } from '../src/vehicle/ownership.js';
import { TRAVEL_SCALE } from '../src/game/movementSpeed.js';


test('grade speeds: a basic car beats walking but not coffee, and each grade is faster up to F1', () => {
  const basic = carSpeedLimit(DEFAULT_TEMPLATE.physics, { grade: 'COMMON' }) * TRAVEL_SCALE;
  assert.ok(basic > WALK_SPEED, 'faster than walking');
  assert.ok(basic < WALK_SPEED * COFFEE_SPEED, 'slower than the coffee buff');
  assert.ok(GRADE_SPEED.COMMON < GRADE_SPEED.PREMIUM && GRADE_SPEED.PREMIUM < GRADE_SPEED.RARE && GRADE_SPEED.RARE < GRADE_SPEED.ELITE);
  assert.equal(gradeSpeed(undefined), 1);
  for (const [code, g] of Object.entries(GRADES)) {
    assert.equal(g.speed, Math.round(GRADE_SPEED[code] * 100), `${code} card speed matches the driving speed`);
    assert.equal(tierSpeed(code), g.speed);
  }
});
