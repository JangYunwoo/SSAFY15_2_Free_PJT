// node --test agents/test/social.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMOTES, Social, socialHabits } from '../social.mjs';

function make(card = { talk: 100, speech: '반말' }, rngValue = 0) {
  let t = 0;
  const sent = [];
  const s = new Social({ card, agentNames: ['돼산', '와카치카'], send: (m) => sent.push(m), rng: () => rngValue, now: () => t });
  return { s, sent, advance: (ms) => { t += ms; } };
}
const pose = { x: 0, z: 0, pl: 'world' };
const run = (s, advance, ms) => { for (let k = 0; k < ms / 100; k++) { advance(100); s.tick(pose); } };

test('사람이 가까이 오면 인사, 같은 사람에게 바로 또 하지 않음', () => {
  const { s, sent, advance } = make();
  s.onMessage({ t: 'welcome', you: 'me', players: [{ id: 'u1', name: '민수', x: 50, z: 50, pl: 'world' }] }, pose);
  run(s, advance, 3000);
  assert.equal(sent.length, 0, '멀리 있으면 안 함');
  s.onMessage({ t: 'state', ps: [{ id: 'u1', x: 2, z: 1 }] }, pose);
  run(s, advance, 5000);
  assert.deepEqual(sent.map((m) => m.e), ['wave']);
  s.onMessage({ t: 'state', ps: [{ id: 'u1', x: 50, z: 50 }] }, pose);
  run(s, advance, 1000);
  s.onMessage({ t: 'state', ps: [{ id: 'u1', x: 1, z: 1 }] }, pose);
  run(s, advance, 5000);
  assert.equal(sent.length, 1, '15분 안에는 다시 인사 안 함');
});

test('다른 에이전트에게는 반응 안 함', () => {
  const { s, sent, advance } = make();
  s.onMessage({ t: 'welcome', you: 'me', players: [{ id: 'a1', name: '와카치카', x: 1, z: 1, pl: 'world' }] }, pose);
  s.onMessage({ t: 'emote', id: 'a1', e: 'wave' }, pose);
  run(s, advance, 5000);
  assert.equal(sent.length, 0);
});

test('사람이 손 흔들면 받아 줌', () => {
  const { s, sent, advance } = make();
  s.onMessage({ t: 'welcome', you: 'me', players: [{ id: 'u1', name: '민수', x: 8, z: 0, pl: 'world' }] }, pose);
  s.onMessage({ t: 'emote', id: 'u1', e: 'wave' }, pose);
  run(s, advance, 3000);
  assert.deepEqual(sent.map((m) => m.e), ['wave']);
});

test('감정표현은 서버 목록 안에서만, 4초 넘게 띄움', () => {
  const { s, sent, advance } = make();
  s.event('caught', { price: 150 }); s.event('sold'); s.event('missed');
  run(s, advance, 20000);
  assert.ok(sent.length >= 2);
  for (const m of sent) assert.ok(EMOTES.includes(m.e), m.e);
  assert.equal(sent[0].e, 'wow', '비싼 물고기는 와!');
});

test('자리 비움 중에는 안 함 · 존댓말 성격은 꾸벅도', () => {
  const { s, sent, advance } = make();
  s.event('sold');
  for (let k = 0; k < 50; k++) { advance(100); s.tick(pose, { away: true }); }
  assert.equal(sent.length, 0);
  assert.equal(socialHabits({ speech: '존댓말, 이모티콘' }).polite, true);
  assert.ok(socialHabits({ talk: 90 }).greetChance > socialHabits({ talk: 10 }).greetChance);
});
