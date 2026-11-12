// ============================================================
//  세 시민 Planner 호출 관리 (docs/agents/ai-citizen-three-citizens-operations.md)
//
//  한 실행기(runner) 안 여러 AI 시민(신일 · 세연 · 진우)이 로컬 qwen3:8b 한 대를 나눠 쓴다.
//  서버 Planner 관문(AgentAiGate Planner 인스턴스: 동시 1 · LOW 는 기다리지 않음 · 분당 상한 · 장애 차단)은 그대로 두고,
//  실행기 쪽에서 판단 차례를 정한다:
//   - 전체 동시 판단 maxConcurrent (기본 1) — 판단 하나 = 최신 스냅샷 읽기 → 모델 → 검증 (실행 전 precheck 이전까지)
//   - 시민마다 진행 중 1 · 대기 1 (최신 요청만): 같은 시민의 새 요청이 오면 예전 대기 요청은 SUPERSEDED 로 끝난다
//   - 대기 maxWaitMs 넘으면 EXPIRED (오래된 요청을 쌓지 않고 규칙 행동으로)
//   - 공정: 가장 오래 기다린 시민 먼저 (FIFO — 한 시민이 계속 다시 와도 다른 시민 뒤에 선다)
//   - 예산: 시민별 최소 간격 · 시민별 시간당 · 전체 시간당 (넘으면 BUDGET_* 로 바로 거절 — 대기열에 넣지 않음)
//  차례가 와야 스냅샷을 읽으므로, 기다리는 동안의 낡은 상태로 판단하지 않는다.
//  이 모듈은 모델 · 게임 API 를 부르지 않는다 (차례 · 예산만). 연결 끊김 · 늦은 답은 시민마다의 ModelLink 가 그대로 맡는다.
// ============================================================

export const PLAN_SLOT_CODES = Object.freeze(['SUPERSEDED', 'EXPIRED', 'BUDGET_INTERVAL', 'BUDGET_CITIZEN_HOURLY', 'BUDGET_TOTAL_HOURLY', 'SCHEDULER_CLOSED']);

/** 기본값과 근거 (문서 6절): 서버 Planner 관문 동시 1 · 시민마다 분당 6 · 전체 분당 30 · Planner 시간 제한 15초(relay) / 20초(Shadow) */
export const PLAN_DEFAULTS = Object.freeze({
  maxConcurrent: 1,
  maxWaitMs: 45_000,             // 대기 만료: 세 시민 격리 실측 판단 한 번 4~20초(처음 로딩 19.5초) → 앞 판단 둘을 기다릴 만큼. 20초로는 세 번째가 만료됐다
  minIntervalMs: 30_000,         // 시민별 최소 간격: 판단 경계는 보통 몇 분 — 짧은 실패 반복만 막는다
  perCitizenHourly: 60,          // 서버 시민 분당 6 보다 훨씬 아래 (판단 1번 = 모델 1~2번)
  totalHourly: 150,              // 세 시민 × 60 보다 조금 아래 · 서버 전체 분당 30 보다 훨씬 아래
});

export function planSchedulerConfigOf(env = {}) {
  const pos = (v, d) => (Number(v) > 0 ? Number(v) : d);
  return {
    maxConcurrent: Math.max(1, Math.min(4, pos(env.AI_CITIZEN_PLAN_CONCURRENCY, PLAN_DEFAULTS.maxConcurrent))),
    maxWaitMs: pos(env.AI_CITIZEN_PLAN_WAIT_MS, PLAN_DEFAULTS.maxWaitMs),
    minIntervalMs: pos(env.AI_CITIZEN_PLAN_MIN_INTERVAL_MS, PLAN_DEFAULTS.minIntervalMs),
    perCitizenHourly: pos(env.AI_CITIZEN_PLAN_CITIZEN_HOURLY, PLAN_DEFAULTS.perCitizenHourly),
    totalHourly: pos(env.AI_CITIZEN_PLAN_TOTAL_HOURLY, PLAN_DEFAULTS.totalHourly),
  };
}

const HOUR = 60 * 60_000;

export class PlanScheduler {
  constructor(config = {}, { now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    Object.assign(this, { ...PLAN_DEFAULTS, ...config, now, setTimer, clearTimer });
    this.active = new Set();      // 진행 중 시민
    this.waiting = [];            // [{ citizen, enqueuedAt, resolve, timer }] 들어온 순서
    this.lastGrant = new Map();   // 시민 → 마지막 차례 시각
    this.hourly = new Map();      // 시민 → [차례 시각…] (1시간 안)
    this.total = [];
    this.stats = { granted: 0, superseded: 0, expired: 0, budget: 0, maxActive: 0 };
  }

  prune(list) { const cut = this.now() - HOUR; while (list.length && list[0] <= cut) list.shift(); return list; }

  /** 예산 확인 (차례를 줄 때 · 들어올 때). 넘으면 코드 */
  budgetCode(citizen) {
    const last = this.lastGrant.get(citizen);
    if (last != null && this.now() - last < this.minIntervalMs) return 'BUDGET_INTERVAL';
    if (this.prune(this.hourly.get(citizen) ?? []).length >= this.perCitizenHourly) return 'BUDGET_CITIZEN_HOURLY';
    if (this.prune(this.total).length >= this.totalHourly) return 'BUDGET_TOTAL_HOURLY';
    return null;
  }

  /**
   * 판단 차례를 받는다. { ok: true, release } 또는 { ok: false, code }.
   * 같은 시민이 이미 진행 중이면 그 판단이 끝날 때까지 이 요청이 그 시민의 "최신 대기" 가 된다 (예전 대기는 SUPERSEDED).
   */
  acquire(citizen) {
    const key = String(citizen ?? '');
    const over = this.budgetCode(key);
    if (over) { this.stats.budget++; return Promise.resolve({ ok: false, code: over }); }
    // 같은 시민의 예전 대기 요청은 버린다 (최신 요청만)
    for (const w of this.waiting.filter((x) => x.citizen === key)) this.drop(w, 'SUPERSEDED');
    return new Promise((resolve) => {
      const w = { citizen: key, enqueuedAt: this.now(), resolve, timer: null };
      w.timer = this.setTimer(() => this.drop(w, 'EXPIRED'), this.maxWaitMs);
      this.waiting.push(w);
      this.pump();
    });
  }

  drop(w, code) {
    const i = this.waiting.indexOf(w);
    if (i < 0) return;
    this.waiting.splice(i, 1);
    this.clearTimer(w.timer);
    if (code === 'SUPERSEDED') this.stats.superseded++; else if (code === 'EXPIRED') this.stats.expired++;
    w.resolve({ ok: false, code });
  }

  /** 빈자리가 있으면 가장 오래 기다린 (진행 중이 아닌) 시민에게 차례 */
  pump() {
    while (this.active.size < this.maxConcurrent) {
      const i = this.waiting.findIndex((w) => !this.active.has(w.citizen));
      if (i < 0) return;
      const [w] = this.waiting.splice(i, 1);
      this.clearTimer(w.timer);
      const over = this.budgetCode(w.citizen); // 기다리는 동안 예산이 찼을 수 있다
      if (over) { this.stats.budget++; w.resolve({ ok: false, code: over }); continue; }
      this.active.add(w.citizen);
      this.stats.maxActive = Math.max(this.stats.maxActive, this.active.size);
      const at = this.now();
      this.lastGrant.set(w.citizen, at);
      this.hourly.set(w.citizen, [...this.prune(this.hourly.get(w.citizen) ?? []), at]);
      this.total.push(at);
      this.stats.granted++;
      let released = false;
      w.resolve({ ok: true, waitedMs: at - w.enqueuedAt, release: () => {
        if (released) return;
        released = true;
        this.active.delete(w.citizen);
        this.pump();
      } });
    }
  }

  snapshot() {
    return { active: [...this.active], waiting: this.waiting.map((w) => w.citizen), ...this.stats };
  }
}

/** 실행기 안 공용 하나 (시민 컨트롤러들이 같이 쓴다). 시험은 새것을 직접 만든다 */
let shared = null;
export function sharedPlanScheduler(env = {}) {
  if (!shared) shared = new PlanScheduler(planSchedulerConfigOf(env));
  return shared;
}
export function resetSharedPlanScheduler() { shared = null; }
