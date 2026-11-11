// 미니게임 기술 (3단계 대표 기술 2: 입장 조건 · 실력 · 결과).
// ctx 는 Minigame (api · wander · card · pick · available · cappedUntil · lastGame · sleep · now · rng · log).
// 서버 규칙 (MinigameController · GameCatalog): 시작 티켓 → 한 판 → 결과 { ticketId, score }. 냥은 서버가 정한다.
import { failureCodeOf } from '../telemetry.mjs';
import { SkillError, backoffMs, rateLimitDelayMs } from './skill.mjs';
import { retryAfterMsOf } from '../core/rate-gate.mjs';
import { GAMES } from '../minigame.mjs';

const CAPPED_REST_MS = 6 * 60 * 60_000; // 하루 한도 · 잠김이면 한참 쉰다
const PLAY_SLICE_MS = 15_000;           // 플레이 중 진행 보고 간격

export const minigameSkill = Object.freeze({
  id: 'minigame',

  canStart(world) {
    if (Number(world.minigameCappedUntil) > Number(world.now)) return { ok: false, reason: '오늘 한도 · 잠김으로 쉬는 중' };
    if (!(world.minigames > 0)) return { ok: false, reason: '갈 수 있는 미니게임 없음' };
    return { ok: true };
  },
  estimatedCost() { return 0; },
  estimatedDuration() { return 90_000 + 5 * 60_000; }, // 평균 한 판 + 이동
  expectedOutcome(world) {
    const skill = Math.max(0, Math.min(100, Number(world.minigameStat) || 50)) / 100;
    return { coins: Math.round(200 + 600 * skill) };
  },

  async start(ctx, { travel, gameId = null, target = null } = {}) {
    const game = gameId
      ? ctx.available().find((item) => item.id === gameId) ?? (target ? GAMES.find((item) => item.id === gameId) : null)
      : ctx.pick();
    if (!game) throw new SkillError('NOT_AVAILABLE', '할 수 있는 미니게임이 없음');
    const spot = target ? { x: target.x, z: target.z } : ctx.wander.grid.spots.find((s) => s.id === game.spot);
    if (!(await travel(spot, game.spot))) throw new SkillError('TRAVEL_FAILED', `${game.name} 이동 실패`);
    ctx.lastGame = game.id;
    ctx.waiting = 'game_entry';
    let t;
    try { t = await ctx.api('POST', `/api/v1/games/${game.id}/start`, {}, { idem: true }); } finally { ctx.waiting = null; }
    if (!t?.ok || !t.json?.ticketId) {
      ctx.log(`${game.name} 시작 실패 (${t?.json?.code ?? t?.status})`);
      if (t?.status === 403 || t?.status === 423) ctx.cappedUntil = ctx.now() + CAPPED_REST_MS; // 잠긴 게임: 한참 안 감
      throw new SkillError(t?.status === 403 || t?.status === 423 ? 'CONTENT_LOCKED' : failureCodeOf(t), `${game.name} 시작 실패`);
    }
    const seconds = ctx.rand(game.seconds[0], game.seconds[1]);
    ctx.log(`🎮 ${game.name} 시작 (${Math.round(seconds)}초 예정)`);
    ctx.wander.anim = null;
    ctx.wander.place = `mini:${game.id}`; // 11단계: 브라우저처럼 게임 안으로 → 다른 화면에 "🎮 ○○ 하는 중"
    ctx.onShown?.('mini');
    return { game, ticketId: t.json.ticketId, startedAt: ctx.now(), seconds, done: false, out: null, retries: 0 };
  },

  /** 플레이 시간이 남았으면 조금 더 하고, 다 했으면 점수를 낸다 */
  async observe(ctx, run) {
    const left = run.startedAt + run.seconds * 1000 - ctx.now();
    if (left > 0) { await ctx.sleep(Math.min(left, PLAY_SLICE_MS)); return; }
    const { game } = run;
    const elapsed = (ctx.now() - run.startedAt) / 1000;
    const score = Math.max(1, Math.floor(ctx.maxScore(game, elapsed) * ctx.skill()));
    const r = await ctx.api('POST', `/api/v1/games/${game.id}/results`, { ticketId: run.ticketId, score }, { idem: true });
    if (!r?.ok) {
      ctx.log(`${game.name} 결과 보내기 실패 (${r?.status})`);
      throw new SkillError(failureCodeOf(r), `${game.name} 결과 실패`, { retryAfterMs: retryAfterMsOf(r) });
    }
    ctx.played++;
    run.done = true;
    const j = r.json ?? {};
    if (j.accepted === false) {
      ctx.log(`${game.name} 점수 ${score} 거절 (${j.reason})`);
      run.out = { summary: `${game.name} ${score}점 (거절: ${j.reason})`, count: 1, coins: 0, ok: false, failure: 'SCORE_REJECTED' };
      return;
    }
    const coins = Number(j.coins) || 0;
    if (j.capped) ctx.cappedUntil = ctx.now() + CAPPED_REST_MS;
    ctx.log(`${game.name} ${score}점 → +${coins}냥${j.newBest ? ' (최고 기록!)' : ''}${j.capped ? ' (오늘 한도)' : ''}`);
    run.out = { summary: `${game.name} ${score}점으로 ${coins}냥${j.newBest ? ' · 최고 기록' : ''}`, coins, count: 1, newBest: !!j.newBest, gameId: game.id };
  },

  isComplete(ctx, run) { return run.done; },
  cancel(ctx) {
    if (!ctx.wander) return;
    ctx.wander.anim = null;
    if (String(ctx.wander.place).startsWith('mini:')) ctx.wander.place = 'world'; // 끝나면 밖으로 (중단 · 실패도)
  },

  /** 이동 실패는 한 번 더 · 결과 보내기의 서버/네트워크 오류는 같은 티켓으로 백오프 뒤 다시 (멱등 키) */
  recover(error, ctx, run) {
    if (error.code === 'TRAVEL_FAILED' && !run) return { retry: true, delayMs: 1000 };
    if (run && ['SERVER_ERROR', 'NETWORK', 'TIMEOUT', 'RATE_LIMITED'].includes(error.code)) {
      const delayMs = backoffMs((run.retries = run.retries + 1));
      return { retry: true, delayMs: error.code === 'RATE_LIMITED' ? rateLimitDelayMs(error, delayMs) : delayMs };
    }
    return { retry: false };
  },

  result(ctx, run) {
    if (run?.out) return run.out;
    return { summary: `${run?.game?.name ?? '미니게임'} 끝나지 않음`, count: 0, ok: false, failure: 'INCOMPLETE' };
  },
});
