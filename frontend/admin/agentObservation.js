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
//  터미널 1 의 공통 관측 API(GET /admin/agents/{id}/observation)가 develop 에 들어오면 그 응답을 fromObservation 으로 읽고,
//  아직 없으면(404 · 405) 지금 있는 /admin/agents/{id}/detail 을 fromLegacyDetail 로 같은 모양으로 바꾼다.
//  서버 DTO 를 화면에서 새로 정하지 않는다 — 계약이 확정되면 fromObservation 만 맞추면 된다.
//  민감 원문(채팅 원문 · 개인정보)은 이 모양에 넣지 않는다: 기억은 요약만, 길면 자른다.
// ============================================================

export const OBSERVATION_PATH = (id) => `/admin/agents/${id}/observation`;
/** 터미널 1 관측 API 가 develop 에 병합되면 true 로 바꾼다 (그 전에는 없는 주소를 매번 부르지 않는다) */
export const OBSERVATION_READY = false;
export const LEGACY_DETAIL_PATH = (id) => `/admin/agents/${id}/detail`;

const PHASE = { SELECTED: 'selected', STARTED: 'started', RUNNING: 'running', DONE: 'done', SUCCEEDED: 'done', FAILED: 'failed', CANCELLED: 'cancelled' };
export const PHASE_LABEL = { selected: '선택', started: '시작', running: '진행', done: '완료', failed: '실패', cancelled: '취소' };
const MEMORY_KIND = { episode: '겪은 일', relation: '관계', procedure: '방법', fact: '사실', preference: '취향', promise: '약속', chat: '대화' };
const TRUST = { ledger: '서버 원장', verified: '확인됨', said: '상대가 한 말', ai: 'AI 요약', rumor: '소문' };
const SUMMARY_MAX = 80;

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

/** 터미널 1 공통 관측 응답 → 같은 모양 (계약 확정 전: 필드 이름이 같으면 그대로, 없으면 비움) */
export function fromObservation(o) {
  if (!o) return null;
  const s = o.summary || {};
  const g = o.goals || {};
  return {
    source: 'observation',
    summary: { doing: clip(s.doing ?? s.currentAction ?? '쉬는 중'), why: clip(s.why ?? s.reasonSummary ?? ''), next: clip(s.next ?? s.nextAction ?? '') },
    goals: {
      long: g.long ?? g.longTerm?.title ?? null,
      current: g.current ?? g.activeGoal?.title ?? null,
      doneWhen: g.doneWhen ?? g.activeGoal?.doneWhen ?? null,
      progress: Number.isFinite(Number(g.progress ?? g.activeGoal?.progress)) ? Number(g.progress ?? g.activeGoal?.progress) : null,
      lastProgressAt: g.lastProgressAt ?? null,
      blocked: g.blocked ?? (g.blockers?.[0] ? { title: g.blockers[0].title ?? '', reason: clip(g.blockers[0].reason ?? g.blockers[0].code ?? '') } : null),
      steps: g.steps ?? [],
    },
    memories: (o.memories || []).map((m) => ({ kind: MEMORY_KIND[m.kind] || m.kind, summary: clip(m.summary ?? m.content), counterpart: m.counterpart ?? null,
      source: m.source ?? null, trust: TRUST[m.trust] || m.trust || null, lastUsedAt: m.lastUsedAt ?? null })),
    actions: (o.actions || []).map((a) => ({ at: a.at, activity: a.activity ?? a.actionKey, phase: phaseOf(a.phase ?? a.status), detail: clip(a.detail ?? a.failureCode ?? '') })),
    evidence: o.evidence || [],
  };
}

/** ready 이고 404 · 405 · 501 이면 아직 터미널 1 API 가 없는 것 → 예전 상세. 그 밖의 오류는 그대로 올린다 */
export async function loadObservation(call, id, { timeoutMs = 20_000, ready = OBSERVATION_READY } = {}) {
  if (ready) {
    try {
      return fromObservation(await call('GET', OBSERVATION_PATH(id), null, null, timeoutMs));
    } catch (e) {
      const status = e?.status ?? e?.response?.status;
      if (![404, 405, 501].includes(status)) throw e;
    }
  }
  return fromLegacyDetail(await call('GET', LEGACY_DETAIL_PATH(id), null, null, timeoutMs));
}

/** 행동 기록을 단계별로 묶기 (선택 · 시작 · 진행 · 완료 · 실패 · 취소), 시간순 */
export function actionsByPhase(actions = []) {
  const out = { selected: [], started: [], running: [], done: [], failed: [], cancelled: [] };
  for (const a of [...actions].sort((x, y) => String(y.at).localeCompare(String(x.at)))) (out[a.phase] ?? out.running).push(a);
  return out;
}
