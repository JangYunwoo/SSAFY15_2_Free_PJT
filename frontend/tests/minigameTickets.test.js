import test from 'node:test';
import assert from 'node:assert/strict';
import { MinigameTickets } from '../src/game/minigameTickets.js';

function fakeApi({ failStart = false } = {}) {
  const calls = [];
  let n = 0;
  return {
    calls,
    start: async (gameId, inputMode, taste) => { calls.push(['start', gameId, inputMode, taste]); if (failStart) throw new Error('net'); return { ticketId: `t${++n}`, gameId, taste }; },
    submit: async (gameId, ticketId, score) => { calls.push(['submit', gameId, ticketId, score]); return { accepted: true, coins: score }; },
  };
}

test('판마다 받은 티켓으로 점수만 보낸다 (냥은 보내지 않음)', async () => {
  const api = fakeApi(), t = new MinigameTickets(api);
  t.start('fruit');
  await t.submit('fruit', 120);
  assert.deepEqual(api.calls, [['start', 'fruit', null, false], ['submit', 'fruit', 't1', 120]]);
});

test('camera-capable runs preserve the selected input mode on the ticket', async () => {
  const api = fakeApi(), t = new MinigameTickets(api);
  t.start('kpop', 'MEDIAPIPE');
  await t.submit('kpop', 120);
  assert.deepEqual(api.calls[0], ['start', 'kpop', 'MEDIAPIPE', false]);
});

test('taste intent is sent only on start and is retained for the result UI', async () => {
  const api = fakeApi(), t = new MinigameTickets(api);
  t.start('soccer', null, true);
  const result = await t.submit('soccer', 42);
  assert.deepEqual(api.calls[0], ['start', 'soccer', null, true]);
  assert.equal(result.taste, true);
});

test('한 티켓은 한 번만: 다시 하기는 새 티켓, 두 번째 제출엔 티켓 없음', async () => {
  const api = fakeApi(), t = new MinigameTickets(api);
  t.start('bug'); await t.submit('bug', 10);
  await t.submit('bug', 11);
  t.start('bug'); await t.submit('bug', 12);
  assert.deepEqual(api.calls.filter((c) => c[0] === 'submit').map((c) => c[2]), ['t1', null, 't2']);
});

test('다른 게임 티켓은 쓰지 않고, 티켓을 못 받았으면 티켓 없이 보낸다', async () => {
  const api = fakeApi(), t = new MinigameTickets(api);
  t.start('fish'); await t.submit('fruit', 5);
  assert.equal(api.calls.at(-1)[2], null);
  const down = fakeApi({ failStart: true }), t2 = new MinigameTickets(down);
  t2.start('fruit'); await t2.submit('fruit', 7);
  assert.deepEqual(down.calls.at(-1), ['submit', 'fruit', null, 7]);
});
