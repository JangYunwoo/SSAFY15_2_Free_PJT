// ============================================================
//  목표 관리자와 반응형 재계획 (로드맵 6단계, docs/designs/agent-goals.md)
//
//  장기 목표(내 집 · 차 · 메인스토리 · 친구) → 중기(계약금 모으기 · 사기 · 다음 막) → 단기(오늘 수입) → 행동.
//  완료 · 포기 조건은 서버가 원장으로 판정한다 (PUT/GET /api/v1/agent/goals). 실행기는 바뀐 가지만 다시 보낸다.
//  돈 · 시간 · 선행 조건을 계산하고, 실패하면 원인을 구조화해 남기고 그 가지만 다른 길로 바꾼다.
//  목표끼리 돈이 겹치면 우선순위가 높은 저축 목표 하나만 돈을 묶어 둔다 (작은 소비는 남는 돈에서만).
// ============================================================

const DAY_MS = 24 * 60 * 60_000;
const DEFAULT_DAILY_INCOME = 3000;   // 수입 기록이 없을 때 하루에 모을 수 있다고 보는 냥
const ACTS = ['PROLOGUE', 'ACT1', 'ACT2', 'ACT3', 'ACT4', 'ACT5', 'FINALE', 'FREE_PLAY'];
const EARNING = new Set(['fishing', 'farming', 'minigame', 'sell']);
/** '맛집'의 집은 집이 아니다 */
export const WANTS_HOME = /(?<!맛)집|아파트|하우스|home/i;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dayKey = (now) => new Date(now).toISOString().slice(0, 10);

/** 카드(꿈 · 성향)로 장기 목표를 정한다. 우선순위: 꿈 > 스토리 성향 > 사교 성향 */
/**
 * 목표 종류(card.goalTypes, 2026-11-07) → 장기 목표. 여러 종류를 섞어 가질 수 있다 (예: 물고기 도감 + 집 사기).
 * 완료 조건은 서버가 원장으로 판정할 수 있는 것만 쓴다. 탐험은 원장 지표가 없어 행동 가중치로만 쓴다.
 */
/** 수산생물 도감 전체 종 수 (backend fish-catalog.v2.json · 물고기 · 갑각류 · 두족류) — 도감 목표는 전체 수집 */
export const FISH_DEX_TOTAL = 200;

export const GOAL_TYPE_LONGS = Object.freeze({
  RICH: { key: 'long.rich', kind: 'savings', title: '돈 많이 벌기', doneWhen: { coinsAtLeast: 100000 }, priority: 85 },
  EFFICIENT: { key: 'long.efficient', kind: 'savings', title: '적당히 벌고 쉬기', doneWhen: { coinsAtLeast: 20000 }, priority: 50 },
  FASHIONISTA: { key: 'long.fashion', kind: 'fashion', title: '옷 모으기 (코디 8벌)', doneWhen: { outfitsAtLeast: 8 }, priority: 75 },
  FURNITURE: { key: 'long.furniture', kind: 'furniture', title: '집 꾸미기 (가구 15개)', doneWhen: { furnitureAtLeast: 15 }, priority: 75 },
  GAME_ADDICT: { key: 'long.games', kind: 'minigame_master', title: '미니게임 고수 (200판)', doneWhen: { minigamePlaysAtLeast: 200 }, priority: 80 },
  GAMBLER: { key: 'long.jackpot', kind: 'jackpot', title: '카지노 대박', doneWhen: { coinsAtLeast: 50000 }, priority: 70 },
  FISH_DEX: { key: 'long.fishdex', kind: 'fish_dex', title: `수산생물 도감 채우기 (전체 ${FISH_DEX_TOTAL}종)`, doneWhen: { fishSpeciesAtLeast: FISH_DEX_TOTAL }, priority: 80 },
  HOME_OWNER: { key: 'long.home', kind: 'own_home', title: '내 집 마련', doneWhen: { homesAtLeast: 1 }, priority: 90 },
  CAR_LOVER: { key: 'long.car', kind: 'own_car', title: '내 차 갖기', doneWhen: { vehiclesAtLeast: 1 }, priority: 90 },
  STORY: { key: 'long.story', kind: 'story_complete', title: '메인스토리 끝까지', doneWhen: { storyActAtLeast: 'FINALE' }, priority: 90 },
  SOCIAL: { key: 'long.friends', kind: 'make_friends', title: '친구 많이 사귀기', doneWhen: { friendsAtLeast: 8 }, priority: 75 },
});

/** 목표 종류 → 활동 가중치 (life.mjs 가 곱한다). 여러 종류면 곱하되 한 활동은 3배를 넘지 않는다 */
export const GOAL_TYPE_WEIGHTS = Object.freeze({
  RICH: { fishing: 1.5, farming: 1.4, minigame: 1.2, explore: 0.8 },
  EFFICIENT: { fishing: 1.3, explore: 0.7, social: 0.9 },
  FASHIONISTA: { shopping: 2, explore: 1.1 },
  FURNITURE: { shopping: 1.6, home: 1.8 },
  GAME_ADDICT: { minigame: 2.2, kart: 1.8, fishing: 0.8 },
  GAMBLER: { casino: 2.5, minigame: 1.3 },
  FISH_DEX: { fishing: 2.2 },
  HOME_OWNER: { fishing: 1.2, farming: 1.2 },
  CAR_LOVER: { minigame: 1.2, fishing: 1.1 },
  STORY: { story: 1.6 },
  SOCIAL: { social: 1.8, chat: 1.8 },
  EXPLORER: { explore: 2, walk: 1.4 },
});

export function goalTypeMultiplier(card = {}, activity) {
  const types = Array.isArray(card.goalTypes) ? card.goalTypes : [];
  let m = 1;
  for (const t of types) m *= GOAL_TYPE_WEIGHTS[t]?.[activity] ?? 1;
  return clamp(m, 0.5, 3);
}

/** 효율형은 하루 벌 목표를 덜 잡고 일찍 쉰다 (life · 루틴이 참고) */
export function effortOf(card = {}) {
  const types = Array.isArray(card.goalTypes) ? card.goalTypes : [];
  if (types.includes('EFFICIENT')) return 0.6;
  if (types.includes('RICH')) return 1.3;
  return 1;
}

export function longGoals(card = {}) {
  const types = Array.isArray(card.goalTypes) ? card.goalTypes.filter((t) => GOAL_TYPE_LONGS[t] || t === 'EXPLORER') : [];
  if (!types.length) return wishGoals(card);
  const out = [];
  for (const t of types) {
    const g = GOAL_TYPE_LONGS[t];
    if (g && !out.some((x) => x.key === g.key)) out.push({ ...g, level: 'long' });
  }
  // 가구는 집이 있어야 놓을 수 있다
  if (types.includes('FURNITURE') && !out.some((g) => g.kind === 'own_home')) out.push({ ...GOAL_TYPE_LONGS.HOME_OWNER, level: 'long', priority: 70 });
  if (!out.some((g) => g.kind === 'story_complete')) {
    const stats = card.stats ?? {};
    out.push({ key: 'long.story', level: 'long', kind: 'story_complete', title: '메인스토리 끝까지', doneWhen: { storyActAtLeast: 'FINALE' }, priority: clamp(30 + Math.round((Number(stats.story) || 50) / 3), 0, 70) });
  }
  return out;
}

function wishGoals(card = {}) {
  const wish = String(card.wish ?? '');
  const stats = card.stats ?? {};
  const out = [];
  if (WANTS_HOME.test(wish)) out.push({ key: 'long.home', level: 'long', kind: 'own_home', title: '내 집 마련', doneWhen: { homesAtLeast: 1 }, priority: 90 });
  if (/차|슈퍼카|자동차|car/i.test(wish)) out.push({ key: 'long.car', level: 'long', kind: 'own_car', title: /슈퍼카/.test(wish) ? '슈퍼카까지 차 갖기' : '내 차 갖기', doneWhen: { vehiclesAtLeast: 1 }, priority: 90 });
  if (/레이싱|1등|우승/.test(wish)) out.push({ key: 'long.racing', level: 'long', kind: 'racing_practice', title: '레이싱 실력 쌓기', doneWhen: { minigamePlaysAtLeast: 30 }, priority: 85 });
  out.push({ key: 'long.story', level: 'long', kind: 'story_complete', title: '메인스토리 끝까지', doneWhen: { storyActAtLeast: 'FINALE' }, priority: clamp(40 + Math.round((Number(stats.story) || 50) / 2), 0, 95) });
  if ((Number(stats.social) || 0) >= 55) out.push({ key: 'long.friends', level: 'long', kind: 'make_friends', title: '친구 사귀기', doneWhen: { friendsAtLeast: 5 }, priority: 40 + Math.round((Number(stats.social) || 50) / 4) });
  if (!out.some((g) => ['own_home', 'own_car'].includes(g.kind))) out.push({ key: 'long.savings', level: 'long', kind: 'savings', title: '여유 자금 모으기', doneWhen: { coinsAtLeast: 20000 }, priority: 50 });
  return out;
}

/** 살 집 고르기: 위험 감수 성향이 높을수록 비싼 쪽, 낮으면 싼 쪽 (가격순 목록에서 위치) */
export function pickHome(homes = [], card = {}) {
  const ok = homes.filter((h) => h.status === 'AVAILABLE' && !((h.requirements?.blockers) ?? []).some((b) => b !== 'INSUFFICIENT_COIN'))
    .sort((a, b) => Number(a.price) - Number(b.price));
  if (!ok.length) return null;
  const risk = clamp(Number(card.risk) || 50, 0, 100) / 100;
  return ok[Math.min(ok.length - 1, Math.floor(risk * Math.min(3, ok.length)))];
}

export function pickCar(models = [], card = {}) {
  const ok = models.filter((m) => !m.owned && !m.starter && Number(m.price) > 0).sort((a, b) => Number(a.price) - Number(b.price));
  if (!ok.length) return null;
  const wantsSuper = /슈퍼카/.test(card.wish ?? '');
  return wantsSuper ? ok[Math.min(1, ok.length - 1)] : ok[0]; // 슈퍼카 목표는 바로 최고가가 아니라 중간 차부터
}

/**
 * 장기 목표 하나 → 중기 목표 (돈 · 선행 조건 계산).
 * state: { coins, homes:[…], models:[…], act, dailyIncome }
 */
export function expand(long, state, card = {}) {
  const coins = Number(state.coins) || 0;
  if (long.kind === 'own_home') {
    const home = pickHome(state.homes, card);
    if (!home) return [{ key: 'mid.home.wait', parentKey: long.key, level: 'mid', kind: 'wait_listing', title: '살 수 있는 집 기다리기', priority: long.priority - 5 }];
    const price = Number(home.price);
    const saver = (Number(card.saving) || 50) >= 60;
    // 저축형은 현금으로(85%), 아니면 계약금 20% + 대출 (대출 상환 가능성은 서버 대출 심사가 판단)
    const path = state.homePath ?? (saver ? 'cash' : 'mortgage');
    const target = Math.ceil(price * (path === 'cash' ? 1 / 0.85 : 0.2));
    const parcel = { parcelId: home.parcelId, price, name: home.name, path };
    return coins >= target
      ? [{ key: `mid.home.buy.${path}`, parentKey: long.key, level: 'mid', kind: 'buy_home', title: `${home.name} 사기`, params: parcel, doneWhen: { homesAtLeast: 1 }, abandonWhen: { failuresAtLeast: 5 }, priority: long.priority }]
      : [{ key: `mid.home.save.${path}`, parentKey: long.key, level: 'mid', kind: 'save_coins', title: `${home.name} ${path === 'cash' ? '현금' : '계약금'} ${target}냥 모으기`,
        params: { ...parcel, target }, doneWhen: { coinsAtLeast: target }, priority: long.priority }];
  }
  if (long.kind === 'own_car') {
    const car = pickCar(state.models, card);
    if (!car) return [];
    const target = Math.ceil(Number(car.price) / 0.7);
    const params = { modelCode: car.modelCode, price: Number(car.price), name: car.name ?? car.modelCode };
    return coins >= target
      ? [{ key: 'mid.car.buy', parentKey: long.key, level: 'mid', kind: 'buy_car', title: `${params.name} 사기`, params, doneWhen: { vehiclesAtLeast: 1 }, abandonWhen: { failuresAtLeast: 5 }, priority: long.priority }]
      : [{ key: 'mid.car.save', parentKey: long.key, level: 'mid', kind: 'save_coins', title: `${params.name} 살 돈 ${target}냥 모으기`, params: { ...params, target }, doneWhen: { coinsAtLeast: target }, priority: long.priority }];
  }
  if (long.kind === 'story_complete') {
    const i = Math.max(0, ACTS.indexOf(state.act ?? 'PROLOGUE'));
    const next = ACTS[Math.min(ACTS.length - 2, i + 1)];
    return [{ key: `mid.story.${next.toLowerCase()}`, parentKey: long.key, level: 'mid', kind: 'story_progress', title: `${next}까지 진행`, params: { from: state.act ?? 'PROLOGUE' }, doneWhen: { storyActAtLeast: next }, priority: long.priority }];
  }
  if (long.kind === 'savings' || long.kind === 'jackpot') {
    return [{ key: long.key === 'long.savings' ? 'mid.savings.step' : `mid.${long.key.slice(5)}.step`, parentKey: long.key, level: 'mid', kind: 'save_coins', title: '다음 5000냥 모으기', params: { target: coins + 5000 }, doneWhen: { coinsAtLeast: coins + 5000 }, priority: long.priority }];
  }
  return [];
}

/** 저축 중기 목표가 있으면 오늘 벌 만큼의 단기 목표 (마감: 오늘 끝) */
export function shortGoal(mids, state, now) {
  const save = mids.filter((m) => m.kind === 'save_coins').sort((a, b) => b.priority - a.priority)[0];
  if (!save) return null;
  const coins = Number(state.coins) || 0;
  const gap = Math.max(0, Number(save.params.target) - coins);
  if (!gap) return null;
  const daily = Math.max(500, Number(state.dailyIncome) || DEFAULT_DAILY_INCOME);
  const days = Math.max(1, Math.ceil(gap / daily));
  const today = Math.min(gap, Math.max(500, Math.round(gap / days)));
  const endOfDay = new Date(Math.floor(now / DAY_MS) * DAY_MS + DAY_MS).toISOString();
  return { key: `short.earn.${dayKey(now)}`, parentKey: save.key, level: 'short', kind: 'earn_today', title: `오늘 ${today}냥 벌기`,
    params: { target: coins + today, etaDays: days }, doneWhen: { coinsAtLeast: coins + today }, abandonWhen: { deadlineAt: endOfDay }, priority: save.priority };
}

export class Planner {
  constructor({ card, api, log = () => {}, now = () => Date.now() }) {
    Object.assign(this, { card, api, log, now });
    this.sent = new Map();   // key → 마지막으로 보낸 내용 (바뀐 가지만 다시 보냄)
    this.tree = [];          // 서버가 판정한 목표 나무
    this.homePath = null;    // 집을 사는 길 (현금 → 실패 반복 시 대출로 바꿈)
  }

  /** 상태로 목표 나무를 만들고, 바뀐 것만 올리고, 서버 판정을 받아 온다 */
  async sync(state) {
    const specs = this.build(state);
    const changed = specs.filter((s) => JSON.stringify(s) !== this.sent.get(s.key));
    if (changed.length) {
      const r = await this.api('PUT', '/api/v1/agent/goals', { goals: changed }).catch(() => null);
      if (r?.ok) for (const s of changed) this.sent.set(s.key, JSON.stringify(s));
    }
    const g = await this.api('GET', '/api/v1/agent/goals').catch(() => null);
    if (g?.ok && Array.isArray(g.json?.goals)) this.tree = g.json.goals;
    return { changed: changed.length, goals: this.tree.length };
  }

  build(state) {
    const longs = longGoals(this.card);
    const mids = longs.flatMap((l) => expand(l, { ...state, homePath: this.homePath }, this.card));
    const short = shortGoal(mids, state, this.now());
    return [...longs, ...mids, ...(short ? [short] : [])].map(({ params = {}, doneWhen = {}, abandonWhen = {}, parentKey = null, ...rest }) =>
      ({ ...rest, parentKey, params, doneWhen, abandonWhen }));
  }

  active(kind = null) {
    return this.tree.filter((g) => ['ACTIVE', 'BLOCKED'].includes(g.status) && (!kind || g.kind === kind));
  }

  /** 목표끼리 돈 겹침: 가장 우선인 저축 목표 하나만 돈을 묶는다. 작은 소비는 이 돈을 뺀 나머지에서 */
  reserve(coins) {
    const [save] = this.active('save_coins').sort((a, b) => b.priority - a.priority);
    if (!save) return 0;
    return Math.min(Number(coins) || 0, Number(save.params?.target) || 0);
  }

  spendable(coins) { return Math.max(0, (Number(coins) || 0) - this.reserve(coins)); }

  /** 지금 해야 할 큰 결정 (사기 목표가 열렸으면 그것) */
  preferredAction() {
    const buy = this.active().filter((g) => ['buy_home', 'buy_car'].includes(g.kind) && g.status === 'ACTIVE').sort((a, b) => b.priority - a.priority)[0];
    if (!buy) return null;
    if (buy.kind === 'buy_car') return 'buy_car';
    return buy.params?.path === 'mortgage' ? 'mortgage_home' : 'buy_home';
  }

  /** 단기 목표가 있으면 돈 버는 활동을 더 고른다 (행동 선택기 곱셈 가중치) */
  activityBias(activity) {
    if (!this.active('earn_today').length) return 1;
    if (EARNING.has(activity)) return 1.3;
    if (activity === 'explore') return 0.8;
    return 1;
  }

  /** 큰 결정 실패를 해당 목표에 원인 코드로 남기고, 집 현금 구매가 거듭 막히면 대출 길로 바꾼다 (부분 재계획) */
  async recordFailure(actionId, code, detail) {
    const kind = { buy_home: 'buy_home', mortgage_home: 'buy_home', buy_car: 'buy_car' }[actionId];
    if (!kind) return null;
    const goal = this.active(kind)[0];
    if (!goal) return null;
    const r = await this.api('POST', `/api/v1/agent/goals/${goal.id}/failures`, { code, detail, action: actionId }).catch(() => null);
    if (kind === 'buy_home' && goal.params?.path === 'cash' && (r?.json?.status === 'ABANDONED' || code === 'INSUFFICIENT_COIN')) {
      this.homePath = 'mortgage';
      this.log('집: 현금 구매가 막혀 계약금 + 대출 길로 다시 계획');
    }
    return r?.json ?? null;
  }
}
