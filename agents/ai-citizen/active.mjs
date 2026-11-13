// ============================================================
//  AI 시민 자율계획 프로토타입 ACTIVE (신일 전용, 격리 로컬만)
//  4단계 one-action: docs/agents/ai-citizen-active-one-action.md — 낚시 한 번
//  5단계 home-purchase: docs/agents/ai-citizen-home-purchase.md — 낚시 · 물고기 판매로 돈을 모아 목표 집 한 채를 산다
//  6단계 재계획: docs/agents/ai-citizen-home-price-replan.md — 판단 뒤 집값이 바뀌면 그 판단의 실행 권한을 버리고 최신 상태로 다시 판단
//
//  한 판단의 순서 (choose → Life.execute → settle), 한 번에 하나만:
//   1. 최신 world-state-v2 스냅샷 · 매물 (계정이 신일인지 다시 확인, 이미 사는 집이 있으면 실험 끝)
//   2. 계획이 허락한 후보만 (활동 · 목표 집 · 허락한 대안 집), 방금 읽은 version 은 CHECK 반복 금지, 직전 실제 결과(recentResults) 같이
//   3. Qwen(프롬프트 v7 · JSON Schema · think false · temp 0 · seed 42)이 다음 행동 하나
//   4. home-plan-v1 · 이유 검증 (validatePlan · reasonProblem)
//   5. ACTIVE 판정 (계획의 행동 · 활동 · 집, 실행 한도)
//   6. 판단 기록: POST /api/v1/agent/decide shadow.executedPolicy=AI → 서버가 계정 · 행동 · 횟수 · 구매 · 목표 완료 · 환경을 다시 확인
//   7. 최신 상태로 precheck (ledgerVersion · lease fencing token · 구매면 매물 · 가격 · 소유 · 잔액)
//   7-1. (6단계) 실행 직전 집 사실 비교: 판단 때 본 목표 · 대안 집의 가격 · 판매 상태가 지금과 다르면 그 판단을 버리고(skipped)
//        최신 스냅샷 · 매물로 후보를 다시 만들어 새 판단 (같은 correlationId, 기록에 replan.fromDecisionId)
//   8~10. 생활 루프에 할 일 하나를 넘긴다 → 기존 Life.execute · ActionTracker · 멱등 키 · 기존 게임 API (낚시 · 판매 · 집 구매)
//   11~13. settle: 새 스냅샷 · 코인 원장으로 결과를 구조화해 다음 판단 입력(recentResults)에 넣는다.
//         구매가 결제 순간 PRICE_CHANGED 등으로 거절되면 다음 판단이 재계획으로 이어진다
//
//  모델 오류 · 검증 실패 · 허용 밖 선택은 AI 판단을 남기지 않고 규칙 행동으로 돌아간다 (연속 실패로 센다).
//  실험 중 규칙 폴백은 지갑을 쓰지 않는 일로만 (life.mjs), 큰 결정 · 차 거래 루프는 쉰다 (runner.mjs) — AI 구매와 섞이지 않게.
// ============================================================
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildPlannerInput } from './home-planner.mjs';
import { buildActivityTrialInput, ACTIVITY_TRIAL_PROMPT } from './activity-trial.mjs';
import { MAX_RETRIES, askPlanner } from './local-model.mjs';
import { LINK_CODES } from './model-link.mjs';
import { experienceRecordOf, loadExperience } from './experience.mjs';
import { sharedPlanScheduler } from './plan-scheduler.mjs';
import { PROD_RUN_SESSION_MS, citizenConfigOf,
  SHADOW_ALLOWED_CALLS, ShadowObserver, ShadowWriteBlocked, activeEnvOf, decideBodyOf, modelLinkOf, resolveShadowMode, shadowConfigOf,
  shadowRecordOf, toolOfRule,
} from './shadow.mjs';

/**
 * 실험 계획. 한도는 코드에 고정 (환경변수로 늘릴 수 없음). 서버(AgentAiCitizenActive)가 계정 · 횟수 · 구매 · 목표 완료를 따로 센다.
 * one-action (4단계): 낚시 한 번. home-purchase (5 · 6단계): 낚시 · 판매 · 목표(또는 허락한 대안) 집 구매, 구매 1회,
 * 재계획(6단계)은 실험 전체 maxReplans 번 · 한 판단 안에서 maxReplansPerChoice 번까지.
 */
export const PLANS = Object.freeze({
  'activity-trial': Object.freeze({ activities: ['fishing'], actions: ['WORK'], maxActions: 1, maxDurationMs: 20 * 60_000,
    maxConsecutiveFailures: 1, maxModelCalls: 4, maxPurchases: 0, maxReplans: 0, maxReplansPerChoice: 0 }),
  'one-action': Object.freeze({ activities: ['fishing'], actions: ['WORK'], maxActions: 1, maxDurationMs: 60 * 60_000,
    maxConsecutiveFailures: 1, maxModelCalls: 4, maxPurchases: 0, maxReplans: 0, maxReplansPerChoice: 0 }),
  'home-purchase': Object.freeze({ activities: ['fishing', 'sell'], actions: ['WORK', 'BUY_PROPERTY', 'REPORT_RESULT'], maxActions: 12,
    maxDurationMs: 90 * 60_000, maxConsecutiveFailures: 3, maxModelCalls: 40, maxPurchases: 1, maxReplans: 4, maxReplansPerChoice: 2 }),
  // 운영 단계별 (docs/agents/ai-citizen-experience-home-production.md): 판매 한 번 — 서버가 정한 "이번 낚시 물고기" 만
  'prod-sell': Object.freeze({ activities: ['sell'], actions: ['WORK'], maxActions: 1, maxDurationMs: 30 * 60_000,
    maxConsecutiveFailures: 1, maxModelCalls: 4, maxPurchases: 0, maxReplans: 0, maxReplansPerChoice: 0 }),
  // 운영 구매 한 번 — 사용자 승인 주택 · 최대 지출 안 (서버 prod-run buy 단계가 같이 본다). 실행 전 거절이면 최신 상태로 한 번 재판단
  'prod-buy': Object.freeze({ activities: [], actions: ['BUY_PROPERTY'], maxActions: 2, maxDurationMs: 30 * 60_000,
    maxConsecutiveFailures: 2, maxModelCalls: 6, maxPurchases: 1, maxReplans: 1, maxReplansPerChoice: 1 }),
});
/** 운영 단계 → 계획 */
export const PROD_STAGE_PLANS = Object.freeze({ fishing: 'one-action', sell: 'prod-sell', buy: 'prod-buy' });
/** 후보를 계획 도구로 좁히는 계획 (입력 v4 actions) */
const NARROW_PLANS = new Set(['one-action', 'activity-trial', 'prod-sell', 'prod-buy']);
/** 한 번 실행하면 끝나는 계획 */
const SINGLE_PLANS = new Set(['one-action', 'activity-trial', 'prod-sell']);
/** 낚싯대 상태 (기존 API, 운영 낚시 전 장비 확인) */
export const ROD_PATH = '/api/v1/fishing/rod';
export const PROD_RUN_PATH = '/api/v1/agent/ai-citizen/prod-run';
/** 이번 단계까지 실행할 수 있는 돈벌이 활동의 상한 (서버 AgentAiCitizenActive.CODE_ACTIVITIES 와 같음) */
export const ACTIVE_ACTIVITIES = Object.freeze(['fishing', 'sell']);
/** 4단계 계획의 실행 횟수 (호환) */
export const ACTIVE_MAX_RUNS = PLANS['one-action'].maxActions;
/** 활동 → Life 할 일 */
const PICK_OF = Object.freeze({ fishing: 'fishing', sell: 'sell' });
/**
 * 재계획으로 이어지는 원인 (기존 코드만): precheck · 구매 API 의 PRICE_CHANGED · 집 판매 상태 변화 · 원장 version 이 낡음.
 * 타임아웃 · 네트워크는 여기 없다 (가격 변경으로 보지 않고 같은 멱등 키 · 소유권으로 결과부터 확인).
 */
export const REPLAN_CAUSES = Object.freeze(['PRICE_CHANGED', 'PROPERTY_UNAVAILABLE', 'PROPERTY_SOLD', 'PARCEL_SOLD', 'PARCEL_NOT_FOR_SALE',
  'STALE_WORLD_STATE']);
/** 시험 정지점 (격리 로컬에서만): before-precheck = 판단 기록 뒤 precheck 전 · before-execute = precheck READY 뒤 실행 전 */
export const BARRIER_STAGES = Object.freeze(['before-precheck', 'before-execute']);

/** ACTIVE 관찰자가 부를 수 있는 요청: Shadow 의 읽기 · 판단 기록 + precheck + 판단 결과 + 결과 정리용 읽기 (실행 자체는 Life 가 기존 API 로) */
export const ACTIVE_ALLOWED_CALLS = Object.freeze([...SHADOW_ALLOWED_CALLS, 'POST /api/v1/agent/actions/precheck',
  'GET /api/v1/fishing/catches', 'GET /api/v1/me/coin-transactions', 'GET /api/v1/fishing/rod', 'GET /api/v1/agent/ai-citizen/prod-run',
  'GET /api/v1/agent/goals']); // 구매로 사는 집이 생기면 기존 목표 판정(서버가 원장으로 완료 저장)을 바로 한 번

/**
 * 낚싯대 상태 → 낚시 후보 차단 (없으면 null). 내구도 0 · 제한 중 · 수리 중 · 조회 실패는 낚시를 후보에서 뺀다 (운영에서 모르는 장비로 던지지 않는다).
 * 낚싯대 정책(무파손 · 수리)은 낚시 담당 코드 그대로 — 여기서는 읽기만.
 */
export function rodBlockOf(res) {
  if (!res?.ok || !res.json || typeof res.json !== 'object') return { activity: 'fishing', code: 'FISH_ROD_UNKNOWN', until: null };
  const r = res.json;
  if (Number(r.restrictionRemainingMs) > 0) return { activity: 'fishing', code: 'FISH_ROD_RESTRICTED', until: r.restrictedUntil ?? null };
  if (r.repairing === true) return { activity: 'fishing', code: 'FISH_ROD_REPAIRING', until: null };
  if (!(Number(r.durability) > 0)) return { activity: 'fishing', code: 'FISH_ROD_WORN', until: null };
  return null;
}
const RESULT_CALL = /^POST \/api\/v1\/agent\/decisions\/\d+\/result$/;

export function activeApi(api) {
  return async (method, path, body) => {
    const call = `${String(method).toUpperCase()} ${String(path).split('?')[0]}`;
    if (!ACTIVE_ALLOWED_CALLS.includes(call) && !RESULT_CALL.test(call)) throw new ShadowWriteBlocked(method, path);
    return api(method, path, body);
  };
}

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
/** 스냅샷에서 결과 비교에 쓰는 사실만 */
export function factsOf(snap) {
  return {
    version: num(snap?.version), ledgerVersion: num(snap?.sourceVersions?.ledger),
    coins: num(snap?.economy?.coins), residentialHomes: num(snap?.economy?.residentialHomes), homes: num(snap?.economy?.homes),
    loans: num(snap?.economy?.debt?.loans), fishOwned: num(snap?.content?.fishing?.owned), placeId: snap?.presence?.placeId ?? null,
    ownedHomeIds: Array.isArray(snap?.economy?.ownedHomeIds) ? snap.economy.ownedHomeIds.map(String) : [],
  };
}

/**
 * 판단에 쓴 집 사실 (매물 목록 GET /api/v1/properties 기준): 목표 · 허락한 대안 집의 가격 · 판매 상태.
 * 원장 version 은 매물 가격을 담지 않으므로(신일 돈 · 자산 요약만) 집 사실은 이것으로 비교한다.
 */
export function homeFactsOf(items = [], ids = []) {
  const out = {};
  for (const id of ids.filter(Boolean)) {
    const p = (Array.isArray(items) ? items : []).find((x) => String(x?.parcelId ?? x?.propertyId) === String(id));
    out[id] = p ? { price: num(p.price), status: p.status ?? null } : { price: null, status: 'MISSING' };
  }
  return out;
}

/** 판단 때 집 사실 → 지금 집 사실. 바뀐 집과 원인 코드 (기존 코드: 가격 PRICE_CHANGED · 상태 PROPERTY_UNAVAILABLE) */
export function homeChangesOf(before = {}, now = {}) {
  const changes = [];
  for (const [id, b] of Object.entries(before)) {
    const n = now[id] ?? { price: null, status: 'MISSING' };
    if (b.price !== n.price) changes.push({ propertyId: id, field: 'price', from: b.price, to: n.price, code: 'PRICE_CHANGED' });
    if (b.status !== n.status) changes.push({ propertyId: id, field: 'status', from: b.status, to: n.status, code: 'PROPERTY_UNAVAILABLE' });
  }
  return changes;
}

/**
 * ACTIVE 판정: 검증을 통과했고 계획이 허락한 행동 · 활동 · 집인가. 그 밖(대출 · 이동 · 다른 활동 · 허락 안 한 집)은 코드와 함께 거절.
 * @param {object} record shadowRecordOf 결과
 * @param {string|{activities:string[], actions:string[]}} activityOrPlan 4단계 호환: 활동 이름 하나면 WORK 그 활동만
 * @param {string|null} targetHomeId 목표 집
 * @param {string[]} alternativeHomeIds 6단계: 살 수 있게 허락한 대안 집 (목표를 바꾸는 선택은 기록에 남긴다)
 * @returns {{ ok: boolean, code: string|null }}
 */
export function activeGateOf(record, activityOrPlan, targetHomeId = null, alternativeHomeIds = []) {
  const plan = typeof activityOrPlan === 'string' ? { activities: [activityOrPlan], actions: ['WORK'] } : activityOrPlan;
  if (!record.ai.valid) return { ok: false, code: record.ai.code ?? 'MODEL_ERROR' };
  if (!plan.actions.includes(record.ai.action)) return { ok: false, code: 'ACTIVE_ACTION_NOT_ALLOWED' };
  if (record.ai.action === 'WORK' && !plan.activities.includes(record.ai.arguments?.activity)) return { ok: false, code: 'ACTIVE_ACTIVITY_NOT_ALLOWED' };
  const homes = [targetHomeId, ...alternativeHomeIds].filter(Boolean).map(String);
  if (record.ai.action === 'BUY_PROPERTY' && !homes.includes(String(record.ai.arguments?.propertyId)))
    return { ok: false, code: 'ACTIVE_PROPERTY_NOT_ALLOWED' };
  if (record.ai.action === 'REPORT_RESULT' && record.ai.arguments?.status !== 'DONE') return { ok: false, code: 'ACTIVE_NO_PROGRESS' };
  return { ok: true, code: null };
}

/** 코인 원장(GET /api/v1/me/coin-transactions items) 중 since 이후 → 사유별 합 { FISH_SALE: 1107, FISH_COLLECTION_REWARD: 392, … } */
export function coinCausesOf(items = [], sinceIso = null) {
  const since = sinceIso ? Date.parse(sinceIso) : -Infinity;
  const out = {};
  for (const it of Array.isArray(items) ? items : []) {
    if (!(Date.parse(it?.createdAt) >= since)) continue;
    const k = String(it?.reasonType ?? 'OTHER').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 40) || 'OTHER';
    out[k] = (out[k] ?? 0) + (Number(it?.amount) || 0);
  }
  return out;
}

/** 같은 상태로 재계획을 되풀이하지 않게: 판단에 쓴 사실의 지문 */
const stateKeyOf = (input, homes) => JSON.stringify([input.economy.coins, input.economy.fishOwned, input.ledgerVersion, homes]);

/**
 * 시험 정지점 (격리 로컬에서만, aiCitizenFor 가 환경 확인 뒤에만 만든다). dir 에 paused-<n>.json 을 쓰고 release-<n> 파일이 생길 때까지 기다린다.
 * 실험 시나리오(가격 변경 도구)가 그 사이에 서버 값을 바꾼다 — 긴 sleep 이나 시간 운에 기대지 않고 같은 지점에서 재현.
 */
export function fileBarrier({ stage, dir, times = 1, timeoutMs = 15 * 60_000, pollMs = 300, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let used = 0;
  return async (at, info) => {
    if (at !== stage || used >= times) return false;
    used++;
    mkdirSync(dir, { recursive: true });
    const paused = join(dir, `paused-${used}.json`), release = join(dir, `release-${used}`);
    writeFileSync(paused, JSON.stringify({ stage, at: new Date().toISOString(), ...info }, null, 2));
    for (let waited = 0; !existsSync(release); waited += pollMs) {
      if (waited > timeoutMs) throw Object.assign(new Error('시험 정지점 시간 초과'), { code: 'BARRIER_TIMEOUT' });
      await sleep(pollMs);
    }
    rmSync(release, { force: true });
    return true;
  };
}

export class ActiveController {
  constructor({ api, card = {}, config, activeEnv, client = null, uuid = randomUUID, now = () => Date.now(), log = () => {},
    fencingToken = () => null, maxRetries = MAX_RETRIES, isoNow = () => new Date().toISOString(), barrier = null, scheduler = null }) {
    this.scheduler = scheduler; // 세 시민 판단 차례 (plan-scheduler.mjs). 없으면 예전처럼 바로
    this.api = activeApi(api);
    this.card = card;
    this.config = config;
    this.activeEnv = activeEnv;
    this.planName = PLANS[config.activePlan] ? config.activePlan : 'one-action';
    this.activityTrial = this.planName === 'activity-trial';
    this.plan = PLANS[this.planName];
    // 4단계 호환: one-action 은 설정한 활동 하나 (계획 상한 안), home-purchase 는 계획의 활동 전부
    this.activity = (this.planName === 'one-action' || this.activityTrial)
      ? (this.plan.activities.includes(config.activeActivity) ? config.activeActivity : null)
      : (this.plan.activities[0] ?? (this.planName === 'prod-buy' ? 'buy' : null)); // 구매 단계는 WORK 활동 없음 (켜짐 판정용 표시만)
    this.activities = (this.planName === 'one-action' || this.activityTrial) ? (this.activity ? [this.activity] : []) : [...this.plan.activities];
    this.alternativeHomeIds = this.planName === 'home-purchase' ? [...(config.alternativeHomeIds ?? [])].map(String) : [];
    // 모델 연결 (사용 가능 · 끊김 · 복구 확인 중). 끊긴 동안은 모델 · 스냅샷을 부르지 않고 규칙 행동 (실패로 세지 않음)
    this.link = modelLinkOf(config, { api, client, log, now });
    this.client = this.link;
    // 시험 정지점은 격리 로컬 환경이 확인됐을 때만 (운영 · 미확인 환경에서는 버린다)
    this.barrier = activeEnv?.code === 'ACTIVE_ENV_LOCAL' ? barrier : null;
    // 운영 1회 ACTIVE (production-one-action): 실행 ID · 만료. 낚시 한 세션 (one-action) 만
    this.prodRun = activeEnv?.code === 'ACTIVE_ENV_PROD_ONE_ACTION' ? activeEnv.prodRun : null;
    Object.assign(this, { uuid, now, log, fencingToken, maxRetries, isoNow });
    this.status = this.activity ? resolveShadowMode({ ...config, activeEnv }) : { mode: 'OFF', code: 'ACTIVE_ACTIVITY_NOT_ALLOWED' };
    if (this.activityTrial && this.prodRun?.purpose !== 'activity-trial')
      this.status = { mode: 'OFF', code: 'TRIAL_GRANT_REQUIRED' };
    this.remaining = this.plan.maxActions;
    this.startedAt = null;
    this.modelCalls = 0;
    this.consecutiveFailures = 0;
    this.purchases = 0;
    this.replans = 0;
    this.invalidatedKeys = new Set(); // 버린 판단이 본 상태 (같은 상태로 다시 재계획하지 않게)
    this.pendingReplan = null;        // settle 에서 넘어온 재계획 (결제 순간 거절)
    this.busy = false;
    this.pending = null;   // 실행 중인 AI 할 일 (settle 에서 닫음)
    this.runs = [];        // 끝난 AI 실행 · 버린 판단 (구조화, 원문 없음) — 다음 판단의 recentResults
    this.replanLog = [];   // 6단계: 재계획 연결 { fromDecisionId, cause, changes, toDecisionId }
    this.finished = null;  // 실험 끝 { code, at, last, counters }
    this.stats = { asked: 0, fallbacks: 0, decided: 0, prechecked: 0, executed: 0, replanned: 0, linkSkipped: 0, linkFailures: 0 };
  }

  /** 지금 AI 판단을 받아 실행할 수 있는가 (Life 가 본다) */
  get active() { return this.status.mode === 'ACTIVE' && !this.finished && this.remaining > 0 && !this.busy && !this.pending; }
  get enabled() { return this.active; }
  /** 집 마련 실험 · 운영 단계 실험 중: 규칙 쪽 지갑 사용(큰 결정 · 차 거래 · 지갑 쓰는 생활 활동)을 쉬게 한다 */
  get holdsWallet() {
    if (this.activityTrial && this.prodRun) return !!this.pending || this.busy || this.now() < this.prodRun.expiresAt;
    return (this.planName === 'home-purchase' || !!this.prodRun) && this.status.mode === 'ACTIVE' && !this.finished;
  }
  get aiSpendAllowed() { return !this.activityTrial; }
  /**
   * 운영 단계 실험 실행기: 규칙 쪽 물고기 판매를 쉬게 한다 (이번 낚시 물고기를 규칙이 전체 판매로 팔아 버리지 않게).
   * 실험이 끝나도 이 실행기가 사는 동안은 유지 — 다음 단계(판매)로 넘어가는 사이에도. 운영 OFF 로 실행기를 다시 켜면 풀린다.
   */
  get holdsFish() { return !!this.prodRun; }
  /** 판단에 쓰는 집: 목표 + 허락한 대안 */
  get homeIds() { return [this.config.targetHomeId, ...this.alternativeHomeIds].filter(Boolean).map(String); }

  newCorrelationId() { return this.uuid(); }

  /** 로그인 계정 확인 (Shadow 와 같음). 신일이 아니면 꺼지고 false */
  identify(playerId) {
    if (playerId == null || playerId === '') return this.status.mode === 'ACTIVE';
    this.status = resolveShadowMode({ ...this.config, activeEnv: this.activeEnv, playerId: String(playerId) });
    if (this.status.mode !== 'ACTIVE') this.log(`ACTIVE 꺼짐: ${this.status.code}`);
    else {
      // 8단계: 이 계정에 허락한 목표 · 대안 집 (시민마다 따로)
      this.config = citizenConfigOf(this.config, playerId);
      this.playerId = String(playerId).toLowerCase(); // 판단 차례 · 예산의 시민 열쇠 (기본 시민 UUID 로 묶지 않음)
      this.alternativeHomeIds = this.planName === 'home-purchase' ? [...(this.config.alternativeHomeIds ?? [])].map(String) : [];
    }
    return this.status.mode === 'ACTIVE';
  }

  /** 새 AI 실행을 막는다 (OFF 전환 · 서버 거절). 이미 시작한 행동은 Life 의 기존 종료 계약대로 끝난다 */
  stop(code) {
    this.remaining = 0;
    if (this.status.mode !== 'OFF') this.log(`ACTIVE 끔: ${code}`);
    this.status = { mode: 'OFF', code };
  }

  /** 실험 끝 (목표 완료 · 한도 초과 · 서버 거절). 마지막 상태를 남기고 새 AI 실행을 막는다 */
  finish(code, last = null) {
    if (this.finished) return;
    this.finished = { code, at: this.isoNow(), last: last ?? this.runs.at(-1) ?? null,
      counters: { actions: this.plan.maxActions - this.remaining, modelCalls: this.modelCalls, consecutiveFailures: this.consecutiveFailures,
        purchases: this.purchases, replans: this.replans } };
    this.log(`ACTIVE 실험 끝: ${code} (AI 행동 ${this.finished.counters.actions} · 모델 호출 ${this.modelCalls} · 구매 ${this.purchases} · 재계획 ${this.replans})`);
    this.stop(code);
  }

  /** 실행 한도. 넘었으면 코드 */
  limitHit() {
    if (this.remaining <= 0) return 'LIMIT_ACTIONS';
    if (this.startedAt !== null && this.now() - this.startedAt > this.plan.maxDurationMs) return 'LIMIT_DURATION';
    if (this.modelCalls >= this.plan.maxModelCalls) return 'LIMIT_MODEL_CALLS';
    if (this.consecutiveFailures >= this.plan.maxConsecutiveFailures) return 'LIMIT_FAILURES';
    if (this.replans > this.plan.maxReplans) return 'LIMIT_REPLANS';
    return null;
  }

  /** Shadow 와의 호환 (ACTIVE 는 기다리는 판 choose 를 쓴다) */
  observe(rule) { return rule; }

  /**
   * 규칙 선택 하나를 받아, 조건이 모두 맞으면 AI 할 일(같은 Life 실행 경로)을, 아니면 규칙 선택을 그대로 돌려준다.
   * 어떤 실패도 던지지 않는다 (생활 루프는 멈추지 않음).
   */
  async choose(rule, { correlationId = this.newCorrelationId() } = {}) {
    if (!this.active || !rule?.pick) return rule;
    // 운영 1회: 만료 뒤에는 새 AI 실행을 시작하지 않는다 (이미 시작한 낚시는 기존 종료 절차)
    if (this.prodRun && this.now() >= this.prodRun.expiresAt) { this.stop('PROD_RUN_EXPIRED'); return rule; }
    this.busy = true;
    try {
      // 모델 연결이 끊겼으면 판단 경계에서만 복구 확인. 아직이면 규칙 행동 (진행 중 행동 · 모드는 그대로)
      if (!this.link.ready() && !(await this.link.check())) { this.link.skip(); this.stats.linkSkipped++; return rule; }
      // 세 시민 판단 차례: 차례가 와야 최신 스냅샷을 읽는다. 못 받으면 규칙 그대로 (실패로 세지 않음 — 모델 · 게임 문제가 아님)
      const slot = this.scheduler ? await this.scheduler.acquire(this.playerId ?? this.card?.loginId ?? this.card?.nickname ?? 'citizen') : null;
      if (slot && !slot.ok) { this.stats.slotSkipped = (this.stats.slotSkipped ?? 0) + 1; this.lastSlotCode = slot.code; return rule; }
      try { return await this.decide(rule, correlationId); } finally { slot?.release(); }
    }
    catch (e) { this.stats.fallbacks++; this.failed(); this.log(`ACTIVE 판단 실패 → 규칙 행동 (${e?.code ?? e?.message ?? e})`); return rule; }
    finally { this.busy = false; }
  }

  /** AI 실행이 없었던 판단 하나 (모델 · 검증 · 허용 밖 · 서버 일시 거절). home-purchase 는 연속 실패 한도로 실험을 끝낸다 */
  failed() {
    this.consecutiveFailures++;
    if (this.planName === 'home-purchase') { const hit = this.limitHit(); if (hit) this.finish(hit); }
  }

  /**
   * 판단 하나 + (6단계) 재계획 루프. 실행 직전에 판단 때 사실이 낡았으면 그 판단을 버리고 최신 상태로 다시 판단한다.
   * 한 판단 안 재계획은 maxReplansPerChoice 번, 실험 전체는 maxReplans 번. 넘으면 실험 끝(LIMIT_REPLANS).
   */
  async decide(rule, correlationId) {
    if (this.startedAt === null) this.startedAt = this.now();
    let replan = this.pendingReplan;
    this.pendingReplan = null;
    for (let inChoice = 0; ; inChoice++) {
      const out = await this.decideOnce(rule, correlationId, replan);
      if (!out?.replan) return out ?? rule;
      replan = out.replan;
      this.replans++;
      this.stats.replanned++;
      if (inChoice + 1 > this.plan.maxReplansPerChoice || this.replans > this.plan.maxReplans) {
        this.finish('LIMIT_REPLANS');
        return rule;
      }
      this.log(`ACTIVE 재계획: 판단 ${replan.fromDecisionId} 버림 (${replan.cause}) → 최신 상태로 다시 판단`);
    }
  }

  /** 버린 판단: 결과(skipped · 원인 코드) · 다음 입력용 결과 · 같은 상태 지문 · 재계획 연결 정보 */
  async invalidate({ decisionId, correlationId, record, before, input, homesBefore, cause, changes, check = null }) {
    await this.api('POST', `/api/v1/agent/decisions/${decisionId}/result`, {
      facts: { check, changes },
      result: `판단 무효: ${cause} (${changes.map((c) => `${c.propertyId} ${c.field} ${c.from}→${c.to}`).join(' · ') || '상태 변경'}) — 실행하지 않고 최신 상태로 다시 판단`,
      outcome: 'skipped', failureCode: cause }).catch(() => null);
    const buy = record.ai.action === 'BUY_PROPERTY';
    const result = { action: record.ai.action, activity: buy ? null : record.ai.arguments?.activity ?? null, propertyId: buy ? record.ai.arguments.propertyId : null,
      outcome: 'skipped', failure: cause, caught: null, sold: null, coinsDelta: 0, coinCauses: {} };
    this.runs.push({ decisionId, correlationId, executed: false, code: cause, before, result });
    this.invalidatedKeys.add(stateKeyOf(input, homesBefore));
    const link = { fromDecisionId: decisionId, cause, changes,
      before: { targetPropertyId: this.config.targetHomeId ?? null, targetPrice: input.targetHome?.price ?? null, targetStatus: input.targetHome?.status ?? null,
        shortfall: input.shortfall, coins: input.economy.coins, ledgerVersion: input.ledgerVersion, worldStateVersion: input.worldStateVersion } };
    this.replanLog.push({ ...link, toDecisionId: null });
    return link;
  }

  async decideOnce(rule, correlationId, replan = null) {
    // 1. 최신 스냅샷 · 계정 · 목표 완료
    const snap = await this.api('GET', '/api/v1/agent/world-snapshot');
    if (!snap?.ok || snap.json?.schema !== 'world-state-v2') throw Object.assign(new Error('스냅샷 없음'), { code: 'SNAPSHOT_UNAVAILABLE' });
    if (!this.identify(snap.json.identity?.playerId ?? '')) return rule;
    const before = factsOf(snap.json);
    if (this.activityTrial) {
      const st = await this.api('GET', PROD_RUN_PATH).catch(() => null);
      const grant = st?.ok ? st.json : null;
      if (!grant?.enabled || grant.purpose !== 'activity-trial' || grant.stage !== 'fishing'
        || grant.runId !== this.prodRun?.id || grant.used || grant.maxSpend !== 0
        || Date.parse(grant.expiresAt) !== this.prodRun?.expiresAt || this.now() >= this.prodRun.expiresAt) {
        this.stop('TRIAL_GRANT_REQUIRED'); return rule;
      }
      const hit = this.limitHit();
      if (hit) { this.finish(hit); return rule; }
    } else if (this.planName !== 'one-action' || (before.residentialHomes ?? 0) > 0) {
      if ((before.residentialHomes ?? 0) > 0) { this.finish('GOAL_DONE'); return rule; } // 서버 소유권 기준 (재시작해도 같음)
      const hit = this.limitHit();
      if (hit) { this.finish(hit); return rule; }
    }
    const props = await this.api('GET', '/api/v1/properties');
    const items = props?.ok ? (props.json?.items ?? []) : [];
    const homesBefore = homeFactsOf(items, this.homeIds);
    // 물고기 판매 금액 (서버가 매긴 salePrice 의 합) — 판매가 계획에 있고 물고기가 있을 때만
    let fishValue = null;
    if ((before.fishOwned ?? 0) > 0 && this.activities.includes('sell')) {
      const c = await this.api('GET', '/api/v1/fishing/catches').catch(() => null);
      const list = Array.isArray(c?.json?.items) ? c.json.items : [];
      fishValue = list.reduce((a, f) => a + (Number(f?.salePrice) || 0), 0);
    }
    // 운영 단계: 서버 허가 상태 (판매 = 이번 낚시 물고기 id, 구매 = 승인 주택 · 최대 지출). 서버 값만 쓴다
    let prodStatus = null, sessionFish = null;
    if (this.planName === 'prod-sell' || this.planName === 'prod-buy') {
      const st = await this.api('GET', PROD_RUN_PATH).catch(() => null);
      prodStatus = st?.ok ? st.json : null;
      if (!prodStatus?.enabled) { this.stop('PROD_RUN_NOT_ENABLED'); return rule; }
      if (this.planName === 'prod-sell') {
        const ids = new Set((prodStatus.fishIds ?? []).map(String));
        const c = await this.api('GET', '/api/v1/fishing/catches').catch(() => null);
        sessionFish = (Array.isArray(c?.json?.items) ? c.json.items : []).filter((f) => ids.has(String(f?.id)))
          .map((f) => ({ id: String(f.id), salePrice: Number(f.salePrice) || 0 }));
        if (!sessionFish.length) { this.stop('PROD_RUN_NO_SESSION_FISH'); return rule; }
        fishValue = sessionFish.reduce((a, f) => a + f.salePrice, 0);
      }
    }
    // 경험 활용 (입력 v5): 서버 행동 기록에서 이 계정의 최근 끝난 행동 (끊긴 동안 규칙 결과 · 재시작 전 결과 포함) → 관련 경험 · 같은 조건 실패 차단
    const exp = await loadExperience(this.api, { playerId: snap.json.identity?.playerId ?? null, activities: this.activities, now: this.now() });
    // 서버 경험을 읽었으면 실행된 결과는 거기 있다 → 메모리에서는 실행 안 한 판단(precheck 거절 · 재계획으로 버림)만. 못 읽으면 예전처럼 전부
    const recentResults = (exp.ok ? this.runs.filter((r) => !r.executed) : this.runs).map((r) => r.result);
    // 운영 낚시: 최신 장비 (낚싯대) — 못 쓰거나 모르면 낚시를 후보에서 뺀다 (Qwen 이 골라도 실행 안 됨)
    const blocks = [...exp.blocked];
    if (this.prodRun && this.activities.includes('fishing')) {
      const rod = rodBlockOf(await this.api('GET', ROD_PATH).catch(() => null));
      if (rod) blocks.push(rod);
    }
    // 입력 v6: 판매 단계는 "이번 낚시 물고기" 만 물고기 사실로 (보유 전체가 아니라 서버가 정한 범위)
    const snapshotForInput = sessionFish
      ? { ...snap.json, content: { ...(snap.json.content ?? {}), fishing: { ...(snap.json.content?.fishing ?? {}), owned: sessionFish.length } } } : snap.json;
    const targetHomeId = this.planName === 'prod-buy' ? (prodStatus?.property?.propertyId ?? null) : this.config.targetHomeId;
    // 2. 계획의 후보만 · 방금 읽은 version 은 확인한 것으로 · 이동 후보 없음 · 직전 실제 결과 (버린 판단 포함)
    // 운영 1회 · 4단계 one-action: 후보를 계획의 도구(WORK)로 좁힌다 (입력 v4) — 살 수 있어도 구매를 후보로 내밀지 않음
    // 운영 구매: 매물은 승인 주택 하나만 (대안 · 다른 집은 후보로도 · 참고로도 보이지 않게)
    const planItems = this.planName === 'prod-buy' ? items.filter((p) => String(p?.parcelId ?? p?.propertyId) === String(targetHomeId)) : items;
    const input = (this.activityTrial ? buildActivityTrialInput : buildPlannerInput)({ snapshot: snapshotForInput, properties: planItems, card: this.card,
      actions: NARROW_PLANS.has(this.planName) ? [...this.plan.actions] : null,
      targetHomeId, activities: this.activities, places: [], fishValue, recentResults, fishScope: sessionFish ? 'session' : 'owned',
      experiences: exp.experiences, blockedActivities: blocks,
      lastCheck: { worldStateVersion: before.version, ledgerVersion: before.ledgerVersion }, now: this.now() });
    // 같은 상태로 다시 재계획하지 않는다 (가격이 그대로면 버린 판단과 같은 판단이 된다)
    if (replan && this.invalidatedKeys.has(stateKeyOf(input, homesBefore))) {
      this.log(`ACTIVE 재계획 멈춤: 버린 판단과 같은 상태 (${replan.cause})`);
      this.failed();
      return rule;
    }
    // 3 · 4. 모델 + 검증
    this.stats.asked++;
    let asked;
    try { asked = await askPlanner(input, this.client, { maxRetries: this.maxRetries, now: this.now }); }
    catch (e) { asked = { verdict: { executed: false, fallback: 'RULE', code: e?.code ?? 'MODEL_ERROR' }, jsonParsed: false, latencyMs: 0, retries: 0, modelCalls: 1, proposed: null }; }
    this.modelCalls += Number(asked.modelCalls) || 0;
    const record = shadowRecordOf({ input, rule, ruleTool: toolOfRule(rule.pick, rule.arguments), asked, correlationId, model: this.client?.model ?? null });
    // 늦게 온 답 (취소된 판단): 기록 · 실행 없이 버리고 규칙 행동
    if (record.ai.code === 'STALE_RESPONSE') {
      this.stats.fallbacks++;
      this.log(`ACTIVE: 오래된 판단 버림 (STALE_RESPONSE) → 규칙 ${rule.pick}`);
      return rule;
    }
    // 모델 연결 실패는 기존처럼 RULE 폴백 기록 · 연속 실패로 센다 (6단계 계약). 끊긴 뒤에는 위 choose 에서 모델 · 스냅샷 없이 건너뛴다
    if (LINK_CODES.includes(record.ai.code)) this.stats.linkFailures++;
    record.link = this.link.takeRecord(record.ai.code);
    record.experience = experienceRecordOf({ ...exp, blocked: input.experienceBlocks, downSince: record.link.resumed ? this.link.lastDownSince : null, downMs: record.link.resumed ? record.link.downMs : null, now: this.now() });
    if (replan) record.replan = { ...replan, after: { targetPropertyId: this.config.targetHomeId ?? null, targetPrice: input.targetHome?.price ?? null,
      targetStatus: input.targetHome?.status ?? null, shortfall: input.shortfall, coins: input.economy.coins, ledgerVersion: input.ledgerVersion,
      worldStateVersion: input.worldStateVersion } };
    // 5. ACTIVE 판정 (막히면 규칙 행동 · RULE 기록 · 연속 실패)
    const gate = activeGateOf(record, { activities: this.activities, actions: this.plan.actions }, targetHomeId,
      this.planName === 'prod-buy' ? [] : this.alternativeHomeIds);
    if (!gate.ok) {
      this.stats.fallbacks++;
      record.fallback = { used: true, code: gate.code };
      await this.api('POST', '/api/v1/agent/decide', decideBodyOf(record, rule)).catch(() => null);
      this.log(`ACTIVE: AI ${record.ai.action ?? '-'} 실행 안 함 (${gate.code}) → 규칙 ${rule.pick}`);
      this.failed();
      return rule;
    }
    if (record.ai.action === 'REPORT_RESULT') { this.finish('GOAL_DONE'); return rule; } // DONE: 목표 완료 보고 (집이 있을 때만 후보)
    const buy = record.ai.action === 'BUY_PROPERTY';
    // 6단계: 목표가 아닌 (허락한) 대안 집을 사면 목표 변경을 기록에 남긴다
    if (buy && String(record.ai.arguments.propertyId) !== String(this.config.targetHomeId)) {
      const to = input.alternatives.find((h) => h.propertyId === String(record.ai.arguments.propertyId));
      record.targetSwitch = { fromPropertyId: this.config.targetHomeId ?? null, toPropertyId: String(record.ai.arguments.propertyId),
        fromPrice: input.targetHome?.price ?? null, toPrice: to?.price ?? null, fromShortfall: input.shortfall, toShortfall: to?.shortfall ?? null,
        reasonSummary: record.ai.reasonSummary };
    }
    // 6. AI 실행 판단 기록 (서버가 계정 · 행동 · 횟수 · 구매 · 목표 완료 · 환경을 다시 확인). 남는 순간 횟수를 쓴다
    record.executedPolicy = 'AI';
    record.fallback = { used: false, code: null };
    if (this.prodRun) record.prodRunId = this.prodRun.id; // 운영 1회: 서버가 이 실행 ID 를 DB 로 한 번만 확보
    const res = await this.api('POST', '/api/v1/agent/decide', decideBodyOf(record, rule));
    if (!res?.ok || !res.json?.id || res.json.executedPolicy !== 'AI') {
      const code = res?.json?.code ?? `HTTP_${res?.status ?? 'NETWORK'}`;
      this.stats.fallbacks++;
      if (['ACTIVE_LIMIT_REACHED', 'ACTIVE_NOT_TARGET', 'SHADOW_EXECUTION_FORBIDDEN', 'ACTIVE_ACTION_NOT_ALLOWED', 'ACTIVE_GOAL_DONE',
        'ACTIVE_PURCHASE_LIMIT', 'PROD_RUN_EXPIRED', 'PROD_RUN_MISMATCH', 'PROD_RUN_MISCONFIGURED', 'PROD_RUN_WINDOW_TOO_LONG'].includes(code)) {
        if (this.planName === 'home-purchase') this.finish(code === 'ACTIVE_GOAL_DONE' ? 'GOAL_DONE' : code); else this.stop(code);
      } else this.failed();
      this.log(`ACTIVE: 서버가 AI 실행 판단을 받지 않음 (${code}) → 규칙 ${rule.pick}`);
      return rule;
    }
    const decisionId = res.json.id;
    this.remaining--;
    this.stats.decided++;
    if (replan) { const last = this.replanLog.findLast((r) => r.fromDecisionId === replan.fromDecisionId); if (last) last.toDecisionId = decisionId; }
    const facts = { decisionId, correlationId, action: record.ai.action, arguments: record.ai.arguments, shortfall: input.shortfall, coins: input.economy.coins,
      homes: homesBefore, ledgerVersion: input.ledgerVersion, worldStateVersion: input.worldStateVersion };
    await this.barrier?.('before-precheck', facts);
    // 7. 최신 상태로 precheck (판단 뒤 원장이 바뀌었거나 lease 가 넘어갔으면 실행하지 않음). 구매면 서버가 매물 · 가격 · 소유 · 잔액도 본다
    const activity = buy ? 'buy_home' : record.ai.arguments.activity;
    const price = buy ? (input.buyCandidates.find((h) => h.propertyId === record.ai.arguments.propertyId)?.price ?? null) : 0;
    const fencing = this.fencingToken();
    const fishIds = activity === 'sell' && sessionFish ? sessionFish.map((f) => f.id) : null;
    const pre = await this.api('POST', '/api/v1/agent/actions/precheck', { activity, ledgerVersion: before.ledgerVersion, cost: price ?? 0,
      ...(buy ? { propertyId: record.ai.arguments.propertyId } : {}), ...(fishIds ? { fishIds } : {}),
      ...(Number.isFinite(fencing) ? { fencingToken: fencing } : {}) }).catch(() => null);
    const priceSeen = num(pre?.json?.property?.price);
    // 7-1. (6단계) 실행 직전 집 사실 비교 (판단 때 목표 · 대안 집의 가격 · 판매 상태 → 지금)
    let changes = [];
    if (this.planName === 'home-purchase' || this.planName === 'prod-buy') {
      const nowProps = await this.api('GET', '/api/v1/properties').catch(() => null);
      changes = homeChangesOf(homesBefore, homeFactsOf(nowProps?.ok ? (nowProps.json?.items ?? []) : items, this.homeIds));
    }
    // 7단계 타임라인: 서버 precheck 가 돌려준 검증 사실 (판단 결과에 함께 남김)
    const check = { verdict: pre?.json?.verdict ?? null, code: pre?.json?.code ?? null, price: priceSeen, priceRevision: num(pre?.json?.property?.priceRevision),
      saleStatus: pre?.json?.property?.status ?? null, coins: num(pre?.json?.coins), ledgerVersion: num(pre?.json?.ledgerVersion) };
    const preCode = pre?.json?.verdict !== 'READY' ? (pre?.json?.code ?? (pre?.ok === false ? `HTTP_${pre.status}` : 'PRECHECK_UNAVAILABLE'))
      : (buy && priceSeen !== price) ? 'PRICE_CHANGED' : null;
    const staleCode = preCode && REPLAN_CAUSES.includes(preCode) ? preCode : (!preCode && changes.length ? changes[0].code : null);
    if (staleCode && (this.planName === 'home-purchase' || this.planName === 'prod-buy')) {
      // 오래된 판단: 실행 권한을 버리고 최신 상태로 다시 판단 (같은 인자로 다시 시도하지 않는다)
      return { replan: await this.invalidate({ decisionId, correlationId, record, before, input, homesBefore, cause: staleCode, changes, check }) };
    }
    if (preCode) {
      this.stats.fallbacks++;
      await this.api('POST', `/api/v1/agent/decisions/${decisionId}/result`, { result: `ACTIVE precheck 거절: ${preCode} — 실행하지 않음`,
        outcome: 'skipped', failureCode: preCode, facts: { check } }).catch(() => null);
      const result = { action: record.ai.action, activity: buy ? null : activity, propertyId: buy ? record.ai.arguments.propertyId : null,
        outcome: 'skipped', failure: preCode, caught: null, sold: null, coinsDelta: 0, coinCauses: {} };
      this.runs.push({ decisionId, correlationId, executed: false, code: preCode, before, result });
      if (SINGLE_PLANS.has(this.planName)) this.stop('ACTIVE_RUN_USED'); else this.failed();
      this.log(`ACTIVE: precheck ${pre?.json?.verdict ?? '-'} ${preCode} → 실행 안 함 · 규칙 ${rule.pick}`);
      return rule;
    }
    this.stats.prechecked++;
    await this.barrier?.('before-execute', { ...facts, priceSeen });
    if (this.activityTrial && this.now() >= this.prodRun.expiresAt) {
      await this.api('POST', '/api/v1/agent/decisions/' + decisionId + '/result', {
        result: '활동 검증 허가 만료 — 실행하지 않음', outcome: 'skipped', failureCode: 'PROD_RUN_EXPIRED', facts: { check },
      }).catch(() => null);
      this.stop('PROD_RUN_EXPIRED');
      return rule;
    }
    // 8~10. 기존 생활 루프 실행 경로로 넘긴다 (출처 ai · 판단 id · correlationId · 끊지 않고 끝까지 한 번)
    this.pending = { decisionId, correlationId, before, input, homesBefore, record, action: record.ai.action, activity: buy ? null : activity,
      propertyId: buy ? record.ai.arguments.propertyId : null, price, startedIso: this.isoNow(), reason: record.ai.reasonSummary, check };
    this.log(`ACTIVE: AI 선택 ${buy ? `집 구매 ${price}냥` : activity} 실행 (판단 ${decisionId}, precheck READY${replan ? `, 재계획 ← ${replan.fromDecisionId}` : ''}) — "${record.ai.reasonSummary}"`);
    const why = record.ai.reasonSummary ?? 'AI 선택';
    if (buy) {
      return { pick: 'ai_buy_home', by: 'ai', why, reasonCode: 'AI_SELECTED', decisionId, active: true,
        // 판단마다 고정한 멱등 키: 응답이 끊겨도 새 키로 다시 사지 않는다 (같은 키 → 서버가 처음 결과를 돌려줌)
        args: { parcelId: record.ai.arguments.propertyId, expectedPrice: price, idemKey: `ai-home-${decisionId}` } };
    }
    // 운영 판매: 서버가 허락한 이번 낚시 물고기만 한 마리씩 (판단마다 고정한 멱등 키 — 응답이 끊겨도 새 키로 다시 팔지 않음)
    if (fishIds) return { pick: 'sell', by: 'ai', why, reasonCode: 'AI_SELECTED', decisionId, active: true, args: { fishIds, idemPrefix: `ai-sell-${decisionId}` } };
    // 운영 1회: 낚시 세션 시간 한도 15분 (넘으면 Life 의 기존 시간 초과 · 취소 절차)
    return { pick: PICK_OF[activity], by: 'ai', why, reasonCode: 'AI_SELECTED', decisionId, active: true,
      ...(this.activityTrial ? { args: { activityTrialExpiresAt: this.prodRun.expiresAt } } : {}),
      ...(this.prodRun ? { timeoutMs: this.activityTrial ? Math.max(1, Math.min(PROD_RUN_SESSION_MS, this.prodRun.expiresAt - this.now())) : PROD_RUN_SESSION_MS } : {}) };
  }

  /**
   * Life.execute 가 AI 할 일을 끝낸 뒤 부른다. 새 스냅샷 · 코인 원장으로 결과를 구조화해 다음 판단 입력에 넣고, 판단 결과 글을 만든다.
   * 보유금 변화는 원장 사유별로 나눈다 (물고기 판매 · 도감 보상 · 구매 · 그 밖). 구매 성공은 서버의 사는 집 수로만 인정한다.
   * 구매가 결제 순간 PRICE_CHANGED · 판매 상태 변화로 거절되면(소유권 없음) 다음 판단을 재계획으로 잇는다 (6단계).
   */
  async settle(task, result) {
    const p = this.pending;
    if (!task?.active || !p || task.decisionId !== p.decisionId) return result;
    this.pending = null;
    this.stats.executed++;
    let after = null, causes = {};
    try {
      const snap = await this.api('GET', '/api/v1/agent/world-snapshot');
      if (snap?.ok && snap.json?.schema === 'world-state-v2') after = factsOf(snap.json);
    } catch { /* 결과 비교 없이 기록 */ }
    if (this.planName !== 'one-action' || this.prodRun) {
      const h = await this.api('GET', '/api/v1/me/coin-transactions?size=50').catch(() => null);
      causes = coinCausesOf(h?.json?.items, p.startedIso);
    }
    const count = Number(result?.count) || 0;
    let ok = !(result?.ok === false || result?.failure);
    let recovery = null;
    const homesBefore = p.before.residentialHomes ?? 0, homesAfter = after?.residentialHomes ?? null;
    if (p.action === 'BUY_PROPERTY') {
      const owned = homesAfter !== null && homesAfter > homesBefore;
      if (!ok && owned) { ok = true; recovery = 'OWNERSHIP_CONFIRMED'; } // 응답이 끊겼어도 서버 소유권이 생겼으면 성공
      else if (ok && !owned) { ok = false; recovery = 'OWNERSHIP_MISSING'; }
    }
    const fishDelta = after && p.before.fishOwned != null && after.fishOwned != null ? after.fishOwned - p.before.fishOwned : null;
    const coinsDelta = after && p.before.coins != null && after.coins != null ? after.coins - p.before.coins : null;
    const failure = ok ? null : (recovery ?? String(result?.failure ?? 'FAILED').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 40));
    const structured = { action: p.action, activity: p.activity, propertyId: p.propertyId, outcome: ok ? 'success' : 'failure',
      failure: ok ? null : (REPLAN_CAUSES.includes(result?.apiCode) ? result.apiCode : failure),
      caught: p.activity === 'fishing' ? count : null, sold: p.activity === 'sell' ? count : null, coinsDelta, coinCauses: causes };
    const run = { decisionId: p.decisionId, correlationId: p.correlationId, executed: true, ok, failure: result?.failure ?? null, apiCode: result?.apiCode ?? null,
      recovery, caught: p.activity === 'fishing' ? count : 0, fishDelta, before: p.before, after, coinCauses: causes, paid: p.action === 'BUY_PROPERTY' && ok ? p.price : null,
      fishMatch: p.activity === 'fishing' && fishDelta !== null ? fishDelta === count : null, result: structured };
    this.runs.push(run);
    if (ok) this.consecutiveFailures = 0; else this.consecutiveFailures++;
    if (p.action === 'BUY_PROPERTY' && ok) this.purchases++;
    // 6단계: 결제 순간 오래된 구매가 거절됨 (소유권 없음) → 다음 판단을 재계획으로 (같은 인자 재시도 없음)
    if (p.action === 'BUY_PROPERTY' && !ok && REPLAN_CAUSES.includes(result?.apiCode) && (this.planName === 'home-purchase' || this.planName === 'prod-buy')) {
      this.pendingReplan = await this.invalidateExecuted(p, result.apiCode);
      this.replans++; // 결제 순간 거절도 재계획 한 번 (limitHit 의 maxReplans 로 막힘)
      this.stats.replanned++;
    }
    let summary;
    if (this.planName === 'one-action' || this.activityTrial) {
      const fact = after
        ? ` · 서버 보유 물고기 ${p.before.fishOwned}→${after.fishOwned} · 보유금 ${p.before.coins}→${after.coins} (판매 아님 · 서버 원장 변화 ${coinsDelta >= 0 ? '+' : ''}${coinsDelta}, 도감 보상 등) · version ${p.before.version}→${after.version}`
        : ' · 새 스냅샷 없음';
      summary = `AI 낚시 ${ok ? '완료' : `실패(${result?.failure})`}: 잡은 물고기 ${count}마리${fact}${run.fishMatch === false ? ' · 물고기 수 불일치' : ''}`;
      this.stop('ACTIVE_RUN_USED');
    } else {
      const what = p.action === 'BUY_PROPERTY' ? `집 구매 ${p.price}냥` : p.activity === 'sell' ? `물고기 판매 ${count}마리` : `낚시 ${count}마리`;
      const causeText = Object.entries(causes).map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${v}`).join(' · ') || '원장 변화 없음';
      summary = `AI ${what} ${ok ? '완료' : `실패(${result?.apiCode ?? failure})`}${recovery ? ` [${recovery}]` : ''}`
        + (after ? ` · 보유금 ${p.before.coins}→${after.coins} (${causeText}) · 물고기 ${p.before.fishOwned}→${after.fishOwned} · 사는 집 ${homesBefore}→${homesAfter} · version ${p.before.version}→${after.version}` : ' · 새 스냅샷 없음')
        + (this.pendingReplan ? ' · 다음 판단은 최신 상태로 재계획' : '');
      if ((homesAfter ?? 0) > 0) {
        // 기존 목표 갱신 절차: GET /api/v1/agent/goals 가 원장(사는 집 수)으로 long.home 을 DONE 으로 저장한다 (실행기 재시작 · 15분 주기 기다림 없이)
        const g = await this.api('GET', '/api/v1/agent/goals').catch(() => null);
        run.goal = (Array.isArray(g?.json?.goals) ? g.json.goals : []).filter((x) => x?.key === 'long.home').map((x) => ({ key: x.key, status: x.status ?? null, progress: x.progress ?? null }))[0] ?? null;
        this.finish('GOAL_DONE', run);
      }
      else if (this.planName === 'prod-sell' || (this.planName === 'prod-buy' && !this.pendingReplan)) this.finish('ACTIVE_RUN_USED', run);
      else { const hit = this.limitHit(); if (hit) this.finish(hit, run); }
    }
    this.log(`ACTIVE 결과: ${summary}`);
    // 7단계 타임라인: 판단 결과에 붙일 구조화된 사실 (서버 스냅샷 · 코인 원장에서 읽은 값, AI 예상이 아님)
    const facts = { check: p.check ?? null, coinsBefore: p.before.coins ?? null, coinsAfter: after?.coins ?? null, coinCauses: causes,
      fishBefore: p.before.fishOwned ?? null, fishAfter: after?.fishOwned ?? null, caught: p.activity === 'fishing' ? count : null,
      sold: p.activity === 'sell' ? count : null, homesBefore, homesAfter, propertyId: p.propertyId, paidPrice: run.paid,
      recovery, apiCode: result?.apiCode ?? null };
    return { ...result, ok: ok ? result?.ok : false, failure: ok ? null : (result?.failure ?? failure), summary: summary.slice(0, 300), facts };
  }

  /** 실행했지만 결제 순간 거절된 구매 → 재계획 연결 정보 (결과 글은 Life 가 이 판단 결과로 보냄) */
  async invalidateExecuted(p, cause) {
    this.invalidatedKeys.add(stateKeyOf(p.input, p.homesBefore));
    // 거절 뒤 서버 매물을 다시 읽어 바뀐 값을 남긴다 (못 읽으면 가격 변화만, 새 값 없이)
    const props = await this.api('GET', '/api/v1/properties').catch(() => null);
    const read = props?.ok ? homeChangesOf(p.homesBefore, homeFactsOf(props.json?.items ?? [], this.homeIds)).filter((c) => c.propertyId === p.propertyId) : [];
    const changes = read.length ? read : [{ propertyId: p.propertyId, field: 'price', from: p.price, to: null, code: cause }];
    const link = { fromDecisionId: p.decisionId, cause, changes,
      before: { targetPropertyId: this.config.targetHomeId ?? null, targetPrice: p.input.targetHome?.price ?? null, targetStatus: p.input.targetHome?.status ?? null,
        shortfall: p.input.shortfall, coins: p.input.economy.coins, ledgerVersion: p.input.ledgerVersion, worldStateVersion: p.input.worldStateVersion } };
    this.replanLog.push({ ...link, toDecisionId: null });
    return link;
  }
}

/**
 * 실행기용: 설정이 OFF · 잘못된 값이면 null, SHADOW 면 기존 ShadowObserver, ACTIVE 면 환경 확인이 통과할 때만 ActiveController.
 * ACTIVE 인데 환경 확인(AI_CITIZEN_ACTIVE_ENV=isolated-local · 로컬 게임 서버)이 실패하면 OFF.
 * 시험 정지점(AI_CITIZEN_TEST_BARRIER · AI_CITIZEN_TEST_BARRIER_DIR)은 그 확인이 통과한 ACTIVE 에서만 만든다.
 */
export function aiCitizenFor({ env = process.env, api, card, base = '', log = () => {}, client = null, places = [], fencingToken = () => null, now = () => Date.now() } = {}) {
  const config = shadowConfigOf(env);
  const activeEnv = activeEnvOf({ env, base, now: now() });
  // 운영 1회: 계획 · 활동을 코드로 고정 (낚시 한 번). 환경변수로 넓힐 수 없다
  // 운영 단계별: 계획 · 활동을 코드로 고정 (낚시 한 번 · 이번 낚시 물고기 판매 한 번 · 승인 주택 구매 한 번). 환경변수로 넓힐 수 없다
  if (activeEnv.code === 'ACTIVE_ENV_PROD_ONE_ACTION') {
    const trial = activeEnv.prodRun?.purpose === 'activity-trial';
    const plan = trial ? 'activity-trial' : PROD_STAGE_PLANS[activeEnv.prodRun?.stage ?? 'fishing'];
    Object.assign(config, { activePlan: plan, activeActivity: (plan === 'one-action' || trial) ? 'fishing' : 'sell', alternativeHomeIds: [],
      ...(trial ? { promptVersion: ACTIVITY_TRIAL_PROMPT } : {}) });
  }
  const status = resolveShadowMode({ ...config, activeEnv });
  if (status.mode === 'OFF') {
    if (status.code !== 'MODE_OFF') log(`AI 시민 모드 ${String(config.requested)} → OFF (${status.code})`);
    return null;
  }
  try {
    // 세 시민이 한 실행기에서 로컬 Qwen 한 대를 나눠 쓰는 판단 차례 (같은 실행기 안 공용 하나)
    const scheduler = sharedPlanScheduler(env);
    if (status.mode === 'SHADOW') return new ShadowObserver({ api, card, config, client, log, places, scheduler });
    const stage = env.AI_CITIZEN_TEST_BARRIER;
    const barrier = activeEnv.code === 'ACTIVE_ENV_LOCAL' && BARRIER_STAGES.includes(stage) && env.AI_CITIZEN_TEST_BARRIER_DIR
      ? fileBarrier({ stage, dir: env.AI_CITIZEN_TEST_BARRIER_DIR }) : null;
    const c = new ActiveController({ api, card, config, activeEnv, client, log, fencingToken, barrier, now, scheduler });
    if (c.status.mode !== 'ACTIVE') { log(`AI 시민 ACTIVE → OFF (${c.status.code})`); return null; }
    log(`AI 시민 ACTIVE (${c.prodRun ? `운영 1회 ${c.prodRun.id} · 만료 ${new Date(c.prodRun.expiresAt).toISOString()}` : '격리 로컬'} · ${c.planName} · ${c.activities.join(',')}${c.alternativeHomeIds.length ? ` · 대안 집 ${c.alternativeHomeIds.length}` : ''}${barrier ? ` · 시험 정지점 ${stage}` : ''})`);
    return c;
  } catch (e) { // 원격 모델 주소 등 → 기존 동작 그대로
    log(`AI 시민 ${status.mode} 끔: ${e.message}`);
    return null;
  }
}
