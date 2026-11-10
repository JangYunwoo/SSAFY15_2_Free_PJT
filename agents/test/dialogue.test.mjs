import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Dialogues } from '../dialogue.mjs';

const card = (summary) => ({ summary, speech: '짧은 반말', risk: 50, saving: 50, likes: [], wish: '집' });

function member(summary, sent, api = async () => ({ ok: false })) {
  return {
    card: card(summary), api, available: () => true,
    send: (text) => sent.push(text), remember: () => {}, recent: () => [],
  };
}

test('AI 한 번 호출로 에이전트 둘이 A-B-A 세 마디를 보낸다', async () => {
  const sentA = [], sentB = [], calls = [];
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    return { ok: true, json: { script: [
      { who: 'self', text: '오늘 뭐 하지' }, { who: 'partner', text: '코엑스나 갈까' }, { who: 'self', text: 'ㅇㅋ 가보자' },
    ] } };
  };
  board.register('A', member('활발함', sentA, api));
  board.register('B', member('차분함', sentB));
  assert.equal(await board.tick('A'), true);
  assert.deepEqual(sentA, ['오늘 뭐 하지', 'ㅇㅋ 가보자']);
  assert.deepEqual(sentB, ['코엑스나 갈까']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/v1/agent/dialogue');
});

test('사람이 끼어들면 남은 대본을 즉시 멈춘다', async () => {
  const sent = [];
  let sleeps = 0;
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => { if (++sleeps === 2) board.interrupt(); } });
  board.nextAt = 0;
  const api = async () => ({ ok: true, json: { script: [
    { who: 'self', text: '첫 말' }, { who: 'partner', text: '둘째 말' }, { who: 'self', text: '셋째 말' },
  ] } });
  board.register('A', member('A', sent, api));
  board.register('B', member('B', sent));
  assert.equal(await board.tick('A'), false);
  assert.deepEqual(sent, ['첫 말']);
});

test('각 에이전트가 상대 말을 입력으로 받아 자기 LLM으로 따로 판단한다', async () => {
  const sentA = [], sentB = [], calls = [];
  const board = new Dialogues({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  const independent = (name, sent, replies) => ({
    card: card(name), available: () => true, recent: () => [], claimOpener: async () => true,
    compose: async (message, partner) => { calls.push({ name, message, partner }); return replies.shift(); },
    api: async () => { throw new Error('한 모델이 전체 대본을 만들면 안 됨'); },
    send: (text) => sent.push(text), remember: () => {},
  });
  board.register('A', independent('A', sentA, ['A가 먼저 말함', 'A가 마무리']));
  board.register('B', independent('B', sentB, ['B가 자기 판단으로 답함']));
  assert.equal(await board.tick('A'), true);
  assert.deepEqual(calls, [
    { name: 'A', message: '', partner: 'B' },
    { name: 'B', message: 'A가 먼저 말함', partner: 'A' },
    { name: 'A', message: 'B가 자기 판단으로 답함', partner: 'B' },
  ]);
  assert.deepEqual(sentA, ['A가 먼저 말함', 'A가 마무리']);
  assert.deepEqual(sentB, ['B가 자기 판단으로 답함']);
});
