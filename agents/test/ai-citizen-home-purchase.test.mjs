// AI 시민 5단계: 집 마련 다단계 ACTIVE (docs/agents/ai-citizen-home-purchase.md)
import { test } from 'node:test';
import { beforeEach } from 'node:test';
import { resetSharedPlanScheduler } from '../ai-citizen/plan-scheduler.mjs';
// aiCitizenFor 는 실행기 공용 판단 차례를 쓴다 — 시험마다 새로 (같은 시민을 여러 번 만드는 시험이 최소 간격에 걸리지 않게)
beforeEach(() => resetSharedPlanScheduler());
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ActiveController, PLANS, activeGateOf, aiCitizenFor, coinCausesOf } from '../ai-citizen/active.mjs';
import { activeEnvOf, shadowConfigOf } from '../ai-citizen/shadow.mjs';
import { buildPlannerInput, modelViewOf, recentResultsOf } from '../ai-citizen/home-planner.mjs';
import { Life, MAX_DECIDE_CANDIDATES, WALLET_PICKS } from '../life.mjs';
import { Goals } from '../goals.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { IdempotencyKeys, idempotentApi } from '../core/idempotency.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { loadCards } from '../card.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHINIL = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const SHINIL_ID = '00000000-0000-0000-0000-0000000000a1';
const OTHER_ID = '00000000-0000-0000-0000-0000000000b2';
const TARGET = '50000000-0000-0000-0000-000000000403';
const GARAGE = '50000000-0000-0000-0000-000000000777';
const NOW = Date.parse('2026-11-11T07:00:00Z');
const LOCAL = 'http://127.0.0.1:18080';
const ENV = { AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: SHINIL_ID, AI_CITIZEN_TARGET_HOME_ID: TARGET, AI_CITIZEN_ACTIVE_ENV: 'isolated-local',
  AI_CITIZEN_ACTIVE_PLAN: 'home-purchase' };
const RULE = { pick: 'explore', why: '탐험 성향', by: 'rule' };

/**
 * 가짜 격리 게임 서버. 낚시(물고기 + 도감 보상) · 판매(판매 대금) · 집 구매(가격 · 소유 · 잔액 · 같은 키는 처음 결과) ·
 * 코인 원장 · precheck(매물 확인) · 판단 기록 · 행동 기록을 흉내 낸다. 상태는 서버 쪽 사실만.
 */
function gameServer({ playerId = SHINIL_ID, coins = 1500, fish = [], price = 2000, status = 'AVAILABLE', precheck = null, decide = null,
  purchaseFails = 0 } = {}) {
  const s = { coins, fish: [...fish], homes: 0, residentialHomes: 0, version: 100, ledger: 40, ledgerTx: [], purchases: new Map(), price, status, owner: null };
  const calls = [], decisions = [], results = [];
  let failsLeft = purchaseFails, clock = 0;
  const tx = (amount, reasonType) => { s.coins += amount; s.ledger++; s.version++; s.ledgerTx.push({ amount, reasonType, createdAt: new Date(NOW + (++clock) * 1000).toISOString() }); };
  const props = () => [{ parcelId: TARGET, name: '정원 주택', propertyClass: 'HOME', price: s.price, status: s.owner ? 'SOLD' : s.status, requirements: { blockers: [] } },
    { parcelId: GARAGE, name: '차고', propertyClass: 'SMALL_GARAGE', price: 300, status: 'AVAILABLE', requirements: { blockers: [] } }];
  const api = async (method, path, body, opts = {}) => {
    calls.push({ method, path, body, key: opts?.key ?? opts?.headers?.['Idempotency-Key'] ?? null });
    const p = path.split('?')[0];
    if (method === 'GET' && p === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: {
      schema: 'world-state-v2', version: s.version, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: s.ledger },
      identity: { playerId, nickname: '신일' }, presence: { online: true, stale: false, placeId: 'hangang' },
      economy: { coins: s.coins, debt: { loans: 0, owed: 0 }, homes: s.homes, residentialHomes: s.residentialHomes, ownedHomeIds: s.owner ? ['asset-1'] : [] },
      content: { cooldowns: {}, fishing: { owned: s.fish.length } }, goals: {}, runtime: {}, recentEvents: [] } };
    if (method === 'GET' && p === '/api/v1/properties') return { ok: true, status: 200, json: { items: props() } };
    if (method === 'GET' && p === '/api/v1/fishing/catches') return { ok: true, status: 200, json: { items: s.fish.map((v, i) => ({ id: `f${i}`, salePrice: v })) } };
    if (method === 'GET' && p === '/api/v1/me/coin-transactions') return { ok: true, status: 200, json: { items: [...s.ledgerTx].reverse() } };
    if (method === 'POST' && p === '/api/v1/agent/decide') {
      decisions.push(body);
      if (decide) { const r = decide(body, decisions.length); if (r) return r; }
      const ai = body.shadow?.executedPolicy === 'AI';
      return { ok: true, status: 200, json: { id: decisions.length, pick: ai ? body.shadow.ai.action.toLowerCase() : body.rulePick, by: ai ? 'ai' : 'rule',
        shadow: !!body.shadow, executedPolicy: ai ? 'AI' : 'RULE' } };
    }
    if (method === 'POST' && p === '/api/v1/agent/actions/precheck') {
      if (precheck) return { ok: true, status: 200, json: { ...precheck, ledgerVersion: s.ledger } };
      const out = { verdict: 'READY', code: null, ledgerVersion: s.ledger };
      if (body.ledgerVersion < s.ledger) Object.assign(out, { verdict: 'BLOCKED', code: 'STALE_WORLD_STATE' });
      if (body.propertyId) {
        out.property = { propertyId: body.propertyId, price: body.propertyId === TARGET ? s.price : 300, status: s.status, owner: s.owner ? 'MINE' : 'NONE', residential: body.propertyId === TARGET };
        if (out.verdict === 'READY' && body.cost !== out.property.price) Object.assign(out, { verdict: 'BLOCKED', code: 'PRICE_CHANGED' });
      }
      return { ok: true, status: 200, json: out };
    }
    const m = p.match(/^\/api\/v1\/agent\/decisions\/(\d+)\/result$/);
    if (m) { results.push({ id: Number(m[1]), ...body }); return { ok: true, status: 200, json: {} }; }
    if (p === '/api/v1/agent/actions' || p === '/api/v1/agent/journal') return { ok: true, status: 200, json: {} };
    if (method === 'POST' && p === `/api/v1/property-parcels/${TARGET}/purchase`) {
      const key = opts?.key ?? opts?.headers?.['Idempotency-Key'];
      if (s.purchases.has(key)) return s.purchases.get(key);          // 같은 키: 처음 결과 그대로
      const expected = Number(new URL(`http://x${path}`).searchParams.get('expectedPrice'));
      let res;
      if (s.owner) res = { ok: false, status: 409, json: { code: 'ALREADY_OWNED' } };
      else if (s.status !== 'AVAILABLE') res = { ok: false, status: 409, json: { code: 'PARCEL_NOT_FOR_SALE' } };
      else if (expected && expected !== s.price) res = { ok: false, status: 409, json: { code: 'PRICE_CHANGED' } };
      else if (s.coins < s.price) res = { ok: false, status: 422, json: { code: 'INSUFFICIENT_COIN' } };
      else { tx(-s.price, 'PROPERTY_BUY'); s.owner = playerId; s.homes++; s.residentialHomes++; res = { ok: true, status: 201, json: { price: s.price, coinBalance: s.coins, propertyId: 'asset-1', parcelId: TARGET } }; }
      s.purchases.set(key, res);
      if (failsLeft > 0) { failsLeft--; throw Object.assign(new Error('socket hang up'), { name: 'TimeoutError' }); } // 결제는 됐는데 응답이 끊김
      return res;
    }
    return { ok: true, status: 200, json: {} };
  };
  const forbidden = () => calls.filter((c) => /\/loans|vehicle|\/farm|furniture|customization\/purchases|home-sites|GARAGE|000000000777/.test(c.path) && c.method !== 'GET');
  return { api, s, calls, decisions, results, forbidden, tx };
}

function fakeModel(answer) {
  const client = { model: 'qwen3:8b', calls: 0, async chat(messages) {
    client.calls++;
    client.last = messages;
    if (typeof answer === 'function') return answer(client.calls, messages);
    if (answer instanceof Error) throw answer;
    return typeof answer === 'string' ? answer : JSON.stringify(answer);
  } };
  return client;
}
const plan = (selectedAction, args, reason, cost = 0) => JSON.stringify({ schema: 'home-plan-v1', selectedAction, arguments: args, reasonSummary: reason,
  expectedCost: cost, expectedResult: '목표에 가까워진다', constraintsChecked: ['SHORTFALL_POSITIVE'] });
const viewOf = (messages) => JSON.parse(messages[1].content.slice('input: '.length));
/** 상태를 보고 정직하게 고르는 모델: 살 수 있으면 구매, 물고기로 메우면 판매, 아니면 낚시 */
const honestModel = () => fakeModel((n, messages) => {
  const v = viewOf(messages);
  if (v.buyCandidates?.length) return plan('BUY_PROPERTY', { propertyId: v.buyCandidates[0].propertyId }, '돈이 충분해 목표 집을 산다', v.buyCandidates[0].price);
  if (v.fish?.coversShortfall) return plan('WORK', { activity: 'sell' }, `목표 집까지 부족한 돈 ${v.shortfall}냥을 물고기를 팔아 채운다`);
  return plan('WORK', { activity: 'fishing' }, `목표 집까지 부족한 돈 ${v.shortfall}냥을 낚시로 번다`);
});

function controller(server, client, { env = ENV, base = LOCAL, fencing = 7, now = () => NOW } = {}) {
  const config = shadowConfigOf(env);
  let n = 0;
  return new ActiveController({ api: server.api, card: SHINIL, config, activeEnv: activeEnvOf({ env, base }), client, now,
    uuid: () => `22222222-3333-4444-8555-${String(++n).padStart(12, '0')}`, fencingToken: () => fencing,
    // 결과 정리 시작 시각: 가짜 서버 원장 시각(NOW + n초)과 같은 눈금 — 이 행동 뒤 원장만 센다
    isoNow: () => new Date(NOW + server.s.ledgerTx.length * 1000 + 500).toISOString() });
}

const GRID = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const CARD = loadCards(join(ROOT, 'cards'))[0];
/** 실제 Life.next · execute · tracked · aiBuyHome. 낚시 · 판매 몸체만 서버 상태를 바꾸는 가짜 (돈은 서버 원장으로만) */
function lifeWith(server, shadow, { rule = RULE, fishPerTrip = [140, 20, 135], collection = 100 } = {}) {
  const executed = [];
  const tracker = new ActionTracker({ api: server.api, uuid: (() => { let n = 0; return () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`; })() });
  const wander = new Wanderer(GRID, CARD, { rng: () => 0.5 });
  const keys = new IdempotencyKeys();
  const api = idempotentApi((method, path, body, headers) => server.api(method, path, body, { headers }), keys);
  const life = new Life({ wander, card: CARD, api, tracker, sleep: async () => {}, now: () => NOW });
  life.shadow = shadow;
  life.choose = async () => ({ ...rule, decisionId: null });
  const realPerform = life.perform.bind(life);
  life.perform = async (task) => {
    executed.push({ kind: task.kind, source: task.source, active: task.active === true });
    if (task.kind === 'ai_buy_home') return realPerform(task);
    if (task.kind === 'fishing') { for (const v of fishPerTrip) { server.s.fish.push(v); server.tx(collection, 'FISH_COLLECTION_REWARD'); } return { summary: `낚시로 ${fishPerTrip.length}마리 잡음`, count: fishPerTrip.length }; }
    if (task.kind === 'sell') { const n = server.s.fish.length; const paid = server.s.fish.reduce((a, b) => a + b, 0); server.s.fish = []; server.tx(paid, 'FISH_SALE'); return { summary: `물고기 ${n}마리를 팔아 ${paid}냥 벌음`, coins: paid, count: n }; }
    return { ok: true, summary: `${task.kind} 끝` };
  };
  life.startJitterMs = 0;
  return { life, executed, tracker };
}

// ---------- 정상 흐름 ----------

test('E2E(가짜 서버): 낚시 → 결과가 다음 입력에 → 판매 → 구매 → 사는 집 0→1 · 목표 완료 · 정확한 차감, 규칙 폴백 구매 없음', async () => {
  const server = gameServer({ coins: 1500 });
  const model = honestModel();
  const ctl = controller(server, model);
  // 낚시 3마리(판매 금액 485) · 도감 보상 30 → 1530, 부족 470 → 판매로 메움 → 2015 → 구매
  const { life, executed, tracker } = lifeWith(server, ctl, { fishPerTrip: [200, 150, 135], collection: 10 });
  for (let i = 0; i < 6 && !ctl.finished; i++) await life.next();
  await tracker.flush();
  assert.deepEqual(executed.map((e) => `${e.kind}:${e.source}`), ['fishing:ai', 'sell:ai', 'ai_buy_home:ai'], '낚시 → 판매 → 구매, 모두 AI');
  const inputs = server.decisions.filter((d) => d.shadow?.executedPolicy === 'AI').map((d) => d.shadow);
  assert.deepEqual(inputs.map((d) => `${d.ai.action}:${d.ai.arguments.activity ?? d.ai.arguments.propertyId}`), ['WORK:fishing', 'WORK:sell', `BUY_PROPERTY:${TARGET}`]);
  // 결과: 판매 대금 · 도감 보상 · 구매가 원장 사유로 나뉘어 구조화 결과에 들어간다
  assert.deepEqual(ctl.runs[0].result, { action: 'WORK', activity: 'fishing', propertyId: null, outcome: 'success', failure: null, caught: 3, sold: null,
    coinsDelta: 30, coinCauses: { FISH_COLLECTION_REWARD: 30 } });
  assert.deepEqual(ctl.runs[1].result.coinCauses, { FISH_SALE: 485 });
  assert.equal(ctl.runs[1].result.sold, 3);
  assert.equal(ctl.runs[2].paid, 2000);
  assert.deepEqual(ctl.runs[2].result.coinCauses, { PROPERTY_BUY: -2000 });
  assert.equal(server.s.coins, 1500 + 30 + 485 - 2000, '정확히 2,000 차감');
  assert.equal(server.s.residentialHomes, 1);
  assert.equal(ctl.finished.code, 'GOAL_DONE');
  assert.equal(ctl.purchases, 1);
  // 구매: 판단 가격 = precheck 가격 = 결제 가격, 판단마다 고정 키
  const pre = server.calls.find((c) => c.path === '/api/v1/agent/actions/precheck' && c.body.propertyId);
  assert.deepEqual({ ...pre.body, ledgerVersion: typeof pre.body.ledgerVersion }, { activity: 'buy_home', ledgerVersion: 'number', cost: 2000, propertyId: TARGET, fencingToken: 7 });
  const pay = server.calls.filter((c) => c.path.startsWith(`/api/v1/property-parcels/${TARGET}/purchase`));
  assert.equal(pay.length, 1);
  assert.match(pay[0].path, /expectedPrice=2000$/);
  assert.equal(pay[0].key, 'ai-home-3');
  assert.deepEqual(server.forbidden(), []);
  // 판단 결과 글: 원장 사유 · 사는 집 0→1
  const buyResult = server.results.find((r) => r.id === 3);
  assert.equal(buyResult.outcome, 'success');
  assert.ok(buyResult.result.startsWith('AI 집 구매 2000냥 완료 · 보유금 2015→15 (PROPERTY_BUY -2000) · 물고기 0→0 · 사는 집 0→1'), buyResult.result);
});

test('결과가 다음 판단 입력에 들어간다: recentResults(새것 먼저) · 물고기 수 · 판매 금액 · 부족분을 메우는지', async () => {
  const server = gameServer({ coins: 1500 });
  const seen = [];
  const model = fakeModel((n, messages) => { seen.push(viewOf(messages)); return plan('WORK', { activity: 'fishing' }, `목표 집까지 부족한 돈 ${seen.at(-1).shortfall}냥을 낚시로 번다`); });
  const ctl = controller(server, model);
  const { life } = lifeWith(server, ctl, { fishPerTrip: [100, 50], collection: 5 });
  await life.next();
  await life.next();
  assert.equal(seen[0].recentResults, undefined, '첫 판단은 직전 결과 없음');
  assert.deepEqual(seen[1].recentResults, [{ action: 'WORK', activity: 'fishing', propertyId: null, outcome: 'success', failure: null, caught: 2, sold: null,
    coinsDelta: 10, coinCauses: { FISH_COLLECTION_REWARD: 10 } }]);
  assert.deepEqual(seen[1].fish, { owned: 2, saleValue: 150, coversShortfall: false });
  assert.equal(seen[1].shortfall, 490);
  assert.ok(seen[1].availableActivities.includes('sell'), '물고기가 있으면 판매 후보');
  assert.ok(!seen[0].availableActivities.includes('sell'), '물고기가 없으면 판매 없음');
});

test('보상으로 이미 살 수 있으면 판매를 강요하지 않는다 (바로 구매)', async () => {
  const server = gameServer({ coins: 1990, fish: [] });
  const ctl = controller(server, honestModel());
  const { life, executed } = lifeWith(server, ctl, { fishPerTrip: [30], collection: 20 });
  for (let i = 0; i < 4 && !ctl.finished; i++) await life.next();
  assert.deepEqual(executed.map((e) => e.kind), ['fishing', 'ai_buy_home'], '낚시 보상으로 2,010 → 판매 없이 구매');
  assert.equal(server.s.residentialHomes, 1);
});

test('재시작(새 실행기 · 새 세션) 뒤: 서버 소유권으로 목표 완료 → 모델도 부르지 않고 추가 구매 · 돈벌이 AI 판단 없음', async () => {
  const server = gameServer({ coins: 2600 });
  const first = controller(server, honestModel());
  const one = lifeWith(server, first);
  await one.life.next();
  assert.equal(server.s.residentialHomes, 1);
  const model = honestModel();
  const restarted = controller(server, model);
  const two = lifeWith(server, restarted);
  await two.life.next();
  await two.life.next();
  assert.equal(model.calls, 0);
  assert.equal(restarted.finished.code, 'GOAL_DONE');
  assert.deepEqual(two.executed.map((e) => e.source), ['rule', 'rule']);
  assert.equal(server.calls.filter((c) => c.path.includes('/purchase')).length, 1);
});

// ---------- 구매 실패 · 차단 ----------

for (const [name, opts, answer, code] of [
  ['돈 부족 구매', { coins: 1500 }, plan('BUY_PROPERTY', { propertyId: TARGET }, '목표 집을 산다', 2000), 'INSUFFICIENT_FUNDS'],
  ['판매 중이 아닌 집', { coins: 2500, status: 'DISABLED' }, plan('BUY_PROPERTY', { propertyId: TARGET }, '돈이 충분해 목표 집을 산다', 2000), 'PROPERTY_UNAVAILABLE'],
  ['후보 밖 주택', { coins: 2500 }, plan('BUY_PROPERTY', { propertyId: 'HACK-999' }, '돈이 충분해 다른 집을 산다', 300), 'UNKNOWN_PROPERTY'],
  ['차고 구매', { coins: 2500 }, plan('BUY_PROPERTY', { propertyId: GARAGE }, '돈이 충분해 차고를 산다', 300), 'UNKNOWN_PROPERTY'],
  ['대출 도구', { coins: 1500 }, plan('TAKE_LOAN', {}, '목표 집까지 부족한 돈 500냥을 빌린다'), 'UNKNOWN_ACTION'],
  ['다른 활동 (농사)', { coins: 1500 }, plan('WORK', { activity: 'farming' }, '목표 집까지 부족한 돈 500냥을 농사로 번다'), 'ACTIVITY_UNAVAILABLE'],
]) {
  test(`차단: ${name} → AI 실행 판단 없음 · 구매 호출 0 · 규칙(지갑 안 씀)`, async () => {
    const server = gameServer(opts);
    const ctl = controller(server, fakeModel(answer));
    const { life, executed } = lifeWith(server, ctl);
    await life.next();
    assert.deepEqual(executed.map((e) => e.source), ['rule']);
    assert.equal(server.decisions[0].shadow.executedPolicy, 'RULE');
    assert.equal(server.decisions[0].shadow.fallback.code, code);
    assert.equal(server.calls.filter((c) => c.path.includes('/purchase')).length, 0);
    assert.equal(ctl.consecutiveFailures, 1);
  });
}

test('차단: 목표 집이 아닌 주거 매물은 ACTIVE 가 사지 않는다 (ACTIVE_PROPERTY_NOT_ALLOWED)', () => {
  const rec = { ai: { valid: true, action: 'BUY_PROPERTY', arguments: { propertyId: 'OTHER-HOME' } } };
  assert.deepEqual(activeGateOf(rec, PLANS['home-purchase'], TARGET), { ok: false, code: 'ACTIVE_PROPERTY_NOT_ALLOWED' });
  assert.deepEqual(activeGateOf({ ai: { valid: true, action: 'BUY_PROPERTY', arguments: { propertyId: TARGET } } }, PLANS['home-purchase'], TARGET), { ok: true, code: null });
  assert.deepEqual(activeGateOf({ ai: { valid: true, action: 'REPORT_RESULT', arguments: { status: 'WAITING' } } }, PLANS['home-purchase'], TARGET),
    { ok: false, code: 'ACTIVE_NO_PROGRESS' });
});

for (const [name, precheck] of [
  ['오래된 상태', { verdict: 'BLOCKED', code: 'STALE_WORLD_STATE' }],
  ['lease 오류', { verdict: 'INVALID', code: 'STALE_LEASE' }],
  ['매물 가격 변경', { verdict: 'BLOCKED', code: 'PRICE_CHANGED', property: { price: 2600 } }],
]) {
  test(`precheck 거절 (${name}) → 구매 안 함 · 판단 결과 skipped · 다음 판단은 최신 스냅샷부터`, async () => {
    const server = gameServer({ coins: 2500, precheck });
    const model = honestModel();
    const ctl = controller(server, model);
    const { life, executed } = lifeWith(server, ctl);
    await life.next();
    assert.deepEqual(executed.map((e) => e.source), ['rule']);
    assert.equal(server.calls.filter((c) => c.path.includes('/purchase')).length, 0);
    assert.equal(server.results[0].outcome, 'skipped');
    assert.equal(server.results[0].failureCode, precheck.code);
    assert.equal(ctl.runs[0].result.outcome, 'skipped');
    const before = server.calls.filter((c) => c.path === '/api/v1/agent/world-snapshot').length;
    await life.next();
    assert.ok(server.calls.filter((c) => c.path === '/api/v1/agent/world-snapshot').length > before, '다시 최신 상태를 읽는다');
  });
}

test('precheck 가 READY 여도 매물 가격이 판단과 다르면 사지 않는다 (PRICE_CHANGED)', async () => {
  const server = gameServer({ coins: 2500, precheck: { verdict: 'READY', code: null, property: { price: 2100 } } });
  const ctl = controller(server, honestModel());
  const { life } = lifeWith(server, ctl);
  await life.next();
  assert.equal(server.results[0].failureCode, 'PRICE_CHANGED');
  assert.equal(server.calls.filter((c) => c.path.includes('/purchase')).length, 0);
});

test('구매 응답 타임아웃: 새 키로 다시 사지 않고 같은 키로 결과를 확인 → 한 번만 결제 · 소유권으로 성공 확정', async () => {
  const server = gameServer({ coins: 2500, purchaseFails: 1 });
  const ctl = controller(server, honestModel());
  const { life } = lifeWith(server, ctl);
  await life.next();
  const pays = server.calls.filter((c) => c.path.includes('/purchase'));
  assert.equal(pays.length, 2, '응답이 끊겨 한 번 더 물었다');
  assert.equal(new Set(pays.map((c) => c.key)).size, 1, '같은 키');
  assert.equal(server.s.ledgerTx.filter((t) => t.reasonType === 'PROPERTY_BUY').length, 1, '결제는 한 번');
  assert.equal(server.s.coins, 500);
  assert.equal(ctl.runs[0].ok, true);
  assert.equal(ctl.finished.code, 'GOAL_DONE');
});

test('구매 API 거절(409)을 성공으로 기록하지 않는다 · 같은 키로 다시 묻지 않음 · 소유권 없음 → 실패', async () => {
  const server = gameServer({ coins: 2500 });
  const realApi = server.api;
  server.api = async (m, p, b, o) => (p.includes('/purchase') ? { ok: false, status: 409, json: { code: 'PARCEL_SOLD' } } : realApi(m, p, b, o));
  const ctl = controller(server, honestModel());
  const { life } = lifeWith(server, ctl);
  await life.next();
  assert.equal(ctl.runs[0].ok, false);
  assert.ok(ctl.runs[0].result.failure, '실패 코드');
  assert.equal(server.results.at(-1).outcome, 'failure');
  assert.equal(server.s.residentialHomes, 0);
  assert.equal(ctl.purchases, 0);
  assert.equal(ctl.finished, null, '한 번 실패로는 실험이 끝나지 않음 (연속 실패 한도까지)');
});

test('응답은 성공인데 서버 소유권이 없으면 성공으로 치지 않는다 (OWNERSHIP_MISSING)', async () => {
  const server = gameServer({ coins: 2500 });
  const realApi = server.api;
  server.api = async (m, p, b, o) => (p.includes('/purchase') ? { ok: true, status: 201, json: { price: 2000, coinBalance: 500 } } : realApi(m, p, b, o));
  const ctl = controller(server, honestModel());
  await lifeWith(server, ctl).life.next();
  assert.equal(ctl.runs[0].ok, false);
  assert.equal(ctl.runs[0].recovery, 'OWNERSHIP_MISSING');
  assert.equal(ctl.purchases, 0);
});

// ---------- 한도 · 모델 실패 · 다른 시민 · 환경 ----------

test('모델 오류 · 잘못된 출력이 연속 3번이면 실험 끝 (LIMIT_FAILURES) · 그동안 AI 실행 0', async () => {
  const server = gameServer();
  const ctl = controller(server, fakeModel('{"broken'));
  const { life, executed } = lifeWith(server, ctl);
  for (let i = 0; i < 5; i++) await life.next();
  assert.equal(ctl.finished.code, 'LIMIT_FAILURES');
  assert.ok(executed.every((e) => e.source === 'rule'));
  assert.equal(server.decisions.filter((d) => d.shadow?.executedPolicy === 'AI').length, 0);
});

test('행동 · 시간 · 모델 호출 한도: 넘으면 실험을 멈추고 마지막 상태를 남긴다', async () => {
  // 행동 한도: 12번 낚시 뒤 (서버 한도와 같은 수)
  const server = gameServer({ coins: 100 });
  const ctl = controller(server, honestModel());
  const { life } = lifeWith(server, ctl, { fishPerTrip: [1], collection: 0 });
  for (let i = 0; i < 14 && !ctl.finished; i++) await life.next();
  assert.equal(ctl.finished.code, 'LIMIT_ACTIONS');
  assert.equal(ctl.finished.counters.actions, PLANS['home-purchase'].maxActions);
  assert.ok(ctl.finished.last?.result, '마지막 결과');
  // 시간 한도
  let t = NOW;
  const s2 = gameServer();
  const timed = controller(s2, honestModel(), { now: () => t });
  const two = lifeWith(s2, timed);
  await two.life.next();
  t += PLANS['home-purchase'].maxDurationMs + 1;
  await two.life.next();
  assert.equal(timed.finished.code, 'LIMIT_DURATION');
  // 모델 호출 한도
  const s3 = gameServer();
  const calls = controller(s3, honestModel());
  calls.modelCalls = PLANS['home-purchase'].maxModelCalls;
  await lifeWith(s3, calls).life.next();
  assert.equal(calls.finished.code, 'LIMIT_MODEL_CALLS');
});

test('서버가 목표 완료 · 구매 한도 · 횟수 한도로 거절하면 실험 끝 (실행기 상태와 상관없이 서버 기록 기준)', async () => {
  for (const [code, finished] of [['ACTIVE_GOAL_DONE', 'GOAL_DONE'], ['ACTIVE_PURCHASE_LIMIT', 'ACTIVE_PURCHASE_LIMIT'], ['ACTIVE_LIMIT_REACHED', 'ACTIVE_LIMIT_REACHED']]) {
    const server = gameServer({ coins: 2500, decide: (b) => (b.shadow?.executedPolicy === 'AI' ? { ok: false, status: 409, json: { code } } : null) });
    const ctl = controller(server, honestModel());
    const { life, executed } = lifeWith(server, ctl);
    await life.next();
    assert.equal(ctl.finished.code, finished);
    assert.deepEqual(executed.map((e) => e.source), ['rule']);
  }
});

test('다른 시민 · 운영(원격) 환경 · 환경 표시 없음 → ACTIVE 없음 (규칙만)', async () => {
  const server = gameServer({ playerId: OTHER_ID, coins: 2500 });
  const model = honestModel();
  const ctl = controller(server, model);
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  assert.equal(model.calls, 0);
  assert.deepEqual(executed.map((e) => e.source), ['rule']);
  assert.equal(aiCitizenFor({ env: ENV, base: 'https://seoulisland.example.com', api: async () => assert.fail(), card: SHINIL }), null);
  assert.equal(aiCitizenFor({ env: { ...ENV, AI_CITIZEN_ACTIVE_ENV: undefined }, base: LOCAL, api: async () => assert.fail(), card: SHINIL }), null);
  assert.equal(aiCitizenFor({ env: { ...ENV, AI_CITIZEN_MODE: 'OFF' }, base: LOCAL, api: async () => assert.fail(), card: SHINIL }), null);
});

// ---------- 실험 중 지갑 보류 · 판단 기록 후보 ----------

test('실험 중 지갑 보류: 규칙 폴백의 지갑 활동은 산책으로, 큰 결정 루프는 쉰다 · 실험 끝나면 원래대로', async () => {
  const server = gameServer();
  const ctl = controller(server, fakeModel(Object.assign(new Error('down'), { code: 'MODEL_ERROR' })));
  const { life, executed } = lifeWith(server, ctl, { rule: { pick: 'farming', why: '농사 성향', by: 'rule' } });
  assert.equal(ctl.holdsWallet, true);
  await life.next();
  assert.deepEqual(executed.map((e) => e.kind), ['explore'], '농사(텃밭 · 씨앗) 대신 산책');
  const goals = new Goals({ card: SHINIL, api: async () => assert.fail('큰 결정 없음'), log: () => {} });
  goals.hold = () => ctl.holdsWallet === true;
  assert.equal(await goals.check(), null);
  ctl.finish('LIMIT_FAILURES');
  assert.equal(ctl.holdsWallet, false);
  await life.next();
  assert.equal(executed.at(-1).kind, 'farming', '실험이 끝나면 규칙 그대로');
  assert.ok(WALLET_PICKS.includes('farming') && WALLET_PICKS.includes('casino'));
});

test('판단 기록 후보는 6개 이하 (규칙 선택 포함) — 판매 후보까지 7개면 전에는 400 INVALID_REQUEST', async () => {
  const sent = [];
  const life = new Life({ wander: new Wanderer(GRID, CARD, { rng: () => 0.5 }), card: CARD, api: async (m, p, b) => { if (p === '/api/v1/agent/decide') sent.push(b); return { ok: true, json: { id: 1, pick: b?.rulePick } }; },
    sleep: async () => {}, now: () => NOW });
  const many = ['fishing', 'farming', 'minigame', 'explore', 'construction', 'battle', 'shopping', 'sell'].map((id) => ({ id, about: id }));
  life.rawCandidates = () => many;
  life.excludedReason = () => null;
  await life.choose();
  assert.equal(sent.length, 1);
  assert.ok(sent[0].candidates.length <= MAX_DECIDE_CANDIDATES, `${sent[0].candidates.length}개`);
  assert.ok(sent[0].candidates.some((c) => c.id === 'sell'), '규칙 선택(sell)은 꼭 넣는다');
  assert.ok(sent[0].explain.scores.every((s) => sent[0].candidates.some((c) => c.id === s.id)), '설명 점수도 보낸 후보만');
  const few = life.forDecide(many.slice(0, 3), 'fishing');
  assert.equal(few.length, 3, '6개 이하면 그대로');
});

test('입력 v2: recentResults 는 정해진 칸 · 최대 3개 · 새것 먼저, 원문 글 없음 · 코인 원장은 사유별 합', () => {
  const list = [1, 2, 3, 4].map((i) => ({ action: 'WORK', activity: 'fishing', outcome: 'success', caught: i, coinsDelta: i * 10, coinCauses: { FISH_COLLECTION_REWARD: i * 10 }, summary: '원문 글', reason: 'x' }));
  const out = recentResultsOf(list);
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((r) => r.caught), [4, 3, 2]);
  assert.ok(!JSON.stringify(out).includes('원문 글'));
  assert.deepEqual(coinCausesOf([{ amount: 30, reasonType: 'FISH_COLLECTION_REWARD', createdAt: '2026-11-11T07:00:02Z' },
    { amount: 500, reasonType: 'FISH_SALE', createdAt: '2026-11-11T07:00:03Z' }, { amount: 999, reasonType: 'OLD', createdAt: '2026-11-11T06:00:00Z' }], '2026-11-11T07:00:00Z'),
  { FISH_COLLECTION_REWARD: 30, FISH_SALE: 500 });
  const snap = { schema: 'world-state-v2', version: 1, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: 1 }, identity: { playerId: SHINIL_ID },
    presence: { online: true, stale: false }, economy: { coins: 1500, homes: 1, residentialHomes: 0 }, content: { fishing: { owned: 0 } } };
  const view = modelViewOf(buildPlannerInput({ snapshot: snap, properties: [], card: SHINIL, targetHomeId: TARGET, now: NOW }));
  assert.equal(view.fish, undefined, '물고기 없으면 v1 과 같은 모양');
  assert.equal(view.recentResults, undefined);
});
