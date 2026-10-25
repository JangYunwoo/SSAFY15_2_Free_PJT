import test from 'node:test';
import assert from 'node:assert/strict';
import { hasOffer, pressOffer } from '../src/game/npcButtons.js';

// 서버(NpcIntent.offer)가 주민 제안에 붙여 주는 두 버튼 (1025 TODO #8)
const QUEST = [{ action: 'request', place: '', game: '', label: '수락하기', close: true }, { action: 'end', place: '', game: '', label: '다음에 하기', close: true }];
const WALK = [{ action: 'go_walk', place: 'namsan', game: '', label: '같이 가기', close: true }, QUEST[1]];

// 부른 것을 적어 두는 가짜 NpcTalk
function fakeTalk() {
  const calls = [];
  return {
    calls,
    request: async () => { calls.push(['request']); return { state: 'asked', speech: '고마워! 상추 세 포기만 부탁해.', label: '상추 세 포기' }; },
    act: async (b, clock) => { calls.push(['act', b.action, b.place, clock]); return { ok: true, action: b.action, speech: b.action === 'end' ? '그래, 또 보자!' : '좋아, 가자!' }; },
  };
}

test('제안 버튼이 있으면 입력칸을 흐리게 (close 버튼만)', () => {
  assert.equal(hasOffer(QUEST), true);
  assert.equal(hasOffer(WALK), true);
  assert.equal(hasOffer([{ action: 'go_walk', place: 'namsan', label: '🚶 걸어서 같이 가기' }]), false);
  assert.equal(hasOffer(null), false);
});

test('[수락하기] → 부탁 받기 + 대화 닫기', async () => {
  const talk = fakeTalk();
  const r = await pressOffer(talk, QUEST[0], '12:00');
  assert.deepEqual(talk.calls, [['request']]);
  assert.equal(r.end, true);
  assert.equal(r.label, '상추 세 포기');
});

test('[같이 가기] → go_walk 버튼 행동 + 대화 닫기', async () => {
  const talk = fakeTalk();
  const r = await pressOffer(talk, WALK[0], '12:00');
  assert.deepEqual(talk.calls, [['act', 'go_walk', 'namsan', '12:00']]);
  assert.equal(r.ok, true);
  assert.equal(r.end, true);
});

test('[다음에 하기] → end (짧은 인사) + 대화 닫기', async () => {
  const talk = fakeTalk();
  const r = await pressOffer(talk, QUEST[1], '12:00');
  assert.deepEqual(talk.calls, [['act', 'end', '', '12:00']]);
  assert.equal(r.speech, '그래, 또 보자!');
  assert.equal(r.end, true);
});

test('보통 버튼은 대화를 닫지 않음 · 바쁘면(null) 그대로', async () => {
  const talk = fakeTalk();
  const r = await pressOffer(talk, { action: 'follow', label: '👣 따라와 줘' }, '12:00');
  assert.equal(r.end, undefined);
  assert.equal(await pressOffer({ act: async () => null }, WALK[0], '12:00'), null);
});
