// ============================================================
//  🎮 미니게임으로 돈 벌기: 명소 앞 미니게임(코인노래방 · 인형뽑기 · K-팝 포즈 …)을 유저처럼 한 판 하고 점수를 낸다.
//
//  서버 규칙 (MinigameController · game/GameCatalog): 시작 티켓 → 한 판 → 결과 { ticketId, score }.
//  냥은 서버가 점수로 정한다 (min(점수, 2000) · 하루 한도 700 — 넘으면 capped). 점수는 티켓 뒤 지난 시간으로 상한이 있어
//  (burst + perSecond × 초) 너무 빨리 · 너무 높게 내면 거절된다. 여기서는 사람처럼 그 상한의 일부만 낸다 (성향 minigame 이 높을수록 잘함).
//  C급(처음부터 열림) 게임 중 걷기 지도에 명소가 있는 것만 한다.
// ============================================================

import { failureCodeOf } from './telemetry.mjs';

export const GAMES = Object.freeze([
  { id: 'karaoke', name: '코인노래방', spot: 'karaoke', seconds: [60, 120], perSecond: 25, burst: 20 },
  { id: 'claw', name: '홍대 인형뽑기', spot: 'clawshop', seconds: [40, 90], perSecond: 10, burst: 400 },
  { id: 'kpop', name: '강남 K-팝 포즈 챌린지', spot: 'gangnamstn', seconds: [40, 80], perSecond: 30, burst: 40 },
  { id: 'stairs', name: '63빌딩 무한의 계단', spot: 'b63', seconds: [30, 70], perSecond: 10, burst: 240 },
  { id: 'conductor', name: '예술의전당 지휘자', spot: 'artscenter', seconds: [50, 90], perSecond: 20, burst: 20 },
  { id: 'factory', name: '가산 로봇 공장', spot: 'gasan', seconds: [40, 90], perSecond: 30, burst: 40 },
  { id: 'parade', name: '지구촌 축제 퍼레이드', spot: 'itaewon', seconds: [40, 80], perSecond: 20, burst: 40 },
  { id: 'locks', name: '사랑의 자물쇠 찾기', spot: 'namsan_cafe', seconds: [40, 80], perSecond: 25, burst: 150 },
]);
const CAPPED_REST_MS = 6 * 60 * 60_000; // 하루 한도에 걸리면 한참 쉰다

/** 서버 점수 상한과 같은 식 (GameCatalog.Game.maxScore) */
export function maxScore(game, elapsedSeconds) {
  return game.burst + Math.ceil(game.perSecond * Math.max(0, elapsedSeconds));
}

/** 실력: 성향 minigame 0~100 → 상한의 15%~55% 사이에서 흔들린다 */
export function skillOf(card, rng = Math.random) {
  const stat = Math.max(0, Math.min(100, Number(card.stats?.minigame) || 50)) / 100;
  const base = 0.15 + stat * 0.3;
  return Math.max(0.05, Math.min(0.8, base + (rng() - 0.5) * 0.2));
}

export class Minigame {
  constructor({ card, api, wander, log = () => {}, rng = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) {
    Object.assign(this, { card, api, wander, log, rng, sleep, now });
    this.cappedUntil = 0;
    this.lastGame = null;
    this.played = 0;
  }

  rand(a, b) { return a + (b - a) * this.rng(); }

  /** 걷기 지도에 명소가 있는 게임만 */
  available() {
    const spots = this.wander?.grid?.spots ?? [];
    return GAMES.filter((g) => spots.some((s) => s.id === g.spot));
  }

  candidate() {
    if (this.now() < this.cappedUntil || !this.available().length) return null;
    return { id: 'minigame', about: '명소 앞 미니게임 한 판 해서 돈 벌기 (노래방 · 인형뽑기 · K-팝 포즈 …)' };
  }

  /** 가까운 쪽을 자주, 방금 한 건 피해서 고른다 */
  pick() {
    const list = this.available().filter((g) => g.id !== this.lastGame);
    if (!list.length) return this.available()[0] ?? null;
    const w = this.wander, spots = w.grid.spots;
    const scored = list.map((g) => { const s = spots.find((x) => x.id === g.spot); return { g, d: Math.hypot(s.x - w.x, s.z - w.z) }; })
      .sort((a, b) => a.d - b.d);
    const pool = this.rng() < 0.7 ? scored.slice(0, Math.max(1, Math.ceil(scored.length / 2))) : scored;
    return pool[Math.floor(this.rng() * pool.length)].g;
  }

  /** 한 판: 명소까지 가서 → 시작 티켓 → 사람 시간만큼 하고 → 점수 내기. 돌려주는 값 { summary, coins, count } */
  async session({ travel, gameId = null }) {
    const game = gameId ? this.available().find((item) => item.id === gameId) : this.pick();
    if (!game) return { summary: '할 수 있는 미니게임이 없음', count: 0, ok: false, failure: 'NOT_AVAILABLE' };
    const spot = this.wander.grid.spots.find((s) => s.id === game.spot);
    if (!(await travel(spot, game.spot))) return { summary: `${game.name} 이동 실패`, count: 0, ok: false, failure: 'TRAVEL_FAILED' };
    this.lastGame = game.id;
    const t = await this.api('POST', `/api/v1/games/${game.id}/start`, {}, { idem: true });
    if (!t?.ok || !t.json?.ticketId) {
      this.log(`${game.name} 시작 실패 (${t?.json?.code ?? t?.status})`);
      if (t?.status === 403 || t?.status === 423) this.cappedUntil = this.now() + CAPPED_REST_MS; // 잠긴 게임: 한참 안 감
      return { summary: `${game.name} 시작 실패`, count: 0, ok: false, failure: failureCodeOf(t) };
    }
    const startedAt = this.now();
    const seconds = this.rand(game.seconds[0], game.seconds[1]);
    this.log(`🎮 ${game.name} 시작 (${Math.round(seconds)}초 예정)`);
    this.wander.anim = null;
    await this.sleep(seconds * 1000);
    const elapsed = (this.now() - startedAt) / 1000;
    const score = Math.max(1, Math.floor(maxScore(game, elapsed) * skillOf(this.card, this.rng)));
    const r = await this.api('POST', `/api/v1/games/${game.id}/results`, { ticketId: t.json.ticketId, score }, { idem: true });
    this.played++;
    if (!r?.ok) { this.log(`${game.name} 결과 보내기 실패 (${r?.status})`); return { summary: `${game.name} 결과 실패`, count: 1, ok: false, failure: failureCodeOf(r) }; }
    const j = r.json ?? {};
    if (j.accepted === false) { this.log(`${game.name} 점수 ${score} 거절 (${j.reason})`); return { summary: `${game.name} ${score}점 (거절: ${j.reason})`, count: 1, coins: 0, ok: false, failure: 'SCORE_REJECTED' }; }
    const coins = Number(j.coins) || 0;
    if (j.capped) this.cappedUntil = this.now() + CAPPED_REST_MS;
    this.log(`${game.name} ${score}점 → +${coins}냥${j.newBest ? ' (최고 기록!)' : ''}${j.capped ? ' (오늘 한도)' : ''}`);
    return { summary: `${game.name} ${score}점으로 ${coins}냥${j.newBest ? ' · 최고 기록' : ''}`, coins, count: 1, newBest: !!j.newBest };
  }
}
