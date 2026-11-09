import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seaFishingDuty, seaFishingResidentCount, seaFishingResidentLogins } from '../sea-fishing-residents.mjs';

const cards = [
  { loginId: 'charlie', likes: [] },
  { loginId: 'bravo', likes: ['fishing'] },
  { loginId: 'alpha', likes: ['fishing'] },
  { loginId: 'delta', likes: [] },
];

test('기본 3명이며 설정·환경변수는 0~6명 범위로 제한한다', () => {
  assert.equal(seaFishingResidentCount(), 3);
  assert.equal(seaFishingResidentCount({ seaFishing: { residents: 4 } }), 4);
  assert.equal(seaFishingResidentCount({}, '2'), 2);
  assert.equal(seaFishingResidentCount({}, '99'), 6);
  assert.equal(seaFishingResidentCount({}, '-1'), 0);
  assert.equal(seaFishingResidentCount({}, '잘못된 값'), 3);
});

test('낚시 선호자를 먼저 고르고 재시작해도 loginId 기준으로 같은 3명을 고른다', () => {
  assert.deepEqual([...seaFishingResidentLogins(cards, 3)], ['alpha', 'bravo', 'charlie']);
  assert.deepEqual([...seaFishingResidentLogins([...cards].reverse(), 3)], ['alpha', 'bravo', 'charlie']);
});

test('상주 인원은 자동 교대만 우선하고 관리자 모두 퇴근·고정 퇴근은 따른다', () => {
  const offDuty = { onDuty: false, forced: false, mode: 'auto', reason: 'shift' };
  assert.deepEqual(seaFishingDuty(offDuty, false), offDuty);
  assert.deepEqual(seaFishingDuty(offDuty, true), {
    onDuty: true, forced: true, mode: 'auto', reason: 'sea_fishing_resident',
  });
  const allOut = { onDuty: false, forced: false, mode: 'all_out', reason: '모두 퇴근' };
  const fixedOff = { onDuty: false, forced: false, mode: 'fixed', reason: '관리자 고정 퇴근' };
  assert.deepEqual(seaFishingDuty(allOut, true), allOut);
  assert.deepEqual(seaFishingDuty(fixedOff, true), fixedOff);
  assert.equal(seaFishingDuty(null, true), null);
});
