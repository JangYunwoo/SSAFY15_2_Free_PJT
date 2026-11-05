// node --test agents/test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardProblems, loadCards, lookOf } from '../card.mjs';

const CARDS = join(dirname(fileURLToPath(import.meta.url)), '..', 'cards');
const good = () => ({
  loginId: 'agent01', nickname: '테스트', gender: 'f', spot: { x: 1, z: 2 },
  look: { skin: '#ffdcbf', hair: '#6b4226', shirt: '#ffffff', pants: '#4a6fa5' },
});

test('저장소의 카드 3장이 모두 맞다', () => {
  const cards = loadCards(CARDS);
  assert.deepEqual(cards.map((c) => c.nickname).sort(), ['돼산', '와카치카', '와칸다포에버'].sort());
  assert.equal(cards.find((c) => c.nickname === '와칸다포에버').gender, 'f');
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

test('외모: 성별에 맞는 머리 모양, 카드 색 그대로', () => {
  const f = lookOf(good());
  assert.equal(f.type, 'human');
  assert.equal(f.gender, 'f');
  assert.equal(f.hairStyle, 'bob');
  assert.equal(f.hair, '#6b4226');
  assert.equal(lookOf({ ...good(), gender: 'm' }).hairStyle, 'short');
});
