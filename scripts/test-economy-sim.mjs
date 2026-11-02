// 13번 3장 경제 시뮬레이터 자체 테스트 (DB · 서버 없음).  node --test scripts/test-economy-sim.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyBps, bestCrop, bestOverSecond, clampToCap, evaluate, farmExpandPrice, fatigueBps, hourlyAt, loadModel, monopolies,
  mulberry32, percentile, repairCost, run, salesCapV2, settleBusiness, settleBusinessV2, simulatePlayer, softCap, summarize, simulate,
  wearAfterRace, withFlags, withValues,
} from './economy-sim.mjs';

const model = loadModel();
const FAT = model.fatigue;

test('반복 감소는 IncomeFatigue.bpsForStreak 와 같은 값 (IncomeSourceTest 와 같은 표)', () => {
  assert.equal(fatigueBps(0, FAT), 10_000);
  assert.equal(fatigueBps(4, FAT), 10_000);
  assert.equal(fatigueBps(5, FAT), 9_200);
  assert.equal(fatigueBps(6, FAT), 8_400);
  assert.equal(fatigueBps(30, FAT), 5_000);
  assert.equal(applyBps(125, 9_200), 115);
  assert.equal(applyBps(0, 9_200), 0);
});

test('하루 한도: 남은 만큼만 주고 넘으면 0, 한도 없음(null)은 그대로', () => {
  assert.equal(clampToCap(500, 0, 3000), 500);
  assert.equal(clampToCap(500, 2800, 3000), 200);
  assert.equal(clampToCap(500, 3000, 3000), 0);
  assert.equal(clampToCap(500, 3500, 3000), 0);
  assert.equal(clampToCap(9999, 1e9, null), 9999);
});

test('한 사람 하루 GAME_REWARD 합계는 한도를 넘지 않는다 (집중 시나리오 모든 날)', () => {
  const grinder = model.scenarios.find((s) => s.key === 'GRINDER');
  const r = simulatePlayer(model, grinder, 7);
  for (const d of r.days) {
    assert.ok((d.created.GAME_REWARD ?? 0) <= model.caps.GAME_REWARD, `day ${d.day} GAME_REWARD ${d.created.GAME_REWARD}`);
    assert.ok((d.created.FISH_SALE ?? 0) <= model.caps.FISH_SALE, `day ${d.day} FISH_SALE ${d.created.FISH_SALE}`);
    assert.ok(d.balance >= 0);
  }
});

test('숙련 분위 보간과 백분위', () => {
  const h = { p10: 100, p50: 500, p90: 900 };
  assert.equal(hourlyAt(h, 0), 100);
  assert.equal(hourlyAt(h, 0.3), 300);
  assert.equal(hourlyAt(h, 0.5), 500);
  assert.equal(hourlyAt(h, 0.7), 700);
  assert.equal(hourlyAt(h, 1), 900);
  assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(percentile([], 0.5), null);
});

test('사업 정산은 BusinessSector.settle 와 같은 식 — 예전 식 (BUSINESS_TAX_V2=false, 세금이 매출까지 포함한 이익에 붙음)', () => {
  const b = { ...model.business, taxV2: false };
  // 수산 주 매출 1,500 · 계약 달성: 보너스 300, 세전 1,000, 세금 100 → 지갑 −600 (13번 1-4 의 숫자)
  assert.deepEqual(settleBusiness(b, 'FISHERY', 1500, true), { revenue: 1500, bonus: 300, operatingCost: 800, penalty: 0, tax: 100, netProfit: 900, coinDelta: -600 });
  assert.equal(settleBusiness(b, 'FISHERY', 10_000, true).coinDelta, 80);
  assert.equal(settleBusiness(b, 'FISHERY', 20_000, true).coinDelta, -920);
  // 계약 실패: 보너스 없음 · 위약금
  assert.equal(settleBusiness(b, 'FISHERY', 0, false).coinDelta, -1300);
  // 부동산 운영은 매입가 2% 임대료 (최대 3,000)
  assert.equal(settleBusiness(b, 'REAL_ESTATE', 0, true, 500_000).bonus, 3000);
});

test('사업 세금 기준 v2 (13번 4-1, #8 사업 v2 와 함께 기본 켜짐): 사업이 만든 돈에만 10% · 순이익 = 지갑 증감', () => {
  assert.equal(model.business.taxV2, true, 'JSON 기본 = application.yml BUSINESS_TAX_V2 기본(true)');
  const b = { ...model.business, taxV2: true };
  // 매출 1,500: 보너스 300 − 운영비 800 = −500 → 세금 0, 순이익 = 지갑 −500 (흑자 아님)
  assert.deepEqual(settleBusiness(b, 'FISHERY', 1500, true), { revenue: 1500, bonus: 300, operatingCost: 800, penalty: 0, tax: 0, netProfit: -500, coinDelta: -500 });
  // 매출 10,000 · 20,000: 보너스 2,000(상한) − 800 = 1,200 → 세금 120 → +1,080 (매출이 늘어도 세금이 지갑을 깎지 않는다)
  assert.equal(settleBusiness(b, 'FISHERY', 10_000, true).coinDelta, 1080);
  assert.equal(settleBusiness(b, 'FISHERY', 20_000, true).coinDelta, 1080);
  assert.equal(settleBusiness(b, 'FISHERY', 20_000, true).netProfit, 1080);
  assert.equal(settleBusiness(b, 'FISHERY', 0, false).coinDelta, -1300);
  for (const rev of [0, 1500, 4000, 5000, 10_000, 50_000])
    for (const met of [true, false]) {
      const s = settleBusiness(b, 'MOTORSPORT', rev, met);
      assert.equal(s.netProfit, s.coinDelta, `순이익 = 지갑 (${rev}, ${met})`);
      assert.ok(s.tax >= 0);
    }
});

test('사업 v2 (13번 #8): 판매 상한 · 수익 상한 · 지갑 식이 BusinessV2Rules 와 같다', () => {
  const v2 = model.business.v2;
  assert.equal(v2.enabled, true, 'JSON 기본 = application.yml BUSINESS_V2_ENABLED 기본(true)');
  assert.equal(salesCapV2(v2, 1, 30, 10_000, true), 16);
  assert.equal(salesCapV2(v2, 2, 60, 10_000, true), 33);
  assert.equal(salesCapV2(v2, 3, 100, 10_000, true), 60);
  assert.equal(salesCapV2(v2, 1, 30, v2.stallBps, true), 8);
  assert.equal(salesCapV2(v2, 1, 30, v2.stallBps, false), 4);
  const b = { ...model.business, taxV2: true };
  // BusinessV2PostgresTest.v2RulesAreServerNumbers 와 같은 사례
  const lv1 = settleBusinessV2(b, 'FISHERY', 20_000, true, { unitsSold: 60, stockValue: 30_000, markup: 9_000, level: 1 });
  assert.equal(lv1.netProfit, 1500);
  assert.equal(lv1.coinDelta, 31_500);
  assert.equal(lv1.profitCapCut, 10_080 - 1_008 - 1_500);
  assert.equal(settleBusinessV2(b, 'FISHERY', 20_000, true, { unitsSold: 60, stockValue: 30_000, markup: 9_000, level: 3 }).netProfit, 3500);
  // 재고 없이 v2 식 = 예전 식 (세금 기준 둘 다)
  for (const taxV2 of [true, false]) {
    const old = settleBusiness({ ...b, taxV2 }, 'FISHERY', 6000, true);
    const now = settleBusinessV2({ ...b, taxV2 }, 'FISHERY', 6000, true, { level: 3 });
    assert.equal(now.coinDelta, old.coinDelta);
    assert.equal(now.netProfit, old.netProfit);
  }
});

test('농사: 행동당 순수입이 가장 큰 작물 · 확장 가격표 (CropCatalog 주석 400 · 800 · … · 2400)', () => {
  const best = bestCrop(model.farmCatalog);
  assert.equal(best.crop.code, 'STRAWBERRY');
  const rules = model.farmCatalog.farm;
  const prices = [];
  for (let p = rules.basePlots; p + rules.expandStep <= rules.maxPlots; p += rules.expandStep) prices.push(farmExpandPrice(rules, p));
  assert.deepEqual(prices, [400, 800, 1200, 1600, 2000, 2400]);
});

test('독점 판정 함수: 40% 초과만 걸린다 · 1위÷2위', () => {
  assert.deepEqual(monopolies({ A: 41, B: 59 }, 0.4).map((m) => m.source), ['A', 'B']);
  assert.deepEqual(monopolies({ A: 40, B: 30, C: 30 }, 0.4), []);
  assert.deepEqual(monopolies({}, 0.4), []);
  assert.equal(bestOverSecond({ A: 300, B: 100 }, { A: 10, B: 10 }), 3);
  assert.equal(bestOverSecond({ A: 300 }, { A: 10 }), null);
  assert.equal(bestOverSecond({ A: 300, B: 100 }, { A: 10, B: 0 }), null);
});

test('같은 시드는 같은 결과, 다른 시드는 다른 결과 (mulberry32)', () => {
  const a = mulberry32(42), b = mulberry32(42), c = mulberry32(43);
  const sa = [a(), a(), a()], sb = [b(), b(), b()], sc = [c(), c(), c()];
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  const casual = model.scenarios.find((s) => s.key === 'CASUAL');
  assert.deepEqual(simulatePlayer(model, casual, 99), simulatePlayer(model, casual, 99));
  assert.notDeepEqual(simulatePlayer(model, casual, 99).days.at(-1).balance, simulatePlayer(model, casual, 100).days.at(-1).balance);
});

test('전체 실행이 결정적이고, 지금 값 기준선은 독점 · 인플레이션 · 너무 빠름이 실패한다 (3-5)', () => {
  const opts = ['--seeds', '10'];
  const first = run(opts, model), second = run(opts, model);
  assert.deepEqual(first.checks, second.checks);
  const failed = new Set(first.checks.filter((c) => !c.ok).map((c) => c.id));
  for (const id of ['MONOPOLY', 'INFLATION', 'TOO_FAST']) assert.ok(failed.has(id), `${id} 가 실패해야 기준선 (지금: ${[...failed]})`);
});

test('판정은 기준을 바꾸면 통과로 바뀐다 (판정 함수가 기준값을 실제로 읽음)', () => {
  const loose = structuredClone(model);
  loose.check.monopolyShare = 1.0;
  loose.check.bestOverSecondDays = 999;
  const summary = summarize(loose, simulate(loose, { seeds: 5 }));
  assert.equal(evaluate(loose, summary).find((c) => c.id === 'MONOPOLY').ok, true);
});

test('소프트캡 식은 DailyActiveIncomeSoftCap.soft 와 같다 (기준까지 제값, 넘는 부분 비율 내림: 전체 30% · 작물 50%)', () => {
  const o = model.softCaps.DAILY_ACTIVE_SOFT.overBps;
  assert.equal(o, 3000, '10장 #10: 전체 소프트캡 30% (DAILY_ACTIVE_SOFT_CAP_OVER_BPS)');
  assert.equal(model.softCaps.FARM_SALE.overBps, 5000, '작물 한도 50% 는 고나현 값 그대로');
  assert.equal(softCap(500, 0, 6000, o), 500);
  assert.equal(softCap(200, 5900, 6000, o), 130);
  assert.equal(softCap(101, 6000, 6000, o), 30);
  assert.equal(softCap(200, 5900, 6000, model.softCaps.FARM_SALE.overBps), 150);
  assert.equal(softCap(1, 9000, 6000, o), 0);
  assert.equal(softCap(700, 9000, null, o), 700);
  assert.equal(model.softCaps.FARM_SALE.enabled, false, 'FARM_SALE_DAILY_CAP 기본 꺼짐 (고나현 합의 전)');
  assert.equal(model.softCaps.DAILY_ACTIVE_SOFT.enabled, true, 'DAILY_ACTIVE_SOFT_CAP 기본 켜짐');
});

test('켜진 한도: 하루 작물 판매 · 활동 수입 = 한도까지 제값 + 넘은 부분 비율 (집중 시나리오 모든 날)', () => {
  const grinder = model.scenarios.find((s) => s.key === 'GRINDER');
  const ACTIVE = model.softCaps.DAILY_ACTIVE_SOFT.reasons;
  const sum = (m, keys) => keys.reduce((a, k) => a + (m[k] ?? 0), 0);
  const within = (paid, face, cap, bps) => {
    const max = face <= cap ? face : cap + ((face - cap) * bps) / 10_000; // 내림이라 넘지 않는다
    assert.ok(paid <= max + 1e-9 && paid >= Math.min(face, cap) - 1e-9, `paid ${paid} face ${face} cap ${cap}`);
  };
  for (const seed of [3, 7, 11]) {
    for (const d of simulatePlayer(withFlags(model, { farmCap: true, softCap: false }), grinder, seed).days)
      within(d.created.FARM_CROP_SELL ?? 0, d.face.FARM_CROP_SELL ?? 0, model.caps.FARM_SALE, model.softCaps.FARM_SALE.overBps);
    for (const d of simulatePlayer(withFlags(model, { farmCap: false, softCap: true }), grinder, seed).days)
      within(sum(d.created, ACTIVE), sum(d.face, ACTIVE), model.caps.DAILY_ACTIVE_SOFT, model.softCaps.DAILY_ACTIVE_SOFT.overBps);
  }
  const total = (r, k) => r.days.reduce((a, d) => a + (d.created[k] ?? 0), 0);
  const off = simulatePlayer(withFlags(model, { farmCap: false, softCap: false }), grinder, 7);
  const farmOn = simulatePlayer(withFlags(model, { farmCap: true, softCap: false }), grinder, 7);
  assert.ok(total(farmOn, 'FARM_CROP_SELL') < total(off, 'FARM_CROP_SELL'), '작물 한도를 켜면 농사 수입이 준다');
  const content = (r) => r.days.reduce((a, d) => a + d.contentIncome, 0);
  assert.ok(content(simulatePlayer(withFlags(model, { softCap: true, farmCap: false }), grinder, 7)) < content(off), '소프트캡을 켜면 집중 사용자 수입이 준다');
});

test('플래그 옵션: --farm-cap · --soft-cap 은 모델 사본만 바꾼다', () => {
  const r = run(['--seeds', '2', '--farm-cap', 'on', '--soft-cap', 'off'], model);
  assert.equal(r.model.softCaps.FARM_SALE.enabled, true);
  assert.equal(r.model.softCaps.DAILY_ACTIVE_SOFT.enabled, false);
  assert.equal(model.softCaps.FARM_SALE.enabled, false, '원본은 그대로');
  assert.throws(() => run(['--farm-cap', 'maybe'], model));
});

test('차 내구도 (13번 5장, VehicleWearRulesTest 와 같은 표): 수리비 · 10판마다 −10% · 최소 50%', () => {
  const w = model.vehicleWear;
  assert.equal(w.enabled, false, 'JSON 기본 = VEHICLE_WEAR_ENABLED 기본(false)');
  assert.equal(repairCost(w, 4800, 100), 0);
  assert.equal(repairCost(w, 4800, 90), 48);
  assert.equal(repairCost(w, 4800, 50), 240);
  assert.equal(repairCost(w, 1001, 90), 11);
  assert.equal(repairCost(w, 0, 50), 0);
  assert.equal(wearAfterRace(w, 100, 8), 100);
  assert.equal(wearAfterRace(w, 100, 9), 90);
  assert.equal(wearAfterRace(w, 55, 9), 50);
});

test('--vehicle-wear 를 켜야 VEHICLE_REPAIR 소각이 생기고, 끄면 없다 (기본 꺼짐)', () => {
  const burned = (r) => Object.values(r.summary.scenarios).reduce((a, s) => a + (s.burnedByReason.VEHICLE_REPAIR ?? 0), 0);
  assert.equal(burned(run(['--seeds', '5'], model)), 0);
  assert.ok(burned(run(['--seeds', '5', '--vehicle-wear', 'on'], model)) > 0);
  assert.equal(model.vehicleWear.enabled, false, '켜는 옵션이 입력 JSON 을 바꾸지 않는다');
  assert.throws(() => run(['--vehicle-wear', 'maybe'], model));
});

test('홍보 전단 (13번 5장): 사업 v2 와 같이 켜짐 · --flyer off 면 BUSINESS_PROMOTION 소각 없음 · 주 3번 넘지 않음', () => {
  const burned = (r) => Object.values(r.summary.scenarios).reduce((a, s) => a + (s.burnedByReason.BUSINESS_PROMOTION ?? 0), 0);
  assert.equal(model.business.v2.flyer.enabled, true);
  assert.ok(burned(run(['--seeds', '5'], model)) > 0);
  assert.equal(burned(run(['--seeds', '5', '--flyer', 'off'], model)), 0);
  assert.equal(model.business.v2.flyer.enabled, true, '옵션이 입력 JSON 을 바꾸지 않는다');
  const grinder = model.scenarios.find((s) => s.key === 'GRINDER');
  const fl = model.business.v2.flyer;
  for (const d of simulatePlayer(model, grinder, 5).days) assert.ok((d.burned.BUSINESS_PROMOTION ?? 0) <= fl.price * fl.perWeek);
});

test('값 시나리오 옵션 (10장 #10): 모델 사본만 바꾸고, 잘못된 값은 거절', () => {
  const m = withValues(model, { softCapAmount: 5000, softCapOverBps: 4000, farmCapAmount: 1000, farmCapOverBps: 0, cropPricePct: 50,
    farmExpandUnit: 400, firstCarPrice: 3500, premiumPrice: 14000, homeExpansion: 25000 });
  assert.equal(m.caps.DAILY_ACTIVE_SOFT, 5000);
  assert.equal(m.softCaps.DAILY_ACTIVE_SOFT.overBps, 4000);
  assert.equal(m.caps.FARM_SALE, 1000);
  assert.equal(m.softCaps.FARM_SALE.overBps, 0);
  assert.equal(m.farmCatalog.crops.find((c) => c.code === 'STRAWBERRY').rare.sellPrice, 200);
  assert.equal(m.farmCatalog.farm.expandPriceUnit, 400);
  assert.equal(m.prices.firstCar, 3500);
  assert.deepEqual(m.prices.premiumApt, { min: 14000, max: 14000 });
  assert.equal(m.lateSinks.homeExpansion.enabled, true);
  // 원본 그대로
  assert.equal(model.caps.DAILY_ACTIVE_SOFT, 6000);
  assert.equal(model.softCaps.DAILY_ACTIVE_SOFT.overBps, 3000);
  assert.equal(model.softCaps.FARM_SALE.overBps, 5000);
  assert.equal(model.prices.firstCar, 4800);
  assert.equal(model.farmCatalog.farm.expandPriceUnit, 200);
  assert.equal(model.lateSinks.homeExpansion.enabled, false, '집 확장은 고나현 협의 전이라 기본 꺼짐');
  assert.equal(withValues(model, {}), model, '옵션 없으면 원본 그대로');
  assert.throws(() => run(['--premium-price', '-1'], model));
  assert.throws(() => run(['--crop-price-pct', 'abc'], model));
});

test('집 확장 (고나현 협의 제안): 켜야 HOME_EXPANSION 소각이 생기고 일반 · 숙련만 산다', () => {
  const burned = (r, k) => r.summary.scenarios[k].burnedByReason.HOME_EXPANSION ?? 0;
  const off = run(['--seeds', '5'], model);
  const on = run(['--seeds', '5', '--home-expansion', '25000'], model);
  for (const k of ['NEW', 'CASUAL', 'SKILLED', 'GRINDER']) assert.equal(burned(off, k), 0);
  assert.ok(burned(on, 'CASUAL') > 0 && burned(on, 'SKILLED') > 0);
  assert.equal(burned(on, 'GRINDER'), 0);
  assert.equal(burned(on, 'NEW'), 0);
  assert.ok(on.summary.scenarios.CASUAL.createBurnWindow < off.summary.scenarios.CASUAL.createBurnWindow);
});

test('시뮬 게이트 (10장 #10): 기본값은 격차 · 너무 느림 · 다양성 통과, 일반 사용자는 소프트캡에 안 닿아 그대로', () => {
  const r = run(['--seeds', '20'], model);
  const ok = Object.fromEntries(r.checks.map((c) => [c.id, c.ok]));
  assert.equal(ok.GAP, true, '전체 소프트캡 30% 로 집중 ÷ 일반 ≤ 4');
  assert.equal(ok.TOO_SLOW, true);
  assert.equal(ok.DIVERSITY, true);
  assert.ok(r.summary.scenarios.GRINDER.goals.PREMIUM_APT.day.p50 >= model.check.tooFast.GRINDER, '집중 프리미엄 5일차 이상');
  const half = run(['--seeds', '20', '--soft-cap-over-bps', '5000'], model);
  assert.equal(half.checks.find((c) => c.id === 'GAP').ok, false, '예전 50% 면 격차 실패');
  const cas = (x) => x.summary.scenarios.CASUAL;
  assert.equal(cas(r).goals.PREMIUM_APT.day.p50, cas(half).goals.PREMIUM_APT.day.p50, '일반 사용자 진행은 그대로');
  assert.ok(cas(r).finaleShare >= 0.95, `일반 엔딩 도달 ${cas(r).finaleShare}`);
});

test('고나현 제안 묶음 (작물 한도 켬 · 넘으면 0% · 프리미엄 14,000 · 집 확장 25,000): 인플레이션 · 너무 빠름 · 격차 통과', () => {
  const r = run(['--seeds', '20', '--farm-cap', 'on', '--farm-cap-over-bps', '0', '--premium-price', '14000', '--home-expansion', '25000'], model);
  const ok = Object.fromEntries(r.checks.map((c) => [c.id, c.ok]));
  for (const id of ['INFLATION', 'TOO_FAST', 'TOO_SLOW', 'GAP', 'DIVERSITY']) assert.equal(ok[id], true, id);
  assert.ok(r.summary.scenarios.CASUAL.finaleShare >= 0.95);
});
