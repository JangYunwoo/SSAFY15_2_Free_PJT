// ============================================================
//  집 · 차 · 옷 생활 목표 (로드맵 15단계, docs/designs/agent-population.md)
//    - 집: 지금 돈으로 살 수 있는 가장 싼 집을 바로 사지 않는다. 프로필의 집 종류 · 가격대 안에서 취향대로 하나를 정하고,
//      계약금(20%)을 모은 뒤 사거나, 대출 성향 · 주간 수입으로 갚을 수 있을 때만 대출을 낀다.
//    - 차: 최종 목표 등급(실용 · 스포티 · 슈퍼카)을 두고, 오래 걸리면 중간 차를 먼저 산다. 같은 최고가 차로 몰리지 않게 취향 해시로 고른다.
//    - 큰 구매 직후 3일은 같은 종류를 다시 사지 않는다. 가구는 취향 순서대로, 옷은 코디 세트로 저장해 활동마다 갈아입는다.
// ============================================================
import { createHash } from 'node:crypto';
import { WANTS_HOME } from './planner.mjs';

export const BIG_COOLDOWN_MS = 3 * 24 * 60 * 60_000;
const DOWN_PAYMENT = 0.2;
const MORTGAGE_WEEKS = 8;          // 대출을 이 주 안에 갚는다고 보고 상환 가능성 확인
const REPAY_SHARE = 0.4;           // 주간 수입의 이만큼까지만 상환에 쓴다
const INTERMEDIATE_IF_DAYS = 14;   // 최종 차까지 이보다 오래 걸리면 중간 차 먼저

/** 이름 · 물건마다 고정된 0~1 취향 (에이전트마다 다른 집 · 차 · 가구를 고르게) */
export function taste(name, key) {
  const h = createHash('sha256').update(`${name}|${key}`).digest();
  return h.readUInt32BE(0) / 0xffffffff;
}

/** 카드에 프로필이 없으면 꿈 · 성향으로 무난한 기본값 (옛 카드) */
export function profileOf(card = {}) {
  const p = card.profile ?? {};
  const wish = String(card.wish ?? '');
  const saving = Number(card.saving) || 50, risk = Number(card.risk) || 50;
  return {
    homeGoal: p.homeGoal ?? { type: /아파트/.test(wish) ? 'apartment' : 'any', tier: saving >= 70 ? 'mid' : 'starter' },
    carGoal: p.carGoal ?? { final: /슈퍼카/.test(wish) ? 'super' : /레이싱/.test(wish) ? 'sporty' : /차/.test(wish) ? 'practical' : 'none',
      intermediate: /슈퍼카/.test(wish) },
    loanTolerance: p.loanTolerance ?? (risk <= 30 ? 'none' : risk >= 70 ? 'bold' : 'safe'),
    spendingStyle: p.spendingStyle ?? (saving >= 70 ? 'saver' : saving <= 35 ? 'spender' : 'balanced'),
    favorites: p.favorites ?? [], rare: p.rare ?? [], repeatLimit: p.repeatLimit ?? 3, novelty: p.novelty ?? 0.2,
    activeHours: p.activeHours ?? null,
  };
}

export function wantsHome(card) { return WANTS_HOME.test(card.wish || '') || card.profile?.homeGoal?.tier === 'premium'; }

const TIER_RANGE = { starter: [0, 0.34], mid: [0.33, 0.67], premium: [0.66, 1.01] };

/** 가격 순 목록에서 등급 구간 (비면 가장 가까운 쪽) */
function band(sorted, tier) {
  if (!sorted.length) return [];
  const [a, b] = TIER_RANGE[tier] ?? TIER_RANGE.starter;
  const from = Math.floor(sorted.length * a), to = Math.max(from + 1, Math.ceil(sorted.length * b));
  return sorted.slice(Math.min(from, sorted.length - 1), Math.min(to, sorted.length));
}

const isApartment = (h) => /APART|아파트|TOWER|타워/i.test(`${h.propertyClass ?? ''} ${h.name ?? ''} ${h.classDisplayName ?? ''}`);

/**
 * 집 고르기 → { home, mode: 'buy'|'mortgage'|'save', loanAmount?, reason } 또는 null
 * dailyIncome: 최근 하루 평균 벌이 (상환 가능성 확인)
 */
export function chooseHome({ homes = [], card = {}, coin = 0, dailyIncome = 0, story = false }) {
  const prof = profileOf(card);
  let pool = homes.filter((x) => x.status === 'AVAILABLE' && !((x.requirements?.blockers) || []).some((b) => b !== 'INSUFFICIENT_COIN') && Number(x.price) > 0);
  if (!pool.length) return null;
  const type = prof.homeGoal.type;
  const typed = type === 'apartment' ? pool.filter(isApartment) : type === 'house' ? pool.filter((h) => !isApartment(h)) : pool;
  if (typed.length) pool = typed;
  // 유지비가 수입보다 크면 그 집은 빼기 (순수익이 음수인데 하루 벌이로 못 메우면)
  const affordableUpkeep = pool.filter((h) => !(Number(h.netIncomePerMinute) < 0 && Math.abs(Number(h.netIncomePerMinute)) * 60 * 24 > Math.max(1, dailyIncome)));
  if (affordableUpkeep.length) pool = affordableUpkeep;
  const sorted = [...pool].sort((a, b) => Number(a.price) - Number(b.price));
  // 스토리 "첫 집"은 가장 낮은 등급에서, 그 밖에는 프로필 등급 안에서 취향대로
  const tierPool = band(sorted, story ? 'starter' : prof.homeGoal.tier);
  const home = [...tierPool].sort((a, b) => taste(card.nickname, a.parcelId) - taste(card.nickname, b.parcelId))[0];
  const price = Number(home.price);
  if (coin >= price * 0.85) return { home, mode: 'buy', reason: `${prof.homeGoal.tier} 가격대에서 고른 집, 돈이 충분함` };
  if (coin >= price * DOWN_PAYMENT && prof.loanTolerance !== 'none') {
    const loanAmount = Math.ceil(price - coin * 0.7);
    const weeklyRepay = loanAmount / MORTGAGE_WEEKS;
    if (story || weeklyRepay <= dailyIncome * 7 * REPAY_SHARE || prof.loanTolerance === 'bold' && weeklyRepay <= dailyIncome * 7 * 0.6)
      return { home, mode: 'mortgage', loanAmount, reason: `계약금 ${Math.round(DOWN_PAYMENT * 100)}% 모음 · 주간 상환 ${Math.round(weeklyRepay)}냥 감당 가능` };
    return { home, mode: 'save', reason: `대출 상환(주 ${Math.round(weeklyRepay)}냥)이 수입에 비해 커서 더 모음` };
  }
  return { home, mode: 'save', reason: `계약금 ${Math.ceil(price * DOWN_PAYMENT)}냥까지 모으는 중` };
}

const CAR_BAND = { practical: 'starter', sporty: 'mid', super: 'premium' };

/** 차 고르기 → { car, stage: 'final'|'intermediate', reason } 또는 null (아직 살 때가 아님) */
export function chooseCar({ models = [], card = {}, coin = 0, dailyIncome = 0 }) {
  const prof = profileOf(card);
  const final = prof.carGoal.final;
  if (!final || final === 'none') return null;
  const all = models.filter((x) => !x.starter && Number(x.price) > 0).sort((a, b) => Number(a.price) - Number(b.price));
  const notOwned = all.filter((x) => !x.owned);
  if (!notOwned.length) return null;
  const goalBand = band(all, CAR_BAND[final]);
  // 같은 차로 몰리지 않게: 다른 에이전트가 적게 산 차(agentOwners · 매장 목록에만 있음) 먼저, 같으면 취향
  const spread = (a, b) => (Number(a.agentOwners) || 0) - (Number(b.agentOwners) || 0) || taste(card.nickname, a.modelCode) - taste(card.nickname, b.modelCode);
  const target = [...goalBand].filter((x) => !x.owned).sort(spread)[0];
  const ownsGoalTier = all.some((x) => x.owned && goalBand.includes(x));
  if (ownsGoalTier) return null; // 목표 등급 차가 있으면 더 사지 않는다
  if (target && Number(target.price) <= coin * 0.7) return { car: target, stage: 'final', reason: `${final} 목표 차를 살 돈이 모임` };
  const ownsAny = all.some((x) => x.owned);
  const days = target && dailyIncome > 0 ? (Number(target.price) - coin) / dailyIncome : Infinity;
  if (!ownsAny && (prof.carGoal.intermediate || days > INTERMEDIATE_IF_DAYS)) {
    const cap = Math.min(coin * 0.7, target ? Number(target.price) * 0.4 : coin * 0.7);
    const mid = notOwned.filter((x) => Number(x.price) <= cap && !goalBand.includes(x))
      .sort(spread)[0];
    if (mid) return { car: mid, stage: 'intermediate', reason: `최종 목표까지 ${Number.isFinite(days) ? Math.ceil(days) : '오래'}일 — 중간 차 먼저` };
  }
  return null;
}

/** 큰 구매 직후 같은 종류는 쉬기 */
export function cooled(lastAt, now) { return !Number.isFinite(lastAt) || now - lastAt >= BIG_COOLDOWN_MS; }

/** 집에 가구를 놓는 자리 (방 좌표, 놓은 순서대로) · 가구 욕심(FURNITURE)이면 15개, 아니면 6개까지 */
export const FURNITURE_SPOTS = Object.freeze([[-2, -2], [0, -2], [2, -2], [-2, 1], [0, 1], [2, 1], [-3, 3], [-1, 3], [1, 3], [3, 3], [-3, -4], [-1, -4], [1, -4], [3, -4], [0, 4]]);
export function furnitureLimit(card = {}) { return Array.isArray(card.goalTypes) && card.goalTypes.includes('FURNITURE') ? 15 : 6; }

/** 가구: 취향 순서대로 (모두 같은 순서로 같은 가구를 사지 않게), 이미 놓은 건 빼고 */
export function nextFurniture(catalog = [], house = [], card = {}, spendable = 0) {
  const placed = new Set(house.map((x) => x.itemId));
  return catalog.filter((item) => item.kind === 'furniture' && !item.reward && Number(item.price) > 0 && Number(item.price) <= spendable * 0.1 && !placed.has(item.id))
    .sort((a, b) => taste(card.nickname, a.id) - taste(card.nickname, b.id))[0] ?? null;
}

/** 코디 세트: 활동 · 장소 → 세트 이름 */
export const OUTFIT_SETS = ['평상복', '작업복', '외출복'];
export function outfitFor(activity, place = 'world') {
  if (['fishing', 'farming', 'sell'].includes(activity) || String(place).startsWith('farm')) return '작업복';
  if (['minigame', 'casino', 'together', 'explore'].includes(activity) || String(place).startsWith('mini')) return '외출복';
  return '평상복';
}
