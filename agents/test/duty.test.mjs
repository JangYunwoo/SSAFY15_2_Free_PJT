// 모두 출근 · 교대 자동 · 모두 퇴근 (2026-11-07)
// node --test agents/test/duty.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dutyFrom, homeWaitMs, leaveReason } from '../duty.mjs';
import { Routine } from '../routine.mjs';

const H = 3_600_000;
const allIn = dutyFrom({ onDuty: true, until: null, reason: '모두 출근', mode: 'all_in', forcedOnDuty: true });
const auto = (onDuty) => dutyFrom({ onDuty, until: '2026-11-07T12:00:00Z', reason: onDuty ? '교대 출근' : '교대 쉼', mode: 'auto', forcedOnDuty: false });
const allOut = dutyFrom({ onDuty: false, until: null, reason: '모두 퇴근', mode: 'all_out', forcedOnDuty: false });

test('모두 출근이면 개인 귀가 시각 · 출퇴근 시각이 지나도 섬에 그대로 있는다', () => {
  let now = 10 * H + 50 * 60_000; // 매시 30분 퇴근 시간표, 지금 50분
  const routine = new Routine({ now: () => now, rng: () => 0, commute: { minute: 30, backMinutes: 5 } });
  routine.nextHomeAt = now - 1; // 쉬러 갈 시각도 지남
  assert.equal(leaveReason({ duty: auto(true), routine, now }), 'home', '교대 자동이면 원래대로 귀가');
  assert.equal(leaveReason({ duty: allIn, routine, now }), null);
  for (let i = 0; i < 24; i++) { now += H; assert.equal(leaveReason({ duty: allIn, routine, now }), null); }
});

test('모두 출근이 켜지면 집에서 쉬던 중이어도 바로 돌아온다', () => {
  const now = 5 * H;
  const routine = new Routine({ now: () => now, rng: () => 0 });
  routine.homeUntil = now + 40 * 60_000;
  assert.equal(homeWaitMs(auto(true), routine, now), 40 * 60_000);
  assert.equal(homeWaitMs(allIn, routine, now), 0);
  assert.equal(routine.atHome(now), false);
});

test('교대 자동으로 바꾸면 출근 대상이 아닌 에이전트는 이동 · 낚시를 끝낸 뒤 퇴근한다', () => {
  const routine = new Routine({ rng: () => 0 });
  assert.equal(leaveReason({ duty: auto(false), busy: true, routine }), null, '낚시 중에는 끊지 않음');
  assert.equal(leaveReason({ duty: auto(false), walking: true, routine }), null, '이동 중에는 끊지 않음');
  assert.equal(leaveReason({ duty: auto(false), routine }), 'shift');
  assert.equal(leaveReason({ duty: auto(true), routine }), null, '출근 대상은 그대로');
});

test('모두 퇴근이면 하던 일만 끝내고 바로 퇴근한다', () => {
  const routine = new Routine({ rng: () => 0 });
  assert.equal(leaveReason({ duty: allOut, busy: true, routine }), null);
  assert.equal(leaveReason({ duty: allOut, routine }), 'shift');
  assert.equal(allOut.forced, false);
});

test('서버 응답이 없거나 형식이 틀리면 null (지금 상태 유지) · mode 만 와도 모두 출근으로 읽는다', () => {
  assert.equal(dutyFrom(null), null);
  assert.equal(dutyFrom({ onDuty: 'yes' }), null);
  assert.equal(dutyFrom({ onDuty: true, mode: 'all_in' }).forced, true);
  assert.equal(dutyFrom({ onDuty: true }).forced, false, '옛 서버(모드 없음)는 교대 자동처럼');
  assert.equal(dutyFrom({ onDuty: false, mode: 'all_in', forcedOnDuty: true }).forced, false, '관리자가 끈 에이전트는 모두 출근이어도 퇴근');
});

test('관리자 고정 출퇴근: 출근 시간대면 모두 출근처럼 남고, 밖이면 하던 일을 끝낸 뒤 퇴근 · 설정 버전을 읽는다', () => {
  const fixedOn = dutyFrom({ onDuty: true, until: '2026-11-07T13:00:00Z', reason: '관리자 고정 출근', mode: 'fixed', forcedOnDuty: true, version: 7 });
  const fixedOff = dutyFrom({ onDuty: false, until: '2026-11-08T00:00:00Z', reason: '관리자 고정 퇴근', mode: 'fixed', forcedOnDuty: false, version: 7 });
  assert.equal(fixedOn.mode, 'fixed');
  assert.equal(fixedOn.forced, true);
  assert.equal(fixedOn.version, 7);
  const now = 10 * H;
  const routine = new Routine({ now: () => now, rng: () => 0 });
  routine.nextHomeAt = now - 1; // 개인 귀가 시각이 지나도
  assert.equal(leaveReason({ duty: fixedOn, routine, now }), null, '고정 출근은 개인 프로필보다 우선');
  assert.equal(leaveReason({ duty: fixedOff, busy: true, routine, now }), null, '하던 일은 끝내고');
  assert.equal(leaveReason({ duty: fixedOff, routine, now }), 'shift');
  assert.equal(dutyFrom({ onDuty: true, mode: 'fixed', version: 'x' }).version, null, '버전 형식이 틀리면 null');
});
