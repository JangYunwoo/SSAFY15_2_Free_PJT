// AI 시민 로컬 Qwen 연결 · 끊김 · 복구 (docs/agents/ai-citizen-local-qwen-connection.md)
// node --test agents/test/ai-citizen-local-qwen-connection.test.mjs
// 실제 모델 · 네트워크 없이: 가짜 게임 서버 · 가짜 모델(지연 · 오류 주입) · 조절 가능한 시계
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
import { LINK, ModelLink, PROBE_MAX_MS, PROBE_MIN_MS } from '../ai-citizen/model-link.mjs';
import { MODEL_OPTIONS, PROMPT_VERSION, RELAY_PATH, RELAY_STATUS_PATH, askPlanner, plannerClient, relayCodeOf, relayPlannerClient } from '../ai-citizen/local-model.mjs';
import { ShadowObserver, activeEnvOf, modelLinkOf, resolveShadowMode, shadowConfigOf, shadowObserverFor } from '../ai-citizen/shadow.mjs';
import { buildPlannerInput } from '../ai-citizen/home-planner.mjs';
import { Life } from '../life.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { loadCards } from '../card.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHINIL = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const SHINIL_ID = '00000000-0000-0000-0000-0000000000a1';
const SEYEON_ID = '00000000-0000-0000-0000-0000000000c3';
const TARGET = 'DEMO-HOME';
const NOW = Date.parse('2026-11-11T09:00:00Z');
const RELAY_ENV = { AI_CITIZEN_MODE: 'SHADOW', AI_CITIZEN_PLAYER_ID: SHINIL_ID, AI_CITIZEN_TARGET_HOME_ID: TARGET, AI_CITIZEN_MODEL_TRANSPORT: 'relay' };
const RULE = { pick: 'fishing', why: '낚시 성향', by: 'rule' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 가짜 게임 서버 (쓰기 요청 · 상태 변화를 센다). 끊긴 동안 규칙 생활로 바뀌는 값(돈 · 위치 · 집 · version)을 바꿀 수 있다 */
function gameServer({ playerId = SHINIL_ID, coins = 1500 } = {}) {
  const s = { coins, placeId: 'hangang', homes: 0, version: 100, ledger: 40, price: 2000 };
  const calls = [], decisions = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    if (method === 'GET' && path === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: {
      schema: 'world-state-v2', version: s.version, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: s.ledger },
      identity: { playerId, nickname: '신일' }, presence: { online: true, stale: false, placeId: s.placeId },
      economy: { coins: s.coins, debt: { loans: 0, owed: 0 }, homes: s.homes, residentialHomes: s.homes }, content: { cooldowns: {} }, goals: {}, runtime: {}, recentEvents: [] } };
    if (method === 'GET' && path === '/api/v1/properties') return { ok: true, status: 200, json: { items: [
      { parcelId: TARGET, name: '정원 주택', propertyClass: 'HOME', price: s.price, status: 'AVAILABLE', requirements: { blockers: [] } }] } };
    if (method === 'POST' && path === '/api/v1/agent/decide') {
      decisions.push(body);
      const ai = body.shadow?.executedPolicy === 'AI';
      return { ok: true, status: 200, json: { id: decisions.length, pick: body.rulePick, by: ai ? 'ai' : 'rule', shadow: !!body.shadow, executedPolicy: ai ? 'AI' : 'RULE' } };
    }
    return { ok: true, status: 200, json: {} };
  };
  // 읽기 · 판단 기록 말고는 전부 쓰기 (AI 추천이 실행 경로로 가면 여기 잡힌다)
  const writes = () => calls.filter((c) => !(c.method === 'GET' || c.path === '/api/v1/agent/decide'));
  const reads = () => calls.filter((c) => c.method === 'GET').length;
  return { api, s, calls, decisions, writes, reads };
}

const planJson = (v) => JSON.stringify({ schema: 'home-plan-v1', selectedAction: 'WORK', arguments: { activity: 'fishing' },
  reasonSummary: `목표 집까지 부족한 돈 ${v.shortfall}냥을 낚시로 번다`, expectedCost: 0, expectedResult: '보유금이 늘어난다', constraintsChecked: ['SHORTFALL_POSITIVE'] });
const viewOf = (messages) => JSON.parse(messages[1].content.slice('input: '.length));

/**
 * 가짜 Qwen. up=false 면 연결 실패, delayMs 만큼 늦게 답한다. 입력(모델이 본 값)을 남겨 최신 상태 반영을 확인한다.
 * probe 는 up 이면 true.
 */
function fakeQwen({ up = true, delayMs = 0, fail = null } = {}) {
  const m = { model: 'qwen3:8b', up, delayMs, fail, calls: 0, probes: 0, seen: [], signals: [],
    async probe() { m.probes++; if (!m.up) throw Object.assign(new Error('ECONNREFUSED'), { code: 'MODEL_UNAVAILABLE' }); return true; },
    async chat(messages, { signal } = {}) {
      m.calls++;
      m.signals.push(signal ?? null);
      if (!m.up) throw Object.assign(new Error('ECONNREFUSED'), { code: 'MODEL_UNAVAILABLE' });
      if (m.fail) throw Object.assign(new Error(m.fail), { code: m.fail });
      const v = viewOf(messages);
      m.seen.push(v);
      if (m.delayMs) await sleep(m.delayMs);
      return planJson(v);
    } };
  return m;
}

function clock(start = NOW) { const c = { t: start, now: () => c.t, advance: (ms) => { c.t += ms; } }; return c; }

function linkOf(client, c, opts = {}) {
  const logs = [];
  const link = new ModelLink({ client, transport: 'relay', deadlineMs: opts.deadlineMs ?? 200, now: c.now, random: () => 0.5, log: (m) => logs.push(m), ...opts });
  return { link, logs };
}

function observer(server, link, c, { env = RELAY_ENV } = {}) {
  let n = 0;
  const logs = [];
  const obs = new ShadowObserver({ api: server.api, card: SHINIL, config: shadowConfigOf(env), client: link, now: c.now, log: (m) => logs.push(m),
    uuid: () => `33333333-4444-4555-8666-${String(++n).padStart(12, '0')}` });
  return { obs, logs };
}

async function observeOnce(obs, rule = RULE) {
  const returned = obs.observe(rule);
  await obs.inflight;
  return returned;
}

// ---------- 모드 (OFF · SHADOW · ACTIVE) 와 연결 상태는 따로 ----------

test('OFF 에서는 모델 호출 없음 — 연결이 복구돼도 OFF 는 SHADOW/ACTIVE 로 바뀌지 않는다', async () => {
  for (const env of [{}, { ...RELAY_ENV, AI_CITIZEN_MODE: 'OFF' }, { ...RELAY_ENV, AI_CITIZEN_MODE: '' }]) {
    assert.equal(shadowObserverFor({ env, api: async () => assert.fail('API 호출 없음'), card: SHINIL }), null);
    assert.equal(aiCitizenFor({ env, api: async () => assert.fail('API 호출 없음'), card: SHINIL }), null);
  }
  // 이미 만든 관찰자라도 설정이 OFF 면 연결 복구(probe 성공 · 모델 응답)가 모드를 켜지 않는다
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ up: false });
  const { link } = linkOf(qwen, c);
  const { obs } = observer(server, link, c, { env: { ...RELAY_ENV, AI_CITIZEN_MODE: 'OFF' } });
  link.down('MODEL_UNAVAILABLE');
  qwen.up = true;
  c.advance(PROBE_MAX_MS + 1);
  assert.equal(await link.check(), true, '연결은 복구 확인 중');
  assert.equal(obs.observe(RULE), RULE);
  assert.equal(obs.inflight, null);
  assert.equal(obs.status.mode, 'OFF');
  assert.equal(qwen.calls, 0);
  assert.deepEqual(server.calls, []);
});

test('SHADOW: AI 추천만 기록 (실행 정책 RULE · AI 실행 0 · 쓰기 요청 0) · 모델 · 프롬프트 버전 · 연결 상태 기록', async () => {
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen();
  const { link } = linkOf(qwen, c);
  const { obs } = observer(server, link, c);
  assert.equal(await observeOnce(obs), RULE, '규칙 선택 그대로');
  const r = server.decisions[0].shadow;
  assert.equal(r.ai.valid, true);
  assert.equal(r.ai.action, 'WORK');
  assert.equal(r.executedPolicy, 'RULE');
  assert.equal(r.aiExecuted, false);
  assert.equal(r.model, 'qwen3:8b');
  assert.equal(r.promptVersion, PROMPT_VERSION);
  assert.deepEqual(r.link, { transport: 'RELAY', state: LINK.AVAILABLE, resumed: false, downMs: null, skippedWhileDown: null, failureCode: null, staleDiscarded: 0 });
  assert.equal(server.decisions[0].rulePick, 'work');
  assert.deepEqual(server.writes(), []);
  assert.ok(!JSON.stringify(server.decisions).includes('input: '), '프롬프트 원문 저장 없음');
});

test('SHADOW: 규칙 행동은 AI 응답을 기다리지 않는다 (느린 모델이어도 observe 는 바로 규칙을 돌려준다)', async () => {
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ delayMs: 80 });
  const { link } = linkOf(qwen, c, { deadlineMs: 1000 });
  const { obs } = observer(server, link, c);
  const t0 = performance.now();
  assert.equal(obs.observe(RULE), RULE);
  assert.ok(performance.now() - t0 < 20, '바로 돌려줌');
  assert.equal(server.decisions.length, 0, '아직 기록 전');
  await obs.inflight;
  assert.equal(server.decisions.length, 1);
});

// ---------- 끊김 ----------

test('연결 실패: 규칙 행동 유지 · 첫 실패 한 번만 기록 (모델 연결 실패 코드, 게임 행동 실패와 따로)', async () => {
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ up: false });
  const { link, logs } = linkOf(qwen, c);
  const { obs } = observer(server, link, c);
  assert.equal(await observeOnce(obs), RULE);
  assert.equal(link.state, LINK.DISCONNECTED);
  const r = server.decisions[0].shadow;
  assert.equal(r.ai.code, 'MODEL_UNAVAILABLE');
  assert.deepEqual(r.fallback, { used: true, code: 'MODEL_UNAVAILABLE' });
  assert.equal(r.link.failureCode, 'MODEL_UNAVAILABLE');
  assert.equal(r.link.state, LINK.DISCONNECTED);
  assert.equal(qwen.calls, 1, '연결 실패는 같은 판단에서 다시 묻지 않는다');
  assert.equal(logs.filter((l) => l.includes('연결 끊김')).length, 1);
  assert.deepEqual(server.writes(), []);
});

test('반복 실패 시 요청 폭주 방지: 끊긴 동안 판단은 읽기 · 모델 호출 없이 건너뛰고, 복구 확인은 백오프 간격에만', async () => {
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ up: false });
  const { link, logs } = linkOf(qwen, c);
  const { obs, logs: obsLogs } = observer(server, link, c);
  await observeOnce(obs);
  const readsAfterFirst = server.reads();
  for (let i = 0; i < 50; i++) { assert.equal(obs.observe(RULE), RULE); assert.equal(obs.inflight, null); c.advance(1000); }
  assert.equal(qwen.calls, 1, '모델 호출 1번뿐');
  assert.equal(qwen.probes, 0, '백오프 전에는 복구 확인도 없음');
  assert.equal(server.reads(), readsAfterFirst, '끊긴 동안 스냅샷 · 매물 읽기 없음');
  assert.equal(server.decisions.length, 1);
  assert.equal(link.snapshot().skippedWhileDown, 50);
  // 백오프: 60초 → 실패마다 두 배 → 5분 상한 (서버 AgentAiGate 와 같은 범위)
  c.advance(PROBE_MIN_MS);
  await observeOnce(obs);
  assert.equal(qwen.probes, 1);
  assert.equal(link.nextProbeAt - c.now(), 2 * PROBE_MIN_MS);
  for (let i = 0; i < 6; i++) { c.advance(PROBE_MAX_MS); await observeOnce(obs); }
  assert.equal(link.nextProbeAt - c.now(), PROBE_MAX_MS, '상한 5분');
  assert.equal(qwen.calls, 1, '복구 확인은 질문을 보내지 않는다');
  assert.equal(logs.filter((l) => l.includes('연결 끊김')).length, 1, '같은 끊김 로그를 되풀이하지 않는다');
  assert.equal(obsLogs.filter((l) => l.includes('Shadow:')).length, 1, '판단 로그도 첫 실패 한 번');
});

test('모델 오류(MODEL_ERROR)는 3번 연속일 때만 끊김 · 동시 호출은 MODEL_BUSY (쌓이지 않음)', async () => {
  const c = clock();
  const qwen = fakeQwen({ fail: 'MODEL_ERROR' });
  const { link } = linkOf(qwen, c);
  for (let i = 0; i < 2; i++) await assert.rejects(link.chat([], {}), { code: 'MODEL_ERROR' });
  assert.equal(link.state, LINK.AVAILABLE);
  await assert.rejects(link.chat([], {}), { code: 'MODEL_ERROR' });
  assert.equal(link.state, LINK.DISCONNECTED);

  const slow = fakeQwen({ delayMs: 50 });
  const { link: l2 } = linkOf({ model: 'qwen3:8b', chat: async () => { await sleep(50); return '{}'; } }, c, { deadlineMs: 1000 });
  const first = l2.chat([], {});
  await assert.rejects(l2.chat([], {}), { code: 'MODEL_BUSY' });
  assert.equal(await first, '{}');
  assert.equal(l2.state, LINK.AVAILABLE, 'BUSY 는 연결 상태를 바꾸지 않는다');
  assert.equal(slow.calls, 0);
});

test('시간 제한 · 취소: 늦은 모델은 deadline 에 끊고 취소 신호를 보낸다 · 늦게 도착한 답은 쓰지 않고 센다', async () => {
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ delayMs: 120 });
  const { link } = linkOf(qwen, c, { deadlineMs: 30 });
  const { obs } = observer(server, link, c);
  const t0 = performance.now();
  await observeOnce(obs);
  assert.ok(performance.now() - t0 < 110, '시간 제한 안에 실패 처리');
  assert.equal(server.decisions[0].shadow.ai.code, 'MODEL_TIMEOUT');
  assert.equal(server.decisions[0].shadow.ai.valid, false);
  assert.equal(qwen.signals[0].aborted, true, '모델 호출에 취소 신호');
  assert.equal(link.state, LINK.DISCONNECTED);
  await sleep(150); // 늦은 답 도착
  assert.equal(link.stats.stale, 1, '늦은 답 1개 폐기');
  assert.equal(server.decisions.length, 1, '늦은 답으로 기록 · 판단을 새로 만들지 않는다');
  assert.deepEqual(server.writes(), []);
});

test('늦게 도착한 과거 응답 폐기: 판단 중 계정이 바뀌면(모드 OFF) 그 답은 기록하지 않는다', async () => {
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ delayMs: 40 });
  const { link } = linkOf(qwen, c, { deadlineMs: 1000 });
  const { obs, logs } = observer(server, link, c);
  obs.observe(RULE);
  await sleep(10);
  obs.identify(SEYEON_ID); // 다른 시민 → OFF → 나가 있던 판단 취소
  await obs.inflight;
  assert.equal(server.decisions.length, 0);
  assert.equal(obs.status.mode, 'OFF');
  assert.ok(logs.some((l) => l.includes('오래된 판단 버림')));
});

// ---------- 복구 ----------

test('복구: 최신 스냅샷 · 매물로 새 입력 — Qwen 꺼진 동안 바뀐 잔액 · 위치 · 집값 · version 반영, 복구 사실 기록', async () => {
  const c = clock();
  const server = gameServer({ coins: 1500 });
  const qwen = fakeQwen({ up: false });
  const { link, logs } = linkOf(qwen, c);
  const { obs } = observer(server, link, c);
  await observeOnce(obs);                     // 끊김 (v100, 1500)
  for (let i = 0; i < 3; i++) obs.observe(RULE); // 건너뜀 3
  // 끊긴 동안 규칙 생활: 낚시 · 판매로 돈 · 위치 · version 이 바뀌고 집값도 바뀜
  Object.assign(server.s, { coins: 1820, placeId: 'market', version: 131, ledger: 52, price: 2100 });
  qwen.up = true;
  c.advance(PROBE_MIN_MS);
  await observeOnce(obs);
  assert.equal(link.state, LINK.AVAILABLE);
  assert.equal(qwen.calls, 2);
  const seen = qwen.seen.at(-1);
  assert.equal(seen.coins, 1820, '모델이 본 보유금 = 최신');
  assert.equal(seen.shortfall, 2100 - 1820, '최신 집값으로 다시 계산한 부족액');
  const r = server.decisions.at(-1).shadow;
  assert.equal(r.worldStateVersion, 131);
  assert.equal(r.ledgerVersion, 52);
  assert.equal(r.coins, 1820);
  assert.equal(r.link.resumed, true, '복구 뒤 첫 판단');
  assert.equal(r.link.skippedWhileDown, 3);
  assert.equal(r.link.downMs, PROBE_MIN_MS);
  assert.ok(logs.some((l) => l.includes('복구 확인 중')));
  assert.ok(logs.some((l) => l.includes('연결 복구')));
  // 그다음 판단은 평소대로 (resumed 는 한 번만)
  await observeOnce(obs);
  assert.equal(server.decisions.at(-1).shadow.link.resumed, false);
});

test('복구 시 진행 중 행동을 중단하지 않음: 모델이 돌아와도 행동 도중에는 아무 호출 없이, 끝난 뒤 다음 판단 경계에서 재개', async () => {
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ up: false });
  const { link } = linkOf(qwen, c);
  const { obs } = observer(server, link, c);
  const GRID = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
  const CARD = loadCards(join(ROOT, 'cards'))[0];
  const tracker = new ActionTracker({ api: server.api, uuid: (() => { let n = 0; return () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`; })() });
  const life = new Life({ wander: new Wanderer(GRID, CARD, { rng: () => 0.5 }), card: CARD, api: server.api, tracker, sleep: async () => {}, now: c.now });
  life.shadow = obs;
  life.startJitterMs = 0;
  life.choose = async () => ({ ...RULE, decisionId: null });
  const done = [];
  let duringCalls = null;
  life.perform = async (task) => {
    if (done.length === 1) {
      // 두 번째 규칙 행동 도중 Qwen 이 돌아오고 백오프도 지남 → 행동 도중에는 아무 일도 없어야 한다
      qwen.up = true;
      c.advance(PROBE_MIN_MS + 1);
      const before = { calls: qwen.calls, probes: qwen.probes, decisions: server.decisions.length };
      await sleep(30);
      duringCalls = { calls: qwen.calls - before.calls, probes: qwen.probes - before.probes, decisions: server.decisions.length - before.decisions };
    }
    done.push(task.kind);
    return { ok: true, summary: `${task.kind} 끝`, count: 1 };
  };
  await life.next(); await obs.inflight;   // 1: 연결 실패 기록
  await life.next(); await obs.inflight;   // 2: 끊김 (건너뜀) · 행동 도중 복구
  assert.deepEqual(duringCalls, { calls: 0, probes: 0, decisions: 0 }, '행동 도중 모델 · 확인 호출 없음');
  assert.deepEqual(done, ['fishing', 'fishing'], '규칙 행동 둘 다 끝까지');
  await life.next(); await obs.inflight;   // 3: 다음 판단 경계 → 복구 확인 → 최신 상태로 재개
  assert.equal(qwen.probes, 1);
  assert.equal(server.decisions.at(-1).shadow.link.resumed, true);
  assert.deepEqual(done, ['fishing', 'fishing', 'fishing']);
  await tracker.flush();
  const statuses = server.calls.filter((x) => x.path === '/api/v1/agent/actions').map((x) => x.body.status);
  assert.ok(!statuses.includes('CANCELLED'), '취소된 행동 없음');
});

test('목표 완료 후 불필요한 판단 방지: 끊긴 동안 집을 샀으면 복구 뒤 모델을 부르지 않는다', async () => {
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ up: false });
  const { link } = linkOf(qwen, c);
  const { obs, logs } = observer(server, link, c);
  await observeOnce(obs);
  server.s.homes = 1;          // 끊긴 동안 소유권이 생김 (서버 사실)
  qwen.up = true;
  c.advance(PROBE_MIN_MS);
  for (let i = 0; i < 3; i++) await observeOnce(obs);
  assert.equal(qwen.calls, 1, '복구 뒤 모델 호출 0');
  assert.equal(server.decisions.length, 1, '목표 완료 뒤 판단 기록 없음');
  assert.equal(logs.filter((l) => l.includes('목표 완료')).length, 1, '로그 한 번');
});

// ---------- 대상 · 운영 ACTIVE 차단 ----------

test('운영 연결(relay): SHADOW 는 명시한 추가 시민(세연 · 진우)도 대상 (세 시민 운영 준비) · ACTIVE 는 기본 시민 한 명만 · 목록 밖은 OFF', () => {
  const env = { ...RELAY_ENV, AI_CITIZEN_CITIZENS: `${SEYEON_ID}=HOME-B` };
  const config = shadowConfigOf(env);
  assert.equal(resolveShadowMode({ ...config, playerId: SHINIL_ID }).mode, 'SHADOW');
  assert.equal(resolveShadowMode({ ...config, playerId: SEYEON_ID }).mode, 'SHADOW', '세 시민 운영 준비 (서버 relay.player-ids 가 따로 허락해야 열림)');
  assert.deepEqual(resolveShadowMode({ ...config, playerId: '00000000-0000-0000-0000-0000000000ff' }), { mode: 'OFF', code: 'NOT_TARGET_CITIZEN' });
  const prodActive = { ...config, requested: 'ACTIVE', activeEnv: { ok: true, code: 'ACTIVE_ENV_PROD_ONE_ACTION' } };
  assert.equal(resolveShadowMode({ ...prodActive, playerId: SHINIL_ID }).mode, 'ACTIVE');
  assert.deepEqual(resolveShadowMode({ ...prodActive, playerId: SEYEON_ID }), { mode: 'OFF', code: 'NOT_TARGET_CITIZEN' }, 'ACTIVE 는 추가 시민에게 자동으로 열리지 않음');
  // 기존 direct(격리 로컬)는 8단계처럼 추가 시민도 대상 (회귀)
  assert.equal(resolveShadowMode({ ...config, transport: 'direct', playerId: SEYEON_ID }).mode, 'SHADOW');
  assert.deepEqual(resolveShadowMode({ ...config, transport: 'tunnel' }), { mode: 'OFF', code: 'UNKNOWN_TRANSPORT' });
});

test('운영 ACTIVE 차단 유지: relay 연결 + ACTIVE 는 격리 로컬 환경 표시가 있어도 OFF', () => {
  const env = { ...RELAY_ENV, AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_ACTIVE_ENV: 'isolated-local', AI_CITIZEN_ACTIVE_PLAN: 'home-purchase' };
  const activeEnv = activeEnvOf({ env, base: 'http://127.0.0.1:18080' });
  assert.equal(activeEnv.ok, true);
  assert.deepEqual(resolveShadowMode({ ...shadowConfigOf(env), activeEnv, playerId: SHINIL_ID }), { mode: 'OFF', code: 'ACTIVE_RELAY_FORBIDDEN' });
  const logs = [];
  assert.equal(aiCitizenFor({ env, api: async () => assert.fail('API 호출 없음'), card: SHINIL, base: 'http://127.0.0.1:18080', log: (m) => logs.push(m) }), null);
  assert.ok(logs.some((l) => l.includes('ACTIVE_RELAY_FORBIDDEN')));
  // 운영 주소면 direct 라도 기존처럼 OFF
  const prod = { ...env, AI_CITIZEN_MODEL_TRANSPORT: 'direct' };
  assert.equal(aiCitizenFor({ env: prod, api: async () => ({}), card: SHINIL, base: 'https://k15b206.p.ssafy.io' }), null);
});

test('규칙 행동과 AI 행동 중복 방지 (격리 ACTIVE): 시간 초과 뒤 늦게 온 답은 실행 · 기록 · precheck 로 이어지지 않는다', async () => {
  const env = { AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_PLAYER_ID: SHINIL_ID, AI_CITIZEN_TARGET_HOME_ID: TARGET, AI_CITIZEN_ACTIVE_ENV: 'isolated-local',
    AI_CITIZEN_ACTIVE_PLAN: 'home-purchase' };
  const c = clock();
  const server = gameServer();
  const qwen = fakeQwen({ delayMs: 120 });
  const { link } = linkOf(qwen, c, { deadlineMs: 30 });
  const ctl = new ActiveController({ api: server.api, card: SHINIL, config: shadowConfigOf(env), activeEnv: activeEnvOf({ env, base: 'http://127.0.0.1:18080' }),
    client: link, now: c.now, fencingToken: () => 7 });
  const out = await ctl.choose(RULE);
  assert.equal(out, RULE, '규칙 행동');
  await sleep(150); // 늦은 답 도착
  assert.equal(link.stats.stale, 1);
  assert.equal(server.decisions.filter((d) => d.shadow?.executedPolicy === 'AI').length, 0, 'AI 실행 판단 0');
  assert.equal(server.calls.filter((x) => x.path === '/api/v1/agent/actions/precheck').length, 0, 'precheck 0');
  assert.equal(ctl.pending, null);
  // 끊긴 동안 다음 판단: 스냅샷 · 모델 없이 규칙 (실패로 세지 않음)
  const reads = server.reads();
  assert.equal(await ctl.choose(RULE), RULE);
  assert.equal(server.reads(), reads);
  assert.equal(ctl.stats.linkSkipped, 1);
  assert.equal(qwen.calls, 1);
});

// ---------- 연결 클라이언트 (relay) · 인증 ----------

test('relay 클라이언트: 게임 서버 Planner 연결만 부르고 (모델 · 프롬프트 버전 · JSON Schema), 비밀 · 옵션은 보내지 않는다', async () => {
  const sent = [];
  const client = relayPlannerClient({ api: async (method, path, body) => { sent.push({ method, path, body }); return path === RELAY_STATUS_PATH
    ? { ok: true, status: 200, json: { relayOnline: true, gateMode: 'AI', model: 'qwen3:8b' } }
    : { ok: true, status: 200, json: { content: '{"a":1}<|im_end|>', model: 'qwen3:8b', latencyMs: 900 } }; } });
  assert.equal(await client.probe(), true);
  const schema = { type: 'object', properties: {} };
  assert.equal(await client.chat([{ role: 'system', content: 's' }, { role: 'user', content: 'u' }], { schema }), '{"a":1}');
  assert.deepEqual(sent.map((s) => `${s.method} ${s.path}`), [`GET ${RELAY_STATUS_PATH}`, `POST ${RELAY_PATH}`]);
  assert.deepEqual(Object.keys(sent[1].body).sort(), ['format', 'messages', 'model', 'promptVersion']);
  assert.equal(sent[1].body.model, 'qwen3:8b');
  assert.equal(sent[1].body.promptVersion, PROMPT_VERSION);
  assert.equal(sent[1].body.format, schema);
  assert.equal(client.options, MODEL_OPTIONS);
  assert.deepEqual(MODEL_OPTIONS, { temperature: 0, seed: 42, num_predict: 400 });
  assert.equal(client.think, false);
});

test('인증 누락 · 오류 처리: 401 · 403 → MODEL_AUTH(끊김), 네트워크 → MODEL_UNAVAILABLE, 관문 건너뜀 → MODEL_BUSY(연결 유지), 서버 시간 초과 → MODEL_TIMEOUT', async () => {
  assert.equal(relayCodeOf({ ok: false, status: 401, json: { code: 'UNAUTHORIZED' } }), 'MODEL_AUTH');
  assert.equal(relayCodeOf({ ok: false, status: 403, json: { code: 'AI_CITIZEN_NOT_TARGET' } }), 'MODEL_AUTH');
  assert.equal(relayCodeOf({ ok: false, status: 503, json: { code: 'AI_CITIZEN_RELAY_OFF' } }), 'MODEL_UNAVAILABLE');
  assert.equal(relayCodeOf({ ok: false, status: 503, json: { code: 'MODEL_UNAVAILABLE' } }), 'MODEL_UNAVAILABLE');
  assert.equal(relayCodeOf({ ok: false, status: 503, json: { code: 'MODEL_TIMEOUT' } }), 'MODEL_TIMEOUT');
  assert.equal(relayCodeOf({ ok: false, status: 503, json: { code: 'MODEL_SKIPPED' } }), 'MODEL_BUSY');
  assert.equal(relayCodeOf({ ok: false, status: 503, json: { code: 'MODEL_ERROR' } }), 'MODEL_ERROR');
  assert.equal(relayCodeOf(null), 'MODEL_UNAVAILABLE');
  const c = clock();
  const auth = relayPlannerClient({ api: async () => ({ ok: false, status: 401, json: { code: 'UNAUTHORIZED' } }) });
  const { link } = linkOf(auth, c);
  await assert.rejects(link.chat([], {}), { code: 'MODEL_AUTH' });
  assert.equal(link.state, LINK.DISCONNECTED);
  const net = relayPlannerClient({ api: async () => { throw new Error('ECONNRESET'); } });
  await assert.rejects(net.chat([], {}), { code: 'MODEL_UNAVAILABLE' });
  await assert.rejects(net.probe(), { code: 'MODEL_UNAVAILABLE' });
  const busy = relayPlannerClient({ api: async () => ({ ok: false, status: 503, json: { code: 'MODEL_SKIPPED' } }) });
  const { link: l2 } = linkOf(busy, c);
  await assert.rejects(l2.chat([], {}), { code: 'MODEL_BUSY' });
  assert.equal(l2.state, LINK.AVAILABLE);
  // 릴레이 PC 없음 · 관문 RULE → 복구 확인 실패
  const offline = relayPlannerClient({ api: async () => ({ ok: true, status: 200, json: { relayOnline: false, gateMode: 'AI' } }) });
  assert.equal(await offline.probe(), false);
  const gated = relayPlannerClient({ api: async () => ({ ok: true, status: 200, json: { relayOnline: true, gateMode: 'RULE' } }) });
  assert.equal(await gated.probe(), false);
});

test('연결 설정이 없거나 틀리면 안전하게 규칙: relay 인데 api 없음 · direct 인데 원격 주소 → 관찰자 없음', () => {
  const logs = [];
  assert.equal(shadowObserverFor({ env: RELAY_ENV, api: null, card: SHINIL, log: (m) => logs.push(m) }), null);
  assert.ok(logs.some((l) => l.includes('Shadow 끔')));
  assert.equal(shadowObserverFor({ env: { ...RELAY_ENV, AI_CITIZEN_MODEL_TRANSPORT: 'direct', AI_CITIZEN_OLLAMA_BASE: 'https://gpu.example.com' }, api: async () => ({}), card: SHINIL }), null);
  assert.equal(shadowObserverFor({ env: { ...RELAY_ENV, AI_CITIZEN_PLAYER_ID: '' }, api: async () => ({}), card: SHINIL }), null, '대상 UUID 없음');
});

test('설정 기본값: transport direct · 복구 확인 60초 → 5분 · 환경변수로 조절', () => {
  const d = shadowConfigOf({});
  assert.equal(d.transport, 'direct');
  assert.equal(d.probeMinMs, PROBE_MIN_MS);
  assert.equal(d.probeMaxMs, PROBE_MAX_MS);
  const e = shadowConfigOf({ AI_CITIZEN_MODEL_TRANSPORT: 'RELAY', AI_CITIZEN_PROBE_MIN_MS: '5000', AI_CITIZEN_PROBE_MAX_MS: '20000', AI_CITIZEN_TIMEOUT_MS: '25000' });
  assert.equal(e.transport, 'relay');
  const link = modelLinkOf(e, { api: async () => ({}) });
  assert.equal(link.probeMinMs, 5000);
  assert.equal(link.probeMaxMs, 20000);
  assert.equal(link.deadlineMs, 25000);
  assert.equal(link.transport, 'relay');
});

// ---------- 기존 로컬(direct) 호출 회귀 ----------

test('direct(로컬 Ollama) 회귀: 같은 /api/chat 본문(qwen3:8b · JSON Schema · think false · temperature 0 · seed 42) · 취소 신호 전달 · probe 는 /api/tags', async () => {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    seen.push({ url, init });
    if (url.endsWith('/api/tags')) return { ok: true, json: async () => ({ models: [{ name: 'qwen3:8b' }] }) };
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => resolve({ ok: true, json: async () => ({ message: { content: '{}' } }) }), 100);
      init.signal?.addEventListener('abort', () => { clearTimeout(t); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); }, { once: true });
    });
  };
  const client = plannerClient({ fetchImpl });
  assert.equal(await client.probe({}), true);
  const ctl = new AbortController();
  const p = client.chat([{ role: 'system', content: 's' }], { schema: { type: 'object' }, signal: ctl.signal });
  setTimeout(() => ctl.abort(), 10);
  await assert.rejects(p, { code: 'MODEL_TIMEOUT' }, '취소되면 기다리지 않는다');
  const body = JSON.parse(seen.at(-1).init.body);
  assert.deepEqual({ model: body.model, think: body.think, options: body.options, format: body.format, stream: body.stream },
    { model: 'qwen3:8b', think: false, options: MODEL_OPTIONS, format: { type: 'object' }, stream: false });
  assert.throws(() => plannerClient({ base: 'http://10.0.0.5:11434' }), /로컬 모델만/);
});

test('askPlanner 회귀: 링크 없는 클라이언트의 구조 오류는 기존처럼 1번 더 묻는다 · 링크의 연결 실패는 다시 묻지 않는다', async () => {
  const snapshot = { schema: 'world-state-v2', version: 1, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: 1 },
    identity: { playerId: SHINIL_ID }, presence: { online: true, stale: false, placeId: 'hangang' }, economy: { coins: 1500, debt: { loans: 0, owed: 0 }, homes: 0 }, content: { cooldowns: {} } };
  const input = buildPlannerInput({ snapshot, properties: [{ parcelId: TARGET, name: '집', propertyClass: 'HOME', price: 2000, status: 'AVAILABLE', requirements: { blockers: [] } }],
    card: SHINIL, targetHomeId: TARGET, now: NOW });
  let n = 0;
  const plain = { model: 'm', chat: async () => { n++; return 'not json'; } };
  const a = await askPlanner(input, plain);
  assert.equal(a.modelCalls, 2);
  const c = clock();
  const { link } = linkOf(fakeQwen({ up: false }), c);
  const b = await askPlanner(input, link);
  assert.equal(b.modelCalls, 1);
  assert.equal(b.verdict.code, 'MODEL_UNAVAILABLE');
  assert.equal(n, 2);
});
