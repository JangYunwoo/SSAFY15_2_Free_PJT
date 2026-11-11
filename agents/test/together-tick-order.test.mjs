// 모임 검사 순서 (CPU 최적화 1단계, 2026-11-11 운영 프로파일: 시민 100명 × 10Hz 가 tick 마다 전체 인원 목록을 만들었다)
// - 모임이 열릴 수 없는 일반 tick 에서는 참여 가능 인원 목록을 만들지 않는다 (available() 0회)
// - 모임 가능 · 불가능 판정과 고른 대상은 바꾸기 전과 같다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Meetups } from '../together.mjs';

const NOW = new Date(2026, 10, 11, 20, 30, 0).getTime(); // 지역 시각 20시
const TODAY = new Date(NOW).toDateString();
const NAMES = ['A', 'B', 'C', 'D', 'E'];

function setup({ running = false, free = false, clubs = [], doneToday = [], availableNames = NAMES, counter = { calls: 0 } } = {}) {
  const plans = [];
  const board = new Meetups({ rng: () => 0, now: () => NOW, sleep: async () => {}, clubs });
  board.nextAt = free ? NOW - 1 : NOW + 60_000;
  board.running = running;
  for (const hobby of doneToday) board.clubDays.set(hobby, TODAY);
  for (const name of NAMES) {
    board.register(name, {
      card: { talk: 50, stats: { minigame: 50, explore: 50, social: 50 } },
      available: () => { counter.calls++; return availableNames.includes(name); },
      randomSpot: () => 'coex',
      say: () => {},
      invite: (plan) => { plans.push(plan); return true; },
    });
  }
  return { board, plans, counter };
}

/** 바꾸기 전 tick 의 판정 (together.mjs fa208021a): 시작하면 고른 사람 이름, 아니면 null. rng=0 이면 일반 모임은 3명 */
function previousDecision(board, name) {
  const ready = [...board.members.entries()].filter(([, member]) => member.available());
  let due = null;
  if (!board.running) {
    const hour = new Date(board.now()).getHours();
    const today = new Date(board.now()).toDateString();
    for (const club of board.clubs) {
      if (club.hour !== hour || board.clubDays.get(club.hobby) === today) continue;
      const members = ready.filter(([n]) => club.members.includes(n));
      if (members.length >= 2) { due = { club, members }; break; }
    }
  }
  if (!due && (board.running || board.now() < board.nextAt)) return null;
  if (due ? due.members[0][0] !== name : (ready.length < 2 || ready[0][0] !== name)) return null;
  const count = due ? Math.min(due.members.length, 4) : Math.min(ready.length, board.rng() < 0.35 ? 3 : 2);
  return (due ? due.members : ready).slice(0, count).map(([n]) => n);
}

const CLUBS = {
  none: [],
  due: [{ hobby: 'minigame', hour: 20, members: ['B', 'C', 'D'] }],
  bigDue: [{ hobby: 'kart', hour: 20, members: ['A', 'B', 'C', 'D', 'E'] }],
  otherHour: [{ hobby: 'minigame', hour: 9, members: ['B', 'C', 'D'] }],
  twoClubs: [{ hobby: 'explore', hour: 20, members: ['A', 'E'] }, { hobby: 'minigame', hour: 20, members: ['C', 'D'] }],
};

test('모임 가능 · 불가능 판정과 고른 대상이 바꾸기 전과 같다 (상태 조합 전부)', async () => {
  const availability = [NAMES, ['A'], ['B', 'C', 'D'], ['A', 'C'], ['C', 'D', 'E'], []];
  let cases = 0, started = 0;
  for (const running of [false, true]) {
    for (const free of [false, true]) {
      for (const [clubKey, clubs] of Object.entries(CLUBS)) {
        for (const doneToday of [[], ['minigame']]) {
          for (const availableNames of availability) {
            for (const name of ['A', 'B', 'C']) {
              const expected = previousDecision(setup({ running, free, clubs, doneToday, availableNames }).board, name);
              const { board, plans } = setup({ running, free, clubs, doneToday, availableNames });
              const result = await board.tick(name);
              const label = JSON.stringify({ running, free, clubKey, doneToday, availableNames, name });
              assert.equal(result, expected !== null, label);
              assert.deepEqual(plans[0]?.names ?? null, expected, label);
              cases++;
              if (expected) started++;
            }
          }
        }
      }
    }
  }
  assert.ok(cases >= 400 && started >= 20, `조합 ${cases}개 중 시작 ${started}개`);
});

test('모임이 열릴 수 없는 일반 tick 에서는 참여 가능 인원 목록을 만들지 않는다', async () => {
  for (const clubs of [CLUBS.none, CLUBS.otherHour]) {
    const { board, counter } = setup({ clubs });
    assert.equal(await board.tick('A'), false);
    assert.equal(counter.calls, 0);
  }
  // 오늘 이미 모인 취미 모임만 있는 시간
  const done = setup({ clubs: CLUBS.due, doneToday: ['minigame'] });
  assert.equal(await done.board.tick('B'), false);
  assert.equal(done.counter.calls, 0);
  // 다른 모임이 진행 중일 때
  const busy = setup({ running: true, free: true, clubs: CLUBS.due });
  assert.equal(await busy.board.tick('B'), false);
  assert.equal(busy.counter.calls, 0);
});

test('모임 시간이 되었거나 일반 모임 차례면 지금처럼 목록을 보고 같은 사람을 고른다', async () => {
  // 취미 모임: 그 모임 회원 중 참여 가능한 사람, 등록 순서, 최대 4명
  const club = setup({ clubs: CLUBS.bigDue });
  assert.equal(await club.board.tick('A'), true);
  assert.deepEqual(club.plans[0].names, ['A', 'B', 'C', 'D']);
  assert.ok(club.counter.calls > 0);
  assert.equal(club.board.clubDays.get('kart'), TODAY);
  // 취미 모임 첫 사람이 아니면 시작하지 않는다
  const notFirst = setup({ clubs: CLUBS.due });
  assert.equal(await notFirst.board.tick('C'), false);
  assert.equal(notFirst.plans.length, 0);
  // 일반 모임 차례: 참여 가능한 앞사람부터 (rng=0 → 3명)
  const free = setup({ free: true, availableNames: ['B', 'D', 'E'] });
  assert.equal(await free.board.tick('B'), true);
  assert.deepEqual(free.plans[0].names, ['B', 'D', 'E']);
  // 참여 가능 1명이면 모임 없음
  const alone = setup({ free: true, availableNames: ['A'] });
  assert.equal(await alone.board.tick('A'), false);
});
