// ============================================================
//  에이전트 상세 관측 어댑터 (2026-11-07 터미널 2 §4 · §16)
//
//  상세 패널(요약 · 목표 · 기억 · 행동 기록)은 이 모양 하나만 읽는다:
//    { source, summary: { doing, why, next },
//      goals: { long, current, doneWhen, progress, lastProgressAt, blocked, steps[] },
//      memories: [{ kind, summary, counterpart, source, trust, lastUsedAt }],
//      actions: [{ at, activity, phase, detail }],        phase: selected | started | running | done | failed | cancelled
//      evidence: [] }                                      터미널 3 장소 · 콘텐츠 증거 (있을 때만)
//
//  터미널 1 공통 관측 API (docs/agents/core-contract.md §11, develop 병합됨):
//    GET /admin/agents/{id}/observability → 현재 행동 · why(판단) · next · currentGoal · recentFailures · story
//    GET /admin/agents/{id}/actions?size=50 → 행동 기록 (lifecycle · evidence · failureClass · outcome)
//  목표 나무 · 기억 · 관계 · 7일 분포 · 관리자 개입은 아직 /admin/agents/{id}/detail 에만 있어서 함께 읽는다.
//  관측 API 가 실패하면(옛 서버 404 · 시간 초과) 상세만으로 같은 모양을 만들고 degraded 에 이유를 남긴다.
//  서버 DTO 를 화면에서 새로 정하지 않는다 — 계약이 바뀌면 fromObservation 만 맞춘다.
//  민감 원문(채팅 원문 · 개인정보)은 이 모양에 넣지 않는다: 기억은 요약만, 길면 자른다.
// ============================================================

export const OBSERVATION_PATH = (id) => `/admin/agents/${id}/observability`;
export const ACTIONS_PATH = (id) => `/admin/agents/${id}/actions?size=50`;
/** 터미널 1 관측 API 사용 (2026-11-07 develop 병합) */
export const OBSERVATION_READY = true;
export const LEGACY_DETAIL_PATH = (id) => `/admin/agents/${id}/detail`;

const PHASE = { SELECTED: 'selected', STARTED: 'started', RUNNING: 'running', DONE: 'done', SUCCEEDED: 'done', FAILED: 'failed', CANCELLED: 'cancelled' };
export const PHASE_LABEL = { selected: '선택', started: '시작', running: '진행', done: '완료', failed: '실패', cancelled: '취소' };
const MEMORY_KIND = { episode: '겪은 일', relation: '관계', procedure: '방법', fact: '사실', preference: '취향', promise: '약속', chat: '대화' };
const TRUST = { ledger: '서버 원장', verified: '확인됨', said: '상대가 한 말', ai: 'AI 요약', rumor: '소문' };
const SUMMARY_MAX = 80;
/** 내부 활동 코드 → 화면 이름 (코드를 그대로 보이지 않게) */
const ACTIVITY = { fishing: '낚시', farming: '농사', minigame: '미니게임', explore: '구경', sell: '물고기 팔기', casino: '카지노', together: '같이 놀기',
  story: '퀘스트', story_obj: '메인스토리', chat: '대화', home: '집에 가기', place: '장소 이동', buy_style: '옷 사기', buy_car: '차 사기', buy_home: '집 사기',
  mortgage_home: '대출로 집', repay_loan: '대출 상환', decorate_home: '집 꾸미기', quest_claim: '퀘스트 보상', unstick: '멈춤 풀기', idle: '쉬는 중', shopping: '쇼핑' };
const OUTCOME = { SUCCEEDED: '확인된 완료', DONE_UNVERIFIED: '완료 (증거 부족)', SELECTED: '고름', STARTED: '시작함', RUNNING: '진행 중', FAILED: '실패', CANCELLED: '취소' };
export const activityLabel = (code) => (code == null ? '-' : ACTIVITY[code] ?? (String(code).startsWith('place:') ? '장소 이동' : String(code)));

const clip = (s, n = SUMMARY_MAX) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** 활동 원장 상태 → 단계 */
export function phaseOf(status) {
  return PHASE[String(status || '').toUpperCase()] ?? 'running';
}

/** 지금 있는 /detail 응답 → 관측 모양 */
export function fromLegacyDetail(d) {
  if (!d) return null;
  const goals = (d.goals?.goals || []).filter((g) => ['ACTIVE', 'BLOCKED'].includes(g.status));
  const long = goals.find((g) => g.level === 'long') || null;
  const current = goals.find((g) => g.level === 'mid') || goals.find((g) => g.level === 'short') || null;
  const short = goals.find((g) => g.level === 'short') || null;
  const blocked = goals.find((g) => g.status === 'BLOCKED') || null;
  const timeline = d.timeline || [];
  const latest = timeline[0] || null;
  const why = latest?.detail || (current ? `${current.title} 목표를 위해` : long ? `${long.title} 목표를 위해` : '정해 둔 목표 없음');
  const next = short && short !== current ? short.title : current?.title ?? null;
  return {
    source: 'legacy',
    summary: {
      doing: d.doing && d.doing !== '-' ? `${d.doing}${d.waiting ? ` (${d.waiting})` : ''}` : '쉬는 중',
      why: clip(why),
      next: next ? clip(next) : '다음 목표를 고르는 중',
    },
    goals: {
      long: long?.title ?? null,
      current: current?.title ?? null,
      doneWhen: current?.doneWhen && Object.keys(current.doneWhen).length ? current.doneWhen : null,
      progress: Number.isFinite(Number(current?.progress)) ? Number(current.progress) : null,
      lastProgressAt: d.goals?.updatedAt ?? null,
      blocked: blocked ? { title: blocked.title, reason: clip(typeof blocked.blocker === 'string' ? blocked.blocker : JSON.stringify(blocked.blocker ?? '')) } : null,
      steps: goals.map((g) => ({ level: g.level, title: g.title, status: g.status, progress: g.progress ?? null })),
    },
    memories: (d.memories || []).map((m) => ({
      kind: MEMORY_KIND[m.kind] || m.kind || '기억',
      summary: clip(m.content),
      counterpart: m.counterpart || m.subject || null,
      source: m.origin || null,
      trust: TRUST[m.trust] || m.trust || null,
      lastUsedAt: m.lastUsedAt || m.at || null,
    })),
    actions: timeline.map((t) => ({ at: t.at, activity: t.activity, phase: phaseOf(t.status), detail: clip(t.failure || t.detail || '') })),
    evidence: [],
  };
}

/**
 * 터미널 1 관측 응답(observability · actions) + 예전 상세(목표 나무 · 기억) → 같은 모양.
 * 지금 · 왜 · 다음은 관측 API(서버가 검증한 판단 · 행동 원장)가 우선, 없으면 예전 상세.
 */
export function fromObservation(o, actions = null, legacy = null) {
  if (!o) return legacy ? fromLegacyDetail(legacy) : null;
  const base = legacy ? fromLegacyDetail(legacy) : fromLegacyDetail({});
  const cur = o.currentAction;
  const why = o.why;
  const goal = o.currentGoal;
  const doing = cur ? `${activityLabel(cur.activity)} (${OUTCOME[cur.outcome] || OUTCOME[cur.status] || cur.status})` : base.summary.doing;
  const reason = why ? (why.reasonSummary || why.reasonCode || '') : legacy ? base.summary.why : null;
  const next = o.next ? (o.next.source === 'goal' ? String(o.next.activity) : activityLabel(o.next.activity)) : base.summary.next;
  const failures = o.recentFailures || [];
  return {
    ...base,
    source: 'observation',
    summary: { doing: clip(doing), why: clip(reason || '기록된 판단 없음'), next: clip(next || '미정') },
    goals: {
      ...base.goals,
      current: goal?.title ?? base.goals.current,
      progress: Number.isFinite(Number(goal?.progress)) ? Number(goal.progress) : base.goals.progress,
      lastProgressAt: goal?.lastProgressAt ?? base.goals.lastProgressAt,
      blocked: base.goals.blocked ?? (failures[0] ? { title: activityLabel(failures[0].activity), reason: clip(failures[0].failureClass || failures[0].failureCode || '') } : null),
    },
    actions: Array.isArray(actions?.items) ? actions.items.map((a) => ({
      at: a.lifecycle?.selectedAt ?? a.at,
      activity: activityLabel(a.activity),
      phase: a.outcome === 'SUCCEEDED' || a.outcome === 'DONE_UNVERIFIED' ? 'done' : phaseOf(a.status),
      detail: clip([a.outcome === 'DONE_UNVERIFIED' ? '증거 부족' : null, a.failureClass, a.recovery ? `복구 ${a.recovery}` : null,
        a.lifecycle?.startLagSec != null ? `시작까지 ${a.lifecycle.startLagSec}초` : null].filter(Boolean).join(' · ')),
    })) : base.actions,
    evidence: Array.isArray(actions?.items) ? actions.items.filter((a) => a.evidence?.level).slice(0, 10)
      .map((a) => ({ activity: activityLabel(a.activity), level: a.evidence.level })) : [],
    aiMode: o.aiMode ?? null,
    degraded: null,
  };
}

/**
 * 상세 불러오기: 예전 상세(목표 나무 · 기억 · 운영 명령용 원본)와 관측 API 두 개를 함께.
 * 관측 API 가 실패하면 예전 상세만으로 보여 주고 degraded 에 이유를 남긴다. 예전 상세가 실패하면 오류를 그대로 올린다.
 */
export async function loadObservation(call, id, { timeoutMs = 20_000, ready = OBSERVATION_READY } = {}) {
  const legacy = call('GET', LEGACY_DETAIL_PATH(id), null, null, timeoutMs);
  if (!ready) return fromLegacyDetail(await legacy);
  const [detail, obs, acts] = await Promise.allSettled([legacy, call('GET', OBSERVATION_PATH(id), null, null, timeoutMs), call('GET', ACTIONS_PATH(id), null, null, timeoutMs)]);
  if (detail.status === 'rejected') throw detail.reason;
  if (obs.status === 'rejected') {
    const out = fromLegacyDetail(detail.value);
    const status = obs.reason?.status;
    out.degraded = [404, 405, 501].includes(status) ? '관측 API 없음 (옛 서버)' : `관측 API 실패: ${obs.reason?.message ?? '알 수 없음'}`;
    return out;
  }
  return fromObservation(obs.value, acts.status === 'fulfilled' ? acts.value : null, detail.value);
}

/** 행동 기록을 단계별로 묶기 (선택 · 시작 · 진행 · 완료 · 실패 · 취소), 시간순 */
export function actionsByPhase(actions = []) {
  const out = { selected: [], started: [], running: [], done: [], failed: [], cancelled: [] };
  for (const a of [...actions].sort((x, y) => String(y.at).localeCompare(String(x.at)))) (out[a.phase] ?? out.running).push(a);
  return out;
}
