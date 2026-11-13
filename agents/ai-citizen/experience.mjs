// ============================================================
//  AI 시민 경험 활용 (docs/agents/ai-citizen-experience-resume.md)
//
//  새 기억 시스템이 아니다. 서버가 이미 가진 행동 기록(agent_action_runs) · 판단 기록 · 코인 원장을
//  GET /api/v1/agent/experiences (agent-experience-v2, 자기 계정 · 끝난 행동만 · 24시간 안 활동별 실패/성공 몫) 로 읽어
//   1) 다음 판단과 관련 있는 최근 경험만 골라 모델 입력(experiences)에 넣고 (최대 5건 · 24시간 · 900자)
//   2) 같은 조건으로 실패한 활동을 실패 종류별 기간 동안 후보에서 뺀다 (Qwen 에게 말로 막지 않고 하네스가 막는다).
//
//  - 최신 스냅샷이 현재 사실이다. 경험에는 잔액 · 가격 · 소유를 넣지 않는다 (그 행동이 받은 원장 사유별 금액만).
//  - 다른 계정의 응답(playerId 불일치)은 통째로 버린다. 자유 글 · 원문은 쓰지 않는다.
//  - 모델 오류는 판단 기록(agent_decisions)에만 있고 행동 기록이 아니다 → 게임 활동을 막지 않는다.
//  - 이 모듈은 아무것도 실행하지 않는다 (읽기 한 번 + 순수 함수).
// ============================================================
import { classify } from '../core/failures.mjs';
import { stableStringify } from './home-planner.mjs';

export const EXPERIENCE_SCHEMA = 'agent-experience-v2';
/** 받을 수 있는 응답 (v1 = 최근 40건만, 예전 서버) */
export const EXPERIENCE_SCHEMAS = Object.freeze(['agent-experience-v1', 'agent-experience-v2']);
export const EXPERIENCE_RECORD = 'ai-citizen-experience-v1';
export const EXPERIENCE_PATH = '/api/v1/agent/experiences';
/** 끝난 시각 기준 이 기간 안 경험만 */
export const EXPERIENCE_WINDOW_MS = 24 * 60 * 60_000;
/** 모델 입력에 넣는 경험 수 */
export const EXPERIENCE_MAX = 5;
/** 모델 입력 experiences 칸 크기 상한 (stableStringify 글자 수) */
export const EXPERIENCE_MAX_CHARS = 900;
/** 서버에서 받는 최대 건수 (v2 서버 상한 60 — 최근 20 + 활동별 실패 3 · 성공 2 + 목표 판단 몫) */
export const EXPERIENCE_FETCH_LIMIT = 60;
/** 서버에 알려 주는 활동에 늘 붙이는 집 구매 기록. 서버가 이 활동마다 24시간 안 최근 실패 · 성공을 따로 찾는다 */
export const BUY_ACTIVITY_NAMES = Object.freeze(['ai_buy_home', 'home_buy']);

/**
 * 실패 종류(failure-v1) → 후보에서 빼는 기간. 0 이면 막지 않는다 (기존 재시도 · 백오프 · 최신 스냅샷 · precheck 가 판단).
 * 같은 활동이 그 뒤 한 번이라도 성공하면 기간과 상관없이 다시 연다.
 */
export const BLOCK_MS = Object.freeze({
  TRANSIENT_NETWORK: 0,
  RATE_LIMITED: 0,
  STALE_WORLD_STATE: 0,
  INSUFFICIENT_FUNDS: 0,
  AI_UNAVAILABLE: 0,
  PATH_NOT_FOUND: 10 * 60_000,
  VENUE_FULL: 10 * 60_000,
  UNCLASSIFIED: 30 * 60_000,      // 상태 의존 (장비 · 조건, 예: FISH_ROD_WORN). telemetry LoopDetector 30분과 같음
  CONTENT_LOCKED: 6 * 60 * 60_000,
  PERMANENT_INVALID: 6 * 60 * 60_000,
});

/** 재계획으로 이어진 원인 (active.mjs REPLAN_CAUSES 와 같은 값) */
const REPLAN_CODES = new Set(['PRICE_CHANGED', 'PROPERTY_UNAVAILABLE', 'PROPERTY_SOLD', 'PARCEL_SOLD', 'PARCEL_NOT_FOR_SALE', 'STALE_WORLD_STATE']);
const BUY_ACTIVITIES = new Set(['ai_buy_home', 'home_buy']);
const INCOME = new Set(['fishing', 'farming', 'minigame', 'sell']);
const CODE = /^[A-Z][A-Z0-9_]{1,39}$/;
const ACTIVITY = /^[a-z][a-z0-9_:-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const code = (v) => (typeof v === 'string' && CODE.test(v) ? v : null);

/**
 * 서버 응답 → 쓸 수 있는 경험 목록 (끝난 행동 · 기간 안 · actionKey 하나씩 · 새것 먼저).
 * 응답의 playerId 가 지금 계정과 다르면 빈 목록 (다른 시민 기록을 섞지 않는다).
 */
export function normalizeExperiences(json, { playerId = null, now = Date.now(), windowMs = EXPERIENCE_WINDOW_MS } = {}) {
  if (!EXPERIENCE_SCHEMAS.includes(json?.schema) || !Array.isArray(json.items)) return [];
  if (playerId && String(json.playerId ?? '').toLowerCase() !== String(playerId).toLowerCase()) return [];
  const seen = new Set();
  const out = [];
  for (const it of json.items) {
    const key = String(it?.actionKey ?? '');
    if (!UUID.test(key) || seen.has(key.toLowerCase())) continue;
    if (!['DONE', 'FAILED'].includes(it?.status)) continue;     // 진행 중 · 취소는 경험이 아니다
    const finished = Date.parse(it?.finishedAt ?? '');
    if (!Number.isFinite(finished) || finished > now + 60_000 || now - finished > windowMs) continue;
    const activity = typeof it?.activity === 'string' && ACTIVITY.test(it.activity) ? it.activity : null;
    if (!activity) continue;
    seen.add(key.toLowerCase());
    const failureCode = it.status === 'FAILED' ? (code(it.failureCode) ?? 'FAILED') : null;
    const rewards = Object.fromEntries(Object.entries(it.rewards ?? {}).filter(([k, v]) => code(k) && num(v) !== null).slice(0, 4).map(([k, v]) => [k, num(v)]));
    out.push({
      actionKey: key.toLowerCase(), activity, policy: it.policy === 'AI' ? 'AI' : 'RULE', outcome: it.status === 'DONE' ? 'success' : 'failure',
      failureCode, failureClass: failureCode ? (code(it.failureClass) ?? classify(failureCode)) : null,
      decisionId: num(it.decisionId), goalKey: typeof it.goalKey === 'string' ? it.goalKey.slice(0, 80) : null, finishedAt: finished, rewards,
    });
  }
  return out.sort((a, b) => b.finishedAt - a.finishedAt);
}

/**
 * 같은 조건 반복 실패 차단: 활동별 가장 최근 결과가 실패이고, 그 실패 종류의 기간이 아직 안 지났으면 후보에서 뺀다.
 * 더 새 성공(규칙이 한 것 포함)이 있으면 막지 않는다. 기간이 지나면 다시 연다 (옛 실패로 영구 차단하지 않음).
 * @returns {{activity:string, code:string, failureClass:string, until:string}[]} 이름순
 */
export function blockedActivitiesOf(items = [], { now = Date.now(), blockMs = BLOCK_MS } = {}) {
  const latest = new Map();
  for (const e of items) if (!latest.has(e.activity) || latest.get(e.activity).finishedAt < e.finishedAt) latest.set(e.activity, e);
  const out = [];
  for (const e of latest.values()) {
    if (e.outcome !== 'failure') continue;
    const ms = blockMs[e.failureClass] ?? blockMs.UNCLASSIFIED;
    if (!ms || e.finishedAt + ms <= now) continue;
    out.push({ activity: e.activity, code: e.failureCode, failureClass: e.failureClass, until: new Date(e.finishedAt + ms).toISOString() });
  }
  return out.sort((a, b) => a.activity.localeCompare(b.activity));
}

/** 관련성 점수 (0 이면 모델 입력에 넣지 않는다) — 설계 문서 3절 */
export function relevanceOf(e, { activities = [], goalKey = 'long.home' } = {}) {
  const candidate = activities.includes(e.activity);
  let s = 0;
  if (e.outcome === 'failure' && candidate) s = Math.max(s, 5);
  if (e.outcome === 'failure' && REPLAN_CODES.has(e.failureCode)) s = Math.max(s, 4);
  if (BUY_ACTIVITIES.has(e.activity)) s = Math.max(s, 4);
  if (e.goalKey && e.goalKey === goalKey) s = Math.max(s, 3);
  if (e.outcome === 'success' && candidate) s = Math.max(s, INCOME.has(e.activity) ? 3 : 2);
  return s;
}

/** 모델에게 보여 줄 한 건 (현재 사실 · 자유 글 없음) */
function viewOf(e, now, times) {
  return { activity: e.activity === 'ai_buy_home' || e.activity === 'home_buy' ? 'buy_home' : e.activity, by: e.policy, outcome: e.outcome,
    failure: e.failureCode, times, minutesAgo: Math.max(0, Math.round((now - e.finishedAt) / 60_000)), rewards: e.rewards };
}

/**
 * 다음 판단에 줄 경험 고르기. 같은 (활동 · 출처 · 실패 코드) 의 실패는 가장 새 것 하나로 묶고 times 로 센다.
 * 점수 → 새것 순, 최대 max 건, stableStringify 가 maxChars 를 넘으면 낮은 순위부터 뺀다.
 * @returns {{ experiences: object[], picked: object[], chars: number }} picked = 원래 항목 (기록용 actionKey · 출처)
 */
export function selectExperiences(items = [], { activities = [], goalKey = 'long.home', now = Date.now(), max = EXPERIENCE_MAX,
  maxChars = EXPERIENCE_MAX_CHARS } = {}) {
  const groups = new Map();
  for (const e of items) {
    const score = relevanceOf(e, { activities, goalKey });
    if (!score) continue;
    const k = e.outcome === 'failure' ? `F|${e.activity}|${e.policy}|${e.failureCode}` : `S|${e.actionKey}`;
    const g = groups.get(k);
    if (g) { g.times++; if (e.finishedAt > g.e.finishedAt) g.e = e; } else groups.set(k, { e, score, times: 1 });
  }
  const ranked = [...groups.values()].sort((a, b) => b.score - a.score || b.e.finishedAt - a.e.finishedAt).slice(0, Math.max(0, max));
  let picked = ranked;
  let experiences = picked.map((g) => viewOf(g.e, now, g.times));
  while (experiences.length && stableStringify(experiences).length > maxChars) {
    picked = picked.slice(0, -1);
    experiences = experiences.slice(0, -1);
  }
  // relevant = 관련성 필터(점수 > 0) · 같은 실패 묶기 뒤 후보 수 (최대 건수 · 글자 수로 자르기 전)
  return { experiences, picked: picked.map((g) => g.e), chars: experiences.length ? stableStringify(experiences).length : 0, relevant: groups.size };
}

/**
 * 서버에서 자기 경험을 읽는다. 실패해도 던지지 않는다 (경험 없이 판단 — 예전 동작).
 * @returns {Promise<{ ok: boolean, items: object[], openActions: number|null }>}
 */
export async function fetchExperiences(api, { playerId = null, now = Date.now(), activities = [], goalKey = 'long.home' } = {}) {
  try {
    const acts = [...new Set([...activities, ...BUY_ACTIVITY_NAMES])].filter((a) => ACTIVITY.test(a)).slice(0, 8);
    const q = new URLSearchParams({ hours: '24', limit: String(EXPERIENCE_FETCH_LIMIT), activities: acts.join(','), goalKey });
    const res = await api('GET', `${EXPERIENCE_PATH}?${q}`);
    if (!res?.ok || !EXPERIENCE_SCHEMAS.includes(res.json?.schema)) return { ok: false, items: [], openActions: null, scan: null };
    if (playerId && String(res.json.playerId ?? '').toLowerCase() !== String(playerId).toLowerCase()) return { ok: false, items: [], openActions: null, scan: null };
    const scan = res.json.scan && typeof res.json.scan === 'object' ? { rows: num(res.json.scan.rows), capped: res.json.scan.capped === true } : null;
    // 문제 C: 서버 조회 통계 (없는 예전 서버면 null — 0 으로 채우지 않음)
    const st = res.json.stats && typeof res.json.stats === 'object' ? res.json.stats : null;
    const stats = { windowHours: num(st?.windowHours ?? res.json.windowHours), serverFinished: num(st?.finishedInWindow ?? scan?.rows),
      serverReturned: Array.isArray(res.json.items) ? res.json.items.length : null,
      capped: typeof st?.capped === 'boolean' ? st.capped : (typeof res.json.scan?.capped === 'boolean' ? res.json.scan.capped : null),
      limitReached: typeof st?.limitReached === 'boolean' ? st.limitReached : null };
    return { ok: true, items: normalizeExperiences(res.json, { playerId, now }), openActions: num(res.json.openActions), schema: res.json.schema, scan, stats };
  } catch { return { ok: false, items: [], openActions: null, scan: null }; }
}

/**
 * 판단 하나에 쓸 경험 (Shadow · ACTIVE 공통): 서버에서 읽기 → 차단 후보(그 판단의 후보 활동 중 실패 기간 안인 것) → 관련 경험 고르기.
 * failures = 후보 밖 활동까지 포함한 "읽은 실패 (기간 안)" — 진단용이지 차단이 아니다.
 * 실제로 후보에서 뺀 활동은 buildPlannerInput 의 input.experienceBlocks (후보였고 쿨다운 · 물고기 조건으로 이미 빠지지 않은 것만).
 * 못 읽으면 경험 없이 (ok:false, 차단 없음 — 예전 동작).
 */
export async function loadExperience(api, { playerId = null, activities = [], goalKey = 'long.home', now = Date.now() } = {}) {
  const read = await fetchExperiences(api, { playerId, now, activities, goalKey });
  const failures = read.ok ? blockedActivitiesOf(read.items, { now }) : [];
  const blocked = failures.filter((b) => activities.includes(b.activity));
  const sel = read.ok ? selectExperiences(read.items, { activities, goalKey, now }) : { experiences: [], picked: [], chars: 0, relevant: null };
  return { ok: read.ok, blocked, failures, ...sel, fetched: read.ok ? read.items.length : null, stats: read.stats ?? null,
    openActions: read.openActions, schema: read.schema ?? null, scan: read.scan ?? null };
}

/**
 * 판단 기록 experience 칸 (서버 AgentShadowRecord.experience 와 같은 모양): 보여 준 경험의 행동 키 · AI/RULE 수 ·
 * 끊긴 동안 끝난 경험 수(복구 뒤 첫 판단에서만) · 하네스가 막은 활동.
 */
export function experienceRecordOf({ ok, picked = [], blocked = [], chars = 0, downSince = null, downMs = null, now = Date.now(), scan = null,
  fetched = null, relevant = null, stats = null }) {
  // 끊긴 시각 그대로 (모델 응답을 기다린 시간만큼 밀리지 않게). 없으면 끊김 길이로 (예전 호출)
  const downFrom = Number.isFinite(downSince) ? downSince : Number.isFinite(downMs) && downMs > 0 ? now - downMs : null;
  return {
    v: EXPERIENCE_RECORD, source: ok ? 'SERVER' : 'UNAVAILABLE', provided: picked.length,
    ai: picked.filter((e) => e.policy === 'AI').length, rule: picked.filter((e) => e.policy === 'RULE').length,
    whileDown: downFrom === null ? null : picked.filter((e) => e.finishedAt >= downFrom).length,
    chars, actionKeys: picked.map((e) => e.actionKey).slice(0, 5),
    // 실제로 그 판단의 후보에서 뺀 활동만 (Shadow · ACTIVE 는 input.experienceBlocks 를 넘긴다 — 후보 밖 실패는 여기 없다)
    blocked: blocked.slice(0, 4).map((b) => ({ activity: b.activity, code: b.code, until: b.until })),
    // 문제 C: 조회 통계 (모르는 값은 null = 기록 없음). 서버 판단 기록 정리기(AgentShadowRecord.experience)가 같은 칸을 남긴다
    windowHours: stats?.windowHours ?? null, serverFinished: stats?.serverFinished ?? null, serverReturned: stats?.serverReturned ?? null,
    fetched: ok ? fetched : null, relevant: ok ? relevant : null, capped: stats?.capped ?? null, limitReached: stats?.limitReached ?? null,
  };
}
