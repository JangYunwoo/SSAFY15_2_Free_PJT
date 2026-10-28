import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PeopleToasts, peopleText } from '../src/game/peopleToasts.js';

// 손으로 돌리는 타이머: run() 하면 그때까지 걸린 것들을 실행
function fakeTimer() {
  const q = [];
  return { timer: (fn) => q.push(fn), run: () => { const now = q.splice(0); now.forEach((f) => f()); }, size: () => q.length };
}

test('알림 글: 한 명 · 여러 명', () => {
  assert.equal(peopleText(['도윤'], '놀러 왔어요'), '도윤님이 놀러 왔어요');
  assert.equal(peopleText(['도윤', '서연', '하준'], '놀러 왔어요'), '도윤님 외 2명이 놀러 왔어요');
});

test('처음 하나는 바로, 3초 안에 더 온 사람은 끝날 때 한 번에 묶는다', () => {
  const shown = [], t = fakeTimer();
  const p = new PeopleToasts((s) => shown.push(s), { timer: t.timer });
  p.join('도윤');
  assert.deepEqual(shown, ['도윤님이 동글스울에 놀러 왔어요']);
  p.join('서연'); p.join('하준'); p.join('지우');
  assert.equal(shown.length, 1, '3초 안에는 더 띄우지 않음');
  t.run();
  assert.deepEqual(shown.slice(1), ['서연님 외 2명이 동글스울에 놀러 왔어요']);
  t.run(); // 그 뒤 3초 동안 아무도 안 옴 → 창 닫힘
  p.join('민준');
  assert.equal(shown.at(-1), '민준님이 동글스울에 놀러 왔어요', '조용해진 뒤엔 다시 바로');
});

test('입장과 퇴장은 따로 묶는다', () => {
  const shown = [], t = fakeTimer();
  const p = new PeopleToasts((s) => shown.push(s), { timer: t.timer });
  p.join('가'); p.leave('나'); p.leave('다');
  assert.deepEqual(shown, ['가님이 동글스울에 놀러 왔어요', '나님이 집에 갔어요']);
  t.run();
  assert.deepEqual(shown.slice(2), ['다님이 집에 갔어요']);
});
