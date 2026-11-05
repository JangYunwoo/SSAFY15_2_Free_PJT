import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chat, chatCandidates } from '../chat.mjs';

const cards = {
  loud: { summary: '시끄러운 단골', talk: 90, speech: '반말, ㅋㅋ 많음', wish: '슈퍼카', likes: ['fishing'] },
  quiet: { summary: '과묵한 레이서', talk: 20, speech: '짧은 반말', wish: '레이싱 1등' },
  polite: { summary: '성실한 저축러', talk: 50, speech: '존댓말, 이모티콘', wish: '2층 집' },
};

test('세 성격의 말투가 다르다', () => {
  assert.ok(chatCandidates(cards.loud).some((x) => x.includes('ㅋㅋ')));
  assert.ok(chatCandidates(cards.quiet).every((x) => x.length < 20));
  assert.ok(chatCandidates(cards.polite).some((x) => x.includes('요')));
});

test('AI가 후보 중 고른 문장을 보내고 일기·결과를 남긴다', async () => {
  const sent = [], calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path.endsWith('/decide')) return { ok: true, json: { id: 7, pick: 'chat_2', by: 'ai' } };
    return { ok: true, json: {} };
  };
  const c = new Chat({ card: cards.loud, api, send: (m) => sent.push(m), rng: () => 0 });
  await c.say();
  assert.equal(sent[0].t, 'chat');
  assert.equal(sent[0].text, chatCandidates(cards.loud)[1]);
  assert.ok(calls.some((x) => x.path.endsWith('/journal')));
  assert.ok(calls.some((x) => x.path.includes('/decisions/7/result')));
});

test('사람이 없으면 시간당 1~2개, 하루 30개 제한', () => {
  let now = 0;
  const c = new Chat({ card: cards.loud, api: async () => ({ ok: false }), send: () => {}, rng: () => 0, now: () => now });
  assert.equal(c.nextAt, 30 * 60_000);
  c.sentToday = 30; now = c.nextAt;
  c.tick();
  assert.equal(c.sending, false);
});

test('다른 에이전트는 사람 수에서 제외한다', () => {
  const c = new Chat({ card: cards.loud, api: async () => ({}), send: () => {}, agentNames: ['와카치카'], rng: () => 0 });
  c.onMessage({ t: 'welcome', players: [{ id: 'a', name: '와카치카' }, { id: 'u', name: '민수' }] });
  assert.equal([...c.people.values()].filter((x) => !c.agentNames.has(x)).length, 1);
});
