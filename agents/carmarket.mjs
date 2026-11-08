// ============================================================
//  🚗 플레이어 제작 자동차 거래 (터미널 3)
//
//  사람이 그리고 꾸민 차를 사람이 거래소에 올리면, 차에 관심 있는 에이전트가 예산 · 희소성 · 가격을 비교해 산다.
//  그 차를 섬의 "내 차"로 고르고(PUT /me/worlds/{id}/active-vehicle) 실제로 타고 다닌다 (runner: t:'vehicle' → 내 차 탐).
//
//  서버 원장: GET  /api/v1/market/vehicle-listings           매물 목록 (읽기)
//             POST /api/v1/market/vehicle-listings/{id}/purchase  결제 · 소유권 이전 · 동시 구매 한 명만 (VehicleMarketService)
//  시장 보호는 서버(AgentMarketGuard)가 정한다: 에이전트 매물 금지 · 새 매물 30분은 사람 먼저 · 가격 상한 · 지갑 절반 ·
//  하루 한 대 · 판매자 몰아주기 금지. 실행기도 같은 기준으로 먼저 걸러서 거절될 요청을 보내지 않는다.
//  실패: 409(이미 팔림 · 바뀜) 는 다음 매물, 403 정책 · 422 돈 부족은 하루 쉼. 같은 매물 재전송은 같은 Idempotency-Key.
// ============================================================
import { createHash } from 'node:crypto';
import { profileOf } from './lifestyle.mjs';

const CHECK_EVERY_MS = 6 * 60 * 60_000;    // 매물 보기 간격
const POLICY_REST_MS = 24 * 60 * 60_000;   // 정책 거절 · 돈 부족이면 하루 쉼
const HUMAN_FIRST_MS = 30 * 60_000;        // 서버 정책과 같게: 새 매물은 사람 먼저
export const MAX_PRICE = 20000;            // 서버 app.agents.vehicle-market.max-price 기본값과 같게

/** 같은 매물을 다시 사려 해도 같은 키 (재전송 · 재시작 뒤에도 한 번만 결제) */
export function purchaseKey(loginId, listingId) {
  const h = createHash('sha256').update(`car-market:${loginId}:${listingId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** 차 관심: 최종 차 목표가 있으면 관심 있음. 비싼 차 꿈일수록 조금 더 */
export function carInterest(card) {
  const goal = profileOf(card).carGoal?.final;
  if (!goal || goal === 'none') return 0;
  return goal === 'super' || goal === 'sporty' ? 1 : 0.6;
}

/**
 * 살 만한 매물 고르기 (순수 함수). 에이전트 매물 · 새 매물 · 비싼 매물 · 예산 밖은 뺀다.
 * 점수: 그린 차(희소) 우대 · 예산 대비 싼 것 우대 · 이름이 있는 차 조금 우대
 */
export function rankListings(items, { coins, now, agentNames = new Set(), maxPrice = MAX_PRICE }) {
  return (items ?? [])
    .filter((l) => l && l.status === 'ACTIVE' && Number(l.price) > 0)
    .filter((l) => !agentNames.has(l.sellerNickname))
    .filter((l) => Number(l.price) <= maxPrice && Number(l.price) * 2 <= coins)
    .filter((l) => !l.createdAt || Date.parse(l.createdAt) + HUMAN_FIRST_MS <= now)
    .map((l) => ({ l, score: (l.drawn ? 1.3 : 1) * (1 - Number(l.price) / Math.max(1, coins / 2)) + (l.name ? 0.1 : 0) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.l);
}

export class CarMarket {
  constructor({ card, api, log = () => {}, now = () => Date.now(), rng = Math.random, coins = () => null, budget = null,
    agentNames = new Set(), tracker = null, onEvent = () => {} }) {
    Object.assign(this, { card, api, log, now, rng, coins, budget, agentNames, tracker, onEvent });
    this.checkedAt = 0;
    this.restUntil = 0;
    this.worldId = null;
    this.last = null; // 마지막 결과 (관리자 · 테스트)
  }

  /** 지금 볼 차례인가: 차 관심 · 간격 · 쉼 · 이미 탈 차가 있으면 거의 안 봄 */
  due(hasVehicle) {
    const now = this.now();
    if (now < this.restUntil || now - this.checkedAt < CHECK_EVERY_MS) return false;
    const interest = carInterest(this.card);
    if (!interest) return false;
    return !hasVehicle || this.rng() < 0.05 * interest;
  }

  async seoulWorldId() {
    if (this.worldId) return this.worldId;
    const r = await this.api('GET', '/api/v1/worlds').catch(() => null);
    const list = Array.isArray(r?.json) ? r.json : Array.isArray(r?.json?.items) ? r.json.items : Array.isArray(r?.json?.worlds) ? r.json.worlds : [];
    this.worldId = list.find((w) => w.code === 'seoul-island')?.id ?? null;
    return this.worldId;
  }

  /** 한 번 둘러보고 마음에 들면 산다. 돌려주는 값 { ok, failure?, summary, vehicleAssetId? } (안 볼 차례면 null) */
  async tick({ hasVehicle = false } = {}) {
    if (!this.due(hasVehicle)) return null;
    this.checkedAt = this.now();
    const action = this.tracker?.begin('car_market', { source: 'goal', background: true }) ?? null;
    const result = await this.shop().catch((error) => ({ ok: false, failure: 'EXCEPTION', summary: `차 거래 오류: ${error.message}`.slice(0, 200) }));
    this.last = result;
    if (action) {
      if (result.skipped) this.tracker.cancel(action, 'NOTHING_TO_BUY', result.summary);
      else this.tracker.settle(action, result);
    }
    this.log(`🚗 ${result.summary}`);
    return result;
  }

  /**
   * 산 차를 내 차로 고른다. 그린 차(DRAWN_VEHICLE)는 섬 차 선택(active-vehicle · VEHICLE 만 받음)이 아니라
   * 그린 탈것 소환 선택(PUT /me/drawn-vehicles/{id}/active)으로 — 사람 화면의 차고와 같은 길
   */
  async equip(asset, drawn) {
    if (drawn) return this.api('PUT', `/api/v1/me/drawn-vehicles/${encodeURIComponent(asset)}/active`).catch(() => null);
    const worldId = await this.seoulWorldId();
    return worldId ? this.api('PUT', `/api/v1/me/worlds/${worldId}/active-vehicle`, { vehicleAssetId: asset }).catch(() => null) : null;
  }

  /**
   * 차 팔기 (작업지시 4번 "만든 차 · 보유 차를 거래소에 판매"): 지금 타는 차가 아닌 판매 가능 차가 있고 열린 매물이 없으면
   * 한 대를 시세(같은 티어 매물 중간값, 없으면 기본값)의 90~110% 로 내놓는다. 판매 · 정산 · 소유권 이전은 서버 거래소 원장.
   */
  async sellSpare({ activeIds = [] } = {}) {
    const mine = await this.api('GET', '/api/v1/me/market/vehicles').catch(() => null);
    if (!mine?.ok) return null;
    const items = Array.isArray(mine.json?.items) ? mine.json.items : [];
    if (items.some((v) => v.listing)) return null; // 이미 하나 팔고 있음
    const spare = items.find((v) => v.sellable && !v.listing && !activeIds.includes(v.vehicleAssetId));
    if (!spare) return null;
    const market = await this.api('GET', '/api/v1/market/vehicle-listings?size=50').catch(() => null);
    const price = askPrice(market?.json?.items, spare, this.rng);
    const r = await this.api('POST', '/api/v1/market/vehicle-listings', { vehicleAssetId: spare.vehicleAssetId, price }, { idem: true }).catch(() => null);
    const ok = !!r?.ok;
    this.onEvent('car_market.listed', { vehicleAssetId: spare.vehicleAssetId, price, ok });
    this.log(ok ? `🚗 안 타는 차를 ${price}냥에 거래소에 내놓음` : `차 내놓기 실패 (${r?.json?.code ?? r?.status ?? 'network'})`);
    return ok ? { ok: true, price, vehicleAssetId: spare.vehicleAssetId, serverProof: { listingId: r.json?.id ?? null, price } } : { ok: false, failure: r?.json?.code ?? 'FAILED' };
  }

  async listingVersion(listing) {
    const v = Number(listing?.listingVersion);
    if (Number.isSafeInteger(v) && v > 0) return v;
    const d = await this.api('GET', `/api/v1/market/vehicle-listings/${encodeURIComponent(listing.id)}`).catch(() => null);
    const w = Number(d?.json?.listingVersion);
    return Number.isSafeInteger(w) && w > 0 ? w : null;
  }

  async shop() {
    const coins = Number(this.coins());
    if (!Number.isFinite(coins) || coins <= 0) return { skipped: true, summary: '지갑을 몰라 차 매물을 안 봄' };
    const r = await this.api('GET', '/api/v1/market/vehicle-listings?size=30').catch(() => null);
    if (!r?.ok) return { ok: false, failure: r ? 'CONTENT_LOCKED' : 'NETWORK', summary: `차 거래소를 못 엶 (${r?.json?.code ?? r?.status ?? 'network'})` };
    const ranked = rankListings(r.json?.items, { coins, now: this.now(), agentNames: this.agentNames });
    if (!ranked.length) return { skipped: true, summary: '살 만한 제작 차 매물이 없음' };
    for (const listing of ranked.slice(0, 3)) {
      const price = Number(listing.price);
      if (this.budget && !this.budget.canSpend(price)) return { skipped: true, summary: `이번 주 지출 한도로 ${price}냥 차는 다음에` };
      // 서버는 판매 글 버전(ETag)을 If-Match 로 받아야 판다 (428 IF_MATCH_REQUIRED). 목록에 버전이 없으면 상세를 읽는다
      const version = await this.listingVersion(listing);
      const buy = await this.api('POST', `/api/v1/market/vehicle-listings/${encodeURIComponent(listing.id)}/purchase`, undefined,
        { idem: true, key: purchaseKey(this.card.loginId ?? this.card.nickname, listing.id), headers: version ? { 'If-Match': `"${version}"` } : {} }).catch(() => null);
      if (buy?.ok) {
        const asset = buy.json?.vehicleAssetId ?? listing.vehicleAssetId;
        const chose = await this.equip(asset, !!listing.drawn);
        this.onEvent('car_market.bought', { listingId: listing.id, price, drawn: !!listing.drawn, active: !!chose?.ok });
        const name = listing.name ? `「${listing.name}」` : '제작 차';
        return { ok: true, coins: -price, ...(listing.drawn ? { drawnVehicleId: asset } : { vehicleAssetId: asset }),
          serverProof: { tradeId: buy.json?.tradeId ?? null, listingId: listing.id, price },
          worldProof: { activeVehicle: !!chose?.ok, vehicleAssetId: asset },
          summary: `${listing.sellerNickname ?? '유저'}님의 ${name}를 ${price}냥에 사서 ${chose?.ok ? '내 차로 고름' : '보관 (내 차 고르기 실패)'}` };
      }
      const code = buy?.json?.code ?? null;
      if (buy?.status === 409 || buy?.status === 404) { this.log(`매물 ${listing.id} 이미 팔림 · 바뀜 → 다른 매물`); continue; } // 동시 구매: 한 명만 성공
      if (buy?.status === 403 || buy?.status === 422) {
        this.restUntil = this.now() + POLICY_REST_MS;
        return { ok: false, failure: buy.status === 422 ? 'INSUFFICIENT_COIN' : 'FORBIDDEN', summary: `차 구매 거절 (${code ?? buy.status}) → 하루 쉼` };
      }
      return { ok: false, failure: buy ? 'SERVER_ERROR' : 'NETWORK', summary: `차 구매 실패 (${code ?? buy?.status ?? 'network'})` };
    }
    return { ok: false, failure: 'CONFLICT', summary: '고른 매물이 모두 먼저 팔림' };
  }
}

/** 내놓을 값: 같은 티어 매물 값의 중간값 × 0.9~1.1 (같은 티어가 없으면 전체 중간값, 그것도 없으면 2000냥) · 100~1,000,000 */
export function askPrice(listings, vehicle, rng = Math.random) {
  const rows = Array.isArray(listings) ? listings.filter((l) => Number(l?.price) > 0) : [];
  const same = vehicle?.tier?.code ? rows.filter((l) => l.tier?.code === vehicle.tier.code) : [];
  const pool = (same.length ? same : rows).map((l) => Number(l.price)).sort((a, b) => a - b);
  const mid = pool.length ? pool[Math.floor(pool.length / 2)] : 2000;
  return Math.max(100, Math.min(1_000_000, Math.round(mid * (0.9 + rng() * 0.2))));
}
