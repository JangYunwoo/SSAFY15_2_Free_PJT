#!/usr/bin/env node
// 13번 작업 3장 — 30일 경제 시뮬레이션 (DB · 서버 없이 돈다)
//
//   node scripts/economy-sim.mjs              # 결과를 마크다운 표로 출력
//   node scripts/economy-sim.mjs --check      # 3-5 판정 기준을 하나라도 넘으면 exit 1
//   node scripts/economy-sim.mjs --json       # 시나리오 × 일별 집계 (p10/p50/p90) JSON
//   옵션: --seeds N (기본 model.simulation.seeds) · --days N · --seed BASE
//         --business-v2 on|off · --tax-v2 on|off (JSON 기본값 대신 — 플래그 비교용)
//         --farm-cap on|off (FARM_SALE_DAILY_CAP, 기본 = JSON softCaps) · --soft-cap on|off (DAILY_ACTIVE_SOFT_CAP)
//         --flyer on|off  사업 v2 홍보 전단 인쇄 (13번 5장, 기본 = JSON business.v2.flyer.enabled)
//         --vehicle-wear on|off  차 내구도 · 수리비 (13번 5장, VEHICLE_WEAR_ENABLED · JSON 기본 꺼짐)
//   값 시나리오 (10장 #10, 입력 JSON 은 안 바뀜 — 다음 값을 정할 때 비교용):
//         13번 값: --soft-cap-amount N · --soft-cap-over-bps N (DAILY_ACTIVE_SOFT_CAP_AMOUNT · _OVER_BPS)
//         고나현 제안: --farm-cap-amount N · --farm-cap-over-bps N (작물 하루 한도 · 넘은 부분 비율) · --crop-price-pct N (작물 판매가 %)
//                      --farm-expand-unit N (텃밭 확장 단가, crops.json expandPriceUnit) · --first-car-price N · --premium-price N
//                      --home-expansion N (프리미엄 뒤 자발적 집 확장 한 번, lateSinks.homeExpansion)
//
// 입력: shared/economy/economy-model.v1.json (+ shared/crops.json). 숫자를 여기 다시 적지 않는다.
// JSON 값과 코드 상수는 backend EconomyModelConsistencyTest 가 묶는다.
// 같은 시드면 몇 번을 돌려도 같은 결과다 (mulberry32).

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MODEL_PATH = 'shared/economy/economy-model.v1.json';
const FULL_BPS = 10_000;
const DAY_MINUTES = 1440;

// ---------- 순수 규칙 (테스트 대상) ----------

export function loadModel(root = ROOT) {
  const model = JSON.parse(readFileSync(join(root, MODEL_PATH), 'utf8'));
  model.farmCatalog = JSON.parse(readFileSync(join(root, model.farm.catalog), 'utf8'));
  return model;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** IncomeFatigue.bpsForStreak 와 같은 식. streak = 이번 판 전까지 같은 콘텐츠가 이어진 수. */
export function fatigueBps(streak, { freeRuns, stepBps, floorBps }) {
  if (streak < freeRuns) return FULL_BPS;
  return Math.max(floorBps, FULL_BPS - stepBps * (streak - freeRuns + 1));
}

/** IncomeFatigue.applyBps 와 같은 식 (내림). */
export function applyBps(amount, bps) {
  return amount <= 0 ? 0 : Math.floor((amount * bps) / FULL_BPS);
}

/** 하루 한도: 오늘 이미 받은 합계를 빼고 남은 만큼만. cap 이 null 이면 한도 없음. */
export function clampToCap(amount, usedToday, cap) {
  if (cap == null) return Math.max(0, amount);
  return Math.max(0, Math.min(amount, cap - usedToday));
}

/**
 * 소프트캡 (10장 #4, DailyActiveIncomeSoftCap.soft 와 같은 식): 기준까지 남은 만큼은 제값, 넘는 부분은 overBps (내림).
 * threshold 가 null 이면 그대로.
 */
export function softCap(amount, usedToday, threshold, overBps) {
  if (amount <= 0) return 0;
  if (threshold == null) return amount;
  const under = Math.min(amount, Math.max(0, threshold - usedToday));
  return under + Math.floor(((amount - under) * overBps) / FULL_BPS);
}

/** 숙련 분위 q(0~1) 의 시간당 수입: (0.1,p10) · (0.5,p50) · (0.9,p90) 를 잇는 선, 밖은 끝값. */
export function hourlyAt(hourly, q) {
  const pts = [[0.1, hourly.p10], [0.5, hourly.p50], [0.9, hourly.p90]];
  if (q <= pts[0][0]) return pts[0][1];
  if (q >= pts[2][0]) return pts[2][1];
  const [a, b] = q <= 0.5 ? [pts[0], pts[1]] : [pts[1], pts[2]];
  return a[1] + ((b[1] - a[1]) * (q - a[0])) / (b[0] - a[0]);
}

export function percentile(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((x, y) => x - y);
  const idx = (s.length - 1) * p;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

/**
 * BusinessSector.settle 와 같은 식. biz.taxV2 (= BUSINESS_TAX_V2, 13번 4-1):
 * true = 세금 · 순이익을 사업이 만든 돈(보너스 − 운영비 − 위약금)에만, false = 예전 식(이미 받은 매출까지 포함한 세전 이익).
 */
export function settleBusiness(biz, sectorKey, revenue, contractMet, assetValue = 0, taxV2 = biz.taxV2 !== false) {
  const sector = biz.sectors[sectorKey];
  const bonus = !contractMet ? 0 : sectorKey === 'REAL_ESTATE'
    ? Math.min(biz.rentCap, Math.floor((Math.max(0, assetValue) * biz.rentBps) / FULL_BPS))
    : Math.min(biz.bonusCap, Math.floor((revenue * biz.bonusBps) / FULL_BPS));
  const penalty = contractMet ? 0 : biz.penalty;
  const made = bonus - sector.weeklyOperatingCost - penalty;
  const beforeTax = taxV2 ? made : revenue + made;
  const tax = beforeTax > 0 ? Math.floor((beforeTax * biz.taxBps) / FULL_BPS) : 0;
  return { revenue, bonus, operatingCost: sector.weeklyOperatingCost, penalty, tax, netProfit: beforeTax - tax,
    coinDelta: made - tax };
}

/** BusinessV2Rules.salesCap 와 같은 식: 20 × (1 + (설비−1)×0.5) × (0.5 + 평판/100) × 사업장 × 미션. */
export function salesCapV2(v2, level, reputation, siteBps, missionsDone) {
  const lv = Math.max(1, Math.min(3, level)), rep = Math.max(0, Math.min(100, reputation));
  return Math.floor((v2.baseSales * (lv + 1) * (50 + rep) * Math.max(0, siteBps) * (missionsDone ? FULL_BPS : v2.missionsMissedBps))
    / (2 * 100 * FULL_BPS * FULL_BPS));
}

/**
 * BusinessV2Rules.settle 와 같은 식. 지갑 = 재고 원가 + 보너스 + 차익 − 운영비 − 포장비 − 위약금 − 세금 − 상한 삭감,
 * 순이익 = 지갑 − 재고 원가 (+ 예전 세금 식이면 매출). 수익 상한 = 설비 단계별 v2.profitCap.
 */
export function settleBusinessV2(biz, sectorKey, revenue, contractMet, { taxV2 = biz.taxV2 !== false, unitsSold = 0, stockValue = 0,
  markup = 0, level = 1, assetValue = 0 } = {}) {
  const sector = biz.sectors[sectorKey];
  const v2 = biz.v2;
  const bonus = !contractMet ? 0 : sectorKey === 'REAL_ESTATE'
    ? Math.min(biz.rentCap, Math.floor((Math.max(0, assetValue) * biz.rentBps) / FULL_BPS))
    : Math.min(biz.bonusCap, Math.floor(((revenue + stockValue) * biz.bonusBps) / FULL_BPS));
  const penalty = contractMet ? 0 : biz.penalty;
  const packagingCost = unitsSold * v2.packagingPerUnit;
  const made = bonus + markup - sector.weeklyOperatingCost - packagingCost - penalty;
  const beforeTax = taxV2 ? made : revenue + made;
  const tax = beforeTax > 0 ? Math.floor((beforeTax * biz.taxBps) / FULL_BPS) : 0;
  const profitCapCut = Math.max(0, made - tax - v2.profitCap[Math.max(1, Math.min(3, level))]);
  return { revenue, bonus, operatingCost: sector.weeklyOperatingCost, penalty, tax, stockValue, markup, packagingCost, profitCapCut,
    netProfit: (taxV2 ? 0 : revenue) + made - tax - profitCapCut, coinDelta: stockValue + made - tax - profitCapCut };
}

/** 농사: 행동 하나당 순수입이 가장 큰 작물 (씨앗 · 희귀 기대값 포함). 칸 하나는 한 번 들를 때 한 단계만 자란다. */
export function bestCrop(catalog) {
  let best = null;
  for (const c of catalog.crops) {
    const rareEv = c.rare ? (c.rare.chanceBp / FULL_BPS) * c.rare.sellPrice : 0;
    const cycleNet = c.sellPrice + rareEv - c.seedPrice;
    const perAction = cycleNet / c.stageSeconds.length;
    if (!best || perAction > best.perAction) best = { crop: c, cycleNet, perAction };
  }
  return best;
}

/** VehicleWear.repairCost 와 같은 식: 가격 × (100 − 내구도) × bps / 10,000, 올림 */
export function repairCost(wear, price, durability) {
  const missing = Math.max(0, 100 - durability);
  if (price <= 0 || missing === 0) return 0;
  return Math.ceil((price * missing * wear.repairBpsPerPoint) / FULL_BPS);
}

/** VehicleWear.afterRace 와 같은 식: racesPerWear 판째에 −wearStep (최소 floor) */
export function wearAfterRace(wear, durability, racesSinceWear) {
  return racesSinceWear + 1 >= wear.racesPerWear ? Math.max(wear.floor, durability - wear.wearStep) : durability;
}

export function farmExpandPrice(rules, plots) {
  return rules.expandPriceUnit * (plots - rules.basePlots + rules.expandStep);
}

/** 한 날의 시간당 실현 수입 1위 ÷ 2위 (수입원 2개 이상일 때). */
export function bestOverSecond(incomeBySource, minutesBySource) {
  const rates = Object.keys(incomeBySource)
    .filter((k) => (minutesBySource[k] ?? 0) > 0 && incomeBySource[k] > 0)
    .map((k) => incomeBySource[k] / minutesBySource[k])
    .sort((a, b) => b - a);
  if (rates.length < 2) return null;
  return rates[0] / rates[1];
}

/** 독점: 누적 수입 중 한 수입원 비중이 limit 초과인 항목. */
export function monopolies(incomeTotals, limit) {
  const total = Object.values(incomeTotals).reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  return Object.entries(incomeTotals).filter(([, v]) => v / total > limit).map(([k, v]) => ({ source: k, share: v / total }));
}

// ---------- 한 사람 30일 ----------

function randInt(rng, [lo, hi]) { return lo + Math.floor(rng() * (hi - lo + 1)); }
function randRange(rng, [lo, hi]) { return lo + rng() * (hi - lo); }
function add(map, key, v) { map[key] = (map[key] ?? 0) + v; }

export function simulatePlayer(model, scenario, seed, days = model.simulation.days) {
  const rng = mulberry32(seed);
  const q = randRange(rng, scenario.skill);
  const sources = Object.fromEntries(model.sources.map((s) => [s.key, s]));
  const runSources = model.sources.filter((s) => s.runMinutes);
  const rules = model.farmCatalog.farm;
  const crop = bestCrop(model.farmCatalog);
  const farmCfg = model.farm.assumption;
  const fat = model.fatigue;
  const biz = model.business;
  const soft = model.softCaps;
  const farmCapOn = !!soft?.FARM_SALE?.enabled;
  const activeCapOn = !!soft?.DAILY_ACTIVE_SOFT?.enabled;
  const activeReasons = new Set(soft?.DAILY_ACTIVE_SOFT?.reasons ?? []);
  // 넘은 부분 비율: 작물 한도(고나현 값) · 전체 소프트캡(13번 값)이 따로 (10장 #10)
  const farmOverBps = soft?.FARM_SALE?.overBps ?? FULL_BPS;
  const activeOverBps = soft?.DAILY_ACTIVE_SOFT?.overBps ?? FULL_BPS;
  const favorites = [];
  if (scenario.policy === 'favorites') {
    const pool = runSources.map((s) => s.key);
    while (favorites.length < scenario.favorites && pool.length) favorites.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }

  const st = {
    cash: 0, car: 0, homes: [], principal: 0, interest: 0, loanDay: null, business: null, bizFee: 0,
    goalDay: {}, goalHours: {}, plots: [], cumMinutes: 0, activeDays: 0, fishMinutes: 0, dexPaid: 0,
    settlements: 0, profitable: 0, finale: false, weekIncome: {}, weekSales: {}, weekUnits: {}, totalIncome: {},
    durability: 100, wearRaces: 0, homeExpanded: false,
    bizLevel: 1, bizRep: biz.v2?.startReputation ?? 30, bizInvest: 0,
  };
  const bizV2 = biz.v2?.enabled === true;
  const v2a = biz.v2?.assumption;
  const wear = model.vehicleWear;
  const out = [];
  let rec;
  const credit = (reason, amount, source) => {
    if (amount <= 0) return;
    st.cash += amount; add(rec.created, reason, amount);
    if (source) { add(rec.income, source, amount); add(st.weekIncome, source, amount); add(st.weekSales, source, 1); add(st.totalIncome, source, amount); }
    // v2 납품 개수: 생선 = 금액 ÷ 평균 한 마리 값 (가정), 작물 = 금액 ÷ 판매가
    if (source === 'FISHING' && v2a) add(st.weekUnits, source, amount / v2a.fishUnitValue);
    if (source === 'FARMING') add(st.weekUnits, source, amount / crop.crop.sellPrice);
  };
  const debit = (reason, amount) => {
    if (amount <= 0) return true;
    if (st.cash < amount) return false;
    st.cash -= amount; add(rec.burned, reason, amount); return true;
  };
  const reach = (goal, d) => { st.goalDay[goal] = d; st.goalHours[goal] = st.cumMinutes / 60; };
  const done = (goal) => goal == null || st.goalDay[goal] != null;

  function tryPurchases(d) {
    for (const goal of model.goals) {
      if (done(goal)) continue;
      if (goal === 'FIRST_CAR') {
        if (!debit('VEHICLE_MODEL_PURCHASE', model.prices.firstCar)) break;
        st.car += model.prices.firstCar;
      } else if (goal === 'FIRST_HOME') {
        const price = model.prices.firstHome;
        const loan = Math.floor((price * model.loan.ltvPct) / 100);
        if (st.cash < price - loan) break;
        credit('LOAN_DISBURSE', loan);
        debit('PROPERTY_BUY', price);
        st.homes.push({ type: model.prices.firstHomeType, price });
        st.principal = loan; st.interest = 0; st.loanDay = d;
        credit('MAIN_STORY_REWARD', model.oneTime.SIDE_CASINO); // 3장 카지노 체험 (집 뒤)
      } else if (goal === 'LOAN_REPAID') {
        const owed = st.principal + st.interest;
        if (!debit('LOAN_REPAY', owed)) break;
        st.principal = 0; st.interest = 0; st.loanDay = null;
      } else if (goal === 'BUSINESS') {
        const sector = (st.totalIncome.FARMING ?? 0) > (st.totalIncome.FISHING ?? 0) ? 'AGRI' : 'FISHERY';
        const fee = biz.sectors[sector].registrationFee;
        if (!debit('BUSINESS_REGISTRATION', fee)) break;
        st.business = { sector, since: d }; st.bizFee = fee;
      } else if (goal === 'PREMIUM_APT') {
        const price = model.prices.premiumApt.min;
        if (!debit('PROPERTY_BUY', price)) break;
        st.homes.push({ type: 'PENTHOUSE', price });
      }
      reach(goal, d);
    }
    // v2 설비 투자 (자발적 회수처): 시나리오 가정 단계까지, 목표 이후 · 여윳돈이 있을 때
    const eq = bizV2 && st.business ? v2a.equipment?.[scenario.key] : null;
    while (eq && st.bizLevel < (eq.maxLevel ?? 1) && done(eq.after)) {
      const price = biz.v2.equipmentPrice[st.bizLevel + 1];
      if (st.cash - price < (eq.reserve ?? 0) || !debit('BUSINESS_INVESTMENT', price)) break;
      st.bizLevel++; st.bizInvest += price;
    }
    // 후반 자발적 회수처 (고나현 협의 제안, 기본 꺼짐): 프리미엄 아파트 뒤 집 확장 한 번
    const hx = model.lateSinks?.homeExpansion;
    if (hx?.enabled && !st.homeExpanded && done('PREMIUM_APT') && hx.assumption.scenarios.includes(scenario.key)
        && st.cash - hx.price >= hx.assumption.reserve && debit('HOME_EXPANSION', hx.price)) st.homeExpanded = true;
    const fc = scenario.farm;
    while (st.plots.length && st.plots.length < fc.maxPlots && done(fc.expandAfter) && st.plots.length + rules.expandStep <= rules.maxPlots) {
      const price = farmExpandPrice(rules, st.plots.length);
      if (st.cash - price < fc.reserve || !debit('FARM_EXPAND', price)) break;
      for (let i = 0; i < rules.expandStep; i++) st.plots.push({ stage: 0, readyAt: null, planted: false });
    }
  }

  // 농사 칸: 들를 때 할 수 있는 행동 수 (빈 칸 심기 · 다 자란 단계 물주기 · 수확)
  const farmActions = (t) => st.plots.filter((p) => !p.planted || (p.readyAt != null && p.readyAt <= t)).length;
  function farmVisit(t) {
    const stages = crop.crop.stageSeconds.map((s) => s / 60);
    let actions = 0, sold = 0, seeds = 0;
    for (const p of st.plots) {
      if (p.planted && (p.readyAt == null || p.readyAt > t)) continue;
      actions++;
      if (p.planted && p.stage + 1 === stages.length) { // 수확 → 다시 심기
        sold += crop.crop.sellPrice;
        if (crop.crop.rare && rng() < crop.crop.rare.chanceBp / FULL_BPS) sold += crop.crop.rare.sellPrice;
        p.planted = false;
      }
      if (!p.planted) { seeds += crop.crop.seedPrice; p.planted = true; p.stage = 0; p.readyAt = t + stages[0]; continue; }
      p.stage += 1; p.readyAt = t + stages[p.stage];
    }
    const minutes = farmCfg.visitOverheadMinutes + (actions * farmCfg.actionSeconds) / 60;
    debit('FARM_SEED_BUY', seeds);
    return { minutes, sold };
  }

  for (let d = 1; d <= days; d++) {
    rec = { day: d, created: {}, burned: {}, income: {}, face: {}, minutesBy: {}, minutes: 0 };
    const day = { GAME_REWARD: 0, FISH_SALE: 0, NPC_REQUEST: 0, FARM_SALE: 0, ACTIVE: 0, DELIVERY: false, NPC: false, streakSrc: null, streak: 0 };
    // 활동 수입 지급: 작물 하루 한도(FARM_SALE_DAILY_CAP) → 하루 전체 소프트캡(DAILY_ACTIVE_SOFT_CAP). 한도 합계는 실제 지급액 (원장과 같음)
    const earn = (reason, amount, source) => {
      let paid = Math.max(0, amount);
      add(rec.face, reason, paid);
      if (reason === 'FARM_CROP_SELL' && farmCapOn) paid = softCap(paid, day.FARM_SALE, model.caps.FARM_SALE, farmOverBps);
      if (activeCapOn && activeReasons.has(reason)) paid = softCap(paid, day.ACTIVE, model.caps.DAILY_ACTIVE_SOFT, activeOverBps);
      if (reason === 'FARM_CROP_SELL') day.FARM_SALE += paid;
      if (activeReasons.has(reason)) day.ACTIVE += paid;
      credit(reason, paid, source);
      return paid;
    };
    // 다음 지급에 곱해질 소프트캡 비율 (탐욕 행동 고르기용)
    const softFactor = (reason) => {
      let f = 1;
      if (reason === 'FARM_CROP_SELL' && farmCapOn && day.FARM_SALE >= model.caps.FARM_SALE) f *= farmOverBps / FULL_BPS;
      if (activeCapOn && activeReasons.has(reason) && day.ACTIVE >= model.caps.DAILY_ACTIVE_SOFT) f *= activeOverBps / FULL_BPS;
      return f;
    };
    if (d === 1) {
      credit('MAIN_STORY_REWARD', model.oneTime.SEOUL_ARRIVAL);
      credit('MAIN_STORY_REWARD', model.oneTime.FARM_STARTER);
      if (debit('SHOP_PURCHASE', rules.lotPrice)) for (let i = 0; i < rules.basePlots; i++) st.plots.push({ stage: 0, readyAt: null, planted: false });
    }
    const active = d === 1 || rng() < scenario.daysPerWeek / 7;
    if (active) {
      st.activeDays++;
      const minutes = randRange(rng, scenario.minutesPerDay);
      const sessions = randInt(rng, scenario.sessions);
      let storyIdx = (d - 1) % (scenario.storyOrder?.length ?? 1), storyLeft = scenario.runsPerContent ? randInt(rng, scenario.runsPerContent) : 0;
      let favIdx = 0;

      const runGame = (key) => {
        const s = sources[key];
        const base = (hourlyAt(s.hourly, q) / 60) * s.runMinutes * randRange(rng, [0.8, 1.2]);
        const streak = day.streakSrc === key ? day.streak : 0;
        let amount = Math.round(base);
        if (s.fatigue) amount = applyBps(amount, fatigueBps(streak, fat));
        amount = clampToCap(amount, day[s.cap], model.caps[s.cap]);
        if (key === 'FISHING') st.fishMinutes += s.runMinutes;
        if (wear?.enabled && st.car > 0 && wear.contents.includes(key)) { // 판 끝 마모 (VehicleWear.raceFinished)
          st.durability = wearAfterRace(wear, st.durability, st.wearRaces);
          st.wearRaces = st.wearRaces + 1 >= wear.racesPerWear ? 0 : st.wearRaces + 1;
        }
        // 0 냥 판도 기록은 남아 연속이 이어진다 (IncomeFatigue)
        if (day.streakSrc === key) day.streak++; else { day.streakSrc = key; day.streak = 1; }
        day[s.cap] += earn(s.cap === 'FISH_SALE' ? 'FISH_SALE' : 'GAME_REWARD', amount, key);
        return s.runMinutes;
      };
      const expectedRate = (key) => { // 다음 1분의 기대 순수입 (탐욕 · 집중)
        const s = sources[key];
        if (s.model === 'fixedDaily') {
          if (key === 'DELIVERY' ? day.DELIVERY : (day.NPC || !scenario.npcRequests)) return -1;
          return (s.amount / s.minutes) * softFactor('QUEST_REWARD');
        }
        const streak = day.streakSrc === key ? day.streak : 0;
        let per = hourlyAt(s.hourly, q) / 60;
        if (s.fatigue) per = (per * fatigueBps(streak, fat)) / FULL_BPS;
        per *= softFactor(s.cap === 'FISH_SALE' ? 'FISH_SALE' : 'GAME_REWARD');
        const left = model.caps[s.cap] - day[s.cap];
        if (left <= 0) return 0;
        return per * Math.min(1, left / (per * s.runMinutes));
      };
      const doFixed = (key) => {
        const s = sources[key];
        if (key === 'DELIVERY') { day.DELIVERY = true; earn('QUEST_REWARD', s.amount, key); day.streakSrc = key; day.streak = 1; }
        else { day.NPC = true; const amt = clampToCap(s.amount, day.NPC_REQUEST, model.caps.NPC_REQUEST); day.NPC_REQUEST += earn('QUEST_REWARD', amt, key); }
        return s.minutes;
      };
      const doFarm = (t) => {
        const v = farmVisit(t);
        if (v.sold > 0) { earn('FARM_CROP_SELL', v.sold, 'FARMING'); day.streakSrc = 'FARMING'; day.streak = 1; }
        return v.minutes;
      };

      for (let si = 0; si < sessions; si++) {
        const start = (d - 1) * DAY_MINUTES + 120 + Math.floor((si * 960) / sessions);
        const end = start + minutes / sessions;
        let t = start;
        const spend = (key, m) => { t += m; rec.minutes += m; add(rec.minutesBy, key, m); st.cumMinutes += m; };
        if (scenario.policy !== 'greedy' && farmActions(t) > 0) spend('FARMING', doFarm(t));
        if (scenario.policy !== 'greedy' && si === 0 && !day.DELIVERY) spend('DELIVERY', doFixed('DELIVERY'));
        if (scenario.policy === 'favorites' && si === 0 && scenario.npcRequests && !day.NPC) spend('NPC_REQUEST', doFixed('NPC_REQUEST'));
        let guard = 0;
        while (t < end && guard++ < 2000) {
          let key = null;
          if (scenario.policy === 'greedy') {
            let best = 0;
            for (const s of model.sources) {
              let rate;
              if (s.model === 'farm') {
                const n = farmActions(t);
                rate = n > 0 ? ((n * crop.perAction) / (farmCfg.visitOverheadMinutes + (n * farmCfg.actionSeconds) / 60)) * softFactor('FARM_CROP_SELL') : -1;
              } else rate = expectedRate(s.key);
              if (rate > best) { best = rate; key = s.key; }
            }
          } else if (scenario.policy === 'favorites') {
            for (let tries = 0; tries < favorites.length && !key; tries++) {
              const k = favorites[favIdx % favorites.length];
              const streak = day.streakSrc === k ? day.streak : 0;
              if (expectedRate(k) > 0 && streak < fat.freeRuns) key = k; else favIdx++;
            }
            if (!key) key = runSources.map((s) => s.key).find((k) => expectedRate(k) > 0) ?? null;
          } else { // story: 안내 순서대로, 콘텐츠마다 2~4판
            for (let tries = 0; tries < scenario.storyOrder.length && !key; tries++) {
              const k = scenario.storyOrder[storyIdx % scenario.storyOrder.length];
              if (storyLeft > 0 && expectedRate(k) > 0) { key = k; storyLeft--; }
              else { storyIdx++; storyLeft = randInt(rng, scenario.runsPerContent); }
            }
          }
          if (!key) { spend('NONE', Math.min(5, end - t)); continue; }
          const s = sources[key];
          const m = s.model === 'farm' ? doFarm(t) : s.model === 'fixedDaily' ? doFixed(key) : runGame(key);
          spend(key, m);
        }
        tryPurchases(d);
      }
      if (scenario.sinks.cafe) debit('CAFE_PURCHASE', model.sinks.cafePerDay);
      if (scenario.sinks.taxi) debit('TAXI_FARE', model.sinks.taxiPerDay);
    }
    // 도감 등록 보상: 낚시 누적 시간에 비례 (assumption)
    const dexDue = Math.floor(model.oneTime.FISH_DEX_TOTAL * Math.min(1, st.fishMinutes / model.fishDex.assumption.minutesToComplete));
    if (dexDue > st.dexPaid) { credit('FISH_COLLECTION_REWARD', dexDue - st.dexPaid); st.dexPaid = dexDue; }

    // 하루 끝: 대출 이자 (남은 원금 × 1%, 올림) · 기한 + 유예 지나면 압류
    if (st.principal > 0) {
      st.interest += Math.ceil((st.principal * model.loan.dailyRateBps) / FULL_BPS);
      if (d - st.loanDay >= model.loan.termDays + model.loan.graceDays) {
        st.homes = st.homes.filter((h) => h.type !== model.prices.firstHomeType);
        st.principal = 0; st.interest = 0; st.loanDay = null; rec.foreclosed = true;
      }
    }
    // 주간: 유지비 · 꾸미기 · 사업 정산 · 정비소
    if (d % 7 === 0) {
      if (wear?.enabled && st.car > 0 && st.durability <= wear.assumption.repairAtOrBelow) {
        const charge = Math.min(repairCost(wear, model.prices.firstCar, st.durability), wear.weeklyCap);
        if (debit('VEHICLE_REPAIR', charge)) st.durability = 100;
      }
      if (scenario.sinks.upkeep) {
        const u = model.sinks.upkeep;
        const bill = st.homes.reduce((a, h) => a + (u[h.type] ?? u.STUDIO), 0) + u.vehicleWeekly * Math.min(st.car > 0 ? 1 : 0, u.maxBilledVehicles);
        debit('UPKEEP_PAYMENT', bill);
      }
      if (scenario.sinks.decorPerWeek && st.homes.length && st.cash >= scenario.sinks.decorPerWeek * 2) debit('SHOP_PURCHASE', scenario.sinks.decorPerWeek);
      if (st.business && st.business.since < d) {
        const sec = biz.sectors[st.business.sector];
        const revenue = sec.contents.reduce((a, k) => a + (st.weekIncome[k] ?? 0), 0);
        const sales = sec.contents.reduce((a, k) => a + (st.weekSales[k] ?? 0), 0);
        let s, wallet;
        if (!bizV2) {
          s = settleBusiness(biz, st.business.sector, revenue, sales >= sec.contractTarget);
          wallet = s.coinDelta;
        } else {
          // v2: 생산한 만큼 판매 상한까지 납품 → 시장가 × 1.3 로 판다. 원가는 생산 때 이미 지급한 것으로 셈 (지갑 = coinDelta − 원가)
          const v2 = biz.v2;
          // 홍보 전단 (13번 5장 · 10장 #9, BusinessService.printFlyer): 정산 전 주 n번 인쇄 → 평판 +2 (판매 상한 ↑)
          const fl = v2.flyer;
          const prints = fl?.enabled ? Math.min(fl.perWeek, fl.assumption.printsPerWeek?.[scenario.key] ?? 0) : 0;
          for (let i = 0; i < prints && st.bizRep < 100; i++) {
            if (st.cash - fl.price < (fl.assumption.reserve ?? 0) || !debit('BUSINESS_PROMOTION', fl.price)) break;
            st.bizRep = Math.min(100, st.bizRep + fl.reputation);
          }
          const missionsDone = rng() < (v2a.missionsDoneRate?.[scenario.key] ?? 0);
          const cap = salesCapV2(v2, st.bizLevel, st.bizRep, v2a.siteBps, missionsDone);
          const units = Math.floor(sec.contents.reduce((a, k) => a + (st.weekUnits[k] ?? 0), 0));
          // 납품은 계약 수량(직접 생산 기록)으로도 센다: 상한 · 계약을 채울 만큼만 넣는다 (넘는 재고는 값이 떨어지니)
          const delivered = Math.min(units, Math.max(cap, sec.contractTarget));
          const sold = Math.min(delivered, cap);
          const unitValue = units > 0 ? revenue / Math.max(1, sec.contents.reduce((a, k) => a + (st.weekUnits[k] ?? 0), 0)) : 0;
          const stockValue = Math.floor(sold * unitValue);
          const met = sales + delivered >= sec.contractTarget;
          s = settleBusinessV2(biz, st.business.sector, Math.max(0, revenue - stockValue), met, {
            unitsSold: sold, stockValue, markup: Math.floor((stockValue * v2.markupBps) / FULL_BPS), level: st.bizLevel });
          wallet = s.coinDelta - stockValue;
          const repDelta = (missionsDone ? v2.repMissionsDone : 0) + (met ? v2.repContractMet : v2.repPenalty)
            + Math.min(v2.repOverflowMax, Math.floor(s.profitCapCut / v2.repOverflowUnit));
          st.bizRep = Math.max(0, Math.min(100, st.bizRep + repDelta));
        }
        const ok = wallet >= 0 ? (credit('BUSINESS_SETTLEMENT', wallet, wallet > 0 ? 'BUSINESS' : null), true) : debit('BUSINESS_SETTLEMENT', -wallet);
        if (ok) { st.settlements++; if (s.netProfit > 0) st.profitable++; }
      }
      st.weekIncome = {}; st.weekSales = {}; st.weekUnits = {};
    }
    tryPurchases(d);
    const f = model.finale;
    if (!st.finale && st.activeDays >= f.activeDays && done('PREMIUM_APT') && st.settlements >= f.settlements
        && st.profitable >= f.profitableSettlements && st.cumMinutes / 60 >= f.assumption.masteryPlayHours) {
      st.finale = true; credit('MAIN_STORY_REWARD', model.oneTime.FINALE); rec.finale = true;
    }
    const property = st.homes.reduce((a, h) => a + h.price, 0);
    rec.balance = st.cash;
    const expansion = st.homeExpanded ? model.lateSinks.homeExpansion.price : 0; // 집 확장은 집 자산 (매입가처럼 원가로)
    rec.netWorth = st.cash + property + expansion + st.car + st.bizFee + st.bizInvest - st.principal - st.interest;
    rec.allGoals = model.goals.every((g) => done(g));
    rec.nothingToBuy = rec.allGoals && st.cash >= model.check.inflation.nothingToBuyMultiple * model.prices.premiumApt.max;
    rec.createdTotal = Object.values(rec.created).reduce((a, b) => a + b, 0);
    rec.burnedTotal = Object.values(rec.burned).reduce((a, b) => a + b, 0);
    rec.contentIncome = Object.values(rec.income).reduce((a, b) => a + b, 0);
    rec.bestOverSecond = bestOverSecond(rec.income, rec.minutesBy);
    out.push(rec);
  }
  return { seed, skill: q, favorites, days: out, goalDay: st.goalDay, goalHours: st.goalHours, plots: st.plots.length, business: st.business?.sector ?? null,
    bizLevel: st.bizLevel, bizRep: st.bizRep, settlements: st.settlements, profitable: st.profitable };
}

// ---------- 시나리오 × 시드 집계 · 판정 ----------

export function simulate(model, { seeds = model.simulation.seeds, days = model.simulation.days, baseSeed = model.simulation.baseSeed } = {}) {
  const result = {};
  model.scenarios.forEach((sc, i) => {
    const runs = [];
    for (let k = 0; k < seeds; k++) runs.push(simulatePlayer(model, sc, baseSeed + i * 10_000 + k, days));
    result[sc.key] = { scenario: sc, runs };
  });
  return result;
}

const pct3 = (vals) => ({ p10: percentile(vals, 0.1), p50: percentile(vals, 0.5), p90: percentile(vals, 0.9) });

export function summarize(model, sim) {
  const days = model.simulation.days;
  const summary = {};
  const realized = {}; // 수입원별 플레이어-일 시간당 실현 수입 (관리자 p50 과 같은 모양)
  for (const [key, { scenario, runs }] of Object.entries(sim)) {
    const nDays = runs[0].days.length;
    const daily = [];
    for (let d = 0; d < nDays; d++) {
      const col = (f) => runs.map((r) => f(r.days[d]));
      daily.push({ day: d + 1, balance: pct3(col((x) => x.balance)), netWorth: pct3(col((x) => x.netWorth)),
        created: pct3(col((x) => x.createdTotal)), burned: pct3(col((x) => x.burnedTotal)), minutes: pct3(col((x) => x.minutes)) });
    }
    const goals = {};
    for (const g of model.goals) {
      const reached = runs.filter((r) => r.goalDay[g] != null);
      const dayVals = runs.map((r) => r.goalDay[g] ?? nDays + 1);
      goals[g] = { reachedShare: reached.length / runs.length, day: pct3(dayVals),
        hours: reached.length ? pct3(reached.map((r) => r.goalHours[g])) : null };
    }
    const incomeTotals = {}, minuteTotals = {}, createdByReason = {}, burnedByReason = {};
    for (const r of runs) for (const x of r.days) {
      for (const [k, v] of Object.entries(x.income)) add(incomeTotals, k, v);
      for (const [k, v] of Object.entries(x.minutesBy)) add(minuteTotals, k, v);
      for (const [k, v] of Object.entries(x.created)) add(createdByReason, k, v);
      for (const [k, v] of Object.entries(x.burned)) add(burnedByReason, k, v);
      for (const [k, v] of Object.entries(x.income)) if ((x.minutesBy[k] ?? 0) >= 1) (realized[k] ??= []).push((v / x.minutesBy[k]) * 60);
    }
    const [w0, w1] = model.check.inflation.window;
    const inWindow = (r) => r.days.filter((x) => x.day >= w0 && x.day <= Math.min(w1, nDays));
    const createdW = runs.reduce((a, r) => a + inWindow(r).reduce((b, x) => b + x.createdTotal, 0), 0);
    const burnedW = runs.reduce((a, r) => a + inWindow(r).reduce((b, x) => b + x.burnedTotal, 0), 0);
    const growth = runs.map((r) => {
      const incomes = inWindow(r).filter((x) => x.minutes > 0).map((x) => x.contentIncome);
      const p50 = percentile(incomes, 0.5) || 1;
      const deltas = inWindow(r).filter((x) => x.day >= 8).map((x) => (x.balance - r.days[x.day - 8].balance) / 7);
      return deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length / p50 : 0;
    });
    const bos = runs.map((r) => r.days.filter((x) => x.bestOverSecond != null && x.bestOverSecond >= model.check.bestOverSecond).length);
    summary[key] = {
      label: scenario.label, daily, goals, incomeTotals, minuteTotals, createdByReason, burnedByReason,
      createBurnWindow: burnedW > 0 ? createdW / burnedW : Infinity,
      balanceGrowthRate: percentile(growth, 0.5),
      nothingToBuyDays: percentile(runs.map((r) => r.days.filter((x) => x.nothingToBuy).length), 0.5),
      bestOverSecondDays: percentile(bos, 0.5),
      day30Balance: { p50: percentile(runs.map((r) => r.days.at(-1).balance), 0.5), p90: percentile(runs.map((r) => r.days.at(-1).balance), 0.9),
        max: Math.max(...runs.map((r) => r.days.at(-1).balance)) },
      day30NetWorth: percentile(runs.map((r) => r.days.at(-1).netWorth), 0.5),
      finaleShare: runs.filter((r) => r.days.some((x) => x.finale)).length / runs.length,
      days: nDays,
    };
  }
  const realizedP50 = Object.fromEntries(Object.entries(realized).filter(([k]) => k !== 'NONE').map(([k, v]) => [k, percentile(v, 0.5)]));
  return { scenarios: summary, realizedP50, medianP50: percentile(Object.values(realizedP50), 0.5), days };
}

export function evaluate(model, summary) {
  const c = model.check;
  const sc = summary.scenarios;
  const checks = [];
  const push = (id, label, ok, detail) => checks.push({ id, label, ok, detail });

  const mono = [];
  for (const [k, s] of Object.entries(sc)) for (const m of monopolies(s.incomeTotals, c.monopolyShare)) mono.push(`${k} ${m.source} ${(m.share * 100).toFixed(1)}%`);
  const bosFail = ['SKILLED', 'GRINDER'].filter((k) => sc[k] && sc[k].bestOverSecondDays >= c.bestOverSecondDays)
    .map((k) => `${k} 1위÷2위≥${c.bestOverSecond} 인 날 p50 ${sc[k].bestOverSecondDays}일`);
  push('MONOPOLY', '독점', !mono.length && !bosFail.length, [...mono, ...bosFail].join(' · ') || '없음');

  const warn = Object.entries(summary.realizedP50).filter(([, v]) => v > summary.medianP50 * c.adminWarnMultiple)
    .map(([k, v]) => `${k} ${Math.round(v)}/h`);
  push('ADMIN_WARN', `관리자 ⚠ (p50 > 중앙값 ${Math.round(summary.medianP50)} × ${c.adminWarnMultiple})`, !warn.length, warn.join(' · ') || '없음');

  const cas = sc.CASUAL;
  if (cas) {
    const inf = c.inflation;
    const bad = [];
    if (cas.createBurnWindow > inf.createBurnRatio) bad.push(`생성/소각 ${cas.createBurnWindow.toFixed(2)} > ${inf.createBurnRatio}`);
    if (cas.balanceGrowthRate > inf.balanceGrowthRate) bad.push(`잔액 증가율 ${(cas.balanceGrowthRate * 100).toFixed(0)}% > ${inf.balanceGrowthRate * 100}%`);
    if (cas.nothingToBuyDays >= inf.nothingToBuyDays) bad.push(`살 것이 없는 날 ${cas.nothingToBuyDays}일 ≥ ${inf.nothingToBuyDays}`);
    push('INFLATION', `인플레이션 (일반, ${inf.window[0]}~${inf.window[1]}일)`, !bad.length,
      bad.join(' · ') || `생성/소각 ${cas.createBurnWindow.toFixed(2)} · 증가율 ${(cas.balanceGrowthRate * 100).toFixed(0)}% · 살 것 없는 날 ${cas.nothingToBuyDays}`);
  }
  const fast = Object.entries(c.tooFast).filter(([k, lim]) => sc[k] && sc[k].goals.PREMIUM_APT.day.p50 < lim)
    .map(([k, lim]) => `${k} 프리미엄 p50 ${sc[k].goals.PREMIUM_APT.day.p50}일차 < ${lim}`);
  push('TOO_FAST', '너무 빠름 (프리미엄 아파트)', !fast.length, fast.join(' · ') ||
    Object.keys(c.tooFast).map((k) => `${k} ${sc[k]?.goals.PREMIUM_APT.day.p50}일차`).join(' · '));
  const slow = Object.entries(c.tooSlow).filter(([k, lim]) => sc[k] && sc[k].goals.FIRST_CAR.day.p50 > lim)
    .map(([k, lim]) => `${k} 첫 차 p50 ${sc[k].goals.FIRST_CAR.day.p50}일차 > ${lim}`);
  push('TOO_SLOW', '너무 느림 (신규 첫 차)', !slow.length, slow.join(' · ') ||
    Object.keys(c.tooSlow).map((k) => `${k} ${sc[k]?.goals.FIRST_CAR.day.p50}일차`).join(' · '));
  if (sc.GRINDER && sc.CASUAL) {
    const ratio = sc.GRINDER.day30NetWorth / Math.max(1, sc.CASUAL.day30NetWorth);
    push('GAP', `격차 (30일차 순자산 집중 ÷ 일반 ≤ ${c.gapNetWorth})`, ratio <= c.gapNetWorth, `${ratio.toFixed(2)}`);
  }
  const div = Object.entries(summary.realizedP50)
    .filter(([k, v]) => !c.diversity.exclude.includes(k) && v >= summary.medianP50 * c.diversity.ofMedian);
  push('DIVERSITY', `최소 다양성 (낚시 · 농사 외 중앙값 ${c.diversity.ofMedian * 100}% 이상 ≥ ${c.diversity.minSources}개)`,
    div.length >= c.diversity.minSources, `${div.length}개: ${div.map(([k]) => k).join(' · ')}`);
  return checks;
}

// ---------- 출력 ----------

const n0 = (v) => (v == null ? '–' : Math.round(v).toLocaleString('en-US'));
const n1 = (v) => (v == null ? '–' : (Math.round(v * 10) / 10).toString());

export function markdown(model, summary, checks, opts) {
  const L = [];
  const sc = summary.scenarios;
  L.push(`# 경제 시뮬레이션 결과 (${summary.days}일 · 시드 ${opts.seeds}개 · 기준 시드 ${opts.baseSeed})`, '');
  L.push('입력: `shared/economy/economy-model.v1.json` (+ `shared/crops.json`). 실행: `node scripts/economy-sim.mjs`.', '');
  if (model.softCaps) L.push(`플래그: 작물 하루 한도 FARM_SALE_DAILY_CAP **${model.softCaps.FARM_SALE.enabled ? '켜짐' : '꺼짐'}** (${model.caps.FARM_SALE} 넘으면 50%) · `
    + `하루 전체 소프트캡 DAILY_ACTIVE_SOFT_CAP **${model.softCaps.DAILY_ACTIVE_SOFT.enabled ? '켜짐' : '꺼짐'}** (${model.caps.DAILY_ACTIVE_SOFT} 넘으면 50%)`, '');
  L.push('## 판정 (3-5)', '', '| 판정 | 결과 | 근거 |', '|---|---|---|');
  for (const c of checks) L.push(`| ${c.label} | ${c.ok ? '✅ 통과' : '❌ 실패'} | ${c.detail} |`);
  L.push('', '## 목표 도달 (일차 p10 / p50 / p90 · 누적 시간 p50 · 도달 비율)', '');
  L.push(`| 목표 | ${Object.values(sc).map((s) => s.label).join(' | ')} |`, `|---|${Object.keys(sc).map(() => '---').join('|')}|`);
  for (const g of model.goals) {
    L.push(`| ${g} | ${Object.values(sc).map((s) => {
      const x = s.goals[g];
      if (!x.reachedShare) return '미도달';
      return `${n1(x.day.p10)} / **${n1(x.day.p50)}** / ${n1(x.day.p90)} · ${n1(x.hours?.p50)}h · ${Math.round(x.reachedShare * 100)}%`;
    }).join(' | ')} |`);
  }
  L.push('', '## 콘텐츠 비중 (30일 누적 수입 % · 시간 %)', '');
  const keys = [...new Set(Object.values(sc).flatMap((s) => [...Object.keys(s.incomeTotals), ...Object.keys(s.minuteTotals)]))].sort();
  L.push(`| 수입원 | ${Object.values(sc).map((s) => s.label).join(' | ')} | 시간당 실현 p50 |`, `|---|${Object.keys(sc).map(() => '---').join('|')}|---|`);
  for (const k of keys) {
    L.push(`| ${k} | ${Object.values(sc).map((s) => {
      const ti = Object.values(s.incomeTotals).reduce((a, b) => a + b, 0) || 1;
      const tm = Object.values(s.minuteTotals).reduce((a, b) => a + b, 0) || 1;
      return `${n1(((s.incomeTotals[k] ?? 0) / ti) * 100)}% · ${n1(((s.minuteTotals[k] ?? 0) / tm) * 100)}%`;
    }).join(' | ')} | ${n0(summary.realizedP50[k])} |`);
  }
  L.push('', `시간당 실현 p50 중앙값: ${n0(summary.medianP50)} (플레이어-일 단위, 1분 이상 쓴 수입원)`, '');
  L.push('## 인플레이션 지표', '', `| 시나리오 | 생성/소각 (${model.check.inflation.window.join('~')}일) | 잔액 증가율 p50 | 살 것이 없는 날 p50 | 30일차 잔액 p50 / p90 / 최대 | 30일차 순자산 p50 | 엔딩 보상 도달 |`, '|---|---|---|---|---|---|---|');
  for (const s of Object.values(sc)) {
    L.push(`| ${s.label} | ${Number.isFinite(s.createBurnWindow) ? s.createBurnWindow.toFixed(2) : '∞'} | ${n0(s.balanceGrowthRate * 100)}% | ${n0(s.nothingToBuyDays)} | ${n0(s.day30Balance.p50)} / ${n0(s.day30Balance.p90)} / ${n0(s.day30Balance.max)} | ${n0(s.day30NetWorth)} | ${Math.round(s.finaleShare * 100)}% |`);
  }
  if (sc.CASUAL) L.push('', `30일차 순자산 비 (일반 대비): ${Object.values(sc).map((s) => `${s.label} ${(s.day30NetWorth / Math.max(1, sc.CASUAL.day30NetWorth)).toFixed(2)}`).join(' · ')}`);
  L.push('', '## 생성 · 소각 (reason 별, 시드 평균 30일 합)', '');
  for (const [k, s] of Object.entries(sc)) {
    const per = (m) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([r, v]) => `${r} ${n0(v / opts.seeds)}`).join(' · ');
    L.push(`- **${s.label}** 생성: ${per(s.createdByReason)}`, `  - 소각: ${per(s.burnedByReason)}`);
  }
  L.push('', '## 일별 (p50: 잔액 · 순자산 · 생성 · 소각 · 플레이 분)', '');
  L.push(`| 일 | ${Object.values(sc).map((s) => s.label).join(' | ')} |`, `|---|${Object.keys(sc).map(() => '---').join('|')}|`);
  for (let d = 0; d < summary.days; d++) {
    L.push(`| ${d + 1} | ${Object.values(sc).map((s) => {
      const x = s.daily[d];
      return `${n0(x.balance.p50)} · ${n0(x.netWorth.p50)} · +${n0(x.created.p50)} · −${n0(x.burned.p50)} · ${n0(x.minutes.p50)}`;
    }).join(' | ')} |`);
  }
  return L.join('\n');
}

const NUMBER_OPTIONS = {
  '--soft-cap-amount': 'softCapAmount', '--soft-cap-over-bps': 'softCapOverBps',
  '--farm-cap-amount': 'farmCapAmount', '--farm-cap-over-bps': 'farmCapOverBps', '--crop-price-pct': 'cropPricePct',
  '--farm-expand-unit': 'farmExpandUnit', '--first-car-price': 'firstCarPrice', '--premium-price': 'premiumPrice',
  '--home-expansion': 'homeExpansion',
};

/**
 * 값 시나리오 (10장 #10): 입력 JSON 사본에 13번 값 · 고나현 제안 값을 덮어쓴다. 원본은 그대로.
 * 고나현 값(작물 · 차 · 집 가격 · 집 확장)은 코드 기본값을 바꾸지 않고 여기서만 "켰다면" 결과를 본다.
 */
export function withValues(model, o = {}) {
  const keys = Object.values(NUMBER_OPTIONS).filter((k) => o[k] != null);
  if (!keys.length) return model;
  const m = { ...model, caps: { ...model.caps }, softCaps: structuredClone(model.softCaps), prices: structuredClone(model.prices),
    farmCatalog: structuredClone(model.farmCatalog), lateSinks: structuredClone(model.lateSinks ?? {}) };
  if (o.softCapAmount != null) m.caps.DAILY_ACTIVE_SOFT = o.softCapAmount;
  if (o.softCapOverBps != null) m.softCaps.DAILY_ACTIVE_SOFT.overBps = Math.min(FULL_BPS, o.softCapOverBps);
  if (o.farmCapAmount != null) m.caps.FARM_SALE = o.farmCapAmount;
  if (o.farmCapOverBps != null) m.softCaps.FARM_SALE.overBps = Math.min(FULL_BPS, o.farmCapOverBps);
  if (o.cropPricePct != null) for (const c of m.farmCatalog.crops) {
    c.sellPrice = Math.round((c.sellPrice * o.cropPricePct) / 100);
    if (c.rare) c.rare.sellPrice = Math.round((c.rare.sellPrice * o.cropPricePct) / 100);
  }
  if (o.farmExpandUnit != null) m.farmCatalog.farm.expandPriceUnit = o.farmExpandUnit;
  if (o.firstCarPrice != null) m.prices.firstCar = o.firstCarPrice;
  if (o.premiumPrice != null) m.prices.premiumApt = { min: o.premiumPrice, max: Math.max(o.premiumPrice, m.prices.premiumApt.max) };
  if (o.homeExpansion != null) {
    m.lateSinks.homeExpansion = { ...m.lateSinks.homeExpansion, enabled: o.homeExpansion > 0, price: o.homeExpansion };
  }
  return m;
}

function parseArgs(argv) {
  const o = { check: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') o.check = true;
    else if (a === '--json') o.json = true;
    else if (a === '--seeds') o.seeds = Number(argv[++i]);
    else if (a === '--days') o.days = Number(argv[++i]);
    else if (a === '--seed') o.baseSeed = Number(argv[++i]);
    else if (a === '--business-v2') o.businessV2 = argv[++i] === 'on';
    else if (a === '--tax-v2') o.taxV2 = argv[++i] === 'on';
    else if (a === '--farm-cap' || a === '--soft-cap') {
      const v = argv[++i];
      if (v !== 'on' && v !== 'off') throw new Error(`${a} 는 on 또는 off`);
      o[a === '--farm-cap' ? 'farmCap' : 'softCap'] = v === 'on';
    }
    else if (a === '--flyer') {
      const v = argv[++i];
      if (v !== 'on' && v !== 'off') throw new Error(`${a} 는 on 또는 off`);
      o.flyer = v === 'on';
    }
    else if (a === '--vehicle-wear') {
      const v = argv[++i];
      if (v !== 'on' && v !== 'off') throw new Error(`${a} 는 on 또는 off`);
      o.vehicleWear = v === 'on';
    }
    else if (NUMBER_OPTIONS[a]) {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v) || v < 0) throw new Error(`${a} 는 0 이상 정수`);
      o[NUMBER_OPTIONS[a]] = v;
    }
    else throw new Error(`모르는 옵션: ${a}`);
  }
  return o;
}

/** 플래그를 바꾼 모델 사본 (FARM_SALE_DAILY_CAP · DAILY_ACTIVE_SOFT_CAP 켜고 끈 결과를 나란히 보려고). */
export function withFlags(model, { farmCap, softCap: active } = {}) {
  if (farmCap == null && active == null) return model;
  const m = { ...model, softCaps: structuredClone(model.softCaps) };
  if (farmCap != null) m.softCaps.FARM_SALE.enabled = farmCap;
  if (active != null) m.softCaps.DAILY_ACTIVE_SOFT.enabled = active;
  return m;
}

export function run(argv, base = loadModel()) {
  const args = parseArgs(argv);
  let model = withValues(withFlags(base, args), args);
  if (args.businessV2 != null || args.taxV2 != null) model = { ...model, business: structuredClone(model.business) };
  if (args.businessV2 != null && model.business.v2) model.business.v2.enabled = args.businessV2;
  if (args.taxV2 != null) model.business.taxV2 = args.taxV2;
  if (args.flyer != null && model.business.v2?.flyer) {
    model = { ...model, business: structuredClone(model.business) };
    model.business.v2.flyer.enabled = args.flyer;
  }
  if (args.vehicleWear != null) model = { ...model, vehicleWear: { ...model.vehicleWear, enabled: args.vehicleWear } };
  const opts = { seeds: args.seeds ?? model.simulation.seeds, days: args.days ?? model.simulation.days, baseSeed: args.baseSeed ?? model.simulation.baseSeed };
  const summary = summarize(model, simulate(model, opts));
  const checks = evaluate(model, summary);
  return { args, opts, summary, checks, model };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { args, opts, summary, checks, model } = run(process.argv.slice(2));
  if (args.json) {
    const daily = Object.fromEntries(Object.entries(summary.scenarios).map(([k, s]) => [k, s.daily]));
    console.log(JSON.stringify({ opts, checks, daily, goals: Object.fromEntries(Object.entries(summary.scenarios).map(([k, s]) => [k, s.goals])) }, null, 2));
  } else {
    console.log(markdown(model, summary, checks, opts));
  }
  if (args.check) {
    const failed = checks.filter((c) => !c.ok);
    for (const c of failed) console.error(`FAIL ${c.id}: ${c.detail}`);
    if (failed.length) process.exit(1);
  }
}
