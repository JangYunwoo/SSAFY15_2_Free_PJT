// ============================================================
//  평가기 (로드맵 1단계): 행동 하나의 수명을 서버에 남기고, 멈춤 · 무한 반복을 실행기 안에서도 알아챈다.
//
//  ActionTracker  begin(activity) → start → progress … → done / fail(code) / cancel(reason)
//                 보고마다 같은 actionKey(멱등 키)를 쓴다. 네트워크 · 429 · 5xx 는 줄에 남겨 다시 보낸다.
//                 서버(POST /api/v1/agent/actions)는 같은 키를 한 행으로만 저장하고 상태를 앞으로만 옮긴다.
//  failureCodeOf  API 응답 → 실패 코드 (RATE_LIMITED · SERVER_ERROR · TIMEOUT · INSUFFICIENT_COIN …)
//  StallDetector  진행 카운터와 위치가 오래 그대로면 멈춤 (기다리는 이유가 있거나 쉬는 중이면 아님)
//  LoopDetector   같은 활동이 같은 이유로 연달아 실패하면 잠시 그 활동을 쉬게 한다
//  heartbeatOf    1분마다 서버에 보내는 상태 (POST /api/v1/agent/heartbeat)
// ============================================================
import { randomUUID } from 'node:crypto';
import { QueueMeter, RetryClock } from './core/rate-gate.mjs';

const ID = /^[a-z][a-z0-9_:-]{0,39}$/;
const RETRYABLE = new Set(['NETWORK', 'TIMEOUT', 'RATE_LIMITED', 'SERVER_ERROR']);
const COIN_CODES = /INSUFFICIENT|NOT_ENOUGH|COIN_SHORT|LACK_OF_COIN|BALANCE/;
const LOCK_CODES = /LOCKED|NOT_UNLOCKED|LICENSE_REQUIRED|PREREQUISITE/;

/** API 응답(또는 null = 네트워크 실패) → 서버 평가기가 아는 실패 코드 */
export function failureCodeOf(res, fallback = 'FAILED') {
  if (!res) return 'NETWORK';
  if (res.timeout) return 'TIMEOUT';
  const code = String(res.json?.code ?? '').toUpperCase();
  if (res.status === 429) return 'RATE_LIMITED';
  if (res.status >= 500) return 'SERVER_ERROR';
  if (COIN_CODES.test(code)) return 'INSUFFICIENT_COIN';
  if (LOCK_CODES.test(code) || res.status === 423) return 'CONTENT_LOCKED';
  if (res.status === 409) return 'CONFLICT';
  if (res.status === 404) return 'NOT_AVAILABLE';
  const clean = code.replace(/[^A-Z0-9_]/g, '_').replace(/^[^A-Z]+/, '').slice(0, 40);
  return clean || fallback;
}

export function isRetryable(code) { return RETRYABLE.has(code); }

/** 증거 객체: 평평한 짧은 값만 (서버 1000자 제한 · 추론 원문 금지 키는 서버가 거절) */
export function proofOf(proof) {
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) return null;
  const out = {};
  for (const [k, v] of Object.entries(proof).slice(0, 10)) {
    if (v == null) continue;
    if (['string', 'number', 'boolean'].includes(typeof v)) out[k] = typeof v === 'string' ? v.slice(0, 80) : v;
  }
  return Object.keys(out).length ? out : null;
}

export function safeActivity(activity) {
  const a = String(activity ?? '').toLowerCase().replace(/[^a-z0-9_:-]/g, '_').slice(0, 40);
  return ID.test(a) ? a : 'unknown';
}

/** A changed main activity/state needs an immediate observation, independently of movement. */
export function activityBeatKey({tracker,life,away=false}) {
  return `${tracker?.current?.activity ?? 'idle'}:${life?.state ?? 'free'}:${away}`;
}

/** 서버가 받는 행동 출처 (AgentEvaluation.SOURCES · ck_agent_action_source). 밖의 값은 400 으로 기록이 통째로 버려진다 */
export const ACTION_SOURCES = Object.freeze(new Set(['rule', 'ai', 'plan', 'admin', 'goal', 'quest', 'together', 'story', 'social', 'recovery']));
/** 스케줄러 출처 → 서버 출처. 필수 활동(required)은 서버가 정한 계획이라 plan, 모르는 값은 rule */
export function safeSource(source) {
  if (ACTION_SOURCES.has(source)) return source;
  return source === 'required' ? 'plan' : 'rule';
}

export class ActionTracker {
  constructor({ api, log = () => {}, uuid = randomUUID, maxQueue = 200, fencingToken = () => null, onAdvice = () => {}, now = () => Date.now() } = {}) {
    Object.assign(this, { api, log, uuid, maxQueue, fencingToken, onAdvice });
    this.queue = [];
    this.meter = new QueueMeter({ now }); // 줄 길이 · 최고 대기시간 · 재전송 · 누락
    this.clock = new RetryClock({ now }); // 429 뒤 다시 보낼 시각 (새 기록이 와도 앞당기지 않음)
    this.sending = null;
    this.current = null;
    this.progressCount = 0; // 하트비트 진행 카운터: 행동이 한 걸음이라도 나아가면 올라간다
    this.dropped = 0;
  }

  /** background: 생활 루프와 따로 도는 큰 결정 · 보상 받기 — 하트비트의 "지금 하는 일"을 덮지 않는다 */
  /**
   * 공통 계약(docs/agents/core-contract.md): 모든 실행은 actionKey(멱등 키) · correlationId · worldStateVersion 을 가진다.
   * decisionId 로 판단 기록과, recoveredFrom 으로 실패한 이전 실행과 잇는다 (복구가 실패를 성공으로 덮지 않음).
   */
  begin(activity, { source = 'rule', dedupeKey = null, background = false, decisionId = null, worldStateVersion = null,
    correlationId = null, recoveredFrom = null } = {}) {
    const key = this.uuid();
    const action = { key, activity: safeActivity(activity), source: safeSource(source), dedupeKey, attempts: 1, status: 'SELECTED',
      correlationId: correlationId ?? key, decisionId: Number.isFinite(decisionId) ? decisionId : null,
      worldStateVersion: Number.isFinite(worldStateVersion) ? worldStateVersion : null, recoveredFrom };
    if (!background) this.current = action;
    this.progressCount++;
    this.push(action, 'SELECTED');
    return action;
  }

  start(action) { this.move(action, 'STARTED'); }

  /** 재시작 전에 하던 행동(같은 키)을 취소로 닫는다 — 서버에 RUNNING 으로 영원히 남지 않게 */
  abandon({ key, activity, source = 'rule' }, reason = 'RESTARTED') {
    if (!key || !activity) return;
    this.push({ key, activity: safeActivity(activity), source: safeSource(source), attempts: 1, status: 'RUNNING' }, 'CANCELLED', { failureCode: reason });
  }
  /**
   * 실행기가 꺼질 때 (배포 · 재시작): 하던 행동을 RESTARTED 취소로 닫고 바로 보낸다.
   * 체크포인트는 2번째 하트비트마다라 그 뒤에 시작한 행동은 재시작 복원(abandon)으로도 못 닫아 STARTED/RUNNING 으로 영원히 남았다.
   */
  shutdown(reason = 'RESTARTED') {
    if (this.current) this.cancel(this.current, reason);
    return this.flush();
  }
  progress(action) { this.progressCount++; if (action.status !== 'RUNNING') this.move(action, 'RUNNING'); }
  retry(action) { action.attempts = Math.min(100, action.attempts + 1); this.progressCount++; }
  /** serverProof: 콘텐츠 서버가 돌려준 결과(주문 · 판 · 보상 id), worldProof: 실행기가 본 월드 결과(도착 · 손에 든 물고기 · 화면). 둘 다 있어야 확인된 성공 */
  done(action, { coins = null, detail = null, serverProof = null, worldProof = null } = {}) {
    this.finish(action, 'DONE', { coins, detail, serverProof, worldProof });
  }
  fail(action, failureCode, detail = null) { this.finish(action, 'FAILED', { failureCode: failureCode || 'FAILED', detail }); }
  cancel(action, reason = 'CANCELLED', detail = null) { this.finish(action, 'CANCELLED', { failureCode: reason, detail }); }

  /** 결과 객체 { ok?, failure?, coins, summary } 로 끝을 정한다 (life.mjs 활동들의 공통 결과) */
  settle(action, result) {
    if (!result) return this.fail(action, 'NO_RESULT');
    if (result.cancelled) return this.cancel(action, result.cancelled, result.summary);
    if (result.ok === false || result.failure) return this.fail(action, result.failure || 'FAILED', result.summary);
    return this.done(action, { coins: Number.isFinite(result.coins) ? result.coins : null, detail: result.summary ?? null,
      serverProof: proofOf(result.serverProof), worldProof: proofOf(result.worldProof) });
  }

  move(action, status) {
    if (!action || ['DONE', 'FAILED', 'CANCELLED'].includes(action.status)) return;
    action.status = status;
    this.progressCount++;
    this.push(action, status);
  }

  finish(action, status, extra) {
    if (!action || ['DONE', 'FAILED', 'CANCELLED'].includes(action.status)) return; // 두 번 끝내지 않는다
    action.status = status;
    this.progressCount++;
    if (this.current === action) this.current = null;
    this.push(action, status, extra);
  }

  push(action, status, extra = {}) {
    const body = { actionKey: action.key, activity: action.activity, source: action.source, status, attempts: action.attempts };
    if (action.dedupeKey) body.dedupeKey = action.dedupeKey;
    if (extra.failureCode) body.failureCode = extra.failureCode;
    if (extra.detail) body.detail = String(extra.detail).slice(0, 300);
    if (Number.isFinite(extra.coins)) body.coins = Math.round(extra.coins);
    if (action.correlationId) body.correlationId = action.correlationId;
    if (action.decisionId != null) body.decisionId = action.decisionId;
    if (action.worldStateVersion != null) body.worldStateVersion = action.worldStateVersion;
    if (action.recoveredFrom) body.recoveredFrom = action.recoveredFrom;
    if (extra.serverProof) body.serverProof = extra.serverProof;
    if (extra.worldProof) body.worldProof = extra.worldProof;
    const token = this.fencingToken();
    if (Number.isFinite(token)) body.fencingToken = token;
    this.queue.push(body);
    this.meter.enqueued(body);
    if (this.queue.length > this.maxQueue) { this.queue.shift(); this.dropped++; this.meter.drop(); }
    this.flush().catch(() => {});
  }

  /** 줄 맨 앞부터 차례로 보낸다. 다시 보내도 되는 실패면 멈추고 다음 flush 때 다시 */
  async flush() {
    if (this.sending) return this.sending;
    if (!this.clock.ready()) return false; // 429 대기 중: 새 기록이 생겨도 기다린 뒤 같은 키로
    this.sending = (async () => {
      while (this.queue.length) {
        const body = this.queue[0];
        this.meter.attempt([body]);
        const res = await this.api('POST', '/api/v1/agent/actions', body).catch(() => null);
        if (res?.status === 429) { this.clock.limited(res); return false; } // 대기시간 뒤 같은 키 · 같은 순서로
        if (!res || res.status >= 500) return false; // 서버가 돌아오면 같은 키로 다시
        this.clock.ok();
        this.queue.shift(); // 2xx 또는 고칠 수 없는 4xx
        this.meter.sent([body]);
        if (!res.ok) this.log(`행동 기록 거절 ${res.status} ${res.json?.code ?? ''}`);
        else if (res.json?.recovery) this.onAdvice({ activity: body.activity, actionKey: body.actionKey, ...res.json });
      }
      return true;
    })();
    try { return await this.sending; } finally { this.sending = null; }
  }
}

/**
 * 멈춤 감지: 쉬는 상태(free · away · home)가 아니고 기다리는 이유도 없는데
 * 진행 카운터와 위치(1m)가 limitMs 넘게 그대로면 true.
 */
export class StallDetector {
  constructor({ limitMs = 10 * 60_000, resting = ['free', 'away', 'home', 'idle', 'offline'] } = {}) {
    this.limitMs = limitMs;
    this.resting = new Set(resting);
    this.anchor = null;
  }

  observe({ state, progress, x = 0, z = 0, waiting = null }, now = Date.now()) {
    if (this.resting.has(state) || waiting) { this.anchor = null; return false; }
    const a = this.anchor;
    if (!a || a.state !== state || a.progress !== progress || Math.hypot(a.x - x, a.z - z) > 1) {
      this.anchor = { state, progress, x, z, at: now };
      return false;
    }
    return now - a.at >= this.limitMs;
  }

  reset() { this.anchor = null; }
}

/** 같은 활동이 같은 실패 코드로 연달아 repeats 번 → 그 활동을 cooldownMs 동안 후보에서 뺀다 */
export class LoopDetector {
  constructor({ repeats = 3, cooldownMs = 30 * 60_000, now = () => Date.now() } = {}) {
    Object.assign(this, { repeats, cooldownMs, now });
    this.streaks = new Map();
    this.blockedUntil = new Map();
  }

  record(activity, ok, failureCode = null) {
    if (ok) { this.streaks.delete(activity); return false; }
    const prev = this.streaks.get(activity);
    const streak = prev && prev.code === failureCode ? { code: failureCode, n: prev.n + 1 } : { code: failureCode, n: 1 };
    this.streaks.set(activity, streak);
    if (streak.n >= this.repeats) {
      this.blockedUntil.set(activity, this.now() + this.cooldownMs);
      this.streaks.delete(activity);
      return true;
    }
    return false;
  }

  /** 체크포인트용: 아직 쉬는 중인 활동과 풀리는 시각 */
  export() {
    const now = this.now();
    return Object.fromEntries([...this.blockedUntil].filter(([, until]) => until > now));
  }

  import(blocked = {}) {
    const now = this.now();
    for (const [activity, until] of Object.entries(blocked ?? {})) {
      if (Number.isFinite(until) && until > now) this.blockedUntil.set(activity, until);
    }
  }

  blocked(activity) {
    const until = this.blockedUntil.get(activity);
    if (!until) return false;
    if (this.now() >= until) { this.blockedUntil.delete(activity); return false; }
    return true;
  }
}

const TRAVEL_MODES = new Set(['walk', 'run', 'car', 'subway']);
const TRAVEL_ID = /^[a-z][a-z0-9_]{0,19}$/;

/**
 * 이동 관측 칸 (서버 agent_heartbeats.travel_* · dest_* · stuck_*). 형식에 안 맞는 값은 빼고 보낸다.
 * wander.travelState() 가 없으면(옛 걷기 · 시험용 가짜) 빈 객체
 */
export function travelOf(wander) {
  const t = typeof wander?.travelState === 'function' ? wander.travelState() : null;
  if (!t) return {};
  const out = {};
  if (TRAVEL_MODES.has(t.mode)) out.travelMode = t.mode;
  if (t.phase && TRAVEL_ID.test(t.phase)) out.travelPhase = t.phase;
  if (t.dest) out.destPlace = String(t.dest).slice(0, 80);
  if (Number.isFinite(t.destX) && Number.isFinite(t.destZ)) { out.destX = t.destX; out.destZ = t.destZ; }
  if (t.stuckReason && TRAVEL_ID.test(t.stuckReason)) {
    out.stuckReason = t.stuckReason;
    out.stuckSeconds = Math.max(0, Math.min(86_400, Math.round(Number(t.stuckSeconds) || 0)));
  }
  return out;
}

/** 서버에 보내는 1분 상태. 상태 글자는 서버 형식([a-zA-Z][a-zA-Z0-9_]{0,19})에 맞춘다 */
export function heartbeatOf({ tracker, life, wander, away = false, online = true, forced = false, waiting = null, coins = null, fencingToken=null }) {
  const state = !online ? 'offline' : away ? 'away' : String(life?.state ?? 'free').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20) || 'free';
  const body = {
    activity: tracker?.current?.activity ?? 'idle',
    state,
    place: wander?.place ?? null,
    x: Number.isFinite(wander?.x) ? +wander.x.toFixed(2) : null,
    z: Number.isFinite(wander?.z) ? +wander.z.toFixed(2) : null,
    progress: tracker?.progressCount ?? 0,
    forced: !!forced,
  };
  if (waiting && ID.test(waiting)) body.waiting = waiting;
  if(Number.isSafeInteger(fencingToken) && fencingToken>0)body.fencingToken=fencingToken;
  Object.assign(body, travelOf(wander));
  if (Number.isFinite(coins)) body.beliefCoins = coins;
  if (Number.isFinite(life?.fish)) body.beliefFish = life.fish;
  return body;
}

/**
 * 같은 관리자 지시가 두 번 전달되면(응답 재전송 · 재시도) 한 번만 따른다.
 * 서버 updatedAt 이 지난번에 따른 지시와 같으면 activity 를 비운다. 돌려주는 값 { activity, lastAt }
 */
export function dedupeControl(json, lastAt) {
  const activity = json?.activity ?? null;
  if (!activity) return { activity: null, lastAt };
  if (json.updatedAt && json.updatedAt === lastAt) return { activity: null, lastAt };
  return { activity, lastAt: json.updatedAt ?? lastAt };
}
