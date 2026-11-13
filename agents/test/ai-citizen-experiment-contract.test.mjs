import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadContract,
  loadFixture,
  runDryRun,
  validateComparison,
  CONTRACT_V2_PATH,
  validateContract,
  validateContractV2,
  validateFixture,
  validateTrace,
} from '../ai-citizen/experiments/dry-run.mjs';

const contract = loadContract();
const fixture = (name) => loadFixture(name);
const copy = (value) => JSON.parse(JSON.stringify(value));
const codes = (result) => result.errors.map((error) => error.code);

test('experiment-contract-v1은 기계 판독 가능하고 성공 기준 7개를 고정한다', () => {
  const result = validateContract(contract);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  assert.equal(contract.successCriteria.length, 7);
  assert.equal(new Set(contract.successCriteria.map((item) => item.id)).size, 7);
});

test('v1 계약은 보존 (프롬프트 v6 · DRY_RUN_ONLY), 지금 실행 코드의 프롬프트는 v2 계약과 같다', async () => {
  const { PROMPT_VERSION } = await import('../ai-citizen/local-model.mjs');
  const { INPUT_SCHEMA } = await import('../ai-citizen/home-planner.mjs');
  const v2 = loadContract(CONTRACT_V2_PATH);
  // 8단계(v4) 부터 실행 코드는 v8 · 입력 v3. v2 계약은 5단계 당시 값(v7 · 입력 v2) 그대로 보존
  assert.equal(v2.versions.promptVersion, 'home-planner-prompt-v7');
  assert.equal(v2.versions.inputSchemaVersion, 'home-planner-input-v2');
  assert.ok(PROMPT_VERSION && INPUT_SCHEMA);
  assert.equal(contract.versions.promptVersion, 'home-planner-prompt-v6', 'v1 은 고치지 않는다');
  const v5 = contract.versions.promptVersionHistory?.find((h) => h.promptVersion === 'home-planner-prompt-v5');
  assert.ok(v5, 'v5 이력 보존');
  assert.equal(v5.status, 'SUPERSEDED_BEFORE_START');
  assert.equal(v5.replacedBy, 'home-planner-prompt-v6');
  assert.match(v5.evaluation, /ai-citizen-home-planner-contract\.md 11\.4/);
  assert.equal(contract.status, 'DRY_RUN_ONLY', '실험 시작 뒤에는 v1 을 고치지 않고 v2 를 만든다');
  for (const name of ['fixture-c-replan-trace.json', 'fixture-d-success-trace.json']) {
    const versions = new Set(JSON.stringify(fixture(name)).match(/home-planner-prompt-v\d+/g));
    assert.deepEqual([...versions], [contract.versions.promptVersion], `${name} 은 v1 계약 프롬프트`);
  }
});

test('experiment-contract-v2 (5단계 격리 집 구매): 버전 · 허용 범위 · 한도(구매 1) · 완료는 5단계 격리에서만, v1 전역 차단은 그대로', () => {
  const v2 = loadContract(CONTRACT_V2_PATH);
  const ok = validateContractV2(v2, contract);
  assert.equal(ok.valid, true, JSON.stringify(ok.errors));
  assert.equal(contract.homeCompletion.implementationGate, 'TBD_BLOCKING');
  const bad = copy(v2);
  bad.limits.maxPurchases = 2;
  bad.allowed.workActivities = ['fishing', 'sell', 'farming'];
  bad.homeCompletion.implementationGate = 'ALLOWED';
  bad.scenario.initial.shortfall = 400;
  assert.deepEqual(codes(validateContractV2(bad, contract)).sort(), ['ALLOWED_ACTIVITIES_INVALID', 'HOME_GATE_INVALID', 'LIMIT_INVALID', 'WRONG_SHORTFALL']);
  const globalOpened = copy(contract);
  globalOpened.homeCompletion.implementationGate = 'ALLOWED';
  assert.deepEqual(codes(validateContractV2(v2, globalOpened)), ['GLOBAL_GATE_CHANGED']);
});

test('주거용 소유권 증명 공백을 실제 E2E 차단 조건으로 기록한다', () => {
  assert.deepEqual(contract.homeCompletion.acceptedPropertyClasses, ['HOME', 'APARTMENT', 'OFFICETEL']);
  assert.equal(contract.homeCompletion.implementationGate, 'TBD_BLOCKING');
  assert.match(contract.homeCompletion.implementationGap, /모든 활성 PROPERTY/);
});

test('Fixture A와 B의 shortfall은 각각 500과 1100이다', () => {
  assert.equal(validateFixture(contract, fixture('fixture-a-initial-shortfall.json')).valid, true);
  assert.equal(validateFixture(contract, fixture('fixture-b-price-shortfall.json')).valid, true);
});

test('정상 trace는 가격 변경, stale 차단, 새 판단, action→result→nextDecision을 연결한다', () => {
  const result = validateTrace(contract, fixture('fixture-d-success-trace.json'));
  assert.equal(result.valid, true, JSON.stringify(result.errors));
});

test('가격 변경 trace는 첫 판단 뒤 가격 변경, precheck 전 변경, 새 decisionId를 요구한다', () => {
  const result = validateTrace(contract, fixture('fixture-c-replan-trace.json'));
  assert.equal(result.valid, true, JSON.stringify(result.errors));
});

test('잘못된 shortfall을 거절한다', () => {
  const bad = copy(fixture('fixture-d-success-trace.json'));
  bad.trace.events.find((event) => event.eventType === 'SNAPSHOT_OBSERVED' && event.targetPrice === 2600).shortfall = 500;
  assert.ok(codes(validateTrace(contract, bad)).includes('WRONG_SHORTFALL'));
});

test('필수 이벤트 누락과 결과 없는 성공을 거절한다', () => {
  const result = validateTrace(contract, fixture('fixture-e-missing-event.json'));
  assert.equal(result.valid, false);
  assert.ok(codes(result).includes('ACTION_RESULT_MISSING'));
});

test('오래된 계획이 ACTION_STARTED 되면 거절한다', () => {
  const bad = copy(fixture('fixture-d-success-trace.json'));
  bad.trace.events.push({
    eventType: 'ACTION_STARTED', eventAt: '2026-11-11T00:00:07.500Z', decisionId: 'decision-old', planId: 'plan-old', actionKey: 'action-old',
  });
  bad.trace.events.sort((a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt));
  assert.ok(codes(validateTrace(contract, bad)).includes('STALE_PLAN_EXECUTED'));
});

test('가격 변경 뒤 decisionId 재사용을 거절한다', () => {
  const bad = copy(fixture('fixture-d-success-trace.json'));
  const decisions = bad.trace.events.filter((event) => event.eventType === 'DECISION_COMPLETED');
  decisions[1].decisionId = decisions[0].decisionId;
  assert.ok(codes(validateTrace(contract, bad)).includes('DECISION_ID_REUSED'));
});

test('같은 actionKey의 ACTION_STARTED 중복을 거절한다', () => {
  const result = validateTrace(contract, fixture('fixture-f-duplicate-action.json'));
  assert.equal(result.valid, false);
  assert.ok(codes(result).includes('DUPLICATE_ACTION'));
});

test('next plan 누락을 거절한다', () => {
  const bad = copy(fixture('fixture-d-success-trace.json'));
  bad.trace.events = bad.trace.events.filter((event) => event.eventType !== 'NEXT_PLAN_CREATED');
  assert.ok(codes(validateTrace(contract, bad)).includes('NEXT_PLAN_MISSING'));
});

test('같은 실험 trace에 다른 모델 조건이 섞이면 거절한다', () => {
  const bad = copy(fixture('fixture-d-success-trace.json'));
  bad.trace.events[3].modelVersion = 'different-model';
  assert.ok(codes(validateTrace(contract, bad)).includes('CONDITION_GROUP_MISMATCH'));
});

test('local과 RunPod 입력 조건이 다르면 비교 불가능이다', () => {
  const result = validateComparison(contract, fixture('fixture-g-runpod-mismatch.json'));
  assert.equal(result.valid, false);
  assert.ok(codes(result).includes('COMPARISON_CONDITION_MISMATCH'));
});

test('local과 RunPod가 환경 외 동일 조건이면 비교 가능하다', () => {
  const comparison = copy(fixture('fixture-g-runpod-mismatch.json'));
  comparison.comparison.runpod = { ...comparison.comparison.local, executionEnvironment: 'runpod' };
  const result = validateComparison(contract, comparison);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
});

test('전체 드라이런은 기대한 성공·실패 fixture를 모두 판정하고 외부 호출은 0이다', () => {
  const result = runDryRun();
  assert.equal(result.verdict, 'PASS', JSON.stringify(result));
  assert.ok(result.fixtures.every((item) => item.expectationMet));
  assert.deepEqual(result.sideEffects, { llmCalls: 0, gameApiCalls: 0, databaseWrites: 0, runPodCalls: 0 });
});

test('experiment-contract-v3 (6단계 재계획): v2 를 바탕으로 · 프롬프트 · 입력은 실행 코드와 같음(바꾸지 않음) · 한도에 재계획 · 원장 version 은 집값을 담지 않음', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { PROMPT_VERSION } = await import('../ai-citizen/local-model.mjs');
  const { INPUT_SCHEMA } = await import('../ai-citizen/home-planner.mjs');
  const { PLANS, REPLAN_CAUSES } = await import('../ai-citizen/active.mjs');
  const v3 = JSON.parse(readFileSync(join(dirname(CONTRACT_V2_PATH), 'experiment-contract-v3.json'), 'utf8'));
  const v2 = loadContract(CONTRACT_V2_PATH);
  assert.equal(v3.basedOn, 'experiment-contract-v2');
  assert.equal(v3.versions.promptVersion, 'home-planner-prompt-v7', 'v3 은 6단계 당시 값 그대로 보존');
  assert.equal(v3.versions.inputSchemaVersion, 'home-planner-input-v2');
  assert.notEqual(PROMPT_VERSION, v3.versions.promptVersion, '8단계에서 프롬프트가 바뀌어 새 계약(v4)을 쓴다');
  assert.equal(v3.versions.promptVersion, v2.versions.promptVersion, '6단계는 프롬프트를 바꾸지 않음');
  assert.equal(v3.limits.maxReplans, PLANS['home-purchase'].maxReplans);
  assert.equal(v3.limits.maxReplansPerChoice, PLANS['home-purchase'].maxReplansPerChoice);
  assert.equal(v3.limits.maxPurchases, 1);
  assert.deepEqual(v3.detection.replanCauses, [...REPLAN_CAUSES]);
  assert.equal(v3.detection.ledgerVersionCoversPropertyPrice, false);
  const a = v3.scenario.caseA;
  assert.equal(a.initial.targetPrice - a.initial.coins, a.initial.shortfall);
  assert.equal(a.afterChange.targetPrice - a.afterChange.coins, a.afterChange.shortfall);
  assert.deepEqual([a.initial.shortfall, a.afterChange.shortfall], [500, 1100]);
  assert.equal(v3.successCriteria.length, 7);
  assert.equal(v2.status, 'STEP5_ISOLATED_HOME_PURCHASE', 'v2 는 그대로');
});

test('experiment-contract-v4 (8단계 세 시민): v3 를 바탕으로 · 실행 코드의 프롬프트 v8 · 입력 v3 · 시민 셋 · 허락 계정 목록 · 기본 OFF', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { PROMPT_VERSION } = await import('../ai-citizen/local-model.mjs');
  const { INPUT_SCHEMA } = await import('../ai-citizen/home-planner.mjs');
  const v4 = JSON.parse(readFileSync(join(dirname(CONTRACT_V2_PATH), 'experiment-contract-v4.json'), 'utf8'));
  assert.equal(v4.basedOn, 'experiment-contract-v3');
  assert.equal(v4.versions.promptVersion, 'home-planner-prompt-v8', 'v4 는 8단계 당시 값 그대로 보존 (경험 활용부터 프롬프트 v9 → 계약 v6)');
  assert.notEqual(PROMPT_VERSION, v4.versions.promptVersion);
  assert.equal(v4.versions.inputSchemaVersion, 'home-planner-input-v3', 'v4 는 8단계 당시 값 그대로 보존 (운영 1회부터 입력 v4 → 계약 v5)');
  assert.notEqual(INPUT_SCHEMA, v4.versions.inputSchemaVersion);
  assert.deepEqual(v4.citizens.map((c) => c.displayName), ['신일', '세연', '진우']);
  assert.ok(v4.citizens.every((c) => c.goalType === 'HOME_OWNER' && c.goalKey === 'long.home'));
  assert.equal(v4.allowlist.default, 'OFF');
  assert.equal(v4.allowlist.production, 'ACTIVE 차단 (prod 프로필 거절 · 실행기 격리 로컬 확인)');
  assert.deepEqual(v4.compare.states, ['short-500', 'short-1100', 'buy-enough', 'sold-out', 'no-income']);
  assert.equal(v4.compare.repeat, 3);
});

test('experiment-contract-v5 (운영 1회 ACTIVE): v4 를 바탕으로 · 실행 코드의 프롬프트 v8 · 입력 v4 · 신일 · 낚시 한 세션 · 실행 ID · 만료 30분', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { PROMPT_VERSION } = await import('../ai-citizen/local-model.mjs');
  const { INPUT_SCHEMA } = await import('../ai-citizen/home-planner.mjs');
  const { PROD_RUN_MAX_WINDOW_MS, PROD_RUN_SESSION_MS } = await import('../ai-citizen/shadow.mjs');
  const v5 = JSON.parse(readFileSync(join(dirname(CONTRACT_V2_PATH), 'experiment-contract-v5.json'), 'utf8'));
  assert.equal(v5.basedOn, 'experiment-contract-v4');
  assert.equal(v5.versions.promptVersion, 'home-planner-prompt-v8', 'v5 는 운영 1회 당시 값 그대로 보존 (경험 활용부터 계약 v6)');
  assert.notEqual(PROMPT_VERSION, v5.versions.promptVersion);
  assert.equal(v5.versions.inputSchemaVersion, 'home-planner-input-v4');
  assert.notEqual(INPUT_SCHEMA, v5.versions.inputSchemaVersion);
  assert.equal(v5.productionRun.activity, 'fishing');
  assert.equal(v5.productionRun.maxSessions, 1);
  assert.equal(v5.productionRun.maxWindowMinutes * 60_000, PROD_RUN_MAX_WINDOW_MS);
  assert.equal(v5.productionRun.sessionLimitMinutes * 60_000, PROD_RUN_SESSION_MS);
  assert.deepEqual(v5.productionRun.forbidden, ['sell', 'buy_property', 'loan', 'construction', 'other_assets']);
  assert.equal(v5.allowlist.default, 'OFF');
});

test('experiment-contract-v6 (경험 활용 · 목표 이어가기): v5 를 바탕으로 · 실행 코드의 프롬프트 v9 · 입력 v5 · 경험 한도가 코드와 같다 · 기본 OFF', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { PROMPT_VERSION } = await import('../ai-citizen/local-model.mjs');
  const { INPUT_SCHEMA } = await import('../ai-citizen/home-planner.mjs');
  const X = await import('../ai-citizen/experience.mjs');
  const v6 = JSON.parse(readFileSync(join(dirname(CONTRACT_V2_PATH), 'experiment-contract-v6.json'), 'utf8'));
  assert.equal(v6.basedOn, 'experiment-contract-v5');
  assert.equal(v6.versions.promptVersion, 'home-planner-prompt-v9', 'v6 은 경험 활용 당시 값 그대로 보존 (이유 활동 이름 수정부터 계약 v8)');
  assert.notEqual(PROMPT_VERSION, v6.versions.promptVersion);
  assert.equal(v6.versions.inputSchemaVersion, 'home-planner-input-v5', 'v6 는 경험 활용 당시 값 그대로 보존 (운영 단계부터 입력 v6 → 계약 v7)');
  assert.notEqual(INPUT_SCHEMA, v6.versions.inputSchemaVersion);
  assert.equal(v6.versions.experienceSchemaVersion, 'agent-experience-v1'); // v6 당시 (v7 부터 v2)
  assert.equal(v6.versions.experienceRecordVersion, X.EXPERIENCE_RECORD);
  assert.deepEqual(v6.versions.modelOptions, { format: 'json-schema', think: false, temperature: 0, seed: 42, num_predict: 400 });
  assert.equal(v6.experience.windowHours * 3_600_000, X.EXPERIENCE_WINDOW_MS);
  assert.equal(v6.experience.maxItems, X.EXPERIENCE_MAX);
  assert.equal(v6.experience.maxChars, X.EXPERIENCE_MAX_CHARS);
  for (const [cls, min] of Object.entries(v6.experience.blockMinutes)) assert.equal(X.BLOCK_MS[cls], min * 60_000, cls);
  for (const cls of v6.experience.noBlock) assert.equal(X.BLOCK_MS[cls], 0, cls);
  assert.equal(v6.allowlist.default, 'OFF');
});

test('experiment-contract-v7 (운영 단계 · 경험 v2): v6 를 바탕으로 · 코드의 프롬프트 v9 · 입력 v6 · 경험 v2 · 단계 계획 · 기본 OFF', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { PROMPT_VERSION } = await import('../ai-citizen/local-model.mjs');
  const { INPUT_SCHEMA } = await import('../ai-citizen/home-planner.mjs');
  const X = await import('../ai-citizen/experience.mjs');
  const A = await import('../ai-citizen/active.mjs');
  const S = await import('../ai-citizen/shadow.mjs');
  const v7 = JSON.parse(readFileSync(join(dirname(CONTRACT_V2_PATH), 'experiment-contract-v7.json'), 'utf8'));
  assert.equal(v7.basedOn, 'experiment-contract-v6');
  assert.equal(v7.versions.promptVersion, 'home-planner-prompt-v9', 'v7 은 운영 단계 당시 값 그대로 보존 (프롬프트 v10 부터 계약 v8)');
  assert.notEqual(PROMPT_VERSION, v7.versions.promptVersion);
  assert.equal(v7.versions.inputSchemaVersion, INPUT_SCHEMA);
  assert.equal(v7.versions.experienceSchemaVersion, X.EXPERIENCE_SCHEMA);
  assert.equal(v7.experience.maxItems, X.EXPERIENCE_MAX);
  assert.equal(v7.experience.maxChars, X.EXPERIENCE_MAX_CHARS);
  assert.equal(v7.experience.server.maxLimit, X.EXPERIENCE_FETCH_LIMIT);
  assert.deepEqual(Object.keys(A.PROD_STAGE_PLANS).sort(), ['buy', 'fishing', 'sell']);
  assert.deepEqual([...S.PROD_STAGES].sort(), ['buy', 'fishing', 'sell']);
  assert.equal(A.PLANS[v7.productionStages.sell.plan].maxActions, v7.productionStages.sell.maxSales);
  assert.equal(A.PLANS[v7.productionStages.buy.plan].maxPurchases, v7.productionStages.buy.maxPurchases);
  assert.equal(v7.productionStages.maxWindowMinutes * 60_000, S.PROD_RUN_MAX_WINDOW_MS);
  assert.equal(v7.productionStages.fishing.sessionLimitMinutes * 60_000, S.PROD_RUN_SESSION_MS);
  assert.equal(v7.productionStages.buy.defaultOff, true);
  assert.equal(v7.allowlist.default, 'OFF');
});

test('experiment-contract-v8 (세 시민 SHADOW · 프롬프트 v10): v7 을 바탕으로 · 코드의 프롬프트 v10 · 입력 v6 · 실행기 하나 · 판단 차례 기본값이 코드와 같다 · 기본 OFF', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { PROMPT_VERSION, MODEL_OPTIONS } = await import('../ai-citizen/local-model.mjs');
  const { INPUT_SCHEMA } = await import('../ai-citizen/home-planner.mjs');
  const { PLAN_DEFAULTS } = await import('../ai-citizen/plan-scheduler.mjs');
  const v8 = JSON.parse(readFileSync(join(dirname(CONTRACT_V2_PATH), 'experiment-contract-v8.json'), 'utf8'));
  assert.equal(v8.basedOn, 'experiment-contract-v7');
  assert.equal(v8.versions.promptVersion, PROMPT_VERSION);
  assert.equal(v8.versions.inputSchemaVersion, INPUT_SCHEMA);
  assert.deepEqual(v8.versions.modelOptions, { format: 'json-schema', think: false, temperature: MODEL_OPTIONS.temperature, seed: MODEL_OPTIONS.seed, num_predict: MODEL_OPTIONS.num_predict });
  assert.deepEqual(v8.threeCitizens.planScheduler, { ...PLAN_DEFAULTS });
  assert.equal(v8.threeCitizens.runners, 1);
  assert.equal(v8.threeCitizens.activeExpansion, false);
  assert.equal(v8.allowlist.default, 'OFF');
});
