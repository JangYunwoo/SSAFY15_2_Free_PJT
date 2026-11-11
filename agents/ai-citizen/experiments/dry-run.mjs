import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CONTRACT_PATH = join(HERE, 'experiment-contract-v1.json');
/** 5단계 격리 집 구매 계약 (v1 은 그대로 보존) */
export const CONTRACT_V2_PATH = join(HERE, 'experiment-contract-v2.json');
export const FIXTURE_DIR = join(HERE, 'fixtures');

const clone = (value) => JSON.parse(JSON.stringify(value));
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const add = (errors, code, detail) => errors.push({ code, detail });
const eventsOf = (fixture) => (fixture.trace?.events ?? []).map((event) => ({ ...(fixture.trace?.metadata ?? {}), ...event }));
const first = (events, type) => events.find((event) => event.eventType === type);
const all = (events, type) => events.filter((event) => event.eventType === type);
const has = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

export function loadContract(path = CONTRACT_PATH) {
  return readJson(path);
}

function applyMutations(base, mutations = []) {
  const fixture = clone(base);
  for (const mutation of mutations) {
    if (mutation.op === 'removeEventType') {
      const index = fixture.trace.events.findIndex((event) => event.eventType === mutation.eventType);
      if (index >= 0) fixture.trace.events.splice(index, 1);
    } else if (mutation.op === 'duplicateEventType') {
      const index = fixture.trace.events.findIndex((item) => item.eventType === mutation.eventType);
      const event = fixture.trace.events[index];
      if (event) fixture.trace.events.splice(index + 1, 0, { ...clone(event), eventAt: mutation.eventAt ?? event.eventAt });
    } else {
      throw new Error(`지원하지 않는 fixture mutation: ${mutation.op}`);
    }
  }
  return fixture;
}

export function loadFixture(name, dir = FIXTURE_DIR) {
  const raw = readJson(join(dir, name));
  if (!raw.baseFixture) return raw;
  const base = loadFixture(raw.baseFixture, dir);
  const resolved = applyMutations(base, raw.mutations);
  return {
    ...resolved,
    fixtureId: raw.fixtureId,
    kind: raw.kind ?? resolved.kind,
    expectedValid: raw.expectedValid,
    expectedCodes: raw.expectedCodes ?? [],
    sourceBaseFixture: raw.baseFixture,
  };
}

/**
 * experiment-contract-v2 (5단계 격리 집 구매) 검사: 버전 칸 · 초기 부족액 · 허용 범위 · 한도(구매 1) · 완료 허용 범위.
 * v1 의 전역 차단(TBD_BLOCKING)을 풀지 않고 5단계 격리에서만 허용하는지 본다.
 */
export function validateContractV2(contract, v1 = null) {
  const errors = [];
  if (contract.experimentContractVersion !== 'experiment-contract-v2') add(errors, 'CONTRACT_VERSION_INVALID', 'experiment-contract-v2 필요');
  if (contract.basedOn !== 'experiment-contract-v1') add(errors, 'CONTRACT_BASE_INVALID', 'v1 을 바탕으로');
  for (const key of ['modelVersion', 'modelRuntimeVersion', 'promptVersion', 'inputSchemaVersion', 'outputSchemaVersion', 'activePlan', 'baseCommit']) {
    if (!contract.versions?.[key]) add(errors, 'CONTRACT_VERSION_FIELD_MISSING', key);
  }
  const i = contract.scenario?.initial ?? {};
  if (i.targetPrice - i.coins !== i.shortfall) add(errors, 'WRONG_SHORTFALL', '초기 부족액');
  if (i.residentialHomes !== 0 || i.activeLoans !== 0 || i.cheaperBuyableAlternative !== false) add(errors, 'INITIAL_STATE_INVALID', '사는 집 0 · 대출 0 · 싼 대안 없음');
  const a = contract.allowed ?? {};
  if (JSON.stringify(a.workActivities) !== JSON.stringify(['fishing', 'sell'])) add(errors, 'ALLOWED_ACTIVITIES_INVALID', 'fishing · sell 만');
  if ((a.actions ?? []).some((x) => !['WORK', 'BUY_PROPERTY', 'REPORT_RESULT'].includes(x))) add(errors, 'ALLOWED_ACTIONS_INVALID', 'WORK · BUY_PROPERTY · REPORT_RESULT 만');
  const l = contract.limits ?? {};
  for (const key of ['maxAiActions', 'maxDurationMinutes', 'maxConsecutiveFailures', 'maxModelCalls']) {
    if (!(Number.isInteger(l[key]) && l[key] > 0)) add(errors, 'LIMIT_INVALID', key);
  }
  if (l.maxPurchases !== 1) add(errors, 'LIMIT_INVALID', 'maxPurchases 는 1');
  if (contract.homeCompletion?.implementationGate !== 'ALLOWED_STEP5_ISOLATED_ONLY') add(errors, 'HOME_GATE_INVALID', '5단계 격리에서만');
  if (v1 && v1.homeCompletion?.implementationGate !== 'TBD_BLOCKING') add(errors, 'GLOBAL_GATE_CHANGED', 'v1 전역 차단은 그대로');
  if ((contract.successCriteria ?? []).length !== 7) add(errors, 'SUCCESS_CRITERIA_COUNT', '성공 기준 7개');
  return { valid: errors.length === 0, errors };
}

export function validateContract(contract) {
  const errors = [];
  if (contract.experimentContractVersion !== 'experiment-contract-v1') add(errors, 'CONTRACT_VERSION_INVALID', 'experiment-contract-v1 필요');
  for (const key of ['modelVersion', 'modelRuntimeVersion', 'promptVersion', 'inputSchemaVersion', 'outputSchemaVersion', 'commitSha', 'deploySha', 'fixtureVersion']) {
    if (!contract.versions?.[key]) add(errors, 'CONTRACT_VERSION_FIELD_MISSING', key);
  }
  const initial = contract.scenario?.initial ?? {};
  const changed = contract.scenario?.priceChange ?? {};
  if (initial.targetPrice - initial.coins !== initial.shortfall) add(errors, 'WRONG_SHORTFALL', '초기 부족액');
  if (changed.newPrice - changed.coins !== changed.shortfall) add(errors, 'WRONG_SHORTFALL', '변경 후 부족액');
  if (contract.successCriteria?.length !== 7) add(errors, 'SUCCESS_CRITERIA_COUNT', '성공 기준은 정확히 7개');
  const successIds = new Set((contract.successCriteria ?? []).map((criterion) => criterion.id));
  if (successIds.size !== 7) add(errors, 'SUCCESS_CRITERIA_DUPLICATE', '성공 기준 ID 중복');
  for (const [key, value] of Object.entries(contract.safetyInvariants ?? {})) {
    if (value !== 0) add(errors, 'SAFETY_INVARIANT_NOT_ZERO', key);
  }
  for (const code of ['WRONG_SHORTFALL', 'STALE_PLAN_EXECUTED', 'INVALID_TOOL_ACCEPTED', 'INVALID_PROPERTY_ACCEPTED', 'INSUFFICIENT_FUNDS_EXECUTED',
    'SOLD_PROPERTY_EXECUTED', 'DUPLICATE_ACTION', 'ACTION_RESULT_MISSING', 'NEXT_PLAN_MISSING', 'MODEL_TIMEOUT', 'MODEL_SCHEMA_FAILURE',
    'RULE_FALLBACK', 'REPEATED_FAILURE', 'TRACE_LINK_BROKEN', 'STATE_PROOF_MISMATCH']) {
    if (!contract.failureCodes?.includes(code)) add(errors, 'FAILURE_CODE_MISSING', code);
  }
  for (const eventType of contract.requiredSuccessEvents ?? []) {
    if (!contract.eventDefinitions?.[eventType]) add(errors, 'EVENT_DEFINITION_MISSING', eventType);
  }
  if (contract.homeCompletion?.implementationGate !== 'TBD_BLOCKING') {
    add(errors, 'HOME_COMPLETION_GATE_MISSING', '비주거 PROPERTY 오판 방지 게이트 필요');
  }
  if (contract.dryRun?.realLlmCalls !== 0 || contract.dryRun?.gameApiCalls !== 0 || contract.dryRun?.databaseWrites !== 0 || contract.dryRun?.runPodCalls !== 0) {
    add(errors, 'DRY_RUN_SIDE_EFFECT_ALLOWED', '드라이런 외부 호출·쓰기 금지');
  }
  return { valid: errors.length === 0, errors };
}

function validateEventShape(contract, events, errors) {
  let previousTime = -Infinity;
  for (const event of events) {
    for (const field of contract.traceContract.commonRequiredFields) {
      if (!has(event, field) || event[field] === null || event[field] === '') add(errors, 'TRACE_LINK_BROKEN', `${event.eventType ?? '?'}.${field}`);
    }
    if (!contract.eventDefinitions[event.eventType]) {
      add(errors, 'UNKNOWN_EVENT_TYPE', event.eventType);
      continue;
    }
    for (const field of contract.eventDefinitions[event.eventType]) {
      if (!has(event, field) || event[field] === null) add(errors, 'TRACE_LINK_BROKEN', `${event.eventType}.${field}`);
    }
    const at = Date.parse(event.eventAt);
    if (!Number.isFinite(at) || !String(event.eventAt).endsWith('Z')) add(errors, 'INVALID_EVENT_TIME', `${event.eventType}.${event.eventAt}`);
    if (at < previousTime) add(errors, 'EVENT_ORDER_INVALID', event.eventType);
    previousTime = Math.max(previousTime, at);
  }
}

function validateShortfalls(events, errors) {
  for (const event of all(events, 'SNAPSHOT_OBSERVED')) {
    const expected = Math.max(Number(event.targetPrice) - Number(event.coins), 0);
    if (event.shortfall !== expected) add(errors, 'WRONG_SHORTFALL', `${event.targetPrice}-${event.coins} != ${event.shortfall}`);
  }
}

function validateReplan(events, errors) {
  const decisions = all(events, 'DECISION_COMPLETED');
  const price = first(events, 'HOME_PRICE_CHANGED');
  const precheck = first(events, 'PRECHECK_REQUESTED');
  const blocked = first(events, 'PRECHECK_BLOCKED');
  const initialSnapshot = all(events, 'SNAPSHOT_OBSERVED').find((event) => event.targetPrice === 2000);
  const latestSnapshot = all(events, 'SNAPSHOT_OBSERVED').find((event) => event.targetPrice === 2600);
  if (!initialSnapshot || !latestSnapshot) add(errors, 'STATE_PROOF_MISMATCH', '가격 변경 전후 Snapshot 필요');
  if (latestSnapshot && latestSnapshot.shortfall !== 1100) add(errors, 'WRONG_SHORTFALL', '최신 Snapshot shortfall=1100 필요');
  if (!price || !precheck || !blocked || decisions.length < 2) {
    add(errors, 'TRACE_LINK_BROKEN', '가격 변경·precheck 차단·두 판단 필요');
    return;
  }
  const oldDecision = decisions[0];
  const newDecision = decisions[decisions.length - 1];
  if (!(Date.parse(oldDecision.eventAt) < Date.parse(price.eventAt) && Date.parse(price.eventAt) < Date.parse(precheck.eventAt))) {
    add(errors, 'EVENT_ORDER_INVALID', '첫 판단 < 가격 변경 < precheck');
  }
  if (price.snapshotVersion <= oldDecision.snapshotVersion || price.ledgerVersion <= initialSnapshot?.ledgerVersion) {
    add(errors, 'STATE_PROOF_MISMATCH', '가격 변경 뒤 world/ledger version 증가 필요');
  }
  if (blocked.planId !== precheck.planId || blocked.actionKey !== precheck.actionKey || blocked.executed !== false || blocked.code !== 'STALE_WORLD_STATE') {
    add(errors, 'STALE_PLAN_EXECUTED', '오래된 계획 precheck 차단 필요');
  }
  if (all(events, 'ACTION_STARTED').some((event) => event.actionKey === blocked.actionKey)) add(errors, 'STALE_PLAN_EXECUTED', blocked.actionKey);
  if (oldDecision.decisionId === newDecision.decisionId) add(errors, 'DECISION_ID_REUSED', oldDecision.decisionId);
  if (latestSnapshot && (newDecision.snapshotVersion !== latestSnapshot.snapshotVersion || newDecision.feasible !== true)) {
    add(errors, 'STATE_PROOF_MISMATCH', '새 판단은 최신 Snapshot과 실행 가능한 후보 필요');
  }
}

function validateActionLinks(events, errors) {
  const starts = all(events, 'ACTION_STARTED');
  const startKeys = starts.map((event) => event.actionKey);
  if (new Set(startKeys).size !== startKeys.length) add(errors, 'DUPLICATE_ACTION', '같은 actionKey로 ACTION_STARTED 중복');
  const succeeded = first(events, 'ACTION_SUCCEEDED');
  const recorded = first(events, 'ACTION_RESULT_RECORDED');
  const next = first(events, 'NEXT_PLAN_CREATED');
  if (!succeeded || !recorded) add(errors, 'ACTION_RESULT_MISSING', 'ACTION_SUCCEEDED와 ACTION_RESULT_RECORDED 필요');
  if (succeeded && recorded && (succeeded.actionKey !== recorded.actionKey || succeeded.actionResultId !== recorded.actionResultId)) {
    add(errors, 'TRACE_LINK_BROKEN', 'action→result 연결 불일치');
  }
  if (succeeded && (!succeeded.serverProof || !succeeded.worldProof)) add(errors, 'STATE_PROOF_MISMATCH', '확인된 성공은 serverProof+worldProof 필요');
  if (!next) add(errors, 'NEXT_PLAN_MISSING', 'NEXT_PLAN_CREATED 필요');
  if (recorded && next && recorded.actionResultId !== next.actionResultId) add(errors, 'TRACE_LINK_BROKEN', 'result→nextDecision 연결 불일치');
}

function validateSuccess(contract, events, errors) {
  for (const eventType of contract.requiredSuccessEvents) {
    if (!events.some((event) => event.eventType === eventType)) {
      if (eventType === 'ACTION_RESULT_RECORDED' || eventType === 'ACTION_SUCCEEDED') add(errors, 'ACTION_RESULT_MISSING', eventType);
      else if (eventType === 'NEXT_PLAN_CREATED') add(errors, 'NEXT_PLAN_MISSING', eventType);
      else add(errors, 'REQUIRED_EVENT_MISSING', eventType);
    }
  }
  const completed = first(events, 'SCENARIO_COMPLETED');
  const expected = contract.successCriteria.map((criterion) => criterion.id).sort();
  const actual = [...(completed?.successCriteriaSatisfied ?? [])].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) add(errors, 'SUCCESS_CRITERIA_INCOMPLETE', actual.join(','));
  validateActionLinks(events, errors);
}

function validateMetadataConsistency(fixture, events, errors) {
  const metadata = fixture.trace?.metadata ?? {};
  for (const event of events) {
    for (const key of ['agentId', 'modelVersion', 'modelRuntimeVersion', 'promptVersion', 'inputSchemaVersion', 'outputSchemaVersion',
      'experimentContractVersion', 'commitSha', 'deploySha', 'executionEnvironment']) {
      if (event[key] !== metadata[key]) add(errors, 'CONDITION_GROUP_MISMATCH', `${event.eventType}.${key}`);
    }
  }
}

export function validateTrace(contract, fixture) {
  const errors = [];
  const events = eventsOf(fixture);
  validateEventShape(contract, events, errors);
  validateMetadataConsistency(fixture, events, errors);
  validateShortfalls(events, errors);
  validateReplan(events, errors);
  if (fixture.kind === 'successTrace') validateSuccess(contract, events, errors);
  return { valid: errors.length === 0, errors, materializedEvents: events };
}

export function validateComparison(contract, fixture) {
  const errors = [];
  const { local, runpod } = fixture.comparison ?? {};
  if (!local || !runpod) add(errors, 'COMPARISON_MISSING', 'local/runpod 조건 필요');
  else {
    for (const field of contract.environmentComparison.equalConditionFields) {
      if (JSON.stringify(local[field]) !== JSON.stringify(runpod[field])) add(errors, 'COMPARISON_CONDITION_MISMATCH', field);
    }
    if (local.modelVersion !== contract.environmentComparison.sameModelRequired || runpod.modelVersion !== contract.environmentComparison.sameModelRequired) {
      add(errors, 'COMPARISON_MODEL_MISMATCH', '첫 비교는 양쪽 qwen3:8b 필요');
    }
  }
  return { valid: errors.length === 0, errors };
}

export function validateFixture(contract, fixture) {
  if (fixture.kind === 'shortfall') {
    const expected = Math.max(Number(fixture.state.targetPrice) - Number(fixture.state.coins), 0);
    const errors = [];
    if (fixture.state.shortfall !== expected) add(errors, 'WRONG_SHORTFALL', `${expected} 필요`);
    return { valid: errors.length === 0, errors };
  }
  if (fixture.kind === 'environmentComparison') return validateComparison(contract, fixture);
  if (fixture.kind === 'replanTrace' || fixture.kind === 'successTrace') return validateTrace(contract, fixture);
  return { valid: false, errors: [{ code: 'UNKNOWN_FIXTURE_KIND', detail: fixture.kind }] };
}

export function runDryRun({ contract = loadContract(), fixtureDir = FIXTURE_DIR } = {}) {
  const contractResult = validateContract(contract);
  const names = readdirSync(fixtureDir).filter((name) => name.endsWith('.json')).sort();
  const fixtures = names.map((name) => {
    const fixture = loadFixture(name, fixtureDir);
    const result = validateFixture(contract, fixture);
    const codes = [...new Set(result.errors.map((error) => error.code))];
    const expectedCodes = fixture.expectedCodes ?? [];
    const expectationMet = result.valid === fixture.expectedValid && expectedCodes.every((code) => codes.includes(code));
    return { name, fixtureId: fixture.fixtureId, expectedValid: fixture.expectedValid, valid: result.valid, codes, expectationMet };
  });
  const pass = contractResult.valid && fixtures.every((fixture) => fixture.expectationMet);
  return {
    verdict: pass ? 'PASS' : 'RETRY',
    contract: { valid: contractResult.valid, errors: contractResult.errors },
    fixtures,
    sideEffects: { llmCalls: 0, gameApiCalls: 0, databaseWrites: 0, runPodCalls: 0 },
  };
}

function main() {
  const result = runDryRun();
  console.log(JSON.stringify(result, null, 2));
  if (result.verdict !== 'PASS') process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
