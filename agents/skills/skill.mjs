// ============================================================
//  행동 기술 공통 계약 (로드맵 3단계, docs/designs/agent-skills.md)
//
//  낚시 · 미니게임 · 퀘스트 같은 콘텐츠를 개별 조건문이 아니라 같은 모양의 기술로 다룬다.
//
//    id
//    canStart(world)            → { ok, reason? }      시작해도 되는지 (돈 · 장소 · 잠김 · 쿨다운)
//    estimatedCost(world)       → 냥                   시작에 드는 돈
//    estimatedDuration(world)   → ms                   대략 걸리는 시간
//    expectedOutcome(world)     → { coins, items? }    기대 결과
//    start(ctx)                 → run                  이동 · 입장 · 티켓. 실행 상태 객체를 돌려준다
//    observe(ctx, run)          → void                 한 걸음 진행 (한 번 던지기 · 체크포인트 하나 · 몇 초 플레이)
//    isComplete(ctx, run)       → boolean
//    cancel(ctx, run)           → void                 자세 · 단계 정리 (실패 · 중단 때도 늘 부른다)
//    recover(error, ctx, run)   → { retry, delayMs?, restart? }   실패 하나를 어떻게 넘길지
//    result(ctx, run)           → { ok?, failure?, summary, coins, count }
//
//  runSkill 이 시작 → 관찰 반복 → 완료/시간초과/중단 → 정리 순서를 지키고, 실패는 recover 에게 물어 다시 하거나 끝낸다.
// ============================================================

export const SKILL_METHODS = Object.freeze(['canStart', 'estimatedCost', 'estimatedDuration', 'expectedOutcome',
  'start', 'observe', 'isComplete', 'cancel', 'recover', 'result']);

/** 기술 실패. code 는 평가기 실패 코드 (TRAVEL_FAILED · RATE_LIMITED · SERVER_ERROR …) */
export class SkillError extends Error {
  constructor(code, message = code, { retryAfterMs = null } = {}) {
    super(message);
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export function assertSkill(skill) {
  if (!skill || typeof skill.id !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(skill.id)) throw new Error('skill.id 가 필요합니다');
  const missing = SKILL_METHODS.filter((m) => typeof skill[m] !== 'function');
  if (missing.length) throw new Error(`${skill.id}: 계약 메서드 없음 ${missing.join(', ')}`);
  return skill;
}

/** 기술의 계획 정보 (고르기 · 평가 · 6단계 목표 계산에 쓴다) */
export function describe(skill, world) {
  const can = normalizeCan(skill.canStart(world));
  return {
    id: skill.id, can: can.ok, reason: can.reason ?? null,
    cost: Number(skill.estimatedCost(world)) || 0,
    durationMs: Number(skill.estimatedDuration(world)) || 0,
    outcome: skill.expectedOutcome(world) ?? {},
  };
}

function normalizeCan(v) { return typeof v === 'boolean' ? { ok: v } : { ok: !!v?.ok, reason: v?.reason }; }

/**
 * 기술 하나를 끝까지 실행한다.
 * opts: { world, maxAttempts=3, timeoutMs, now, sleep, stopped, onProgress, onRetry }
 * 돌려주는 값: 기술의 result + { attempts }. 시작 조건이 안 맞으면 PRECONDITION_FAILED, 시간 초과는 TIMEOUT, 중단은 cancelled.
 */
export async function runSkill(skill, ctx, opts = {}) {
  const { world = {}, startArgs = {}, maxAttempts = skill.maxAttempts ?? 3, timeoutMs = 60 * 60_000, now = () => Date.now(),
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)), stopped = () => false, onProgress = () => {}, onRetry = () => {} } = opts;
  const can = normalizeCan(skill.canStart(world));
  if (!can.ok) return { ok: false, failure: 'PRECONDITION_FAILED', summary: `${skill.id} 시작 조건 안 맞음: ${can.reason ?? '?'}`, count: 0, attempts: 0 };
  const deadline = now() + timeoutMs;
  let attempts = 1, run = null;
  try {
    // 시작: 실패하면 recover 가 허락하는 만큼 다시 (다른 자리 · 잠깐 뒤)
    for (;;) {
      try { run = await skill.start(ctx, startArgs); break; } catch (error) {
        if (now() >= deadline) return { ok: false, failure: 'TIMEOUT', summary: `${skill.id} 시작하다 시간 초과`, count: 0, attempts };
        const plan = await askRecover(skill, error, ctx, null);
        if (!plan.retry || attempts >= maxAttempts || stopped()) return failed(skill, error, attempts);
        attempts++; onRetry(error); if (plan.delayMs) await sleep(plan.delayMs);
      }
    }
    onProgress();
    while (!skill.isComplete(ctx, run)) {
      if (stopped()) {
        if (now() >= deadline) return { ...(await skill.result(ctx, run)), ok: false, failure: 'TIMEOUT', attempts };
        return { ...(await skill.result(ctx, run)), cancelled: 'PREEMPTED', attempts };
      }
      if (now() >= deadline) return { ...(await skill.result(ctx, run)), ok: false, failure: 'TIMEOUT', attempts };
      try {
        await skill.observe(ctx, run);
        onProgress();
      } catch (error) {
        // 기술이 스스로 멈춘 중단(부름 등)은 실패가 아니라 끼어든 일에 자리를 내준 것 (위 stopped 와 같은 결과)
        if (error?.code === 'PREEMPTED') return { ...(await skill.result(ctx, run)), cancelled: 'PREEMPTED', attempts };
        const plan = await askRecover(skill, error, ctx, run);
        if (!plan.retry || attempts >= maxAttempts) {
          const partial = await skill.result(ctx, run);
          // 낚시처럼 조금이라도 해낸 것이 결과인 기술(partialOk)은 성공으로 끝낸다
          return skill.partialOk && partial.count > 0 ? { ...partial, attempts } : { ...partial, ...failed(skill, error, attempts), summary: partial.summary };
        }
        attempts++; onRetry(error);
        if (plan.delayMs) await sleep(plan.delayMs);
        if (plan.restart) run = await skill.start(ctx, startArgs);
      }
    }
    return { ...(await skill.result(ctx, run)), attempts };
  } finally {
    try { await skill.cancel(ctx, run); } catch { /* 정리 실패가 결과를 바꾸지 않는다 */ }
  }
}

async function askRecover(skill, error, ctx, run) {
  try { return (await skill.recover(error, ctx, run)) ?? { retry: false }; } catch { return { retry: false }; }
}

function failed(skill, error, attempts) {
  const code = error instanceof SkillError ? error.code : 'EXCEPTION';
  return { ok: false, failure: code, summary: `${skill.id} 실패: ${error.message}`.slice(0, 200), count: 0, attempts };
}

/** 429 를 다시 해 볼 때 기다릴 ms: 통신층이 알려 준 대기시간(서버 Retry-After · 보류 남은 시간)보다 짧지 않게 */
export function rateLimitDelayMs(error, fallbackMs) {
  const server = Number(error?.retryAfterMs);
  return Number.isFinite(server) && server > 0 ? Math.max(server, fallbackMs) : fallbackMs;
}

/** 공통 복구 규칙: 429 는 서버가 준 시간만큼, 서버 · 네트워크 오류는 지수 백오프로 다시, 그 밖은 포기 */
export function defaultRecover(error, attempt = 1) {
  const code = error?.code;
  if (code === 'RATE_LIMITED') return { retry: true, delayMs: rateLimitDelayMs(error, 3500) };
  if (['SERVER_ERROR', 'NETWORK', 'TIMEOUT'].includes(code)) return { retry: true, delayMs: backoffMs(attempt) };
  return { retry: false };
}

/** 지수 백오프 (1초 → 2초 → 4초 … 최대 60초) */
export function backoffMs(attempt, baseMs = 1000, maxMs = 60_000) {
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
}
