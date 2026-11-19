// 낚시 기술 (3단계 대표 기술 1: 긴 행동 · 서버 대기 · 중간 채팅).
// ctx 는 Life (wander · api · sleep · rng · now · habits · phase · fish · onEvent · travelAndWait · pickFishSpot).
// 서버 규칙: 던지기 사이 3초 · 입질 뒤 3초가 지나야 낚기 인정 (FishingMarketService).
import { failureCodeOf } from '../telemetry.mjs';
import { SkillError, backoffMs, rateLimitDelayMs } from './skill.mjs';
import { retryAfterMsOf } from '../core/rate-gate.mjs';

const MIN_CAST_GAP_MS = 3200;
const MIN_REEL_MS = 3000;
const AVG_PRICE = 80;

const rand = (ctx, a, b) => a + (b - a) * ctx.rng();

/** Same appearance-only wire contract as the player client; never send inventory/reward data. */
/** 낚시 기다림 중 부름 확인 간격 (ms) */
export const CALL_CHECK_MS = 250;

export function fishingMessage(ctx) {
  return { t: 'fishing', phase: ctx.phase,
    ...(ctx.phase === 'caught' && ctx.catchLook ? { fish: ctx.catchLook } : {}) };
}

/** 서버가 예약해 준 자리 → 낚시 목표 (물 방향 · 물 종류는 가장 가까운 물가 자리에서) */
export function fishTargetOf(fishSpots, r) {
  const base = [...(fishSpots ?? [])].sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z))[0] ?? {};
  let dx = base.dx ?? 0, dz = base.dz ?? 1;
  if (Number.isFinite(r.faceX) && Number.isFinite(r.faceZ)) {
    const fx = r.faceX - r.x, fz = r.faceZ - r.z, d = Math.hypot(fx, fz);
    if (d > 1e-6) { dx = fx / d; dz = fz / d; }
  }
  return { ...base, x: r.x, z: r.z, dx, dz, spotId: r.spotId };
}

/** 자리 예약 (서버가 안 되면 예전처럼 가까운 물가 중 하나). 모두 차면 NOT_AVAILABLE → 스케줄러가 다른 일로 */
async function reserveFishing(ctx, exclude = []) {
  if (ctx.fixedFishSpot) return { ...ctx.fixedFishSpot }; // 시연 고정 낚시 주민: 늘 같은 자리 (예약 없음)
  if (!ctx.reserveSpot) return ctx.pickFishSpot();
  const r = await ctx.reserveSpot('fishing', { exclude });
  if (r?.reserved) return fishTargetOf(ctx.grid?.fishSpots ?? ctx.wander?.grid?.fishSpots, r);
  if (r && !r.offline) throw new SkillError('NOT_AVAILABLE', `낚시 자리 없음: ${r.reason ?? '모두 참'}`);
  return ctx.pickFishSpot();
}

export const fishingSkill = Object.freeze({
  id: 'fishing',
  maxAttempts: 6,   // 429 쿨다운은 흔하다 (예전처럼 잠깐 쉬고 계속)
  partialOk: true,  // 몇 마리라도 낚았으면 성공

  canStart(world) {
    if (!(world.fishSpots > 0)) return { ok: false, reason: '낚시 자리가 없음' };
    if (world.place && world.place !== 'world') return { ok: false, reason: '실내에서는 낚시 못 함' };
    return { ok: true };
  },
  estimatedCost() { return 0; },
  estimatedDuration(world) { const [a, b] = world.castsPerSession ?? [4, 10]; return ((a + b) / 2) * 14_000; },
  expectedOutcome(world) { const [a, b] = world.castsPerSession ?? [4, 10]; return { coins: Math.round(((a + b) / 2) * 0.8 * AVG_PRICE), items: 'fish' }; },

  /** 낚시터까지 간다 (spot 을 주면 이미 그 자리에 있는 것으로 보고 이동하지 않는다) */
  async start(ctx, { spot = null, castsLeft = null } = {}) {
    ctx.catchLook = null;
    const generation = ctx.fishingGeneration = (ctx.fishingGeneration ?? 0) + 1;
    let target = spot ?? await reserveFishing(ctx);
    if (!target) throw new SkillError('NOT_AVAILABLE', '낚시 자리 없음');
    if (!spot) {
      ctx.state = 'toFish';
      if (!(await ctx.travelAndWait(target, 'fishing'))) { ctx.state = 'free'; ctx.releaseSpot?.(); throw new SkillError('TRAVEL_FAILED', '낚시터 이동 실패'); }
      // 도착해 보니 누가 서 있다: 그 자리는 두고 한 번만 다른 자리로
      if (target.spotId && ctx.occupied?.(target)) {
        const taken = target.spotId;
        ctx.releaseSpot?.();
        ctx.log(`낚시: ${taken} 에 이미 사람이 있어 다른 자리로`);
        ctx.waiting = 'spot';
        try { target = await reserveFishing(ctx, [taken]); } finally { ctx.waiting = null; }
        if (!target || !(await ctx.travelAndWait(target, 'fishing'))) { ctx.state = 'free'; ctx.releaseSpot?.(); throw new SkillError('NOT_AVAILABLE', '빈 낚시 자리 없음'); }
      }
    }
    const w = ctx.wander;
    if (ctx.isPassenger?.() || w.carrier?.()) throw new SkillError('PRECONDITION_FAILED', '탑승 중에는 낚시할 수 없음');
    if (Math.hypot(w.x - target.x, w.z - target.z) > 1.5) throw new SkillError('TRAVEL_FAILED', '낚시 자리에 도착하지 못함');
    // spot 인자를 받는 재개 경로도 같은 하차 절차를 거친다.
    w.driving = false; w.carOff = true; w.running = false;
    w.path = null; w.destination = null; w.anim = null;
    ctx.phase = 'off';
    await ctx.syncPlace?.();
    if (ctx.stopped || ctx.fishingGeneration !== generation || ctx.isPassenger?.() || w.driving || w.carrier?.()) throw new SkillError('PRECONDITION_FAILED', '낚시 준비가 중단됨');
    ctx.state = 'fishing';
    w.yaw = Math.atan2(target.dx, target.dz); // 물 쪽을 봄
    w.anim = 'fish';
    ctx.phase = 'ready';
    ctx.shown?.('fish'); // 다른 화면에 낚시 자세 · 던지기 단계가 보인다
    await ctx.sleep(rand(ctx, 1500, 4000));
    if (ctx.stopped || ctx.fishingGeneration !== generation || ctx.isPassenger?.() || w.driving || w.carrier?.()) throw new SkillError('PRECONDITION_FAILED', 'Fishing preparation cancelled');
    const casts = castsLeft > 0 ? castsLeft : ctx.randInt(...ctx.habits.castsPerSession); // 중단됐던 낚시는 남은 만큼만
    return { generation, spot: target, casts, k: 0, caught: 0, earned: 0, retries: 0 };
  },

  /** 한 번 던지고 거둔다 */
  async observe(ctx, run) {
    const w = ctx.wander, spot = run.spot;
    const ensure = () => {
      if (ctx.stopped || (run.generation != null && run.generation !== ctx.fishingGeneration) || w.driving || ctx.isPassenger?.() || w.carrier?.())
        throw new SkillError('PRECONDITION_FAILED', '탑승 또는 취소로 낚시 중단');
      // 누가 불렀으면(대화 · 동행 · 63빌딩 초대) 던지기 도중이라도 바로 낚시를 거두고 간다 (입질 · 끌어올리기를 기다리지 않음)
      if (ctx.calledAway?.()) throw new SkillError('PREEMPTED', '부름을 받아 낚시 중단');
    };
    // 기다리는 동안에도 부름을 0.25초마다 확인한다 (입질까지 최대 10초를 다 기다리지 않게)
    const pause = async (ms) => {
      ensure();
      for (let left = ms; left > 0; left -= CALL_CHECK_MS) { await ctx.sleep(Math.min(CALL_CHECK_MS, left)); ensure(); }
    };
    ensure();
    ctx.catchLook = null;
    run.k++;
    const gap = ctx.lastCastAt + MIN_CAST_GAP_MS - ctx.now();
    if (gap > 0) await pause(gap);
    ctx.phase = 'charge'; await pause(rand(ctx, 700, 1600));
    ctx.phase = 'fly'; await pause(rand(ctx, 700, 1000));
    const d = rand(ctx, 7, 18); // 찌가 떨어진 자리 (브라우저: (2.2 + 힘 × 4) × 3)
    const bob = { x: +(w.x + spot.dx * d).toFixed(2), z: +(w.z + spot.dz * d).toFixed(2) };
    ctx.phase = 'wait';
    const castAt = ctx.now();
    ctx.lastCastAt = castAt;
    const c = await ctx.api('POST', '/api/v1/fishing/casts', { x: bob.x, z: bob.z, water: spot.water }, { idem: true });
    ensure();
    if (!c?.ok) {
      ctx.log(`낚시: 던지기 실패 ${c?.status} ${c?.json?.code ?? ''}`);
      ctx.phase = 'ready';
      throw new SkillError(failureCodeOf(c), `던지기 실패 ${c?.status ?? 'network'}`, { retryAfterMs: retryAfterMsOf(c) ?? 3500 });
    }
    const biteAt = castAt + (Number(c.json?.biteInMs) || 5000);
    await pause(Math.max(0, biteAt - ctx.now()));
    if (ctx.rng() < ctx.habits.missChance) { // 입질 놓침 → 찌 거둬들이기
      ctx.phase = 'bite'; await pause(rand(ctx, 600, 1200));
      ctx.phase = 'retrieve'; ctx.onEvent('missed'); await pause(rand(ctx, 1200, 2000));
      ctx.phase = 'ready'; await pause(rand(ctx, 1500, 4000));
      return;
    }
    ctx.phase = 'bite'; await pause(rand(ctx, 400, 900));
    ctx.phase = 'reel';
    await pause(Math.max(0, biteAt + MIN_REEL_MS + rand(ctx, 400, 2500) - ctx.now()));
    ctx.phase = 'claim';
    const r = await ctx.api('POST', `/api/v1/fishing/casts/${c.json.castId}/claim`, undefined, { idem: true });
    if (r?.ok) {
      ctx.fish++; run.caught++; run.earned += Number(r.json?.salePrice) || 0;
      ensure(); // 서버가 지급한 보상은 반영하되 취소된 낚시 자세는 되살리지 않는다.
      ctx.log(`낚시: ${r.json?.name ?? '물고기'} ${r.json?.lengthCm ?? '?'}cm (${r.json?.salePrice ?? '?'}냥짜리)`);
      const { speciesCode, shape, color, grade, lengthCm } = r.json ?? {};
      ctx.catchLook = { speciesCode, shape, color, grade, lengthCm };
      ctx.phase = 'caught'; ctx.onEvent('caught', { price: Number(r.json?.salePrice) || 0 });
      await pause(rand(ctx, 3000, 4500));
    } else {
      ensure();
      ctx.log(`낚시: 끌어올리기 실패 ${r?.status} ${r?.json?.code ?? ''}`);
      ctx.phase = 'retrieve'; await pause(1500);
    }
    ctx.catchLook = null;
    ctx.phase = 'ready'; await pause(rand(ctx, 1500, 5000));
  },

  isComplete(ctx, run) { return ctx.stopped || run.k >= run.casts; },

  cancel(ctx, run) {
    if (run?.generation != null && run.generation !== ctx.fishingGeneration) return;
    ctx.fishingGeneration = (ctx.fishingGeneration ?? 0) + 1;
    ctx.catchLook = null;
    ctx.phase = 'off';
    ctx.wander.anim = null;
    ctx.releaseSpot?.();
  },

  /** 429 는 잠깐 쉬고 같은 던지기를 다시 (던진 횟수에 넣지 않음) · 서버/네트워크 오류는 백오프 · 이동 실패는 다른 자리로 한 번 */
  recover(error, ctx, run) {
    if (error.code === 'RATE_LIMITED') { if (run) run.k--; return { retry: true, delayMs: rateLimitDelayMs(error, 3500) }; }
    if (['SERVER_ERROR', 'NETWORK', 'TIMEOUT'].includes(error.code)) {
      const attempt = run ? (run.retries = run.retries + 1) : 1;
      return { retry: true, delayMs: backoffMs(attempt) };
    }
    if (error.code === 'TRAVEL_FAILED' && !run) return { retry: true, delayMs: 1000 };
    return { retry: false };
  },

  result(ctx, run) {
    const caught = run?.caught ?? 0;
    if (run) ctx.log(`낚시 끝: ${caught}마리 (팔면 약 ${run.earned}냥) · 들고 있는 물고기 ${ctx.fish}마리`);
    const left = run ? run.casts - run.k : 0;
    if (!(left > 0)) ctx.releaseSpot?.(); // 끝났으면 자리 반납 (이어서 할 거면 lease 가 끝날 때까지 둔다)
    return { summary: `낚시로 ${caught}마리 잡음`, count: caught, ...(left > 0 ? { resume: { castsLeft: left } } : {}) };
  },
});
