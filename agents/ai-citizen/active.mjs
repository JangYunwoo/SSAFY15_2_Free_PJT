// ============================================================
//  AI 시민 자율계획 프로토타입 4단계: ACTIVE 한 번 실행 (신일 전용, 격리 로컬만)
//  설계: docs/agents/ai-citizen-active-one-action.md
//
//  로컬 Qwen 이 고른 돈벌이 행동 하나(낚시)를 하네스 · 서버 검증을 거쳐 기존 생활 루프로 실제 실행한다.
//
//  순서 (choose → Life.execute → settle):
//   1. 최신 world-state-v2 스냅샷 · 매물 읽기 (계정이 신일인지 다시 확인)
//   2. 허용 활동만 후보로 (낚시 하나, 방금 읽은 version 은 CHECK 반복 금지)
//   3. Qwen(프롬프트 v6 · JSON Schema · think false · temp 0 · seed 42)이 다음 행동 하나
//   4. home-plan-v1 · 이유 검증 (validatePlan · reasonProblem)
//   5. ACTIVE 대상 · 환경 · 활동 · 남은 횟수 확인 (여기서 막히면 규칙 행동 그대로, 판단은 RULE 로 기록)
//   6. 판단 기록: POST /api/v1/agent/decide shadow.executedPolicy=AI → 서버가 계정 · 활동 · 횟수 · 환경(prod 거절)을 한 번 더 확인
//   7. 최신 상태로 precheck (ledgerVersion · lease fencing token)
//   8~10. 생활 루프에 "AI 낚시" 할 일 하나를 넘긴다 → 기존 Life.execute · ActionTracker(correlationId · decisionId) ·
//        멱등 키 · 낚시 자리 lease · 이동 · 낚시 API(casts → claim)가 그대로 실행하고 서버 응답으로 성공 · 실패를 정한다
//   11~13. settle: 새 스냅샷을 읽어 전후를 비교하고 판단 결과에 붙인 뒤, 실행 권한을 끈다 (한 번만)
//
//  실행 횟수는 판단(6)이 서버에 남는 순간 쓴 것으로 본다: precheck 거절 · 실행 실패여도 같은 실험에서 두 번째 AI 실행은 없다.
//  모델 오류 · 검증 실패 · 허용 밖 선택은 AI 판단을 남기지 않으므로 횟수를 쓰지 않고 규칙 행동으로 돌아간다.
// ============================================================
import { randomUUID } from 'node:crypto';
import { buildPlannerInput } from './home-planner.mjs';
import { MAX_RETRIES, askPlanner, plannerClient } from './local-model.mjs';
import {
  SHADOW_ALLOWED_CALLS, ShadowObserver, ShadowWriteBlocked, activeEnvOf, decideBodyOf, resolveShadowMode, shadowConfigOf,
  shadowRecordOf, toolOfRule,
} from './shadow.mjs';

/** 이번 단계에서 실행할 수 있는 돈벌이 활동의 상한 (서버 AgentAiCitizenActive.CODE_ACTIVITIES 와 같음) */
export const ACTIVE_ACTIVITIES = Object.freeze(['fishing']);
/** 한 실험에서 AI 가 실제로 실행하는 횟수 (서버 max-runs 상한과 같음) */
export const ACTIVE_MAX_RUNS = 1;

/** ACTIVE 관찰자가 부를 수 있는 요청: Shadow 의 읽기 · 판단 기록 + precheck + 그 판단의 결과 (실행 자체는 Life 가 기존 API 로) */
export const ACTIVE_ALLOWED_CALLS = Object.freeze([...SHADOW_ALLOWED_CALLS, 'POST /api/v1/agent/actions/precheck']);
const RESULT_CALL = /^POST \/api\/v1\/agent\/decisions\/\d+\/result$/;

export function activeApi(api) {
  return async (method, path, body) => {
    const call = `${String(method).toUpperCase()} ${String(path).split('?')[0]}`;
    if (!ACTIVE_ALLOWED_CALLS.includes(call) && !RESULT_CALL.test(call)) throw new ShadowWriteBlocked(method, path);
    return api(method, path, body);
  };
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
/** 스냅샷에서 결과 비교에 쓰는 사실만 */
export function factsOf(snap) {
  return {
    version: num(snap?.version), ledgerVersion: num(snap?.sourceVersions?.ledger),
    coins: num(snap?.economy?.coins), residentialHomes: num(snap?.economy?.residentialHomes), homes: num(snap?.economy?.homes),
    loans: num(snap?.economy?.debt?.loans), fishOwned: num(snap?.content?.fishing?.owned), placeId: snap?.presence?.placeId ?? null,
  };
}

/**
 * ACTIVE 판정: 검증을 통과한 WORK(허용 활동) 하나만 실행 후보. 그 밖(구매 · 대출 · 이동 · 상태 확인 · 보고 · 다른 활동)은 코드와 함께 거절.
 * @returns {{ ok: boolean, code: string|null }}
 */
export function activeGateOf(record, activity) {
  if (!record.ai.valid) return { ok: false, code: record.ai.code ?? 'MODEL_ERROR' };
  if (record.ai.action !== 'WORK') return { ok: false, code: 'ACTIVE_ACTION_NOT_ALLOWED' };
  if (record.ai.arguments?.activity !== activity) return { ok: false, code: 'ACTIVE_ACTIVITY_NOT_ALLOWED' };
  return { ok: true, code: null };
}

export class ActiveController {
  constructor({ api, card = {}, config, activeEnv, client = null, uuid = randomUUID, now = () => Date.now(), log = () => {},
    fencingToken = () => null, maxRetries = MAX_RETRIES }) {
    this.api = activeApi(api);
    this.card = card;
    this.config = config;
    this.activeEnv = activeEnv;
    this.activity = ACTIVE_ACTIVITIES.includes(config.activeActivity) ? config.activeActivity : null;
    this.client = client ?? plannerClient({ base: config.base, model: config.model, timeoutMs: config.timeoutMs });
    Object.assign(this, { uuid, now, log, fencingToken, maxRetries });
    this.status = this.activity ? resolveShadowMode({ ...config, activeEnv }) : { mode: 'OFF', code: 'ACTIVE_ACTIVITY_NOT_ALLOWED' };
    this.remaining = ACTIVE_MAX_RUNS;
    this.busy = false;
    this.pending = null;   // 실행 중인 AI 할 일 (settle 에서 닫음)
    this.runs = [];        // 끝난 AI 실행 요약 (원문 없음)
    this.stats = { asked: 0, fallbacks: 0, decided: 0, prechecked: 0, executed: 0 };
  }

  /** 지금 AI 판단을 받아 실행할 수 있는가 (Life 가 본다) */
  get active() { return this.status.mode === 'ACTIVE' && this.remaining > 0 && !this.busy && !this.pending; }
  get enabled() { return this.active; }

  newCorrelationId() { return this.uuid(); }

  /** 로그인 계정 확인 (Shadow 와 같음). 신일이 아니면 꺼지고 false */
  identify(playerId) {
    if (playerId == null || playerId === '') return this.status.mode === 'ACTIVE';
    this.status = resolveShadowMode({ ...this.config, activeEnv: this.activeEnv, playerId: String(playerId) });
    if (this.status.mode !== 'ACTIVE') this.log(`ACTIVE 꺼짐: ${this.status.code}`);
    return this.status.mode === 'ACTIVE';
  }

  /** 새 AI 실행을 막는다 (OFF 전환 · 한도 소진 · 서버 거절). 이미 시작한 행동은 Life 의 기존 종료 계약대로 끝난다 */
  stop(code) {
    this.remaining = 0;
    if (this.status.mode !== 'OFF') this.log(`ACTIVE 끔: ${code}`);
    this.status = { mode: 'OFF', code };
  }

  /** Shadow 와의 호환 (ACTIVE 는 기다리는 판 choose 를 쓴다) */
  observe(rule) { return rule; }

  /**
   * 규칙 선택 하나를 받아, 조건이 모두 맞으면 AI 할 일(같은 Life 실행 경로)을, 아니면 규칙 선택을 그대로 돌려준다.
   * 어떤 실패도 던지지 않는다 (생활 루프는 멈추지 않음).
   */
  async choose(rule, { correlationId = this.newCorrelationId() } = {}) {
    if (!this.active || !rule?.pick) return rule;
    this.busy = true;
    try { return await this.decide(rule, correlationId); }
    catch (e) { this.stats.fallbacks++; this.log(`ACTIVE 판단 실패 → 규칙 행동 (${e?.code ?? e?.message ?? e})`); return rule; }
    finally { this.busy = false; }
  }

  async decide(rule, correlationId) {
    // 1. 최신 스냅샷 · 계정
    const snap = await this.api('GET', '/api/v1/agent/world-snapshot');
    if (!snap?.ok || snap.json?.schema !== 'world-state-v2') throw Object.assign(new Error('스냅샷 없음'), { code: 'SNAPSHOT_UNAVAILABLE' });
    if (!this.identify(snap.json.identity?.playerId ?? '')) return rule;
    const props = await this.api('GET', '/api/v1/properties');
    // 2. 허용 활동만 후보 · 방금 읽은 version 은 확인했다고 본다 (CHECK 반복 금지) · 이동 후보 없음
    const before = factsOf(snap.json);
    const input = buildPlannerInput({ snapshot: snap.json, properties: props?.ok ? (props.json?.items ?? []) : [], card: this.card,
      targetHomeId: this.config.targetHomeId, activities: [this.activity], places: [],
      lastCheck: { worldStateVersion: before.version, ledgerVersion: before.ledgerVersion }, now: this.now() });
    // 3 · 4. 모델 + 검증
    this.stats.asked++;
    let asked;
    try { asked = await askPlanner(input, this.client, { maxRetries: this.maxRetries, now: this.now }); }
    catch (e) { asked = { verdict: { executed: false, fallback: 'RULE', code: e?.code ?? 'MODEL_ERROR' }, jsonParsed: false, latencyMs: 0, retries: 0, modelCalls: 1, proposed: null }; }
    const record = shadowRecordOf({ input, rule, ruleTool: toolOfRule(rule.pick, rule.arguments), asked, correlationId, model: this.client?.model ?? null });
    // 5. ACTIVE 판정 (막히면 규칙 행동 · RULE 기록 · 횟수 그대로)
    const gate = activeGateOf(record, this.activity);
    if (!gate.ok) {
      this.stats.fallbacks++;
      record.fallback = { used: true, code: gate.code };
      await this.api('POST', '/api/v1/agent/decide', decideBodyOf(record, rule)).catch(() => null);
      this.log(`ACTIVE: AI ${record.ai.action ?? '-'} 실행 안 함 (${gate.code}) → 규칙 ${rule.pick}`);
      return rule;
    }
    // 6. AI 실행 판단 기록 (서버가 계정 · 활동 · 횟수 · 환경을 다시 확인). 남는 순간 횟수를 쓴다
    record.executedPolicy = 'AI';
    record.fallback = { used: false, code: null };
    const res = await this.api('POST', '/api/v1/agent/decide', decideBodyOf(record, rule));
    if (!res?.ok || !res.json?.id || res.json.executedPolicy !== 'AI') {
      const code = res?.json?.code ?? `HTTP_${res?.status ?? 'NETWORK'}`;
      this.stats.fallbacks++;
      if (['ACTIVE_LIMIT_REACHED', 'ACTIVE_NOT_TARGET', 'SHADOW_EXECUTION_FORBIDDEN', 'ACTIVE_ACTION_NOT_ALLOWED'].includes(code)) this.stop(code);
      this.log(`ACTIVE: 서버가 AI 실행 판단을 받지 않음 (${code}) → 규칙 ${rule.pick}`);
      return rule;
    }
    const decisionId = res.json.id;
    this.remaining--;
    this.stats.decided++;
    // 7. 최신 상태로 precheck (판단 뒤 원장이 바뀌었거나 lease 가 넘어갔으면 실행하지 않음)
    const pre = await this.api('POST', '/api/v1/agent/actions/precheck', { activity: this.activity, ledgerVersion: before.ledgerVersion,
      cost: 0, ...(Number.isFinite(this.fencingToken()) ? { fencingToken: this.fencingToken() } : {}) }).catch(() => null);
    if (pre?.json?.verdict !== 'READY') {
      const code = pre?.json?.code ?? (pre?.ok === false ? `HTTP_${pre.status}` : 'PRECHECK_UNAVAILABLE');
      this.stats.fallbacks++;
      await this.api('POST', `/api/v1/agent/decisions/${decisionId}/result`, { result: `ACTIVE precheck 거절: ${code} — 실행하지 않음`,
        outcome: 'skipped', failureCode: code }).catch(() => null);
      this.runs.push({ decisionId, correlationId, executed: false, code, before });
      this.stop('ACTIVE_RUN_USED');
      this.log(`ACTIVE: precheck ${pre?.json?.verdict ?? '-'} ${code} → 실행 안 함 · 규칙 ${rule.pick}`);
      return rule;
    }
    this.stats.prechecked++;
    // 8~10. 기존 생활 루프 실행 경로로 넘긴다 (출처 ai · 판단 id · correlationId · 끊지 않고 끝까지 한 번)
    this.pending = { decisionId, correlationId, before, ledgerChecked: pre.json.ledgerVersion ?? before.ledgerVersion, reason: record.ai.reasonSummary };
    this.log(`ACTIVE: AI 선택 ${this.activity} 실행 (판단 ${decisionId}, precheck READY) — "${record.ai.reasonSummary}"`);
    return { pick: this.activity, by: 'ai', why: record.ai.reasonSummary ?? 'AI 선택', reasonCode: 'AI_SELECTED', decisionId, active: true };
  }

  /**
   * Life.execute 가 AI 할 일을 끝낸 뒤 부른다. 새 스냅샷을 읽어 전후를 비교하고, 판단 결과 글을 만든다 (Life 가 판단 결과로 보냄).
   * 실행 권한은 여기서 끈다. 낚시의 결과는 물고기 획득이다. 보유금은 판매가 아니라 서버 원장 그대로 적는다
   * (격리 실행에서 첫 포획 도감 보상 FISH_COLLECTION_REWARD 가 claim 마다 들어옴 — 실행기가 판매 수익으로 세지 않는다).
   */
  async settle(task, result) {
    const p = this.pending;
    if (!task?.active || !p || task.decisionId !== p.decisionId) return result;
    this.pending = null;
    this.stats.executed++;
    let after = null;
    try {
      const snap = await this.api('GET', '/api/v1/agent/world-snapshot');
      if (snap?.ok && snap.json?.schema === 'world-state-v2') after = factsOf(snap.json);
    } catch { /* 결과 비교 없이 기록 */ }
    const caught = Number(result?.count) || 0;
    const ok = !(result?.ok === false || result?.failure);
    const fishDelta = after && p.before.fishOwned != null && after.fishOwned != null ? after.fishOwned - p.before.fishOwned : null;
    const run = { decisionId: p.decisionId, correlationId: p.correlationId, executed: true, ok, failure: result?.failure ?? null,
      caught, fishDelta, before: p.before, after, fishMatch: fishDelta === null ? null : fishDelta === caught };
    this.runs.push(run);
    this.stop('ACTIVE_RUN_USED');
    const fact = after
      ? ` · 서버 보유 물고기 ${p.before.fishOwned}→${after.fishOwned} · 보유금 ${p.before.coins}→${after.coins} (판매 아님 · 서버 원장 변화 ${after.coins - p.before.coins >= 0 ? '+' : ''}${after.coins - p.before.coins}, 도감 보상 등) · version ${p.before.version}→${after.version}`
      : ' · 새 스냅샷 없음';
    const summary = `AI 낚시 ${ok ? '완료' : `실패(${result?.failure})`}: 잡은 물고기 ${caught}마리${fact}${run.fishMatch === false ? ' · 물고기 수 불일치' : ''}`;
    this.log(`ACTIVE 결과: ${summary}`);
    return { ...result, summary: summary.slice(0, 300) };
  }
}

/**
 * 실행기용: 설정이 OFF · 잘못된 값이면 null, SHADOW 면 기존 ShadowObserver, ACTIVE 면 환경 확인이 통과할 때만 ActiveController.
 * ACTIVE 인데 환경 확인(AI_CITIZEN_ACTIVE_ENV=isolated-local · 로컬 게임 서버)이 실패하면 OFF.
 */
export function aiCitizenFor({ env = process.env, api, card, base = '', log = () => {}, client = null, places = [], fencingToken = () => null } = {}) {
  const config = shadowConfigOf(env);
  const activeEnv = activeEnvOf({ env, base });
  const status = resolveShadowMode({ ...config, activeEnv });
  if (status.mode === 'OFF') {
    if (status.code !== 'MODE_OFF') log(`AI 시민 모드 ${String(config.requested)} → OFF (${status.code})`);
    return null;
  }
  try {
    if (status.mode === 'SHADOW') return new ShadowObserver({ api, card, config, client, log, places });
    const c = new ActiveController({ api, card, config, activeEnv, client, log, fencingToken });
    if (c.status.mode !== 'ACTIVE') { log(`AI 시민 ACTIVE → OFF (${c.status.code})`); return null; }
    log(`AI 시민 ACTIVE (격리 로컬 · ${c.activity} 한 번)`);
    return c;
  } catch (e) { // 원격 모델 주소 등 → 기존 동작 그대로
    log(`AI 시민 ${status.mode} 끔: ${e.message}`);
    return null;
  }
}
