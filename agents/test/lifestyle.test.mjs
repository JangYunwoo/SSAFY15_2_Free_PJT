// 15단계: 집 · 차 · 가구 · 코디 고르기
// node --test agents/test/lifestyle.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIG_COOLDOWN_MS, chooseCar, chooseHome, cooled, nextFurniture, outfitFor, profileOf, taste } from '../lifestyle.mjs';

const homes = Array.from({ length: 9 }, (_, i) => ({ parcelId: `p${i}`, name: i < 5 ? `빌라${i}` : `아파트${i}`, propertyClass: i < 5 ? 'HOUSE' : 'APARTMENT',
  price: 5000 + i * 2500, status: 'AVAILABLE', requirements: { blockers: [] } }));
const models = [
  { modelCode: 'starter', price: 0, starter: true, owned: true },
  ...Array.from({ length: 9 }, (_, i) => ({ modelCode: `car${i}`, price: 2000 * (i + 1), owned: false })),
];

test('집: 가장 싼 집을 바로 사지 않고 프로필 종류 · 가격대에서 취향대로, 에이전트마다 다르게', () => {
  const picks = new Set();
  for (const name of ['하람', '도윤', 'Lena', 'ハル', '小雨', '구름곰']) {
    const r = chooseHome({ homes, card: { nickname: name, profile: { homeGoal: { type: 'any', tier: 'mid' } } }, coin: 100_000, dailyIncome: 1000 });
    assert.equal(r.mode, 'buy');
    assert.ok(r.home.price >= 10_000 && r.home.price <= 20_000, `mid 가격대: ${r.home.price}`);
    picks.add(r.home.parcelId);
  }
  assert.ok(picks.size >= 2, '모두 같은 집으로 몰리지 않는다');
  const apt = chooseHome({ homes, card: { nickname: '하람', profile: { homeGoal: { type: 'apartment', tier: 'starter' } } }, coin: 100_000 });
  assert.match(apt.home.name, /아파트/);
});

test('집: 계약금이 있어도 주간 수입으로 갚을 수 없으면 대출 대신 모으고, 대출을 싫어하면 대출하지 않는다', () => {
  const card = { nickname: '하람', risk: 50, profile: { homeGoal: { type: 'any', tier: 'starter' } } };
  const cheap = homes.slice(0, 3);
  const r1 = chooseHome({ homes: cheap, card, coin: 2000, dailyIncome: 2000 });
  assert.equal(r1.mode, 'mortgage');
  assert.ok(r1.loanAmount > 0);
  assert.equal(chooseHome({ homes: cheap, card, coin: 2000, dailyIncome: 0 }).mode, 'save');
  assert.equal(chooseHome({ homes: cheap, card: { ...card, profile: { ...card.profile, loanTolerance: 'none' } }, coin: 2000, dailyIncome: 5000 }).mode, 'save');
  assert.equal(chooseHome({ homes: cheap, card, coin: 100, dailyIncome: 5000 }).mode, 'save', '계약금 20% 전에는 모으기');
  assert.equal(chooseHome({ homes: [{ ...homes[0], requirements: { blockers: ['LICENSE'] } }], card, coin: 1e6 }), null);
});

test('차: 슈퍼카 목표는 오래 걸리면 중간 차 먼저, 목표 등급 차가 생기면 더 사지 않는다 · 같은 최고가 차로 몰리지 않음', () => {
  const card = { nickname: '하람', profile: { carGoal: { final: 'super', intermediate: true } } };
  const early = chooseCar({ models, card, coin: 5000, dailyIncome: 300 });
  assert.equal(early.stage, 'intermediate');
  assert.ok(early.car.price <= 5000 * 0.7);
  const rich = chooseCar({ models, card, coin: 100_000, dailyIncome: 300 });
  assert.equal(rich.stage, 'final');
  assert.ok(rich.car.price >= 14_000);
  const done = models.map((m) => (m.modelCode === rich.car.modelCode ? { ...m, owned: true } : m));
  assert.equal(chooseCar({ models: done, card, coin: 1e6 }), null);
  assert.equal(chooseCar({ models, card: { nickname: 'x', profile: { carGoal: { final: 'none' } } }, coin: 1e6 }), null);
  const finals = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => chooseCar({ models, card: { nickname: n, profile: { carGoal: { final: 'super' } } }, coin: 1e6 }).car.modelCode));
  assert.ok(finals.size >= 2, '여러 에이전트가 같은 최고가 차만 사지 않는다');
  const practical = chooseCar({ models, card: { nickname: '도윤', profile: { carGoal: { final: 'practical' } } }, coin: 1e6 });
  assert.ok(practical.car.price <= 8000, '실용형은 낮은 등급');
});

test('큰 구매 쿨다운 · 가구 취향 순서 · 활동별 코디 · 옛 카드 기본 프로필', () => {
  assert.equal(cooled(undefined, 0), true);
  assert.equal(cooled(1000, 1000 + BIG_COOLDOWN_MS - 1), false);
  const catalog = ['sofa', 'lamp', 'desk', 'plant', 'rug'].map((id) => ({ id, kind: 'furniture', price: 10 }));
  const a = nextFurniture(catalog, [], { nickname: '하람' }, 1000), b = nextFurniture(catalog, [], { nickname: 'Lena' }, 1000);
  assert.ok(a && b);
  assert.equal(nextFurniture(catalog, [{ itemId: a.id }], { nickname: '하람' }, 1000).id !== a.id, true, '놓은 가구는 다시 안 삼');
  assert.equal(outfitFor('fishing'), '작업복');
  assert.equal(outfitFor('minigame'), '외출복');
  assert.equal(outfitFor('chat'), '평상복');
  assert.equal(profileOf({ wish: '슈퍼카' }).carGoal.final, 'super');
  assert.ok(taste('a', 'x') !== taste('b', 'x'));
});

test('매장 라인업: 같은 값 차가 많으면 다른 에이전트가 적게 산 차부터 고른다', () => {
  const lineup = ['kr-kei-ttokttok', 'kr-sedan-hangang', 'jp-box-sakura', 'gm-jelly-bubble', 'us-pickup-ranch', 'de-sedan-autobahn']
    .map((modelCode, i) => ({ modelCode, price: 4800, starter: false, owned: false, agentOwners: i === 0 ? 0 : 5 }));
  const card = (nickname) => ({ nickname, profile: { carGoal: { final: 'practical' } } });
  for (const n of ['a', 'b', 'c', 'd']) assert.equal(chooseCar({ models: lineup, card: card(n), coin: 1e6 }).car.modelCode, 'kr-kei-ttokttok');
  const even = lineup.map((m) => ({ ...m, agentOwners: 1 }));
  const picks = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((n) => chooseCar({ models: even, card: card(n), coin: 1e6 }).car.modelCode));
  assert.ok(picks.size >= 2, '고르게 팔렸으면 취향대로 갈린다');
});
