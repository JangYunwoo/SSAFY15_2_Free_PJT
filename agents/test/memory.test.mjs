// 기억 (로드맵 5단계): 무엇을 기억하고 무엇은 기억하지 않는지
// node --test agents/test/memory.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryClient, memoriesOfAction, memoryOfChat, memoryOfGoal } from '../memory.mjs';

test('평범한 낚시 · 산책 실패는 잊고, 약속 실패 · 최고 기록 · 같이 놀기 · 퀘스트 보상 · 큰 판매는 기억한다', () => {
  assert.deepEqual(memoriesOfAction('fishing', { summary: '낚시로 3마리', count: 3 }), []);
  assert.deepEqual(memoriesOfAction('minigame', { ok: false, failure: 'TRAVEL_FAILED', newBest: true }), []);
  assert.equal(memoriesOfAction('minigame', { summary: '노래방 900점으로 300냥', newBest: true })[0][1].importance, 6);
  const together = memoriesOfAction('together', { summary: '와카치카와 coex 구경' }, { names: ['와카치카', '소딴지'] });
  assert.deepEqual(together.map(([kind, o]) => [kind, o.counterpartName]), [['relation', '와카치카'], ['relation', '소딴지']]);
  const missed = memoriesOfAction('together', { ok: false, failure: 'NO_SHOW', summary: '친구가 안 옴' }, { names: ['와카치카'] });
  assert.equal(missed[0][1].subject, 'person.promise_failed');
  assert.equal(missed[0][1].importance, 7);
  assert.equal(memoriesOfAction('story', { summary: '여행 2/2곳 · 300냥', coins: 300 })[0][1].subject, 'quest.reward');
  assert.deepEqual(memoriesOfAction('sell', { summary: '팔아 200냥', coins: 200 }), []);
  assert.equal(memoriesOfAction('sell', { summary: '팔아 1500냥', coins: 1500 }).length, 1);
  assert.deepEqual(memoriesOfAction('together', { summary: 'x', cancelled: 'PREEMPTED' }, { names: ['a'] }), []);
});

test('집 · 차 구매는 오래 기억할 큰 사건이다', () => {
  assert.equal(memoryOfGoal('buy_home', '집 샀다')[1].importance, 9);
  assert.equal(memoryOfGoal('buy_car', '차 샀다')[1].subject, 'goal.buy_car');
  assert.equal(memoryOfGoal('unknown', 'x'), null);
});

test('채팅은 나를 부른 말만 짧게 "상대가 한 말"로 남긴다', () => {
  assert.equal(memoryOfChat('유저1', '오늘 날씨 좋다', '돼산'), null);
  const [kind, o] = memoryOfChat('유저1', '돼산   어제 우승했지?', '돼산');
  assert.equal(kind, 'conversation');
  assert.equal(o.origin, 'claim');
  assert.equal(o.importance, 2);
  assert.equal(o.content, '유저1: 돼산 어제 우승했지?');
});

test('기억 보내기는 서버가 꺼졌다 켜지면 이어서 보내고, 형식이 틀린 주제는 버린다', async () => {
  const sent = [];
  let down = true;
  const client = new MemoryClient({ api: async (method, path, body) => { if (down) return null; sent.push(body); return { ok: true, status: 200, json: {} }; } });
  assert.equal(client.remember('episode', { subject: 'Bad Subject', content: 'x' }), false);
  client.remember('episode', { subject: 'goal.buy_car', content: '차 샀다', importance: 8 });
  assert.equal(await client.flush(), false);
  down = false;
  assert.equal(await client.flush(), true);
  assert.deepEqual(sent, [{ kind: 'episode', origin: 'direct', subject: 'goal.buy_car', content: '차 샀다', importance: 8 }]);
  const recalled = await new MemoryClient({ api: async () => ({ ok: true, json: { memories: [{ content: 'a' }] } }) }).recall('낚시');
  assert.equal(recalled.memories[0].content, 'a');
});
