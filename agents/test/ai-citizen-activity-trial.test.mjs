import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { aiCitizenFor } from '../ai-citizen/active.mjs';
import { prodRunOf } from '../ai-citizen/shadow.mjs';
import { resetSharedPlanScheduler } from '../ai-citizen/plan-scheduler.mjs';
import { buildPlannerInput, validatePlan } from '../ai-citizen/home-planner.mjs';
import { buildActivityTrialInput } from '../ai-citizen/activity-trial.mjs';
import { messagesOf } from '../ai-citizen/local-model.mjs';
import { walletGuardApi, runAsAi } from '../core/wallet-guard.mjs';

beforeEach(() => resetSharedPlanScheduler());
const ID = '25964b26-6f15-4dcd-8a58-181791b5e00e';
const NOW = Date.parse('2026-11-13T03:00:00Z');
const EXPIRES = NOW + 19 * 60_000;
const RUN = 'activity-seyeon-fishing-test-01';
const RULE = { pick: 'explore', by: 'rule', why: '산책' };
const ENV = { AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: ID, AI_CITIZEN_MODEL_TRANSPORT: 'relay',
  AI_CITIZEN_ACTIVE_ENV: 'production-one-action', AI_CITIZEN_PROD_PURPOSE: 'activity-trial',
  AI_CITIZEN_PROD_RUN_ID: RUN, AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(EXPIRES).toISOString() };
const answer = (extra = {}) => JSON.stringify({ schema: 'home-plan-v1', selectedAction: 'WORK', arguments: { activity: 'fishing' },
  reasonSummary: '승인된 낚시 기능을 한 번 확인한다', expectedCost: 0, expectedResult: '낚시 세션을 완료한다',
  constraintsChecked: ['AUTHORIZED_ACTIVITY', 'ZERO_SPEND'], ...extra });

function fixture({ grant = {}, precheck = 'READY', response = answer(), expireAtPrecheck = false } = {}) {
  let current = NOW;
  const snap = { schema: 'world-state-v2', version: 10, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: 3 },
    identity: { playerId: ID, nickname: '세연' }, economy: { coins: 1500, residentialHomes: 1, homes: 1 },
    goals: { 'long.home': { status: 'DONE' } }, content: { fishing: { owned: 0 }, cooldowns: {} },
    presence: { online: true, stale: false, placeId: 'world' } };
  const calls = [], decisions = [];
  let claims = 0;
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path === '/api/v1/agent/world-snapshot') return { ok: true, json: structuredClone(snap) };
    if (path === '/api/v1/agent/ai-citizen/prod-run') return { ok: true, json: { enabled: true, purpose: 'activity-trial', stage: 'fishing',
      runId: RUN, expiresAt: new Date(EXPIRES).toISOString(), used: false, maxSpend: 0, ...grant } };
    if (path === '/api/v1/properties') return { ok: true, json: { items: [] } };
    if (path === '/api/v1/fishing/rod') return { ok: true, json: { durability: 60, restrictionRemainingMs: 0, repairing: false } };
    if (path.startsWith('/api/v1/agent/experiences')) return { ok: false, status: 503 };
    if (path === '/api/v1/agent/decide') {
      decisions.push(body);
      if (body.shadow.executedPolicy === 'AI' && claims++ > 0) return { ok: false, status: 409, json: { code: 'ACTIVE_LIMIT_REACHED' } };
      return { ok: true, json: { id: decisions.length, executedPolicy: body.shadow.executedPolicy } };
    }
    if (path === '/api/v1/agent/actions/precheck') {
      if (expireAtPrecheck) current = EXPIRES + 1;
      return { ok: true, json: { verdict: precheck, code: precheck === 'READY' ? null : 'STALE_LEASE', ledgerVersion: 3 } };
    }
    return { ok: true, json: { items: [] } };
  };
  const model = { calls: 0, model: 'qwen3:8b', async chat() { this.calls++; return response; } };
  const controller = (env = ENV) => aiCitizenFor({ env, api, card: { loginId: 'agente30629857ada', nickname: '세연' },
    base: 'https://k15b206.p.ssafy.io', client: model, now: () => current, fencingToken: () => 7 });
  return { api, snap, calls, decisions, model, controller, claims: () => claims, setNow: (v) => { current = v; } };
}

test('trial keeps actual ownership and HOME_OWNER DONE while HOME_OWNER still allows only completion reporting', () => {
  const f = fixture();
  const params = { snapshot: f.snap, properties: [], card: { nickname: '세연' }, now: NOW };
  const home = buildPlannerInput(params);
  assert.deepEqual(home.availableActions, ['REPORT_RESULT']);
  const trial = buildActivityTrialInput(params);
  assert.equal(trial.economy.homesOwned, 1);
  assert.equal(f.snap.goals['long.home'].status, 'DONE');
  assert.deepEqual(trial.availableActions, ['WORK']);
  assert.deepEqual(trial.buyCandidates, []);
  assert.equal(trial.goal.key, 'trial.fishing');
  const view = JSON.parse(messagesOf(trial)[1].content.slice('input: '.length));
  assert.equal(view.actualState.residentialHomes, 1);
  assert.equal(view.goal.type, 'ACTIVITY_TRIAL');
  assert.equal(validatePlan(answer(), trial).ok, true);
  assert.equal(validatePlan(answer({ expectedCost: 1 }), trial).code, 'COST_MISMATCH');
});

test('explicit trial: one authorized fishing task, real ownership intact, no second task after settlement', async () => {
  const f = fixture(), c = f.controller();
  const task = await c.choose(RULE);
  assert.equal(task.pick, 'fishing');
  assert.equal(task.active, true);
  assert.equal(f.decisions[0].goalKey, 'trial.fishing');
  assert.equal(f.decisions[0].shadow.inputSchema, 'activity-trial-input-v1');
  assert.equal(f.decisions[0].shadow.promptVersion, 'activity-trial-prompt-v1');
  assert.equal(f.claims(), 1);
  const pre = f.calls.find((x) => x.path.endsWith('/precheck'));
  assert.equal(pre.body.cost, 0);
  assert.equal(pre.body.fencingToken, 7);
  f.snap.content.fishing.owned = 2;
  await c.settle(task, { ok: true, count: 2 });
  assert.equal(c.status.mode, 'OFF');
  assert.equal(c.holdsWallet, true); // keep the approved zero-spend window until explicit cleanup/expiry
  assert.equal(c.aiSpendAllowed, false);
  assert.equal(await c.choose(RULE), RULE);
  assert.equal(f.model.calls, 1);
  assert.equal(f.claims(), 1);
  assert.equal(f.snap.economy.residentialHomes, 1);
  assert.equal(f.snap.goals['long.home'].status, 'DONE');
});

test('missing, used, mismatched or nonzero-spend server grant stops before any model call or AI decision', async () => {
  for (const grant of [{ enabled: false }, { purpose: 'home' }, { used: true }, { runId: 'other-run-id' }, { maxSpend: 1 },
    { stage: 'buy' }, { expiresAt: new Date(NOW - 1).toISOString() }]) {
    resetSharedPlanScheduler();
    const f = fixture({ grant }), c = f.controller();
    assert.equal(await c.choose(RULE), RULE);
    assert.equal(c.status.code, 'TRIAL_GRANT_REQUIRED');
    assert.equal(f.model.calls, 0);
    assert.equal(f.decisions.length, 0);
  }
});

test('trial cannot select another activity or purchase; stale precheck consumes the one attempt without execution', async () => {
  const bad = fixture({ response: answer({ arguments: { activity: 'sell' } }) });
  assert.equal(await bad.controller().choose(RULE), RULE);
  assert.equal(bad.claims(), 0);
  resetSharedPlanScheduler();
  const stale = fixture({ precheck: 'INVALID' }), c = stale.controller();
  assert.equal(await c.choose(RULE), RULE);
  assert.equal(stale.claims(), 1);
  assert.equal(c.status.mode, 'OFF');
  assert.equal(await c.choose(RULE), RULE);
  assert.equal(stale.claims(), 1);
});

test('home-purpose completion guard remains active; trial rejects unknown purposes, paid stages and long windows', async () => {
  const f = fixture(), c = f.controller({ ...ENV, AI_CITIZEN_PROD_PURPOSE: 'home' });
  assert.equal(await c.choose(RULE), RULE);
  assert.equal(c.finished.code, 'GOAL_DONE');
  assert.equal(f.model.calls, 0);
  for (const extra of [{ AI_CITIZEN_PROD_PURPOSE: 'anything' }, { AI_CITIZEN_PROD_STAGE: 'buy' },
    { AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(NOW + 21 * 60_000).toISOString() }]) {
    assert.equal(prodRunOf({ ...ENV, ...extra }, NOW).ok, false);
  }
});

test('zero-spend guard blocks both RULE and the approved AI task; normal AI purchase behavior remains unchanged', async () => {
  const sent = [], task = { source: 'ai' };
  const api = async (method, path) => { sent.push(path); return { ok: true, status: 200 }; };
  const guarded = walletGuardApi(api, { held: () => true, aiTask: () => task, aiSpendAllowed: () => false });
  assert.equal((await guarded('POST', '/api/v1/properties/purchase', {})).status, 423);
  assert.equal((await runAsAi({ task }, () => guarded('POST', '/api/v1/farm/seeds/buy', {}))).status, 423);
  assert.equal((await runAsAi({ task }, () => guarded('POST', '/api/v1/fishing/casts', {}))).ok, true);
  assert.deepEqual(sent, ['/api/v1/fishing/casts']);
  const normal = walletGuardApi(api, { held: () => true, aiTask: () => task });
  assert.equal((await runAsAi({ task }, () => normal('POST', '/api/v1/properties/purchase', {}))).ok, true);
  const afterExpiry = walletGuardApi(api, { held: () => false, aiTask: () => task, aiSpendAllowed: () => false });
  assert.equal((await runAsAi({ task }, () => afterExpiry('POST', '/api/v1/properties/purchase', {}))).status, 423);
  assert.equal((await afterExpiry('POST', '/api/v1/properties/purchase', {})).ok, true);
  const orphan = walletGuardApi(api, { held: () => false, aiTask: () => null, aiSpendAllowed: () => false });
  assert.equal((await runAsAi({ task }, () => orphan('POST', '/api/v1/properties/purchase', {}))).status, 423);
});

test('trial task lifetime is capped by remaining grant time; pending task retains wallet hold after expiry', async () => {
  const f = fixture(), c = f.controller();
  f.setNow(EXPIRES - 5000);
  const task = await c.choose(RULE);
  assert.equal(task.timeoutMs, 5000);
  f.setNow(EXPIRES + 1);
  assert.equal(c.holdsWallet, true);
  await c.settle(task, { ok: false, failure: 'TIMEOUT' });
  assert.equal(c.holdsWallet, false);
});

test('grant expiring during precheck never starts an action and the consumed run cannot be retried', async () => {
  const f = fixture({ expireAtPrecheck: true }), c = f.controller();
  assert.equal(await c.choose(RULE), RULE);
  assert.equal(c.pending, null);
  assert.equal(c.status.code, 'PROD_RUN_EXPIRED');
  assert.equal(f.claims(), 1);
  assert.equal(await c.choose(RULE), RULE);
  assert.equal(f.claims(), 1);
});
