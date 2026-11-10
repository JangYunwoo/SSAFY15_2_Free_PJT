// 목표 관리자와 반응형 재계획 (로드맵 6단계)
// node --test agents/test/planner.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Planner, expand, longGoals, pickCar, pickHome, shortGoal } from '../planner.mjs';
import { Goals } from '../goals.mjs';

const homes = [
  { parcelId: 'p1', name: '원룸', price: 10000, status: 'AVAILABLE', requirements: { blockers: ['INSUFFICIENT_COIN'] } },
  { parcelId: 'p2', name: '투룸', price: 20000, status: 'AVAILABLE', requirements: { blockers: [] } },
  { parcelId: 'p3', name: '펜트', price: 90000, status: 'AVAILABLE', requirements: { blockers: ['PROPERTY_LIMIT_REACHED'] } },
];
const models = [{ modelCode: 'S', price: 0, starter: true }, { modelCode: 'K3', price: 3000 }, { modelCode: 'K5', price: 6000 }, { modelCode: 'SUPER', price: 50000 }];

test('꿈과 성향으로 장기 목표를 정한다 (집 · 차 · 메인스토리 · 친구, 꿈이 없으면 여유 자금)', () => {
  assert.deepEqual(longGoals({ wish: '2층 집', stats: { story: 60 } }).map((g) => g.kind), ['own_home', 'story_complete']);
  assert.deepEqual(longGoals({ wish: '슈퍼카', stats: { social: 70 } }).map((g) => g.kind), ['own_car', 'story_complete', 'make_friends']);
  assert.ok(longGoals({ wish: '레이싱 1등' }).some((g) => g.kind === 'racing_practice'));
  assert.ok(longGoals({ wish: '맛집 도장깨기' }).some((g) => g.kind === 'savings'));
  for (const g of longGoals({ wish: '집 차' })) assert.ok(Object.keys(g.doneWhen).length, `${g.kind} 완료 조건`);
});

test('집 고르기: 살 수 없는 집은 빼고, 위험 감수가 높으면 더 비싼 집 · 슈퍼카 목표는 중간 차부터', () => {
  assert.equal(pickHome(homes, { risk: 10 }).parcelId, 'p1');
  assert.equal(pickHome(homes, { risk: 90 }).parcelId, 'p2', '펜트하우스는 보유 한도로 못 삼');
  assert.equal(pickCar(models, { wish: '슈퍼카' }).modelCode, 'K5');
  assert.equal(pickCar(models, { wish: '차' }).modelCode, 'K3');
});

test('중기 목표: 돈이 모자라면 계약금 · 현금 모으기, 모이면 사기 · 저축형은 현금, 아니면 계약금 20% + 대출', () => {
  const long = longGoals({ wish: '집' })[0];
  const saver = expand(long, { coins: 1000, homes }, { saving: 80, risk: 10 })[0];
  assert.equal(saver.kind, 'save_coins');
  assert.equal(saver.params.path, 'cash');
  assert.equal(saver.doneWhen.coinsAtLeast, Math.ceil(10000 / 0.85));
  const spender = expand(long, { coins: 1000, homes }, { saving: 20, risk: 10 })[0];
  assert.equal(spender.params.path, 'mortgage');
  assert.equal(spender.doneWhen.coinsAtLeast, 2000);
  const ready = expand(long, { coins: 3000, homes }, { saving: 20, risk: 10 })[0];
  assert.equal(ready.kind, 'buy_home');
  assert.deepEqual(ready.abandonWhen, { failuresAtLeast: 5 }, '포기 조건');
  const story = expand(longGoals({})[0], { act: 'ACT2' }, {})[0];
  assert.equal(story.doneWhen.storyActAtLeast, 'ACT3');
});

test('단기 목표: 모자란 돈을 하루 수입으로 나눠 오늘 벌 만큼, 오늘이 지나면 포기', () => {
  const now = Date.parse('2026-11-07T03:00:00Z');
  const mids = [{ key: 'mid.home.save.cash', kind: 'save_coins', priority: 90, params: { target: 13000 } }];
  const s = shortGoal(mids, { coins: 1000, dailyIncome: 4000 }, now);
  assert.equal(s.kind, 'earn_today');
  assert.equal(s.params.etaDays, 3);
  assert.equal(s.doneWhen.coinsAtLeast, 1000 + 4000);
  assert.equal(s.abandonWhen.deadlineAt, '2026-11-08T00:00:00.000Z');
  assert.equal(shortGoal(mids, { coins: 20000 }, now), null, '이미 모았으면 단기 목표 없음');
});

function fakeServer() {
  const goals = new Map();
  const puts = [];
  const failures = [];
  const api = async (method, path, body) => {
    if (method === 'PUT') { puts.push(body.goals.map((g) => g.key)); for (const g of body.goals) goals.set(g.key, { ...g, id: g.key, status: 'ACTIVE' }); return { ok: true, json: {} }; }
    if (method === 'GET') return { ok: true, json: { goals: [...goals.values()] } };
    if (path.endsWith('/failures')) { failures.push(body); const g = goals.get(path.split('/')[4]); g.failures = (g.failures ?? 0) + 1; if (g.failures >= 5) g.status = 'ABANDONED'; return { ok: true, json: { status: g.status } }; }
    return { ok: true, json: {} };
  };
  return { api, goals, puts, failures };
}

test('부분 재계획: 바뀐 가지만 다시 보낸다 (집값이 바뀌면 그 저축 목표만)', async () => {
  const s = fakeServer();
  const p = new Planner({ card: { wish: '집', saving: 80, risk: 10 }, api: s.api, now: () => Date.parse('2026-11-07T03:00:00Z') });
  await p.sync({ coins: 1000, homes, models });
  assert.ok(s.puts[0].includes('long.home') && s.puts[0].includes('mid.home.save.cash'));
  await p.sync({ coins: 1000, homes, models });
  assert.equal(s.puts.length, 1, '바뀐 것이 없으면 보내지 않는다');
  const pricier = homes.map((h) => (h.parcelId === 'p1' ? { ...h, price: 12000 } : h));
  await p.sync({ coins: 1000, homes: pricier, models });
  assert.deepEqual(s.puts[1].sort(), ['mid.home.save.cash', 'short.earn.2026-11-07'].sort(), '장기 목표 · 스토리는 그대로');
});

test('목표끼리 돈 겹침: 저축 목표가 묶은 돈은 옷 사는 데 쓰지 않고, 오늘 벌 목표가 있으면 돈 버는 일을 더 고른다', async () => {
  const s = fakeServer();
  const p = new Planner({ card: { wish: '집', saving: 80, risk: 10 }, api: s.api, now: () => Date.parse('2026-11-07T03:00:00Z') });
  await p.sync({ coins: 5000, homes, models });
  assert.equal(p.reserve(5000), 5000);
  assert.equal(p.spendable(5000), 0);
  assert.equal(p.spendable(20000), 20000 - Math.ceil(10000 / 0.85));
  assert.equal(p.activityBias('fishing'), 1.3);
  assert.equal(p.activityBias('explore'), 0.8);
  const goals = new Goals({ card: { wish: '집', talk: 50 }, api: async () => ({}), planner: p });
  const actions = goals.actions({ coin: 5000, vehicles: [], properties: [], loans: [], customization: {},
    catalog: [{ id: 'hat', slot: 'head', price: 300 }] });
  assert.ok(!actions.some((a) => a.id === 'buy_style'), '묶인 돈으로 모자 안 삼');
});

test('실패는 원인 코드로 목표에 남기고, 집 현금 구매가 막히면 계약금 + 대출 길로 그 가지만 바꾼다', async () => {
  const s = fakeServer();
  const p = new Planner({ card: { wish: '집', saving: 80, risk: 10 }, api: s.api, now: () => Date.parse('2026-11-07T03:00:00Z') });
  await p.sync({ coins: 12000, homes, models });
  assert.equal(p.preferredAction(), 'buy_home');
  await p.recordFailure('buy_home', 'INSUFFICIENT_COIN', '그새 돈이 줄었다');
  assert.equal(s.failures[0].code, 'INSUFFICIENT_COIN');
  assert.equal(p.homePath, 'mortgage');
  const keys = p.build({ coins: 12000, homes, models }).map((g) => g.key);
  assert.ok(keys.includes('mid.home.buy.mortgage'));
  assert.ok(keys.includes('long.home'), '장기 목표는 그대로');
  assert.equal(await p.recordFailure('repay_loan', 'X', ''), null, '목표와 상관없는 행동');
});

test('"맛집 도장깨기" 꿈은 집 사기 목표가 아니다 (예전 정규식 버그)', async () => {
  assert.ok(!longGoals({ wish: '서울섬 맛집 도장깨기' }).some((g) => g.kind === 'own_home'));
  assert.ok(longGoals({ wish: '포근한 집' }).some((g) => g.kind === 'own_home'));
  const goals = new Goals({ card: { wish: '서울섬 맛집 도장깨기' }, api: async () => ({}) });
  const actions = goals.actions({ coin: 50000, vehicles: [], loans: [], customization: {}, catalog: [], properties: homes });
  assert.ok(!actions.some((a) => a.id.includes('home')));
});

test('목표 종류(goalTypes)를 섞으면 종류마다 장기 목표가 생기고, 가구 욕심은 집 목표를 함께 갖는다', async () => {
  const { longGoals, goalTypeMultiplier, effortOf } = await import('../planner.mjs');
  const kinds = longGoals({ goalTypes: ['FISH_DEX', 'FURNITURE'] }).map((g) => g.kind);
  assert.ok(kinds.includes('fish_dex') && kinds.includes('furniture') && kinds.includes('own_home') && kinds.includes('story_complete'));
  assert.equal(longGoals({ goalTypes: ['GAMBLER'] }).find((g) => g.kind === 'jackpot').doneWhen.coinsAtLeast, 50000);
  assert.ok(goalTypeMultiplier({ goalTypes: ['GAME_ADDICT'] }, 'minigame') > 2);
  assert.equal(goalTypeMultiplier({ goalTypes: ['FISH_DEX', 'RICH'] }, 'fishing'), 3, '한 활동은 3배를 넘지 않는다');
  assert.equal(goalTypeMultiplier({}, 'fishing'), 1);
  assert.ok(effortOf({ goalTypes: ['EFFICIENT'] }) < 1);
  assert.ok(longGoals({ wish: '2층 집' }).some((g) => g.kind === 'own_home'), '목표 종류가 없으면 예전처럼 꿈 문장으로');
});

// Value: protects=수산생물 도감 목표가 도감 전체(200종: 물고기 · 갑각류 · 두족류)를 다 모아야 끝남; fails_when=도감이 늘었는데 목표가 40종 같은 옛 숫자에 머물러 일찍 끝나거나 카탈로그 종 수와 어긋남; why_new=수산생물 200종 확장; seam=GOAL_TYPE_LONGS.FISH_DEX → 서버 AgentGoals fishSpeciesAtLeast; no_claim=에이전트가 실제로 200종을 다 낚는 데 걸리는 시간
test('수산생물 도감 목표는 카탈로그 전체 200종을 모아야 끝난다', async () => {
  const { readFileSync } = await import('node:fs');
  const { FISH_DEX_TOTAL, GOAL_TYPE_LONGS } = await import('../planner.mjs');
  const catalog = JSON.parse(readFileSync(new URL('../../backend/src/main/resources/fishing/fish-catalog.v2.json', import.meta.url), 'utf8'));
  assert.equal(FISH_DEX_TOTAL, 200);
  assert.equal(catalog.species.length, FISH_DEX_TOTAL, '도감 전체 종 수와 같다');
  const goal = longGoals({ goalTypes: ['FISH_DEX'] }).find((g) => g.kind === 'fish_dex');
  assert.deepEqual(goal.doneWhen, { fishSpeciesAtLeast: 200 });
  assert.match(goal.title, /수산생물 도감.*200종/);
  assert.equal(GOAL_TYPE_LONGS.FISH_DEX.key, 'long.fishdex', '서버 마이그레이션이 다시 여는 목표 키');
});
