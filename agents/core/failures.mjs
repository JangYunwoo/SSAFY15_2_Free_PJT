// ============================================================
//  실패 분류와 복구 정책 (failure-v1, docs/agents/core-contract.md "실패 분류")
//
//  서버 AgentFailures.java 와 같은 표다. agents/test/core.test.mjs 가 두 표가 같은지 Java 원본을 읽어 검사한다.
//  알 수 없는 코드는 UNCLASSIFIED — 숨기지 않고 관리자 화면에 보인다.
//  취소(관리자 중지 · 출퇴근 · 서버 종료 · 끼어들기 · 재시작 · 재계획)는 실패가 아니다.
// ============================================================

export const FAILURE_VERSION = 'failure-v1';
export const REPLAN_STREAK = 3;
export const ATTENTION_STREAK = 5;

export const CANCEL_REASONS = Object.freeze(new Set(['ADMIN_STOP', 'DUTY_SHIFT', 'SHUTDOWN', 'RESTARTED', 'PREEMPTED', 'REPLANNED',
  'CANCELLED', 'STOPPED', 'LEASE_LOST']));

export const TABLE = Object.freeze({
  TRANSIENT_NETWORK: ['NETWORK', 'TIMEOUT', 'SERVER_ERROR', 'EXCEPTION', 'INCOMPLETE', 'NO_RESULT', 'TRANSIENT_NETWORK'],
  RATE_LIMITED: ['RATE_LIMITED', 'TOO_MANY_REQUESTS'],
  STALE_WORLD_STATE: ['CONFLICT', 'STALE_WORLD_STATE', 'STALE_STATE', 'STALE_LEASE', 'VERSION_CONFLICT'],
  INSUFFICIENT_FUNDS: ['INSUFFICIENT_COIN', 'INSUFFICIENT_FUNDS', 'NOT_ENOUGH_COIN', 'INSUFFICIENT_BALANCE'],
  CONTENT_LOCKED: ['CONTENT_LOCKED', 'LICENSE_REQUIRED', 'NOT_UNLOCKED', 'PREREQUISITE'],
  PATH_NOT_FOUND: ['TRAVEL_FAILED', 'PATH_NOT_FOUND', 'INVALID_TARGET', 'NO_PATH', 'UNREACHABLE'],
  VENUE_FULL: ['VENUE_FULL', 'ROOM_FULL', 'FULL', 'NO_SEAT', 'CAPACITY'],
  AI_UNAVAILABLE: ['AI_UNAVAILABLE', 'AI_OFFLINE', 'AI_TIMEOUT', 'RELAY_OFFLINE'],
  PERMANENT_INVALID: ['PERMANENT_INVALID', 'PRECONDITION_FAILED', 'NOT_AVAILABLE', 'MISSING_ITEM', 'ALREADY_OWNED', 'ALREADY_DONE',
    'INVALID_REQUEST', 'FORBIDDEN', 'NOT_FOUND'],
});

const EXACT = new Map(Object.entries(TABLE).flatMap(([cls, codes]) => codes.map((c) => [c, cls])));

export function isCancelReason(code) {
  return !!code && CANCEL_REASONS.has(String(code).toUpperCase());
}

/** 실패 코드 → 실패 종류 (서버와 같은 순서: 정확한 표 → 포함 · 접두 규칙) */
export function classify(code) {
  if (!code) return 'UNCLASSIFIED';
  const c = String(code).toUpperCase();
  if (EXACT.has(c)) return EXACT.get(c);
  if (c.includes('INSUFFICIENT') || c.includes('NOT_ENOUGH')) return 'INSUFFICIENT_FUNDS';
  if (c.includes('LOCKED')) return 'CONTENT_LOCKED';
  if (c.endsWith('_FULL')) return 'VENUE_FULL';
  if (c.startsWith('INVALID_') || c.startsWith('ALREADY_')) return 'PERMANENT_INVALID';
  return 'UNCLASSIFIED';
}

/** 복구: RETRY | REPLAN | FALLBACK | ABANDON. streak = 같은 활동 · 같은 실패 종류 연속 횟수(이번 포함) */
export function recover(failureClass, streak = 1) {
  if (failureClass === 'PERMANENT_INVALID') return 'ABANDON';
  if (streak >= REPLAN_STREAK) return 'REPLAN';
  if (failureClass === 'TRANSIENT_NETWORK' || failureClass === 'RATE_LIMITED') return 'RETRY';
  if (['PATH_NOT_FOUND', 'VENUE_FULL', 'AI_UNAVAILABLE'].includes(failureClass)) return 'FALLBACK';
  return 'REPLAN';
}

export function needsAttention(streak) { return streak >= ATTENTION_STREAK; }

/** 활동별 같은 실패 종류 연속 횟수 (성공이면 끊김, 취소는 세지 않음) */
export class FailureStreaks {
  constructor() { this.byActivity = new Map(); }

  record(activity, ok, failureCode = null) {
    if (ok) { this.byActivity.delete(activity); return 0; }
    if (isCancelReason(failureCode)) return this.byActivity.get(activity)?.n ?? 0;
    const cls = classify(failureCode);
    const prev = this.byActivity.get(activity);
    const next = prev && prev.cls === cls ? { cls, n: prev.n + 1 } : { cls, n: 1 };
    this.byActivity.set(activity, next);
    return next.n;
  }

  get(activity) { return this.byActivity.get(activity)?.n ?? 0; }
}
