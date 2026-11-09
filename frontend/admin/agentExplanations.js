// 판단 설명 글자 (2026-11-07): 서버 /admin/agents/{id}/explanations 의 구조화된 값을 화면 문장으로.
// 서버가 보내는 것은 코드 · 숫자뿐이다 (LLM 문장 · 프롬프트 · 채팅 없음).
import { GOAL_TYPES, PERSONALITY_TYPES } from './agentCardOptions.js';

export const ACTIVITY_NAME = {
  fishing: '낚시', farming: '농사', minigame: '미니게임', explore: '구경', sell: '물고기 팔기', casino: '카지노',
  together: '같이 놀기', story: '스토리', chat: '대화', home: '집에 가기', place: '장소 이동', kart: '레이싱',
};

export const FACTOR_NAME = {
  personality: '성향', like: '좋아함', bias: '관리자 조정', interest: '관심 변화', learned: '경험 학습', participation: '안 해 본 콘텐츠',
  context: '시간대', repetition: '반복', population: '사람 패턴', profile: '개인 프로필', goalType: '목표 종류', content: '콘텐츠 인원', weight: '후보 무게',
};

export const LLM_STATUS = {
  used: 'LLM 이 후보 중에서 고름',
  unavailable: 'LLM 꺼짐 → 규칙으로 고름',
  low_importance: '가벼운 판단이라 규칙으로 고름 (LLM 안 부름)',
  no_answer: 'LLM 답 없음 → 규칙으로 고름',
  not_candidate: 'LLM 이 후보 밖을 골라 규칙으로 고름',
  rule_only: '규칙으로 고름',
  silent_unavailable: 'LLM 꺼짐 → 말하지 않음 (침묵)',
};

export const RULE_NAME = { weighted: '점수 비율로 뽑기', must_sell: '팔 만큼 모여서 바로 팔기', goal: '목표 진행', plan: '계획', admin: '관리자 지시' };
export const OUTCOME = { success: '✅ 성공', failure: '❌ 실패', skipped: '⏭ 건너뜀' };

const goalLabel = (code) => GOAL_TYPES.find((g) => g.code === code)?.label || code;
const personalityLabel = (code) => PERSONALITY_TYPES.find((p) => p.code === code)?.label || code;
export const activityName = (id) => ACTIVITY_NAME[id] || id || '-';

/** 엔진 배지: 규칙 · LLM · 없음(침묵) */
export const engineLabel = (e) => ({ rule: '규칙', llm: 'LLM', none: '없음' })[e] || e;

/** 한 줄 요약: "낚시 · 규칙 (LLM 꺼짐 → 규칙으로 고름) · ✅ 성공" */
export function headline(x) {
  if (!x) return '아직 판단 기록이 없어요';
  if (x.kind === 'chat') return `대화 답장 · ${LLM_STATUS[x.llmStatus] || x.llmStatus}`;
  const result = x.outcome ? `${OUTCOME[x.outcome]}${x.failureCode ? ` (${x.failureCode})` : ''}` : '진행 중';
  return `${activityName(x.picked)} · ${engineLabel(x.engine)} (${LLM_STATUS[x.llmStatus] || x.llmStatus}) · ${result}`;
}

/** 목표 · 성격 한 줄 */
export function motive(x) {
  const g = x?.goal || {};
  const p = x?.personality || {};
  const goals = (g.types || []).map(goalLabel).join(' + ') || '목표 종류 없음';
  const stats = p.stats ? Object.entries(p.stats).map(([k, v]) => `${({ life: '생활', story: '스토리', minigame: '게임', social: '사교', explore: '탐험' })[k] || k} ${v}`).join(' · ') : '';
  const money = [p.saving != null ? `저축 ${p.saving}` : '', p.risk != null ? `위험 ${p.risk}` : ''].filter(Boolean).join(' · ');
  return {
    goal: `${goals}${g.wish ? ` · 꿈 "${g.wish}"` : ''}`,
    personality: [p.type ? personalityLabel(p.type) : '성격 미정', stats, money].filter(Boolean).join(' · '),
  };
}

/** 후보 점수 줄 (비율 높은 순). 곱한 값은 1이 아닌 것만 */
export function scoreRows(x) {
  return (x?.scores || []).map((s) => ({
    id: s.id,
    name: activityName(s.id),
    picked: s.id === x.picked,
    score: s.score,
    percent: s.share == null ? null : Math.round(s.share * 100),
    factors: Object.entries(s.factors || {}).filter(([, v]) => Math.abs(Number(v) - 1) > 0.001)
      .map(([k, v]) => `${FACTOR_NAME[k] || k} ×${v}`),
  })).sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
}

/** 빠진 행동과 이유 */
export function excludedRows(x, reasons = {}) {
  return (x?.excluded || []).map((e) => `${activityName(e.id)}: ${reasons[e.reason] || e.reason}`);
}
