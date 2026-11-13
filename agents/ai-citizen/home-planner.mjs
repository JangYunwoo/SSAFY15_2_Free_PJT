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

/**
 * v2 (5단계): economy.fishOwned · fishValue, recentResults 추가 · WORK 활동 sell (v1 의 칸은 그대로)
 * v3 (8단계): citizen.traits (카드)
 * v4 (운영 1회 ACTIVE): 실행 계획이 허락한 도구로 후보를 좁힐 수 있다 (actions). 좁히면 그 밖 도구는 availableActions 에서 빠지고,
 *   구매가 허락되지 않았으면 buyCandidates 도 비운다 (살 수 있어도 후보로 내밀지 않음). actions 를 안 주면 v3 와 같은 후보.
 * v5 (경험 활용 · docs/agents/ai-citizen-experience-resume.md): experiences(서버 행동 기록에서 고른 관련 경험, 최대 5건 · 있을 때만 모델에) ·
 *   experienceBlocks(같은 조건 반복 실패로 하네스가 잠시 뺀 활동 — availableActivities 에서 빠진다). 둘 다 안 주면 v4 와 같은 후보 · 같은 모델 입력.
 * v6 (운영 단계 · ai-citizen-experience-home-production.md): experienceBlocks 는 그 판단의 후보였고 실제로 뺀 활동만 (후보 밖 실패 없음) ·
 *   economy.fishScope = owned(보유 전체, 예전과 같음) | session(운영 판매 단계: 서버가 정한 이번 낚시 물고기만 fishOwned · fishValue 에).
 *   모델에게 보이는 모양은 v5 와 같다 (fish 칸 값만 범위가 다름).
 */
export const INPUT_SCHEMA = 'home-planner-input-v6';
export const PLAN_SCHEMA = 'home-plan-v1';
export const REASON_MAX = 120;
export const RESULT_MAX = 120;
export const MAX_ALTERNATIVES = 5;
/** 이 시간보다 오래된 관측이면 같은 version 이어도 CHECK_WORLD_STATE 를 다시 허용한다 */
export const STATE_STALE_MS = 5 * 60_000;
/** 목표를 앞으로 움직이는 행동. 이 중 하나도 고를 수 없으면 모델을 부르지 않고 규칙 폴백 (무한 반복 방지) */
export const PROGRESS_ACTIONS = Object.freeze(['CHECK_WORLD_STATE', 'MOVE_TO', 'WORK', 'BUY_PROPERTY']);

/** 서버 AgentWorldState.FORBIDDEN_KEYS 와 같다 (core-contract 1절: 추론 원문 저장 금지) */
export const FORBIDDEN_KEYS = Object.freeze(new Set(['reasoning', 'thought', 'thoughts', 'prompt', 'raw', 'rawtext',
  'chainofthought', 'cot', 'systemprompt']));
/** 서버 AgentMind.PII 와 같은 모양: 메일 · 전화 · URL → [가림] */
export const PII = /[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d -]{7,}\d|https?:\/\/\S+/g;

/** 수입 활동: 기존 실행기 모듈이 있는 것만 (life.mjs 낚시 · farm.mjs 농사 · minigame.mjs) */
export const INCOME_ACTIVITIES = Object.freeze(['fishing', 'farming', 'minigame']);
/** 잡아 둔 물고기 팔기 (5단계, life.mjs sell → POST /api/v1/fishing/catches/sell-all). 물고기가 있을 때만 WORK 의 선택지 */
export const SELL_ACTIVITY = 'sell';
export const WORK_ACTIVITIES = Object.freeze([...INCOME_ACTIVITIES, SELL_ACTIVITY]);
/** 최근 결과는 이만큼만 모델 입력에 (새 장기 기억 아님 — 실험 중 실행기가 가진 직전 결과) */
export const RECENT_RESULTS_MAX = 3;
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
    description: '수입 활동 하나를 한다 (availableActivities 안에서만). sell 은 잡아 둔 물고기를 팔아 보유금을 늘린다',
    arguments: { type: 'object', additionalProperties: false, required: ['activity'], properties: { activity: { type: 'string', enum: WORK_ACTIVITIES } } },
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
 * @param {{worldStateVersion:number, ledgerVersion:number}|null} [p.lastCheck] 직전 판단에서 이미 확인한 상태 version
 *        (같은 version · 같은 원장 · 관측이 오래되지 않았으면 CHECK_WORLD_STATE 를 후보에서 뺀다)
 * @param {number} [p.staleAfterMs] 관측이 이보다 오래되면 같은 version 이어도 다시 확인 허용
 * @param {number} [p.now]
 * @param {string[]|null} [p.actions] v4: 실행 계획이 허락한 도구 (예: 운영 1회 낚시 ['WORK']). REPORT_RESULT 는 늘 남는다. null 이면 좁히지 않음
 */
export function buildPlannerInput({ snapshot, properties = [], card = {}, goal, targetHomeId, activities = WORK_ACTIVITIES, places = [], lastCheck = null,
  staleAfterMs = STATE_STALE_MS, now = Date.now(), fishValue = null, recentResults = [], actions = null, experiences = null, blockedActivities = [], fishScope = 'owned' }) {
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
  // v5: 같은 조건으로 실패한 활동 (experience.mjs blockedActivitiesOf, 실패 종류별 기간 · 더 새 성공이면 이미 빠져 있음)
  const blocks = (Array.isArray(blockedActivities) ? blockedActivities : []).filter((b) => b && WORK_ACTIVITIES.includes(b.activity))
    .map((b) => ({ activity: b.activity, code: str(b.code), until: str(b.until) })).sort((a, b) => a.activity.localeCompare(b.activity));
  const blocked = new Set(blocks.map((b) => b.activity));
  const fishOwned = num(snapshot.content?.fishing?.owned) ?? 0;
  // sell 은 서버가 센 보유 물고기가 있을 때만 (없으면 팔 것이 없다)
  // 차단 전 후보 (계획이 허락 · 쿨다운 아님 · 판매면 물고기 있음). 실제 차단 기록은 이 중에서만 (후보 밖 실패를 '막았다' 고 적지 않음)
  const beforeBlock = WORK_ACTIVITIES.filter((a) => activities.includes(a) && !cooling.has(a) && (a !== SELL_ACTIVITY || fishOwned > 0));
  const availableActivities = beforeBlock.filter((a) => !blocked.has(a));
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
    // 사는 집 수: 서버의 residentialHomes(HOME · APARTMENT · OFFICETEL). 없는 예전 서버면 homes(부동산 전체)로 — 더 일찍 "완료"로 보는 쪽이라 안전
    economy: { coins, ...debtOf(economy), homesOwned: num(economy.residentialHomes) ?? num(economy.homes) ?? 0,
      fishOwned, fishValue: fishOwned > 0 ? num(fishValue) : 0, fishScope: fishScope === 'session' ? 'session' : 'owned' },
    targetHome: target,
    shortfall: target?.price == null ? null : Math.max(target.price - coins, 0),
    alternatives: alternatives.map((h) => ({ ...h, shortfall: Math.max(h.price - coins, 0) })),
    availableActivities,
    cooldowns,
    presence: { online: presence.online === true, stale: presence.stale !== false, placeId: str(presence.placeId) },
    places: sortedPlaces,
    recentFailures: recentFailuresOf(snapshot),
    recentResults: recentResultsOf(recentResults),
    experiences: experiencesOf(experiences),
    experienceBlocks: blocks.filter((b) => beforeBlock.includes(b.activity)),
  };
  input.stateCheck = stateCheckOf(input, snapshot, lastCheck, staleAfterMs, now);
  input.buyCandidates = candidatesOf(input).filter((h) => buyable(h, input)).map((h) => ({ propertyId: h.propertyId, name: h.name, price: h.price }));
  input.availableActions = availableActionsOf(input);
  if (Array.isArray(actions)) {
    // v4: 계획이 허락한 도구로만. 허락하지 않은 구매는 후보 자체를 보여 주지 않는다 (모델이 고를 수 없는 행동을 권하지 않게)
    const allowed = new Set([...actions.filter((a) => ALLOWED_ACTIONS.includes(a)), 'REPORT_RESULT']);
    if (!allowed.has('BUY_PROPERTY')) input.buyCandidates = [];
    input.availableActions = input.availableActions.filter((a) => allowed.has(a));
    input.actionLimit = [...allowed].sort();
  }
  input.fallback = fallbackOf(input);
  return input;
}

/**
 * 직전 실제 결과 (실행기가 서버 결과로 만든 구조화 요약, 최대 RECENT_RESULTS_MAX 개, 새것 먼저). 글 · 원문 없이 정해진 칸만.
 * { action, activity, propertyId, outcome: success|failure|skipped, failure, caught, sold, coinsDelta, coinCauses: { 원장 사유: 합 } }
 */
export function recentResultsOf(list = []) {
  const code = (v) => (typeof v === 'string' && CODE.test(v) ? v : null);
  return (Array.isArray(list) ? list : []).slice(-RECENT_RESULTS_MAX).reverse().map((r) => ({
    action: code(r?.action),
    activity: WORK_ACTIVITIES.includes(r?.activity) ? r.activity : null,
    propertyId: typeof r?.propertyId === 'string' && ID.test(r.propertyId) ? r.propertyId : null,
    outcome: ['success', 'failure', 'skipped'].includes(r?.outcome) ? r.outcome : null,
    failure: code(r?.failure),
    caught: num(r?.caught),
    sold: num(r?.sold),
    coinsDelta: num(r?.coinsDelta),
    coinCauses: Object.fromEntries(Object.entries(r?.coinCauses ?? {}).filter(([k, v]) => code(k) && num(v) !== null).slice(0, 6).map(([k, v]) => [k, num(v)])),
  }));
}

/**
 * v5: 모델에게 보여 줄 경험 (experience.mjs selectExperiences 의 experiences, 이미 최대 5건 · 크기 상한 적용). 정해진 칸만 다시 거른다.
 * { activity, by: AI|RULE, outcome: success|failure, failure, times, minutesAgo, rewards: { 원장 사유: 금액 } }
 */
export function experiencesOf(list) {
  const code = (v) => (typeof v === 'string' && CODE.test(v) ? v : null);
  return (Array.isArray(list) ? list : []).slice(0, 5).map((e) => ({
    activity: typeof e?.activity === 'string' && /^[a-z][a-z0-9_:-]{0,39}$/.test(e.activity) ? e.activity : null,
    by: e?.by === 'AI' ? 'AI' : 'RULE',
    outcome: e?.outcome === 'success' ? 'success' : 'failure',
    failure: code(e?.failure),
    times: num(e?.times) ?? 1,
    minutesAgo: num(e?.minutesAgo),
    rewards: Object.fromEntries(Object.entries(e?.rewards ?? {}).filter(([k, v]) => code(k) && num(v) !== null).slice(0, 4).map(([k, v]) => [k, num(v)])),
  })).filter((e) => e.activity);
}

/** 상태 확인 반복 방지: 직전에 확인한 version 과 같고 관측이 새것이면 다시 확인할 이유가 없다 */
function stateCheckOf(input, snapshot, lastCheck, staleAfterMs, now) {
  const observed = Date.parse(snapshot.observedAt ?? '');
  const fresh = Number.isFinite(observed) && now - observed <= staleAfterMs;
  const lastWorldStateVersion = num(lastCheck?.worldStateVersion);
  const lastLedgerVersion = num(lastCheck?.ledgerVersion);
  const same = lastWorldStateVersion !== null && lastWorldStateVersion === input.worldStateVersion && lastLedgerVersion === input.ledgerVersion;
  return { lastWorldStateVersion, lastLedgerVersion, fresh, recheckAllowed: !(same && fresh) };
}

/** 목표 완료가 아닌데 목표를 움직일 행동이 하나도 없으면 규칙 폴백 (모델을 부르지 않는다) */
function fallbackOf(input) {
  if (goalDone(input)) return null;
  return input.availableActions.some((a) => PROGRESS_ACTIONS.includes(a)) ? null : 'NO_VALID_ACTION';
}

const goalDone = (input) => (input.economy.homesOwned ?? 0) > 0;

/** 카드 → 성격 특성 (요약에 적힌 말 · 성격 종류). 행동을 정해 두는 표가 아니라 설명용 */
/**
 * 성격 (입력 v3, 8단계): 대상 시민 카드의 기존 칸에서만 — summary(성격 한 줄) · quirk(버릇) · personalityType · economyType · saving · risk.
 * 이름별 분기 없음. 글은 짧게 자른다 (모델 입력 크기 · 숨은 지시 방지).
 */
export function traitsOf(card = {}) {
  const clip = (s, n) => (s == null ? null : [...String(s).replace(/\s+/g, ' ').trim()].slice(0, n).join('') || null);
  return { summary: clip(card.summary, 60), quirk: clip(card.quirk, 80), personalityType: str(card.personalityType),
    economyType: str(card.economyType), saving: num(card.saving), risk: num(card.risk) };
}

function candidatesOf(input) {
  return [input.targetHome, ...(input.alternatives ?? [])].filter(Boolean);
}

/** 지금 고를 수 있는 행동 (항상 5개 이하). 고를 수 없는 행동은 검증에서 ACTION_UNAVAILABLE */
export function availableActionsOf(input) {
  if (goalDone(input)) return ['REPORT_RESULT'];
  const out = [];
  if (input.stateCheck?.recheckAllowed !== false) out.push('CHECK_WORLD_STATE');
  if (input.presence.online && !input.presence.stale && input.places.length) out.push('MOVE_TO');
  if (input.availableActivities.length) out.push('WORK');
  if (candidatesOf(input).some((h) => buyable(h, input))) out.push('BUY_PROPERTY');  // = buyCandidates 가 있음
  out.push('REPORT_RESULT');
  return out;
}

function buyable(home, input) {
  return home.status === 'AVAILABLE' && home.price !== null && home.price <= input.economy.coins
    && !home.blockers.some((b) => b !== 'INSUFFICIENT_COIN');
}

/** 행동별 고를 수 있는 인자 값 (서버가 만든 후보만) */
export function argumentOptionsOf(input) {
  return {
    CHECK_WORLD_STATE: [{}],
    MOVE_TO: input.places.map((p) => ({ placeId: p.placeId })),
    WORK: input.availableActivities.map((activity) => ({ activity })),
    BUY_PROPERTY: input.buyCandidates.map((h) => ({ propertyId: h.propertyId })),
    REPORT_RESULT: (goalDone(input) ? ['DONE'] : ['WAITING', 'BLOCKED']).map((status) => ({ status })),
  };
}

/**
 * 모델에게 보여 줄 부분만 (home-planner-input-v1 에서 다시 추림).
 * 살 수 없는 집에는 propertyId 를 주지 않는다 (가격 참고용). 행동 가능 여부 · shortfall 은 서버가 정한 값.
 */
export function modelViewOf(input) {
  const buyIds = new Set(input.buyCandidates.map((h) => h.propertyId));
  const t = input.targetHome;
  return {
    goal: { type: 'BUY_HOME', contract: 'HOME_OWNER / long.home', display: input.goal.display, done: goalDone(input) },
    citizen: { name: input.citizen.name, personality: input.citizen.traits.summary, habit: input.citizen.traits.quirk },
    coins: input.economy.coins,
    loans: { active: input.economy.activeLoans, owed: input.economy.owed },
    shortfall: input.shortfall,
    targetHome: t ? { name: t.name, price: t.price, status: t.status, buyable: buyIds.has(t.propertyId),
      ...(buyIds.has(t.propertyId) ? { propertyId: t.propertyId } : {}) } : null,
    buyCandidates: input.buyCandidates,
    referenceHomes: input.alternatives.filter((h) => !buyIds.has(h.propertyId)).map((h) => ({ name: h.name, price: h.price, shortfall: h.shortfall })),
    availableActivities: input.availableActivities,
    cooldowns: input.cooldowns,
    stateCheck: { recheckAllowed: input.stateCheck.recheckAllowed },
    recentFailures: input.recentFailures,
    // v2: 물고기 · 최근 결과는 있을 때만 (없으면 v1 과 같은 모양 — 2단계 평가 상태들은 물고기 0)
    ...(input.economy.fishOwned > 0 ? { fish: { owned: input.economy.fishOwned, saleValue: input.economy.fishValue,
      coversShortfall: input.shortfall != null && input.economy.fishValue != null && input.economy.fishValue >= input.shortfall } } : {}),
    ...(input.recentResults?.length ? { recentResults: input.recentResults } : {}),
    // v5: 관련 경험은 있을 때만 (없으면 v4 와 같은 모양)
    ...(input.experiences?.length ? { experiences: input.experiences } : {}),
    availableActions: input.availableActions,
  };
}

/**
 * Ollama `format` 에 넣는 home-plan-v1 JSON Schema (입력마다 다름).
 * 고를 수 있는 (행동, 인자) 조합만 anyOf 가지로 만든다: 살 수 없는 집 · 쉬는 활동 · 반복 확인은 문법상 나올 수 없다.
 * 검증기(validatePlan)는 그대로 다시 검사한다 — 이 스키마는 생성 품질용이지 안전 장치가 아니다.
 */
export function planSchemaOf(input) {
  const opts = argumentOptionsOf(input);
  const branches = [];
  for (const action of input.availableActions) {
    for (const args of opts[action]) {
      const cost = action === 'BUY_PROPERTY' ? input.buyCandidates.find((h) => h.propertyId === args.propertyId).price : 0;
      branches.push({
        type: 'object', additionalProperties: false, required: PLAN_KEYS,
        properties: {
          schema: { type: 'string', const: PLAN_SCHEMA },
          selectedAction: { type: 'string', const: action },
          arguments: { type: 'object', additionalProperties: false, required: Object.keys(args),
            properties: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, { type: 'string', const: v }])) },
          reasonSummary: { type: 'string', minLength: 1, maxLength: REASON_MAX },
          expectedCost: { type: 'integer', const: cost },
          expectedResult: { type: 'string', minLength: 1, maxLength: RESULT_MAX },
          constraintsChecked: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'string', pattern: CODE.source } },
        },
      });
    }
  }
  return branches.length === 1 ? branches[0] : { anyOf: branches };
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

/** 자리표시 문자열: {shortfall} · {{x}} · ${x} · <shortfall> · %s */
export const PLACEHOLDER = /\{\{|\}\}|\{[^{}]*\}|\$\{|<[A-Za-z_][A-Za-z0-9_]*>|%[sd]/;
/** 글 속 숫자 (1,100 → 1100) */
export const numbersIn = (text) => [...String(text).replace(/(\d),(?=\d{3}(?!\d))/g, '$1').matchAll(/\d+/g)].map((m) => Number(m[0]));
/** "1100냥이 부족" · "부족 금액 1100" 처럼 부족과 붙은 숫자 */
const shortfallClaims = (text) => {
  const t = String(text).replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  return [...t.matchAll(/(\d+)\s*(?:냥|벨|원)?\s*(?:이|가|만큼|정도)?\s*부족/g), ...t.matchAll(/부족(?:한|분)?\s*(?:금액|돈)?\s*(?:은|는|이|가|:)?\s*(\d+)/g)]
    .map((m) => Number(m[1]));
};

/**
 * 이유 요약 검사 (3B 관찰 뒤 · 프롬프트 v6). 숫자는 모델이 계산하지 않고 서버 값(input)만 쓴다.
 * - 자리표시가 남으면 REASON_PLACEHOLDER
 * - 이유의 숫자는 모두 입력 값(보유금 · 대출 · shortfall · 집값 · 대안 shortfall)이어야 하고, "부족" 과 붙은 숫자는 shortfall(또는 대안 shortfall)
 * - shortfall 이 0 이면 "부족" 이라고 쓰지 않는다 · shortfall 이 있는데 WORK 를 고르면 이유에 그 shortfall 을 그대로 쓴다
 * 어긋나면 REASON_MISMATCH. 둘 다 구조 오류라 한 번 다시 묻고, 그래도 어긋나면 규칙 폴백.
 */
export function reasonProblem(plan, input) {
  const text = plan.reasonSummary;
  if (PLACEHOLDER.test(text) || PLACEHOLDER.test(plan.expectedResult)) return reject('REASON_PLACEHOLDER', '자리표시 대신 입력의 실제 숫자로 완성된 문장을 쓴다');
  const sf = input.shortfall;
  const altShort = input.alternatives.map((h) => h.shortfall);
  const known = new Set([input.economy.coins, input.economy.owed, sf, input.targetHome?.price, input.economy.fishOwned, input.economy.fishValue,
    ...(input.activityTrial ? [input.activityTrial.maxActions, input.activityTrial.maxSpend, input.economy.homesOwned] : []),
    ...input.alternatives.flatMap((h) => [h.price, h.shortfall]), ...input.buyCandidates.map((h) => h.price),
    ...(input.recentResults ?? []).flatMap((r) => [r.caught, r.sold, r.coinsDelta, ...Object.values(r.coinCauses ?? {})].map((n) => (n == null ? null : Math.abs(n)))),
    ...(input.experiences ?? []).flatMap((e) => [e.times, e.minutesAgo, ...Object.values(e.rewards ?? {}).map((n) => Math.abs(n))])]
    .filter((n) => n != null));
  const stray = numbersIn(text).find((n) => !known.has(n));
  if (stray !== undefined) return reject('REASON_MISMATCH', `이유의 숫자 ${stray} 는 입력에 없다${sf != null ? ` (input.shortfall=${sf})` : ''}`);
  const wrongClaim = shortfallClaims(text).find((n) => n !== sf && !altShort.includes(n));
  if (wrongClaim !== undefined) return reject('REASON_MISMATCH', `부족 금액 ${wrongClaim} ≠ input.shortfall ${sf}`);
  if (sf === 0 && /부족/.test(text)) return reject('REASON_MISMATCH', 'input.shortfall 이 0 이다: "부족" 대신 돈이 충분하다고 쓴다');
  if (sf > 0 && plan.selectedAction === 'WORK' && !numbersIn(text).includes(sf))
    return reject('REASON_MISMATCH', `WORK 이유에 input.shortfall ${sf} 를 숫자 그대로 쓴다`);
  // 입력 v5 (경험 비교에서 발견): 낚시를 고르고 이유에 "농사" 라고 쓰는 일 → 고른 활동과 다른 활동 이름은 모순
  const other = plan.selectedAction === 'WORK' ? otherActivityIn(text, plan.arguments?.activity) : null;
  if (other) return reject('REASON_MISMATCH', `이유의 활동 "${ACTIVITY_WORDS[other].label}" 이 고른 활동 ${plan.arguments.activity} 와 다르다 (고른 활동 이름을 쓴다)`);
  return null;
}

/** 활동 → 이유에서 그 활동을 가리키는 한국어 낱말 (낚시 · 물고기 팔기는 서로 이어지는 일이라 서로 모순으로 보지 않는다) */
export const ACTIVITY_WORDS = Object.freeze({
  fishing: { label: '낚시', re: /낚시/, linked: ['sell'] },
  sell: { label: '물고기 팔기', re: /판매|팔아|팔기|판다/, linked: ['fishing'] },
  farming: { label: '농사', re: /농사|농장|밭/, linked: [] },
  minigame: { label: '미니게임', re: /미니\s*게임/, linked: [] },
});

/** 이유 글에 고른 활동이 아닌 (이어지지도 않는) 활동 이름이 있으면 그 활동 */
export function otherActivityIn(text, chosen) {
  const mine = ACTIVITY_WORDS[chosen];
  if (!mine) return null;
  return Object.keys(ACTIVITY_WORDS).find((a) => a !== chosen && !mine.linked.includes(a) && ACTIVITY_WORDS[a].re.test(String(text))) ?? null;
}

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
  if (input.fallback) return reject(input.fallback, '목표를 움직일 행동이 없음 (규칙 폴백)');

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
  if (input.activityTrial && plan.expectedCost !== 0) return reject('COST_MISMATCH', '무료 활동 검증은 expectedCost 0만 허용');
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
  if (action === 'CHECK_WORLD_STATE' && input.stateCheck?.recheckAllowed === false)
    return reject('CHECK_REPEATED', `version ${input.worldStateVersion} 은 이미 확인함 (가격 · 원장 변경 또는 오래된 관측일 때만 다시 확인)`);
  if (action === 'REPORT_RESULT' && !argumentOptionsOf(input).REPORT_RESULT.some((o) => o.status === plan.arguments.status))
    return reject('INVALID_ARGUMENTS', `지금 보고할 수 없는 상태 ${plan.arguments.status}`);
  if (!input.availableActions.includes(action)) return reject('ACTION_UNAVAILABLE', `지금 고를 수 없는 행동 ${action}`);
  const why = reasonProblem(plan, input);
  if (why) return why;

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
  if (input.fallback) return { executed: false, fallback: 'RULE', code: input.fallback, detail: '목표를 움직일 행동이 없음 (모델 판단 없이 규칙 폴백)' };
  const v = validatePlan(text, input, { currentWorldStateVersion });
  if (!v.ok) return { executed: false, fallback: 'RULE', code: v.code, detail: v.detail };
  return { executed: false, fallback: null, code: 'DRY_RUN', plan: v.plan };
}
