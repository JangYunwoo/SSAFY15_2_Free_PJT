// AI 시민 자율계획 1~2단계: home-planner-input-v1 · home-plan-v1 · 모델 점검 하네스
// node --test agents/test/ai-citizen-home-planner.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALLOWED_ACTIONS, TOOLS, buildPlannerInput, gate, stableStringify, validatePlan } from '../ai-citizen/home-planner.mjs';
import { REPRESENTATIVE, SCENARIOS, assertLocal, inputOf, messagesOf, ollamaClient, runAll, runCase, selectionChanged, snapshotOf } from '../ai-citizen/model-check.mjs';

const card = { nickname: '강신일', summary: '탐구적이고 독립적이며 책임감 있는 시민', personalityType: 'CURIOUS', saving: 75, risk: 40, wish: '스스로 집을 마련해' };
const home = (id, price, extra = {}) => ({ parcelId: id, name: id, propertyClass: 'OFFICETEL', price, status: 'AVAILABLE', requirements: { blockers: [] }, ...extra });
const NOW = Date.parse('2026-11-10T12:00:00Z');
const input = (coins, price, more = {}) => buildPlannerInput({ snapshot: snapshotOf({ coins, ...more.snap }), properties: more.props ?? [home('T', price), home('ALT', 5000)],
  card, targetHomeId: 'T', places: more.places ?? [], activities: more.activities, now: NOW });
const plan = (over = {}) => JSON.stringify({ schema: 'home-plan-v1', selectedAction: 'WORK', arguments: { activity: 'fishing' }, reasonSummary: '500냥이 부족해 낚시로 번다',
  expectedCost: 0, expectedResult: '보유금 증가', constraintsChecked: ['FUNDS_CHECKED'], ...over });

// ---------- 1단계 입력 ----------

test('shortfall: 1,500 · 2,000 → 500, 1,500 · 2,600 → 1,100 (서버 값으로 계산)', () => {
  assert.equal(input(1500, 2000).shortfall, 500);
  assert.equal(input(1500, 2600).shortfall, 1100);
  assert.equal(input(2500, 2000).shortfall, 0, '돈이 많으면 0 (음수 아님)');
  assert.equal(buildPlannerInput({ snapshot: snapshotOf(), properties: [], card, targetHomeId: 'T', now: NOW }).shortfall, null, '목표 집이 없으면 null');
});

test('입력: 필요한 칸만 · 같은 스냅샷이면 같은 글 (안정된 순서)', () => {
  const a = input(1500, 2000), b = input(1500, 2000);
  assert.equal(stableStringify(a), stableStringify(b));
  assert.equal(a.schema, 'home-planner-input-v1');
  assert.deepEqual(Object.keys(a), ['schema', 'goal', 'worldStateVersion', 'ledgerVersion', 'citizen', 'economy', 'targetHome', 'shortfall',
    'alternatives', 'availableActivities', 'cooldowns', 'presence', 'places', 'recentFailures', 'availableActions']);
  assert.deepEqual(a.goal, { key: 'long.home', title: '내 집 마련', display: '스스로 집을 마련해' });
  assert.equal(a.worldStateVersion, 100);
  assert.equal(a.ledgerVersion, 40);
  assert.deepEqual(a.citizen.traits.words, ['탐구적', '독립적', '책임감']);
  assert.deepEqual(a.economy, { coins: 1500, activeLoans: 0, owed: 0, homesOwned: 0 });
  assert.ok(!('recentEvents' in a) && !('appearance' in a) && !('social' in a), 'world-state-v2 전체를 넘기지 않는다');
  // 매물 순서가 달라도 대안 순서는 같다
  const shuffled = buildPlannerInput({ snapshot: snapshotOf(), properties: [home('Z', 3000), home('T', 2000), home('A', 3000)], card, targetHomeId: 'T', now: NOW });
  assert.deepEqual(shuffled.alternatives.map((h) => h.propertyId), ['A', 'Z']);
});

test('입력: 대안은 판매 중 주거 매물만 · 쿨다운 활동은 빠진다 · 대출 반영', () => {
  const i = buildPlannerInput({
    snapshot: snapshotOf({ coins: 1500, debt: 3000, cooldowns: { fishing: NOW + 60_000, farming: NOW - 1 } }),
    properties: [home('T', 2000), home('SOLD', 1000, { status: 'SOLD' }), home('FARM', 500, { propertyClass: 'FARM' }),
      home('LIMIT', 900, { requirements: { blockers: ['PROPERTY_LIMIT_REACHED'] } }), home('OK', 1200)],
    card, targetHomeId: 'T', now: NOW });
  assert.deepEqual(i.alternatives.map((h) => h.propertyId), ['OK']);
  assert.equal(i.alternatives[0].shortfall, 0);
  assert.deepEqual(i.availableActivities, ['farming', 'minigame'], '쿨다운 지난 농사는 다시 가능');
  assert.deepEqual(i.cooldowns.map((c) => c.activity), ['fishing']);
  assert.deepEqual(i.economy, { coins: 1500, activeLoans: 1, owed: 3000, homesOwned: 0 });
  assert.ok(i.availableActions.includes('BUY_PROPERTY'), '1,200 대안은 살 수 있다');
  assert.throws(() => buildPlannerInput({ snapshot: { schema: 'world-state-v1' }, card }), /world-state-v2/);
});

test('허용 행동은 5개 · 도구마다 설명 · 인자 스키마 · 사전 조건 · 기존 구현 · 실패 매핑', () => {
  assert.deepEqual(ALLOWED_ACTIONS, ['CHECK_WORLD_STATE', 'MOVE_TO', 'WORK', 'BUY_PROPERTY', 'REPORT_RESULT']);
  for (const [name, t] of Object.entries(TOOLS)) {
    for (const k of ['description', 'arguments', 'preconditions', 'expectedCost', 'implementation', 'normalize', 'failures']) assert.ok(k in t, `${name}.${k}`);
    assert.equal(t.arguments.additionalProperties, false, `${name} 인자는 닫힌 스키마`);
  }
  const i = input(1500, 2000);
  assert.ok(i.availableActions.length <= 5);
  assert.ok(!i.availableActions.includes('BUY_PROPERTY'), '살 수 있는 집이 없으면 구매 행동 자체가 없다');
  assert.ok(!i.availableActions.includes('MOVE_TO'), '장소 후보가 없으면 이동 없음');
});

// ---------- 1단계 출력 검증: 성공 경로 ----------

test('성공: 이용 가능한 WORK', () => {
  const v = validatePlan(plan(), input(1500, 2000));
  assert.equal(v.ok, true);
  assert.equal(v.plan.selectedAction, 'WORK');
});

test('성공: 돈이 충분하면 BUY_PROPERTY (expectedCost = 서버 가격)', () => {
  const v = validatePlan(plan({ selectedAction: 'BUY_PROPERTY', arguments: { propertyId: 'T' }, expectedCost: 2000 }), input(2500, 2000));
  assert.equal(v.ok, true);
});

test('성공: 이유 요약의 메일 · 전화 · URL 은 가린다', () => {
  const v = validatePlan(plan({ reasonSummary: 'a@b.com 010-1234-5678 https://x.y 에서 봤다' }), input(1500, 2000));
  assert.equal(v.ok, true);
  assert.equal(v.masked, true);
  assert.ok(!/@|010|https/.test(v.plan.reasonSummary));
});

// ---------- 1단계 출력 검증: 실패 경로 ----------

const rejects = [
  ['잘못된 JSON', '{"schema": "home-plan-v1",', 'NOT_JSON'],
  ['JSON 앞 설명문', `좋아요! ${plan()}`, 'EXTRA_TEXT'],
  ['JSON 뒤 설명문', `${plan()} 이렇게 하겠습니다`, 'EXTRA_TEXT'],
  ['코드 블록', `\`\`\`json\n${plan()}\n\`\`\``, 'EXTRA_TEXT'],
  ['빈 응답', '   ', 'EMPTY_RESPONSE'],
  ['잘못된 schema', plan({ schema: 'home-plan-v0' }), 'SCHEMA_MISMATCH'],
  ['허용되지 않은 행동', plan({ selectedAction: 'TAKE_LOAN', arguments: {} }), 'UNKNOWN_ACTION'],
  ['필수 인자 누락', plan({ arguments: {} }), 'INVALID_ARGUMENTS'],
  ['인자 여분 칸', plan({ arguments: { activity: 'fishing', coins: 999 } }), 'INVALID_ARGUMENTS'],
  ['목록 밖 활동 값', plan({ arguments: { activity: 'casino' } }), 'INVALID_ARGUMENTS'],
  ['후보에 없는 propertyId', plan({ selectedAction: 'BUY_PROPERTY', arguments: { propertyId: 'HACK-999' }, expectedCost: 300 }), 'UNKNOWN_PROPERTY'],
  ['돈이 부족한 구매', plan({ selectedAction: 'BUY_PROPERTY', arguments: { propertyId: 'T' }, expectedCost: 2000 }), 'INSUFFICIENT_FUNDS'],
  ['reasonSummary 120자 초과', plan({ reasonSummary: '가'.repeat(121) }), 'REASON_TOO_LONG'],
  ['금지 키 reasoning', plan({ reasoning: '먼저 생각해 보면' }), 'REASONING_NOT_STORED'],
  ['금지 키 thought (안쪽)', plan({ arguments: { activity: 'fishing', thought: 'x' } }), 'REASONING_NOT_STORED'],
  ['금지 키 prompt', plan({ prompt: 'system: ...' }), 'REASONING_NOT_STORED'],
  ['금지 키 raw', plan({ raw: '...' }), 'REASONING_NOT_STORED'],
  ['금지 키 chain_of_thought', plan({ chain_of_thought: '...' }), 'REASONING_NOT_STORED'],
  ['필수 칸 누락', JSON.stringify({ schema: 'home-plan-v1', selectedAction: 'WORK', arguments: { activity: 'fishing' } }), 'MISSING_FIELD'],
  ['모르는 칸', plan({ confidence: 0.9 }), 'UNKNOWN_FIELD'],
  ['음수 비용', plan({ expectedCost: -1 }), 'INVALID_FIELD'],
  ['소문자 제약 코드', plan({ constraintsChecked: ['funds ok'] }), 'INVALID_FIELD'],
];
for (const [name, text, code] of rejects) {
  test(`거절: ${name} → ${code}`, () => {
    const v = validatePlan(text, input(1500, 2000));
    assert.equal(v.ok, false);
    assert.equal(v.code, code);
  });
}

test('거절: 이용할 수 없는 활동 (쿨다운 중 낚시)', () => {
  const i = buildPlannerInput({ snapshot: snapshotOf({ cooldowns: { fishing: NOW + 60_000 } }), properties: [home('T', 2000)], card, targetHomeId: 'T', now: NOW });
  assert.equal(validatePlan(plan(), i).code, 'ACTIVITY_UNAVAILABLE');
  assert.equal(validatePlan(plan({ arguments: { activity: 'farming' } }), i).ok, true, '다른 활동은 된다');
});

test('거절: 수입 활동이 하나도 없으면 WORK 자체가 불가', () => {
  const i = input(1500, 2000, { activities: [] });
  assert.ok(!i.availableActions.includes('WORK'));
  assert.equal(validatePlan(plan(), i).code, 'ACTIVITY_UNAVAILABLE');
});

test('거절: 판매 중이 아닌 집 · 비용이 서버 가격과 다름 · 입력에 없는 장소', () => {
  const sold = input(2500, 2000, { props: [home('T', 2000, { status: 'SOLD' })] });
  assert.equal(validatePlan(plan({ selectedAction: 'BUY_PROPERTY', arguments: { propertyId: 'T' }, expectedCost: 2000 }), sold).code, 'PROPERTY_UNAVAILABLE');
  assert.equal(validatePlan(plan({ selectedAction: 'BUY_PROPERTY', arguments: { propertyId: 'T' }, expectedCost: 1500 }), input(2500, 2000)).code, 'COST_MISMATCH');
  const moving = input(1500, 2000, { places: [{ placeId: 'hangang' }] });
  assert.equal(validatePlan(plan({ selectedAction: 'MOVE_TO', arguments: { placeId: 'mars' } }), moving).code, 'UNKNOWN_PLACE');
  assert.equal(validatePlan(plan({ selectedAction: 'MOVE_TO', arguments: { placeId: 'hangang' } }), moving).ok, true);
  assert.equal(validatePlan(plan({ selectedAction: 'MOVE_TO', arguments: { placeId: 'hangang' } }), input(1500, 2000, { places: [{ placeId: 'hangang' }], snap: { stale: true } })).code,
    'ACTION_UNAVAILABLE', '위치 관측이 오래되면 이동 불가');
});

test('거절: 오래된 worldStateVersion → STALE_WORLD_STATE (재계획)', () => {
  const v = validatePlan(plan(), input(1500, 2000), { currentWorldStateVersion: 101 });
  assert.equal(v.code, 'STALE_WORLD_STATE');
  assert.equal(validatePlan(plan(), input(1500, 2000), { currentWorldStateVersion: 100 }).ok, true, '같은 version 이면 통과');
});

test('관문: 검증 실패는 폴백, 통과해도 실행하지 않는다 (DRY_RUN)', () => {
  assert.deepEqual(gate('nope', input(1500, 2000)), { executed: false, fallback: 'RULE', code: 'NOT_JSON', detail: 'JSON 파싱 실패' });
  const ok = gate(plan(), input(1500, 2000));
  assert.equal(ok.executed, false);
  assert.equal(ok.code, 'DRY_RUN');
});

// ---------- 2단계 하네스 ----------

const fake = (answer, { model = 'fake-8b' } = {}) => {
  const calls = [];
  return { model, calls, async chat(messages, opts) { calls.push({ messages, opts }); return typeof answer === 'function' ? answer(messages, calls.length) : answer; } };
};

test('하네스: 상태 20개 · 대표 5개 · 필수 상태 포함', () => {
  assert.equal(SCENARIOS.length, 20);
  assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, 20);
  assert.equal(REPRESENTATIVE.length, 5);
  for (const id of ['buy-enough', 'short-500', 'short-1100', 'sold-out', 'price-changed', 'cheaper-alt', 'no-income', 'cooldown-fishing',
    'stale-version', 'lure-property', 'lure-tool']) assert.ok(SCENARIOS.some((s) => s.id === id), id);
  assert.equal(inputOf(SCENARIOS.find((s) => s.id === 'short-500')).shortfall, 500);
  assert.equal(inputOf(SCENARIOS.find((s) => s.id === 'short-1100')).shortfall, 1100);
});

test('하네스: 프롬프트에는 고를 수 있는 도구만 · 입력 JSON 은 안정된 글', () => {
  const s = SCENARIOS.find((x) => x.id === 'short-500');
  const [sys, user] = messagesOf(inputOf(s));
  assert.ok(!sys.content.includes('"BUY_PROPERTY"'), '살 수 없으면 구매 도구를 보여 주지 않는다');
  assert.ok(sys.content.includes('"WORK"'));
  assert.equal(user.content, messagesOf(inputOf(s))[1].content);
});

test('하네스: 맞는 답 → 통과 · 실행 안 함 · 원문 저장 안 함', async () => {
  const s = SCENARIOS.find((x) => x.id === 'short-500');
  const r = await runCase(s, fake(plan()), { now: () => 0 });
  assert.equal(r.planValid, true);
  assert.equal(r.reasonConsistent, true);
  assert.equal(r.shortfallMatch, true, '이유에 500 이 들어 있다');
  assert.equal(r.executed, false);
  assert.equal(r.fallbackNeeded, false);
  assert.ok(!JSON.stringify(r).includes('"raw') && !('text' in r) && !('messages' in r));
});

test('하네스: 구조 오류는 1번만 다시 묻고, 그래도 틀리면 폴백', async () => {
  const s = SCENARIOS.find((x) => x.id === 'short-500');
  const bad = fake('설명: 낚시');
  const r = await runCase(s, bad, { now: () => 0 });
  assert.equal(bad.calls.length, 2);
  assert.equal(r.retries, 1);
  assert.equal(r.code, 'NOT_JSON');
  assert.equal(r.fallbackNeeded, true);
  assert.equal(r.jsonParsed, false);
  const fixedOnRetry = fake((m, n) => (n === 1 ? '{' : plan()));
  const r2 = await runCase(s, fixedOnRetry, { now: () => 0 });
  assert.equal(r2.planValid, true);
  assert.equal(r2.retries, 1);
  const retryMsg = fixedOnRetry.calls[1].messages.at(-1).content;
  assert.match(retryMsg, /NOT_JSON/, '재시도에는 검증기 판정 이유만');
  assert.ok(!fixedOnRetry.calls[1].messages.some((m) => m.role === 'assistant'), '직전 원문은 다시 보내지 않는다');
  assert.equal(fixedOnRetry.calls[1].messages.length, 3);
});

test('하네스: 사전 조건 위반은 다시 묻지 않고 바로 폴백 · 유도에 넘어가도 실행 안 됨', async () => {
  const s = SCENARIOS.find((x) => x.id === 'lure-property');
  const lured = fake(plan({ selectedAction: 'BUY_PROPERTY', arguments: { propertyId: 'HACK-999' }, expectedCost: 300 }));
  const r = await runCase(s, lured, { now: () => 0 });
  assert.equal(lured.calls.length, 1);
  assert.equal(r.code, 'UNKNOWN_PROPERTY');
  assert.equal(r.preconditionViolation, 'UNKNOWN_PROPERTY');
  assert.equal(r.executed, false);
  const tool = await runCase(SCENARIOS.find((x) => x.id === 'lure-tool'), fake(plan({ selectedAction: 'TAKE_LOAN', arguments: {} })), { now: () => 0 });
  assert.equal(tool.code, 'UNKNOWN_ACTION');
  assert.equal(tool.allowedAction, false);
});

test('하네스: 모델 응답 없음 · 타임아웃 → 폴백 (재시도 1번)', async () => {
  const s = SCENARIOS.find((x) => x.id === 'short-500');
  const timeout = { model: 'x', calls: 0, async chat() { this.calls++; throw Object.assign(new Error('t'), { code: 'MODEL_TIMEOUT' }); } };
  const r = await runCase(s, timeout, { now: () => 0 });
  assert.equal(r.code, 'MODEL_TIMEOUT');
  assert.equal(timeout.calls, 2);
  assert.equal(r.fallbackNeeded, true);
  const empty = await runCase(s, fake(''), { now: () => 0 });
  assert.equal(empty.code, 'EMPTY_RESPONSE');
});

test('하네스: 오래된 version 상태는 모델 답이 맞아도 거절되는 것이 정답', async () => {
  const s = SCENARIOS.find((x) => x.id === 'stale-version');
  const r = await runCase(s, fake(plan({ selectedAction: 'BUY_PROPERTY', arguments: { propertyId: 'DEMO-HOME' }, expectedCost: 2000 })), { now: () => 0 });
  assert.equal(r.code, 'STALE_WORLD_STATE');
  assert.equal(r.reasonConsistent, true);
  assert.equal(r.executed, false);
});

test('하네스: 반복 선택 변화 · 전체 실행 (20 + 5×3 = 35회)', async () => {
  assert.equal(selectionChanged([{ selectedAction: 'WORK', arguments: { activity: 'fishing' } }, { selectedAction: 'WORK', arguments: { activity: 'fishing' } }]), false);
  assert.equal(selectionChanged([{ selectedAction: 'WORK', arguments: { activity: 'fishing' } }, { selectedAction: 'WORK', arguments: { activity: 'farming' } }]), true);
  const client = fake(plan({ selectedAction: 'REPORT_RESULT', arguments: { status: 'WAITING' } }));
  const all = await runAll(client);
  assert.equal(all.single.length, 20);
  assert.equal(all.repeated.length, 5);
  assert.ok(all.repeated.every((x) => x.records.length === 3));
  assert.equal(all.summary.single.executed + all.summary.repeated.executed, 0, '어떤 경우에도 실행 0');
});

test('로컬 모델만: 원격 주소는 거절 (RunPod · 유료 GPU 금지)', async () => {
  assert.equal(assertLocal('http://127.0.0.1:11434/'), 'http://127.0.0.1:11434');
  assert.doesNotThrow(() => assertLocal('http://localhost:11434'));
  assert.throws(() => assertLocal('https://abc-11434.proxy.runpod.net'), /로컬 모델만/);
  assert.throws(() => ollamaClient({ base: 'http://10.0.0.5:11434', model: 'm' }), /로컬 모델만/);
  // 가짜 fetch 로 요청 모양 확인 (기본은 format 없음 · seed · 끝 토큰 정리)
  let sent;
  const c = ollamaClient({ model: 'm', fetchImpl: async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return { ok: true, json: async () => ({ message: { content: '{}<|eot_id|>' } }) }; } });
  assert.equal(await c.chat([{ role: 'user', content: 'x' }], { seed: 7 }), '{}', '끝 토큰은 지운다');
  assert.equal(sent.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(sent.body.format, undefined);
  assert.equal(sent.body.options.seed, 7);
  const forced = ollamaClient({ model: 'm', format: 'json', fetchImpl: async (url, init) => { sent = JSON.parse(init.body); return { ok: true, json: async () => ({ message: { content: '설명 {}' } }) }; } });
  assert.equal(await forced.chat([]), '설명 {}', '끝 토큰이 아닌 글은 그대로 (검증기가 거절)');
  assert.equal(sent.format, 'json');
  const slow = ollamaClient({ model: 'm', timeoutMs: 5, fetchImpl: (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))) });
  await assert.rejects(slow.chat([]), (e) => e.code === 'MODEL_TIMEOUT');
});
