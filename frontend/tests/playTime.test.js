import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPlayTime } from '../src/game/playTime.js';

test('누적 플레이 시간 글자: 0 은 숨김 · 1분 미만 · 분 · 시간 분 · 100시간부터 분 생략', () => {
  assert.equal(formatPlayTime(0), null);
  assert.equal(formatPlayTime(undefined), null);
  assert.equal(formatPlayTime(-5), null);
  assert.equal(formatPlayTime(1), '1분 미만');
  assert.equal(formatPlayTime(59), '1분 미만');
  assert.equal(formatPlayTime(60), '1분');
  assert.equal(formatPlayTime(34 * 60 + 59), '34분');
  assert.equal(formatPlayTime(3600), '1시간 0분');
  assert.equal(formatPlayTime(12 * 3600 + 34 * 60), '12시간 34분');
  assert.equal(formatPlayTime(99 * 3600 + 59 * 60 + 59), '99시간 59분');
  assert.equal(formatPlayTime(100 * 3600), '100시간');
  assert.equal(formatPlayTime(123 * 3600 + 45 * 60), '123시간');
});
