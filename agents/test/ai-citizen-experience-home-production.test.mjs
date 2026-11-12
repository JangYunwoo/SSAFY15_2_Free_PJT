// AI 시민 경험 v2 · blocked 수정 · 운영 단계(낚시 → 이번 낚시 물고기 판매 → 승인 주택 구매)
// docs/agents/ai-citizen-experience-home-production.md — 모의 시험 (가짜 서버 · 가짜 모델)
import { test } from 'node:test';
import { beforeEach } from 'node:test';
import { resetSharedPlanScheduler } from '../ai-citizen/plan-scheduler.mjs';
// aiCitizenFor 는 실행기 공용 판단 차례를 쓴다 — 시험마다 새로 (같은 시민을 여러 번 만드는 시험이 최소 간격에 걸리지 않게)
beforeEach(() => resetSharedPlanScheduler());
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXPERIENCE_PATH, blockedActivitiesOf, experienceRecordOf, fetchExperiences, loadExperience, normalizeExperiences, selectExperiences }
  from '../ai-citizen/experience.mjs';
import { buildPlannerInput, modelViewOf, INPUT_SCHEMA } from '../ai-citizen/home-planner.mjs';
import { ActiveController, PLANS, PROD_RUN_PATH, ROD_PATH, aiCitizenFor, rodBlockOf } from '../ai-citizen/active.mjs';
import { ShadowObserver, activeEnvOf, prodRunOf, shadowConfigOf } from '../ai-citizen/shadow.mjs';
import { Life } from '../life.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHINIL = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const ME = '05335054-6ac0-4bea-8fe0-8c0b7ca38ab0';
const TARGET = '1a590974-d9a8-41f2-bfb2-5534103de6e9';
const OTHER_HOME = '0011681b-39ab-4259-a1c5-ea0d5f7a0257';
const NOW = Date.parse('2026-11-12T09:00:00Z');
const MIN = 60_000;
const RUN = 'prod-shinil-sell-20261112-01';
const ENV = (stage) => ({ AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: ME, AI_CITIZEN_TARGET_HOME_ID: TARGET, AI_CITIZEN_ACTIVE_ENV: 'production-one-action',
  AI_CITIZEN_MODEL_TRANSPORT: 'relay', AI_CITIZEN_PROD_RUN_ID: RUN, AI_CITIZEN_PROD_RUN_EXPIRES_AT: new Date(NOW + 20 * MIN).toISOString(),
  AI_CITIZEN_PROD_STAGE: stage });
const RULE = { pick: 'explore', why: '탐험 성향', by: 'rule' };

let seq = 0;
const key = () => `aaaaaaaa-bbbb-4ccc-8ddd-${String(++seq).padStart(12, '0')}`;
const run = (activity, status, minutesAgo, extra = {}) => ({ actionKey: key(), activity, policy: extra.policy ?? 'RULE', status,
  failureCode: extra.failureCode ?? null, failureClass: extra.failureClass ?? null, decisionId: null, goalKey: extra.goalKey ?? null,
  finishedAt: new Date(NOW - minutesAgo * MIN).toISOString(), rewards: extra.rewards ?? {} });
const v2 = (items, playerId = ME) => ({ schema: 'agent-experience-v2', playerId, items, scan: { rows: items.length, capped: false }, openActions: 0 });

// ---------- 경험 v2 · blocked ----------

test('경험 v2 요청: 24시간 · 60건 · 후보 활동(+집 구매 기록) · 목표를 서버에 알린다, v1 응답도 받는다', async () => {
  const calls = [];
  const api = async (m, p) => { calls.push(p); return { ok: true, status: 200, json: v2([run('fishing', 'DONE', 3)]) }; };
  const r = await fetchExperiences(api, { playerId: ME, now: NOW, activities: ['fishing', 'sell'] });
  assert.equal(r.ok, true);
  const q = new URL(`http://x${calls[0]}`);
  assert.equal(q.pathname, EXPERIENCE_PATH);
  assert.deepEqual(Object.fromEntries(q.searchParams), { hours: '24', limit: '60', activities: 'fishing,sell,ai_buy_home,home_buy', goalKey: 'long.home' });
  assert.deepEqual(r.scan, { rows: 1, capped: false });
  const old = await fetchExperiences(async () => ({ ok: true, status: 200, json: { ...v2([run('fishing', 'DONE', 3)]), schema: 'agent-experience-v1' } }),
    { playerId: ME, now: NOW });
  assert.equal(old.ok, true, '예전 서버(v1)도 받는다 (선택 · 차단 규칙은 같음)');
});

test('바쁜 시민(180건): 서버 v2 가 돌려준 3시간 전 권한 실패를 찾아 6시간 차단 · 경험에도 들어간다 (최근 농사에 밀리지 않음)', () => {
  const items = normalizeExperiences(v2([
    ...Array.from({ length: 20 }, (_, i) => run('farming', 'DONE', i)),
    run('minigame', 'FAILED', 180, { failureCode: 'CONTENT_LOCKED', failureClass: 'CONTENT_LOCKED' }),
    run('fishing', 'DONE', 240, { rewards: { FISH_COLLECTION_REWARD: 40 } })]), { playerId: ME, now: NOW });
  const blocked = blockedActivitiesOf(items, { now: NOW });
  assert.deepEqual(blocked.map((b) => b.activity), ['minigame']);
  const { experiences, chars } = selectExperiences(items, { activities: ['fishing', 'minigame'], now: NOW });
  assert.equal(experiences[0].failure, 'CONTENT_LOCKED', '관련 실패가 가장 위');
  assert.ok(experiences.some((e) => e.activity === 'fishing' && e.outcome === 'success'), '4시간 전 낚시 성공도');
  assert.ok(experiences.length <= 5 && chars <= 900);
  assert.equal(blockedActivitiesOf(items, { now: NOW + 3 * 60 * MIN + MIN }).length, 0, '6시간이 지나면 다시 후보 (24시간 조회 ≠ 24시간 금지)');
});

test('blocked 는 실제로 뺀 후보만: 후보 밖 story_obj 실패 · 이미 쿨다운인 활동은 기록하지 않고, 읽은 실패(failures)와 나눈다', async () => {
  const api = async () => ({ ok: true, status: 200, json: v2([run('story_obj', 'FAILED', 5, { failureCode: 'GAME_FAILED' }),
    run('fishing', 'FAILED', 5, { failureCode: 'FISH_ROD_WORN' }), run('minigame', 'FAILED', 5, { failureCode: 'CONTENT_LOCKED', failureClass: 'CONTENT_LOCKED' })]) });
  const exp = await loadExperience(api, { playerId: ME, activities: ['fishing', 'sell', 'farming', 'minigame'], now: NOW });
  assert.deepEqual(exp.failures.map((b) => b.activity), ['fishing', 'minigame', 'story_obj'], '읽은 실패 (진단용)');
  assert.deepEqual(exp.blocked.map((b) => b.activity), ['fishing', 'minigame'], '후보 활동만');
  const snapshot = { schema: 'world-state-v2', version: 1, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: 1 },
    identity: { playerId: ME }, presence: { online: true, stale: false }, economy: { coins: 100, residentialHomes: 0 },
    content: { cooldowns: { minigame: NOW + 10 * MIN }, fishing: { owned: 0 } }, recentEvents: [] };
  const input = buildPlannerInput({ snapshot, properties: [], card: SHINIL, targetHomeId: TARGET, now: NOW, blockedActivities: exp.blocked });
  assert.deepEqual(input.availableActivities, ['farming']);
  assert.deepEqual(input.experienceBlocks.map((b) => b.activity), ['fishing'], 'minigame 은 쿨다운으로 이미 빠짐 → 차단 기록 아님');
  const rec = experienceRecordOf({ ...exp, blocked: input.experienceBlocks, now: NOW });
  assert.deepEqual(rec.blocked.map((b) => b.activity), ['fishing']);
  assert.ok(!JSON.stringify(rec).includes('story_obj'));
  assert.equal(INPUT_SCHEMA, 'home-planner-input-v6');
});

test('Shadow 기록의 blocked = 그 판단 입력에서 실제로 뺀 활동 (운영에서 본 story_obj 섞임 회귀)', async () => {
  const calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    const p = path.split('?')[0];
    if (p === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: { schema: 'world-state-v2', version: 9, observedAt: new Date(NOW).toISOString(),
      sourceVersions: { ledger: 3 }, identity: { playerId: ME }, presence: { online: true, stale: false }, economy: { coins: 100, residentialHomes: 0 },
      content: { cooldowns: {}, fishing: { owned: 0 } }, recentEvents: [] } };
    if (p === '/api/v1/properties') return { ok: true, status: 200, json: { items: [] } };
    if (p === EXPERIENCE_PATH) return { ok: true, status: 200, json: v2([run('story_obj', 'FAILED', 5, { failureCode: 'GAME_FAILED' })]) };
    if (p === '/api/v1/agent/decide') return { ok: true, status: 200, json: { id: 1 } };
    return { ok: true, status: 200, json: {} };
  };
  const model = { model: 'qwen3:8b', probe: async () => true, chat: async () => JSON.stringify({ schema: 'home-plan-v1', selectedAction: 'WORK',
    arguments: { activity: 'fishing' }, reasonSummary: '목표 집까지 부족한 돈을 낚시로 번다', expectedCost: 0, expectedResult: '돈', constraintsChecked: ['OK'] }) };
  const obs = new ShadowObserver({ api, card: SHINIL, config: shadowConfigOf({ AI_CITIZEN_MODE: 'SHADOW', AI_CITIZEN_PLAYER_ID: ME, AI_CITIZEN_TARGET_HOME_ID: TARGET }),
    client: model, now: () => NOW });
  obs.observe({ pick: 'fishing', why: '규칙', by: 'rule' });
  await obs.inflight;
  const rec = calls.find((c) => c.path === '/api/v1/agent/decide').body.shadow;
  assert.deepEqual(rec.experience.blocked, []);
  assert.ok(!rec.excluded.some((x) => x.reason === 'RECENT_FAILURE'));
  assert.equal(rec.executedPolicy, 'RULE');
});

// ---------- 낚싯대 ----------

test('낚싯대 상태: 정상이면 차단 없음 · 내구도 0 · 제한 중 · 수리 중 · 조회 실패는 낚시 후보 차단', () => {
  assert.equal(rodBlockOf({ ok: true, json: { durability: 100, restrictionRemainingMs: 0 } }), null);
  assert.equal(rodBlockOf({ ok: true, json: { durability: 0, restrictionRemainingMs: 0 } }).code, 'FISH_ROD_WORN');
  assert.equal(rodBlockOf({ ok: true, json: { durability: 50, restrictionRemainingMs: 9000, restrictedUntil: 'x' } }).code, 'FISH_ROD_RESTRICTED');
  assert.equal(rodBlockOf({ ok: true, json: { durability: 50, repairing: true } }).code, 'FISH_ROD_REPAIRING');
  assert.equal(rodBlockOf({ ok: false, status: 500 }).code, 'FISH_ROD_UNKNOWN');
  assert.equal(rodBlockOf(null).code, 'FISH_ROD_UNKNOWN');
});

// ---------- 운영 단계 실행기 ----------

/** 가짜 운영 서버: 스냅샷 · 매물 · 경험 · 낚싯대 · 허가 상태 · 물고기 · 판단 기록 · precheck */
function server({ stage = 'sell', fishIds = ['f1', 'f2'], catches = null, rod = { durability: 100, restrictionRemainingMs: 0 }, coins = 700, homes = 0,
  price = 5000, decide = null } = {}) {
  const calls = [], decisions = [];
  const items = catches ?? [{ id: 'f0', salePrice: 999 }, { id: 'f1', salePrice: 120 }, { id: 'f2', salePrice: 80 }];
  const api = async (method, path, body, opts) => {
    calls.push({ method, path, body, opts });
    const p = path.split('?')[0];
    if (p === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: { schema: 'world-state-v2', version: 50, observedAt: new Date(NOW).toISOString(),
      sourceVersions: { ledger: 20 }, identity: { playerId: ME, nickname: '신일' }, presence: { online: true, stale: false },
      economy: { coins, debt: { loans: 0, owed: 0 }, homes, residentialHomes: homes }, content: { cooldowns: {}, fishing: { owned: items.length } }, recentEvents: [] } };
    if (p === '/api/v1/properties') return { ok: true, status: 200, json: { items: [
      { parcelId: TARGET, name: '송파 별빛오피스텔 3401호', propertyClass: 'OFFICETEL', price, status: 'AVAILABLE', requirements: { blockers: [] } },
      { parcelId: OTHER_HOME, name: '송파 별빛오피스텔 3101호', propertyClass: 'OFFICETEL', price, status: 'AVAILABLE', requirements: { blockers: [] } }] } };
    if (p === EXPERIENCE_PATH) return { ok: true, status: 200, json: v2([]) };
    if (p === ROD_PATH) return rod ? { ok: true, status: 200, json: rod } : { ok: false, status: 500, json: {} };
    if (p === PROD_RUN_PATH) return { ok: true, status: 200, json: stage === 'buy'
      ? { enabled: true, stage, runId: RUN, property: { propertyId: TARGET, price, status: 'AVAILABLE', owner: 'NONE' }, maxSpend: price + 100 }
      : { enabled: true, stage, runId: RUN, fishIds } };
    if (p === '/api/v1/fishing/catches') return { ok: true, status: 200, json: { items } };
    if (p === '/api/v1/agent/decide') {
      decisions.push(body);
      if (decide) { const r = decide(body); if (r) return r; }
      return { ok: true, status: 200, json: { id: decisions.length, executedPolicy: body.shadow?.executedPolicy ?? 'RULE' } };
    }
    if (p === '/api/v1/agent/actions/precheck') return { ok: true, status: 200, json: { verdict: 'READY', code: null, ledgerVersion: 20,
      ...(body.propertyId ? { property: { propertyId: body.propertyId, price, status: 'AVAILABLE', owner: 'NONE' } } : {}) } };
    return { ok: true, status: 200, json: {} };
  };
  return { api, calls, decisions };
}
const model = (answer) => {
  const m = { model: 'qwen3:8b', seen: [], calls: 0, probe: async () => true,
    chat: async (messages) => { m.calls++; m.seen.push(JSON.parse(messages[1].content.slice('input: '.length))); return typeof answer === 'function' ? answer(m.seen.at(-1)) : answer; } };
  return m;
};
const plan = (action, args, reason, cost = 0) => JSON.stringify({ schema: 'home-plan-v1', selectedAction: action, arguments: args, reasonSummary: reason,
  expectedCost: cost, expectedResult: '목표에 가까워진다', constraintsChecked: ['OK'] });
const controller = (srv, client, stage) => resetSharedPlanScheduler() ?? aiCitizenFor({ env: ENV(stage), api: srv.api, card: SHINIL, base: 'https://example.invalid', client, now: () => NOW });

test('운영 단계 환경: AI_CITIZEN_PROD_STAGE 로 계획이 정해진다 (fishing = one-action · sell = prod-sell · buy = prod-buy) · 모르는 값은 설정 오류', () => {
  assert.equal(prodRunOf(ENV('sell'), NOW).prodRun.stage, 'sell');
  assert.equal(prodRunOf({ ...ENV('x'), AI_CITIZEN_PROD_STAGE: 'loan' }, NOW).code, 'PROD_RUN_MISCONFIGURED');
  const srv = server();
  for (const [stage, planName] of [['fishing', 'one-action'], ['sell', 'prod-sell'], ['buy', 'prod-buy']]) {
    const c = new ActiveController({ api: srv.api, card: SHINIL, config: { ...shadowConfigOf(ENV(stage)), activePlan: planName, activeActivity: stage === 'fishing' ? 'fishing' : 'sell' },
      activeEnv: activeEnvOf({ env: ENV(stage), now: NOW }), client: model(''), now: () => NOW });
    assert.equal(c.planName, planName);
    assert.equal(c.status.mode, 'ACTIVE', stage);
    assert.equal(c.holdsFish, true, '운영 단계 실행기는 규칙 판매를 쉰다');
  }
  assert.equal(PLANS['prod-sell'].maxActions, 1);
  assert.equal(PLANS['prod-buy'].maxPurchases, 1);
});

test('운영 판매: 모델 입력의 물고기는 이번 낚시 물고기만 · precheck 에 그 id · 할 일은 그 물고기만 한 마리씩 (고정 멱등 키)', async () => {
  const srv = server();
  const q = model((v) => plan('WORK', { activity: 'sell' }, `물고기를 팔아 목표 집까지 부족한 돈 ${v.shortfall}냥을 줄인다`));
  const c = controller(srv, q, 'sell');
  assert.equal(c.planName, 'prod-sell');
  const task = await c.choose(RULE);
  assert.equal(q.calls, 1);
  assert.deepEqual(q.seen[0].fish, { owned: 2, saleValue: 200, coversShortfall: false }, '보유 전체(f0 999 포함)가 아니라 이번 2마리');
  assert.deepEqual(q.seen[0].availableActions, ['WORK', 'REPORT_RESULT']);
  assert.deepEqual(q.seen[0].availableActivities, ['sell']);
  const pre = srv.calls.find((x) => x.path === '/api/v1/agent/actions/precheck');
  assert.deepEqual(pre.body.fishIds, ['f1', 'f2']);
  assert.equal(pre.body.activity, 'sell');
  assert.equal(task.pick, 'sell');
  assert.equal(task.by, 'ai');
  assert.deepEqual(task.args, { fishIds: ['f1', 'f2'], idemPrefix: 'ai-sell-1' });
  assert.equal(srv.decisions[0].shadow.prodRunId, RUN);
  assert.equal(srv.decisions[0].shadow.inputSchema, 'home-planner-input-v6');
  assert.ok(!srv.calls.some((x) => /sell-all/.test(x.path)), '전체 판매 호출 없음');
});

test('운영 판매: Qwen 이 판매를 고르지 않으면 실행하지 않는다 (판매로 바꾸지 않음) · 이번 낚시 물고기가 없으면 모델도 부르지 않고 꺼짐', async () => {
  const srv = server();
  const q = model(plan('REPORT_RESULT', { status: 'WAITING' }, '지금은 기다린다'));
  const c = controller(srv, q, 'sell');
  assert.equal(await c.choose(RULE), RULE);
  assert.equal(srv.calls.filter((x) => x.path === '/api/v1/agent/actions/precheck').length, 0);
  assert.ok(srv.decisions.every((d) => d.shadow.executedPolicy !== 'AI'));
  const empty = server({ fishIds: [] });
  const q2 = model(plan('WORK', { activity: 'sell' }, 'x'));
  const c2 = controller(empty, q2, 'sell');
  assert.equal(await c2.choose(RULE), RULE);
  assert.equal(q2.calls, 0);
  assert.equal(c2.status.code, 'PROD_RUN_NO_SESSION_FISH');
});

test('운영 낚시: 낚싯대 조회 실패 · 내구도 0 이면 낚시 후보가 없어 모델을 부르지 않는다 (NO_VALID_ACTION) · 정상이면 낚시 후보', async () => {
  for (const [rod, called] of [[null, 0], [{ durability: 0, restrictionRemainingMs: 0 }, 0], [{ durability: 100, restrictionRemainingMs: 0 }, 1]]) {
    const srv = server({ stage: 'fishing', rod });
    const q = model((v) => plan('WORK', { activity: 'fishing' }, `목표 집까지 부족한 돈 ${v.shortfall}냥을 낚시로 번다`));
    const c = controller(srv, q, 'fishing');
    await c.choose(RULE);
    assert.equal(q.calls, called, JSON.stringify(rod));
    if (!called) {
      assert.equal(srv.decisions[0].shadow.fallback.code, 'NO_VALID_ACTION');
      assert.ok(['FISH_ROD_UNKNOWN', 'FISH_ROD_WORN'].includes(srv.decisions[0].shadow.experience.blocked[0].code));
    }
  }
});

test('운영 구매: 후보는 서버 승인 주택 하나 · 다른 집을 고르면 실행 안 함 · 승인 집은 precheck 뒤 고정 키로 구매 할 일', async () => {
  const srv = server({ stage: 'buy', coins: 6000 });
  const q = model((v) => plan('BUY_PROPERTY', { propertyId: v.buyCandidates[0].propertyId }, '돈이 충분해 목표 집을 산다', v.buyCandidates[0].price));
  const c = controller(srv, q, 'buy');
  assert.equal(c.planName, 'prod-buy');
  const task = await c.choose(RULE);
  assert.deepEqual(q.seen[0].buyCandidates.map((h) => h.propertyId), [TARGET], '대안 집 없이 승인 주택만');
  assert.equal(task.pick, 'ai_buy_home');
  assert.deepEqual(task.args, { parcelId: TARGET, expectedPrice: 5000, idemKey: 'ai-home-1' });
  const srv2 = server({ stage: 'buy', coins: 6000 });
  const q2 = model(plan('BUY_PROPERTY', { propertyId: OTHER_HOME }, '돈이 충분해 집을 산다', 5000));
  const c2 = controller(srv2, q2, 'buy');
  assert.equal(await c2.choose(RULE), RULE);
  assert.equal(srv2.calls.filter((x) => x.path === '/api/v1/agent/actions/precheck').length, 0);
});

test('운영 구매: 이미 사는 집이 있으면 판단하지 않고 끝 (목표 완료 뒤 추가 구매 없음)', async () => {
  const srv = server({ stage: 'buy', coins: 9000, homes: 1 });
  const q = model(plan('BUY_PROPERTY', { propertyId: TARGET }, 'x', 5000));
  const c = controller(srv, q, 'buy');
  assert.equal(await c.choose(RULE), RULE);
  assert.equal(q.calls, 0);
  assert.equal(c.finished.code, 'GOAL_DONE');
});

// ---------- Life ----------

test('Life.sellEach: 정한 물고기만 한 마리씩 · 키는 판단 고정 · 하나라도 실패하면 거기서 멈춤 (새 키로 다시 팔지 않음)', async () => {
  const calls = [];
  const fake = { log: () => {}, fish: 5, farm: null, onEvent: () => {},
    api: async (m, p, b, o) => { calls.push({ p, o }); if (p.includes('f2')) return { ok: false, status: 409, json: { code: 'FISH_NOT_OWNED' } };
      return { ok: true, status: 200, json: { paidCoins: 100, coinBalance: 800 } }; } };
  const r = await Life.prototype.sellEach.call(fake, ['f1', 'f2', 'f3'], 'ai-sell-7');
  assert.deepEqual(calls.map((c) => c.p), ['/api/v1/fishing/catches/f1/sell', '/api/v1/fishing/catches/f2/sell']);
  assert.deepEqual(calls.map((c) => c.o.key), ['ai-sell-7-f1', 'ai-sell-7-f2']);
  assert.equal(r.ok, false);
  assert.equal(r.count, 1);
  assert.deepEqual(r.serverProof, { soldFishIds: ['f1'] });
  const ok = await Life.prototype.sellEach.call({ ...fake, api: async () => ({ ok: true, status: 200, json: { paidCoins: 60, coinBalance: 860 } }) }, ['a', 'b'], 'k');
  assert.deepEqual([ok.count, ok.coins, ok.ok], [2, 120, undefined]);
});

test('Life: 운영 단계 실행기면 규칙 sell 은 산책으로 (이번 낚시 물고기를 전체 판매로 팔지 않음) · 그 밖 실행기는 그대로', async () => {
  for (const [holds, expected] of [[true, 'explore'], [false, 'sell']]) {
    let ran = null;
    const fake = { agenda: { take: () => null }, choose: async () => ({ pick: 'sell', by: 'rule', why: '팔 때' }), log: () => {},
      shadow: { holdsFish: holds, holdsWallet: false, active: false, observe: (c) => c, newCorrelationId: () => 'c1' },
      startJitterMs: 0, execute: async (t) => { ran = t.kind; } };
    await Life.prototype.next.call(fake);
    assert.equal(ran, expected);
  }
});
