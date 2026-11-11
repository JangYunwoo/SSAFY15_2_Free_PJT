// ============================================================
//  통합 세계 상태 · 이벤트 공통 형식 (로드맵 2단계, docs/designs/agent-world-state.md)
//
//  EventLog     emit(type, { payload, participants, place, result, correlationId, source })
//               이벤트마다 eventId(멱등 키)를 붙여 50개씩 POST /api/v1/agent/events. 실패하면 같은 id 로 다시.
//               실행기는 runner(본 것) · ai(해석)만 보낸다. 사실(server)은 서버가 원장 변화에서 만든다.
//  WorldModel   GET /api/v1/agent/world-state 로 원장 사실을 읽어 실행기가 믿는 값(물고기 · 지갑)을 고친다.
//  Checkpoint   실행기의 마지막 확정 상태를 PUT /api/v1/agent/runtime-state 로 저장하고 재시작 때 되살린다.
//               version 은 시각(ms)이라 재시작 뒤에도 커진다. 서버는 더 새 version 만 저장한다.
// ============================================================
import { randomUUID } from 'node:crypto';
import { QueueMeter, RetryClock } from './core/rate-gate.mjs';

const TYPE = /^[a-z][a-z0-9_.:-]{0,39}$/;
const RESTORE_MAX_AGE_MS = 6 * 60 * 60_000; // 이보다 오래된 상태는 되살리지 않는다 (계획이 이미 낡았다)

/** life.onEvent(kind) → 이벤트 type */
export const LIFE_EVENT_TYPES = Object.freeze({
  caught: 'fishing.caught', missed: 'fishing.missed', sold: 'market.sold', arrived: 'place.arrived',
  meetup: 'social.meetup', subway: 'travel.subway',
});

export class EventLog {
  constructor({ api, uuid = randomUUID, now = () => Date.now(), log = () => {}, maxQueue = 500 } = {}) {
    Object.assign(this, { api, uuid, now, log, maxQueue });
    this.queue = [];
    this.sending = null;
    this.dropped = 0;
    this.meter = new QueueMeter({ now });
    this.clock = new RetryClock({ now });
  }

  emit(type, { payload = {}, participants = [], place = null, result = null, correlationId = null, source = 'runner' } = {}) {
    if (!TYPE.test(type)) return null;
    const event = {
      eventId: this.uuid(), type, occurredAt: new Date(this.now()).toISOString(),
      source: source === 'ai' ? 'ai' : 'runner',
      participants: participants.filter(Boolean).map((p) => String(p).slice(0, 40)).slice(0, 10),
      place: place ? String(place).slice(0, 80) : null,
      payload: payload ?? {},
    };
    if (result && /^[a-z][a-z0-9_]{0,19}$/.test(result)) event.result = result;
    if (correlationId) event.correlationId = correlationId;
    this.queue.push(event);
    this.meter.enqueued(event);
    if (this.queue.length > this.maxQueue) { this.queue.shift(); this.dropped++; this.meter.drop(); }
    return event.eventId;
  }

  /** 50개씩 보낸다. 네트워크 · 429 · 5xx 면 멈추고 다음에 같은 eventId 로 다시 (서버가 중복을 버린다). 429 면 대기시간까지 안 보낸다 */
  async flush() {
    if (this.sending) return this.sending;
    if (!this.clock.ready()) return false;
    this.sending = (async () => {
      while (this.queue.length) {
        const batch = this.queue.slice(0, 50);
        this.meter.attempt(batch);
        const res = await this.api('POST', '/api/v1/agent/events', { events: batch }).catch(() => null);
        if (res?.status === 429) { this.clock.limited(res); return false; }
        if (!res || res.status >= 500) return false;
        this.clock.ok();
        this.queue.splice(0, batch.length);
        this.meter.sent(batch);
        if (!res.ok) this.log(`이벤트 거절 ${res.status} ${res.json?.code ?? ''}`);
      }
      return true;
    })();
    try { return await this.sending; } finally { this.sending = null; }
  }
}

export class WorldModel {
  constructor({ api, log = () => {}, now = () => Date.now() } = {}) {
    Object.assign(this, { api, log, now });
    this.facts = null;
    this.readAt = 0;
    this.version = null;       // 세계 상태 버전 (원장 · 실행기 상태가 바뀔 때마다 1씩) — 행동 기록 worldStateVersion
    this.ledgerVersion = null; // 원장 요약 버전 — 실행 직전 검사(precheck)에 보낸다
  }

  /** 원장 사실을 읽고, 실행기가 믿고 있던 값과 다르면 고친다 (돌려주는 값: 고친 것 목록) */
  async refresh({ life = null, farm = null } = {}) {
    const r = await this.api('GET', '/api/v1/agent/world-state').catch(() => null);
    if (!r?.ok || !r.json?.facts) return [];
    this.facts = r.json.facts;
    this.readAt = this.now();
    if (Number.isFinite(r.json.version)) this.version = r.json.version;
    if (Number.isFinite(r.json.ledgerVersion)) this.ledgerVersion = r.json.ledgerVersion;
    return reconcile(this.facts, { life, farm });
  }
}

/** 원장 사실이 실행기 기억보다 우선한다 (AI · 실행기 기억은 사실로 확정하지 않는다) */
export function reconcile(facts, { life = null, farm = null } = {}) {
  const fixed = [];
  const fish = Number(facts?.fish?.owned);
  if (life && Number.isFinite(fish) && life.fish !== fish) { fixed.push(`물고기 ${life.fish}→${fish}`); life.fish = fish; }
  const coins = Number(facts?.money?.coins);
  if (farm && Number.isFinite(coins) && farm.coins !== coins) { fixed.push(`지갑 ${farm.coins ?? '?'}→${coins}`); farm.coins = coins; }
  return fixed;
}

export class Checkpoint {
  constructor({ api, now = () => Date.now(), log = () => {}, fencingToken = () => null } = {}) {
    Object.assign(this, { api, now, log, fencingToken });
    this.version = 0;
    this.lastKey = null;
  }

  /** 바뀐 것이 있을 때만 저장. version 은 늘 이전보다 크다 */
  async save(state) {
    const key = JSON.stringify(state);
    if (key === this.lastKey) return false;
    this.version = Math.max(this.version + 1, this.now());
    const body = { version: this.version, state };
    const token = this.fencingToken();
    if (Number.isFinite(token)) body.fencingToken = token; // 인계된 뒤의 오래된 실행기 저장은 서버가 막는다
    const r = await this.api('PUT', '/api/v1/agent/runtime-state', body).catch(() => null);
    if (r?.ok) { this.lastKey = key; return true; }
    return false;
  }

  /** 서버의 마지막 확정 상태. 너무 오래됐으면 null */
  async load() {
    const r = await this.api('GET', '/api/v1/agent/runtime-state').catch(() => null);
    if (!r?.ok) return null;
    this.version = Math.max(this.version, Number(r.json?.version) || 0);
    const state = r.json?.state;
    const savedAt = Number(state?.savedAt);
    if (!state || !Number.isFinite(savedAt) || this.now() - savedAt > RESTORE_MAX_AGE_MS) return null;
    return state;
  }
}
