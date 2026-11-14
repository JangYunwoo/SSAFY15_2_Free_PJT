// ============================================================
//  행동 스케줄러와 자기 복구 (로드맵 4단계, docs/designs/agent-scheduler.md)
//
//  고정 계획만 따르지 않고, 갑자기 생긴 일을 우선순위로 끼워 넣는다.
//    1 SAFETY   서버 안전 · 접속 복구 · 멈춤 풀기
//    2 EVENT    즉시 처리해야 하는 게임 이벤트 · 관리자 지시
//    3 PROMISE  유저 · 에이전트와 진행 중인 약속 (같이 놀기)
//    4 GOAL     퀘스트 · 장기 목표
//    5 DAILY    일상 활동 (낚시 · 농사 · 미니게임 · 팔기)
//    6 FREE     자유 행동 (산책)
//
//  Agenda        할 일 줄. 멱등 키로 같은 일을 두 번 받지 않고, 실패는 지수 백오프로 다시 넣고,
//                여러 번 실패하면 대체 기술로 바꾼다. 중단된 일은 재개 지점과 함께 다시 줄 선다. 재시작 때 되살린다.
//  ResourceLocks 같은 자원(몸 · 지갑)을 쓰는 일이 겹치지 않게 한다 (생활 루프와 큰 결정 루프가 동시에 돈을 쓰지 않음).
// ============================================================
import { backoffMs } from './skills/skill.mjs';
import { ATTENTION_STREAK, FailureStreaks, classify, recover } from './core/failures.mjs';

export const PRIORITY = Object.freeze({ SAFETY: 1, EVENT: 2, PROMISE: 3, GOAL: 4, DAILY: 5, FREE: 6 });

/** 여러 번 실패한 일 대신 할 일 (없으면 포기하고 다음 선택에 맡긴다) */
export const FALLBACK = Object.freeze({
  farming: 'fishing', minigame: 'explore', fishing: 'explore', story: 'explore', together: 'explore',
});

/** 시간 제한 (넘으면 TIMEOUT) */
export const TIMEOUT_MS = Object.freeze({
  fishing: 30 * 60_000, minigame: 20 * 60_000, story: 60 * 60_000, together: 30 * 60_000, place: 30 * 60_000,
  explore: 20 * 60_000, sell: 30 * 60_000, shopping: 25 * 60_000, battle: 30 * 60_000, home_buy: 40 * 60_000, home_life: 25 * 60_000, casino: 40 * 60_000, casino_fund: 60 * 60_000, farming: 30 * 60_000, unstick: 10 * 60_000, story_obj: 45 * 60_000,
});

/** 중간에 다른 일에 자리를 내줄 수 있는 일 (미니게임은 티켓을 버리게 되고, 팔기 · 농사는 서버 거래 중이라 끊지 않는다) */
export const INTERRUPTIBLE = Object.freeze(new Set(['fishing', 'explore', 'story', 'together', 'place']));

/** 다시 해 볼 만한 실패 */
export const RETRYABLE = Object.freeze(new Set(['TRAVEL_FAILED', 'SERVER_ERROR', 'NETWORK', 'TIMEOUT', 'RATE_LIMITED', 'EXCEPTION', 'INCOMPLETE']));

/** 돈을 버는 일 (돈 부족으로 막힌 일 대신 넣는다) */
export const EARNING = Object.freeze(new Set(['fishing', 'farming', 'sell', 'casino_fund']));

const KEY_TTL_MS = 2 * 60 * 60_000;
const RETRY_BASE_MS = 30_000;

export class Agenda {
  constructor({ now = () => Date.now(), keyTtlMs = KEY_TTL_MS, retryBaseMs = RETRY_BASE_MS, log = () => {} } = {}) {
    Object.assign(this, { now, keyTtlMs, retryBaseMs, log });
    this.queue = [];
    this.seen = new Map(); // 멱등 키 → 마지막으로 받은 시각
    this.seq = 0;
    this.streaks = new FailureStreaks(); // 같은 활동 · 같은 실패 종류 연속 횟수 (failure-v1)
    this.attention = new Map(); // 활동 → { failureClass, times } — 5번 이상 같은 원인 (관리자 주의)
  }

  /** 할 일 넣기. 같은 키가 줄에 있거나 최근에 받았으면 false (같은 명령이 두 번 와도 한 번) */
  submit(spec) {
    if (!spec?.kind) return false;
    const now = this.now();
    this.forget(now);
    const key = spec.key ?? null;
    if (key && (this.seen.has(key) || this.queue.some((t) => t.key === key))) return false;
    const task = {
      kind: spec.kind, priority: spec.priority ?? PRIORITY.DAILY, args: spec.args ?? {}, key,
      source: spec.source ?? 'rule', attempts: spec.attempts ?? 0, notBefore: spec.notBefore ?? 0,
      interruptible: spec.interruptible ?? INTERRUPTIBLE.has(spec.kind), resources: spec.resources ?? ['body'],
      maxAttempts: spec.maxAttempts ?? 3, timeoutMs: spec.timeoutMs ?? TIMEOUT_MS[spec.kind] ?? 30 * 60_000,
      decisionId: spec.decisionId ?? null, why: spec.why ?? null, recoveredFrom: spec.recoveredFrom ?? null, seq: ++this.seq,
    };
    if (key) this.seen.set(key, now);
    this.queue.push(task);
    return true;
  }

  forget(now = this.now()) {
    for (const [key, at] of this.seen) if (now - at > this.keyTtlMs) this.seen.delete(key);
  }

  has(kind) { return this.queue.some((t) => t.kind === kind); }
  peek(kind) { return this.queue.find((t) => t.kind === kind) ?? null; }
  get size() { return this.queue.length; }

  ready(now = this.now()) {
    return this.queue.filter((t) => t.notBefore <= now).sort((a, b) => a.priority - b.priority || a.seq - b.seq);
  }

  /** 지금 할 수 있는 가장 급한 일 하나를 꺼낸다 */
  take(now = this.now()) {
    const [task] = this.ready(now);
    if (!task) return null;
    this.queue.splice(this.queue.indexOf(task), 1);
    return task;
  }

  /** 지금 하는 일보다 급한 일이 줄에 있으면 true (하는 일이 중단 가능할 때만) */
  shouldPreempt(current, now = this.now()) {
    if (!current?.interruptible) return false;
    return this.ready(now).some((t) => t.priority < current.priority);
  }

  /**
   * 중단된 일을 재개 지점과 함께 다시 줄 세운다 (시도 횟수는 그대로).
   * notBefore 를 주면 그때부터 (AI 실험 중 지갑 보류). 안 주면 예전처럼 바로 (기존 호출 동작 그대로)
   */
  requeue(task, resume = null, { notBefore = 0 } = {}) {
    this.queue.push({ ...task, args: resume ? { ...task.args, resume } : task.args, seq: ++this.seq, notBefore });
  }

  /**
   * 일 하나가 끝났다. 실패면 실패 종류(core/failures.mjs)로 정한다:
   *  - 영구 오류(PERMANENT_INVALID): 바로 포기
   *  - 다시 해 볼 만하고 같은 원인이 3번 미만 · 횟수가 남았으면 지수 백오프 뒤 같은 일 다시 (같은 멱등 키)
   *  - 돈 부족: 돈 버는 일로 재계획 ('replan'). 그 밖에는 대체 기술, 없으면 포기
   * 다시 · 대체 · 재계획한 일은 recoveredFrom 으로 실패한 실행과 잇는다 (실패를 성공으로 덮지 않음).
   * 돌려주는 값: 'done' | 'retry' | 'fallback' | 'replan' | 'gave_up'
   */
  complete(task, ok, failure = null, { actionKey = null } = {}) {
    if (ok) { this.streaks.record(task.kind, true); this.attention.delete(task.kind); return 'done'; }
    const failureClass = classify(failure);
    const streak = this.streaks.record(task.kind, false, failure);
    const plan = recover(failureClass, streak);
    if (streak >= ATTENTION_STREAK) {
      this.attention.set(task.kind, { failureClass, times: streak });
      this.log(`${task.kind}: 같은 원인(${failureClass}) ${streak}번 — 관리자 주의 목록 (생활은 계속)`);
    }
    const recoveredFrom = actionKey ?? null;
    if (plan === 'ABANDON') return 'gave_up';
    const attempts = task.attempts + 1;
    if (plan !== 'REPLAN' && RETRYABLE.has(failure) && attempts < task.maxAttempts) {
      this.queue.push({ ...task, attempts, recoveredFrom, notBefore: this.now() + backoffMs(attempts, this.retryBaseMs, 30 * 60_000), seq: ++this.seq });
      return 'retry';
    }
    if (failureClass === 'INSUFFICIENT_FUNDS' && !EARNING.has(task.kind) && !this.has('fishing')) {
      this.submit({ kind: 'fishing', priority: task.priority, source: 'recovery', recoveredFrom, why: `${task.kind} 할 돈 마련 (수입 확보)` });
      return 'replan';
    }
    const fallback = FALLBACK[task.kind];
    if (fallback && !this.has(fallback)) {
      this.submit({ kind: fallback, priority: task.priority, source: 'recovery', recoveredFrom, why: `${task.kind} 대신 (${failure ?? '실패'})` });
      return 'fallback';
    }
    return 'gave_up';
  }

  /** 재시작 복원용: 줄에 남은 일 (함수 없이 값만) */
  snapshot() {
    return this.queue.map(({ kind, priority, args, key, source, attempts, notBefore, maxAttempts, recoveredFrom }) =>
      ({ kind, priority, args, key, source, attempts, notBefore, maxAttempts, recoveredFrom: recoveredFrom ?? null }));
  }

  restore(list = []) {
    for (const spec of Array.isArray(list) ? list : []) {
      if (typeof spec?.kind === 'string') this.queue.push({ ...spec, interruptible: INTERRUPTIBLE.has(spec.kind), resources: ['body'],
        timeoutMs: TIMEOUT_MS[spec.kind] ?? 30 * 60_000, seq: ++this.seq });
      if (spec?.key) this.seen.set(spec.key, this.now());
    }
  }
}

/** 같은 자원을 쓰는 일이 겹치지 않게 (몸 · 지갑) */
export class ResourceLocks {
  constructor() { this.held = new Map(); }
  acquire(name, owner) {
    const cur = this.held.get(name);
    if (cur && cur !== owner) return false;
    this.held.set(name, owner);
    return true;
  }
  acquireAll(names, owner) {
    if (names.some((n) => { const cur = this.held.get(n); return cur && cur !== owner; })) return false;
    for (const n of names) this.held.set(n, owner);
    return true;
  }
  release(name, owner) { if (this.held.get(name) === owner) this.held.delete(name); }
  releaseAll(owner) { for (const [n, o] of this.held) if (o === owner) this.held.delete(n); }
  holder(name) { return this.held.get(name) ?? null; }
}
