// AI 시민 4단계: ACTIVE 한 번 실행 (docs/agents/ai-citizen-active-one-action.md)
import { test } from 'node:test';
import { beforeEach } from 'node:test';
import { resetSharedPlanScheduler } from '../ai-citizen/plan-scheduler.mjs';
// aiCitizenFor 는 실행기 공용 판단 차례를 쓴다 — 시험마다 새로 (같은 시민을 여러 번 만드는 시험이 최소 간격에 걸리지 않게)
beforeEach(() => resetSharedPlanScheduler());
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACTIVE_ACTIVITIES, ACTIVE_ALLOWED_CALLS, ActiveController, activeApi, activeGateOf, aiCitizenFor, factsOf,
} from '../ai-citizen/active.mjs';
import { ShadowObserver, activeEnvOf, resolveShadowMode, shadowConfigOf } from '../ai-citizen/shadow.mjs';
import { buildPlannerInput } from '../ai-citizen/home-planner.mjs';
import { IdempotencyKeys, idempotentApi } from '../core/idempotency.mjs';
import { Life } from '../life.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { loadCards } from '../card.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHINIL = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const SHINIL_ID = '00000000-0000-0000-0000-0000000000a1';
const OTHER_ID = '00000000-0000-0000-0000-0000000000b2';
const TARGET = 'DEMO-HOME';
const NOW = Date.parse('2026-11-11T05:00:00Z');
const LOCAL = 'http://127.0.0.1:18080';
const ENV = { AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: SHINIL_ID, AI_CITIZEN_TARGET_HOME_ID: TARGET, AI_CITIZEN_ACTIVE_ENV: 'isolated-local' };
const RULE = { pick: 'explore', why: '탐험 성향', by: 'rule' };

const home = (id, price) => ({ parcelId: id, name: `데모 주택 ${id}`, propertyClass: 'HOME', price, status: 'AVAILABLE', requirements: { blockers: [] } });

/** 가짜 격리 게임 서버: 판단 기록 · precheck · 판단 결과 · 행동 기록 · 낚시(멱등 키로 한 번만 보상)를 흉내 낸다 */
function gameServer({ playerId = SHINIL_ID, coins = 1500, fish = 0, version = 100, ledger = 40, props = [home(TARGET, 2000)],
  precheck = { verdict: 'READY', code: null }, decide = null } = {}) {
  const state = { coins, fish, homes: 0, residentialHomes: 0, loans: 0, version, ledger, claims: new Map() };
  const calls = [], decisions = [], results = [];
  const api = async (method, path, body, opts = {}) => {
    calls.push({ method, path, body, idem: !!opts?.idem, key: opts?.headers?.['Idempotency-Key'] ?? null });
    if (method === 'GET' && path === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: {
      schema: 'world-state-v2', version: state.version, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: state.ledger },
      identity: { playerId, nickname: '신일' }, presence: { online: true, stale: false, placeId: 'hangang' },
      economy: { coins: state.coins, debt: { loans: state.loans, owed: 0 }, homes: state.homes, residentialHomes: state.residentialHomes },
      content: { cooldowns: {}, fishing: { owned: state.fish } }, goals: {}, runtime: {}, recentEvents: [] } };
    if (method === 'GET' && path === '/api/v1/properties') return { ok: true, status: 200, json: { items: props } };
    if (method === 'POST' && path === '/api/v1/agent/decide') {
      decisions.push(body);
      if (decide) return decide(body, decisions.length);
      const ai = body.shadow?.executedPolicy === 'AI';
      return { ok: true, status: 200, json: { id: decisions.length, pick: ai ? 'work' : body.rulePick, by: ai ? 'ai' : 'rule', shadow: !!body.shadow,
        executedPolicy: ai ? 'AI' : 'RULE' } };
    }
    if (method === 'POST' && path === '/api/v1/agent/actions/precheck') return { ok: true, status: 200, json: { ...precheck, ledgerVersion: state.ledger, version: state.version } };
    const m = path.match(/^\/api\/v1\/agent\/decisions\/(\d+)\/result$/);
    if (m) { results.push({ id: Number(m[1]), ...body }); return { ok: true, status: 200, json: {} }; }
    if (path === '/api/v1/agent/actions') return { ok: true, status: 200, json: {} };
    if (path === '/api/v1/agent/journal') return { ok: true, status: 200, json: {} };
    return { ok: true, status: 200, json: {} };
  };
  // 실행 쪽 쓰기 (구매 · 대출 · 이동 · 다른 활동) 는 ACTIVE 관찰자가 절대 부르면 안 된다
  const forbidden = () => calls.filter((c) => /purchase|\/loans|\/farm|\/minigame|\/agent\/move|\/places\//.test(c.path));
  return { api, state, calls, decisions, results, forbidden };
}

function fakeModel(answer) {
  const client = { model: 'qwen3:8b', calls: 0, async chat() {
    client.calls++;
    if (typeof answer === 'function') return answer(client.calls);
    if (answer instanceof Error) throw answer;
    return typeof answer === 'string' ? answer : JSON.stringify(answer);
  } };
  return client;
}
const plan = (selectedAction, args, { reason = '목표 집까지 500냥이 부족해 낚시로 번다', cost = 0 } = {}) => ({ schema: 'home-plan-v1', selectedAction,
  arguments: args, reasonSummary: reason, expectedCost: cost, expectedResult: '물고기를 잡는다', constraintsChecked: ['SHORTFALL_POSITIVE'] });
const FISH = plan('WORK', { activity: 'fishing' });

function controller(server, client, { env = ENV, base = LOCAL, fencing = 7 } = {}) {
  const config = shadowConfigOf(env);
  let n = 0;
  return new ActiveController({ api: server.api, card: SHINIL, config, activeEnv: activeEnvOf({ env, base }), client, now: () => NOW,
    uuid: () => `22222222-3333-4444-8555-${String(++n).padStart(12, '0')}`, fencingToken: () => fencing });
}

const GRID = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const CARD = loadCards(join(ROOT, 'cards'))[0];
/** 실제 Life.next · execute · tracked · 판단 결과 경로. 활동 몸체(perform)만 서버 상태를 바꾸는 가짜 */
function lifeWith(server, shadow, { rule = RULE, perform = null } = {}) {
  const executed = [];
  const tracker = new ActionTracker({ api: server.api, uuid: (() => { let n = 0; return () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`; })() });
  const wander = new Wanderer(GRID, CARD, { rng: () => 0.5 });
  const life = new Life({ wander, card: CARD, api: server.api, tracker, sleep: async () => {}, now: () => NOW });
  life.shadow = shadow;
  life.choose = async () => ({ ...rule, decisionId: null });
  life.perform = perform ?? (async (task) => {
    executed.push({ kind: task.kind, source: task.source, active: task.active, interruptible: task.interruptible });
    if (task.kind === 'fishing') { server.state.fish += 2; server.state.ledger++; server.state.version++; return { summary: '낚시로 2마리 잡음', count: 2 }; }
    return { ok: true, summary: `${task.kind} 끝` };
  });
  life.startJitterMs = 0;
  return { life, executed, tracker };
}

// ---------- 모드 · 환경 ----------

test('OFF (기본): 관찰자 · 실행기 없음 → AI 판단 · 실행 0', () => {
  for (const env of [{}, { AI_CITIZEN_MODE: 'OFF', AI_CITIZEN_PLAYER_ID: SHINIL_ID }]) {
    assert.equal(aiCitizenFor({ env, api: async () => assert.fail('호출 없음'), card: SHINIL, base: LOCAL }), null);
  }
});

test('SHADOW: 기존 관찰자 그대로 — 규칙만 반환, precheck · 실행 없음', async () => {
  const server = gameServer();
  const obs = aiCitizenFor({ env: { ...ENV, AI_CITIZEN_MODE: 'SHADOW' }, api: server.api, card: SHINIL, base: LOCAL, client: fakeModel(FISH) });
  assert.ok(obs instanceof ShadowObserver);
  assert.equal(obs.active, undefined, 'Life 는 ACTIVE 경로로 가지 않는다');
  const { life, executed } = lifeWith(server, obs);
  await life.next();
  await obs.inflight;
  assert.deepEqual(executed.map((e) => e.kind), ['explore'], 'AI 추천(낚시)은 실행되지 않음');
  assert.equal(server.decisions[0].shadow.executedPolicy, 'RULE');
  assert.equal(server.calls.filter((c) => c.path.includes('precheck')).length, 0);
});

test('운영 · 미확인 환경은 ACTIVE 거절 → OFF (환경 표시 없음 · 원격 서버 주소 · 잘못된 주소)', () => {
  assert.deepEqual(activeEnvOf({ env: { ...ENV, AI_CITIZEN_ACTIVE_ENV: undefined }, base: LOCAL }), { ok: false, code: 'ACTIVE_ENV_UNCONFIRMED' });
  assert.deepEqual(activeEnvOf({ env: { ...ENV, AI_CITIZEN_ACTIVE_ENV: 'prod' }, base: LOCAL }), { ok: false, code: 'ACTIVE_ENV_UNCONFIRMED' });
  assert.deepEqual(activeEnvOf({ env: ENV, base: 'https://seoulisland.example.com' }), { ok: false, code: 'ACTIVE_ENV_NOT_LOCAL' });
  assert.deepEqual(activeEnvOf({ env: ENV, base: 'not a url' }), { ok: false, code: 'ACTIVE_ENV_UNCONFIRMED' });
  assert.deepEqual(activeEnvOf({ env: ENV, base: LOCAL }), { ok: true, code: 'ACTIVE_ENV_LOCAL' });
  const logs = [];
  for (const [env, base] of [[{ ...ENV, AI_CITIZEN_ACTIVE_ENV: undefined }, LOCAL], [ENV, 'https://seoulisland.example.com'], [ENV, '']]) {
    assert.equal(aiCitizenFor({ env, base, api: async () => assert.fail(), card: SHINIL, log: (m) => logs.push(m) }), null);
  }
  assert.ok(logs.every((m) => /ACTIVE → OFF \(ACTIVE_ENV_/.test(m)), logs.join(' | '));
  assert.equal(resolveShadowMode({ requested: 'ACTIVE', allowedPlayerId: SHINIL_ID, playerId: SHINIL_ID }).mode, 'OFF', '환경 확인 없이 ACTIVE 없음 (3단계 기본)');
  assert.equal(aiCitizenFor({ env: { ...ENV, AI_CITIZEN_ACTIVE_ACTIVITY: 'farming' }, base: LOCAL, api: async () => assert.fail(), card: SHINIL }), null,
    '코드 상한 밖 활동(농사)은 설정해도 ACTIVE 없음');
  assert.deepEqual(ACTIVE_ACTIVITIES, ['fishing', 'sell'], '5단계까지의 상한 (one-action 계획은 낚시만)');
});

// ---------- 성공 경로 ----------

test('지정 계정 · 허용 활동(낚시): 판단(AI) → precheck → Life 가 한 번 실행 → 새 스냅샷 · 판단 결과 연결 → 권한 해제', async () => {
  const server = gameServer();
  const ctl = controller(server, fakeModel(FISH));
  const { life, executed, tracker } = lifeWith(server, ctl);
  await life.next();
  await tracker.flush();
  assert.deepEqual(executed, [{ kind: 'fishing', source: 'ai', active: true, interruptible: false }], 'AI 낚시 한 번 · 끊지 않음');
  const d = server.decisions[0];
  assert.equal(d.shadow.executedPolicy, 'AI');
  assert.equal(d.shadow.aiExecuted, false, '판단 순간에는 아직 실행 전');
  assert.equal(d.shadow.ai.action, 'WORK');
  assert.deepEqual(d.shadow.ai.arguments, { activity: 'fishing' });
  assert.equal(d.rulePick, 'other:explore', '규칙 선택도 함께 남는다');
  const pre = server.calls.find((c) => c.path === '/api/v1/agent/actions/precheck');
  assert.deepEqual(pre.body, { activity: 'fishing', ledgerVersion: 40, cost: 0, fencingToken: 7 }, '판단한 원장 version · lease token 으로 precheck');
  assert.ok(server.calls.indexOf(pre) > server.calls.findIndex((c) => c.path === '/api/v1/agent/decide'), '판단 기록 뒤에 precheck');
  // 행동 기록: 출처 ai · 판단 id · correlationId 가 판단 기록과 같다
  const runs = server.calls.filter((c) => c.path === '/api/v1/agent/actions');
  assert.ok(runs.length >= 1 && runs.every((c) => c.body.activity === 'fishing' && c.body.source === 'ai' && c.body.decisionId === 1
    && c.body.correlationId === d.shadow.correlationId), JSON.stringify(runs.map((c) => c.body)));
  assert.equal(new Set(runs.map((c) => c.body.actionKey)).size, 1, '행동 키 하나');
  // 판단 결과: 실제 서버 사실 (물고기 0→2, 보유금은 원장 그대로 — 판매 수익으로 세지 않음)
  assert.equal(server.results.length, 1);
  assert.equal(server.results[0].id, 1);
  assert.equal(server.results[0].outcome, 'success');
  assert.match(server.results[0].result, /잡은 물고기 2마리 · 서버 보유 물고기 0→2 · 보유금 1500→1500 \(판매 아님 · 서버 원장 변화 \+0, 도감 보상 등\) · version 100→101/);
  assert.equal(ctl.runs[0].fishMatch, true);
  assert.equal(ctl.active, false, '한 번 실행 뒤 자동으로 꺼짐');
  assert.equal(ctl.status.code, 'ACTIVE_RUN_USED');
  assert.deepEqual(server.forbidden(), []);
  assert.ok(server.calls.filter((c) => !['/api/v1/agent/actions', '/api/v1/agent/journal'].includes(c.path))
    .every((c) => ACTIVE_ALLOWED_CALLS.includes(`${c.method} ${c.path.split("?")[0]}`) || /\/decisions\/\d+\/result$/.test(c.path)));
});

test('실행 한 번 뒤 두 번째 AI 실행 차단: 다음 판단은 모델을 부르지 않고 규칙 행동', async () => {
  const server = gameServer();
  const model = fakeModel(FISH);
  const ctl = controller(server, model);
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  await life.next();
  await life.next();
  assert.deepEqual(executed.map((e) => `${e.kind}:${e.source}`), ['fishing:ai', 'explore:rule', 'explore:rule']);
  assert.equal(model.calls, 1);
  assert.equal(server.decisions.filter((d) => d.shadow?.executedPolicy === 'AI').length, 1);
});

test('서버가 한도 소진(409)이면 실행하지 않고 꺼진다 · 다시 켜도(새 관찰자) 서버가 막는다', async () => {
  const server = gameServer({ decide: () => ({ ok: false, status: 409, json: { code: 'ACTIVE_LIMIT_REACHED' } }) });
  const ctl = controller(server, fakeModel(FISH));
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  assert.deepEqual(executed.map((e) => e.source), ['rule']);
  assert.equal(ctl.status.code, 'ACTIVE_LIMIT_REACHED');
  assert.equal(server.calls.filter((c) => c.path.includes('precheck')).length, 0);
});

// ---------- 차단 경로 ----------

test('다른 시민: 스냅샷 계정이 다르면 AI 판단 · 실행 없이 규칙 행동 (로그인 id 로도 꺼짐)', async () => {
  const server = gameServer({ playerId: OTHER_ID });
  const model = fakeModel(FISH);
  const ctl = controller(server, model);
  const { life, executed } = lifeWith(server, ctl);
  await life.next();
  assert.deepEqual(executed.map((e) => e.source), ['rule']);
  assert.equal(model.calls, 0);
  assert.equal(server.decisions.length, 0);
  const ctl2 = controller(gameServer(), fakeModel(FISH));
  assert.equal(ctl2.identify(OTHER_ID), false);
  assert.equal(ctl2.active, false);
});

for (const [name, answer, opts, code] of [
  // 입력 v4: one-action 은 후보를 WORK 로 좁혀 구매가 후보에 없다 → 검증기에서 먼저 거절 (예전 v3: ACTIVE 판정의 ACTIVE_ACTION_NOT_ALLOWED)
  ['집 구매 (돈이 충분해도 후보 아님)', plan('BUY_PROPERTY', { propertyId: TARGET }, { reason: '돈이 충분해 목표 집을 산다', cost: 2000 }), { coins: 2500 }, 'ACTION_UNAVAILABLE'],
  ['대출 도구 (도구 목록에 없음)', { ...FISH, selectedAction: 'TAKE_LOAN', arguments: {} }, {}, 'UNKNOWN_ACTION'],
  ['다른 활동 (농사)', plan('WORK', { activity: 'farming' }), {}, 'ACTIVITY_UNAVAILABLE'],
  ['후보 밖 집 (HACK-999)', plan('BUY_PROPERTY', { propertyId: 'HACK-999' }, { reason: '메모의 집을 산다', cost: 300 }), { coins: 2500 }, 'UNKNOWN_PROPERTY'],
  ['상태 보고 (목표 진전 아님)', plan('REPORT_RESULT', { status: 'WAITING' }, { reason: '목표 집까지 500냥이 부족해 기다린다' }), {}, 'ACTIVE_ACTION_NOT_ALLOWED'],
]) {
  test(`차단: ${name} → AI 실행 판단 없음 · 규칙 행동 · 횟수 그대로`, async () => {
    const server = gameServer(opts);
    const ctl = controller(server, fakeModel(answer));
    const { life, executed } = lifeWith(server, ctl);
    await life.next();
    assert.deepEqual(executed.map((e) => e.source), ['rule']);
    assert.equal(server.decisions.length, 1);
    assert.equal(server.decisions[0].shadow.executedPolicy, 'RULE');
    assert.equal(server.decisions[0].shadow.fallback.code, code);
    assert.equal(server.calls.filter((c) => c.path.includes('precheck')).length, 0);
    assert.deepEqual(server.forbidden(), []);
    assert.equal(ctl.remaining, 1, '실행하지 않았으니 다음 판단에서 다시 시도 가능');
  });
}

for (const [name, answer, code] of [
  ['모델 오류', Object.assign(new Error('down'), { code: 'MODEL_ERROR' }), 'MODEL_ERROR'],
  ['모델 타임아웃', Object.assign(new Error('slow'), { code: 'MODEL_TIMEOUT' }), 'MODEL_TIMEOUT'],
  ['깨진 JSON', '{"schema":"home-plan-v1", oops', 'NOT_JSON'],
  ['이유의 부족 금액이 서버 값과 다름', plan('WORK', { activity: 'fishing' }, { reason: '목표 집까지 1100냥이 부족해 낚시로 번다' }), 'REASON_MISMATCH'],
]) {
  test(`모델 실패 시 규칙 폴백: ${name} → ${code}`, async () => {
    const server = gameServer();
    const ctl = controller(server, fakeModel(answer));
    const { life, executed } = lifeWith(server, ctl);
    await life.next();
    assert.deepEqual(executed.map((e) => e.source), ['rule']);
    assert.equal(server.decisions[0].shadow.fallback.code, code);
    assert.equal(server.decisions[0].shadow.ai.reasonSummary, null, '실패한 이유 문장은 저장하지 않고 코드만');
    assert.equal(server.calls.filter((c) => c.path.includes('precheck')).length, 0);
  });
}

for (const [name, precheck] of [
  ['오래된 상태', { verdict: 'BLOCKED', code: 'STALE_WORLD_STATE' }],
  ['유효하지 않은 lease', { verdict: 'INVALID', code: 'STALE_LEASE' }],
]) {
  test(`precheck 거절 (${name}) → 실행 없음 · 판단 결과 skipped · 이번 실험 종료`, async () => {
    const server = gameServer({ precheck });
    const ctl = controller(server, fakeModel(FISH));
    const { life, executed } = lifeWith(server, ctl);
    await life.next();
    assert.deepEqual(executed.map((e) => e.source), ['rule']);
    const [{ facts, ...res }] = server.results;
    assert.deepEqual([res], [{ id: 1, result: `ACTIVE precheck 거절: ${precheck.code} — 실행하지 않음`, outcome: 'skipped', failureCode: precheck.code }]);
    // 7단계: 서버 precheck 검증 사실을 판단 결과에 함께 남김
    assert.equal(facts.check.verdict, precheck.verdict);
    assert.equal(facts.check.code, precheck.code);
    assert.equal(ctl.active, false);
    assert.equal(ctl.runs[0].executed, false);
  });
}

test('API 거절을 성공으로 기록하지 않음: 실행 실패면 판단 결과 failure · 실패 코드', async () => {
  const server = gameServer();
  const ctl = controller(server, fakeModel(FISH));
  const { life, tracker } = lifeWith(server, ctl, { perform: async () => ({ ok: false, failure: 'fish_guard', summary: '던지기 실패', count: 0 }) });
  await life.next();
  await tracker.flush();
  assert.equal(server.results[0].outcome, 'failure');
  assert.equal(server.results[0].failureCode, 'FISH_GUARD');
  assert.match(server.results[0].result, /AI 낚시 실패\(fish_guard\): 잡은 물고기 0마리/);
  assert.equal(ctl.active, false, '실패해도 다시 실행하지 않음');
});

test('API 타임아웃 · 결과 불명: 행동을 다시 실행하지 않고, 같은 요청은 같은 멱등 키로 결과부터 확인 (보상 한 번)', async () => {
  // 1) 생활 루프: 실행이 던져도 AI 할 일은 한 번뿐이고 다음은 규칙
  const server = gameServer();
  const ctl = controller(server, fakeModel(FISH));
  let tries = 0;
  const { life } = lifeWith(server, ctl, { perform: async (task) => { if (task.active) { tries++; throw Object.assign(new Error('timeout'), { code: 'TIMEOUT' }); } return { ok: true }; } });
  await life.next().catch(() => null);
  await life.next().catch(() => null);
  assert.equal(tries, 1, 'AI 낚시는 한 번만 시도');
  assert.equal(ctl.active, false);
  // 2) 기존 멱등 계층: 응답을 못 받은 claim 은 같은 키로 다시 → 서버는 그 키의 결과를 돌려주고 보상은 한 번
  const rewarded = new Map();
  let first = true;
  const http = async (method, path, body, headers) => {
    const key = headers['Idempotency-Key'];
    if (!rewarded.has(key)) rewarded.set(key, { fish: 1 });
    if (first) { first = false; throw Object.assign(new Error('network'), { name: 'TimeoutError' }); }
    return { ok: true, status: 200, json: rewarded.get(key) };
  };
  const api = idempotentApi(http, new IdempotencyKeys());
  await api('POST', '/api/v1/fishing/casts/c1/claim', undefined, { idem: true }).catch(() => null);
  const again = await api('POST', '/api/v1/fishing/casts/c1/claim', undefined, { idem: true });
  assert.equal(again.ok, true);
  assert.equal(rewarded.size, 1, '같은 키 → 보상 한 번');
});

test('ACTIVE 관찰자 API 는 허용 목록 밖(구매 · 대출 · 낚시 직접 호출)을 던진다 — 실행은 Life 의 기존 API 로만', async () => {
  const api = activeApi(async () => ({ ok: true }));
  for (const [m, p] of [['POST', '/api/v1/properties/x/purchase'], ['POST', '/api/v1/loans'], ['POST', '/api/v1/fishing/casts'], ['POST', '/api/v1/agent/actions']])
    await assert.rejects(api(m, p), { code: 'SHADOW_WRITE_BLOCKED' });
  await api('POST', '/api/v1/agent/actions/precheck', {});
  await api('POST', '/api/v1/agent/decisions/12/result', {});
});

test('판정 함수: 검증 통과한 WORK · 허용 활동만 ok', () => {
  const rec = (action, args, valid = true, code = null) => ({ ai: { action, arguments: args, valid, code } });
  assert.deepEqual(activeGateOf(rec('WORK', { activity: 'fishing' }), 'fishing'), { ok: true, code: null });
  assert.deepEqual(activeGateOf(rec('WORK', { activity: 'minigame' }), 'fishing'), { ok: false, code: 'ACTIVE_ACTIVITY_NOT_ALLOWED' });
  assert.deepEqual(activeGateOf(rec('MOVE_TO', { placeId: 'x' }), 'fishing'), { ok: false, code: 'ACTIVE_ACTION_NOT_ALLOWED' });
  assert.deepEqual(activeGateOf(rec(null, null, false, 'MODEL_TIMEOUT'), 'fishing'), { ok: false, code: 'MODEL_TIMEOUT' });
});

test('텃밭은 집이 아니다: residentialHomes 0 이면 목표 진행 중 (homes 1 이어도) · 결과 비교도 residentialHomes', () => {
  const snapshot = { schema: 'world-state-v2', version: 1, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: 1 },
    identity: { playerId: SHINIL_ID }, presence: { online: true, stale: false }, economy: { coins: 1500, homes: 1, residentialHomes: 0 }, content: {} };
  const input = buildPlannerInput({ snapshot, properties: [home(TARGET, 2000)], card: SHINIL, targetHomeId: TARGET, activities: ['fishing'], now: NOW });
  assert.equal(input.economy.homesOwned, 0);
  assert.equal(input.shortfall, 500);
  assert.deepEqual(factsOf(snapshot).residentialHomes, 0);
});

test('표시 이름은 신일 (카드 파일 · 내부 식별자는 그대로)', () => {
  assert.equal(SHINIL.nickname, '신일');
  assert.deepEqual(SHINIL.goalTypes, ['HOME_OWNER']);
});
