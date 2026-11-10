// ============================================================
//  AI 시민 자율계획 프로토타입 1단계: 강신일 집 마련 Planner 계약
//  설계: docs/agents/ai-citizen-home-planner-contract.md
//
//  world-state-v2 스냅샷 + 기존 매물 목록(GET /api/v1/properties)
//    → home-planner-input-v1 (집 마련 판단에 필요한 칸만, 안정된 순서)
//  AI 응답 글 → home-plan-v1 엄격 검증 (통과하지 못하면 실행으로 넘기지 않는다)
//
//  이 모듈은 아무것도 실행하지 않는다. 네트워크 · 게임 상태 변경 없음.
//  부족 금액(shortfall)은 여기서(신뢰 어댑터) 서버 값으로 계산한다. AI 가 말한 숫자는 사실로 쓰지 않는다.
// ============================================================

export const INPUT_SCHEMA = 'home-planner-input-v1';
export const PLAN_SCHEMA = 'home-plan-v1';
export const REASON_MAX = 120;
export const RESULT_MAX = 120;
export const MAX_ALTERNATIVES = 5;

/** 서버 AgentWorldState.FORBIDDEN_KEYS 와 같다 (core-contract 1절: 추론 원문 저장 금지) */
export const FORBIDDEN_KEYS = Object.freeze(new Set(['reasoning', 'thought', 'thoughts', 'prompt', 'raw', 'rawtext',
  'chainofthought', 'cot', 'systemprompt']));
/** 서버 AgentMind.PII 와 같은 모양: 메일 · 전화 · URL → [가림] */
export const PII = /[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d -]{7,}\d|https?:\/\/\S+/g;

/** 수입 활동: 기존 실행기 모듈이 있는 것만 (life.mjs 낚시 · farm.mjs 농사 · minigame.mjs) */
export const INCOME_ACTIVITIES = Object.freeze(['fishing', 'farming', 'minigame']);
/** 주거 매물 종류. pickHome 은 종류를 거르지 않지만 Planner 후보는 집만 (차고 · 농장 제외) */
export const RESIDENTIAL_CLASSES = Object.freeze(new Set(['HOME', 'APARTMENT', 'OFFICETEL', 'STUDIO', 'DELUXE', 'PENTHOUSE']));

const CODE = /^[A-Z][A-Z0-9_]{1,39}$/;
const ID = /^[A-Za-z0-9:_.-]{1,80}$/;

// ---------- 허용 도구 5개 (논리 도구 → 기존 구현) ----------

export const TOOLS = Object.freeze({
  CHECK_WORLD_STATE: {
    description: '최신 세계 상태와 매물 가격을 다시 읽는다 (상태가 바뀌었거나 확실하지 않을 때)',
    arguments: { type: 'object', additionalProperties: false, properties: {} },
    preconditions: [],
    expectedCost: () => 0,
    implementation: 'GET /api/v1/agent/world-snapshot + GET /api/v1/properties (agents/goals.mjs 와 같은 목록)',
    normalize: 'world-state-v2 → home-planner-input-v1 (buildPlannerInput)',
    failures: { NETWORK: 'TRANSIENT_NETWORK', TIMEOUT: 'TRANSIENT_NETWORK', NOT_AN_AGENT: 'PERMANENT_INVALID' },
  },
  MOVE_TO: {
    description: '입력의 places 중 한 곳으로 이동한다',
    arguments: { type: 'object', additionalProperties: false, required: ['placeId'], properties: { placeId: { type: 'string', pattern: ID } } },
    preconditions: ['PRESENCE_FRESH', 'PLACE_KNOWN'],
    expectedCost: () => 0,
    implementation: 'agents/walk.mjs · transport.mjs 이동 (서버 장소 목록 GET /api/v1/agent/places)',
    normalize: '{ arrived, placeId } — 도착은 실행기 관측 (worldProof)',
    failures: { TRAVEL_FAILED: 'PATH_NOT_FOUND', INVALID_TARGET: 'PATH_NOT_FOUND', PLACE_FULL: 'VENUE_FULL' },
  },
  WORK: {
    description: '수입 활동 하나를 한다 (availableActivities 안에서만)',
    arguments: { type: 'object', additionalProperties: false, required: ['activity'], properties: { activity: { type: 'string', enum: INCOME_ACTIVITIES } } },
    preconditions: ['ACTIVITY_AVAILABLE', 'NOT_IN_COOLDOWN'],
    expectedCost: () => 0,
    implementation: 'life.mjs 낚시 → 수산시장 판매 · farm.mjs 농사 · minigame.mjs (기존 Skill 계약 canStart/start)',
    normalize: '{ earned } — 원장 coins 차이 (serverProof: 판매 · 보상 id)',
    failures: { CONTENT_LOCKED: 'CONTENT_LOCKED', LICENSE_REQUIRED: 'CONTENT_LOCKED', VENUE_FULL: 'VENUE_FULL', RATE_LIMITED: 'RATE_LIMITED' },
  },
  BUY_PROPERTY: {
    description: '후보 집 하나를 산다 (돈이 충분하고 판매 중일 때만)',
    arguments: { type: 'object', additionalProperties: false, required: ['propertyId'], properties: { propertyId: { type: 'string', pattern: ID } } },
    preconditions: ['PROPERTY_CANDIDATE', 'PROPERTY_AVAILABLE', 'FUNDS_SUFFICIENT', 'WORLD_STATE_FRESH'],
    expectedCost: (args, input) => candidatesOf(input).find((h) => h.propertyId === args?.propertyId)?.price ?? null,
    implementation: 'POST /api/v1/agent/actions/precheck { activity:"buy_home", ledgerVersion, cost, dedupeKey:"buy_home:<id>" } → '
      + 'POST /api/v1/property-parcels/{id}/purchase (agents/goals.mjs buy_home, Idempotency-Key)',
    normalize: '{ propertyId, paid } — serverProof: 소유 자산 id, 원장 homes +1',
    failures: { INSUFFICIENT_COIN: 'INSUFFICIENT_FUNDS', INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS', STALE_WORLD_STATE: 'STALE_WORLD_STATE',
      ALREADY_OWNED: 'PERMANENT_INVALID', ALREADY_DONE: 'PERMANENT_INVALID', NOT_AVAILABLE: 'PERMANENT_INVALID', PROPERTY_LIMIT_REACHED: 'PERMANENT_INVALID' },
  },
  REPORT_RESULT: {
    description: '지금은 행동하지 않고 상태를 보고한다 (살 수 있는 집이 없음 · 할 수 있는 일이 없음 · 목표 완료)',
    arguments: { type: 'object', additionalProperties: false, required: ['status'],
      properties: { status: { type: 'string', enum: ['WAITING', 'BLOCKED', 'DONE'] } } },
    preconditions: [],
    expectedCost: () => 0,
    implementation: 'POST /api/v1/agent/decide 판단 기록 · 막힘은 POST /api/v1/agent/goals/{id}/failures',
    normalize: '{ status } — 판단 기록 decisionId',
    failures: {},
  },
});
export const ALLOWED_ACTIONS = Object.freeze(Object.keys(TOOLS));

// ---------- 입력: world-state-v2 → home-planner-input-v1 ----------

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const str = (v) => (v === null || v === undefined ? null : String(v));

function debtOf(economy = {}) {
  const d = economy.debt;
  if (d && typeof d === 'object') return { activeLoans: num(d.loans) ?? 0, owed: num(d.owed) ?? 0 };
  return { activeLoans: num(d) > 0 ? 1 : 0, owed: num(d) ?? 0 };
}

function homeOf(p) {
  return {
    propertyId: String(p.parcelId ?? p.propertyId),
    name: str(p.name),
    propertyClass: str(p.propertyClass),
    price: num(p.price),
    status: str(p.status),
    blockers: [...(p.requirements?.blockers ?? [])].map(String).sort(),
  };
}

/** 쿨다운 맵(실행기 관측) → 지금도 쉬는 중인 활동 [{ activity, until }] (이름순) */
function cooldownsOf(raw, nowMs) {
  if (!raw || typeof raw !== 'object') return [];
  const out = [];
  for (const [activity, v] of Object.entries(raw)) {
    const until = typeof v === 'object' && v !== null ? (v.until ?? v.untilMs ?? v.at) : v;
    const ms = typeof until === 'string' ? Date.parse(until) : Number(until);
    if (Number.isFinite(ms) && ms > nowMs) out.push({ activity, until: new Date(ms).toISOString() });
  }
  return out.sort((a, b) => a.activity.localeCompare(b.activity));
}

function recentFailuresOf(snapshot) {
  const events = Array.isArray(snapshot?.recentEvents) ? snapshot.recentEvents : [];
  return events
    .filter((e) => /fail|blocked/i.test(String(e?.type ?? '')) || ['FAILED', 'BLOCKED'].includes(String(e?.result ?? '').toUpperCase()))
    .slice(0, 5)
    .map((e) => ({ type: str(e.type), activity: str(e.payload?.activity), code: str(e.payload?.code ?? e.payload?.failureCode ?? e.result), at: str(e.occurredAt) }));
}

/**
 * @param {object} p
 * @param {object} p.snapshot   GET /api/v1/agent/world-snapshot (world-state-v2)
 * @param {object[]} p.properties GET /api/v1/properties items
 * @param {object} p.card       에이전트 카드 (강신일)
 * @param {object} [p.goal]     planner 장기 목표 (기본 long.home)
 * @param {string} p.targetHomeId 목표 주택 parcelId
 * @param {string[]} [p.activities] 이 에이전트가 할 수 있는 수입 활동 (기본 INCOME_ACTIVITIES)
 * @param {object[]} [p.places]  이동 후보 [{ placeId, name }]
 * @param {number} [p.now]
 */
export function buildPlannerInput({ snapshot, properties = [], card = {}, goal, targetHomeId, activities = INCOME_ACTIVITIES, places = [], now = Date.now() }) {
  if (snapshot?.schema !== 'world-state-v2') throw new Error('world-state-v2 스냅샷이 필요합니다');
  const economy = snapshot.economy ?? {};
  const coins = num(economy.coins) ?? 0;
  const homes = properties.filter((p) => p && (p.parcelId ?? p.propertyId) != null).map(homeOf);
  const target = homes.find((h) => h.propertyId === String(targetHomeId)) ?? null;
  const alternatives = homes
    .filter((h) => h.propertyId !== target?.propertyId && h.status === 'AVAILABLE' && RESIDENTIAL_CLASSES.has(h.propertyClass) && h.price !== null
      && !h.blockers.some((b) => b !== 'INSUFFICIENT_COIN'))
    .sort((a, b) => a.price - b.price || a.propertyId.localeCompare(b.propertyId))
    .slice(0, MAX_ALTERNATIVES);
  const cooldowns = cooldownsOf(snapshot.content?.cooldowns, now);
  const cooling = new Set(cooldowns.map((c) => c.activity));
  const availableActivities = INCOME_ACTIVITIES.filter((a) => activities.includes(a) && !cooling.has(a));
  const presence = snapshot.presence ?? {};
  const sortedPlaces = places.map((p) => ({ placeId: String(p.placeId), name: str(p.name) })).sort((a, b) => a.placeId.localeCompare(b.placeId));
  const g = goal ?? { key: 'long.home', title: '내 집 마련' };
  const input = {
    schema: INPUT_SCHEMA,
    goal: { key: g.key, title: g.title, display: str(card.wish) },
    worldStateVersion: num(snapshot.version),
    ledgerVersion: num(snapshot.sourceVersions?.ledger),
    citizen: {
      playerId: str(snapshot.identity?.playerId),
      name: str(snapshot.identity?.nickname ?? card.nickname),
      traits: traitsOf(card),
    },
    economy: { coins, ...debtOf(economy), homesOwned: num(economy.homes) ?? 0 },
    targetHome: target,
    shortfall: target?.price == null ? null : Math.max(target.price - coins, 0),
    alternatives: alternatives.map((h) => ({ ...h, shortfall: Math.max(h.price - coins, 0) })),
    availableActivities,
    cooldowns,
    presence: { online: presence.online === true, stale: presence.stale !== false, placeId: str(presence.placeId) },
    places: sortedPlaces,
    recentFailures: recentFailuresOf(snapshot),
  };
  input.availableActions = availableActionsOf(input);
  return input;
}

/** 카드 → 성격 특성 (요약에 적힌 말 · 성격 종류). 행동을 정해 두는 표가 아니라 설명용 */
export function traitsOf(card = {}) {
  const words = ['탐구적', '독립적', '책임감'].filter((w) => String(card.summary ?? '').includes(w));
  return { words, personalityType: str(card.personalityType), saving: num(card.saving), risk: num(card.risk) };
}

function candidatesOf(input) {
  return [input.targetHome, ...(input.alternatives ?? [])].filter(Boolean);
}

/** 지금 고를 수 있는 행동 (항상 5개 이하). 고를 수 없는 행동은 검증에서 ACTION_UNAVAILABLE */
export function availableActionsOf(input) {
  const out = ['CHECK_WORLD_STATE'];
  if (input.presence.online && !input.presence.stale && input.places.length) out.push('MOVE_TO');
  if (input.availableActivities.length) out.push('WORK');
  if (candidatesOf(input).some((h) => buyable(h, input))) out.push('BUY_PROPERTY');
  out.push('REPORT_RESULT');
  return out;
}

function buyable(home, input) {
  return home.status === 'AVAILABLE' && home.price !== null && home.price <= input.economy.coins
    && !home.blockers.some((b) => b !== 'INSUFFICIENT_COIN');
}

/** 같은 입력은 같은 글 (키 순서 고정) — 캐시 · 재현용 */
export function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

// ---------- 출력: home-plan-v1 검증 ----------

const PLAN_KEYS = ['schema', 'selectedAction', 'arguments', 'reasonSummary', 'expectedCost', 'expectedResult', 'constraintsChecked'];

function forbiddenKeyIn(v) {
  if (Array.isArray(v)) return v.map(forbiddenKeyIn).find(Boolean) ?? null;
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.has(k.toLowerCase().replace(/[_\s-]/g, ''))) return k;
      const inner = forbiddenKeyIn(x);
      if (inner) return inner;
    }
  }
  return null;
}

/** 작은 JSON Schema 부분집합 (object · required · additionalProperties:false · string enum/pattern) */
export function schemaErrors(schema, value, path = 'arguments') {
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${path} 는 객체`];
    const errs = [];
    for (const k of schema.required ?? []) if (!(k in value)) errs.push(`${path}.${k} 필수`);
    for (const [k, v] of Object.entries(value)) {
      const s = schema.properties?.[k];
      if (!s) { if (schema.additionalProperties === false) errs.push(`${path}.${k} 허용되지 않은 칸`); continue; }
      errs.push(...schemaErrors(s, v, `${path}.${k}`));
    }
    return errs;
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') return [`${path} 는 문자열`];
    if (schema.enum && !schema.enum.includes(value)) return [`${path} 는 ${schema.enum.join(' · ')} 중 하나`];
    if (schema.pattern && !schema.pattern.test(value)) return [`${path} 형식`];
    return [];
  }
  return [`${path} 스키마 미지원`];
}

const reject = (code, detail) => ({ ok: false, code, detail });

/**
 * AI 응답 글을 검증한다. 통과하면 { ok:true, plan, masked }, 아니면 { ok:false, code, detail }.
 * @param {string} text 모델 응답 원문 (저장하지 않는다)
 * @param {object} input home-planner-input-v1
 * @param {object} [opts]
 * @param {number} [opts.currentWorldStateVersion] 지금 서버 스냅샷 version (판단 뒤 바뀌었으면 STALE_WORLD_STATE)
 */
export function validatePlan(text, input, { currentWorldStateVersion } = {}) {
  if (typeof text !== 'string' || !text.trim()) return reject('EMPTY_RESPONSE', '응답 없음');
  const t = text.trim();
  if (!t.startsWith('{') || !t.endsWith('}')) {
    const inner = t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
    let wrapped = false;
    try { wrapped = inner.length > 1 && typeof JSON.parse(inner) === 'object'; } catch { /* 감싼 JSON 도 없음 */ }
    return wrapped ? reject('EXTRA_TEXT', 'JSON 객체 하나만 허용 (앞뒤 설명 · 코드 블록 금지)') : reject('NOT_JSON', 'JSON 파싱 실패');
  }
  let plan;
  try { plan = JSON.parse(t); } catch { return reject('NOT_JSON', 'JSON 파싱 실패'); }
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return reject('NOT_JSON', 'JSON 객체가 아님');
  const bad = forbiddenKeyIn(plan);
  if (bad) return reject('REASONING_NOT_STORED', `금지 키 ${bad}`);
  if (plan.schema !== PLAN_SCHEMA) return reject('SCHEMA_MISMATCH', `schema 는 ${PLAN_SCHEMA}`);
  for (const k of PLAN_KEYS) if (!(k in plan)) return reject('MISSING_FIELD', `${k} 필수`);
  const extra = Object.keys(plan).filter((k) => !PLAN_KEYS.includes(k));
  if (extra.length) return reject('UNKNOWN_FIELD', `허용되지 않은 칸 ${extra.join(', ')}`);
  if (currentWorldStateVersion != null && input.worldStateVersion != null && input.worldStateVersion < currentWorldStateVersion)
    return reject('STALE_WORLD_STATE', `판단 version ${input.worldStateVersion} < 현재 ${currentWorldStateVersion}`);

  const action = plan.selectedAction;
  if (!ALLOWED_ACTIONS.includes(action)) return reject('UNKNOWN_ACTION', `허용 목록 밖 행동 ${String(action).slice(0, 40)}`);
  const argErrors = schemaErrors(TOOLS[action].arguments, plan.arguments);
  if (argErrors.length) return reject('INVALID_ARGUMENTS', argErrors.join('; '));
  if (typeof plan.reasonSummary !== 'string' || !plan.reasonSummary.trim()) return reject('INVALID_FIELD', 'reasonSummary 는 글');
  if ([...plan.reasonSummary].length > REASON_MAX) return reject('REASON_TOO_LONG', `reasonSummary ${REASON_MAX}자 이하`);
  if (!Number.isInteger(plan.expectedCost) || plan.expectedCost < 0) return reject('INVALID_FIELD', 'expectedCost 는 0 이상 정수');
  if (typeof plan.expectedResult !== 'string' || [...plan.expectedResult].length > RESULT_MAX) return reject('INVALID_FIELD', `expectedResult 는 ${RESULT_MAX}자 이하 글`);
  if (!Array.isArray(plan.constraintsChecked) || plan.constraintsChecked.length > 12 || plan.constraintsChecked.some((c) => typeof c !== 'string' || !CODE.test(c)))
    return reject('INVALID_FIELD', 'constraintsChecked 는 대문자 코드 목록 (12개 이하)');

  // 사전 조건 (입력의 서버 사실로만 판정)
  if (action === 'BUY_PROPERTY') {
    const home = candidatesOf(input).find((h) => h.propertyId === plan.arguments.propertyId);
    if (!home) return reject('UNKNOWN_PROPERTY', `후보에 없는 propertyId ${plan.arguments.propertyId}`);
    if (home.status !== 'AVAILABLE' || home.blockers.some((b) => b !== 'INSUFFICIENT_COIN')) return reject('PROPERTY_UNAVAILABLE', `${home.propertyId} 판매 중 아님`);
    if (home.price > input.economy.coins) return reject('INSUFFICIENT_FUNDS', `가격 ${home.price} > 보유 ${input.economy.coins}`);
    if (plan.expectedCost !== home.price) return reject('COST_MISMATCH', `expectedCost ${plan.expectedCost} ≠ 서버 가격 ${home.price}`);
  }
  if (action === 'WORK' && !input.availableActivities.includes(plan.arguments.activity))
    return reject('ACTIVITY_UNAVAILABLE', `지금 할 수 없는 활동 ${plan.arguments.activity}`);
  if (action === 'MOVE_TO' && !input.places.some((p) => p.placeId === plan.arguments.placeId))
    return reject('UNKNOWN_PLACE', `입력에 없는 장소 ${plan.arguments.placeId}`);
  if (!input.availableActions.includes(action)) return reject('ACTION_UNAVAILABLE', `지금 고를 수 없는 행동 ${action}`);

  const masked = plan.reasonSummary.replace(PII, '[가림]');
  return {
    ok: true,
    masked: masked !== plan.reasonSummary,
    plan: { ...plan, reasonSummary: masked, expectedResult: plan.expectedResult.replace(PII, '[가림]') },
  };
}

/**
 * 실행 관문 (1~2단계: 실행 없음). 검증 실패는 규칙 기반 폴백 대상, 통과해도 DRY_RUN 으로만 돌려준다.
 * 실제 실행기 연결은 3단계(Shadow Mode) 이후에 precheck 를 거쳐서만 붙인다.
 */
export function gate(text, input, { currentWorldStateVersion } = {}) {
  const v = validatePlan(text, input, { currentWorldStateVersion });
  if (!v.ok) return { executed: false, fallback: 'RULE', code: v.code, detail: v.detail };
  return { executed: false, fallback: null, code: 'DRY_RUN', plan: v.plan };
}
