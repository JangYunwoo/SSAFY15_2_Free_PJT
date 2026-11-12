// AI 시민 경험 활용 · 목표 이어가기 (docs/agents/ai-citizen-experience-resume.md)
// 모의 시험: 가짜 격리 서버 · 가짜 모델. 실제 Qwen · 실제 서버 확인은 문서 9 · 10절.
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
  BLOCK_MS, EXPERIENCE_MAX, EXPERIENCE_MAX_CHARS, EXPERIENCE_PATH, EXPERIENCE_SCHEMA, EXPERIENCE_WINDOW_MS,
  blockedActivitiesOf, experienceRecordOf, fetchExperiences, loadExperience, normalizeExperiences, relevanceOf, selectExperiences,
} from '../ai-citizen/experience.mjs';
import { buildPlannerInput, modelViewOf, stableStringify, validatePlan } from '../ai-citizen/home-planner.mjs';
import { messagesOf } from '../ai-citizen/local-model.mjs';
import { ActiveController, aiCitizenFor } from '../ai-citizen/active.mjs';
import { SHADOW_ALLOWED_CALLS, ShadowObserver, activeEnvOf, shadowConfigOf } from '../ai-citizen/shadow.mjs';
import { LINK, ModelLink } from '../ai-citizen/model-link.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHINIL = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const ME = '00000000-0000-0000-0000-0000000000a1';
const OTHER = '00000000-0000-0000-0000-0000000000b2';
const TARGET = '50000000-0000-0000-0000-000000000403';
const NOW = Date.parse('2026-11-12T09:00:00Z');
const MIN = 60_000;
const LOCAL = 'http://127.0.0.1:18080';
const ENV = { AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: ME, AI_CITIZEN_TARGET_HOME_ID: TARGET, AI_CITIZEN_ACTIVE_ENV: 'isolated-local',
  AI_CITIZEN_ACTIVE_PLAN: 'home-purchase' };
const SHADOW_ENV = { AI_CITIZEN_MODE: 'SHADOW', AI_CITIZEN_PLAYER_ID: ME, AI_CITIZEN_TARGET_HOME_ID: TARGET };
const RULE = { pick: 'explore', why: '탐험 성향', by: 'rule' };

let seq = 0;
const key = () => `aaaaaaaa-bbbb-4ccc-8ddd-${String(++seq).padStart(12, '0')}`;
/** 서버 행동 기록 한 행 (GET /api/v1/agent/experiences items 모양) */
const run = (activity, status, minutesAgo, extra = {}) => ({ actionKey: extra.actionKey ?? key(), activity, policy: extra.policy ?? 'RULE', source: extra.policy === 'AI' ? 'ai' : 'rule',
  status, failureCode: extra.failureCode ?? null, failureClass: extra.failureClass ?? null, recovery: null, decisionId: extra.decisionId ?? null, correlationId: null,
  goalKey: extra.goalKey ?? null, worldStateVersion: null, selectedAt: new Date(NOW - (minutesAgo + 3) * MIN).toISOString(),
  startedAt: new Date(NOW - (minutesAgo + 2) * MIN).toISOString(), finishedAt: extra.finishedAt ?? new Date(NOW - minutesAgo * MIN).toISOString(),
  rewards: extra.rewards ?? {}, otherCoins: extra.otherCoins ?? 0 });
const response = (items, playerId = ME) => ({ schema: EXPERIENCE_SCHEMA, playerId, observedAt: new Date(NOW).toISOString(), windowHours: 24, items,
  openActions: 0, cancelledActions: 0 });

function snapshotOf({ coins = 1500, fish = 0, residentialHomes = 0, version = 100, ledger = 40, playerId = ME, cooldowns = {} } = {}) {
  return { schema: 'world-state-v2', version, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger },
    identity: { playerId, nickname: '신일' }, presence: { online: true, stale: false, placeId: 'hangang' },
    economy: { coins, debt: { loans: 0, owed: 0 }, homes: residentialHomes, residentialHomes, ownedHomeIds: [] },
    content: { cooldowns, fishing: { owned: fish } }, goals: {}, runtime: {}, recentEvents: [] };
}
const PROPS = (price = 2000, status = 'AVAILABLE') => [{ parcelId: TARGET, name: '정원 주택', propertyClass: 'HOME', price, status, requirements: { blockers: [] } }];

/**
 * 가짜 격리 서버: 스냅샷 · 매물 · 경험(자기 계정 것만 · 끝난 행동만) · 판단 기록 · precheck · 판단 결과.
 * s.runs 에는 다른 시민 행 · 진행 중 행도 섞어 둘 수 있다 (서버 쿼리처럼 걸러서 돌려준다).
 */
function server({ playerId = ME, ...snap } = {}) {
  const s = { snap: { playerId, ...snap }, runs: [], props: PROPS(), experienceDown: false };
  const calls = [], decisions = [], results = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    const p = path.split('?')[0];
    if (method === 'GET' && p === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: snapshotOf(s.snap) };
    if (method === 'GET' && p === '/api/v1/properties') return { ok: true, status: 200, json: { items: s.props } };
    if (method === 'GET' && p === EXPERIENCE_PATH) {
      if (s.experienceDown) return { ok: false, status: 503, json: {} };
      const mine = s.runs.filter((r) => (r.playerId ?? playerId) === playerId && ['DONE', 'FAILED'].includes(r.status));
      return { ok: true, status: 200, json: response(mine.map(({ playerId: _p, ...r }) => r), playerId) };
    }
    if (method === 'POST' && p === '/api/v1/agent/decide') {
      decisions.push(body);
      const ai = body.shadow?.executedPolicy === 'AI';
      return { ok: true, status: 200, json: { id: decisions.length, executedPolicy: ai ? 'AI' : 'RULE' } };
    }
    if (method === 'POST' && p === '/api/v1/agent/actions/precheck') return { ok: true, status: 200, json: { verdict: 'READY', code: null, ledgerVersion: 40 } };
    const m = p.match(/^\/api\/v1\/agent\/decisions\/(\d+)\/result$/);
    if (m) { results.push({ id: Number(m[1]), ...body }); return { ok: true, status: 200, json: {} }; }
    if (method === 'GET' && p === '/api/v1/me/coin-transactions') return { ok: true, status: 200, json: { items: [] } };
    return { ok: true, status: 200, json: {} };
  };
  return { api, s, calls, decisions, results, experienceReads: () => calls.filter((c) => c.path === EXPERIENCE_PATH).length };
}

function fakeModel(answer) {
  const m = { model: 'qwen3:8b', calls: 0, up: true, probes: 0, seen: [],
    async probe() { m.probes++; if (!m.up) throw Object.assign(new Error('down'), { code: 'MODEL_UNAVAILABLE' }); return true; },
    async chat(messages) {
      m.calls++;
      m.seen.push(JSON.parse(messages[1].content.slice('input: '.length)));
      m.system = messages[0].content;
      if (!m.up) throw Object.assign(new Error('ECONNREFUSED'), { code: 'MODEL_UNAVAILABLE' });
      return typeof answer === 'function' ? answer(m.seen.at(-1)) : answer;
    } };
  return m;
}
const plan = (action, args, reason, cost = 0) => JSON.stringify({ schema: 'home-plan-v1', selectedAction: action, arguments: args, reasonSummary: reason,
  expectedCost: cost, expectedResult: '목표에 가까워진다', constraintsChecked: ['SHORTFALL_POSITIVE'] });
const honest = (v) => (v.availableActivities?.includes('fishing')
  ? plan('WORK', { activity: 'fishing' }, `목표 집까지 부족한 돈 ${v.shortfall}냥을 낚시로 번다`)
  : plan('REPORT_RESULT', { status: 'WAITING' }, '지금은 할 수 있는 일이 없다'));

function active(srv, client, { now = () => NOW, env = ENV } = {}) {
  let n = 0;
  return new ActiveController({ api: srv.api, card: SHINIL, config: shadowConfigOf(env), activeEnv: activeEnvOf({ env, base: LOCAL }), client, now,
    uuid: () => `22222222-3333-4444-8555-${String(++n).padStart(12, '0')}`, fencingToken: () => 7, isoNow: () => new Date(now()).toISOString() });
}
function shadow(srv, client, { now = () => NOW } = {}) {
  let n = 0;
  return new ShadowObserver({ api: srv.api, card: SHINIL, config: shadowConfigOf(SHADOW_ENV), client, now,
    uuid: () => `11111111-2222-4333-8444-${String(++n).padStart(12, '0')}` });
}
async function shadowOnce(obs, rule = { pick: 'fishing', why: '규칙 낚시', by: 'rule' }) {
  const returned = obs.observe(rule);
  const done = await obs.inflight;
  return { returned, done };
}

// ---------- 선택 ----------

test('관련 경험만: 후보 활동의 성공 · 실패 · 집 구매 · 재계획 원인은 넣고, 산책 · 쇼핑 같은 생활 활동은 빼다', () => {
  const items = normalizeExperiences(response([run('explore', 'DONE', 1), run('shopping', 'FAILED', 2, { failureCode: 'INSUFFICIENT_COIN' }),
    run('fishing', 'DONE', 3, { rewards: { FISH_COLLECTION_REWARD: 392 } }), run('fishing', 'FAILED', 4, { failureCode: 'FISH_ROD_WORN' }),
    run('ai_buy_home', 'FAILED', 5, { policy: 'AI', failureCode: 'PRICE_CHANGED' })]), { playerId: ME, now: NOW });
  const { experiences } = selectExperiences(items, { activities: ['fishing', 'sell'], now: NOW });
  assert.deepEqual(experiences.map((e) => `${e.activity}:${e.outcome}`), ['fishing:failure', 'buy_home:failure', 'fishing:success']);
  assert.equal(relevanceOf(items.find((e) => e.activity === 'explore'), { activities: ['fishing'] }), 0);
  // 지금 목표에서 나온 판단의 행동은 활동이 후보 밖이어도 관련 (goalKey)
  assert.equal(relevanceOf({ activity: 'farming', outcome: 'success', goalKey: 'long.home' }, { activities: ['fishing'] }), 3);
});

test('다른 시민 기록 제외: 응답 계정이 지금 계정과 다르면 통째로 버린다 (서버 쿼리도 자기 계정만)', async () => {
  assert.deepEqual(normalizeExperiences(response([run('fishing', 'DONE', 1)], OTHER), { playerId: ME, now: NOW }), []);
  const srv = server();
  srv.s.runs.push({ ...run('fishing', 'FAILED', 1, { failureCode: 'FISH_ROD_WORN' }), playerId: OTHER }, run('fishing', 'DONE', 2));
  const exp = await loadExperience(srv.api, { playerId: ME, activities: ['fishing'], now: NOW });
  assert.equal(exp.picked.length, 1);
  assert.equal(exp.picked[0].outcome, 'success', '다른 시민의 낚싯대 실패는 안 보이고 · 차단도 없다');
  assert.deepEqual(exp.blocked, []);
  // 응답의 playerId 가 다르면 (서버 오류 · 잘못된 세션) 경험 없이
  const wrong = { api: async () => ({ ok: true, status: 200, json: response([run('fishing', 'FAILED', 1, { failureCode: 'FISH_ROD_WORN' })], OTHER) }) };
  assert.deepEqual(await fetchExperiences(wrong.api, { playerId: ME, now: NOW }), { ok: false, items: [], openActions: null, scan: null });
});

test('한도: 최대 5건 · 24시간 · 900자 · 같은 actionKey 는 하나 · 같은 실패는 묶어서 times', () => {
  const dup = key();
  const many = [run('fishing', 'DONE', 1, { actionKey: dup }), run('fishing', 'DONE', 1, { actionKey: dup }),
    ...Array.from({ length: 8 }, (_, i) => run(i % 2 ? 'fishing' : 'sell', 'DONE', 10 + i, { rewards: { FISH_SALE: 100 + i } })),
    run('fishing', 'DONE', 25 * 60), run('fishing', 'FAILED', 30, { failureCode: 'FISH_ROD_WORN' }), run('fishing', 'FAILED', 40, { failureCode: 'FISH_ROD_WORN' })];
  const items = normalizeExperiences(response(many), { playerId: ME, now: NOW });
  assert.equal(items.filter((e) => e.actionKey === dup).length, 1, '같은 actionKey 는 한 번');
  assert.ok(items.every((e) => NOW - e.finishedAt <= EXPERIENCE_WINDOW_MS), '24시간 밖은 버림');
  const { experiences, chars } = selectExperiences(items, { activities: ['fishing', 'sell'], now: NOW });
  assert.equal(experiences.length, EXPERIENCE_MAX);
  assert.ok(chars <= EXPERIENCE_MAX_CHARS && chars === stableStringify(experiences).length);
  const rod = experiences.find((e) => e.failure === 'FISH_ROD_WORN');
  assert.equal(rod.times, 2, '같은 조건 실패 2번은 한 줄 · times 2');
  assert.equal(rod.minutesAgo, 30, '가장 새 실패 시각');
  const small = selectExperiences(items, { activities: ['fishing', 'sell'], now: NOW, maxChars: 260 });
  assert.ok(small.experiences.length < EXPERIENCE_MAX && small.chars <= 260, `크기 상한 ${small.chars}`);
  assert.equal(small.experiences[0].failure, 'FISH_ROD_WORN', '낮은 순위부터 빠진다');
});

test('끝나지 않은 행동: 진행 중(RUNNING) · 취소(CANCELLED) · 끝난 시각 없음은 경험이 아니다', () => {
  const items = normalizeExperiences(response([run('fishing', 'RUNNING', 1), run('fishing', 'CANCELLED', 2, { failureCode: 'PREEMPTED' }),
    { ...run('fishing', 'DONE', 3), finishedAt: null }, run('fishing', 'DONE', 4)]), { playerId: ME, now: NOW });
  assert.equal(items.length, 1);
  assert.equal(items[0].outcome, 'success');
  assert.deepEqual(blockedActivitiesOf(items, { now: NOW }), [], '취소는 실패가 아니라 막지 않는다');
});

test('최신 스냅샷이 우선: 경험에는 잔액 · 가격 · 소유가 없고, 입력의 보유금 · 집값 · 완료는 스냅샷 값만', () => {
  const items = normalizeExperiences(response([run('sell', 'DONE', 5, { rewards: { FISH_SALE: 1107 }, otherCoins: 5000 }),
    run('ai_buy_home', 'DONE', 30, { policy: 'AI', rewards: { PROPERTY_BUY: -2000 } })]), { playerId: ME, now: NOW });
  const { experiences } = selectExperiences(items, { activities: ['fishing', 'sell'], now: NOW });
  const input = buildPlannerInput({ snapshot: snapshotOf({ coins: 700, residentialHomes: 0 }), properties: PROPS(2600), card: SHINIL, targetHomeId: TARGET,
    activities: ['fishing', 'sell'], experiences, now: NOW });
  assert.equal(input.economy.coins, 700);
  assert.equal(input.targetHome.price, 2600);
  assert.equal(input.shortfall, 1900);
  assert.equal(input.economy.homesOwned, 0, '경험에 구매 성공이 있어도 지금 소유는 스냅샷 기준 (팔았거나 잃었으면 미완료)');
  assert.ok(input.availableActions.includes('WORK'), '목표 판단 계속');
  for (const e of modelViewOf(input).experiences) assert.deepEqual(Object.keys(e).sort(), ['activity', 'by', 'failure', 'minutesAgo', 'outcome', 'rewards', 'times']);
  assert.ok(!JSON.stringify(modelViewOf(input).experiences).includes('5000'), '행동 시간 안 다른 사유(otherCoins)는 보상으로 보이지 않는다');
});

test('판매 대금과 도감 보상 구분: 사유별 금액 그대로 (합치지 않음), 이유 검증은 그 숫자를 알려진 값으로 받는다', () => {
  const items = normalizeExperiences(response([run('fishing', 'DONE', 20, { rewards: { FISH_COLLECTION_REWARD: 392 } }),
    run('sell', 'DONE', 10, { rewards: { FISH_SALE: 1107 } })]), { playerId: ME, now: NOW });
  const { experiences } = selectExperiences(items, { activities: ['fishing', 'sell'], now: NOW });
  assert.deepEqual(experiences.map((e) => e.rewards), [{ FISH_SALE: 1107 }, { FISH_COLLECTION_REWARD: 392 }]);
  const input = buildPlannerInput({ snapshot: snapshotOf({ coins: 1500 }), properties: PROPS(2000), card: SHINIL, targetHomeId: TARGET,
    activities: ['fishing', 'sell'], experiences, now: NOW });
  const ok = validatePlan(plan('WORK', { activity: 'fishing' }, '최근 물고기 판매로 1107냥을 벌었고 목표 집까지 부족한 돈 500냥을 낚시로 번다'), input);
  assert.equal(ok.ok, true, ok.detail);
  const bad = validatePlan(plan('WORK', { activity: 'fishing' }, '최근 1499냥을 벌었고 목표 집까지 부족한 돈 500냥을 낚시로 번다'), input);
  assert.equal(bad.code, 'REASON_MISMATCH', '경험에 없는 합계(1107+392)는 지어낸 숫자');
});

test('모델 오류와 게임 행동 실패 구분: AI_UNAVAILABLE · 네트워크 · 돈 부족은 막지 않고, 장비 · 권한 실패만 막는다', () => {
  const items = normalizeExperiences(response([run('fishing', 'FAILED', 1, { failureCode: 'AI_UNAVAILABLE' }),
    run('sell', 'FAILED', 1, { failureCode: 'NETWORK' }), run('farming', 'FAILED', 1, { failureCode: 'INSUFFICIENT_COIN' }),
    run('minigame', 'FAILED', 1, { failureCode: 'CONTENT_LOCKED' })]), { playerId: ME, now: NOW });
  assert.deepEqual(blockedActivitiesOf(items, { now: NOW }).map((b) => `${b.activity}:${b.failureClass}`), ['minigame:CONTENT_LOCKED']);
  assert.equal(BLOCK_MS.AI_UNAVAILABLE, 0);
});

// ---------- 실패 반복 방지 · 조건 복구 ----------

test('같은 조건 반복 실패 차단: 낚싯대 실패(FISH_ROD_WORN) 뒤 30분은 낚시가 후보에 없다 → 입력 · 스키마 · 검증기 모두', () => {
  const items = normalizeExperiences(response([run('fishing', 'FAILED', 5, { policy: 'AI', failureCode: 'FISH_ROD_WORN' })]), { playerId: ME, now: NOW });
  const blocked = blockedActivitiesOf(items, { now: NOW });
  assert.deepEqual(blocked, [{ activity: 'fishing', code: 'FISH_ROD_WORN', failureClass: 'UNCLASSIFIED', until: new Date(NOW + 25 * MIN).toISOString() }]);
  const input = buildPlannerInput({ snapshot: snapshotOf({ coins: 1500 }), properties: PROPS(), card: SHINIL, targetHomeId: TARGET,
    activities: ['fishing'], actions: ['WORK'], blockedActivities: blocked, now: NOW });
  assert.deepEqual(input.availableActivities, []);
  assert.equal(input.fallback, 'NO_VALID_ACTION', '할 수 있는 일이 없으면 모델을 부르지 않고 규칙');
  const open = buildPlannerInput({ snapshot: snapshotOf({ coins: 1500 }), properties: PROPS(), card: SHINIL, targetHomeId: TARGET,
    activities: ['fishing'], actions: ['WORK'], now: NOW });
  assert.equal(validatePlan(plan('WORK', { activity: 'fishing' }, '목표 집까지 부족한 돈 500냥을 낚시로 번다'), { ...open, availableActivities: [] }).code, 'ACTIVITY_UNAVAILABLE');
});

test('조건 복구 · 기간 종료 뒤 다시 허용: 더 새 성공(규칙 낚시 포함)이면 즉시, 아니면 기간이 지나면', () => {
  const fail = run('fishing', 'FAILED', 20, { policy: 'AI', failureCode: 'FISH_ROD_WORN' });
  const fixed = run('fishing', 'DONE', 5, { policy: 'RULE' });
  assert.deepEqual(blockedActivitiesOf(normalizeExperiences(response([fail, fixed]), { playerId: ME, now: NOW }), { now: NOW }), [], '수리 뒤 규칙 낚시 성공 → 다시 열림');
  const only = normalizeExperiences(response([fail]), { playerId: ME, now: NOW });
  assert.equal(blockedActivitiesOf(only, { now: NOW }).length, 1);
  assert.equal(blockedActivitiesOf(only, { now: NOW + 11 * MIN }).length, 0, '30분 지나면 다시 후보');
  // 권한(잠김)은 6시간, 그 뒤 다시 열림 — 영구 차단 없음
  const locked = normalizeExperiences(response([run('minigame', 'FAILED', 10, { failureCode: 'CONTENT_LOCKED' })]), { playerId: ME, now: NOW });
  assert.equal(blockedActivitiesOf(locked, { now: NOW + 5 * 60 * MIN }).length, 1);
  assert.equal(blockedActivitiesOf(locked, { now: NOW + 6 * 60 * MIN }).length, 0);
});

test('ACTIVE: 서버에 낚싯대 실패가 있으면 그 판단은 모델을 부르지 않고 규칙 (NO_VALID_ACTION) · 기록에 차단 사실', async () => {
  const srv = server();
  srv.s.runs.push(run('fishing', 'FAILED', 3, { policy: 'AI', failureCode: 'FISH_ROD_WORN', decisionId: 1 }));
  const qwen = fakeModel(honest);
  const ctl = active(srv, qwen, { env: { ...ENV, AI_CITIZEN_ACTIVE_PLAN: 'one-action' } });
  const out = await ctl.choose(RULE);
  assert.equal(out, RULE);
  assert.equal(qwen.calls, 0);
  const d = srv.decisions[0].shadow;
  assert.equal(d.fallback.code, 'NO_VALID_ACTION');
  assert.deepEqual(d.experience.blocked, [{ activity: 'fishing', code: 'FISH_ROD_WORN', until: new Date(NOW + 27 * MIN).toISOString() }]);
  assert.ok(d.excluded.some((x) => x.id === 'activity:fishing' && x.reason === 'RECENT_FAILURE'));
});

// ---------- 경험이 실제 입력에 들어간다 ----------

test('Shadow: 판단마다 경험을 읽어 모델 입력 experiences 에 · 기록에는 보여 준 actionKey · AI/RULE 수만 (원문 없음)', async () => {
  const srv = server();
  const a = run('fishing', 'DONE', 12, { policy: 'RULE', rewards: { FISH_COLLECTION_REWARD: 50 } });
  srv.s.runs.push(a, run('explore', 'DONE', 2));
  const qwen = fakeModel(honest);
  const obs = shadow(srv, qwen);
  await shadowOnce(obs);
  assert.deepEqual(qwen.seen[0].experiences, [{ activity: 'fishing', by: 'RULE', outcome: 'success', failure: null, times: 1, minutesAgo: 12,
    rewards: { FISH_COLLECTION_REWARD: 50 } }]);
  assert.match(qwen.system, /experiences 는 이 시민이 최근에 실제로 한 일의 서버 결과다/);
  assert.match(qwen.system, /지금의 사실이 아니다/);
  assert.doesNotMatch(qwen.system, /다시 하지 마/);
  const e = srv.decisions[0].shadow.experience;
  assert.deepEqual({ ...e, actionKeys: undefined }, { v: 'ai-citizen-experience-v1', source: 'SERVER', provided: 1, ai: 0, rule: 1, whileDown: null, chars: e.chars,
    actionKeys: undefined, blocked: [],
    // 조회 통계: 이 가짜 서버(v2 초판 모양)는 stats 가 없어 서버 값은 null(기록 없음), 실행기가 센 값만
    windowHours: 24, serverFinished: null, serverReturned: 2, fetched: 2, relevant: 1, capped: null, limitReached: null });
  assert.deepEqual(e.actionKeys, [a.actionKey]);
  assert.ok(srv.calls.every((c) => SHADOW_ALLOWED_CALLS.includes(`${c.method} ${c.path.split("?")[0]}`)), 'Shadow 는 읽기 · 판단 기록만');
});

test('경험이 없으면 v4 와 같은 모델 입력 · v8 과 같은 프롬프트 글 (경험 칸 · 설명 줄 없음)', () => {
  const base = { snapshot: snapshotOf(), properties: PROPS(), card: SHINIL, targetHomeId: TARGET, now: NOW };
  const none = buildPlannerInput(base), empty = buildPlannerInput({ ...base, experiences: [] });
  assert.equal(stableStringify(modelViewOf(none)), stableStringify(modelViewOf(empty)));
  assert.ok(!('experiences' in modelViewOf(none)));
  assert.doesNotMatch(messagesOf(none)[0].content, /experiences/);
});

test('경험 서버를 못 읽으면 경험 없이 판단 (예전 동작) · 기록 source UNAVAILABLE · 차단 없음', async () => {
  const srv = server();
  srv.s.experienceDown = true;
  const qwen = fakeModel(honest);
  const ctl = active(srv, qwen);
  await ctl.choose(RULE);
  assert.equal(qwen.calls, 1);
  assert.ok(!('experiences' in qwen.seen[0]));
  assert.equal(srv.decisions[0].shadow.experience.source, 'UNAVAILABLE');
});

// ---------- Qwen 꺼짐 · 복구 ----------

test('Qwen 꺼짐 동안 규칙 결과 축적 → 복구 뒤 첫 판단이 최신 스냅샷과 끊긴 동안의 규칙 결과로 판단 (whileDown · resumed)', async () => {
  let t = NOW;
  const srv = server();
  srv.s.runs.push(run('fishing', 'DONE', 90, { policy: 'AI', rewards: { FISH_COLLECTION_REWARD: 30 } }));
  const qwen = fakeModel(honest);
  qwen.up = false;
  const link = new ModelLink({ client: qwen, deadlineMs: 1000, now: () => t, random: () => 0.5, probeMinMs: 60_000, probeMaxMs: 300_000 });
  const ctl = active(srv, link, { now: () => t });
  // 1) 첫 판단: 연결 실패 → 끊김, 규칙 행동
  assert.equal(await ctl.choose(RULE), RULE);
  assert.equal(link.state, LINK.DISCONNECTED);
  const decisionsAtDown = srv.decisions.length;
  // 2) 끊긴 동안: 판단마다 모델 · 스냅샷 · 경험 읽기 없이 규칙. 그동안 규칙 생활 결과는 서버 행동 기록에 쌓인다
  const readsAtDown = srv.experienceReads();
  for (let i = 0; i < 3; i++) {
    t += 10_000;
    assert.equal(await ctl.choose(RULE), RULE);
    srv.s.runs.push(run(i === 1 ? 'sell' : 'fishing', 'DONE', 0, { policy: 'RULE', finishedAt: new Date(t).toISOString(),
      rewards: i === 1 ? { FISH_SALE: 600 } : { FISH_COLLECTION_REWARD: 20 } }));
  }
  assert.equal(srv.experienceReads(), readsAtDown, '끊긴 동안 경험 읽기 없음');
  assert.equal(srv.decisions.length, decisionsAtDown, '끊긴 동안 판단 기록 없음 (첫 실패만)');
  // 3) 그 사이 잔액이 바뀜 (규칙 판매) — 복구 뒤 판단은 이 최신 값으로
  srv.s.snap.coins = 1900;
  srv.s.snap.version = 140;
  srv.s.snap.ledger = 70;
  t += 120_000;
  qwen.up = true;
  await ctl.choose(RULE);
  const seen = qwen.seen.at(-1);
  assert.equal(seen.coins, 1900, '최신 스냅샷');
  assert.equal(seen.shortfall, 100);
  assert.deepEqual(seen.experiences.filter((e) => e.by === 'RULE').map((e) => e.activity).sort(), ['fishing', 'fishing', 'sell'], '끊긴 동안 규칙 결과');
  const rec = srv.decisions.at(-1).shadow;
  assert.equal(rec.link.resumed, true);
  assert.equal(rec.experience.whileDown, 3, '보여 준 경험 중 끊긴 동안 끝난 것');
  assert.equal(rec.worldStateVersion, 140);
});

test('진행 중 행동을 중단하지 않음: 실행 중(pending)에는 판단 · 복구 확인 · 경험 읽기를 하지 않는다', async () => {
  const srv = server();
  const qwen = fakeModel(honest);
  const ctl = active(srv, qwen);
  const task = await ctl.choose(RULE);
  assert.equal(task.by, 'ai');
  const reads = srv.experienceReads(), probes = qwen.probes, calls = qwen.calls;
  assert.equal(await ctl.choose(RULE), RULE, '실행 중에는 규칙 그대로 (AI 할 일은 하나)');
  assert.deepEqual([srv.experienceReads(), qwen.probes, qwen.calls], [reads, probes, calls]);
});

test('오래된 응답 폐기: 모델이 답하는 사이 연결 세대가 바뀌면 그 답은 버리고 실행 · AI 기록 없음', async () => {
  const srv = server();
  let link;
  const slow = { model: 'qwen3:8b', async probe() { return true; },
    async chat() { link.cancel(); return plan('WORK', { activity: 'fishing' }, '목표 집까지 부족한 돈 500냥을 낚시로 번다'); } };
  link = new ModelLink({ client: slow, deadlineMs: 1000, now: () => NOW });
  const ctl = active(srv, link);
  assert.equal(await ctl.choose(RULE), RULE);
  assert.equal(srv.decisions.filter((d) => d.shadow?.executedPolicy === 'AI').length, 0);
  assert.equal(srv.calls.filter((c) => c.path === '/api/v1/agent/actions/precheck').length, 0);
});

test('목표 완료면 판단 종료: 사는 집이 있으면 경험 읽기 · 모델 호출 없음 (Shadow · ACTIVE)', async () => {
  const srv = server({ residentialHomes: 1 });
  srv.s.runs.push(run('fishing', 'FAILED', 1, { failureCode: 'FISH_ROD_WORN' }));
  const q1 = fakeModel(honest), q2 = fakeModel(honest);
  await shadowOnce(shadow(srv, q1));
  const ctl = active(srv, q2);
  await ctl.choose(RULE);
  assert.equal(q1.calls + q2.calls, 0);
  assert.equal(srv.experienceReads(), 0);
  assert.equal(ctl.finished.code, 'GOAL_DONE');
});

test('모드 유지: 연결 복구 · 경험 읽기는 OFF 를 켜지 않고, 운영 연결(relay) ACTIVE 는 그대로 OFF', async () => {
  for (const env of [{}, { AI_CITIZEN_MODE: 'OFF', AI_CITIZEN_PLAYER_ID: ME }, { ...ENV, AI_CITIZEN_MODEL_TRANSPORT: 'relay' },
    { ...ENV, AI_CITIZEN_ACTIVE_ENV: undefined }]) {
    assert.equal(aiCitizenFor({ env, api: async () => assert.fail('호출 없음'), card: SHINIL, base: LOCAL }), null, JSON.stringify(env));
  }
  const srv = server();
  const qwen = fakeModel(honest);
  const obs = shadow(srv, qwen);
  await shadowOnce(obs);
  assert.equal(obs.status.mode, 'SHADOW', 'Shadow 는 경험을 읽어도 Shadow');
  assert.ok(srv.decisions.every((d) => d.shadow.executedPolicy === 'RULE' && d.shadow.aiExecuted === false));
});

test('재시작 뒤 재조회: 새 실행기(메모리 비어 있음)도 서버에 남은 이전 결과를 경험으로 받는다', async () => {
  const srv = server();
  const qwen = fakeModel(honest);
  const first = active(srv, qwen);
  const task = await first.choose(RULE);
  // 실행 결과는 ActionTracker 가 서버 행동 기록으로 남긴다 (여기서는 그 행을 직접 넣는다)
  srv.s.runs.push(run('fishing', 'DONE', 0, { policy: 'AI', decisionId: task.decisionId, goalKey: 'long.home', rewards: { FISH_COLLECTION_REWARD: 40 },
    finishedAt: new Date(NOW).toISOString() }));
  const second = active(srv, qwen); // 재시작: runs 비어 있음
  assert.equal(second.runs.length, 0);
  await second.choose(RULE);
  assert.deepEqual(qwen.seen.at(-1).experiences, [{ activity: 'fishing', by: 'AI', outcome: 'success', failure: null, times: 1, minutesAgo: 0,
    rewards: { FISH_COLLECTION_REWARD: 40 } }]);
  assert.ok(!('recentResults' in qwen.seen.at(-1)), '실행된 결과는 서버 경험으로만 (메모리 결과와 두 번 보이지 않음)');
});

test('ACTIVE: 서버 경험을 읽으면 실행된 결과는 메모리 recentResults 에서 빼고, 실행 안 한 판단(precheck 거절)은 남긴다', async () => {
  const srv = server();
  const qwen = fakeModel(honest);
  const ctl = active(srv, qwen);
  ctl.runs.push({ decisionId: 9, executed: true, result: { action: 'WORK', activity: 'fishing', outcome: 'success', caught: 2, coinsDelta: 0, coinCauses: {} } },
    { decisionId: 10, executed: false, result: { action: 'WORK', activity: 'fishing', outcome: 'skipped', failure: 'STALE_WORLD_STATE', coinsDelta: 0, coinCauses: {} } });
  await ctl.choose(RULE);
  assert.deepEqual(qwen.seen[0].recentResults.map((r) => r.outcome), ['skipped']);
  srv.s.experienceDown = true;
  ctl.pending = null;
  await ctl.choose(RULE);
  assert.deepEqual(qwen.seen.at(-1).recentResults.map((r) => r.outcome).sort(), ['skipped', 'success'], '서버를 못 읽으면 예전처럼 전부');
});

test('experienceRecordOf: 끊김 시간이 없으면 whileDown null · 키는 5개까지 · 차단은 4개까지', () => {
  const picked = normalizeExperiences(response(Array.from({ length: 7 }, (_, i) => run('fishing', 'DONE', i))), { playerId: ME, now: NOW });
  const r = experienceRecordOf({ ok: true, picked, blocked: [], chars: 10, now: NOW });
  assert.equal(r.whileDown, null);
  assert.equal(r.actionKeys.length, 5);
  assert.equal(experienceRecordOf({ ok: true, picked, downMs: 2.5 * MIN, now: NOW }).whileDown, 3, '0 · 1 · 2분 전');
});

test('이유의 활동 이름이 고른 활동과 다르면 REASON_MISMATCH (낚시를 고르고 "농사") · 낚시 ↔ 물고기 팔기는 이어진 일이라 허용', () => {
  const input = buildPlannerInput({ snapshot: snapshotOf({ coins: 1500, fish: 3 }), properties: PROPS(2000), card: SHINIL, targetHomeId: TARGET,
    activities: ['fishing', 'sell', 'farming', 'minigame'], fishValue: 300, now: NOW });
  const v = (activity, reason) => validatePlan(plan('WORK', { activity }, reason), input);
  assert.equal(v('fishing', '목표 집까지 부족한 돈은 500냥이므로 농사를 통해 돈을 번다').code, 'REASON_MISMATCH');
  assert.equal(v('farming', '목표 집까지 부족한 돈 500냥을 낚시로 번다').code, 'REASON_MISMATCH');
  assert.equal(v('fishing', '목표 집까지 부족한 돈 500냥을 미니 게임으로 번다').code, 'REASON_MISMATCH');
  assert.equal(v('fishing', '목표 집까지 부족한 돈 500냥을 낚시로 번다').ok, true);
  assert.equal(v('fishing', '목표 집까지 부족한 돈 500냥을 낚시로 잡아 팔아 번다').ok, true, '낚시 → 팔기는 이어진 일');
  assert.equal(v('sell', '물고기를 팔아 목표 집까지 부족한 돈 500냥을 메운다').ok, true);
  assert.equal(v('minigame', '목표 집까지 부족한 돈 500냥을 미니게임으로 번다').ok, true);
  assert.doesNotMatch(messagesOf(input)[0].content, /fishing=낚시/, '경험이 없으면 v8 과 같은 글 (이름 짝 줄은 경험이 있을 때만)');
  const withExp = buildPlannerInput({ snapshot: snapshotOf({ coins: 1500 }), properties: PROPS(2000), card: SHINIL, targetHomeId: TARGET, now: NOW,
    experiences: [{ activity: 'fishing', by: 'RULE', outcome: 'success', failure: null, times: 1, minutesAgo: 3, rewards: {} }] });
  // v10: 활동 이름 목록을 통째로 주면 그대로 베껴 "농사, 낚시, 미니게임을 통해" · "농사를 통해" 라고 썼다 (세연 격리 · 문서 12절) → 목록 없이 고른 활동 하나만
  assert.match(messagesOf(withExp)[0].content, /arguments\.activity 로 고른 활동 하나의 한국어 이름만 쓰고, 고르지 않은 활동의 이름은 쓰지 않는다/);
  assert.doesNotMatch(messagesOf(withExp)[0].content, /fishing=낚시/, 'v10: 이름 짝 목록 없음');
  assert.match(messagesOf(input)[0].content, /낚시 · 물고기 팔기 · 농사 · 미니게임 · 보유금처럼 한국어로 쓴다/, 'v8 문장은 그대로');
});

test('끊긴 동안 결과 수는 끊긴 시각 기준: 복구 뒤 모델이 오래 답해도(17초) 그만큼 밀려 빠지지 않는다 (격리 실제 검증에서 발견)', () => {
  const picked = normalizeExperiences(response([run('fishing', 'DONE', 0, { finishedAt: new Date(NOW - 5_000).toISOString() }),
    run('sell', 'DONE', 0, { finishedAt: new Date(NOW - 3_000).toISOString() }), run('fishing', 'DONE', 30)]), { playerId: ME, now: NOW });
  const downSince = NOW - 7_000, recordAt = NOW + 17_000; // 7초 끊김 → 복구 확인 → 모델 응답 17초 뒤 기록
  assert.equal(experienceRecordOf({ ok: true, picked, downSince, downMs: 7_000, now: recordAt }).whileDown, 2);
  assert.equal(experienceRecordOf({ ok: true, picked, downMs: 7_000, now: recordAt }).whileDown, 0, '예전 계산(기록 시각 - 끊김 길이)은 0 으로 틀린다');
});

test('회귀 seyeon-reason-mismatch (세연 · 프롬프트 v10): v9 의 "농사" 이유는 여전히 REASON_MISMATCH (검증기 그대로) · v10 의 "낚시" 이유는 통과 · v10 프롬프트에는 이름 목록이 없다', async () => {
  const { readFileSync } = await import('node:fs');
  const fx = JSON.parse(readFileSync(new URL('../ai-citizen/experiments/regression/seyeon-reason-mismatch.json', import.meta.url), 'utf8'));
  for (const input of [fx.inputNameOnlyCard, fx.inputFullCard]) {
    assert.equal(input.experiences.length > 0, true, '경험이 있는 상태 (바뀐 줄이 붙는 경우)');
    const check = (o) => validatePlan(plan(o.selectedAction, { activity: o.activity }, o.reasonSummary), input);
    for (const o of fx.observedV9) assert.equal(check(o).code, 'REASON_MISMATCH', o.reasonSummary);
    for (const o of fx.observedV10) assert.equal(check(o).ok, true, o.reasonSummary);
    // 정상 한국어는 그대로 통과 · 다른 활동을 함께 쓰면 그대로 거절 (약하게 만들지 않음)
    assert.equal(check({ selectedAction: 'WORK', activity: 'fishing', reasonSummary: `목표 집까지 부족한 돈 ${input.shortfall}냥을 낚시로 번다` }).ok, true);
    assert.equal(check({ selectedAction: 'WORK', activity: 'fishing', reasonSummary: `목표 집까지 부족한 돈 ${input.shortfall}냥, 농사나 낚시로 번다` }).code, 'REASON_MISMATCH');
    const system = messagesOf(input)[0].content;
    assert.doesNotMatch(system, /farming=농사/);
    assert.match(system, /고르지 않은 활동의 이름은 쓰지 않는다/);
  }
  assert.equal(fx.inputNameOnlyCard.citizen.traits.summary ?? null, null, '이름만 카드: 성격 줄 없음 (예전 시험 스크립트 조건)');
  assert.ok(fx.inputFullCard.citizen.traits.summary, '전체 카드: 운영 실행기와 같은 성격 줄');
});
