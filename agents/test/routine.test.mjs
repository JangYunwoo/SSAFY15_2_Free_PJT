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

test('출퇴근: 매시 정한 분이 지나면 한 번 나갔다가 1분 뒤 돌아온다', () => {
  const t = (h, m) => new Date(2026, 10, 6, h, m).getTime();
  const routine = new Routine({ rng: () => 1, now: () => t(9, 0), minuteMs: 60_000, commute: { minute: 30, backMinutes: 1 } });
  assert.equal(routine.shouldGoHome({}, t(9, 29)), false);
  assert.equal(routine.shouldGoHome({ busy: true }, t(9, 30)), false, '낚시 중이면 끝내고 나간다');
  assert.equal(routine.shouldGoHome({}, t(9, 33)), true, '분이 지나도 아직 안 나갔으면 나간다');
  assert.equal(routine.goHome(t(9, 33)), t(9, 34));
  assert.equal(routine.why, 'commute');
  assert.equal(routine.atHome(t(9, 33) + 59_000), true);
  assert.equal(routine.shouldGoHome({}, t(9, 40)), false, '한 시간에 한 번');
  assert.equal(routine.shouldGoHome({}, t(10, 30)), true);
  const none = new Routine({ rng: () => 1, now: () => t(9, 0), minuteMs: 60_000 });
  assert.equal(none.shouldGoHome({}, t(9, 30)), false, '카드에 commute 가 없으면 랜덤 집에 가기만');
});

test('관리자 설정으로 출퇴근을 바로 바꾼다: fixed · random · off', () => {
  const t = (h, m) => new Date(2026, 10, 6, h, m).getTime();
  const r = new Routine({ rng: () => 1, now: () => t(9, 0), minuteMs: 60_000 });
  assert.equal(r.setCommute({ mode: 'fixed', minute: 10, backMinutes: 3 }), true);
  assert.equal(r.shouldGoHome({}, t(9, 10)), true);
  assert.equal(r.goHome(t(9, 10)), t(9, 13));
  assert.equal(r.setCommute({ mode: 'off' }), true);
  assert.equal(r.shouldGoHome({}, t(23, 59)), false, 'off 면 집에 안 감');
  assert.equal(r.setCommute({ mode: 'random' }), true);
  assert.equal(r.commute, null);
  assert.equal(r.setCommute({ mode: 'fixed', minute: 99 }), false, '틀린 값은 무시');
  assert.equal(r.setCommute(null), false);
});

test('같은 행동 반복은 크게 낮추고 시간대에 맞는 활동은 높인다', () => {
  assert.equal(repetitionMultiplier('fishing', ['explore', 'fishing']), 0.2);
  assert.equal(repetitionMultiplier('fishing', ['fishing', 'explore']), 0.55);
  assert.ok(contextMultiplier('social', 20) > contextMultiplier('social', 10));
  assert.ok(contextMultiplier('explore', 14) > contextMultiplier('explore', 2));
});
