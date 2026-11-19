import test from 'node:test';
import assert from 'node:assert/strict';
import { CompanionPlay, SCORE_CAP, SPECIAL, MEDIUM, seeded, supports } from '../src/game/companionPlay.js';
import { CompanionGames } from '../src/game/companionGames.js';
import { CompanionDemo } from '../src/game/companionDemo.js';
import { readFileSync } from 'node:fs';

// The live registry (index.js), read as text: a new minigame without a companion play fails here.
const REGISTRY = readFileSync(new URL('../src/game/minigames/index.js', import.meta.url), 'utf8');
const STAIRS = readFileSync(new URL('../src/game/minigames/stairs.js', import.meta.url), 'utf8');
const GAME_IDS = [...new Set([
  ...[...REGISTRY.match(/export const GAMES = \{([^}]*)\}/)[1].matchAll(/(\w+):\s*\w+/g)].map(m => m[1]),
  ...[...REGISTRY.matchAll(/GAMES\.(\w+)\s*=/g)].map(m => m[1]),
])];

const run = (p, sec, dt = 0.1) => { const ev = []; for (let t = 0; t < sec; t += dt) ev.push(...p.step(dt)); return ev; };

test('every registered minigame and the separate activities have a companion play (no game left out)', () => {
  assert.equal(GAME_IDS.length, 27, GAME_IDS.join(','));
  for (const id of [...GAME_IDS, 'racing', 'construction', 'coopbuild', 'casino']) assert.ok(supports(id), id);
  assert.equal(supports('unknown-game'), false);
});

test('the same seed gives the same result; scores follow the medium policy for every score game', () => {
  for (const [id, cap] of Object.entries(SCORE_CAP)) {
    const a = new CompanionPlay({ game: id, name: '몽실', duration: 60, rng: seeded(42) });
    const b = new CompanionPlay({ game: id, name: '몽실', duration: 60, rng: seeded(42) });
    run(a, 60); run(b, 60);
    assert.deepEqual(a.final(), b.final(), id);
    const v = a.final().value;
    assert.ok(v >= Math.floor(cap * MEDIUM.low) && v <= Math.ceil(cap * MEDIUM.high), `${id}: ${v} within medium of ${cap}`);
    assert.ok(Number.isInteger(v) && v <= cap, 'a possible score in the game unit');
  }
});

test('medium is the same for every resident: the name never changes the skill', () => {
  const a = new CompanionPlay({ game: 'fruit', name: '몽실', rng: seeded(7) }).final();
  const b = new CompanionPlay({ game: 'fruit', name: '하늘', rng: seeded(7) }).final();
  assert.equal(a.value, b.value);
});

test('progress reaches the planned score by the end, with occasional mistakes; the user can win or lose', () => {
  const p = new CompanionPlay({ game: 'fruit', name: '몽실', duration: 60, rng: seeded(3) });
  const ev = run(p, 61);
  assert.equal(p.shown, p.final().value);
  assert.ok(ev.some(e => e.type === 'mistake'), 'it sometimes makes a mistake');
  assert.ok(ev.filter(e => e.type === 'score').length > 5);
  const v = p.final().value;
  assert.equal(p.verdict(v + 1), '내가 이겼어요');
  assert.equal(p.verdict(v - 1), '몽실 님이 이겼어요');
  assert.equal(p.verdict(v), '비겼어요');
});

test('a user ending early does not shrink the companion result (decided at the start)', () => {
  const a = new CompanionPlay({ game: 'bug', name: '몽실', duration: 60, rng: seeded(11) });
  const b = new CompanionPlay({ game: 'bug', name: '몽실', duration: 60, rng: seeded(11) });
  run(a, 5); run(b, 60);
  assert.equal(a.final().value, b.final().value);
});

test('rank games land in the middle of the field, not always first or last', () => {
  const ranks = new Set();
  for (let s = 1; s <= 60; s++) {
    const r = new CompanionPlay({ game: 'duckboatmulti', name: '몽실', players: 8, rng: seeded(s) }).final().value;
    assert.ok(r >= 3 && r <= 6, `rank ${r}`); ranks.add(r);
  }
  assert.ok(ranks.size >= 3, 'varies between rounds');
});

test('special activities produce a readable result in their own units', () => {
  for (const id of Object.keys(SPECIAL)) {
    const p = new CompanionPlay({ game: id, name: '몽실', rng: seeded(5) });
    run(p, 10);
    assert.ok(p.progressText().length > 0, id);
    assert.ok(p.final().text.length > 0, id);
    assert.equal(p.verdict(100), null, 'no score comparison for non-score games');
  }
  assert.match(new CompanionPlay({ game: 'casino', name: '몽실', rng: seeded(1) }).final().text, /가상 칩/, 'casino result is virtual chips, never coins');
});

function fixture() {
  const companion = new CompanionDemo(); companion.setEnabled(true);
  const shown = [], toasts = [];
  const card = { show: v => shown.push(v), flash: () => {}, hide: () => shown.push('hidden') };
  const games = new CompanionGames({ companion, card, seed: () => 9, toast: t => toasts.push(t) });
  return { companion, games, shown, toasts };
}
const mini = (id, duration = 60) => ({ meta: { id }, duration });

test('entering a game with a companion: play does not show a progress card; user reward rows untouched', () => {
  const f = fixture();
  f.companion.fromAgentConversation({ sessionId: 's', playerId: 'a1', name: '몽실' });
  const s = f.games.enterMini(mini('fruit'));
  assert.equal(s.name, '몽실'); assert.equal(f.companion.current().activity, 'game'); assert.equal(f.companion.current().space, 'mini:fruit');
  assert.deepEqual(f.shown, [], 'entering silently avoids a duplicate companion notice');
  for (let i = 0; i < 300; i++) f.games.tick(0.2, i * 0.2, 'play');
  assert.equal(f.shown.at(-1), 'hidden', '게임 진행 중 동행 카드는 화면을 가리지 않는다');
  const rows = [['잡은 과일', '3개']];
  const out = f.games.resultRows('fruit', 500, rows);
  assert.equal(out.length, 2); assert.deepEqual(rows, [['잡은 과일', '3개']], 'the original rows are not mutated');
  assert.match(out[1][0], /몽실/);
  assert.equal(f.games.resultRows('bug', 500, rows), rows, 'another game result gets nothing');
  f.games.stop();
  assert.equal(f.companion.current().activity, 'walk');
  assert.ok(f.toasts.some(t => t.includes('몽실 님이 다시 따라와요')));
  assert.equal(f.games.active, null);
});

test('no companion, an unknown game or the switch off: nothing is added', () => {
  const f = fixture();
  assert.equal(f.games.enterMini(mini('fruit')), null);
  f.companion.fromAgentConversation({ sessionId: 's', playerId: 'a1', name: '몽실' });
  assert.equal(f.games.enterMini(mini('nope')), null);
  f.companion.setEnabled(false);
  assert.equal(f.games.enterMini(mini('fruit')), null);
});

test('switching companion A → B: the running game drops A, the next game uses B', () => {
  const f = fixture();
  f.companion.fromAgentConversation({ sessionId: 's', playerId: 'a1', name: '몽실' });
  f.games.enterMini(mini('fruit'));
  f.companion.fromAgentConversation({ sessionId: 's2', playerId: 'b1', name: '하늘' });
  f.games.tick(0.1, 0, 'play');
  assert.equal(f.games.active, null, 'A is gone at once');
  assert.deepEqual(f.games.resultRows('fruit', 1, []), [], 'no late A result');
  f.games.enterMini(mini('bug'));
  assert.equal(f.games.active.name, '하늘');
});

test('retry starts a new round; repeated enter/leave does not create a following figure or stack sessions', () => {
  const f = fixture();
  f.companion.fromAgentConversation({ sessionId: 's', playerId: 'a1', name: '몽실' });
  f.games.enterMini(mini('fruit'));
  f.games.tick(0.1, 0, 'play'); f.games.tick(0.1, 0, 'done');
  const first = f.games.active.play;
  f.games.tick(0.1, 0, 'countdown');
  assert.notEqual(f.games.active.play, first);
  for (let i = 0; i < 5; i++) { f.games.enterMini(mini('fruit')); f.games.stop(); }
  assert.equal(f.games.active, null);
});

test('racing / construction / casino: a card while inside and a result line when coming out', () => {
  const f = fixture();
  f.companion.fromNpc('rangi', '랑이', true);
  f.games.enterOther('racing');
  assert.equal(f.games.enterOther('racing'), f.games.active, 'the same activity is not started twice');
  for (let i = 0; i < 20; i++) f.games.tick(1, i, 'play');
  f.games.stop();
  assert.ok(f.toasts.some(t => t.startsWith('🤝 랑이: ') && t.includes('위')));
  assert.ok(f.toasts.some(t => t.includes('랑이 님이 다시 따라와요')));
});

test('63빌딩 혼자 하기에는 동행 주민을 그리지 않는다 (내 캐릭터만)', () => {
  assert.doesNotMatch(STAIRS, /followingCompanion|companionAvatar|updateCompanion/);
});

test('63빌딩 이어달리기 동행 자동 초대는 엔진이 넘기는 지금 동행을 쓴다 (혼자 하기 장면에는 그리지 않음)', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const relay = readFileSync(new URL('../src/game/minigames/stairsRelay.js', import.meta.url), 'utf8');
  assert.match(engine, /followingCompanion: \(\) => \{ const c = companion\.current\(\);/);
  assert.match(relay, /this\.ctx\?\.followingCompanion\?\.\(\)/);
});
