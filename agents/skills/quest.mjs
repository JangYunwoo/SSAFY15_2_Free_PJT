// 퀘스트 기술 (3단계 대표 기술 3: 여러 체크포인트 · 장기 진행).
// ctx 는 Life (api · wander · travelAndWait · step · log). 시작 인자 plan = { runId, questCode, title, checkpoints:[{ code, position }] }
// 서버 원장이 진행을 판정한다: 체크포인트 도착 POST · 상세 GET · 보상 받기 POST (모두 멱등 키).
import { failureCodeOf } from '../telemetry.mjs';
import { SkillError, backoffMs, rateLimitDelayMs } from './skill.mjs';
import { retryAfterMsOf } from '../core/rate-gate.mjs';

export const questSkill = Object.freeze({
  id: 'quest',

  canStart(world) {
    if (!world.questPlan?.runId) return { ok: false, reason: '진행할 퀘스트가 없음' };
    if (!world.questPlan.checkpoints?.length) return { ok: false, reason: '남은 체크포인트가 없음' };
    return { ok: true };
  },
  estimatedCost() { return 0; },
  estimatedDuration(world) { return (world.questPlan?.checkpoints?.length ?? 1) * 3 * 60_000; },
  expectedOutcome(world) { return { coins: Number(world.questPlan?.rewardCoins) || 100 }; },

  start(ctx, { plan }) {
    if (!plan?.runId) throw new SkillError('INVALID_TARGET', '퀘스트 계획 없음');
    ctx.state = 'story';
    return { plan, i: 0, reached: 0, claimed: false, coins: 0, finished: false, retries: 0, failure: null };
  },

  /** 다음 체크포인트 하나 · 다 돌았으면 보상 받기 */
  async observe(ctx, run) {
    const { plan } = run;
    if (run.i < plan.checkpoints.length) {
      const checkpoint = plan.checkpoints[run.i];
      if (!checkpoint.position) throw new SkillError('INVALID_TARGET', `${checkpoint.code} 위치 없음`);
      if (!(await ctx.travelAndWait(checkpoint.position, `quest:${checkpoint.code}`))) throw new SkillError('TRAVEL_FAILED', `${checkpoint.code} 이동 실패`);
      const result = await ctx.api('POST', `/api/v1/quest-runs/${plan.runId}/checkpoints/${encodeURIComponent(checkpoint.code)}`,
        { x: ctx.wander.x, z: ctx.wander.z }, { idem: true });
      // 409: 이미 도착 처리됨 (재시작 · 재전송) → 도착한 것으로 본다
      if (!result?.ok && result?.status !== 409) throw new SkillError(failureCodeOf(result), `${checkpoint.code} 도착 실패`, { retryAfterMs: retryAfterMsOf(result) });
      run.i++; run.reached++;
      return;
    }
    const detail = await ctx.api('GET', `/api/v1/me/quest-runs/${plan.runId}`).catch(() => null);
    if (detail?.json?.status === 'READY_TO_CLAIM') {
      const claimed = await ctx.api('POST', `/api/v1/quest-runs/${plan.runId}/claim`, undefined, { idem: true });
      if (claimed?.ok) { run.coins = Number(claimed.json?.grantedCoins) || 0; run.claimed = true; }
      else if (claimed?.status !== 409) throw new SkillError(failureCodeOf(claimed), '보상 받기 실패', { retryAfterMs: retryAfterMsOf(claimed) });
    }
    run.finished = true;
  },

  isComplete(ctx, run) { return run.finished; },
  cancel(ctx) { ctx.state = 'free'; },

  /** 이동 실패는 한 번 다시, 서버 · 네트워크 오류는 백오프. 그 밖(위치 없음 · 조건 바뀜)은 멈추고 다음 확인 때 다시 계획 */
  recover(error, ctx, run) {
    if (!run) return { retry: false };
    // 429 는 서버가 준 대기시간보다 일찍 다시 보내지 않는다 (1 · 2 · 4초 재시도가 같은 분 안에 쓰기 제한을 다시 두드렸다)
    if (['SERVER_ERROR', 'NETWORK', 'TIMEOUT', 'RATE_LIMITED'].includes(error.code)) {
      const delayMs = backoffMs((run.retries = run.retries + 1));
      return { retry: true, delayMs: error.code === 'RATE_LIMITED' ? rateLimitDelayMs(error, delayMs) : delayMs };
    }
    if (error.code === 'TRAVEL_FAILED' && run.retries < 1) { run.retries++; return { retry: true, delayMs: 2000 }; }
    run.failure = error.code;
    return { retry: false };
  },

  result(ctx, run) {
    const plan = run?.plan ?? {};
    const total = plan.checkpoints?.length ?? 0;
    return { summary: `${plan.title ?? plan.questCode ?? '퀘스트'} ${run?.reached ?? 0}/${total}곳 진행${run?.coins ? ` · ${run.coins}냥` : ''}`,
      count: run?.reached ?? 0, coins: run?.coins ?? 0 };
  },
});
