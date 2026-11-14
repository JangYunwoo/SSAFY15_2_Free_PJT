// ============================================================
//  AI 시민 자율계획 프로토타입 3단계: Shadow Mode (강신일 전용)
//  설계: docs/agents/ai-citizen-shadow-mode.md
//
//  기존 규칙 = 실제 운전자, AI = 옆자리에서 추천만 하는 관찰자.
//  같은 world-state-v2 스냅샷으로 home-planner-input-v1 을 만들고 로컬 AI 의 추천을 home-plan-v1 검증기로 검사한 뒤,
//  규칙 선택과 AI 추천을 같은 correlationId 로 기존 판단 기록(POST /api/v1/agent/decide, agent_decisions)에 남긴다.
//
//  실행 분리 (코드 구조로 보장):
//  - 이 모듈은 실행기 · 행동 기록(ActionTracker) · 멱등 키 · 게임 쓰기 API 를 import 하지 않는다.
//  - 관찰자가 쓰는 API 는 readOnlyApi 로 감싼다: 읽기 2개(world-snapshot · properties) + 판단 기록 1개(decide)만 통과, 나머지는 던진다.
//  - observe(rule) 는 규칙 선택을 그대로(같은 객체) 돌려주고, AI 판단은 기다리지 않고 뒤에서 돈다 (느려도 규칙 행동을 늦추지 않음).
//  - ACTIVE 는 이번 단계에서 받지 않는다: 설정에 ACTIVE 가 오면 OFF 로 처리한다 (AI 행동 실행 코드 자체가 없다).
// ============================================================
import { randomUUID } from 'node:crypto';
import { ALLOWED_ACTIONS, INCOME_ACTIVITIES, INPUT_SCHEMA, PLAN_SCHEMA, REASON_MAX, WORK_ACTIVITIES, buildPlannerInput } from './home-planner.mjs';
import { DEFAULT_BASE, DEFAULT_MODEL, MAX_RETRIES, MODEL_TRANSPORTS, PROMPT_VERSION, askPlanner, plannerClient, relayPlannerClient } from './local-model.mjs';
import { ModelLink, PROBE_MAX_MS, PROBE_MIN_MS } from './model-link.mjs';
import { EXPERIENCE_PATH, experienceRecordOf, loadExperience } from './experience.mjs';
/** 목표를 끝낸 시민은 이 간격보다 자주 다시 보지 않는다 (스냅샷 읽기 · 판단 차례 · 모델 호출 0) */
export const GOAL_DONE_RECHECK_MS = 30 * 60_000;

export const SHADOW_RECORD = 'ai-citizen-shadow-v1';
export const MODES = Object.freeze(['OFF', 'SHADOW', 'ACTIVE']);
/** Shadow 관찰 한 번의 모델 호출 시간 제한 (뒤에서 돌기 때문에 규칙 행동은 기다리지 않는다) */
export const SHADOW_TIMEOUT_MS = 20_000;
export const GOAL_KEY = 'long.home';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- 모드: 기본 OFF, 신일(계정 UUID)에게만 SHADOW · ACTIVE ----------

/** ACTIVE 를 허락하는 실행 환경 표시 (실행기 환경변수 AI_CITIZEN_ACTIVE_ENV) */
export const ACTIVE_ENV = 'isolated-local';

/**
 * ACTIVE 실행 환경 확인 (4단계). 둘 다 맞아야 ok: 실행기에 AI_CITIZEN_ACTIVE_ENV=isolated-local 을 명시했고,
 * 게임 서버 주소(AGENT_BASE)가 이 PC(127.0.0.1 · localhost · ::1)다. 운영 주소 · 값 없음 · 형식 오류는 거절.
 * @returns {{ ok: boolean, code: string }}
 */
export function activeEnvOf({ env = {}, base = '', now = Date.now() } = {}) {
  if (env.AI_CITIZEN_ACTIVE_ENV === PROD_ACTIVE_ENV) return prodRunOf(env, now);
  if (env.AI_CITIZEN_ACTIVE_ENV !== ACTIVE_ENV) return { ok: false, code: 'ACTIVE_ENV_UNCONFIRMED' };
  let host;
  try { host = new URL(String(base)).hostname.replace(/^\[|\]$/g, ''); } catch { return { ok: false, code: 'ACTIVE_ENV_UNCONFIRMED' }; }
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) return { ok: false, code: 'ACTIVE_ENV_NOT_LOCAL' };
  return { ok: true, code: 'ACTIVE_ENV_LOCAL' };
}

/** 운영 1회 ACTIVE 표시 (docs/agents/ai-citizen-production-one-action.md). 서버 prod-run 허가와 같은 실행 ID · 만료가 있어야 한다 */
export const PROD_ACTIVE_ENV = 'production-one-action';
export const PROD_RUN_ID = /^[a-z0-9][a-z0-9-]{5,63}$/;
export const PROD_RUN_MAX_WINDOW_MS = 30 * 60_000;
/** 운영 1회 실행의 낚시 세션 시간 한도 (기존 낚시 30분보다 짧게) */
export const PROD_RUN_SESSION_MS = 15 * 60_000;
/** 운영 단계 (서버 app.agents.ai-citizen.prod-run.stage 와 같은 값) */
export const PROD_STAGES = Object.freeze(['fishing', 'sell', 'buy']);

/**
 * 운영 1회 ACTIVE 환경: AI_CITIZEN_PROD_RUN_ID(형식) · AI_CITIZEN_PROD_RUN_EXPIRES_AT(ISO, 지금부터 30분 안) 이 모두 맞아야 ok.
 * 실제 실행 허가 · 한도는 서버가 다시 본다 (여기 값만으로 열리지 않는다).
 */
export function prodRunOf(env = {}, now = Date.now()) {
  const id = String(env.AI_CITIZEN_PROD_RUN_ID ?? '').trim();
  const expiresAt = Date.parse(String(env.AI_CITIZEN_PROD_RUN_EXPIRES_AT ?? ''));
  if (!PROD_RUN_ID.test(id) || !Number.isFinite(expiresAt)) return { ok: false, code: 'PROD_RUN_MISCONFIGURED' };
  if (now >= expiresAt) return { ok: false, code: 'PROD_RUN_EXPIRED' };
  if (expiresAt - now > PROD_RUN_MAX_WINDOW_MS) return { ok: false, code: 'PROD_RUN_WINDOW_TOO_LONG' };
  // 단계 (docs/agents/ai-citizen-experience-home-production.md): fishing(기본) · sell · buy. 모르는 값은 설정 오류 (낚시로 바꾸지 않음)
  const stage = String(env.AI_CITIZEN_PROD_STAGE ?? 'fishing').trim().toLowerCase() || 'fishing';
  if (!PROD_STAGES.includes(stage)) return { ok: false, code: 'PROD_RUN_MISCONFIGURED' };
  const purpose = String(env.AI_CITIZEN_PROD_PURPOSE ?? 'home').trim();
  if (!['home', 'activity-trial'].includes(purpose) || (purpose === 'activity-trial' && stage !== 'fishing'))
    return { ok: false, code: 'PROD_RUN_MISCONFIGURED' };
  if (purpose === 'activity-trial' && expiresAt - now > 20 * 60_000)
    return { ok: false, code: 'PROD_RUN_WINDOW_TOO_LONG' };
  return { ok: true, code: 'ACTIVE_ENV_PROD_ONE_ACTION', prodRun: { id, expiresAt, stage,
    ...(purpose === 'activity-trial' ? { purpose } : {}) } };
}

/**
 * 요청한 모드 → 실제 모드 (OFF · SHADOW · ACTIVE).
 * ACTIVE 는 activeEnv(activeEnvOf 결과)가 ok 일 때만 — 환경 확인이 없거나 실패하면 OFF (3단계까지와 같은 기본).
 * 신일 구분은 서버 계정 UUID(players.id, world-snapshot identity.playerId)로만 한다. 닉네임으로는 열지 않는다.
 * @returns {{ mode: 'OFF'|'SHADOW'|'ACTIVE', code: string }}
 */
export function resolveShadowMode({ requested, playerId = null, allowedPlayerId = null, citizens = null, activeEnv = null, transport = 'direct' } = {}) {
  const want = String(requested ?? 'OFF').trim().toUpperCase() || 'OFF';
  if (!MODES.includes(want)) return { mode: 'OFF', code: 'UNKNOWN_MODE' };
  if (want === 'OFF') return { mode: 'OFF', code: 'MODE_OFF' };
  if (!MODEL_TRANSPORTS.includes(transport)) return { mode: 'OFF', code: 'UNKNOWN_TRANSPORT' };
  // 운영 연결(relay)은 SHADOW 까지만 — 예외는 운영 1회 ACTIVE(production-one-action, 서버 prod-run 허가가 따로 필요) 하나
  if (want === 'ACTIVE' && transport === 'relay' && activeEnv?.code !== 'ACTIVE_ENV_PROD_ONE_ACTION') return { mode: 'OFF', code: 'ACTIVE_RELAY_FORBIDDEN' };
  if (want === 'ACTIVE' && !activeEnv?.ok) return { mode: 'OFF', code: activeEnv?.code ?? 'ACTIVE_NOT_ALLOWED' };
  // 운영 연결(relay): SHADOW 는 추가 시민(AI_CITIZEN_CITIZENS)도 대상 (세 시민 운영 준비 — 서버 relay.player-ids 가 따로 허락해야 실제로 열린다).
  // ACTIVE 는 예전처럼 기본 시민 한 명만 (세연 · 진우에게 ACTIVE 권한을 자동으로 넓히지 않는다. 운영 1회 허가도 서버가 계정 하나로 본다)
  if (transport === 'relay' && want === 'ACTIVE') citizens = null;
  // 허락한 계정: 기본 시민(AI_CITIZEN_PLAYER_ID) + 8단계 추가 시민(AI_CITIZEN_CITIZENS). UUID 가 아닌 값은 없는 것으로
  const allowed = allowedIdsOf({ allowedPlayerId, citizens });
  if (!allowed.length) return { mode: 'OFF', code: 'NO_TARGET_CITIZEN' };
  if (playerId === null) return { mode: want, code: 'PENDING_IDENTITY' }; // 첫 스냅샷 · 로그인에서 계정을 확인하기 전
  if (!allowed.includes(String(playerId).toLowerCase())) return { mode: 'OFF', code: 'NOT_TARGET_CITIZEN' };
  return { mode: want, code: 'TARGET_CITIZEN' };
}

/** 허락한 계정 UUID 목록 (소문자) */
export function allowedIdsOf({ allowedPlayerId = null, citizens = null } = {}) {
  const ids = [allowedPlayerId, ...Object.keys(citizens ?? {})].filter((v) => UUID.test(String(v ?? ''))).map((v) => String(v).toLowerCase());
  return [...new Set(ids)];
}

/**
 * 8단계 추가 시민: "UUID=목표집|대안|대안,UUID2=목표집2" → { uuid: { targetHomeId, alternativeHomeIds } }.
 * UUID 가 아닌 계정은 버린다. 서버 app.agents.ai-citizen.active.citizens 와 같은 모양.
 */
export function citizensOf(raw) {
  const out = {};
  for (const item of String(raw ?? '').split(',')) {
    const [id, homes = ''] = item.trim().split('=');
    if (!UUID.test(String(id ?? '').trim())) continue;
    const [target, ...alts] = homes.split('|').map((s) => s.trim()).filter(Boolean);
    if (!target) continue;
    out[id.trim().toLowerCase()] = { targetHomeId: target, alternativeHomeIds: alts };
  }
  return out;
}

/** 확인된 계정에 맞춘 설정: 기본 시민이면 그대로, 추가 시민이면 그 시민의 목표 · 대안 집 */
export function citizenConfigOf(config, playerId) {
  const id = String(playerId ?? '').toLowerCase();
  if (UUID.test(String(config.allowedPlayerId ?? '')) && String(config.allowedPlayerId).toLowerCase() === id) return config;
  const c = config.citizens?.[id];
  return c ? { ...config, targetHomeId: c.targetHomeId, alternativeHomeIds: [...c.alternativeHomeIds] } : config;
}

/** 실행기 환경변수 → Shadow 설정 (기본 OFF) */
export function shadowConfigOf(env = {}) {
  return {
    requested: env.AI_CITIZEN_MODE ?? 'OFF',
    allowedPlayerId: env.AI_CITIZEN_PLAYER_ID ?? null,
    targetHomeId: env.AI_CITIZEN_TARGET_HOME_ID ?? null,
    model: env.AI_CITIZEN_MODEL || DEFAULT_MODEL,
    base: env.AI_CITIZEN_OLLAMA_BASE || DEFAULT_BASE,
    timeoutMs: Number(env.AI_CITIZEN_TIMEOUT_MS) > 0 ? Number(env.AI_CITIZEN_TIMEOUT_MS) : SHADOW_TIMEOUT_MS,
    activeActivity: env.AI_CITIZEN_ACTIVE_ACTIVITY || 'fishing', // one-action 에서 실행할 돈벌이 활동 (active.mjs 가 계획 상한과 대조)
    activePlan: env.AI_CITIZEN_ACTIVE_PLAN || 'one-action',       // 실험 계획: one-action (4단계) · home-purchase (5 · 6단계)
    // 6단계: 목표 대신 살 수 있게 허락한 대안 집 parcel (쉼표). 서버 active.alternative-property-ids 와 같아야 실행된다
    alternativeHomeIds: String(env.AI_CITIZEN_ALT_HOME_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    // 8단계: 추가 시민 (계정마다 목표 · 대안 집). 기본 시민 설정은 위 세 칸 그대로
    citizens: citizensOf(env.AI_CITIZEN_CITIZENS),
    // 로컬 Qwen 연결 (docs/agents/ai-citizen-local-qwen-connection.md): direct = 이 PC 의 Ollama, relay = 게임 서버 → NPC 릴레이 → GPU PC
    transport: String(env.AI_CITIZEN_MODEL_TRANSPORT || 'direct').trim().toLowerCase(),
    probeMinMs: Number(env.AI_CITIZEN_PROBE_MIN_MS) > 0 ? Number(env.AI_CITIZEN_PROBE_MIN_MS) : PROBE_MIN_MS,
    probeMaxMs: Number(env.AI_CITIZEN_PROBE_MAX_MS) > 0 ? Number(env.AI_CITIZEN_PROBE_MAX_MS) : PROBE_MAX_MS,
  };
}

/**
 * 설정 → 모델 연결 (ModelLink). relay 면 게임 서버 Planner 연결(실행기 로그인 세션), 아니면 이 PC 의 Ollama (원격 주소 거절).
 * 이미 만든 클라이언트(시험의 가짜 · ModelLink)를 받으면 그것을 쓴다.
 */
export function modelLinkOf(config, { api = null, client = null, log = () => {}, now = () => Date.now(), random = Math.random } = {}) {
  if (client instanceof ModelLink) return client;
  const raw = client ?? (config.transport === 'relay'
    ? relayPlannerClient({ api, model: config.model, promptVersion: config.promptVersion })
    : plannerClient({ base: config.base, model: config.model, timeoutMs: config.timeoutMs }));
  return new ModelLink({ client: raw, transport: config.transport ?? 'direct', deadlineMs: config.timeoutMs ?? SHADOW_TIMEOUT_MS,
    probeMinMs: config.probeMinMs ?? PROBE_MIN_MS, probeMaxMs: config.probeMaxMs ?? PROBE_MAX_MS, log, now, random });
}

// ---------- 읽기 전용 API ----------

/** 관찰자가 부를 수 있는 요청 전부. 그 밖(이동 · 일 · 구매 · 대출 · 행동 기록 · 목표)은 던진다 */
export const SHADOW_ALLOWED_CALLS = Object.freeze([
  'GET /api/v1/agent/world-snapshot',
  'GET /api/v1/properties',
  'POST /api/v1/agent/decide',
  `GET ${EXPERIENCE_PATH}`, // 경험 활용: 자기 계정의 끝난 행동 기록 읽기 (쓰기 아님)
]);

export class ShadowWriteBlocked extends Error {
  constructor(method, path) { super(`Shadow 관찰자는 ${method} ${path} 를 부를 수 없습니다`); this.code = 'SHADOW_WRITE_BLOCKED'; }
}

/** api(method, path, body) 를 감싸 허용된 요청만 보낸다. 멱등 키 옵션은 넘기지 않는다 (AI 추천이 키를 쓰지 않게) */
export function readOnlyApi(api) {
  return async (method, path, body) => {
    const call = `${String(method).toUpperCase()} ${String(path).split('?')[0]}`;
    if (!SHADOW_ALLOWED_CALLS.includes(call)) throw new ShadowWriteBlocked(method, path);
    return api(method, path, body);
  };
}

// ---------- 규칙 선택 → 논리 도구 (비교용) ----------

/**
 * 기존 실행기의 규칙 선택(life.mjs 활동 id · goals.mjs 큰 결정 id)을 home-plan-v1 도구 이름으로 옮긴다. 비교에만 쓴다.
 * 낚시 → WORK fishing, 물고기 팔기 → WORK sell (5단계), 농사 → WORK farming, 미니게임 → WORK minigame, 필지 집 사기 → BUY_PROPERTY.
 * 대응하는 도구가 없는 생활 활동(산책 · 쇼핑 · 카지노 …)은 OTHER.
 */
export function toolOfRule(pick, args = {}) {
  const id = String(pick ?? '');
  if (id === 'fishing') return { action: 'WORK', arguments: { activity: 'fishing' } };
  if (id === 'sell') return { action: 'WORK', arguments: { activity: 'sell' } }; // 5단계: 판매는 WORK 의 활동 sell
  if (id === 'farming' || id === 'minigame') return { action: 'WORK', arguments: { activity: id } };
  if (id === 'buy_home' && args?.propertyId) return { action: 'BUY_PROPERTY', arguments: { propertyId: String(args.propertyId) } };
  if (ALLOWED_ACTIONS.includes(id)) return { action: id, arguments: { ...(args ?? {}) } };
  return { action: 'OTHER', arguments: { activity: id.replace(/[^a-z0-9_:-]/g, '_').slice(0, 40) || 'unknown' } };
}

/** 판단 기록 후보 id (서버 형식 [a-z][a-z0-9_:-]{0,39}) */
const candidateId = (tool) => (tool.action === 'OTHER' ? `other:${tool.arguments.activity}` : tool.action.toLowerCase()).slice(0, 40);

// ---------- 기록 ----------

const clip = (s, n) => (s == null ? null : [...String(s)].slice(0, n).join(''));

/** 고를 수 없게 된 도구 · 집 · 활동과 이유 코드 (입력의 서버 사실로만) */
export function excludedOf(input) {
  const out = [];
  const avail = new Set(input.availableActions);
  const done = (input.economy.homesOwned ?? 0) > 0;
  for (const action of ALLOWED_ACTIONS) {
    if (avail.has(action)) continue;
    let reason = done ? 'GOAL_DONE' : 'NOT_AVAILABLE';
    if (!done && action === 'CHECK_WORLD_STATE') reason = 'CHECK_REPEATED';
    if (!done && action === 'MOVE_TO') reason = input.places.length ? 'PRESENCE_STALE' : 'NO_PLACES';
    if (!done && action === 'WORK') reason = 'NO_ACTIVITY_AVAILABLE';
    if (!done && action === 'BUY_PROPERTY') reason = 'NO_AFFORDABLE_HOME';
    out.push({ id: `tool:${action.toLowerCase()}`, reason });
  }
  const buyIds = new Set(input.buyCandidates.map((h) => h.propertyId));
  for (const h of [input.targetHome, ...input.alternatives].filter(Boolean)) {
    if (buyIds.has(h.propertyId)) continue;
    const reason = h.status !== 'AVAILABLE' ? 'PROPERTY_UNAVAILABLE' : h.price > input.economy.coins ? 'INSUFFICIENT_FUNDS' : 'PROPERTY_BLOCKED';
    out.push({ id: `home:${h.propertyId}`.slice(0, 80), reason });
  }
  for (const a of INCOME_ACTIVITIES) {
    if (!input.availableActivities.includes(a)) out.push({ id: `activity:${a}`, reason: input.cooldowns.some((c) => c.activity === a) ? 'COOLDOWN'
      : (input.experienceBlocks ?? []).some((b) => b.activity === a) ? 'RECENT_FAILURE' : 'NOT_AVAILABLE' });
  }
  return out.slice(0, 12);
}

const sameTool = (a, b) => !!a && !!b && a.action === b.action && JSON.stringify(Object.entries(a.arguments ?? {}).sort()) === JSON.stringify(Object.entries(b.arguments ?? {}).sort());

/**
 * 규칙 선택 · AI 추천 비교 기록 (서버 decide 의 shadow 칸 · AgentShadowRecord 와 같은 모양).
 * 저장하는 것: 구조화된 선택 · 검증 코드 · 120자 이유 요약 · 버전 · 시간. 저장하지 않는 것: 모델 원문 · 프롬프트 · 숨은 추론 · 토큰.
 */
export function shadowRecordOf({ input, rule, ruleTool, asked, correlationId, model }) {
  const v = asked.verdict;
  const valid = v?.code === 'DRY_RUN' && !!v.plan;
  const aiTool = valid ? { action: v.plan.selectedAction, arguments: { ...v.plan.arguments } }
    : asked.proposed ? { action: asked.proposed.action, arguments: { ...asked.proposed.arguments } } : null;
  const targetId = input.targetHome?.propertyId ?? null;
  const fallbackCode = valid ? null : (v?.code ?? 'MODEL_ERROR');
  return {
    v: SHADOW_RECORD,
    correlationId,
    goalKey: input.goal?.purpose === 'ACTIVITY_TRIAL' ? input.goal.key : GOAL_KEY,
    worldStateVersion: input.worldStateVersion,
    ledgerVersion: input.ledgerVersion,
    shortfall: input.shortfall,
    coins: input.economy.coins,
    rule: {
      pick: String(rule.pick).slice(0, 40),
      action: ruleTool.action,
      arguments: ruleTool.arguments,
      source: ['ai', 'admin', 'rule', 'goal'].includes(rule.by) ? rule.by : 'rule',
      reasonCode: clip(rule.reasonCode ?? 'RULE_SELECTED', 40),
      reasonSummary: clip(rule.why ?? '규칙', REASON_MAX),
    },
    ai: {
      action: aiTool?.action ?? null,
      arguments: aiTool?.arguments ?? null,
      reasonSummary: valid ? clip(v.plan.reasonSummary, REASON_MAX) : null,
      valid,                                   // home-plan-v1 검증 통과
      allowed: valid,                          // 서버가 만든 후보 · 사전 조건 안의 추천인가
      code: valid ? null : fallbackCode,       // 검증 · 호출 실패 코드
      detail: valid ? null : clip(v?.detail ?? null, 120),
      targetChange: aiTool?.action === 'BUY_PROPERTY' && !!aiTool.arguments.propertyId && aiTool.arguments.propertyId !== targetId,
      jsonParsed: asked.jsonParsed,
      retries: asked.retries,
      modelCalls: asked.modelCalls,
    },
    // 7단계 타임라인: 판단 당시 목표 집 · 관찰한 대안 집 · 지금 살 수 있는 집 (나중의 현재 값으로 채우지 않게 판단 때 남긴다)
    home: homeAtDecision(input),
    candidates: ALLOWED_ACTIONS.map((action) => ({ action, allowed: input.availableActions.includes(action) })),
    excluded: excludedOf(input),
    model: clip(model, 80),
    promptVersion: input.promptVersion ?? PROMPT_VERSION,
    inputSchema: input.schema ?? INPUT_SCHEMA,
    outputSchema: PLAN_SCHEMA,
    latencyMs: Math.max(0, Math.round(asked.latencyMs ?? 0)),
    fallback: { used: !valid, code: fallbackCode },
    sameAction: valid && aiTool.action === ruleTool.action,
    sameChoice: valid && sameTool(aiTool, ruleTool),
    executedPolicy: 'RULE',
    aiExecuted: false,
  };
}

/** 판단 당시 집 사실 (목표 · 대안 최대 4 · 살 수 있는 집 id) */
export function homeAtDecision(input) {
  const t = input.targetHome;
  const h = (x) => ({ propertyId: x.propertyId, name: clip(x.name ?? null, 40), price: x.price ?? null, status: x.status ?? null });
  return {
    target: t ? h(t) : null,
    alternatives: (input.alternatives ?? []).slice(0, 4).map((a) => ({ ...h(a), shortfall: a.shortfall ?? null })),
    buyCandidateIds: (input.buyCandidates ?? []).slice(0, 4).map((b) => b.propertyId),
  };
}

/** 기존 판단 기록 요청(POST /api/v1/agent/decide) — 규칙 선택이 pick, AI 추천은 shadow 칸. importance low 라 서버 AI 도 부르지 않는다 */
export function decideBodyOf(record, rule) {
  const ruleTool = { action: record.rule.action, arguments: record.rule.arguments };
  const ids = ALLOWED_ACTIONS.map((a) => a.toLowerCase());
  const ruleId = candidateId(ruleTool);
  const candidates = [...ids, ...(ids.includes(ruleId) ? [] : [ruleId])].map((id) => ({ id, about: id.startsWith('other:') ? `기존 생활 활동 ${id.slice(6)}` : `home-plan 도구 ${id.toUpperCase()}` }));
  return {
    candidates,
    rulePick: ruleId,
    ruleWhy: clip(rule.why ?? '규칙', 120),
    reasonCode: record.rule.reasonCode,
    goalKey: record.goalKey ?? GOAL_KEY,
    worldStateVersion: record.worldStateVersion ?? undefined,
    importance: 'low',
    policy: 'rule',
    shadow: record,
  };
}

/**
 * Shadow 판단 한 번 (기다리는 판). 같은 입력으로 AI 에게 묻고 기록을 만든다. 반환값 returned 는 언제나 규칙 선택(같은 객체)이다.
 * AI 가 무엇을 추천하든 · 실패하든 실행 쪽으로 넘기는 값이 없다 (executor 를 받지 않는다).
 */
export async function compareOnce({ input, rule, client, correlationId = randomUUID(), maxRetries = MAX_RETRIES, now = () => Date.now() }) {
  const ruleTool = toolOfRule(rule.pick, rule.arguments);
  let asked;
  try {
    asked = await askPlanner(input, client, { maxRetries, now });
  } catch (e) {
    asked = { verdict: { executed: false, fallback: 'RULE', code: e?.code ?? 'MODEL_ERROR' }, jsonParsed: false, latencyMs: 0, retries: 0, modelCalls: 1, proposed: null };
  }
  const record = shadowRecordOf({ input, rule, ruleTool, asked, correlationId, model: client?.model ?? null });
  return { returned: rule, record };
}

// ---------- 실행기에 붙는 관찰자 ----------

/**
 * 실행기 생활 루프에 붙는 관찰자. observe(rule) 는 곧바로 rule 을 돌려주고, 뒤에서 한 번에 하나만 AI 판단을 돌린다
 * (앞의 판단이 아직 돌면 이번 것은 건너뜀 — 줄이 쌓이지 않음). 강신일 계정이 아니면 첫 스냅샷에서 스스로 꺼진다.
 */
export class ShadowObserver {
  constructor({ api, card = {}, config, client = null, uuid = randomUUID, now = () => Date.now(), log = () => {}, places = [], scheduler = null }) {
    this.api = readOnlyApi(api);
    this.card = card;
    this.config = config;
    // 모델 연결 (상태: 사용 가능 · 끊김 · 복구 확인 중). 설정 모드와 따로 — 연결이 바뀌어도 this.status(모드)는 그대로
    this.link = modelLinkOf(config, { api, client, log, now });
    this.client = this.link;
    Object.assign(this, { uuid, now, log, places });
    this.status = resolveShadowMode(config);   // PENDING_IDENTITY → 첫 스냅샷에서 계정 확인
    this.inflight = null;
    this.epoch = 0;                            // 모드 · 계정이 바뀌면 +1 → 그 전에 시작한 판단의 결과는 버린다
    this.lastCheck = null;                     // 직전 판단이 확인한 version (CHECK_WORLD_STATE 반복 방지)
    this.stats = { observed: 0, recorded: 0, skipped: 0, failed: 0, linkSkipped: 0, staleDropped: 0, goalDone: 0, slotSkipped: 0 };
    this.scheduler = scheduler; // 세 시민 판단 차례 (plan-scheduler.mjs). 없으면 예전처럼 바로
    this.goalDoneAt = null;     // 목표 완료를 본 시각 (그 뒤 GOAL_DONE_RECHECK_MS 동안 판단 안 함)
    this.playerId = null;
  }

  get enabled() { return this.status.mode === 'SHADOW'; }

  newCorrelationId() { return this.uuid(); }

  /** 판단 차례 · 예산의 시민 열쇠: 확인된 계정 UUID → 카드 로그인 id → 표시 이름 (기본 시민 UUID 로 묶지 않는다) */
  citizenKey() { return this.playerId ?? this.card?.loginId ?? this.card?.nickname ?? 'citizen'; }

  /**
   * 로그인 응답의 계정 UUID 로 대상 여부를 미리 정한다 (3B 관찰: 다른 시민도 첫 스냅샷 한 번은 읽고서야 꺼졌다).
   * 대상이 아니면 꺼지고 false — 실행기는 관찰자를 버린다 (Shadow 요청 0회). id 를 모르면(null) 그대로 두고 첫 스냅샷에서 확인한다.
   * @returns {boolean} 아직 켜져 있는가
   */
  identify(playerId) {
    if (playerId == null || playerId === '') return this.enabled;
    this.status = resolveShadowMode({ ...this.config, playerId: String(playerId) });
    if (!this.enabled) { this.log(`Shadow 꺼짐: ${this.status.code}`); this.epoch++; this.link.cancel(); }
    else { this.config = citizenConfigOf(this.config, playerId); this.playerId = String(playerId).toLowerCase(); }
    return this.enabled;
  }

  /**
   * 규칙 선택 하나를 관찰한다. 반환값은 언제나 넘겨받은 rule 그대로. AI 판단은 기다리지 않는다.
   * @param {{pick:string, arguments?:object, why?:string, by?:string, reasonCode?:string}} rule
   */
  observe(rule, { correlationId = this.newCorrelationId() } = {}) {
    if (!this.enabled || !rule?.pick) return rule;
    if (this.goalDoneAt !== null && this.now() - this.goalDoneAt < GOAL_DONE_RECHECK_MS) return rule; // 목표 완료 시민: 읽기 · 호출 없음
    if (this.inflight) { this.stats.skipped++; return rule; }
    // 모델 연결이 끊겼고 복구 확인 때도 아니면: 읽기 · 모델 호출 없이 건너뜀 (규칙 행동은 그대로, 로그 없이 숫자만)
    if (!this.link.ready() && !this.link.probeDue()) { this.link.skip(); this.stats.linkSkipped++; return rule; }
    this.stats.observed++;
    this.inflight = this.run(rule, correlationId)
      .catch((e) => { this.stats.failed++; this.log(`Shadow 관찰 실패 (규칙 행동은 그대로): ${e?.code ?? e?.message ?? e}`); return null; })
      .finally(() => { this.inflight = null; });
    return rule;
  }

  /** 뒤에서 도는 한 번: 스냅샷 · 매물 읽기 → 입력 → AI 추천 · 검증 → 판단 기록. 실행은 없다 */
  async run(rule, correlationId) {
    // 판단 경계: 끊김이면 여기서만 복구 확인 (진행 중 행동은 규칙대로 계속 — 끊지 않는다)
    if (!this.link.ready() && !(await this.link.check())) { this.link.skip(); this.stats.linkSkipped++; return null; }
    // 세 시민 판단 차례: 차례가 와야 스냅샷을 읽는다 (기다리는 동안의 낡은 상태로 판단하지 않음). 못 받으면 규칙 그대로
    const slot = this.scheduler ? await this.scheduler.acquire(this.citizenKey()) : null;
    if (slot && !slot.ok) { this.stats.slotSkipped++; this.lastSlotCode = slot.code; this.log(`Shadow: 판단 차례 없음 (${slot.code}) → 규칙 그대로`); return null; }
    if (slot?.waitedMs > 0) this.log(`Shadow: 판단 차례 ${slot.waitedMs}ms 기다림 (다른 시민 판단 중)`);
    try { return await this.runInSlot(rule, correlationId); } finally { slot?.release(); }
  }

  async runInSlot(rule, correlationId) {
    const epoch = this.epoch;
    // 복구 뒤에도 예전 입력 · 답을 쓰지 않는다: 매번 최신 스냅샷 · 매물로 새 입력을 만든다
    const snap = await this.api('GET', '/api/v1/agent/world-snapshot');
    if (!snap?.ok || snap.json?.schema !== 'world-state-v2') throw Object.assign(new Error('스냅샷 없음'), { code: 'SNAPSHOT_UNAVAILABLE' });
    this.status = resolveShadowMode({ ...this.config, playerId: snap.json.identity?.playerId ?? '' });
    this.playerId = snap.json.identity?.playerId ? String(snap.json.identity.playerId).toLowerCase() : this.playerId;
    if (!this.enabled) { this.log(`Shadow 꺼짐: ${this.status.code}`); this.epoch++; return null; }
    this.config = citizenConfigOf(this.config, snap.json.identity?.playerId);
    // 목표(집 마련)가 이미 끝났으면 모델 · 경험 읽기를 하지 않는다 (불필요한 판단 없음). 서버 사는 집 수 기준. 처음 한 번만 로그
    const eco = snap.json.economy ?? {};
    if ((Number(eco.residentialHomes ?? eco.homes) || 0) > 0) {
      if (!this.stats.goalDone++) this.log('Shadow: 이미 집을 마련함 (목표 완료) → 모델 판단 없이 규칙 생활');
      this.goalDoneAt = this.now();
      return null;
    }
    const props = await this.api('GET', '/api/v1/properties');
    // 경험 활용: 자기 계정의 최근 끝난 행동 (끊긴 동안 규칙 결과 포함) → 관련 경험 · 같은 조건 실패 차단. 못 읽으면 경험 없이
    const exp = await loadExperience(this.api, { playerId: snap.json.identity?.playerId ?? null, activities: WORK_ACTIVITIES, now: this.now() });
    const input = buildPlannerInput({ snapshot: snap.json, properties: props?.ok ? (props.json?.items ?? []) : [], card: this.card,
      targetHomeId: this.config.targetHomeId, places: this.places, lastCheck: this.lastCheck, now: this.now(),
      experiences: exp.experiences, blockedActivities: exp.blocked });
    if ((input.economy.homesOwned ?? 0) > 0) {
      if (!this.stats.goalDone++) this.log('Shadow: 이미 집을 마련함 (목표 완료) → 모델 판단 없이 규칙 생활');
      return null;
    }
    const { record } = await compareOnce({ input, rule, client: this.client, correlationId, now: this.now });
    // 늦게 온 답 · 그 사이 모드 · 계정이 바뀐 판단은 기록하지 않고 버린다
    if (record.ai.code === 'STALE_RESPONSE' || epoch !== this.epoch || !this.enabled) {
      this.stats.staleDropped++;
      this.log(`Shadow: 오래된 판단 버림 (${record.ai.code === 'STALE_RESPONSE' ? 'STALE_RESPONSE' : 'MODE_CHANGED'})`);
      return null;
    }
    // 끊긴 동안은 첫 실패 한 번만 기록 (이후 판단은 위에서 건너뜀). 연결 사실(상태 · 복구 뒤 첫 판단)을 기록에 붙인다
    record.link = this.link.takeRecord(record.ai.code);
    record.experience = experienceRecordOf({ ...exp, blocked: input.experienceBlocks, downSince: record.link.resumed ? this.link.lastDownSince : null, downMs: record.link.resumed ? record.link.downMs : null, now: this.now() });
    this.lastCheck ={ worldStateVersion: input.worldStateVersion, ledgerVersion: input.ledgerVersion };
    const res = await this.api('POST', '/api/v1/agent/decide', decideBodyOf(record, rule));
    if (res?.ok) this.stats.recorded++;
    else this.log(`Shadow 기록 거절 ${res?.status ?? 'network'} ${res?.json?.code ?? ''}`);
    this.log(`Shadow: 규칙 ${record.rule.action} · AI ${record.ai.action ?? '-'}${record.ai.valid ? '' : ` (${record.ai.code})`} · 실행은 규칙`
      + ` · ${record.latencyMs}ms · v${input.worldStateVersion}${record.link.resumed ? ` · 복구 뒤 최신 상태로 재개 (끊김 ${Math.round((record.link.downMs ?? 0) / 1000)}초 · 건너뛴 판단 ${record.link.skippedWhileDown})` : ''}`);
    return { record, decisionId: res?.json?.id ?? null };
  }
}

/** 실행기용: 설정이 OFF · ACTIVE · 잘못된 값이면 관찰자를 만들지 않는다 (null → 기존 동작 그대로) */
export function shadowObserverFor({ env = process.env, api, card, log = () => {}, client = null, places = [] } = {}) {
  const config = shadowConfigOf(env);
  const status = resolveShadowMode(config);
  if (status.mode !== 'SHADOW') {
    if (status.code !== 'MODE_OFF') log(`AI 시민 모드 ${String(config.requested)} → OFF (${status.code})`);
    return null;
  }
  try {
    return new ShadowObserver({ api, card, config, client, log, places });
  } catch (e) { // 원격 모델 주소 등 → 관찰하지 않고 기존 동작 그대로
    log(`AI 시민 Shadow 끔: ${e.message}`);
    return null;
  }
}
