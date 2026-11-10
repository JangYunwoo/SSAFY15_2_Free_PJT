// node --test agents/test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardProblems, loadCards, lookOf, validateCards } from '../card.mjs';
import { activityWeight, generatedStats, LEARNED_RANGES, statsOf, weightedPick } from '../personality.mjs';

const CARDS = join(dirname(fileURLToPath(import.meta.url)), '..', 'cards');
const good = () => ({
  loginId: 'agent01', nickname: '테스트', gender: 'f', spot: { x: 1, z: 2 },
  look: { skin: '#ffdcbf', hair: '#6b4226', shirt: '#ffffff', pants: '#4a6fa5' },
  stats: { life: 31, story: 45, minigame: 31, social: 37, explore: 47 },
});

test('5개 성향이 행동 가중치로 연결된다', () => {
  const card = { ...good(), stats: { life: 90, story: 10, minigame: 20, social: 30, explore: 40 } };
  assert.equal(activityWeight(card, 'fishing'), 90);
  assert.equal(activityWeight(card, 'story'), 10);
  assert.deepEqual(Object.keys(statsOf(card)), ['life', 'story', 'minigame', 'social', 'explore']);
  assert.equal(weightedPick(['fish', 'walk'], (x) => x === 'fish' ? 90 : 10, () => 0.5), 'fish');
});

test('성향 누락과 범위 밖 값을 거부한다', () => {
  assert.ok(cardProblems({ ...good(), stats: { life: 1 } }).some((x) => x.includes('stats.story')));
  assert.ok(cardProblems({ ...good(), stats: { ...good().stats, social: 101 } }).some((x) => x.includes('stats.social')));
});

test('새 NPC는 실제 유저 학습 범위 안에서 고정 랜덤 성향을 받는다', () => {
  const a = generatedStats('newagent01');
  assert.deepEqual(a, generatedStats('newagent01'), '재시작해도 같은 성향');
  assert.notDeepEqual(a, generatedStats('newagent02'), 'NPC마다 다른 성향');
  for (const [key, value] of Object.entries(a)) {
    const [min, max] = LEARNED_RANGES[key];
    assert.ok(value >= min && value <= max, `${key}=${value}`);
  }
  assert.deepEqual(cardProblems({ ...good(), stats: undefined }), []);
});

test('저장소의 카드 4장이 모두 맞다', () => {
  const cards = loadCards(CARDS);
  assert.deepEqual(cards.map((c) => c.nickname).sort(), ['돼산', '소딴지', '와카치카', '와칸다포에버'].sort());
  assert.equal(cards.find((c) => c.nickname === '와칸다포에버').gender, 'f');
  assert.equal(cards.find((c) => c.nickname === '소딴지').summary, '호기심 많은 장난꾸러기');
  assert.ok(cards.every((c) => c.commute === undefined), '기본 출퇴근은 고정 시간이 아닌 랜덤');
});

test('맞는 카드는 문제 없음', () => {
  assert.deepEqual(cardProblems(good()), []);
});

test('닉네임 9자 · 틀린 성별 · 색 · 위치를 잡는다', () => {
  const c = { ...good(), nickname: '아홉글자닉네임이다', gender: 'x', look: { ...good().look, hair: 'brown' }, spot: { x: 'a', z: 0 } };
  const p = cardProblems(c);
  assert.equal(p.length, 4);
});

test('loginId 형식', () => {
  assert.ok(cardProblems({ ...good(), loginId: 'Ab' }).length > 0);
  assert.ok(cardProblems({ ...good(), loginId: 'a'.repeat(21) }).length > 0);
});

test('겹치는 닉네임이 있으면 읽기를 멈춘다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-cards-'));
  writeFileSync(join(dir, 'a.json'), JSON.stringify(good()));
  writeFileSync(join(dir, 'b.json'), JSON.stringify({ ...good(), loginId: 'agent02' }));
  assert.throws(() => loadCards(dir), /nickname 겹침/);
});

test('서버 카드도 파일 카드와 같은 검사와 성향 기본값을 쓴다', () => {
  const card = validateCards([good()])[0];
  assert.equal(card.nickname, '테스트');
  assert.throws(() => validateCards([good(), { ...good(), loginId: 'agent02' }]), /nickname 겹침/);
});

test('외모: 성별에 맞는 머리 모양, 카드 색 그대로', () => {
  const f = lookOf(good());
  assert.equal(f.type, 'human');
  assert.equal(f.gender, 'f');
  assert.equal(f.hairStyle, 'bob');
  assert.equal(f.hair, '#6b4226');
  assert.equal(lookOf({ ...good(), gender: 'm' }).hairStyle, 'short');
});

test('15단계: 언어 프로필 칸 검사', async () => {
  const { cardProblems } = await import('../card.mjs');
  const base = { loginId: 'langtest', nickname: 'Lena', gender: 'f', look: { skin: '#ffffff', hair: '#000000', shirt: '#111111', pants: '#222222' }, spot: { x: 0, z: 0 } };
  assert.deepEqual(cardProblems({ ...base, primaryLanguage: 'en', chatLanguages: ['en', 'ko'], koreanLevel: 'basic' }), []);
  assert.ok(cardProblems({ ...base, primaryLanguage: 'fr' }).length > 0);
  assert.ok(cardProblems({ ...base, primaryLanguage: 'en', chatLanguages: ['ko'] }).length > 0);
  assert.ok(cardProblems({ ...base, koreanLevel: 'native' }).length > 0);
});
