// node --test agents/test/social.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMOTES, SPONTANEOUS_MAX_MS, Social, socialHabits } from '../social.mjs';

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

test('스스로 하는 감정표현은 의미 있는 일에만 · 45~75분에 한 번 · cause 와 correlationId 를 함께 보냄', () => {
  const { s, sent, advance } = make();
  s.event('caught', { price: 30 }); s.event('sold', { coins: 200 }); s.event('missed');
  run(s, advance, 5000);
  assert.equal(sent.length, 0, '평범한 물고기 · 판매 · 놓침은 표현하지 않는다');
  s.event('caught', { price: 150 });
  run(s, advance, 5000);
  assert.deepEqual(sent.map((m) => [m.e, m.cause]), [['wow', 'spontaneous']], '비싼 물고기는 와!');
  assert.ok(sent[0].correlationId);
  for (const m of sent) assert.ok(EMOTES.includes(m.e), m.e);
  s.event('goal');
  run(s, advance, 5000);
  assert.equal(sent.length, 1, '예산을 쓴 뒤 45분 안에는 스스로 하지 않는다');
  advance(SPONTANEOUS_MAX_MS);
  s.event('goal');
  run(s, advance, 5000);
  assert.deepEqual(sent.map((m) => m.e), ['wow', 'hooray'], '예산이 돌아오면 목표 달성 축하');
});

test('같은 표현 반복 금지 · 실패 직후 춤 · 만세 금지', () => {
  const { s, sent, advance } = make();
  s.event('failed');
  s.event('goal');
  run(s, advance, 5000);
  assert.deepEqual(sent.map((m) => m.e), ['clap'], '실패 뒤 5분은 hooray 대신 clap');
  advance(SPONTANEOUS_MAX_MS);
  s.event('goal');
  run(s, advance, 5000);
  assert.equal(sent[1].e, 'hooray', '실패가 지나면 축하 가능, 직전 clap 은 반복하지 않음');
  s.recent = ['wow', 'clap'];
  advance(SPONTANEOUS_MAX_MS);
  s.event('caught', { price: 500 });
  run(s, advance, 5000);
  assert.equal(sent.length, 2, '대체 표현도 최근에 했으면 하지 않는다');
});

test('반응: 가까이서 본 것만 · 반응에는 반응 안 함 · 같은 사람 10분 · 관계 가중치', () => {
  const recorded = [];
  let t = 0;
  const sent = [];
  const rels = { 민수: 'friend', 지영: 'stranger' };
  const s = new Social({ card: { talk: 50 }, agentNames: ['돼산'], send: (m) => sent.push(m), rng: () => 0.5, now: () => t,
    relationOf: (n) => rels[n] ?? 'stranger', record: (type, payload) => recorded.push({ type, ...payload }) });
  const tick = (ms) => { for (let k = 0; k < ms / 100; k++) { t += 100; s.tick({ x: 0, z: 0, pl: 'busy' }); } };
  s.onMessage({ t: 'welcome', you: 'me', players: [
    { id: 'u1', name: '민수', x: 3, z: 0, pl: 'world' }, { id: 'u2', name: '지영', x: 3, z: 1, pl: 'world' },
    { id: 'u3', name: '멀리', x: 40, z: 0, pl: 'world' }, { id: 'a1', name: '돼산', x: 2, z: 2, pl: 'world' }] }, pose);
  s.onMessage({ t: 'emote', id: 'u3', e: 'wave', cause: 'spontaneous' }, pose);
  s.onMessage({ t: 'emote', id: 'u1', e: 'wave', cause: 'reaction' }, pose);
  tick(3000);
  assert.equal(sent.length, 0, '멀리서 한 것 · 반응에는 반응하지 않는다');
  s.onMessage({ t: 'emote', id: 'u1', e: 'dance', cause: 'spontaneous' }, pose);
  tick(3000);
  assert.deepEqual(sent.map((m) => [m.e, m.cause]), [['clap', 'reaction']], '친구 춤에는 박수로');
  s.onMessage({ t: 'emote', id: 'u1', e: 'wave', cause: 'spontaneous' }, pose);
  tick(6000);
  assert.equal(sent.length, 1, '같은 사람에게는 10분에 한 번');
  s.onMessage({ t: 'emote', id: 'u2', e: 'wave', cause: 'spontaneous' }, pose);
  tick(6000);
  assert.equal(sent.length, 1, '같은 확률이면 친구에게는 받아 주고 낯선 사람에게는 덜 받아 준다');
  s.onMessage({ t: 'emote', id: 'a1', e: 'wave' }, pose);
  tick(6000);
  assert.equal(sent.length, 1, 'cause 없는 에이전트 표현에는 반응하지 않는다');
  assert.ok(recorded.some((r) => r.type === 'emote.seen') && recorded.filter((r) => r.type === 'emote.sent').length === 1);
});

test('연쇄 방지: 두 에이전트가 서로 마주 봐도 반응은 한 번에서 멈춘다', () => {
  let t = 0;
  const wire = [];
  const mk = (name, other) => new Social({ card: { talk: 100 }, agentNames: [other], send: (m) => wire.push({ from: name, ...m }), rng: () => 0, now: () => t,
    relationOf: () => 'friend' });
  const a = mk('A', 'B'), b = mk('B', 'A');
  a.onMessage({ t: 'welcome', you: 'A', players: [{ id: 'B', name: 'B', x: 1, z: 0, pl: 'world' }] }, pose);
  b.onMessage({ t: 'welcome', you: 'B', players: [{ id: 'A', name: 'A', x: 1, z: 0, pl: 'world' }] }, pose);
  a.event('caught', { price: 300 });
  for (let k = 0; k < 600; k++) {
    t += 100;
    const before = wire.length;
    a.tick(pose); b.tick(pose);
    for (const m of wire.slice(before)) (m.from === 'A' ? b : a).onMessage({ t: 'emote', id: m.from, e: m.e, cause: m.cause }, pose);
  }
  assert.deepEqual(wire.map((m) => [m.from, m.cause]), [['A', 'spontaneous'], ['B', 'reaction']]);
});

test('자리 비움 중에는 안 함 · 존댓말 성격은 꾸벅도', () => {
  const { s, sent, advance } = make();
  s.event('goal');
  for (let k = 0; k < 50; k++) { advance(100); s.tick(pose, { away: true }); }
  assert.equal(sent.length, 0);
  assert.equal(socialHabits({ speech: '존댓말, 이모티콘' }).polite, true);
  assert.ok(socialHabits({ talk: 90 }).greetChance > socialHabits({ talk: 10 }).greetChance);
});
