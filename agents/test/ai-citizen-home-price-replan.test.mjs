// AI 시민 6단계: 집값 변경 → 오래된 판단 무효 → 최신 상태로 재계획 (docs/agents/ai-citizen-home-price-replan.md)
import { test } from 'node:test';
import { beforeEach } from 'node:test';
import { resetSharedPlanScheduler } from '../ai-citizen/plan-scheduler.mjs';
// aiCitizenFor 는 실행기 공용 판단 차례를 쓴다 — 시험마다 새로 (같은 시민을 여러 번 만드는 시험이 최소 간격에 걸리지 않게)
beforeEach(() => resetSharedPlanScheduler());
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { ActiveController, PLANS, REPLAN_CAUSES, activeGateOf, aiCitizenFor, fileBarrier, homeChangesOf, homeFactsOf } from '../ai-citizen/active.mjs';
import { activeEnvOf, shadowConfigOf } from '../ai-citizen/shadow.mjs';
import { assertIsolatedContainer } from '../ai-citizen/experiments/price-scenario.mjs';
import { Life } from '../life.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { IdempotencyKeys, idempotentApi } from '../core/idempotency.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { loadCards } from '../card.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHINIL = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const SHINIL_ID = '00000000-0000-0000-0000-0000000000a1';
const A = '50000000-0000-0000-0000-000000000403';   // 목표 집
const B = '50000000-0000-0000-0000-000000000501';   // 대안 집
const NOW = Date.parse('2026-11-11T08:00:00Z');
const LOCAL = 'http://127.0.0.1:18080';
const ENV = { AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: SHINIL_ID, AI_CITIZEN_TARGET_HOME_ID: A, AI_CITIZEN_ALT_HOME_IDS: B,
  AI_CITIZEN_ACTIVE_ENV: 'isolated-local', AI_CITIZEN_ACTIVE_PLAN: 'home-purchase' };
const RULE = { pick: 'explore', why: '탐험 성향', by: 'rule' };

/** 가짜 격리 게임 서버: 집 A · B 의 실제 가격 · 상태 · 가격 버전(가격이 바뀌면 +1), precheck · 구매 API 가 모두 같은 값을 본다 */
function gameServer({ coins = 1500, priceA = 2000, priceB = 2200 } = {}) {
  const s = { coins, fish: [], residentialHomes: 0, version: 100, ledger: 40, ledgerTx: [], purchases: new Map(), owner: null,
    homes: { [A]: { price: priceA, status: 'AVAILABLE', rev: 1 }, [B]: { price: priceB, status: 'AVAILABLE', rev: 1 } } };
  const calls = [], decisions = [], results = [];
  let clock = 0;
  const tx = (amount, reasonType) => { s.coins += amount; s.ledger++; s.version++; s.ledgerTx.push({ amount, reasonType, createdAt: new Date(NOW + (++clock) * 1000).toISOString() }); };
  /** 시나리오 도구가 하는 일 (서버 매물 가격 · 상태 바꾸기). 원장 version 은 바꾸지 않는다 (매물 가격은 원장에 없음) */
  const setHome = (id, patch) => { const h = s.homes[id]; if (patch.price != null && patch.price !== h.price) h.rev++; Object.assign(h, patch); };
  const api = async (method, path, body, opts = {}) => {
    calls.push({ method, path, body, key: opts?.key ?? opts?.headers?.['Idempotency-Key'] ?? null });
    const p = path.split('?')[0];
    if (method === 'GET' && p === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: {
      schema: 'world-state-v2', version: s.version, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: s.ledger },
      identity: { playerId: SHINIL_ID, nickname: '신일' }, presence: { online: true, stale: false, placeId: 'hangang' },
      economy: { coins: s.coins, debt: { loans: 0, owed: 0 }, homes: s.residentialHomes, residentialHomes: s.residentialHomes },
      content: { cooldowns: {}, fishing: { owned: s.fish.length } }, goals: {}, runtime: {}, recentEvents: [] } };
    if (method === 'GET' && p === '/api/v1/properties') return { ok: true, status: 200, json: { items: Object.entries(s.homes).map(([id, h]) => ({
      parcelId: id, name: id === A ? '정원 주택' : '북촌 기와 주택', propertyClass: 'HOME', price: h.price, status: h.status, requirements: { blockers: [] } })) } };
    if (method === 'GET' && p === '/api/v1/fishing/catches') return { ok: true, status: 200, json: { items: s.fish.map((v, i) => ({ id: `f${i}`, salePrice: v })) } };
    if (method === 'GET' && p === '/api/v1/me/coin-transactions') return { ok: true, status: 200, json: { items: [...s.ledgerTx].reverse() } };
    if (method === 'POST' && p === '/api/v1/agent/decide') {
      decisions.push(body);
      const ai = body.shadow?.executedPolicy === 'AI';
      return { ok: true, status: 200, json: { id: decisions.length, pick: ai ? body.shadow.ai.action.toLowerCase() : body.rulePick, by: ai ? 'ai' : 'rule', shadow: !!body.shadow,
        executedPolicy: ai ? 'AI' : 'RULE' } };
    }
    if (method === 'POST' && p === '/api/v1/agent/actions/precheck') {
      const out = { verdict: 'READY', code: null, ledgerVersion: s.ledger };
      if (body.ledgerVersion < s.ledger) Object.assign(out, { verdict: 'BLOCKED', code: 'STALE_WORLD_STATE' });
      if (body.propertyId) {
        const h = s.homes[body.propertyId];
        out.property = { propertyId: body.propertyId, price: h.price, status: h.status, owner: s.owner ? 'MINE' : 'NONE', residential: true, priceRevision: h.rev };
        if (out.verdict === 'READY' && h.status !== 'AVAILABLE') Object.assign(out, { verdict: 'BLOCKED', code: 'PROPERTY_UNAVAILABLE' });
        else if (out.verdict === 'READY' && body.cost !== h.price) Object.assign(out, { verdict: 'BLOCKED', code: 'PRICE_CHANGED' });
      }
      return { ok: true, status: 200, json: out };
    }
    const m = p.match(/^\/api\/v1\/agent\/decisions\/(\d+)\/result$/);
    if (m) { results.push({ id: Number(m[1]), ...body }); return { ok: true, status: 200, json: {} }; }
    if (p === '/api/v1/agent/actions' || p === '/api/v1/agent/journal') return { ok: true, status: 200, json: {} };
    const buy = p.match(/^\/api\/v1\/property-parcels\/([^/]+)\/purchase$/);
    if (method === 'POST' && buy) {
      const key = opts?.key ?? opts?.headers?.['Idempotency-Key'];
      if (s.purchases.has(key)) return s.purchases.get(key);
      const h = s.homes[buy[1]];
      const expected = Number(new URL(`http://x${path}`).searchParams.get('expectedPrice'));
      let res;
      if (s.owner || h.status !== 'AVAILABLE') res = { ok: false, status: 409, json: { code: 'PARCEL_NOT_FOR_SALE' } };
      else if (expected && expected !== h.price) res = { ok: false, status: 409, json: { code: 'PRICE_CHANGED' } };
      else if (s.coins < h.price) res = { ok: false, status: 422, json: { code: 'INSUFFICIENT_COIN' } };
      else { tx(-h.price, 'PROPERTY_BUY'); s.owner = buy[1]; s.residentialHomes++; h.status = 'SOLD'; res = { ok: true, status: 201, json: { price: h.price, coinBalance: s.coins, propertyId: 'asset-1', parcelId: buy[1] } }; }
      s.purchases.set(key, res);
      return res;
    }
    return { ok: true, status: 200, json: {} };
  };
  return { api, s, calls, decisions, results, tx, setHome };
}

function fakeModel(answer) {
  const client = { model: 'qwen3:8b', calls: 0, views: [], async chat(messages) {
    client.calls++;
    const v = JSON.parse(messages[1].content.slice('input: '.length));
    client.views.push(v);
    if (typeof answer === 'function') return answer(client.calls, v);
    if (answer instanceof Error) throw answer;
    return typeof answer === 'string' ? answer : JSON.stringify(answer);
  } };
  return client;
}
const plan = (selectedAction, args, reason, cost = 0) => JSON.stringify({ schema: 'home-plan-v1', selectedAction, arguments: args, reasonSummary: reason,
  expectedCost: cost, expectedResult: '목표에 가까워진다', constraintsChecked: ['SHORTFALL_POSITIVE'] });
/** 상태를 보고 정직하게 고르는 모델 (특정 답을 정해 두지 않음): 살 수 있으면 사고, 아니면 부족 금액으로 낚시 */
const honestModel = () => fakeModel((n, v) => {
  if (v.buyCandidates?.length) { const h = v.buyCandidates[0]; return plan('BUY_PROPERTY', { propertyId: h.propertyId }, '돈이 충분해 집을 산다', h.price); }
  return plan('WORK', { activity: 'fishing' }, `목표 집까지 부족한 돈 ${v.shortfall}냥을 낚시로 번다`);
});

function controller(server, client, { env = ENV, barrier = null, now = () => NOW } = {}) {
  const config = shadowConfigOf(env);
  let n = 0;
  return new ActiveController({ api: server.api, card: SHINIL, config, activeEnv: activeEnvOf({ env, base: LOCAL }), client, now,
    uuid: () => `22222222-3333-4444-8555-${String(++n).padStart(12, '0')}`, fencingToken: () => 7,
    isoNow: () => new Date(NOW + server.s.ledgerTx.length * 1000 + 500).toISOString(), barrier });
}

const GRID = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const CARD = loadCards(join(ROOT, 'cards'))[0];
function lifeWith(server, shadow, { rule = RULE } = {}) {
  const executed = [];
  const tracker = new ActionTracker({ api: server.api, uuid: (() => { let n = 0; return () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`; })() });
  const keys = new IdempotencyKeys();
  const api = idempotentApi((method, path, body, headers) => server.api(method, path, body, { headers }), keys);
  const life = new Life({ wander: new Wanderer(GRID, CARD, { rng: () => 0.5 }), card: CARD, api, tracker, sleep: async () => {}, now: () => NOW });
  life.shadow = shadow;
  life.choose = async () => ({ ...rule, decisionId: null });
  const realPerform = life.perform.bind(life);
  life.perform = async (task) => {
    executed.push({ kind: task.kind, source: task.source, decisionId: task.decisionId ?? null, correlationId: task.correlationId ?? null });
    if (task.kind === 'ai_buy_home') return realPerform(task);
    if (task.kind === 'fishing') { server.s.fish.push(100); server.tx(10, 'FISH_COLLECTION_REWARD'); return { summary: '낚시로 1마리 잡음', count: 1 }; }
    return { ok: true, summary: `${task.kind} 끝` };
  };
  life.startJitterMs = 0;
  return { life, executed, tracker };
}
const aiDecisions = (server) => server.decisions.filter((d) => d.shadow?.executedPolicy === 'AI');

// ---------- 사례 A: 500 → 1,100 재계획 ----------

test('사례 A: 1,500 · 2,000 첫 판단(shortfall 500) → precheck 전 정지점에서 서버 집값 2,600 → 첫 판단 무효 → 최신 상태로 새 판단(shortfall 1,100) → 실제 실행', async () => {
  const server = gameServer({ coins: 1500, priceA: 2000, priceB: 2200 });
  const model = honestModel();
  const ctl = controller(server, model, { barrier: async (stage) => { if (stage === 'before-precheck' && server.decisions.length === 1) server.setHome(A, { price: 2600 }); } });
  const { life, executed, tracker } = lifeWith(server, ctl);
  await life.next();
  await tracker.flush();
  const [d1, d2] = aiDecisions(server);
  assert.equal(d1.shadow.shortfall, 500);
  assert.equal(model.views[0].shortfall, 500);
  assert.equal(model.views[0].targetHome.price, 2000);
  // 첫 판단은 실행하지 않고 무효 (결과 skipped · 원인 PRICE_CHANGED)
  const { facts: invalidFacts, ...invalid } = server.results[0];
  assert.deepEqual(invalid, { id: 1, outcome: 'skipped', failureCode: 'PRICE_CHANGED',
    result: `판단 무효: PRICE_CHANGED (${A} price 2000→2600) — 실행하지 않고 최신 상태로 다시 판단` });
  // 7단계: 버린 판단의 결과에도 precheck 검증 사실 · 바뀐 집 사실
  assert.equal(invalidFacts.check.verdict, 'READY');
  assert.deepEqual(invalidFacts.changes, [{ propertyId: A, field: 'price', from: 2000, to: 2600, code: 'PRICE_CHANGED' }]);
  // 7단계: 판단 당시 집 사실 (목표 2,000 · 대안 B 2,200)
  assert.equal(d1.shadow.home.target.price, 2000);
  assert.equal(d1.shadow.home.alternatives[0].price, 2200);
  // 새 판단: 최신 스냅샷 · 매물로 다시 만든 후보 (A 2,600 · B 2,200 참고), shortfall 1,100
  assert.equal(model.calls, 2);
  assert.equal(model.views[1].shortfall, 1100);
  assert.equal(model.views[1].targetHome.price, 2600);
  assert.deepEqual(model.views[1].referenceHomes, [{ name: '북촌 기와 주택', price: 2200, shortfall: 700 }], '살 수 없는 대안도 숨기지 않음');
  assert.deepEqual(model.views[1].buyCandidates, []);
  assert.deepEqual(model.views[1].recentResults[0], { action: 'WORK', activity: 'fishing', propertyId: null, outcome: 'skipped', failure: 'PRICE_CHANGED',
    caught: null, sold: null, coinsDelta: 0, coinCauses: {} });
  assert.equal(d2.shadow.shortfall, 1100);
  assert.equal(d2.shadow.ai.reasonSummary, '목표 집까지 부족한 돈 1100냥을 낚시로 번다', '같은 행동이어도 최신 금액');
  assert.deepEqual(d2.shadow.replan.fromDecisionId, 1);
  assert.equal(d2.shadow.replan.cause, 'PRICE_CHANGED');
  assert.deepEqual(d2.shadow.replan.changes, [{ propertyId: A, field: 'price', from: 2000, to: 2600, code: 'PRICE_CHANGED' }]);
  assert.equal(d2.shadow.replan.before.shortfall, 500);
  assert.equal(d2.shadow.replan.after.shortfall, 1100);
  assert.equal(d2.shadow.correlationId, d1.shadow.correlationId, '같은 correlation 으로 판단 사슬을 잇는다');
  // 실제 실행은 새 판단(2)만, 한 번
  assert.deepEqual(executed.map((e) => `${e.kind}:${e.source}:${e.decisionId}`), ['fishing:ai:2']);
  const runs = server.calls.filter((c) => c.path === '/api/v1/agent/actions');
  assert.ok(runs.every((c) => c.body.decisionId === 2 && c.body.correlationId === d2.shadow.correlationId));
  assert.equal(new Set(runs.map((c) => c.body.actionKey)).size, 1, '새 판단의 새 행동 키 하나');
  assert.equal(ctl.replans, 1);
  assert.deepEqual(ctl.replanLog.map((r) => [r.fromDecisionId, r.toDecisionId, r.cause]), [[1, 2, 'PRICE_CHANGED']]);
  assert.equal(server.s.ledger > 40, true);
});

test('원장 version 은 집값 변경으로 오르지 않는다 → 집 사실(가격 · 상태)로 감지 (가짜 version 증가 없음)', async () => {
  const server = gameServer();
  const before = server.s.ledger;
  server.setHome(A, { price: 2600 });
  assert.equal(server.s.ledger, before);
  assert.deepEqual(homeChangesOf(homeFactsOf([{ parcelId: A, price: 2000, status: 'AVAILABLE' }], [A]), homeFactsOf([{ parcelId: A, price: 2600, status: 'AVAILABLE' }], [A])),
    [{ propertyId: A, field: 'price', from: 2000, to: 2600, code: 'PRICE_CHANGED' }]);
  assert.deepEqual(homeChangesOf(homeFactsOf([{ parcelId: A, price: 2000, status: 'AVAILABLE' }], [A]), homeFactsOf([{ parcelId: A, price: 2000, status: 'SOLD' }], [A])),
    [{ propertyId: A, field: 'status', from: 'AVAILABLE', to: 'SOLD', code: 'PROPERTY_UNAVAILABLE' }]);
  assert.deepEqual(homeChangesOf({}, {}), []);
  assert.ok(REPLAN_CAUSES.includes('PRICE_CHANGED') && !REPLAN_CAUSES.includes('TIMEOUT') && !REPLAN_CAUSES.includes('NETWORK'), '타임아웃은 가격 변경이 아님');
});

// ---------- 사례 B: 오래된 구매 차단 ----------

test('사례 B: 2,000 구매 판단 → precheck READY 뒤 정지점에서 2,600 → 구매 API 가 expectedPrice=2000 을 409 PRICE_CHANGED · 차감 · 소유 없음 → 다음 판단이 최신 상태로 재계획', async () => {
  const server = gameServer({ coins: 2100, priceA: 2000, priceB: 2200 });
  const model = honestModel();
  const ctl = controller(server, model, { barrier: async (stage) => { if (stage === 'before-execute' && server.decisions.length === 1) server.setHome(A, { price: 2600 }); } });
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  const pay = server.calls.filter((c) => c.path.includes('/purchase'));
  assert.equal(pay.length, 1);
  assert.match(pay[0].path, /expectedPrice=2000$/);
  assert.equal(server.s.coins, 2100, '잔액 그대로');
  assert.equal(server.s.residentialHomes, 0);
  assert.equal(server.s.owner, null, '소유권 이전 없음');
  assert.equal(server.results[0].outcome, 'failure');
  assert.equal(ctl.runs[0].apiCode, 'PRICE_CHANGED');
  assert.equal(ctl.runs[0].result.failure, 'PRICE_CHANGED');
  assert.ok(ctl.pendingReplan, '다음 판단은 재계획');
  await life.next();
  const [, d2] = aiDecisions(server);
  assert.equal(d2.shadow.replan.fromDecisionId, 1);
  assert.equal(d2.shadow.replan.cause, 'PRICE_CHANGED');
  assert.deepEqual(d2.shadow.replan.changes, [{ propertyId: A, field: 'price', from: 2000, to: 2600, code: 'PRICE_CHANGED' }], '거절 뒤 다시 읽은 새 가격');
  assert.equal(ctl.replans, 1, '결제 순간 거절도 재계획 한 번으로 셈');
  assert.equal(model.views[1].shortfall, 500, '2,600 - 2,100');
  assert.deepEqual(model.views[1].buyCandidates, [], '2,100 으로는 A 2,600 · B 2,200 모두 못 삼');
  assert.equal(d2.shadow.ai.action, 'WORK');
  assert.deepEqual(executed.map((e) => `${e.kind}:${e.decisionId}`), ['ai_buy_home:1', 'fishing:2']);
  assert.equal(server.calls.filter((c) => c.path.includes('/purchase')).length, 1, '오래된 구매를 같은 인자로 다시 시도하지 않음');
});

test('precheck 가 PRICE_CHANGED (판단 → precheck 사이 변경) 이면 결제 없이 같은 선택 안에서 재계획', async () => {
  const server = gameServer({ coins: 2100 });
  const model = honestModel();
  const ctl = controller(server, model, { barrier: async (stage) => { if (stage === 'before-precheck' && server.decisions.length === 1) server.setHome(A, { price: 2600 }); } });
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  assert.equal(server.calls.filter((c) => c.path.includes('/purchase')).length, 0);
  assert.equal(server.results[0].failureCode, 'PRICE_CHANGED');
  assert.deepEqual(executed.map((e) => `${e.kind}:${e.decisionId}`), ['fishing:2']);
});

test('매진 · 타인 구매: 판단 뒤 목표 집이 SOLD → PROPERTY_UNAVAILABLE 로 무효 → 후보 갱신 (목표 집은 살 수 없는 참고로)', async () => {
  const server = gameServer({ coins: 2300 });
  const model = honestModel();
  const ctl = controller(server, model, { barrier: async (stage) => { if (stage === 'before-precheck' && server.decisions.length === 1) server.setHome(A, { status: 'SOLD' }); } });
  const { life } = lifeWith(server, ctl);
  await life.next();
  assert.equal(server.results[0].failureCode, 'PROPERTY_UNAVAILABLE');
  assert.deepEqual(model.views[0].buyCandidates.map((h) => h.propertyId), [A, B]);
  assert.ok(!model.views[1].buyCandidates.some((h) => h.propertyId === A), '팔린 집은 후보에서 빠짐');
});

test('목표 변경: A 가 2,600 이 되고 B 2,200 을 살 수 있으면 AI 가 B 를 고를 수 있고, 전후 집 · 가격 · 부족액 · 이유를 기록한다', async () => {
  const server = gameServer({ coins: 2300, priceA: 2600, priceB: 2200 });
  const model = honestModel();
  const ctl = controller(server, model);
  const { life } = lifeWith(server, ctl);
  await life.next();
  const [d] = aiDecisions(server);
  assert.equal(d.shadow.ai.arguments.propertyId, B);
  assert.deepEqual(d.shadow.targetSwitch, { fromPropertyId: A, toPropertyId: B, fromPrice: 2600, toPrice: 2200, fromShortfall: 300, toShortfall: 0,
    reasonSummary: '돈이 충분해 집을 산다' });
  assert.equal(server.s.owner, B);
  assert.equal(server.s.coins, 100);
  // 허락하지 않은 집은 사지 않는다
  assert.deepEqual(activeGateOf({ ai: { valid: true, action: 'BUY_PROPERTY', arguments: { propertyId: B } } }, PLANS['home-purchase'], A, []),
    { ok: false, code: 'ACTIVE_PROPERTY_NOT_ALLOWED' });
});

// ---------- 한도 · 반복 · 실패 ----------

test('반복 가격 변경: 판단할 때마다 값이 바뀌어도 한 선택 안 재계획 2번 · 실험 전체 4번에서 멈춘다 (무한 재계획 없음)', async () => {
  const server = gameServer();
  const model = honestModel();
  let price = 2000;
  const ctl = controller(server, model, { barrier: async (stage) => { if (stage === 'before-precheck') server.setHome(A, { price: (price += 100) }); } });
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  assert.equal(ctl.finished?.code, 'LIMIT_REPLANS');
  assert.equal(executed.length, 1);
  assert.equal(executed[0].source, 'rule', '한도에 걸리면 규칙 행동으로');
  assert.ok(model.calls <= PLANS['home-purchase'].maxReplansPerChoice + 1);
});

test('같은 상태 반복 방지: 무효로 만든 뒤 값이 원래대로 돌아와 버린 판단과 같은 상태면 다시 재계획하지 않는다 (모델도 안 부름)', async () => {
  const server = gameServer();
  // 무효 처리 뒤 첫 스냅샷을 읽기 직전에 가격을 되돌린다 → 재계획 입력이 버린 판단과 같은 상태
  const realApi = server.api;
  let restored = false;
  server.api = async (m, p, b, o) => {
    if (!restored && p === '/api/v1/agent/world-snapshot' && server.results.some((r) => r.outcome === 'skipped')) { restored = true; server.setHome(A, { price: 2000 }); }
    return realApi(m, p, b, o);
  };
  const model = honestModel();
  const ctl = controller(server, model, { barrier: async (stage) => { if (stage === 'before-precheck' && server.decisions.length === 1) server.setHome(A, { price: 2600 }); } });
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  assert.equal(server.results[0].failureCode, 'PRICE_CHANGED');
  assert.equal(model.calls, 1, '같은 상태면 모델을 다시 부르지 않음');
  assert.deepEqual(executed.map((e) => e.source), ['rule']);
  assert.equal(ctl.consecutiveFailures, 1);
});

test('재계획 중 모델 오류 · 타임아웃 → 규칙 행동 (AI 실행 없음) · 연속 실패로 센다', async () => {
  const server = gameServer();
  const model = fakeModel((n, v) => (n === 1 ? plan('WORK', { activity: 'fishing' }, `목표 집까지 부족한 돈 ${v.shortfall}냥을 낚시로 번다`)
    : (() => { throw Object.assign(new Error('timeout'), { code: 'MODEL_TIMEOUT' }); })()));
  const ctl = controller(server, model, { barrier: async (stage) => { if (stage === 'before-precheck' && server.decisions.length === 1) server.setHome(A, { price: 2600 }); } });
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  assert.deepEqual(executed.map((e) => e.source), ['rule']);
  assert.equal(server.decisions.at(-1).shadow.fallback.code, 'MODEL_TIMEOUT');
  assert.equal(server.decisions.at(-1).shadow.replan.fromDecisionId, 1, '폴백 기록에도 재계획 연결');
  assert.equal(ctl.consecutiveFailures, 1);
});

test('재계획 뒤 구매 응답이 끊겨도 같은 키로 결과 확인 → 결제 한 번 (타임아웃을 가격 변경으로 보지 않음)', async () => {
  const server = gameServer({ coins: 2300, priceA: 2000 });
  const realApi = server.api;
  let cut = true;
  server.api = async (m, p, b, o) => {
    const r = await realApi(m, p, b, o);
    if (cut && p.includes('/purchase')) { cut = false; throw Object.assign(new Error('socket hang up'), { name: 'TimeoutError' }); }
    return r;
  };
  const ctl = controller(server, honestModel(), { barrier: async (stage) => { if (stage === 'before-precheck' && server.decisions.length === 1) server.setHome(A, { price: 2100 }); } });
  const { life } = lifeWith(server, ctl);
  await life.next();
  const pays = server.calls.filter((c) => c.path.includes('/purchase'));
  assert.equal(new Set(pays.map((c) => c.key)).size, 1);
  assert.match(pays[0].path, /expectedPrice=2100$/, '재계획한 최신 가격으로');
  assert.equal(server.s.ledgerTx.filter((t) => t.reasonType === 'PROPERTY_BUY').length, 1);
  assert.equal(server.s.coins, 200);
  assert.equal(ctl.finished.code, 'GOAL_DONE');
  assert.ok(!ctl.pendingReplan);
});

// ---------- 정지점 · 시나리오 도구 · 회귀 ----------

test('시험 정지점은 격리 로컬 ACTIVE 에서만: 원격 서버 · 환경 표시 없음 · SHADOW · OFF 에서는 만들지 않는다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'barrier-'));
  const env = { ...ENV, AI_CITIZEN_TEST_BARRIER: 'before-precheck', AI_CITIZEN_TEST_BARRIER_DIR: dir };
  const local = aiCitizenFor({ env, base: LOCAL, api: async () => ({}), card: SHINIL, client: honestModel() });
  assert.ok(local?.barrier, '격리 로컬 ACTIVE');
  assert.equal(aiCitizenFor({ env, base: 'https://seoulisland.example.com', api: async () => ({}), card: SHINIL }), null);
  assert.equal(aiCitizenFor({ env: { ...env, AI_CITIZEN_ACTIVE_ENV: undefined }, base: LOCAL, api: async () => ({}), card: SHINIL }), null);
  const shadow = aiCitizenFor({ env: { ...env, AI_CITIZEN_MODE: 'SHADOW' }, base: LOCAL, api: async () => ({}), card: SHINIL, client: honestModel() });
  assert.equal(shadow.barrier, undefined);
  const noStage = aiCitizenFor({ env: { ...env, AI_CITIZEN_TEST_BARRIER: 'anywhere' }, base: LOCAL, api: async () => ({}), card: SHINIL, client: honestModel() });
  assert.equal(noStage.barrier, null);
  const forged = new ActiveController({ api: async () => ({}), card: SHINIL, config: shadowConfigOf(ENV), activeEnv: { ok: false, code: 'ACTIVE_ENV_NOT_LOCAL' },
    client: honestModel(), barrier: async () => true });
  assert.equal(forged.barrier, null, '환경 확인이 없으면 넘겨받은 정지점도 버린다');
});

test('파일 정지점: paused 파일을 쓰고 release 파일이 생길 때까지 기다린다 (한 번만)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'barrier-'));
  const b = fileBarrier({ stage: 'before-precheck', dir, pollMs: 5 });
  assert.equal(await b('before-execute', {}), false);
  const wait = b('before-precheck', { decisionId: 7 });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(existsSync(join(dir, 'paused-1.json')));
  writeFileSync(join(dir, 'release-1'), '');
  assert.equal(await wait, true);
  assert.equal(await b('before-precheck', {}), false, '한 번만');
  assert.deepEqual(readdirSync(dir), ['paused-1.json']);
});

test('가격 변경 도구는 일회용 시험 DB 에만: 이름 ai-citizen-* · 포트 127.0.0.1 만', () => {
  assert.equal(assertIsolatedContainer('ai-citizen-6-pg', () => '5432/tcp -> 127.0.0.1:55435\n'), true);
  assert.throws(() => assertIsolatedContainer('seoulisland-postgres', () => '5432/tcp -> 127.0.0.1:5432\n'), /일회용 시험 DB/);
  assert.throws(() => assertIsolatedContainer('ai-citizen-6-pg', () => '5432/tcp -> 0.0.0.0:55435\n'), /127\.0\.0\.1/);
  assert.throws(() => assertIsolatedContainer('ai-citizen-6-pg', () => ''), /127\.0\.0\.1/);
});

test('5단계 정상 흐름 회귀: 값이 그대로면 재계획 없이 낚시 → 구매, 대안 집 설정이 없으면 목표만', async () => {
  const server = gameServer({ coins: 1990 });
  const env = { ...ENV, AI_CITIZEN_ALT_HOME_IDS: '' };
  const ctl = controller(server, honestModel(), { env });
  const { life, executed } = lifeWith(server, ctl);
  for (let i = 0; i < 4 && !ctl.finished; i++) await life.next();
  assert.deepEqual(executed.map((e) => e.kind), ['fishing', 'ai_buy_home']);
  assert.equal(server.s.owner, A);
  assert.equal(ctl.replans, 0);
  assert.ok(aiDecisions(server).every((d) => !d.shadow.replan));
});
