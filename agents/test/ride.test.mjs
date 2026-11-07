import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rides } from '../ride.mjs';

test('가까운 친구가 운전하면 쉬던 에이전트가 한 번만 동승 요청한다', () => {
  const asked = [];
  let now = 1000;
  const rides = new Rides({ rng: () => 0, now: () => now });
  rides.register('운전자', { driving: () => true, free: () => false, pos: () => ({ x: 0, z: 0 }) });
  rides.register('동승자', {
    driving: () => false, free: () => true, pos: () => ({ x: 3, z: 2 }),
    residentId: (name) => name === '운전자' ? 'driver-id' : null,
    ask: (id) => asked.push(id),
  });
  assert.equal(rides.tick('운전자'), true);
  assert.deepEqual(asked, ['driver-id']);
  now += 1000;
  assert.equal(rides.tick('운전자'), false, '1분 안에는 같은 요청을 반복하지 않음');
});

test('멀리 있거나 운전 중이 아니면 동승 요청하지 않는다', () => {
  const rides = new Rides({ rng: () => 0, now: () => 1000 });
  rides.register('A', { driving: () => false, pos: () => ({ x: 0, z: 0 }) });
  rides.register('B', { free: () => true, pos: () => ({ x: 20, z: 20 }), residentId: () => 'a', ask: () => assert.fail() });
  assert.equal(rides.tick('A'), false);
});
