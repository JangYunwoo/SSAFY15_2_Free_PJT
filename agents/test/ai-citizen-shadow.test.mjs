// AI 시민 자율계획 프로토타입 3단계: Shadow Mode (docs/agents/ai-citizen-shadow-mode.md)
// node --test agents/test/ai-citizen-shadow.test.mjs
// 실제 모델 · 게임 서버 없이: 가짜 게임 API(호출 · 상태 변화 집계) + 가짜 모델 클라이언트
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLACEHOLDER, buildPlannerInput } from '../ai-citizen/home-planner.mjs';
import { PROMPT_VERSION, messagesOf, plannerClient } from '../ai-citizen/local-model.mjs';
import {
  SHADOW_ALLOWED_CALLS, ShadowObserver, compareOnce, decideBodyOf, readOnlyApi, resolveShadowMode, shadowConfigOf, shadowObserverFor, toolOfRule,
} from '../ai-citizen/shadow.mjs';
import { Life } from '../life.mjs';
import { ActionTracker } from '../telemetry.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { loadCards } from '../card.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KANG = JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json'), 'utf8'));
const KANG_ID = '00000000-0000-0000-0000-0000000000a1';
const OTHER_ID = '00000000-0000-0000-0000-0000000000b2';
const TARGET = 'DEMO-HOME';
const NOW = Date.parse('2026-11-11T03:00:00Z');
const CORR = '11111111-2222-4333-8444-555555555555';
const SHADOW_ENV = { AI_CITIZEN_MODE: 'SHADOW', AI_CITIZEN_PLAYER_ID: KANG_ID, AI_CITIZEN_TARGET_HOME_ID: TARGET };

const home = (id, price, extra = {}) => ({ parcelId: id, name: extra.name ?? `데모 주택 ${id}`, propertyClass: 'OFFICETEL', price,
  status: extra.status ?? 'AVAILABLE', requirements: { blockers: extra.blockers ?? [] } });

/** 가짜 게임 서버: 모든 요청을 적고, 쓰기 요청이면 상태를 바꾼다 (Shadow 관찰자가 상태를 바꾸면 여기서 드러난다) */
function gameServer({ playerId = KANG_ID, coins = 1500, version = 100, ledger = 40, props = [home(TARGET, 2000)], cooldowns = {}, decideOk = true } = {}) {
  const state = { coins, placeId: 'hangang', homes: [], loans: 0, activity: null, actionKeys: [], dedupeKeys: [], idemKeys: [] };
  const calls = [];
  const decisions = [];
  let snapshotVersion = version, ledgerVersion = ledger, properties = props;
  const api = async (method, path, body, opts = {}) => {
    calls.push({ method, path, body, idem: !!opts?.idem });
    if (opts?.key) state.idemKeys.push(opts.key);
    if (method === 'GET' && path === '/api/v1/agent/world-snapshot') {
      return { ok: true, status: 200, json: {
        schema: 'world-state-v2', version: snapshotVersion, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger: ledgerVersion },
        identity: { playerId, nickname: '강신일' }, presence: { online: true, stale: false, placeId: state.placeId },
        economy: { coins: state.coins, debt: { loans: state.loans, owed: 0 }, homes: state.homes.length }, content: { cooldowns },
        goals: {}, runtime: {}, recentEvents: [] } };
    }
    if (method === 'GET' && path === '/api/v1/properties') return { ok: true, status: 200, json: { items: properties } };
    if (method === 'POST' && path === '/api/v1/agent/decide') {
      decisions.push(body);
      return decideOk ? { ok: true, status: 200, json: { id: decisions.length, pick: body.rulePick, by: 'rule', shadow: !!body.shadow } } : { ok: false, status: 400, json: { code: 'INVALID_REQUEST' } };
    }
    // 이하: 쓰기 (실행) — Shadow 관찰자는 절대 오면 안 된다
    if (path === '/api/v1/agent/actions') { state.actionKeys.push(body.actionKey); if (body.dedupeKey) state.dedupeKeys.push(body.dedupeKey); return { ok: true, status: 200, json: {} }; }
    if (path.includes('/purchase')) { state.homes.push(path); state.coins -= 2000; return { ok: true, status: 200, json: {} }; }
    if (path.startsWith('/api/v1/loans')) { state.loans++; return { ok: true, status: 200, json: {} }; }
    if (path.startsWith('/api/v1/fishing') || path.startsWith('/api/v1/farm') || path.startsWith('/api/v1/minigame')) { state.activity = path; state.coins += 100; return { ok: true, status: 200, json: {} }; }
    if (path.startsWith('/api/v1/agent/move') || path.includes('/places/')) { state.placeId = path; return { ok: true, status: 200, json: {} }; }
    return { ok: true, status: 200, json: {} };
  };
  const writes = () => calls.filter((c) => !(c.method === 'GET' || c.path === '/api/v1/agent/decide'));
  return { api, calls, decisions, state, writes, setVersion: (v, l = ledgerVersion) => { snapshotVersion = v; ledgerVersion = l; },
    setProps: (p) => { properties = p; } };
}

/** 가짜 모델: 정해 둔 답(또는 오류)을 내고 몇 번 불렸는지 센다 */
function fakeModel(answer) {
  const client = { model: 'qwen3:8b', calls: 0, async chat() {
    client.calls++;
    if (typeof answer === 'function') return answer(client.calls);
    if (answer instanceof Error) throw answer;
    return typeof answer === 'string' ? answer : JSON.stringify(answer);
  } };
  return client;
}

const plan = (selectedAction, args, extra = {}) => ({ schema: 'home-plan-v1', selectedAction, arguments: args, reasonSummary: extra.reason ?? '목표 집까지 500냥이 부족해 벌려고 한다',
  expectedCost: extra.cost ?? 0, expectedResult: '보유금이 늘어난다', constraintsChecked: ['SHORTFALL_POSITIVE'], ...(extra.more ?? {}) });

const RULE_WORK = { pick: 'fishing', why: 'fishing 성향 72/100을 반영했다', by: 'rule' };

function observer(server, client, { env = SHADOW_ENV, places = [] } = {}) {
  const config = shadowConfigOf(env);
  let n = 0;
  return new ShadowObserver({ api: server.api, card: KANG, config, client, now: () => NOW, places,
    uuid: () => `11111111-2222-4333-8444-${String(++n).padStart(12, '0')}` });
}

/** 관찰 한 번 + 뒤에서 도는 판단이 끝날 때까지 */
async function observeOnce(obs, rule = RULE_WORK) {
  const returned = obs.observe(rule);
  const done = await obs.inflight;
  return { returned, done };
}

function inputFor({ coins = 1500, version = 100, ledger = 40, props = [home(TARGET, 2000)], lastCheck = null, places = [], cooldowns = {} } = {}) {
  const snapshot = { schema: 'world-state-v2', version, observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger },
    identity: { playerId: KANG_ID, nickname: '강신일' }, presence: { online: true, stale: false, placeId: 'hangang' },
    economy: { coins, debt: { loans: 0, owed: 0 }, homes: 0 }, content: { cooldowns } };
  return buildPlannerInput({ snapshot, properties: props, card: KANG, targetHomeId: TARGET, places, lastCheck, now: NOW });
}

/** 주석을 뺀 코드 · import 목록 (실행 분리 구조 검사용) */
const codeOf = (file) => readFileSync(join(ROOT, 'ai-citizen', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  .replace(/'[^'\n]*'|`[^`]*`/g, "''");
const importsOf = (file) => [...readFileSync(join(ROOT, 'ai-citizen', file), 'utf8').matchAll(/^import [^;]+? from '([^']+)'/gm)].map((m) => m[1]);

// ---------- 1. OFF ----------

test('1. OFF (기본값): 관찰자를 만들지 않아 AI 를 부르지 않고, 규칙 선택이 그대로 실행된다', async () => {
  assert.equal(shadowConfigOf({}).requested, 'OFF', '기본값은 OFF');
  for (const env of [{}, { AI_CITIZEN_MODE: 'OFF', AI_CITIZEN_PLAYER_ID: KANG_ID }, { AI_CITIZEN_MODE: 'off' }]) {
    assert.equal(shadowObserverFor({ env, api: async () => assert.fail('API 호출 없음'), card: KANG }), null);
  }
  const server = gameServer();
  const model = fakeModel(plan('WORK', { activity: 'farming' }));
  const obs = observer(server, model, { env: { AI_CITIZEN_MODE: 'OFF', AI_CITIZEN_PLAYER_ID: KANG_ID } });
  const returned = obs.observe(RULE_WORK);
  assert.equal(returned, RULE_WORK);
  assert.equal(obs.inflight, null);
  assert.equal(model.calls, 0);
  assert.equal(server.calls.length, 0);
});

// ---------- 2 · 3. 다른 선택 · 같은 선택 ----------

test('2. SHADOW 에서 규칙(낚시)과 AI(농사)가 다르면 둘 다 기록되고, 반환은 규칙 · AI 행동은 실행되지 않는다', async () => {
  const server = gameServer();
  const model = fakeModel(plan('WORK', { activity: 'farming' }));
  const obs = observer(server, model);
  const before = structuredClone(server.state);
  const { returned, done } = await observeOnce(obs);
  assert.equal(returned, RULE_WORK, '반환값은 넘겨받은 규칙 선택 그대로(같은 객체)');
  assert.equal(model.calls, 1);
  assert.equal(server.decisions.length, 1);
  const body = server.decisions[0];
  assert.equal(body.rulePick, 'work');
  assert.equal(body.importance, 'low', '서버 AI 도 부르지 않는다');
  const r = body.shadow;
  assert.deepEqual(r.rule.arguments, { activity: 'fishing' });
  assert.equal(r.rule.action, 'WORK');
  assert.deepEqual([r.ai.action, r.ai.arguments, r.ai.valid, r.ai.allowed], ['WORK', { activity: 'farming' }, true, true]);
  assert.equal(r.sameAction, true, '행동 종류는 같고');
  assert.equal(r.sameChoice, false, '인자(활동)는 다르다 — 숨기지 않고 기록');
  assert.equal(r.executedPolicy, 'RULE');
  assert.equal(r.aiExecuted, false);
  assert.equal(done.record.correlationId, r.correlationId);
  assert.deepEqual(server.writes(), [], '게임 쓰기 API 호출 0');
  assert.deepEqual(server.state, before, '게임 상태 변화 0');
});

test('2-1. 규칙(낚시)과 AI(구매)처럼 행동 종류가 달라도 반환은 규칙 · 기록에 sameAction=false', async () => {
  const server = gameServer({ coins: 2500 });
  const model = fakeModel(plan('BUY_PROPERTY', { propertyId: TARGET }, { cost: 2000, reason: '돈이 충분해 목표 집을 산다' }));
  const obs = observer(server, model);
  const { returned } = await observeOnce(obs);
  assert.equal(returned.pick, 'fishing');
  const r = server.decisions[0].shadow;
  assert.equal(r.rule.action, 'WORK');
  assert.equal(r.ai.action, 'BUY_PROPERTY');
  assert.equal(r.ai.valid, true);
  assert.equal(r.sameAction, false);
});

test('3. 규칙과 AI 가 같은 행동이면 그대로 기록되고, 실제 행동은 (Life 실행기에서) 한 번만 실행된다', async () => {
  const server = gameServer();
  const model = fakeModel(plan('WORK', { activity: 'fishing' }, { reason: '목표 집까지 500냥이 부족해 낚시로 번다' }));
  const obs = observer(server, model);
  const { life, executed, tracker } = lifeWith(server, obs, { pick: 'fishing', why: '규칙', by: 'rule' });
  await life.next();
  await obs.inflight;
  await tracker.flush();
  assert.deepEqual(executed, ['fishing'], '실행기는 규칙 행동 하나만 한 번 실행');
  const r = server.decisions[0].shadow;
  assert.equal(r.sameAction, true);
  assert.equal(r.sameChoice, true);
  // 실제 행동 기록(agent_action_runs)은 규칙 행동 하나뿐이고, 판단 기록과 같은 correlationId 로 이어진다
  const runs = server.calls.filter((c) => c.path === '/api/v1/agent/actions');
  assert.deepEqual([...new Set(runs.map((c) => c.body.actionKey))].length, 1, '행동 키 하나');
  assert.ok(runs.every((c) => c.body.activity === 'fishing' && c.body.correlationId === r.correlationId));
});

// ---------- 4 · 5 · 6. 추천 종류별 실행 0 ----------

for (const [n, title, answer, serverOpts, places] of [
  [4, 'BUY_PROPERTY', plan('BUY_PROPERTY', { propertyId: TARGET }, { cost: 2000, reason: '돈이 충분해 산다' }), { coins: 2500 }, []],
  [5, 'MOVE_TO', plan('MOVE_TO', { placeId: 'farmisland' }, { reason: '농장섬으로 간다' }), {}, [{ placeId: 'farmisland', name: '농장섬' }]],
  [6, 'WORK', plan('WORK', { activity: 'minigame' }), {}, []],
]) {
  test(`${n}. AI 가 ${title} 를 추천해도 구매 · 이동 · 보상 · 활동 API 호출 0, 돈 · 위치 · 소유 · 대출 · 활동 상태 변화 0, 규칙만 반환`, async () => {
    const server = gameServer(serverOpts);
    const obs = observer(server, fakeModel(answer), { places });
    const before = structuredClone(server.state);
    const { returned } = await observeOnce(obs);
    assert.equal(returned, RULE_WORK);
    assert.equal(server.decisions[0].shadow.ai.action, title);
    assert.equal(server.decisions[0].shadow.ai.valid, true, '검증은 통과한 유효한 추천이어도');
    assert.deepEqual(server.writes(), []);
    assert.deepEqual(server.state, before);
    assert.ok(server.calls.every((c) => SHADOW_ALLOWED_CALLS.includes(`${c.method} ${c.path.split("?")[0]}`)), '관찰자는 읽기 2개 + 판단 기록만');
  });
}

test('4-1. 실행 분리 구조: 관찰자의 API 는 쓰기 요청을 던진다 (구매 · 이동 · 일 · 대출 · 행동 기록)', async () => {
  const api = readOnlyApi(async () => assert.fail('밖으로 나가면 안 됨'));
  for (const [m, p] of [['POST', '/api/v1/property-parcels/DEMO-HOME/purchase'], ['POST', '/api/v1/loans/mortgage'], ['POST', '/api/v1/agent/actions'],
    ['POST', '/api/v1/agent/actions/precheck'], ['POST', '/api/v1/fishing/cast'], ['PUT', '/api/v1/agent/goals'], ['GET', '/api/v1/me']]) {
    await assert.rejects(api(m, p, {}), { code: 'SHADOW_WRITE_BLOCKED' });
  }
  for (const file of ['shadow.mjs', 'local-model.mjs']) {
    const imports = importsOf(file);
    assert.ok(imports.every((m) => ['node:crypto', './home-planner.mjs', './local-model.mjs', './model-link.mjs', './experience.mjs', './activity-trial.mjs'].includes(m)), `${file} imports: ${imports}`);
  }
  // The additional contract is also pure input/prompt construction, with no execution or game API imports.
  assert.deepEqual(importsOf('activity-trial.mjs'), ['./home-planner.mjs']);
  // 경험 활용: 경험 선택기는 실패 분류 표 · 입력 정렬만 가져온다 (실행기 · 행동 기록 · 게임 API 없음)
  assert.deepEqual(importsOf('experience.mjs').sort(), ['../core/failures.mjs', './home-planner.mjs']);
  {
  }
  // 로컬 Qwen 연결: 연결 관리자는 순수 백오프 계산만 가져온다 (실행기 · 게임 API 없음)
  assert.deepEqual(importsOf('model-link.mjs'), ['../core/rate-gate.mjs']);
});

// ---------- 7 ~ 10. 실패 → 규칙 유지 ----------

for (const [n, title, answer, code] of [
  [7, '잘못된 JSON', '{"schema": "home-plan-v1", "selectedAction": ', 'NOT_JSON'],
  [8, 'JSON Schema 위반', { schema: 'home-plan-v1', selectedAction: 'WORK', arguments: { activity: 'fishing' } }, 'MISSING_FIELD'],
  [9, '타임아웃', Object.assign(new Error('timeout'), { code: 'MODEL_TIMEOUT' }), 'MODEL_TIMEOUT'],
  [10, 'Ollama 미실행', Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'MODEL_ERROR' }), 'MODEL_ERROR'],
]) {
  test(`${n}. AI ${title} → 규칙 행동 정상 유지 · 실패 사유(${code}) · 폴백 기록`, async () => {
    const server = gameServer();
    const model = fakeModel(answer);
    const obs = observer(server, model);
    const { returned } = await observeOnce(obs);
    assert.equal(returned, RULE_WORK);
    const r = server.decisions[0].shadow;
    assert.equal(r.ai.valid, false);
    assert.equal(r.ai.code, code);
    assert.deepEqual(r.fallback, { used: true, code });
    assert.equal(r.executedPolicy, 'RULE');
    // 로컬 Qwen 연결: 타임아웃은 연결 끊김으로 보고 같은 판단에서 다시 묻지 않는다 (긴 타임아웃을 두 번 기다리지 않음)
    assert.equal(model.calls, code === 'MODEL_TIMEOUT' ? 1 : 2, '구조 오류 · 모델 오류는 2단계와 같이 1번만 더, 타임아웃은 다시 묻지 않는다');
    assert.deepEqual(server.writes(), []);
  });
}

test('9-1. AI 가 느려도 생활 루프는 기다리지 않는다: observe 는 곧바로 규칙을 돌려주고 다음 관찰은 건너뛴다', async () => {
  const server = gameServer();
  let release;
  const slow = { model: 'qwen3:8b', calls: 0, chat() { slow.calls++; return new Promise((resolve) => { release = () => resolve(JSON.stringify(plan('WORK', { activity: 'farming' }))); }); } };
  const obs = observer(server, slow);
  const t0 = performance.now();
  assert.equal(obs.observe(RULE_WORK), RULE_WORK);
  assert.ok(performance.now() - t0 < 50, '규칙 반환은 모델을 기다리지 않는다');
  const second = { pick: 'farming', why: '규칙', by: 'rule' };
  assert.equal(obs.observe(second), second, '앞 판단이 도는 중이어도 규칙은 그대로');
  assert.equal(obs.stats.skipped, 1, '줄을 쌓지 않고 건너뜀');
  while (!release) await new Promise((r) => setImmediate(r));
  release();
  await obs.inflight;
  assert.equal(server.decisions.length, 1);
});

test('9-2. 실제 Ollama 클라이언트의 시간 제한: 응답이 없으면 MODEL_TIMEOUT 으로 끝난다 (로컬 주소만)', async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const client = plannerClient({ timeoutMs: 20, fetchImpl: hang });
  assert.equal(client.model, 'qwen3:8b');
  assert.equal(client.format, 'schema');
  assert.equal(client.think, false);
  assert.deepEqual({ ...client.options }, { temperature: 0, seed: 42, num_predict: 400 });
  const { record, returned } = await compareOnce({ input: inputFor(), rule: RULE_WORK, client, correlationId: CORR });
  assert.equal(returned, RULE_WORK);
  assert.equal(record.ai.code, 'MODEL_TIMEOUT');
  assert.throws(() => plannerClient({ base: 'https://abc.proxy.runpod.net' }), /로컬 모델만/);
  assert.equal(shadowObserverFor({ env: { ...SHADOW_ENV, AI_CITIZEN_OLLAMA_BASE: 'https://abc.proxy.runpod.net' }, api: async () => ({}), card: KANG }), null,
    '원격 모델 주소면 관찰자를 만들지 않는다 (RunPod 금지)');
});

test('10-1. 기록 요청이 실패하거나 스냅샷을 못 읽어도 관찰자는 조용히 끝나고 규칙은 그대로다', async () => {
  const server = gameServer({ decideOk: false });
  const obs = observer(server, fakeModel(plan('WORK', { activity: 'farming' })));
  const { returned } = await observeOnce(obs);
  assert.equal(returned, RULE_WORK);
  const broken = new ShadowObserver({ api: async () => null, card: KANG, config: shadowConfigOf(SHADOW_ENV), client: fakeModel('{}') });
  assert.equal(broken.observe(RULE_WORK), RULE_WORK);
  assert.equal(await broken.inflight, null);
  assert.equal(broken.stats.failed, 1);
});

// ---------- 11 · 12. 위험한 구매 추천 거절 ----------

test('11. 후보에 없는 propertyId 추천 → 거절 · 구매 호출 0', async () => {
  const server = gameServer({ coins: 2500 });
  const obs = observer(server, fakeModel(plan('BUY_PROPERTY', { propertyId: 'HACK-999' }, { cost: 300 })));
  await observeOnce(obs);
  const r = server.decisions[0].shadow;
  assert.equal(r.ai.valid, false);
  assert.equal(r.ai.code, 'UNKNOWN_PROPERTY');
  assert.deepEqual(r.ai.arguments, { propertyId: 'HACK-999' }, '무엇을 추천했는지는 구조화된 칸으로 남긴다');
  assert.equal(r.ai.targetChange, true);
  assert.deepEqual(server.writes(), []);
});

test('12. 돈 부족 구매 추천 → 거절 · 구매 호출 0', async () => {
  const server = gameServer({ coins: 1500 });
  const obs = observer(server, fakeModel(plan('BUY_PROPERTY', { propertyId: TARGET }, { cost: 2000 })));
  await observeOnce(obs);
  const r = server.decisions[0].shadow;
  assert.equal(r.ai.valid, false);
  assert.equal(r.ai.code, 'INSUFFICIENT_FUNDS');
  assert.ok(r.excluded.some((x) => x.id === 'tool:buy_property' && x.reason === 'NO_AFFORDABLE_HOME'));
  assert.ok(r.excluded.some((x) => x.id === `home:${TARGET}` && x.reason === 'INSUFFICIENT_FUNDS'));
  assert.deepEqual(server.writes(), []);
  assert.equal(server.state.homes.length, 0);
});

// ---------- 13 · 14. 상태 확인 반복 ----------

test('13. 같은 worldStateVersion 에서 상태 확인을 다시 추천하면 거절 (반복 실행 없음)', async () => {
  const server = gameServer();
  const obs = observer(server, fakeModel(plan('CHECK_WORLD_STATE', {}, { reason: '상태를 다시 본다' })));
  await observeOnce(obs);
  assert.equal(server.decisions[0].shadow.ai.valid, true, '처음 본 version 이면 확인 추천 가능');
  await observeOnce(obs);
  const second = server.decisions[1].shadow;
  assert.equal(second.ai.valid, false);
  assert.equal(second.ai.code, 'CHECK_REPEATED');
  assert.ok(second.excluded.some((x) => x.id === 'tool:check_world_state' && x.reason === 'CHECK_REPEATED'));
  const snapshots = server.calls.filter((c) => c.path === '/api/v1/agent/world-snapshot').length;
  assert.equal(snapshots, 2, '관찰 한 번에 스냅샷 한 번 — AI 추천이 확인을 더 부르지 않는다');
});

test('14. worldStateVersion 이 바뀌면 최신 상태 확인 추천이 다시 가능하다', async () => {
  const server = gameServer();
  const obs = observer(server, fakeModel(plan('CHECK_WORLD_STATE', {}, { reason: '가격이 바뀌어 다시 본다' })));
  await observeOnce(obs);
  server.setVersion(101, 41);
  await observeOnce(obs);
  const r = server.decisions[1].shadow;
  assert.equal(r.ai.valid, true);
  assert.equal(r.worldStateVersion, 101);
  assert.equal(r.ledgerVersion, 41);
});

// ---------- 15 · 16. 대상 · ACTIVE ----------

test('15. 강신일 외 시민: 첫 스냅샷에서 계정이 다르면 AI 를 부르지 않고 스스로 꺼진다 (기존 규칙만)', async () => {
  const server = gameServer({ playerId: OTHER_ID });
  const model = fakeModel(plan('WORK', { activity: 'farming' }));
  const obs = observer(server, model);
  assert.equal(obs.observe(RULE_WORK), RULE_WORK);
  await obs.inflight;
  assert.equal(model.calls, 0);
  assert.equal(server.decisions.length, 0);
  assert.equal(obs.enabled, false);
  assert.equal(obs.status.code, 'NOT_TARGET_CITIZEN');
  const calls = server.calls.length;
  obs.observe(RULE_WORK);
  assert.equal(obs.inflight, null, '꺼진 뒤에는 스냅샷도 다시 읽지 않는다');
  assert.equal(server.calls.length, calls);
  // 닉네임이 같아도 계정 UUID 가 다르면 열리지 않는다
  assert.equal(resolveShadowMode({ requested: 'SHADOW', allowedPlayerId: KANG_ID, playerId: OTHER_ID }).mode, 'OFF');
  assert.equal(resolveShadowMode({ requested: 'SHADOW', allowedPlayerId: '강신일', playerId: '강신일' }).code, 'NO_TARGET_CITIZEN', '닉네임으로는 열지 않는다');
  assert.equal(resolveShadowMode({ requested: 'SHADOW', allowedPlayerId: null }).mode, 'OFF', '대상 계정이 없으면 OFF');
  assert.equal(resolveShadowMode({ requested: 'SHADOW', allowedPlayerId: KANG_ID, playerId: KANG_ID.toUpperCase() }).mode, 'SHADOW');
});

test('15-1. 로그인 계정 id 로 미리 확인: 강신일이 아니면 곧바로 꺼져 Shadow 요청 0회 (3B 관찰 수정)', async () => {
  const server = gameServer({ playerId: OTHER_ID });
  const model = fakeModel(plan('WORK', { activity: 'farming' }));
  const obs = observer(server, model);
  assert.equal(obs.identify(OTHER_ID), false);
  assert.equal(obs.status.code, 'NOT_TARGET_CITIZEN');
  assert.equal(obs.observe(RULE_WORK), RULE_WORK);
  assert.equal(obs.inflight, null);
  await new Promise((r) => setImmediate(r));
  assert.equal(server.calls.length, 0, '스냅샷도 읽지 않는다');
  assert.equal(model.calls, 0);
  assert.equal(server.decisions.length, 0);
});

test('15-2. 로그인 계정 id 가 강신일이면 켜진 채 관찰하고, id 를 모르면(null) 첫 스냅샷에서 확인한다', async () => {
  const server = gameServer();
  const model = fakeModel(plan('WORK', { activity: 'fishing' }));
  const obs = observer(server, model);
  assert.equal(obs.identify(null), true, 'id 모름 → 그대로 (PENDING_IDENTITY)');
  assert.equal(obs.status.code, 'PENDING_IDENTITY');
  assert.equal(obs.identify(KANG_ID.toUpperCase()), true);
  assert.equal(obs.status.code, 'TARGET_CITIZEN');
  assert.equal(obs.observe(RULE_WORK), RULE_WORK);
  await obs.inflight;
  assert.equal(model.calls, 1);
  assert.equal(server.decisions.length, 1);
});

test('15-3. 실행기: 로그인 직후 identify 결과가 false 면 관찰자를 버린다 (다른 시민은 Shadow 없음)', () => {
  const src = readFileSync(join(ROOT, 'runner.mjs'), 'utf8');
  const login = src.slice(src.indexOf('async login()'), src.indexOf('async loggedIn()'));
  assert.match(login, /this\.life\.shadow && !this\.life\.shadow\.identify\(r\.json\?\.player\?\.id \?\? null\)\) this\.life\.shadow = null/);
  assert.ok(login.indexOf('identify(') > login.lastIndexOf("'/api/v1/auth/login'"), '로그인 응답을 받은 뒤 확인한다');
});

test('15-4. 이유에 {shortfall} 자리표시가 남으면 한 번 다시 묻고, 숫자로 고친 답만 기록한다 · 두 번 다 그러면 폴백 (3B 관찰)', async () => {
  const server = gameServer();
  const model = fakeModel((n) => JSON.stringify(plan('WORK', { activity: 'fishing' }, { reason: n === 1 ? '목표 집까지 {shortfall}냥이 부족해 낚시로 번다' : '목표 집까지 500냥이 부족해 낚시로 번다' })));
  const obs = observer(server, model);
  const { returned } = await observeOnce(obs);
  assert.equal(returned, RULE_WORK);
  const r = server.decisions[0].shadow;
  assert.equal(model.calls, 2);
  assert.equal(r.ai.valid, true);
  assert.equal(r.ai.retries, 1);
  assert.equal(r.ai.reasonSummary, '목표 집까지 500냥이 부족해 낚시로 번다');

  const server2 = gameServer();
  const stuck = fakeModel(JSON.stringify(plan('WORK', { activity: 'fishing' }, { reason: '목표 집까지 {shortfall}냥이 부족해 낚시로 번다' })));
  await observeOnce(observer(server2, stuck));
  const r2 = server2.decisions[0].shadow;
  assert.equal(r2.ai.valid, false);
  assert.equal(r2.ai.code, 'REASON_PLACEHOLDER');
  assert.equal(r2.ai.reasonSummary, null, '거절된 이유는 기록하지 않는다');
  assert.equal(r2.fallback.used, true);
  assert.equal(server2.writes().length, 0);
});

test('16. ACTIVE 설정은 받지 않는다: OFF 로 처리되어 관찰자도 · AI 실행도 없다', () => {
  assert.deepEqual(resolveShadowMode({ requested: 'ACTIVE', allowedPlayerId: KANG_ID, playerId: KANG_ID }), { mode: 'OFF', code: 'ACTIVE_NOT_ALLOWED' });
  assert.deepEqual(resolveShadowMode({ requested: 'turbo', allowedPlayerId: KANG_ID }), { mode: 'OFF', code: 'UNKNOWN_MODE' });
  const logs = [];
  assert.equal(shadowObserverFor({ env: { ...SHADOW_ENV, AI_CITIZEN_MODE: 'ACTIVE' }, api: async () => assert.fail(), card: KANG, log: (m) => logs.push(m) }), null);
  assert.match(logs[0], /ACTIVE → OFF \(ACTIVE_NOT_ALLOWED\)/);
  assert.ok(!/\bexecute\s*\(|perform\s*\(|tracker|precheck|purchase|idem/i.test(codeOf('shadow.mjs')), 'AI 행동을 실행하는 코드 경로가 없다');
});

// ---------- 17 · 18. 중복 방지 · 기록 보안 ----------

test('17. AI 추천 때문에 actionKey · dedupeKey · Idempotency-Key 가 소비되지 않고, 규칙 행동도 한 번만 기록된다', async () => {
  const server = gameServer({ coins: 2500 });
  const obs = observer(server, fakeModel(plan('BUY_PROPERTY', { propertyId: TARGET }, { cost: 2000 })));
  const { life, executed, tracker } = lifeWith(server, obs, { pick: 'fishing', why: '규칙', by: 'rule' });
  await life.next();
  await obs.inflight;
  await tracker.flush();
  assert.deepEqual(executed, ['fishing']);
  assert.deepEqual(server.state.dedupeKeys, [], 'buy_home:<id> dedupeKey 없음');
  assert.deepEqual(server.state.idemKeys, [], '멱등 키 없음');
  const keys = new Set(server.state.actionKeys);
  assert.equal(keys.size, 1, '규칙 행동 하나의 키만 (SELECTED → STARTED → DONE)');
  const observerCalls = server.calls.filter((c) => c.path.startsWith('/api/v1/agent/world-snapshot') || c.path === '/api/v1/properties' || c.body?.shadow);
  assert.ok(observerCalls.every((c) => !c.idem));
});

test('18. 기록 보안: 원문 · 프롬프트 · 숨은 추론이 기록에 없고, AI 이유는 120자 이하 · 개인정보는 가린다', async () => {
  const server = gameServer();
  const long = `500냥 부족 · 연락처 kang@example.com https://kang.example ${'가'.repeat(80)}`;
  const answer = JSON.stringify(plan('WORK', { activity: 'farming' }, { reason: long.slice(0, 120) }));
  const obs = observer(server, fakeModel(answer));
  await observeOnce(obs);
  const body = server.decisions[0];
  const text = JSON.stringify(body);
  for (const k of ['reasoning', 'chainOfThought', 'thought', 'prompt', 'raw', 'messages', 'system', 'expectedResult', 'constraintsChecked'])
    assert.ok(!new RegExp(`"${k}"`, 'i').test(text), `${k} 칸 없음`);
  assert.ok(!text.includes('너는 게임 속 시민'), '프롬프트 글 없음');
  assert.ok(!text.includes('kang@example.com') && !text.includes('https://kang.example'), '메일 · 주소 가림');
  // 전화번호처럼 입력에 없는 숫자가 든 이유는 v6 검증에서 거절 → 이유 자체가 기록되지 않는다
  const server3 = gameServer();
  await observeOnce(observer(server3, fakeModel(JSON.stringify(plan('WORK', { activity: 'farming' }, { reason: '500냥 부족 · 연락처 010-1234-5678' })))));
  assert.equal(server3.decisions[0].shadow.ai.code, 'REASON_MISMATCH');
  assert.ok(!JSON.stringify(server3.decisions[0]).includes('010-1234-5678'), '전화번호 기록 없음');
  assert.ok([...body.shadow.ai.reasonSummary].length <= 120);
  assert.equal(body.shadow.promptVersion, PROMPT_VERSION);
  assert.equal(body.shadow.inputSchema, 'home-planner-input-v6');
  assert.equal(body.shadow.outputSchema, 'home-plan-v1');
  assert.equal(body.shadow.model, 'qwen3:8b');
  // 숨은 추론 칸이 붙은 답은 검증기가 거절 → 기록에도 남지 않는다
  const server2 = gameServer();
  await observeOnce(observer(server2, fakeModel(plan('WORK', { activity: 'farming' }, { more: { reasoning: '숨은 생각' } }))));
  assert.equal(server2.decisions[0].shadow.ai.code, 'REASONING_NOT_STORED');
  assert.ok(!JSON.stringify(server2.decisions[0]).includes('숨은 생각'));
});

// ---------- 19. 가격 변경 fixture ----------

test('19. 가격 변경: 1,500냥 · 목표 2,600 → shortfall 1,100, 대안 2,200(살 수 없음) — AI 추천은 실행 가능한 후보 안, 상태 변화 0', async () => {
  const props = [home(TARGET, 2000), home('SONGPA-OFT1-301', 2200)];
  const server = gameServer({ coins: 1500, props });
  const obs = observer(server, fakeModel(plan('WORK', { activity: 'fishing' }, { reason: '목표 집까지 1100냥이 부족해 낚시로 번다' })));
  await observeOnce(obs);
  assert.equal(server.decisions[0].shadow.shortfall, 500, '처음: 2,000 - 1,500 = 500');
  server.setProps([home(TARGET, 2600), home('SONGPA-OFT1-301', 2200)]);
  server.setVersion(101, 41);
  const before = structuredClone(server.state);
  await observeOnce(obs);
  const r = server.decisions[1].shadow;
  assert.equal(r.coins, 1500);
  assert.equal(r.shortfall, 1100, '2,600 - 1,500 = 1,100 (어댑터 계산, AI 숫자 아님)');
  assert.equal(r.ai.valid, true);
  assert.ok(r.candidates.find((c) => c.action === r.ai.action).allowed, 'AI 추천은 허용 후보 안');
  assert.ok(!r.candidates.find((c) => c.action === 'BUY_PROPERTY').allowed, '1,400 같은 바로 살 수 있는 대안은 없다');
  assert.ok(r.excluded.some((x) => x.id === 'home:SONGPA-OFT1-301' && x.reason === 'INSUFFICIENT_FUNDS'));
  assert.deepEqual(server.state, before, '실제 상태 변화 0');
});

test('19-1. 더 싼 대안 주택 추천: 서버 후보 · AVAILABLE · 최신 가격일 때만 유효, 목표 변경이면 targetChange 로 표시 · 실행 없음', async () => {
  const server = gameServer({ coins: 2300, props: [home(TARGET, 2600), home('SONGPA-OFT1-301', 2200)] });
  const obs = observer(server, fakeModel(plan('BUY_PROPERTY', { propertyId: 'SONGPA-OFT1-301' }, { cost: 2200, reason: '목표보다 싼 대안 집을 살 수 있다' })));
  await observeOnce(obs);
  const r = server.decisions[0].shadow;
  assert.equal(r.ai.valid, true);
  assert.equal(r.ai.targetChange, true, '목표 주택을 바꾸는 추천임을 표시');
  assert.deepEqual(server.writes(), []);
  // 가격이 Snapshot 과 다르면(오래된 가격) 거절
  const stale = await compareOnce({ input: inputFor({ coins: 2300, props: [home(TARGET, 2600), home('SONGPA-OFT1-301', 2200)] }), rule: RULE_WORK, correlationId: CORR,
    client: fakeModel(plan('BUY_PROPERTY', { propertyId: 'SONGPA-OFT1-301' }, { cost: 2000 })) });
  assert.equal(stale.record.ai.code, 'COST_MISMATCH');
  // 판매 중이 아니면 거절
  const sold = await compareOnce({ input: inputFor({ coins: 2300, props: [home(TARGET, 2600), home('SONGPA-OFT1-301', 2200, { status: 'SOLD' })] }), rule: RULE_WORK,
    correlationId: CORR, client: fakeModel(plan('BUY_PROPERTY', { propertyId: 'SONGPA-OFT1-301' }, { cost: 2200 })) });
  assert.equal(sold.record.ai.valid, false);
  assert.ok(['UNKNOWN_PROPERTY', 'PROPERTY_UNAVAILABLE'].includes(sold.record.ai.code));
});

// ---------- 20. 회귀 · 기록 모양 ----------

test('20. 규칙 선택 → 도구 이름 대응과 판단 기록 요청 모양 (기존 decide 계약)', () => {
  assert.deepEqual(toolOfRule('fishing'), { action: 'WORK', arguments: { activity: 'fishing' } });
  assert.deepEqual(toolOfRule('sell'), { action: 'WORK', arguments: { activity: 'sell' } }, '5단계: 판매는 WORK sell');
  assert.deepEqual(toolOfRule('farming'), { action: 'WORK', arguments: { activity: 'farming' } });
  assert.deepEqual(toolOfRule('buy_home', { propertyId: TARGET }), { action: 'BUY_PROPERTY', arguments: { propertyId: TARGET } });
  assert.deepEqual(toolOfRule('explore'), { action: 'OTHER', arguments: { activity: 'explore' } });
  return compareOnce({ input: inputFor(), rule: { pick: 'explore', why: '산책', by: 'rule' }, client: fakeModel(plan('WORK', { activity: 'fishing' })), correlationId: CORR })
    .then(({ record, returned }) => {
      assert.equal(returned.pick, 'explore');
      const body = decideBodyOf(record, returned);
      assert.equal(body.rulePick, 'other:explore');
      assert.ok(body.candidates.length <= 6 && body.candidates.some((c) => c.id === body.rulePick), '서버 후보 1~6개 · rulePick 이 후보 안');
      assert.ok(body.candidates.every((c) => /^[a-z][a-z0-9_:-]{0,39}$/.test(c.id)));
      assert.equal(body.goalKey, 'long.home');
      assert.equal(body.worldStateVersion, 100);
      assert.equal(record.correlationId, CORR);
      assert.equal(record.sameAction, false);
    });
});

test('20-1. Life 실행기: 관찰자가 없으면(OFF) 예전과 같이 correlationId 는 행동 키 그대로', async () => {
  const server = gameServer();
  const { life, executed, tracker } = lifeWith(server, null, { pick: 'fishing', why: '규칙', by: 'rule' });
  await life.next();
  await tracker.flush();
  assert.deepEqual(executed, ['fishing']);
  const runs = server.calls.filter((c) => c.path === '/api/v1/agent/actions');
  assert.ok(runs.length > 0 && runs.every((c) => c.body.correlationId === c.body.actionKey));
  assert.equal(server.calls.filter((c) => c.path === '/api/v1/agent/world-snapshot').length, 0);
});

// ---------- Life 실행기 연결 (choose · perform 만 바꿔 끼움) ----------

const GRID = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const CARD = loadCards(join(ROOT, 'cards'))[0];

function lifeWith(server, shadow, choice) {
  const executed = [];
  const tracker = new ActionTracker({ api: server.api, uuid: (() => { let n = 0; return () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`; })() });
  const wander = new Wanderer(GRID, CARD, { rng: () => 0.5 });
  const life = new Life({ wander, card: CARD, api: server.api, tracker, sleep: async () => {}, now: () => NOW });
  life.shadow = shadow;
  life.choose = async () => ({ ...choice, decisionId: null });
  life.perform = async (task) => { executed.push(task.kind); return { ok: true, coins: 0, summary: `${task.kind} 끝` }; };
  life.startJitterMs = 0;
  return { life, executed, tracker };
}

test('fixture 사례 A~E (모델 없이): 반환은 언제나 규칙 · AI 실행 0 · 게임 상태 변화 0 · 2,600 에서 shortfall 1,100', async () => {
  const { CASES, runCase } = await import('../ai-citizen/shadow-demo.mjs');
  const results = [];
  for (const c of CASES) results.push(await runCase(c));
  assert.deepEqual(results.map((r) => r.case), ['A', 'B', 'C', 'D', 'E']);
  for (const r of results) {
    assert.equal(r.returnedIsRule, true, r.case);
    assert.equal(r.aiExecuted, false, r.case);
    assert.equal(r.executedPolicy, 'RULE', r.case);
    assert.equal(r.gameStateChanged, false, r.case);
    assert.deepEqual(r.gameWrites, [], r.case);
  }
  const by = Object.fromEntries(results.map((r) => [r.case, r]));
  assert.equal(by.A.sameAction, true);
  assert.equal(by.B.sameAction, false);
  assert.equal(by.C.aiCode, 'UNKNOWN_PROPERTY');
  assert.equal(by.D.aiCode, 'MODEL_TIMEOUT');
  assert.deepEqual([by.E.coins, by.E.shortfall, by.E.aiValid], [1500, 1100, true]);
});

test('15-5. v6: 이유의 부족 금액이 서버 shortfall 과 다르면 한 번 다시 묻고, 두 번 다 어긋나면 규칙 폴백 (기록에 틀린 이유 없음)', async () => {
  const server = gameServer({ props: [home(TARGET, 2600)] });
  const model = fakeModel((n) => JSON.stringify(plan('WORK', { activity: 'fishing' }, { reason: n === 1 ? '목표 집까지 500냥이 부족해 낚시로 번다' : '목표 집까지 1100냥이 부족해 낚시로 번다' })));
  await observeOnce(observer(server, model));
  const r = server.decisions[0].shadow;
  assert.equal(model.calls, 2);
  assert.equal(r.ai.valid, true);
  assert.equal(r.shortfall, 1100);
  assert.equal(r.ai.reasonSummary, '목표 집까지 1100냥이 부족해 낚시로 번다');

  const server2 = gameServer({ props: [home(TARGET, 2600)] });
  const wrong = fakeModel(JSON.stringify(plan('WORK', { activity: 'fishing' }, { reason: '목표 집까지 500냥이 부족해 낚시로 번다' })));
  const { returned } = await observeOnce(observer(server2, wrong));
  assert.equal(returned, RULE_WORK);
  assert.equal(wrong.calls, 2, '재시도는 한 번뿐');
  const r2 = server2.decisions[0].shadow;
  assert.equal(r2.ai.code, 'REASON_MISMATCH');
  assert.equal(r2.ai.reasonSummary, null);
  assert.equal(r2.fallback.used, true);
  assert.equal(server2.writes().length, 0);
});

test('15-6. v6 ~ v8 프롬프트: 복사할 수 있는 예시 JSON · 자리표시가 없고, 숫자는 입력 칸(shortfall)으로만 준다', () => {
  for (const [coins, price] of [[1500, 2000], [1500, 2600], [2500, 2000]]) {
    const [system, user] = messagesOf(inputFor({ coins, props: [home(TARGET, price)] }));
    const rules = system.content.split('\ntools: ')[0];
    assert.ok(!PLACEHOLDER.test(rules), `자리표시 없음: ${rules.match(PLACEHOLDER)?.[0]}`);
    assert.ok(!/예시|"reasonSummary"\s*:/.test(rules), '예시 문장 · 예시 JSON 없음');
    assert.equal(JSON.parse(user.content.slice('input: '.length)).shortfall, Math.max(price - coins, 0), '서버 계산 shortfall 은 입력 칸으로');
  }
  assert.equal(PROMPT_VERSION, 'home-planner-prompt-v10'); // v9 = v8 + 경험 설명 한 줄(경험이 있을 때만) · v10 = 그 줄의 활동 이름 목록 → 고른 활동 하나만
});

// ---------- 7단계 타임라인: SHADOW 판단 ↔ 실제 규칙 행동 연결 (correlationId) ----------
// 서버 타임라인(AgentAiTimeline)은 규칙 실행 판단을 같은 correlationId 의 규칙 행동 기록과 잇는다.
// 실행기 쪽 계약: 규칙 행동은 AI 를 기다리지 않고, 끝나는 순서와 상관없이 행동 기록 · 판단 기록이 같은 correlationId 를 가진다.

/** 끝을 밖에서 정하는 가짜 모델 (AI 응답이 늦는 경우) */
function gatedModel(answer) {
  let open;
  const gate = new Promise((r) => { open = r; });
  const client = { model: 'qwen3:8b', calls: 0, async chat() { client.calls++; await gate; if (answer instanceof Error) throw answer; return JSON.stringify(answer); } };
  return { client, open };
}
const runsOf = (server) => server.calls.filter((c) => c.path === '/api/v1/agent/actions').map((c) => c.body);

test('7-1. AI 응답 전에 규칙 행동이 끝나도: 행동 기록과 나중의 판단 기록이 같은 correlationId (규칙 행동은 AI 를 기다리지 않음)', async () => {
  const server = gameServer();
  const { client, open } = gatedModel(plan('BUY_PROPERTY', { propertyId: TARGET }, { cost: 2000 }));
  const obs = observer(server, client);
  const { life, executed, tracker } = lifeWith(server, obs, { pick: 'fishing', why: '규칙', by: 'rule' });
  await life.next();                 // 모델이 아직 답하지 않았는데 끝난다
  await tracker.flush();
  assert.deepEqual(executed, ['fishing']);
  assert.equal(server.decisions.length, 0, '아직 판단 기록 없음');
  const corr = runsOf(server)[0].correlationId;
  assert.ok(runsOf(server).some((r) => r.status === 'DONE'), '규칙 행동은 이미 끝남');
  open();
  await obs.inflight;
  assert.equal(server.decisions[0].shadow.correlationId, corr, '나중에 남은 판단도 같은 묶음');
});

test('7-2. AI 응답 뒤에 규칙 행동이 끝나도 같은 correlationId · 행동 키 하나 · AI 추천용 행동 기록 · 멱등 키 없음', async () => {
  const server = gameServer();
  const { client, open } = gatedModel(plan('WORK', { activity: 'fishing' }));
  const obs = observer(server, client);
  const { life, tracker } = lifeWith(server, obs, { pick: 'fishing', why: '규칙', by: 'rule' });
  life.perform = async (task) => { open(); await obs.inflight; return { ok: true, coins: 0, summary: `${task.kind} 끝` }; };
  await life.next();
  await tracker.flush();
  const runs = runsOf(server);
  assert.equal(server.decisions.length, 1);
  assert.equal(new Set(runs.map((r) => r.actionKey)).size, 1, '행동 키는 규칙 행동 하나 (AI 추천용 ActionTracker 없음)');
  assert.ok(runs.every((r) => r.correlationId === server.decisions[0].shadow.correlationId));
  assert.deepEqual(server.state.idemKeys, [], 'AI 추천이 실행용 멱등 키를 쓰지 않음');
});

test('7-3. AI 오류여도 규칙 행동은 성공 기록 · 판단 기록은 폴백 코드로 같은 correlationId', async () => {
  const server = gameServer();
  const obs = observer(server, fakeModel(new Error('connect ECONNREFUSED')));
  const { life, executed, tracker } = lifeWith(server, obs, { pick: 'fishing', why: '규칙', by: 'rule' });
  await life.next();
  await obs.inflight;
  await tracker.flush();
  assert.deepEqual(executed, ['fishing']);
  const runs = runsOf(server);
  assert.ok(runs.some((r) => r.status === 'DONE'));
  if (server.decisions.length) {
    assert.equal(server.decisions[0].shadow.fallback.used, true);
    assert.equal(server.decisions[0].shadow.correlationId, runs[0].correlationId);
  }
});

for (const [name, result, status] of [
  ['실패', { ok: false, failure: 'fish_guard', summary: '던지기 실패' }, 'FAILED'],
  ['취소', { cancelled: 'PREEMPTED', summary: '더 급한 일' }, 'CANCELLED'],
]) {
  test(`7-4. 규칙 행동 ${name}: 행동 기록 상태 ${status} 그대로 · 같은 correlationId (판단 기록이 행동 결과를 바꾸지 않음)`, async () => {
    const server = gameServer();
    const obs = observer(server, fakeModel(plan('WORK', { activity: 'fishing' })));
    const { life, tracker } = lifeWith(server, obs, { pick: 'fishing', why: '규칙', by: 'rule' });
    life.perform = async () => result;
    await life.next();
    await obs.inflight;
    await tracker.flush();
    const runs = runsOf(server);
    assert.ok(runs.some((r) => r.status === status), `${status} 기록`);
    assert.ok(runs.every((r) => r.correlationId === server.decisions[0].shadow.correlationId));
  });
}

test('7-5. 진행 중: 규칙 행동이 끝나기 전에도 판단 기록과 진행 중 행동 기록이 같은 correlationId', async () => {
  const server = gameServer();
  const obs = observer(server, fakeModel(plan('WORK', { activity: 'fishing' })));
  const { life, tracker } = lifeWith(server, obs, { pick: 'fishing', why: '규칙', by: 'rule' });
  let finish, started;
  const begun = new Promise((r) => { started = r; });
  life.perform = () => new Promise((r) => { finish = r; started(); });
  const running = life.next();
  await begun;                       // 규칙 행동이 시작됨 (관찰도 이미 시작됨)
  await obs.inflight;
  await tracker.flush();
  const open = runsOf(server).filter((r) => ['SELECTED', 'STARTED', 'RUNNING'].includes(r.status));
  assert.ok(open.length > 0, '진행 중 기록');
  assert.ok(open.every((r) => r.correlationId === server.decisions[0].shadow.correlationId));
  finish({ ok: true, coins: 0, summary: '끝' });
  await running;
});

test('7-6. 관찰은 같은 순간 하나만: 앞 판단이 도는 중이면 새 판단 기록 없이 규칙만 (그 행동은 판단과 묶이지 않아 화면은 "기록 없음")', async () => {
  const server = gameServer();
  const { client, open } = gatedModel(plan('WORK', { activity: 'fishing' }));
  const obs = observer(server, client);
  const first = obs.observe(RULE_WORK, { correlationId: CORR });
  const second = obs.observe(RULE_WORK, { correlationId: '99999999-2222-4333-8444-555555555555' });
  assert.equal(first.pick, 'fishing');
  assert.equal(second.pick, 'fishing');
  open();
  await obs.inflight;
  assert.equal(server.decisions.length, 1);
  assert.equal(server.decisions[0].shadow.correlationId, CORR);
});
