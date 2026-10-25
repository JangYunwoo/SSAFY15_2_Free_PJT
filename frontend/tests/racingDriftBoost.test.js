import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DriftBoost, DRIFT_BOOST } from '../src/racing/vehicle/DriftBoost.ts';

const dt = 1 / 60;
const run = (d, seconds, slip, speed, handbrake) => {
  let accel = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) accel = Math.max(accel, d.update(dt, slip, speed, handbrake));
  return accel;
};

test('미끄러지는 동안만 게이지가 차고, 다 찬 채 놓으면 부스트', () => {
  const d = new DriftBoost();
  run(d, 1, 0.05, 20, 1); // 사이드 브레이크만, 안 미끄러짐
  assert.equal(d.gauge, 0);
  run(d, 0.5, 0.3, 20, 1);
  assert.ok(d.gauge > 0 && d.gauge < 1);
  run(d, 2, 0.3, 20, 1);
  assert.equal(d.gauge, 1);
  assert.equal(run(d, dt, 0.3, 20, 0), DRIFT_BOOST.boostAccel);
  assert.equal(d.gauge, 0);
  assert.ok(d.boosting);
  run(d, DRIFT_BOOST.boostTime + 0.1, 0, 20, 0);
  assert.ok(!d.boosting);
});

test('게이지가 덜 찼을 때 놓으면 부스트 없음 · 느리면 안 참', () => {
  const d = new DriftBoost();
  run(d, 0.3, 0.3, 20, 1);
  assert.equal(run(d, 0.5, 0, 20, 0), 0);
  const slow = new DriftBoost();
  run(slow, 3, 0.4, 3, 1);
  assert.equal(slow.gauge, 0);
});
