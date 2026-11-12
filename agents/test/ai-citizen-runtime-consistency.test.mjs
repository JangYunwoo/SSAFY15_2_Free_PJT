// 신일 운영 구매 검증에서 발견한 세 문제 (docs/agents/ai-citizen-runtime-consistency.md) — 실행기 쪽 모의 시험
//  A. AI 실험 중 규칙 지출 보류가 대기열 · 다른 경로에서도 지켜지는가
//  B. 소유자가 있는 집은 구매 후보가 아닌가 (실행기 입력 쪽 방어)
//  C. 경험 조회 통계가 판단 기록에 정확히 들어가는가
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WALLET_HELD, inAiScope, isSpend, runAsAi, walletGuardApi } from '../core/wallet-guard.mjs';
import { IdempotencyKeys, idempotentApi } from '../core/idempotency.mjs';
import { Agenda } from '../scheduler.mjs';
import { Life, WALLET_HOLD_MAX_MS, WALLET_HOLD_RETRY_MS, needsWallet } from '../life.mjs';
import { buildPlannerInput, modelViewOf } from '../ai-citizen/home-planner.mjs';
import { EXPERIENCE_SCHEMA, experienceRecordOf, loadExperience } from '../ai-citizen/experience.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHINIL = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const ME = '05335054-6ac0-4bea-8fe0-8c0b7ca38ab0';
const NOW = Date.parse('2026-11-12T09:00:00Z');

// ---------- A. 지갑 보류 ----------

test('A: 지출 요청 목록 — 씨앗 · 텃밭 분양 · 카지노 · 구매 · 대출 · 낚싯배 · 집 옮기기는 지출, 판매 · 수확 · 보상 · 조회 · 정리는 아님', () => {
  for (const [m, p] of [['POST', '/api/v1/me/farm-shop/seeds'], ['POST', '/api/v1/me/farm-lots'], ['POST', '/api/v1/casino/chips/exchange'],
    ['POST', '/api/v1/casino/slots/spins'], ['POST', '/api/v1/property-parcels/x/purchase'], ['POST', '/api/v1/market/vehicle-listings/a/purchase'],
    ['POST', '/api/v1/furniture/f1/purchase'], ['POST', '/api/v1/me/customization/purchases'], ['POST', '/api/v1/shop/buy'], ['POST', '/api/v1/home-sites/purchase'],
    ['POST', '/api/v1/loans/mortgage'], ['POST', '/api/v1/fishing/boat/trips'], ['PUT', '/api/v1/me/properties/p1/home-placement'],
    ['POST', '/api/v1/me/farm-shop/seeds?x=1']]) assert.equal(isSpend(m, p), true, `${m} ${p}`);
  for (const [m, p] of [['POST', '/api/v1/fishing/catches/sell-all'], ['POST', '/api/v1/fishing/catches/f1/sell'], ['POST', '/api/v1/me/farm-shop/crops/sell'],
    ['POST', '/api/v1/me/farms/1/plots/0/harvest'], ['POST', '/api/v1/me/farms/1/plots/0/water'], ['POST', '/api/v1/quest-runs/r/claim'],
    ['GET', '/api/v1/properties'], ['POST', '/api/v1/casino/roulette/wheel/leave'], ['POST', '/api/v1/spaces/s/exit'], ['POST', '/api/v1/agent/actions'],
    ['POST', '/api/v1/fishing/casts'], ['POST', '/api/v1/me/business/settle']]) assert.equal(isSpend(m, p), false, `${m} ${p}`);
});

function guarded(held) {
  const calls = [];
  const http = async (method, path, body, headers) => { calls.push({ method, path, key: headers?.['Idempotency-Key'] ?? null }); return { ok: true, status: 200, json: {} }; };
  const keys = new IdempotencyKeys();
  const api = walletGuardApi(idempotentApi(http, keys), { held: () => held.value, keys });
  return { api, calls, keys };
}

test('A: 보류 중 규칙 지출은 네트워크 없이 423 WALLET_HELD · 지출 아닌 요청 · 보류 아님은 그대로', async () => {
  const held = { value: true };
  const g = guarded(held);
  const r = await g.api('POST', '/api/v1/me/farm-shop/seeds', { cropCode: 'x' }, { idem: true });
  assert.deepEqual([r.status, r.json.code], [423, WALLET_HELD]);
  assert.equal(g.calls.length, 0, '서버로 나가지 않음');
  assert.equal((await g.api('POST', '/api/v1/fishing/catches/sell-all', undefined, { idem: true })).ok, true, '수입은 그대로');
  held.value = false;
  assert.equal((await g.api('POST', '/api/v1/me/farm-shop/seeds', { cropCode: 'x' }, { idem: true })).ok, true, '보류가 아니면 일반 생활 그대로');
});

test('A: 승인된 AI 할 일 안의 지출은 통과 (자기 지갑 잠금으로 AI 구매를 막지 않음) · 같은 시각 다른 비동기 경로(큰 결정 루프)는 막힘', async () => {
  const g = guarded({ value: true });
  let background;
  const ai = runAsAi({ decisionId: 7 }, async () => {
    assert.equal(inAiScope(), true);
    background = setTimeout(() => {}, 0); // 같은 흐름 안
    return g.api('POST', '/api/v1/property-parcels/p1/purchase', undefined, { idem: true, key: 'ai-home-7' });
  });
  const rule = g.api('POST', '/api/v1/me/farm-shop/seeds', {}, { idem: true }); // AI 범위 밖에서 동시에
  const [a, b] = await Promise.all([ai, rule]);
  clearTimeout(background);
  assert.equal(a.ok, true);
  assert.equal(b.json.code, WALLET_HELD);
  assert.deepEqual(g.calls.map((c) => c.path), ['/api/v1/property-parcels/p1/purchase']);
  assert.equal(g.calls[0].key, 'ai-home-7');
});

test('A: 이미 시작해 결과를 모르는 거래(같은 요청의 멱등 키가 남음)는 보류 중에도 같은 키로 결과 확인을 보낸다', async () => {
  const held = { value: false };
  const calls = [];
  let fail = true;
  const http = async (method, path, body, headers) => { calls.push(headers?.['Idempotency-Key']); if (fail) { fail = false; return { ok: false, status: 503, json: {} }; } return { ok: true, status: 201, json: {} }; };
  const keys = new IdempotencyKeys();
  const api = walletGuardApi(idempotentApi(http, keys), { held: () => held.value, keys });
  await api('POST', '/api/v1/shop/buy', { item: 'a' }, { idem: true }); // 보류 전 시작 → 503 (결과 모름)
  held.value = true;
  const again = await api('POST', '/api/v1/shop/buy', { item: 'a' }, { idem: true });
  assert.equal(again.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1], '같은 키로 결과 확인');
  assert.equal((await api('POST', '/api/v1/shop/buy', { item: 'b' }, { idem: true })).json.code, WALLET_HELD, '새 지출은 막힘');
});

test('A: 다른 시민 실행기(다른 api)는 영향 없음 — 보류는 그 실행기 held() 만 본다', async () => {
  const shinil = guarded({ value: true }), other = guarded({ value: false });
  assert.equal((await shinil.api('POST', '/api/v1/shop/buy', {}, { idem: true })).json.code, WALLET_HELD);
  assert.equal((await other.api('POST', '/api/v1/shop/buy', {}, { idem: true })).ok, true);
});

/** Life.execute 만 쓰는 최소 Life (대기열 · 잠금 · 기록 그대로) */
function life({ held = true, now }) {
  const performed = [];
  const l = new Life({ wander: { rest: 0 }, card: SHINIL, api: async () => ({ ok: true, status: 200, json: {} }), now: () => now.value,
    sleep: async () => {}, rng: () => 0.5 });
  l.shadow = { holdsWallet: held, holdsFish: false, active: false };
  l.perform = async (task) => { performed.push({ kind: task.kind, ai: inAiScope() }); return { ok: true, summary: 'ok' }; };
  return { l, performed };
}

test('A: 제한 전에 대기열에 들어간 규칙 지출 할 일(스토리 준비 작물 기르기)은 실행 전에 보류 · 60초 뒤 다시 · 30분 넘으면 버림', async () => {
  const now = { value: NOW };
  const { l, performed } = life({ now });
  l.agenda.submit({ kind: 'farming', source: 'story', resources: ['body', 'wallet'], why: '스토리 준비: 작물 기르기', key: 'story-prep:item:1' });
  const task = l.agenda.take(now.value);
  assert.equal(needsWallet(task), true);
  await l.execute(task);
  assert.deepEqual(performed, [], '실행 안 함');
  assert.equal(l.agenda.size, 1);
  assert.equal(l.agenda.take(now.value), null, '바로 다시 꺼내지 않는다');
  now.value += WALLET_HOLD_RETRY_MS;
  const again = l.agenda.take(now.value);
  assert.equal(again.heldSince, NOW);
  now.value = NOW + WALLET_HOLD_MAX_MS;
  await l.execute(again);
  assert.equal(l.agenda.size, 0, '30분 넘게 보류된 할 일은 버린다 (풀린 뒤 무조건 다시 하지 않음)');
  assert.deepEqual(performed, []);
});

test('A: 보류가 풀리면 대기열 할 일은 그때 최신 상태로 실행 (perform 이 서버를 다시 읽음) · AI 할 일은 보류 없이 AI 범위로 실행', async () => {
  const now = { value: NOW };
  const { l, performed } = life({ now });
  l.agenda.submit({ kind: 'farming', source: 'story', resources: ['body', 'wallet'], key: 'k1' });
  await l.execute(l.agenda.take(now.value));
  l.shadow.holdsWallet = false; // 실험 끝
  now.value += WALLET_HOLD_RETRY_MS;
  await l.execute(l.agenda.take(now.value));
  assert.deepEqual(performed, [{ kind: 'farming', ai: false }]);
  l.shadow.holdsWallet = true;
  await l.execute({ kind: 'ai_buy_home', source: 'ai', resources: ['body', 'wallet'], decisionId: 9, active: true, args: {} });
  assert.deepEqual(performed.at(-1), { kind: 'ai_buy_home', ai: true });
});

test('A: 지갑을 안 쓰는 할 일(낚시 · 산책)과 보류가 아닌 일반 생활은 그대로 실행', async () => {
  const now = { value: NOW };
  const { l, performed } = life({ now });
  await l.execute({ kind: 'fishing', source: 'rule', resources: ['body'] });
  await l.execute({ kind: 'explore', source: 'story', resources: ['body'] });
  const off = life({ held: false, now });
  await off.l.execute({ kind: 'farming', source: 'rule', resources: ['body', 'wallet'] });
  assert.deepEqual(performed.map((p) => p.kind), ['fishing', 'explore']);
  assert.deepEqual(off.performed.map((p) => p.kind), ['farming']);
});

test('A: Agenda.requeue 기존 호출은 예전처럼 바로 (notBefore 0), notBefore 를 줄 때만 미룬다', () => {
  const a = new Agenda({ now: () => NOW });
  a.requeue({ kind: 'x', priority: 1, args: {} });
  a.requeue({ kind: 'y', priority: 1, args: {} }, null, { notBefore: NOW + 1000 });
  assert.deepEqual(a.ready(NOW).map((t) => t.kind), ['x']);
});

// ---------- B. 팔린 집 ----------

const snapshot = (coins) => ({ schema: 'world-state-v2', version: 1, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: 1 },
  identity: { playerId: ME }, presence: { online: true, stale: false }, economy: { coins, residentialHomes: 0 }, content: { cooldowns: {}, fishing: { owned: 0 } }, recentEvents: [] });
const home = (id, status, extra = {}) => ({ parcelId: id, name: id, propertyClass: 'OFFICETEL', price: 5000, status, requirements: { blockers: [] }, ...extra });

test('B: 실행기 입력 — 판매 중 · 주인 없음만 구매 후보, 팔림(SOLD) · 내 것(MINE) · 판매 안 함 · 상태 모름은 후보 아님 (id 도 안 보임)', () => {
  const props = [home('A', 'AVAILABLE'), home('B', 'SOLD', { ownerName: '다른 주민' }), home('C', 'UNAVAILABLE'), home('D', undefined), home('E', 'MINE')];
  const input = buildPlannerInput({ snapshot: snapshot(20000), properties: props, card: SHINIL, targetHomeId: 'B', now: NOW });
  assert.deepEqual(input.buyCandidates.map((h) => h.propertyId), ['A']);
  const view = modelViewOf(input);
  assert.equal(view.targetHome.buyable, false, '목표 집이 팔렸으면 살 수 있다고 보이지 않음');
  assert.ok(!('propertyId' in view.targetHome));
});

// ---------- C. 경험 조회 통계 ----------

const run = (activity, status, minutesAgo, failureCode = null) => ({ actionKey: `aaaaaaaa-bbbb-4ccc-8ddd-${String(Math.random()).slice(2, 14).padEnd(12, '0')}`,
  activity, policy: 'RULE', status, failureCode, finishedAt: new Date(NOW - minutesAgo * 60_000).toISOString(), rewards: {} });

test('C: 통계 = 서버 24시간 끝난 행동 수 · 서버가 준 수 · 실행기가 받은 수(중복 제거) · 관련 수(묶기 뒤) · 제공 수 · 글자 수 · 상한 도달', async () => {
  const dup = run('fishing', 'DONE', 1);
  const items = [dup, dup, run('fishing', 'FAILED', 2, 'X_FAIL'), run('fishing', 'FAILED', 3, 'X_FAIL'), run('explore', 'DONE', 4), run('sell', 'DONE', 5)];
  const api = async () => ({ ok: true, status: 200, json: { schema: EXPERIENCE_SCHEMA, playerId: ME, windowHours: 24, items,
    stats: { windowHours: 24, finishedInWindow: 2000, capped: true, returned: items.length, limit: 6, limitReached: true } } });
  const exp = await loadExperience(api, { playerId: ME, activities: ['fishing', 'sell'], now: NOW });
  const rec = experienceRecordOf({ ...exp, now: NOW });
  assert.deepEqual({ windowHours: rec.windowHours, serverFinished: rec.serverFinished, serverReturned: rec.serverReturned, fetched: rec.fetched,
    relevant: rec.relevant, provided: rec.provided, capped: rec.capped, limitReached: rec.limitReached },
  { windowHours: 24, serverFinished: 2000, serverReturned: 6, fetched: 5, relevant: 3, provided: 3, capped: true, limitReached: true });
  assert.equal(rec.chars, exp.chars);
  assert.ok(rec.chars > 0 && rec.chars <= 900);
});

test('C: 조회 실패 · 예전 서버(통계 없음)는 0 이 아니라 null (기록 없음)', async () => {
  const fail = await loadExperience(async () => ({ ok: false, status: 503 }), { playerId: ME, activities: ['fishing'], now: NOW });
  const r1 = experienceRecordOf({ ...fail, now: NOW });
  assert.deepEqual([r1.source, r1.fetched, r1.relevant, r1.serverFinished, r1.capped], ['UNAVAILABLE', null, null, null, null]);
  const old = await loadExperience(async () => ({ ok: true, status: 200, json: { schema: 'agent-experience-v1', playerId: ME, items: [run('fishing', 'DONE', 1)] } }),
    { playerId: ME, activities: ['fishing'], now: NOW });
  const r2 = experienceRecordOf({ ...old, now: NOW });
  assert.deepEqual([r2.fetched, r2.serverFinished, r2.capped, r2.limitReached], [1, null, null, null]);
});

test('C: 다른 계정 응답이면 통계도 버린다 (계정별 기록 분리)', async () => {
  const other = await loadExperience(async () => ({ ok: true, status: 200, json: { schema: EXPERIENCE_SCHEMA, playerId: '00000000-0000-0000-0000-0000000000b2',
    items: [run('fishing', 'DONE', 1)], stats: { finishedInWindow: 99 } } }), { playerId: ME, activities: ['fishing'], now: NOW });
  const r = experienceRecordOf({ ...other, now: NOW });
  assert.deepEqual([r.source, r.provided, r.serverFinished, r.fetched], ['UNAVAILABLE', 0, null, null]);
});

// ---------- 한계 확인 (재계획 시연 전) ----------

test('한계 1: AI 할 일 안에서 시작된 비동기 작업이 할 일이 끝난 뒤 보낸 지출은 규칙 지출로 막힌다 (AI 범위 = 그 할 일)', async () => {
  const calls = [];
  const http = async (m, p) => { calls.push(p); return { ok: true, status: 200, json: {} }; };
  const keys = new IdempotencyKeys();
  let current = null;
  const api = walletGuardApi(idempotentApi(http, keys), { held: () => true, keys, aiTask: () => current });
  const task = { kind: 'ai_buy_home', source: 'ai' };
  let late;
  current = task;
  const during = await runAsAi({ task }, async () => {
    late = new Promise((r) => setTimeout(() => r(api('POST', '/api/v1/shop/buy', { x: 1 }, { idem: true })), 5)); // 할 일 안에서 띄운 작업
    return api('POST', '/api/v1/property-parcels/p/purchase', undefined, { idem: true });
  });
  current = null; // 할 일 끝
  const after = await late;
  assert.equal(during.ok, true, '할 일 실행 중 AI 지출은 통과');
  assert.equal(after.json.code, WALLET_HELD, '할 일이 끝난 뒤 남은 작업의 지출은 막힘');
  current = { kind: 'ai_buy_home', source: 'ai' }; // 다른 AI 할 일이 실행 중이어도
  const stale = await runAsAi({ task }, () => api('POST', '/api/v1/shop/buy', { y: 1 }, { idem: true }));
  assert.equal(stale.json.code, WALLET_HELD, '예전 할 일의 범위로는 지출 못 함');
  assert.deepEqual(calls, ['/api/v1/property-parcels/p/purchase']);
});

test('한계 2: 지갑 잠금(큰 결정 루프 사용 중)으로 못 한 할 일은 실제로 30초 뒤에 다시 (즉시 반복 없음, 그 사이 요청 0)', async () => {
  const now = { value: NOW };
  const { l, performed } = life({ held: false, now });
  let requests = 0;
  l.api = async () => { requests++; return { ok: true, status: 200, json: {} }; };
  l.locks.acquireAll(['wallet'], 'goals');
  l.agenda.submit({ kind: 'shopping', source: 'rule', resources: ['body', 'wallet'], key: 'k-lock' });
  await l.execute(l.agenda.take(now.value));
  for (let s = 0; s < 29; s += 3) { now.value = NOW + s * 1000; assert.equal(l.agenda.take(now.value), null, `${s}초에는 아직`); }
  now.value = NOW + 30_000;
  const again = l.agenda.take(now.value);
  assert.equal(again.kind, 'shopping');
  assert.deepEqual([performed.length, requests], [0, 0]);
});

// ---------- A(시연 마무리): 목표 기록 ----------

test('A: 실험 보류 중에도 목표 나무 올리기 · 서버 판정(PUT/GET goals)은 하고, 큰 결정(판단 · 지출)은 쉰다', async () => {
  const { Goals } = await import('../goals.mjs');
  const { Planner } = await import('../planner.mjs');
  const calls = [];
  const api = async (method, path) => { calls.push(`${method} ${path.split('?')[0]}`);
    if (path.startsWith('/api/v1/agent/goals') && method === 'GET') return { ok: true, status: 200, json: { goals: [{ key: 'long.home', status: 'ACTIVE' }] } };
    return { ok: true, status: 200, json: { items: [], coinBalance: 1500 } }; };
  const card = { ...SHINIL, goalTypes: ['HOME_OWNER'] };
  const goals = new Goals({ card, api, planner: new Planner({ card, api }) });
  goals.hold = () => true;
  assert.equal(await goals.check(), null);
  assert.ok(calls.includes('PUT /api/v1/agent/goals'), '목표 올림');
  assert.ok(calls.includes('GET /api/v1/agent/goals'), '서버 판정');
  assert.ok(!calls.some((c) => c.startsWith('POST /api/v1/agent/decide') || isSpend(...c.split(' '))), '큰 결정 · 지출 없음');
});

test('A: AI 구매로 사는 집이 생기면 기존 목표 판정(GET /api/v1/agent/goals)을 바로 한 번 부르고 결과를 남긴다', async () => {
  const { ActiveController } = await import('../ai-citizen/active.mjs');
  const { activeEnvOf, shadowConfigOf } = await import('../ai-citizen/shadow.mjs');
  const env = { AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: ME, AI_CITIZEN_TARGET_HOME_ID: 'H1', AI_CITIZEN_ACTIVE_ENV: 'isolated-local', AI_CITIZEN_ACTIVE_PLAN: 'home-purchase' };
  const calls = [];
  const api = async (method, path) => {
    calls.push(`${method} ${path.split('?')[0]}`);
    if (path === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: { schema: 'world-state-v2', version: 9, sourceVersions: { ledger: 5 },
      identity: { playerId: ME }, economy: { coins: 100, residentialHomes: 1 }, content: { fishing: { owned: 0 } } } };
    if (path.startsWith('/api/v1/agent/goals')) return { ok: true, status: 200, json: { goals: [{ key: 'long.home', status: 'DONE', progress: 1 }] } };
    return { ok: true, status: 200, json: { items: [] } };
  };
  const c = new ActiveController({ api, card: SHINIL, config: shadowConfigOf(env), activeEnv: activeEnvOf({ env, base: 'http://127.0.0.1:1' }), client: { model: 'x', chat: async () => '' } });
  c.pending = { decisionId: 4, correlationId: 'c', action: 'BUY_PROPERTY', activity: null, propertyId: 'H1', price: 2600, startedIso: new Date().toISOString(),
    before: { coins: 2700, fishOwned: 0, residentialHomes: 0, version: 8 }, input: {}, homesBefore: {} };
  await c.settle({ active: true, decisionId: 4 }, { ok: true });
  assert.ok(calls.includes('GET /api/v1/agent/goals'));
  assert.equal(c.finished.code, 'GOAL_DONE');
  assert.deepEqual(c.runs.at(-1).goal, { key: 'long.home', status: 'DONE', progress: 1 });
});
