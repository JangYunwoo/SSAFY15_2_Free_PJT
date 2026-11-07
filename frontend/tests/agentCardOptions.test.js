import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ECONOMY_TYPES, GOAL_TYPES, applyEconomy, applyGoals, applyPersonality, applySpeech, randomize, randomStats } from '../admin/agentCardOptions.js';

const seq = (values) => { let i = 0; return () => values[i++ % values.length]; };
const base = { nickname: '테스트', gender: 'm', likes: [], dislikes: [], stats: { life: 50, story: 50, minigame: 50, social: 50, explore: 50 }, saving: 50, risk: 50, casino: 'rarely', spending: [] };

test('성격 · 말투를 고르면 설명 · 대화 빈도 · 말투 문장이 채워진다', () => {
  const c = applySpeech(applyPersonality(base, 'CHEERFUL', () => 0.5), 'SOFT_POLITE');
  assert.equal(c.summary, '활발한 분위기 메이커');
  assert.ok(c.talk >= 70 && c.talk <= 95);
  assert.equal(c.speech, '부드러운 존댓말');
  assert.equal(c.personalityType, 'CHEERFUL');
});

test('경제 성향은 범위 안에서 저축 · 위험을 뽑고, 카지노 안 함이면 싫어하는 것에 카지노', () => {
  const saver = applyEconomy(base, 'SAVER', () => 0);
  assert.equal(saver.saving, 75);
  assert.equal(saver.casino, 'never');
  assert.ok(saver.dislikes.includes('casino'));
  const risky = applyEconomy({ ...base, goalTypes: ['GAMBLER'] }, 'RISKY', () => 0.99);
  assert.ok(['sometimes', 'often'].includes(risky.casino));
});

test('목표 종류는 최대 3개, 첫 종류가 꿈 문장, 저축형이면 도박 중독은 빠진다', () => {
  const c = applyGoals(base, ['FISH_DEX', 'HOME_OWNER', 'RICH', 'SOCIAL']);
  assert.deepEqual(c.goalTypes, ['FISH_DEX', 'HOME_OWNER', 'RICH']);
  assert.equal(c.wish, '수산생물 도감 200종 채우기');
  assert.deepEqual(applyGoals({ ...base, saving: 90 }, ['GAMBLER']).goalTypes, []);
});

test('성향 5개는 값마다 따로 무작위이고 서로 다르게 섞인다 (가끔 실패하던 보정 수정: 높은 칸을 낮추지 않음)', () => {
  for (let i = 0; i < 3000; i++) {
    const s = randomStats(Math.random, i % 2 ? null : 'life');
    const v = Object.values(s);
    assert.equal(v.length, 5);
    assert.ok(v.every((x) => x >= 5 && x <= 95));
    assert.ok(Math.max(...v) - Math.min(...v) >= 20);
  }
});

test('전부 랜덤: 모든 칸이 목록 안의 값으로 채워지고 서로 모순되지 않는다', () => {
  for (let i = 0; i < 100; i++) {
    const c = randomize(base, 'all');
    assert.ok(c.personalityType && c.speechType && c.economyType);
    assert.ok(ECONOMY_TYPES.some((e) => e.code === c.economyType));
    assert.ok(c.goalTypes.every((g) => GOAL_TYPES.some((x) => x.code === g)) && c.goalTypes.length <= 3);
    if (c.goalTypes.includes('GAMBLER')) assert.ok(c.saving < 80 && c.casino !== 'never');
    assert.ok(!(c.likes || []).some((x) => (c.dislikes || []).includes(x)));
  }
});

test('칸 하나만 랜덤: 다른 칸은 그대로', () => {
  const c = randomize({ ...base, summary: '그대로' }, 'stats', seq([0.1, 0.9, 0.5, 0.3, 0.7, 0.2]));
  assert.equal(c.summary, '그대로');
  assert.notDeepEqual(c.stats, base.stats);
});

test('성향이 모두 비슷하게 뽑혀도 보정 뒤 차이가 충분하다 (가장 높은 칸이 다시 낮아지지 않음)', () => {
  const flat = () => 0.5; // between(10,90) = 50 다섯 개
  const s = randomStats(flat);
  const v = Object.values(s);
  assert.ok(Math.max(...v) - Math.min(...v) >= 20, JSON.stringify(s));
});
