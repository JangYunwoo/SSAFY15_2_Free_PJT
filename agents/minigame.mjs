// ============================================================
//  🎮 미니게임으로 돈 벌기: 명소 앞 미니게임(코인노래방 · 인형뽑기 · K-팝 포즈 …)을 유저처럼 한 판 하고 점수를 낸다.
//
//  서버 규칙 (MinigameController · game/GameCatalog): 시작 티켓 → 한 판 → 결과 { ticketId, score }.
//  냥은 서버가 점수로 정한다 (min(점수, 2000) · 하루 한도 700 — 넘으면 capped). 점수는 티켓 뒤 지난 시간으로 상한이 있어
//  (burst + perSecond × 초) 너무 빨리 · 너무 높게 내면 거절된다. 여기서는 사람처럼 그 상한의 일부만 낸다 (성향 minigame 이 높을수록 잘함).
//  C급(처음부터 열림) 게임 중 걷기 지도에 명소가 있는 것만 한다.
// ============================================================

import { runSkill } from './skills/skill.mjs';
import { minigameSkill } from './skills/minigame.mjs';

export const GAMES = Object.freeze([
  { id: 'karaoke', name: '코인노래방', spot: 'karaoke', seconds: [60, 120], perSecond: 25, burst: 20 },
  { id: 'claw', name: '홍대 인형뽑기', spot: 'clawshop', seconds: [40, 90], perSecond: 10, burst: 400 },
  { id: 'kpop', name: '강남 K-팝 포즈 챌린지', spot: 'gangnamstn', seconds: [40, 80], perSecond: 30, burst: 40 },
  { id: 'stairs', name: '63빌딩 무한의 계단', spot: 'b63', seconds: [30, 70], perSecond: 10, burst: 240 },
  { id: 'conductor', name: '예술의전당 지휘자', spot: 'artscenter', seconds: [50, 90], perSecond: 20, burst: 20 },
  { id: 'factory', name: '가산 로봇 공장', spot: 'gasan', seconds: [40, 90], perSecond: 30, burst: 40 },
  { id: 'parade', name: '지구촌 축제 퍼레이드', spot: 'itaewon', seconds: [40, 80], perSecond: 20, burst: 40 },
  { id: 'locks', name: '사랑의 자물쇠 찾기', spot: 'namsan_cafe', seconds: [40, 80], perSecond: 25, burst: 150 },
  // 걷기 지도에 명소가 없는 게임: 스토리 계획(서버)이 준 좌표(target)로만 간다
  { id: 'homerun', name: '잠실 홈런 더비', spot: 'ballpark', seconds: [40, 80], perSecond: 40, burst: 300, mapless: true },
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
  maxScore(game, seconds) { return maxScore(game, seconds); }
  skill() { return skillOf(this.card, this.rng); }

  /** 기술 계약이 보는 상태 (canStart · 예상 결과) */
  worldView() {
    return { now: this.now(), minigameCappedUntil: this.cappedUntil, minigames: this.available().length, minigameStat: this.card.stats?.minigame };
  }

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
    // 장소 목록(서버): 사람 몫까지 찬 게임장은 빼고, 비어 있는 게임장은 더 자주 (places.mjs)
    const open = (g) => !this.places || this.places.admits(`mini:${g.id}`);
    const list = this.available().filter((g) => g.id !== this.lastGame && open(g));
    if (!list.length) return this.available()[0] ?? null;
    const w = this.wander, spots = w.grid.spots;
    const scored = list.map((g) => { const s = spots.find((x) => x.id === g.spot); return { g, d: Math.hypot(s.x - w.x, s.z - w.z) }; })
      .sort((a, b) => a.d - b.d);
    const pool = this.rng() < 0.7 ? scored.slice(0, Math.max(1, Math.ceil(scored.length / 2))) : scored;
    if (!this.learner && !this.places) return pool[Math.floor(this.rng() * pool.length)].g;
    // 9단계: 배운 벌이로 조금 더 고르되(0.6~1.6), 안 해 본 게임도 남긴다 · 장소 인구밀도 배율(0.1~2.5)을 곱한다
    const weights = pool.map((x) => (this.learner ? this.learner.gameWeight(x.g.id) : 1) * (this.places ? Math.max(0.05, this.places.weight(`mini:${x.g.id}`)) : 1));
    let cursor = this.rng() * weights.reduce((s, w) => s + w, 0);
    for (let i = 0; i < pool.length; i++) { cursor -= weights[i]; if (cursor < 0) return pool[i].g; }
    return pool.at(-1).g;
  }

  /** 한 판: 명소까지 가서 → 시작 티켓 → 사람 시간만큼 하고 → 점수 내기 (skills/minigame.mjs). 돌려주는 값 { summary, coins, count } */
  async session({ travel, gameId = null, target = null, onProgress = () => {}, onRetry = () => {} }) {
    return runSkill(minigameSkill, this, { world: this.worldView(), startArgs: { travel, gameId, target }, now: this.now, sleep: this.sleep,
      onProgress, onRetry });
  }
}
