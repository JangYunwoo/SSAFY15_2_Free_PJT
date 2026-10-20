import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPollDelay } from '../src/api/pollPolicy.js';

test('대기열에서는 3초에서 시작해 점점 늘리고 10초를 넘지 않는다', () => {
  assert.equal(nextPollDelay('QUEUED', 0), 3000);
  assert.equal(nextPollDelay('QUEUED', 1), 4500);
  assert.equal(nextPollDelay('QUEUED', 20), 10000);
});

test('실행 중에는 2초에서 시작한다 (진행률이 바뀌면 호출부가 sameCount 를 0 으로 되돌림)', () => {
  assert.equal(nextPollDelay('GENERATING', 0), 2000);
  assert.ok(nextPollDelay('GENERATING', 3) > 2000);
});

test('탭이 안 보이면 15초, 서버가 Retry-After 를 주면 그 값을 따른다', () => {
  assert.equal(nextPollDelay('QUEUED', 0, { hidden: true }), 15000);
  assert.equal(nextPollDelay('QUEUED', 0, { retryAfterSeconds: 30 }), 30000);
  assert.equal(nextPollDelay('QUEUED', 0, { hidden: true, retryAfterSeconds: 5 }), 5000);
});

test('예전 2초 고정보다 대기 1분 동안 조회 수가 적다', () => {
  let t = 0, n = 0, same = 0;
  while (t < 60000) { t += nextPollDelay('QUEUED', same++); n++; }
  assert.ok(n < 30 / 2, `조회 ${n}번`);
});
