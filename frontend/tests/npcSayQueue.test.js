import test from 'node:test';
import assert from 'node:assert/strict';
import { createNpcSayQueue, npcReadMs, MAX_QUEUED } from '../src/game/npcSayQueue.js';
import { NpcTalk, NPC_FALLBACK } from '../src/game/llmNpc.js';
import { npcApi } from '../src/api/npcApi.js';

test('words sent while a reply is pending wait in order on that dialog only', () => {
  const q = createNpcSayQueue(), d = { thinking: true }, other = { thinking: false };
  assert.equal(q.waiting(d), true);
  q.push(d, 'B'); q.push(d, 'C');
  assert.equal(q.waiting(other), false, 'another resident window has its own (empty) line');
  d.thinking = false;
  assert.equal(q.waiting(d), true, 'queued words keep later words behind them');
  assert.equal(q.next(d), 'B'); assert.equal(q.next(d), 'C'); assert.equal(q.next(d), null);
  assert.equal(q.waiting(d), false);
  d.sayPending = true; assert.equal(q.waiting(d), true, 'the next word waits for its read gap');
});

test('the line is bounded and dropped when the window changes', () => {
  const q = createNpcSayQueue(), d = { thinking: true };
  for (let i = 0; i < MAX_QUEUED + 2; i++) q.push(d, `m${i}`);
  assert.equal(q.size(d), MAX_QUEUED);
  assert.equal(q.next(d), 'm0', 'oldest words keep their place');
  q.drop(d); assert.equal(q.size(d), 0);
  assert.equal(npcReadMs(''), 800); assert.equal(npcReadMs('가'.repeat(500)), 4000);
});

test('NpcTalk answers three quick messages in order, each with the previous replies as context', async () => {
  const chat = npcApi.chat, seen = [];
  npcApi.chat = async (code, message, history) => { seen.push({ message, history: history.map((h) => h.text) }); await new Promise((r) => setTimeout(r, 5)); return { speech: `${message}에 대한 답이에요.`, mode: 'talk' }; };
  try {
    const talk = new NpcTalk({ code: 'rangi', guest: '손님' }, { member: () => true });
    for (const m of ['A', 'B', 'C']) assert.equal((await talk.say(m, '12:00')).speech, `${m}에 대한 답이에요.`);
    assert.deepEqual(seen.map((s) => s.message), ['A', 'B', 'C']);
    assert.deepEqual(seen[2].history, ['A', 'A에 대한 답이에요.', 'B', 'B에 대한 답이에요.']);
  } finally { npcApi.chat = chat; }
});

test('a failed or rate-limited request still gets a natural polite line, remembered as said, and the next message works', async () => {
  const chat = npcApi.chat, warn = console.warn; let calls = 0; console.warn = () => {};
  npcApi.chat = async (code, message) => { calls++; if (calls <= 2) throw Object.assign(new Error('x'), { code: calls === 1 ? 'NPC_TIMEOUT' : 'RATE_LIMITED' }); return { speech: '좋아요.', mode: 'talk' }; };
  try {
    const talk = new NpcTalk({ code: 'rangi', guest: '손님', busy: '너무 빨라', queue: () => '대기', resting: '쉬어요', fallback: ['다시 말해 줘'] }, { member: () => true });
    const first = await talk.say('뭐 먹었어?'), second = await talk.say('왜?');
    for (const r of [first, second]) {
      assert.ok(NPC_FALLBACK.includes(r.speech), r.speech); assert.equal(r.end, undefined, 'the conversation is never ended by a failure');
      assert.doesNotMatch(r.speech, /다시|바빠|대기|기다려/);
    }
    assert.deepEqual(talk.history.map((h) => h.who), ['player', 'npc', 'player', 'npc']);
    assert.equal(talk.busy, false, 'nothing stays locked');
    assert.equal((await talk.say('그래요')).speech, '좋아요.');
  } finally { npcApi.chat = chat; console.warn = warn; }
});
