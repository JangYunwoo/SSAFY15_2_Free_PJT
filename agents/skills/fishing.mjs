// 낚시 기술 (3단계 대표 기술 1: 긴 행동 · 서버 대기 · 중간 채팅).
// ctx 는 Life (wander · api · sleep · rng · now · habits · phase · fish · onEvent · travelAndWait · pickFishSpot).
// 서버 규칙: 던지기 사이 3초 · 입질 뒤 3초가 지나야 낚기 인정 (FishingMarketService).
import { failureCodeOf } from '../telemetry.mjs';
import { SkillError, backoffMs } from './skill.mjs';

const MIN_CAST_GAP_MS = 3200;
const MIN_REEL_MS = 3000;
const AVG_PRICE = 80;

const rand = (ctx, a, b) => a + (b - a) * ctx.rng();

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
    const target = spot ?? ctx.pickFishSpot();
    if (!target) throw new SkillError('NOT_AVAILABLE', '낚시 자리 없음');
    if (!spot) {
      ctx.state = 'toFish';
      if (!(await ctx.travelAndWait(target, 'fishing'))) { ctx.state = 'free'; throw new SkillError('TRAVEL_FAILED', '낚시터 이동 실패'); }
    }
    ctx.state = 'fishing';
    const w = ctx.wander;
    w.yaw = Math.atan2(target.dx, target.dz); // 물 쪽을 봄
    w.anim = 'fish';
    ctx.phase = 'ready';
    ctx.shown?.('fish'); // 다른 화면에 낚시 자세 · 던지기 단계가 보인다
    await ctx.sleep(rand(ctx, 1500, 4000));
    const casts = castsLeft > 0 ? castsLeft : ctx.randInt(...ctx.habits.castsPerSession); // 중단됐던 낚시는 남은 만큼만
    return { spot: target, casts, k: 0, caught: 0, earned: 0, retries: 0 };
  },

  /** 한 번 던지고 거둔다 */
  async observe(ctx, run) {
    const w = ctx.wander, spot = run.spot;
    run.k++;
    const gap = ctx.lastCastAt + MIN_CAST_GAP_MS - ctx.now();
    if (gap > 0) await ctx.sleep(gap);
    ctx.phase = 'charge'; await ctx.sleep(rand(ctx, 700, 1600));
    ctx.phase = 'fly'; await ctx.sleep(rand(ctx, 700, 1000));
    const d = rand(ctx, 7, 18); // 찌가 떨어진 자리 (브라우저: (2.2 + 힘 × 4) × 3)
    const bob = { x: +(w.x + spot.dx * d).toFixed(2), z: +(w.z + spot.dz * d).toFixed(2) };
    ctx.phase = 'wait';
    const castAt = ctx.now();
    ctx.lastCastAt = castAt;
    const c = await ctx.api('POST', '/api/v1/fishing/casts', { x: bob.x, z: bob.z, water: spot.water }, { idem: true });
    if (!c?.ok) {
      ctx.log(`낚시: 던지기 실패 ${c?.status} ${c?.json?.code ?? ''}`);
      ctx.phase = 'ready';
      throw new SkillError(failureCodeOf(c), `던지기 실패 ${c?.status ?? 'network'}`, { retryAfterMs: 3500 });
    }
    const biteAt = castAt + (Number(c.json?.biteInMs) || 5000);
    await ctx.sleep(Math.max(0, biteAt - ctx.now()));
    if (ctx.rng() < ctx.habits.missChance) { // 입질 놓침 → 찌 거둬들이기
      ctx.phase = 'bite'; await ctx.sleep(rand(ctx, 600, 1200));
      ctx.phase = 'retrieve'; ctx.onEvent('missed'); await ctx.sleep(rand(ctx, 1200, 2000));
      ctx.phase = 'ready'; await ctx.sleep(rand(ctx, 1500, 4000));
      return;
    }
    ctx.phase = 'bite'; await ctx.sleep(rand(ctx, 400, 900));
    ctx.phase = 'reel';
    await ctx.sleep(Math.max(0, biteAt + MIN_REEL_MS + rand(ctx, 400, 2500) - ctx.now()));
    ctx.phase = 'claim';
    const r = await ctx.api('POST', `/api/v1/fishing/casts/${c.json.castId}/claim`, undefined, { idem: true });
    if (r?.ok) {
      ctx.fish++; run.caught++; run.earned += Number(r.json?.salePrice) || 0;
      ctx.log(`낚시: ${r.json?.name ?? '물고기'} ${r.json?.lengthCm ?? '?'}cm (${r.json?.salePrice ?? '?'}냥짜리)`);
      ctx.phase = 'caught'; ctx.onEvent('caught', { price: Number(r.json?.salePrice) || 0 });
      await ctx.sleep(rand(ctx, 3000, 4500));
    } else {
      ctx.log(`낚시: 끌어올리기 실패 ${r?.status} ${r?.json?.code ?? ''}`);
      ctx.phase = 'retrieve'; await ctx.sleep(1500);
    }
    ctx.phase = 'ready'; await ctx.sleep(rand(ctx, 1500, 5000));
  },

  isComplete(ctx, run) { return ctx.stopped || run.k >= run.casts; },

  cancel(ctx) {
    ctx.phase = 'off';
    ctx.wander.anim = null;
  },

  /** 429 는 잠깐 쉬고 같은 던지기를 다시 (던진 횟수에 넣지 않음) · 서버/네트워크 오류는 백오프 · 이동 실패는 다른 자리로 한 번 */
  recover(error, ctx, run) {
    if (error.code === 'RATE_LIMITED') { if (run) run.k--; return { retry: true, delayMs: error.retryAfterMs ?? 3500 }; }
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
    return { summary: `낚시로 ${caught}마리 잡음`, count: caught, ...(left > 0 ? { resume: { castsLeft: left } } : {}) };
  },
});
