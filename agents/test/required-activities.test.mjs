import assert from 'node:assert/strict';
import test from 'node:test';
import { requiredActivityTask } from '../required-activities.mjs';

test('운전면허를 먼저, 그 다음 실제 게임을 필수 작업으로 예약한다', () => {
  assert.equal(requiredActivityTask({ drivingLicense: false, gamePlayed: false }).kind, 'story_obj');
  assert.equal(requiredActivityTask({ drivingLicense: true, gamePlayed: false }).kind, 'minigame');
  assert.equal(requiredActivityTask({ drivingLicense: true, gamePlayed: true, complete: true }), null);
});

test('잘못된 응답은 면허 미취득으로 안전하게 처리한다', () => {
  const task = requiredActivityTask({});
  assert.equal(task.args.objective.kind, 'DRIVING_LICENSE');
  assert.equal(task.key, 'required:driving-license');
});
