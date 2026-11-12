// AI 시민 운영 1회 ACTIVE (docs/agents/ai-citizen-production-one-action.md) — 실행기 쪽
// node --test agents/test/ai-citizen-production-one-action.test.mjs
// 가짜 게임 서버 · 가짜 모델 (네트워크 · GPU 없음). 서버의 원자적 1회 확보는 백엔드 AgentAiCitizenProdRunApiTest 가 본다.
import { test } from 'node:test';
import { beforeEach } from 'node:test';
import { resetSharedPlanScheduler } from '../ai-citizen/plan-scheduler.mjs';
// aiCitizenFor 는 실행기 공용 판단 차례를 쓴다 — 시험마다 새로 (같은 시민을 여러 번 만드는 시험이 최소 간격에 걸리지 않게)
beforeEach(() => resetSharedPlanScheduler());
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ActiveController, aiCitizenFor } from '../ai-citizen/active.mjs';
import { ModelLink } from '../ai-citizen/model-link.mjs';
import { PROD_ACTIVE_ENV, PROD_RUN_SESSION_MS, activeEnvOf, prodRunOf, resolveShadowMode, shadowConfigOf } from '../ai-citizen/shadow.mjs';
import { Life } from '../life.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { loadCards } from '../card.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHINIL = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const SHINIL_ID = '05335054-6ac0-4bea-8fe0-8c0b7ca38ab0';
const OTHER_ID = '00000000-0000-0000-0000-0000000000b2';
const TARGET = '1a590974-d9a8-41f2-bfb2-5534103de6e9';
const NOW = Date.parse('2026-11-12T02:00:00Z');
const RUN = 'shinil-fish-test-01';
const PROD = 'https://k15b206.p.ssafy.io';
const envOf = (extra = {}) => ({ AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: SHINIL_ID, AI_CITIZEN_TARGET_HOME_ID: TARGET,
  AI_CITIZEN_MODEL_TRANSPORT: 'relay', AI_CITIZEN_ACTIVE_ENV: PROD_ACTIVE_ENV, AI_CITIZEN_PROD_RUN_ID: RUN,
  AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(NOW + 20 * 60_000).toISOString(), ...extra });
const RULE = { pick: 'explore', why: '탐험 성향', by: 'rule' };

/** 가짜 운영 서버: 판단(서버 1회 확보 흉내 — 같은 실행 ID 두 번째는 409) · precheck · 읽기. 쓰기 요청을 모두 적는다 */
function gameServer({ playerId = SHINIL_ID, coins = 400, homes = 0, precheck = 'READY' } = {}) {
  const calls = [], decisions = [], results = [];
  const claimed = new Set();
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    const p = path.split('?')[0];
    if (method === 'GET' && p === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: {
      schema: 'world-state-v2', version: 100, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: 40 },
      identity: { playerId, nickname: '신일' }, presence: { online: true, stale: false, placeId: 'hangang' },
      economy: { coins, debt: { loans: 0, owed: 0 }, homes, residentialHomes: homes }, content: { cooldowns: {}, fishing: { owned: 0 } },
      goals: {}, runtime: {}, recentEvents: [] } };
    if (method === 'GET' && p === '/api/v1/properties') return { ok: true, status: 200, json: { items: [
      { parcelId: TARGET, name: '송파 별빛오피스텔 3401호', propertyClass: 'OFFICETEL', price: 5000, status: 'AVAILABLE', requirements: { blockers: [] } }] } };
    if (method === 'POST' && p === '/api/v1/agent/decide') {
      decisions.push(body);
      const ai = body.shadow?.executedPolicy === 'AI';
      if (ai) {
        const run = body.shadow.prodRunId;
        if (!run) return { ok: false, status: 400, json: { code: 'SHADOW_EXECUTION_FORBIDDEN' } };
        if (claimed.has(run)) return { ok: false, status: 409, json: { code: 'ACTIVE_LIMIT_REACHED' } };
        claimed.add(run);
      }
      return { ok: true, status: 200, json: { id: decisions.length, pick: ai ? 'work' : body.rulePick, by: ai ? 'ai' : 'rule', executedPolicy: ai ? 'AI' : 'RULE' } };
    }
    // 낚싯대 (기존 API): 운영 에이전트 낚싯대는 닳지 않는다 (master 낚시 담당 계약) — 정상 상태
    if (method === 'GET' && p === '/api/v1/fishing/rod') return { ok: true, status: 200, json: { durability: 100, maxDurability: 100, restrictionRemainingMs: 0, repairing: false } };
    if (method === 'POST' && p === '/api/v1/agent/actions/precheck') return { ok: true, status: 200, json: { verdict: precheck, code: precheck === 'READY' ? null : 'STALE_WORLD_STATE', ledgerVersion: 40 } };
    const m = p.match(/^\/api\/v1\/agent\/decisions\/(\d+)\/result$/);
    if (m) { results.push({ id: Number(m[1]), ...body }); return { ok: true, status: 200, json: {} }; }
    return { ok: true, status: 200, json: {} };
  };
  const aiDecisions = () => decisions.filter((d) => d.shadow?.executedPolicy === 'AI');
  return { api, calls, decisions, results, claimed, aiDecisions };
}

const plan = (action, args, reason) => JSON.stringify({ schema: 'home-plan-v1', selectedAction: action, arguments: args, reasonSummary: reason,
  expectedCost: 0, expectedResult: '물고기가 늘어난다', constraintsChecked: ['SHORTFALL_POSITIVE'] });
const viewOf = (messages) => JSON.parse(messages[1].content.slice('input: '.length));
function fakeModel(answer) {
  const m = { model: 'qwen3:8b', calls: 0, async chat(messages) {
    m.calls++;
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function' ? answer(viewOf(messages)) : answer;
  } };
  return m;
}
const fishing = () => fakeModel((v) => plan('WORK', { activity: 'fishing' }, `목표 집까지 부족한 돈 ${v.shortfall}냥을 낚시로 번다`));

function controller(server, model, { env = envOf(), now = () => NOW } = {}) {
  const activeEnv = activeEnvOf({ env, base: PROD, now: now() });
  return new ActiveController({ api: server.api, card: SHINIL, config: { ...shadowConfigOf(env), activePlan: 'one-action', activeActivity: 'fishing' },
    activeEnv, client: new ModelLink({ client: model, transport: 'relay', now }), now, fencingToken: () => 7 });
}

// ---------- 환경 · 모드 ----------

test('운영 1회 환경: 실행 ID · 만료(지금부터 30분 안)가 모두 맞아야 ok — 없음 · 형식 오류 · 만료 · 긴 창은 거절', () => {
  assert.deepEqual(prodRunOf({}, NOW), { ok: false, code: 'PROD_RUN_MISCONFIGURED' });
  assert.equal(prodRunOf({ AI_CITIZEN_PROD_RUN_ID: 'X!', AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(NOW + 60_000).toISOString() }, NOW).code, 'PROD_RUN_MISCONFIGURED');
  assert.equal(prodRunOf({ AI_CITIZEN_PROD_RUN_ID: RUN, AI_CITIZEN_PROD_RUN_EXPIRES_AT: 'tomorrow' }, NOW).code, 'PROD_RUN_MISCONFIGURED');
  assert.equal(prodRunOf({ AI_CITIZEN_PROD_RUN_ID: RUN, AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(NOW - 1).toISOString() }, NOW).code, 'PROD_RUN_EXPIRED');
  assert.equal(prodRunOf({ AI_CITIZEN_PROD_RUN_ID: RUN, AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(NOW + 31 * 60_000).toISOString() }, NOW).code, 'PROD_RUN_WINDOW_TOO_LONG');
  const ok = prodRunOf({ AI_CITIZEN_PROD_RUN_ID: RUN, AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(NOW + 20 * 60_000).toISOString() }, NOW);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.prodRun, { id: RUN, expiresAt: NOW + 20 * 60_000, stage: 'fishing' });
});

test('기본 OFF · 설정 누락은 실행기를 만들지 않는다 · relay + ACTIVE 는 운영 1회 환경에서만 (격리 표시로는 여전히 OFF)', () => {
  for (const env of [{}, { AI_CITIZEN_MODE: 'OFF' }, envOf({ AI_CITIZEN_PROD_RUN_ID: '' }), envOf({ AI_CITIZEN_ACTIVE_ENV: '' }),
    envOf({ AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(Date.now() - 1000).toISOString() })]) {
    assert.equal(aiCitizenFor({ env, api: async () => assert.fail('API 호출 없음'), card: SHINIL, base: PROD }), null);
  }
  const isolated = { ...envOf(), AI_CITIZEN_ACTIVE_ENV: 'isolated-local' };
  assert.equal(resolveShadowMode({ ...shadowConfigOf(isolated), activeEnv: activeEnvOf({ env: isolated, base: 'http://127.0.0.1:18080' }) }).code,
    'ACTIVE_RELAY_FORBIDDEN', '격리 ACTIVE 표시로는 relay ACTIVE 가 안 열린다');
  const env = envOf({ AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(Date.now() + 20 * 60_000).toISOString() });
  const mode = resolveShadowMode({ ...shadowConfigOf(env), activeEnv: activeEnvOf({ env, base: PROD }), playerId: SHINIL_ID });
  assert.deepEqual(mode, { mode: 'ACTIVE', code: 'TARGET_CITIZEN' });
});

test('운영 1회는 낚시 · one-action 으로 고정 — 환경변수로 판매 · 집 구매 계획 · 시험 정지점을 켤 수 없다', () => {
  const logs = [];
  const env = envOf({ AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(Date.now() + 20 * 60_000).toISOString(), AI_CITIZEN_ACTIVE_PLAN: 'home-purchase',
    AI_CITIZEN_ACTIVE_ACTIVITY: 'sell', AI_CITIZEN_TEST_BARRIER: 'before-precheck', AI_CITIZEN_TEST_BARRIER_DIR: '/tmp/x' });
  const c = aiCitizenFor({ env, api: async () => ({ ok: true, status: 200, json: {} }), card: SHINIL, base: PROD, log: (m) => logs.push(m) });
  assert.ok(c instanceof ActiveController);
  assert.equal(c.planName, 'one-action');
  assert.deepEqual(c.activities, ['fishing']);
  assert.deepEqual(c.plan.actions, ['WORK']);
  assert.equal(c.plan.maxActions, 1);
  assert.equal(c.barrier, null, '운영에서는 시험 정지점 없음');
  assert.equal(c.prodRun.id, RUN);
  assert.ok(logs.some((l) => l.includes(`운영 1회 ${RUN}`)));
  assert.equal(c.identify(OTHER_ID), false, '다른 계정은 꺼진다');
});

// ---------- 한 번 실행 ----------

test('Qwen 이 낚시를 고르면: 판단 기록에 실행 ID · 서버 허가 · precheck 뒤 낚시 할 일 하나 (세션 15분 한도) — 다른 쓰기 요청 없음', async () => {
  const server = gameServer();
  const ctl = controller(server, fishing());
  const task = await ctl.choose(RULE);
  assert.equal(task.pick, 'fishing');
  assert.equal(task.by, 'ai');
  assert.equal(task.active, true);
  assert.equal(task.timeoutMs, PROD_RUN_SESSION_MS);
  assert.equal(server.aiDecisions().length, 1);
  assert.equal(server.aiDecisions()[0].shadow.prodRunId, RUN);
  assert.deepEqual(server.calls.filter((c) => c.method !== 'GET').map((c) => c.path),
    ['/api/v1/agent/decide', '/api/v1/agent/actions/precheck'], 'AI 쪽 쓰기는 판단 기록 · precheck 뿐 (낚시 자체는 Life 의 기존 경로)');
  assert.equal(server.calls.find((c) => c.path === '/api/v1/agent/actions/precheck').body.activity, 'fishing');
});

test('한 세션 뒤 추가 AI 실행 없음: 결과 정리 후 꺼지고, 다음 판단은 규칙 그대로 (모델 · 판단 요청 없음)', async () => {
  const server = gameServer();
  const model = fishing();
  const ctl = controller(server, model);
  const task = await ctl.choose(RULE);
  await ctl.settle(task, { ok: true, count: 3, summary: '낚시 3마리' });
  assert.equal(ctl.status.mode, 'OFF');
  assert.equal(ctl.status.code, 'ACTIVE_RUN_USED');
  const calls = model.calls;
  assert.equal(await ctl.choose(RULE), RULE);
  assert.equal(model.calls, calls);
  assert.equal(server.aiDecisions().length, 1);
});

test('실행기를 다시 켜도 같은 실행 ID 는 서버가 409 → 규칙 행동 · 꺼짐 (새 키 · 새 프로세스로 우회 불가)', async () => {
  const server = gameServer();
  await controller(server, fishing()).choose(RULE);
  const restarted = controller(server, fishing());
  assert.equal(await restarted.choose(RULE), RULE);
  assert.equal(restarted.status.code, 'ACTIVE_LIMIT_REACHED');
  assert.equal(server.calls.filter((c) => c.path === '/api/v1/agent/actions/precheck').length, 1, 'precheck 도 한 번뿐');
});

test('만료 뒤에는 새 AI 실행을 시작하지 않는다 (모델 · 판단 요청 0)', async () => {
  const server = gameServer();
  const model = fishing();
  let t = NOW;
  const ctl = controller(server, model, { now: () => t });
  t = NOW + 21 * 60_000;
  assert.equal(await ctl.choose(RULE), RULE);
  assert.equal(ctl.status.code, 'PROD_RUN_EXPIRED');
  assert.equal(model.calls, 0);
  assert.equal(server.decisions.length, 0);
});

test('허용 밖 선택 · 모델 시간 초과 · 깨진 JSON 은 실행하지 않는다 (낚시로 바꾸지 않음) · precheck 거절이면 실행 0 으로 꺼짐', async () => {
  for (const model of [fakeModel(plan('WORK', { activity: 'sell' }, '물고기를 판다')), fakeModel(Object.assign(new Error('t'), { code: 'MODEL_TIMEOUT' })), fakeModel('{oops')]) {
    const server = gameServer();
    const ctl = controller(server, model);
    assert.equal(await ctl.choose(RULE), RULE);
    assert.equal(server.aiDecisions().length, 0);
    assert.equal(server.calls.filter((c) => c.path === '/api/v1/agent/actions/precheck').length, 0);
  }
  const server = gameServer({ precheck: 'BLOCKED' });
  const ctl = controller(server, fishing());
  assert.equal(await ctl.choose(RULE), RULE);
  assert.equal(ctl.status.code, 'ACTIVE_RUN_USED', '실행 ID 는 썼고 다시 열리지 않음');
  assert.equal(server.results[0].outcome, 'skipped');
});

test('목표 완료(사는 집 있음)면 낚시를 실행하지 않는다', async () => {
  const server = gameServer({ homes: 1 });
  const ctl = controller(server, fishing());
  const out = await ctl.choose(RULE);
  assert.notEqual(out.by, 'ai');
  assert.equal(server.aiDecisions().length, 0);
});

test('Life 는 AI 할 일의 세션 한도(timeoutMs)를 그대로 쓰고 끊지 않는 한 번짜리로 실행한다', async () => {
  const server = gameServer();
  const ctl = controller(server, fishing());
  const GRID = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
  const CARD = loadCards(join(ROOT, 'cards'))[0];
  const tracker = new ActionTracker({ api: server.api, uuid: (() => { let n = 0; return () => `bbbbbbbb-0000-4000-8000-${String(++n).padStart(12, '0')}`; })() });
  const life = new Life({ wander: new Wanderer(GRID, CARD, { rng: () => 0.5 }), card: CARD, api: server.api, tracker, sleep: async () => {}, now: () => NOW });
  life.shadow = ctl;
  life.startJitterMs = 0;
  life.choose = async () => ({ ...RULE, decisionId: null });
  const seen = [];
  life.perform = async (task) => { seen.push({ kind: task.kind, source: task.source, timeoutMs: task.timeoutMs, interruptible: task.interruptible }); return { ok: true, count: 2 }; };
  await life.next();
  await life.next();
  assert.deepEqual(seen[0], { kind: 'fishing', source: 'ai', timeoutMs: PROD_RUN_SESSION_MS, interruptible: false });
  assert.equal(seen[1].source, 'rule', '두 번째는 규칙');
  assert.equal(seen.filter((s) => s.source === 'ai').length, 1);
});

// ---------- 입력 v4: 계획 도구로 후보 좁히기 ----------

test('입력 v4: actions=[WORK] 면 살 수 있어도 구매 후보를 내밀지 않는다 (WORK · REPORT_RESULT 만) · 안 주면 v3 와 같은 후보', async () => {
  const { buildPlannerInput, modelViewOf, INPUT_SCHEMA } = await import('../ai-citizen/home-planner.mjs');
  const snapshot = { schema: 'world-state-v2', version: 50, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: 30 }, identity: { playerId: SHINIL_ID },
    presence: { online: true, stale: false, placeId: 'hangang' }, economy: { coins: 6310, debt: { loans: 0, owed: 0 }, homes: 1, residentialHomes: 0 }, content: { cooldowns: {} } };
  const props = [{ parcelId: TARGET, name: '송파 별빛오피스텔 3401호', propertyClass: 'OFFICETEL', price: 5000, status: 'AVAILABLE', requirements: { blockers: [] } }];
  const base = { snapshot, properties: props, card: SHINIL, targetHomeId: TARGET, activities: ['fishing'], now: NOW, lastCheck: { worldStateVersion: 50, ledgerVersion: 30 } };
  const open = buildPlannerInput(base);
  assert.deepEqual(open.availableActions, ['WORK', 'BUY_PROPERTY', 'REPORT_RESULT']);
  assert.equal(open.actionLimit, undefined);
  const limited = buildPlannerInput({ ...base, actions: ['WORK'] });
  assert.equal(INPUT_SCHEMA, 'home-planner-input-v6'); // v5 도 actions 제한은 v4 와 같다
  assert.deepEqual(limited.availableActions, ['WORK', 'REPORT_RESULT']);
  assert.deepEqual(limited.buyCandidates, []);
  assert.deepEqual(limited.actionLimit, ['REPORT_RESULT', 'WORK']);
  assert.equal(limited.fallback, null);
  const view = modelViewOf(limited);
  assert.deepEqual(view.buyCandidates, []);
  assert.equal(view.targetHome.buyable, false, '모델에는 목표 집이 살 수 있는 후보로 보이지 않는다');
  assert.deepEqual(buildPlannerInput({ ...base, actions: ['WORK', 'TAKE_LOAN'] }).availableActions, ['WORK', 'REPORT_RESULT'], '없는 도구는 무시');
});

test('운영 1회 실행기는 one-action 후보(WORK 만)로 묻는다 — 보유금이 집값보다 많아도 모델 입력에 구매 후보 없음', async () => {
  const server = gameServer({ coins: 6310 });
  let seen = null;
  const model = fakeModel((v) => { seen = v; return plan('WORK', { activity: 'fishing' }, '돈은 충분하지만 지금은 낚시로 물고기를 모은다'); });
  const ctl = controller(server, model);
  const task = await ctl.choose(RULE);
  assert.deepEqual(seen.availableActions, ['WORK', 'REPORT_RESULT']);
  assert.deepEqual(seen.buyCandidates, []);
  assert.equal(task.pick, 'fishing');
  assert.equal(server.aiDecisions()[0].shadow.inputSchema, 'home-planner-input-v6');
});
