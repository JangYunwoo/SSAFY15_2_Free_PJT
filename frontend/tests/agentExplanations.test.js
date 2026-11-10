import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { excludedRows, headline, motive, scoreRows } from '../admin/agentExplanations.js';

// 판단 설명 화면: 무엇을 · 왜 (목표 · 성격 · 후보별 점수 · 빠진 행동) · 규칙/LLM · 결과

const item = {
  id: 7, kind: 'activity', picked: 'fishing', rule: 'weighted', engine: 'rule', llmStatus: 'unavailable', outcome: null,
  goal: { types: ['FISH_DEX', 'HOME_OWNER'], wish: '물고기 도감 채우기' },
  personality: { type: 'CALM', stats: { life: 70, social: 20 }, risk: 30, saving: 60 },
  scores: [
    { id: 'explore', score: 4, share: 0.25, factors: { personality: 40, context: 1, repetition: 0.1 } },
    { id: 'fishing', score: 12, share: 0.75, factors: { personality: 70, interest: 1.2, goalType: 1 } },
  ],
  excluded: [{ id: 'minigame', reason: 'economy_limit' }],
};

test('요약: 고른 행동 · 규칙/LLM · LLM 상태 · 결과', () => {
  assert.equal(headline(item), '낚시 · 규칙 (LLM 꺼짐 → 규칙으로 고름) · 진행 중');
  assert.equal(headline({ ...item, engine: 'llm', llmStatus: 'used', outcome: 'success' }), '낚시 · LLM (LLM 이 후보 중에서 고름) · ✅ 성공');
  assert.equal(headline({ ...item, outcome: 'failure', failureCode: 'TIMEOUT' }), '낚시 · 규칙 (LLM 꺼짐 → 규칙으로 고름) · ❌ 실패 (TIMEOUT)');
  assert.equal(headline({ kind: 'chat', engine: 'none', llmStatus: 'silent_unavailable' }), '대화 답장 · LLM 꺼짐 → 말하지 않음 (침묵)');
  assert.equal(headline(null), '아직 판단 기록이 없어요');
});

test('목표 · 성격: 목표 종류 이름과 꿈, 성격 이름 · 성향 · 저축/위험', () => {
  const m = motive(item);
  assert.equal(m.goal, '수산생물 도감 채우기 + 집 사기 · 꿈 "물고기 도감 채우기"');
  assert.equal(m.personality, '느긋한 생활인 · 생활 70 · 사교 20 · 저축 60 · 위험 30');
  assert.equal(motive({}).goal, '목표 종류 없음');
});

test('후보 점수: 확률 높은 순, 고른 후보 표시, 1배인 곱한 값은 숨김 · 빠진 행동은 이유와 함께', () => {
  const rows = scoreRows(item);
  assert.deepEqual(rows.map((r) => [r.name, r.percent, r.picked]), [['낚시', 75, true], ['구경', 25, false]]);
  assert.deepEqual(rows[0].factors, ['성향 ×70', '관심 변화 ×1.2']);
  assert.deepEqual(rows[1].factors, ['성향 ×40', '반복 ×0.1']);
  assert.deepEqual(excludedRows(item, { economy_limit: '오늘 벌 만큼 벌었음' }), ['미니게임: 오늘 벌 만큼 벌었음']);
  assert.deepEqual(excludedRows(item), ['미니게임: economy_limit']);
  assert.deepEqual(scoreRows({ scores: [{ id: 'fishing', score: null, share: null, factors: {} }], picked: 'fishing' })[0].percent, null);
});

test('화면: 에이전트 상세에 판단 이유 패널 · 더 보기(커서) · 관리자 API', () => {
  const src = readFileSync(new URL('../admin/Agents.jsx', import.meta.url), 'utf8');
  const ws = readFileSync(new URL('../admin/AgentWorkspace.jsx', import.meta.url), 'utf8');
  assert.match(ws, /<DecisionPanel agent=\{\{ playerId: id, nickname \}\}/, '에이전트 상세 개요에 판단 이유');
  assert.match(src, /\/explanations\?limit=20/);
  assert.match(src, /before=\$\{before\}/);
  assert.match(src, /aria-label="후보별 점수"/);
});
