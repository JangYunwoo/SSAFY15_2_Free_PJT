// ============================================================
//  카지노 참여 (로드맵 11단계: 콘텐츠 참여 적극성) + 2026-11-07 생활 동선 4: 카지노 ↔ 강원아일랜드 낚시 자금 순환
//
//  카드의 casino 성향으로 나눈다:
//    never      절대 안 함
//    rarely     체험만 — 7일에 한 번, 1판
//    sometimes  가끔 — 하루 한 번, 2판
//    often      적극적 — 하루 두 번, 3판
//  서버 규칙: 칩 1개 = 100냥, 슬롯 한 판 = 칩 10개 (CasinoChipService · CasinoSlotService). 칩 환전 · 슬롯은 카지노 안(shop:casino)에서만.
//  한 판 칩만 사서 돌리고, 남은 칩은 바로 냥으로 바꾼다 (잃어도 정해진 판 수만큼만).
//
//  실제로 간다: 잠원 선착장 → 수상택시 → 강원아일랜드 선착장 → 카지노 문까지 걸음 → 카지노 안(방 좌표) 슬롯머신 앞 → 칩 · 슬롯 → 나옴.
//  적극적(often) · 목표 종류 GAMBLER 만 "자금 순환"을 한다 (다른 성향에게는 강요하지 않음):
//    카지노 자금 부족 → (강원아일랜드에 남아) 바닷가 낚시터에서 낚시 → 바로 앞 생선 판매 카트에서 판매 (서버: 카트 4m 안에서만)
//    → 복귀 목표 금액(생활비 + 슬롯 2번 + 이동비)을 모으면 카지노로 돌아가 다시 → 못 모으면 낚시 횟수 한도 뒤 포기하고 본섬으로.
//  안전장치 (config.json casino — 관리자 설정값): 최소 생활 자금(이 아래로는 칩을 안 삼) · 일일 손실 한도(넘으면 오늘은 끝) ·
//    재방문 대기(잃고 나오면 이만큼 쉼) · 자금 순환 낚시 횟수 한도. 상태는 체크포인트에 남겨 재시작 뒤 이어서(본섬에서 다시 출발).
// ============================================================
import { FARM } from './farm.mjs';
import { SpotLease } from './places.mjs';

const CHIP = 100, WAGER = 10;
const DAY = 24 * 60 * 60_000;
export const CASINO_TIERS = Object.freeze({
  never: null,
  rarely: { everyMs: 7 * DAY, perDay: 1, spins: 1 },
  sometimes: { everyMs: DAY, perDay: 1, spins: 2 },
  often: { everyMs: DAY / 2, perDay: 2, spins: 3 },
});
/** 관리자 설정값 기본 (agents/config.json "casino" 로 바꿈) */
export const CASINO_DEFAULTS = Object.freeze({
  minLivingCoins: 1500,   // 이 아래로는 칩을 사지 않는다 (생활비)
  dailyLossLimit: 6000,   // 하루에 이만큼 잃으면 그날은 카지노 끝
  revisitMinutes: 30,     // 잃고 나오면 이만큼 뒤에 다시
  fundTrips: 3,           // 자금 순환: 낚시 → 판매를 이만큼까지 (넘으면 포기)
  travelCost: 0,          // 본섬 ↔ 강원 이동비 (수상택시는 무료)
  resumeSessions: 2,      // 복귀 목표: 슬롯 이만큼 할 돈 + 생활비 + 이동비 (조금 생겼다고 바로 왕복하지 않게)
});
const RICH_ENOUGH = 5000;  // 순환 안 하는 성향: 이만큼 있을 때만
const LOCKED_REST_MS = 6 * 60 * 60_000;   // 카지노가 닫힘(운영 스위치) · 잠김: 무한 재시도하지 않고 한참 쉼
const NOT_INSIDE_REST_MS = 30 * 60_000;   // 서버가 카지노 안으로 못 봄: 잠금이 아니라 위치 전송 문제
const PLACE_CODES = new Set(['NOT_AT_CASINO', 'CASINO_TOO_FAR', 'TOO_FAR']);

/**
 * 카지노 API 실패 → 실패 코드. 예전에는 422 가 아니면 모두 CONTENT_LOCKED 로 적어
 * "카지노 안이 아님(위치 전송)"과 "카지노가 잠김"을 구분하지 못했다 (2026-11-07 운영: 전부 CONTENT_LOCKED).
 */
export function casinoFailure(r) {
  if (!r) return 'NETWORK';
  const code = r.json?.code ?? null;
  if (r.status === 422) return 'INSUFFICIENT_COIN';
  if (PLACE_CODES.has(code)) return 'STALE_WORLD_STATE';
  if (r.status === 503 || r.status === 423 || code === 'CASINO_DISABLED') return 'CONTENT_LOCKED';
  if (r.status === 429) return 'RATE_LIMITED';
  if (r.status >= 500) return 'SERVER_ERROR';
  return 'INVALID_REQUEST';
}

// ---------- 강원아일랜드 (frontend gangwonCasino.js · shared/fishCart.json · seaFishingShore 와 같은 자리 — 테스트가 비교) ----------
export const GANGWON = Object.freeze({
  landing: Object.freeze({ x: 255, z: -59.5 }),                 // 선착장에서 내린 자리
  toShore: Object.freeze([{ x: 245, z: -61 }]),                 // 선착장 → 바닷가 낚시터 길목
  fishSpots: Object.freeze([                                    // 판매 카트 바로 앞 바닷가 (물 쪽 방향 dx, dz)
    Object.freeze({ x: 235.5, z: -63.5, dx: -0.447, dz: 0.894, water: 'sea' }),
    Object.freeze({ x: 232.5, z: -65.5, dx: -0.447, dz: 0.894, water: 'sea' }),
    Object.freeze({ x: 233.5, z: -64.5, dx: -0.447, dz: 0.894, water: 'sea' }),
  ]),
  cart: Object.freeze({ x: 238.4, z: -71.5, sellRadius: 4 }),   // 생선 판매 카트 (서버 FishCartSpot)
  sellAt: Object.freeze({ x: 240.6, z: -71.5 }),                // 카트 앞 (손님 쪽 = 동쪽)
  toCasino: Object.freeze([{ x: 240.5, z: -80 }, { x: 246, z: -86.5 }]), // 카트 → 카지노 문 (분수 호수 · 건물을 비켜서)
  casinoDoor: Object.freeze({ x: 255, z: -86.5 }),              // 카지노 문 앞 (CASINO_INTERACTION.ret)
});
export const onGangwon = (x, z) => ((x - 255) / 40.5) ** 2 + ((z + 93) / 36) ** 2 <= 1; // seoulMap GANGWON_ISLAND

// ---------- 카지노 안 (frontend casinoInterior.js 방 좌표) ----------
export const CASINO_ROOM = Object.freeze({
  entry: Object.freeze({ x: 0, z: 13.8 }),          // 들어오면 서는 자리 (halfZ 16 − 2.2)
  doorway: Object.freeze({ x: -6.5, z: 10 }),       // 슬롯 구역 벽 문
  aisle: Object.freeze({ x: -14.6, z: -3 }),        // 룰렛 옆 통로
  slots: Object.freeze([{ x: -15.6, z: -6.58 }, { x: -15.6, z: -8.5 }, { x: -15.6, z: -10.42 }]), // 슬롯머신 앞 (머신은 −x 쪽)
  roulette: Object.freeze({ x: -15.6, z: 0 }),       // 크림슨 룰렛 앞 (casinoInterior.js CASINO_ROULETTE_INTERACTION)
});

/**
 * 오늘 할 게임 (작업지시 2번 "슬롯 외에 룰렛 등 실제 카지노 콘텐츠"): 서버가 판을 돌리는 크림슨 룰렛(사람과 같은 판 · 좌석 1~9)과 슬롯.
 * 적극적 성향 · GAMBLER 는 룰렛을 더 고른다. 룰렛 자리가 다 찼으면 슬롯으로.
 */
export function pickCasinoGame(card, rng) {
  const loves = card?.casino === 'often' || (Array.isArray(card?.goalTypes) && card.goalTypes.includes('GAMBLER'));
  return rng() < (loves ? 0.55 : 0.35) ? 'roulette' : 'slots';
}

export class Casino {
  constructor({ card, api, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), rng = Math.random, log = () => {},
    coins = () => null, setCoins = () => {}, budget = null, settings = {}, places = null, useSpots = false }) {
    Object.assign(this, { card, api, now, sleep, rng, log, coins, setCoins, budget, places, useSpots });
    this.settings = { ...CASINO_DEFAULTS, ...(settings ?? {}) };
    this.tier = CASINO_TIERS[card.casino ?? 'rarely'] ?? null;
    this.lastAt = 0;
    this.today = { day: null, n: 0 };
    this.loss = { day: null, net: 0 };  // 오늘 카지노 손익 (음수 = 잃음)
    this.blockedUntil = 0;              // 실패 뒤 쉼 (이동 실패 · 순환 포기)
    this.revisitUntil = 0;              // 잃고 나온 뒤 재방문 대기 (설정값 revisitMinutes)
    this.fund = null;                   // 자금 순환 { trips, empty, startedAt }
  }

  get spins() { return this.tier?.spins ?? 1; }
  get playCost() { return this.spins * WAGER * CHIP; }
  /** 적극적 성향 · 도박 목표 종류: 카지노를 자주 하고, 돈이 떨어지면 낚시로 메운다 */
  get loves() {
    const types = Array.isArray(this.card.goalTypes) ? this.card.goalTypes : [];
    return !!this.tier && (this.card.casino === 'often' || types.includes('GAMBLER'));
  }
  /** 한 번 하러 갈 최소 금액: 생활비 + 슬롯 한 번 + 이동비 */
  get needed() { return this.settings.minLivingCoins + this.playCost + this.settings.travelCost; }
  /** 자금 순환을 마치고 돌아갈 목표 금액 (조금 생겼다고 바로 왕복하지 않게) */
  get resumeAt() { return this.settings.minLivingCoins + this.playCost * this.settings.resumeSessions + this.settings.travelCost; }
  dayOf(t = this.now()) { return new Date(t).toDateString(); }
  lostToday() { return this.loss.day === this.dayOf() ? Math.max(0, -this.loss.net) : 0; }
  lossLimitReached() { return this.lostToday() >= this.settings.dailyLossLimit; }

  candidate() {
    if (!this.tier) return null;
    const now = this.now();
    if (this.fund) {
      if (this.lossLimitReached()) { this.endFund('오늘 손실 한도'); return null; }
      if (now < this.blockedUntil) return null;
      return { id: 'casino_fund', about: `카지노 돈이 떨어져 강원아일랜드에서 낚시 · 판매 (${this.resumeAt}냥 모이면 카지노로)` };
    }
    if (now < this.blockedUntil || now < this.revisitUntil || this.lossLimitReached()) return null;
    if (this.places && !this.places.admits('shop:casino')) return null; // 사람 몫까지 찼으면 다음에 (사람 먼저)
    const coins = Number(this.coins());
    if (this.budget && !this.budget.canSpend(this.playCost)) return null;
    if (this.loves) {
      if (this.today.day === this.dayOf() && this.today.n >= this.tier.perDay * 2) return null; // 적극적이어도 하루 횟수 끝은 있다
      if (coins >= this.needed) return { id: 'casino', about: `강원아일랜드 카지노 슬롯 · 룰렛 ${this.spins}판 (${this.playCost}냥까지만)` };
      if (Number.isFinite(coins)) return { id: 'casino_fund', about: `카지노 갈 돈(${this.needed}냥)을 강원아일랜드 낚시로 모으기` };
      return null;
    }
    const day = this.dayOf();
    if (this.today.day === day && this.today.n >= this.tier.perDay) return null;
    if (now - this.lastAt < this.tier.everyMs) return null;
    if (!(coins >= RICH_ENOUGH)) return null;
    return { id: 'casino', about: `카지노 슬롯 · 룰렛 ${this.spins}판 (${this.playCost}냥까지만)` };
  }

  // ---------- 이동 ----------
  /** 섬 위 곧은 길 (걷기 지도 밖 · 강원아일랜드). 가짜 wander 면 그 자리에 선다 */
  async walk(w, points) {
    for (const p of points) {
      if (!w.walkNear) { w.x = p.x; w.z = p.z; continue; }
      if (!w.walkNear([p.x, p.z], 40)) return false;
      const until = this.now() + 30_000;
      while (w.path && this.now() < until) await this.sleep(200);
      if (Math.hypot(w.x - p.x, w.z - p.z) > 1) return false;
    }
    return true;
  }

  async walkIn(w, points) {
    for (const p of points) {
      if (!w.walkInside) { w.x = p.x; w.z = p.z; continue; }
      if (!w.walkInside([p.x, p.z])) continue;
      const until = this.now() + 20_000;
      while (w.path && this.now() < until) await this.sleep(200);
    }
  }

  isOnGangwon(w) { return w.place === 'world' && onGangwon(w.x, w.z); }

  /** 본섬 → 강원아일랜드 (잠원 선착장에서 수상택시) */
  async goToGangwon(life) {
    const w = life.wander;
    if (this.isOnGangwon(w)) return true;
    if (!life.travelAndWait) return true; // 예전 호출(시험): 이동 없이
    if (!(await life.travelAndWait(FARM.pier, 'pier:jamwon'))) return false;
    this.log('수상택시 → 강원아일랜드');
    await this.sleep(6000 + this.rng() * 6000);
    w.teleportRaw(GANGWON.landing.x, GANGWON.landing.z, 'taxi');
    await this.sleep(1500 + this.rng() * 1000);
    return true;
  }

  /** 강원아일랜드 → 본섬 잠원 선착장 (카지노 문 → 카트 → 길목 → 선착장 길을 따라, 호수를 가로지르지 않게) */
  async leaveGangwon(life) {
    const w = life.wander;
    if (!this.isOnGangwon(w)) return;
    const chain = [GANGWON.casinoDoor, ...[...GANGWON.toCasino].reverse(), GANGWON.sellAt, ...GANGWON.toShore, GANGWON.landing];
    const from = chain.reduce((best, p, i) => (Math.hypot(p.x - w.x, p.z - w.z) < Math.hypot(chain[best].x - w.x, chain[best].z - w.z) ? i : best), 0);
    await this.walk(w, chain.slice(from));
    this.log('수상택시 → 잠원');
    await this.sleep(6000 + this.rng() * 6000);
    w.anim = null;
    w.teleport(FARM.pier, 'taxi');
  }

  async refreshCoins() {
    const me = await this.api('GET', '/api/v1/me').catch(() => null);
    const n = Number(me?.json?.player?.coinBalance);
    if (me?.ok && Number.isFinite(n)) this.setCoins(n);
    return Number(this.coins());
  }

  record(net) {
    const day = this.dayOf();
    this.loss = this.loss.day === day ? { day, net: this.loss.net + net } : { day, net };
    if (net < 0) this.revisitUntil = this.now() + this.settings.revisitMinutes * 60_000;
  }

  // ---------- 카지노 한 번 ----------
  /** 카지노 안에서 슬롯 몇 판. 돌려주는 값 { ok?, failure?, summary, count, coins } */
  async play(life) {
    const w = life.wander;
    const spins = this.spins;
    // 카지노 문 앞에서 한 번 더: 생활비 아래로 내려가며 칩을 사지 않는다
    const before = Number(this.coins());
    if (Number.isFinite(before) && before - this.playCost < this.settings.minLivingCoins)
      return { ok: false, failure: 'INSUFFICIENT_COIN', summary: `생활비(${this.settings.minLivingCoins}냥)를 남기려고 칩을 안 삼`, count: 0 };
    this.lastAt = this.now();
    const day = this.dayOf(this.lastAt);
    this.today = this.today.day === day ? { day, n: this.today.n + 1 } : { day, n: 1 };
    const prevPlace = w.place, outside = { x: w.x, z: w.z };
    const room = !!w.walkInside;
    const lease = this.useSpots ? new SpotLease({ api: this.api, log: this.log }) : null;
    w.place = 'shop:casino';
    if (room) w.teleportRaw(CASINO_ROOM.entry.x, CASINO_ROOM.entry.z, null);
    this.places?.bump('shop:casino', 1);
    // 입장 상태 기계: 문 → 입장(장소 전송) → 서버가 카지노 안으로 볼 때까지 기다림 → 자리 예약 → 베팅
    await life.syncPlace?.();
    life.shown?.('casino');
    let won = 0, played = 0;
    let game = pickCasinoGame(this.card, this.rng);
    try {
      let seat = CASINO_ROOM.slots[Math.floor(this.rng() * CASINO_ROOM.slots.length)];
      if (game === 'roulette') {
        await this.walkIn(w, [CASINO_ROOM.doorway, CASINO_ROOM.aisle, CASINO_ROOM.roulette]);
        if (room) w.yaw = -Math.PI / 2; // 룰렛(−x)을 본다
        const sat = await this.sitRoulette();
        if (!sat) { this.log('룰렛 자리가 다 차서 슬롯으로'); game = 'slots'; }
      }
      if (lease && game === 'slots') {
        // 슬롯이 모두 차면 서버 줄에 서서 (최대 2분) 차례를 기다린다. 사람은 줄과 상관없이 먼저 (yield)
        const got = await lease.waitInLine({ activity: 'casino_slot', place: 'shop:casino', near: { x: seat.x, z: seat.z }, leaseSeconds: 300, maxMs: 120_000,
          walk: async (p) => { if (room) await this.walkIn(w, [p]); }, sleep: (ms) => this.sleep(ms), now: () => this.now(), rng: this.rng,
          stop: () => !!this.places?.shouldYield('shop:casino'), onLine: (n) => this.log(`🎰 슬롯 줄 ${n}번째`) });
        if (!got) {
          // 슬롯 자리가 모두 참 (사람 · 다른 에이전트): 겹쳐 서지 않고 로비 빈자리에서 잠깐 구경만 하고 나온다
          const idle = await lease.reserve({ activity: 'casino_idle', place: 'shop:casino', leaseSeconds: 120 });
          if (idle && room) await this.walkIn(w, [idle]);
          await this.sleep(15_000 + this.rng() * 20_000);
          this.blockedUntil = this.now() + 20 * 60_000;
          return { ok: false, failure: 'NO_SEAT', summary: '카지노 슬롯 줄을 2분 기다려도 차례가 안 와 구경만 하고 나옴', count: 0 };
        }
        seat = { x: got.x, z: got.z };
      }
      if (game === 'slots') {
        await this.walkIn(w, [CASINO_ROOM.doorway, CASINO_ROOM.aisle, seat]);
        if (room) w.yaw = -Math.PI / 2; // 슬롯머신(−x)을 본다
      }
      const exchange = () => this.api('POST', '/api/v1/casino/chips/exchange', { direction: 'BUY', quantity: spins * WAGER }, { idem: true }).catch(() => null);
      let buy = await exchange();
      if (!buy?.ok && casinoFailure(buy) === 'STALE_WORLD_STATE' && life.syncPlace) {
        // 서버가 아직 카지노 안으로 못 봤다: 위치를 다시 보내고 한 번만 더 (같은 실패를 무한 반복하지 않음)
        this.log('카지노 안 위치가 서버에 아직 없음 → 다시 보내고 한 번 더');
        await life.syncPlace();
        await this.sleep(1500);
        buy = await exchange();
      }
      if (!buy?.ok) {
        const failure = casinoFailure(buy);
        if (failure === 'CONTENT_LOCKED') this.blockedUntil = this.now() + LOCKED_REST_MS;
        else if (failure === 'STALE_WORLD_STATE') this.blockedUntil = this.now() + NOT_INSIDE_REST_MS;
        return { ok: false, failure, summary: `카지노 칩 사기 실패 (${buy?.json?.code ?? buy?.status ?? 'network'})`, count: 0 };
      }
      if (game === 'roulette') {
        const r = await this.playRoulette(spins);
        played = r.played; won = r.won;
      }
      for (let i = 0; game === 'slots' && i < spins; i++) {
        await this.sleep(3000 + this.rng() * 4000);
        if (lease && !(await lease.renew(300))) { this.log('사람이 슬롯 자리에 와서 양보'); break; }
        if (this.places?.shouldYield('shop:casino')) { this.log('카지노에 사람이 몰려 먼저 나감'); break; }
        const r = await this.api('POST', '/api/v1/casino/slots/spins', undefined, { idem: true }).catch(() => null);
        if (!r?.ok) break;
        played++;
        won += Number(r.json?.payout ?? r.json?.spin?.payout) || 0;
      }
      const chips = await this.api('GET', '/api/v1/casino/chips').catch(() => null);
      const left = Number(chips?.json?.balance ?? chips?.json?.chips ?? chips?.json?.quantity) || 0;
      if (left > 0) await this.api('POST', '/api/v1/casino/chips/exchange', { direction: 'SELL', quantity: left }, { idem: true }).catch(() => null);
      const net = (left - spins * WAGER) * CHIP;
      this.record(net);
      this.log(`🎰 카지노 ${played}판 · 당첨 칩 ${won} · 결과 ${net >= 0 ? '+' : ''}${net}냥 (오늘 ${this.loss.net >= 0 ? '+' : ''}${this.loss.net}냥)`);
      if (room) await this.walkIn(w, [CASINO_ROOM.aisle, CASINO_ROOM.doorway, CASINO_ROOM.entry]);
      // 터미널 1 증거 계약: 서버 원장(칩 사고팔기 · 판 수) + 월드(카지노 안 · 슬롯 자리) 가 있어야 확인된 성공
      const serverProof = played ? { game, spins: played, chipsBought: spins * WAGER, chipsSold: left, net } : null;
      const worldProof = { place: 'shop:casino', seat: game === 'roulette' ? `roulette:${this.rouletteSeat ?? '?'}` : lease?.held?.spotId ?? 'casino_slot' };
      const name = game === 'roulette' ? '룰렛' : '슬롯';
      if (!played) return { ok: false, failure: 'NO_RESULT', summary: `카지노 칩은 샀지만 ${name}을 한 판도 못 함`, count: 0, coins: net };
      return { summary: `카지노 ${name} ${played}판 (${net >= 0 ? '+' : ''}${net}냥)`, count: played, coins: net, serverProof, worldProof };
    } finally {
      if (game === 'roulette') await this.api('POST', '/api/v1/casino/roulette/wheel/leave').catch(() => null);
      await lease?.release();
      this.places?.bump('shop:casino', -1);
      w.path = null;
      w.place = prevPlace === 'shop:casino' ? 'world' : prevPlace;
      if (room) w.teleportRaw(outside.x, outside.z, null);
    }
  }

  /** 룰렛 테이블에 앉기: 자리 표시(presence) → 빈 좌석 1~9 중 하나 (사람 · 다른 에이전트가 앉은 자리는 409) */
  async sitRoulette() {
    const here = await this.api('POST', '/api/v1/casino/roulette/wheel/presence').catch(() => null);
    if (!here?.ok || typeof here.json?.phase !== 'string') return false; // 룰렛이 없는 서버 · 꺼진 카지노
    const taken = new Set((here.json?.members ?? []).map((m) => m.seatNo).filter((n) => n != null));
    const seats = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => !taken.has(n)).sort(() => this.rng() - 0.5);
    for (const n of seats) {
      const r = await this.api('POST', '/api/v1/casino/roulette/wheel/seat', { seatNo: n }).catch(() => null);
      if (r?.ok) { this.rouletteSeat = n; return true; }
    }
    return false;
  }

  /**
   * 서버가 돌리는 룰렛 판에 rounds 번 건다 (사람과 같은 판). 베팅 시간 → 돌기 → 결과를 서버 상태로 따라간다.
   * 자리 표시는 15초면 끝나므로 기다리는 동안 계속 다시 보낸다. 돌려주는 값 { played, won }
   */
  async playRoulette(rounds, { maxMs = 6 * 60_000 } = {}) {
    let played = 0, won = 0, betRound = null;
    const until = this.now() + maxMs;
    for (let polls = 0; played < rounds && this.now() < until && polls < rounds * 60; polls++) { // 판당 최대 60번 묻기 (시계가 안 가도 끝남)
      if (this.places?.shouldYield('shop:casino')) { this.log('카지노에 사람이 몰려 먼저 나감'); break; }
      const st = await this.api('POST', '/api/v1/casino/roulette/wheel/presence').catch(() => null);
      if (!st?.ok) break;
      const v = st.json ?? {};
      if (typeof v.phase !== 'string') break;
      if (betRound && v.roundId === betRound && v.phase === 'RESULT' && v.payout != null) {
        played++; won += Number(v.payout) || 0; betRound = null;
        this.log(`🎡 룰렛 ${v.roundNo}판 결과 ×${v.multiplier ?? '?'} · 받은 칩 ${v.payout}`);
      } else if (!betRound && v.phase === 'BETTING' && v.wager == null && v.roundId) {
        const bet = await this.api('POST', '/api/v1/casino/roulette/wheel/bets', { roundId: v.roundId, amount: WAGER }, { idem: true }).catch(() => null);
        if (bet?.ok) betRound = v.roundId;
        else if (bet?.json?.code === 'SEAT_REQUIRED' && !(await this.sitRoulette())) break;
      } else if (betRound && v.roundId !== betRound) {
        betRound = null; // 결과를 놓침 (판이 넘어감): 칩은 서버 원장에 그대로, 다음 판에 다시
      }
      await this.sleep(2500 + this.rng() * 1500);
    }
    return { played, won };
  }

  /** 카지노에 다녀온다 (강원아일랜드까지 실제 이동). 돈이 떨어진 적극적 성향은 섬에 남아 자금 순환을 시작한다 */
  async session(life) {
    const w = life.wander;
    if (!(await this.goToGangwon(life))) { this.blockedUntil = this.now() + 20 * 60_000; return { ok: false, failure: 'TRAVEL_FAILED', summary: '강원아일랜드 이동 실패', count: 0 }; }
    const toDoor = [...(this.isNear(w, GANGWON.landing) ? GANGWON.toShore : []), GANGWON.sellAt, ...GANGWON.toCasino, GANGWON.casinoDoor];
    if (life.travelAndWait && !(await this.walk(w, toDoor))) {
      this.blockedUntil = this.now() + 20 * 60_000;
      await this.leaveGangwon(life);
      return { ok: false, failure: 'TRAVEL_FAILED', summary: '카지노 문까지 못 감', count: 0 };
    }
    let result;
    try { result = await this.play(life); }
    catch (error) { result = { ok: false, failure: 'EXCEPTION', summary: `카지노 오류: ${error.message}`.slice(0, 200), count: 0 }; }
    const coins = this.loves ? await this.refreshCoins() : NaN;
    if (this.loves && !this.lossLimitReached() && Number.isFinite(coins) && coins < this.needed) {
      this.startFund();
      this.log(`카지노 돈 부족 (${coins}냥 < ${this.needed}냥) → 강원아일랜드에서 낚시로 모으기`);
      return { ...result, summary: `${result.summary} · 돈이 떨어져 낚시하러 감` };
    }
    await this.leaveGangwon(life);
    return result;
  }

  isNear(w, p, r = 3) { return Math.hypot(w.x - p.x, w.z - p.z) < r; }

  startFund() { if (!this.fund) this.fund = { trips: 0, empty: 0, startedAt: this.now() }; }
  endFund(why) {
    if (!this.fund) return;
    this.log(`자금 순환 끝: ${why}`);
    this.fund = null;
  }

  // ---------- 자금 순환: 낚시 → 판매 → (모이면) 카지노 ----------
  async fundSession(life) {
    const w = life.wander;
    this.startFund();
    if (this.lossLimitReached()) { this.endFund('오늘 손실 한도'); await this.leaveGangwon(life); return { ok: false, failure: 'DAILY_LOSS_LIMIT', summary: '오늘 카지노 손실 한도에 닿아 순환 중단', count: 0 }; }
    if (!(await this.goToGangwon(life))) {
      this.blockedUntil = this.now() + 20 * 60_000;
      return { ok: false, failure: 'TRAVEL_FAILED', summary: '강원아일랜드 이동 실패 (잠시 뒤 다시)', count: 0 };
    }
    this.fund.trips++;
    // 1) 바닷가 낚시터 (판매 카트 바로 앞)
    const spot = GANGWON.fishSpots[(this.fund.trips - 1) % GANGWON.fishSpots.length];
    const path = this.isNear(w, GANGWON.landing) ? [...GANGWON.toShore, spot] : [spot];
    if (!(await this.walk(w, path))) return this.fundFailed(life, 'TRAVEL_FAILED', '낚시터까지 못 감');
    const fishBefore = Number(life.fish) || 0;
    let fished = null;
    try { fished = await life.fishSession({ ...spot }); }
    catch (error) { fished = { ok: false, failure: 'EXCEPTION', summary: error.message }; }
    const caught = Math.max(0, (Number(life.fish) || 0) - fishBefore);
    // 2) 판매 카트 앞에서 판다 (기존 판매 API · 하루 판매 상한 그대로)
    let paid = 0, sold = 0, sellFail = null;
    if ((Number(life.fish) || 0) > 0 || caught > 0) {
      await this.walk(w, [GANGWON.sellAt]);
      await this.sleep(2000 + this.rng() * 3000);
      const r = await this.api('POST', '/api/v1/fishing/catches/sell-all', undefined, { idem: true }).catch(() => null);
      if (r?.ok) {
        paid = Number(r.json?.paidCoins ?? r.json?.totalPrice) || 0;
        sold = Number(r.json?.soldCount) || 0;
        life.fish = Number(r.json?.keptCount) || 0;
        if (Number.isFinite(Number(r.json?.coinBalance))) this.setCoins(Number(r.json.coinBalance));
        this.log(`카트에 ${sold}마리 팔아 +${paid}냥`);
      } else {
        sellFail = r?.json?.code ?? r?.status ?? 'network';
        if (r?.json?.code === 'FISH_EMPTY') life.fish = 0;
        this.log(`카트 판매 실패 (${sellFail})`);
      }
    }
    const coins = await this.refreshCoins();
    this.fund.empty = paid > 0 ? 0 : this.fund.empty + 1;
    const did = `낚시 ${caught}마리 · 판매 ${sold}마리 +${paid}냥`;
    // 3) 모였으면 카지노로 돌아가 다시
    if (Number.isFinite(coins) && coins >= this.resumeAt) {
      this.endFund(`목표 ${this.resumeAt}냥 모음 (${coins}냥)`);
      if (!(await this.walk(w, [GANGWON.sellAt, ...GANGWON.toCasino, GANGWON.casinoDoor]))) return this.fundFailed(life, 'TRAVEL_FAILED', '카지노로 못 돌아감');
      // 재방문 대기가 남았으면 카지노 문 앞에서 기다렸다가 들어간다 (설정값 revisitMinutes 를 넘지 않음)
      const wait = Math.min(this.revisitUntil - this.now(), this.settings.revisitMinutes * 60_000);
      if (wait > 0) { life.waiting = 'plan'; try { await this.sleep(wait); } finally { life.waiting = null; } }
      const played = await this.play(life).catch((error) => ({ ok: false, failure: 'EXCEPTION', summary: error.message, count: 0 }));
      const after = await this.refreshCoins();
      if (this.loves && !this.lossLimitReached() && Number.isFinite(after) && after < this.needed) {
        this.startFund();
        return { summary: `${did} → 카지노 복귀: ${played.summary} · 또 돈이 떨어짐`, count: caught + (played.count || 0), coins: paid + (played.coins || 0) };
      }
      await this.leaveGangwon(life);
      return { summary: `${did} → 카지노 복귀: ${played.summary}`, count: caught + (played.count || 0), coins: paid + (played.coins || 0), ...(played.ok === false ? { ok: false, failure: played.failure } : {}) };
    }
    // 4) 아직 모자람: 낚시 횟수 한도 · 연달아 빈손이면 포기하고 본섬으로 (다른 돈벌이로)
    if (this.fund.trips >= this.settings.fundTrips || this.fund.empty >= 2) {
      const empty = this.fund.empty >= 2;
      const why = empty ? '두 번 연달아 판 게 없음' : `낚시 ${this.fund.trips}번 했지만 ${this.resumeAt}냥 못 모음`;
      this.endFund(why);
      this.blockedUntil = this.now() + 3 * 60 * 60_000;
      await this.leaveGangwon(life);
      return { ok: false, failure: empty ? 'NO_FISH' : 'FUND_SHORT', summary: `${did} · ${why} → 본섬으로 (다른 돈벌이)`, count: caught, coins: paid };
    }
    if (fished?.ok === false && !caught) return { ok: false, failure: fished.failure ?? 'NO_FISH', summary: `${did} (${fished.summary ?? '못 잡음'}) · 다시 시도`, count: 0, coins: paid };
    return { summary: `${did} · ${coins}/${this.resumeAt}냥`, count: caught, coins: paid, ...(sellFail ? { ok: false, failure: 'SELL_FAILED' } : {}) };
  }

  async fundFailed(life, failure, summary) {
    if (this.fund && this.fund.trips >= this.settings.fundTrips) this.endFund(summary);
    this.blockedUntil = this.now() + 20 * 60_000;
    await this.leaveGangwon(life);
    return { ok: false, failure, summary, count: 0 };
  }

  /** 체크포인트 (재시작 복원) */
  export() { return { lastAt: this.lastAt, today: this.today, loss: this.loss, blockedUntil: this.blockedUntil, revisitUntil: this.revisitUntil, fund: this.fund }; }
  import(saved) {
    if (!saved || typeof saved !== 'object') return;
    if (Number.isFinite(saved.lastAt)) this.lastAt = saved.lastAt;
    if (saved.today?.day) this.today = { day: String(saved.today.day), n: Number(saved.today.n) || 0 };
    if (saved.loss?.day) this.loss = { day: String(saved.loss.day), net: Number(saved.loss.net) || 0 };
    if (Number.isFinite(saved.blockedUntil)) this.blockedUntil = saved.blockedUntil;
    if (Number.isFinite(saved.revisitUntil)) this.revisitUntil = saved.revisitUntil;
    if (saved.fund && this.loves) this.fund = { trips: Number(saved.fund.trips) || 0, empty: Number(saved.fund.empty) || 0, startedAt: Number(saved.fund.startedAt) || this.now() };
  }
}
