// ============================================================
//  🗺️ 장소 레지스트리 · 인구밀도 · 자리 예약 (터미널 3, docs/designs/agent-visible-life.md)
//
//  서버 GET /api/v1/agent/places 가 장소마다 지금 섬 서버에 있는 사람 · 에이전트 수, 수용 인원, 사람 몫,
//  권장 에이전트 수(desiredAgents)와 상태(UNDER · OK · OVER · FULL)를 준다. 실행기 하나에 에이전트가 여럿이라
//  목록은 프로세스 안에서 30초 동안 같이 쓴다 (50명이 매 틱 전수 조회하지 않게).
//
//  고르기: 모자란 곳(UNDER)은 더, 넘친 곳(OVER)은 덜, 꽉 찬 곳(FULL) · 사람 몫을 침범하는 곳은 안 간다.
//  목록을 못 받으면(서버 장애) 1배로 두고 각 콘텐츠의 원래 규칙대로 고른다 — 장소 판단 때문에 생활이 멈추지 않는다.
//
//  자리 예약: POST /api/v1/agent/spots/reserve (자리 PK 로 한 명만) → renew 응답이 yield 면 사람에게 비켜 준다 →
//  DELETE /api/v1/agent/spots/{id} 반납. 재시작 · 퇴근 때 DELETE /api/v1/agent/spots 로 모두 반납.
// ============================================================
import { randomUUID } from 'node:crypto';

const TTL_MS = 30_000;

export class PlaceDirectory {
  constructor({ ttlMs = TTL_MS, now = () => Date.now() } = {}) {
    Object.assign(this, { ttlMs, now });
    this.places = new Map();
    this.at = -Infinity;      // 아직 못 받음
    this.loading = null;
    this.failedAt = -Infinity;
  }

  /** 목록을 새로 받는다 (TTL 안이면 그대로). 실패하면 지난 목록을 쓰고 30초 뒤 다시 */
  async refresh(api) {
    const now = this.now();
    if (now - this.at < this.ttlMs || now - this.failedAt < this.ttlMs) return this.places;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const r = await api('GET', '/api/v1/agent/places').catch(() => null);
      if (r?.ok && Array.isArray(r.json?.places)) {
        this.places = new Map(r.json.places.map((p) => [p.placeId, p]));
        this.at = this.now();
      } else {
        this.failedAt = this.now();
      }
      this.loading = null;
      return this.places;
    })();
    return this.loading;
  }

  /** 테스트 · 시뮬레이션: 목록을 직접 넣는다 */
  load(list) {
    this.places = new Map((list ?? []).map((p) => [p.placeId, p]));
    this.at = this.now();
  }

  get(placeId) { return this.places.get(placeId) ?? null; }

  /** 들어가도 되나: 모르는 장소는 막지 않는다. 꽉 참 · 사람 몫까지 찬 곳 · 부하 때문에 쉬는(PAUSED) 콘텐츠는 안 된다 */
  admits(placeId) {
    const p = this.get(placeId);
    if (!p) return true;
    if (p.status === 'FULL' || p.status === 'PAUSED') return false;
    const room = Number(p.capacity) - Math.max(Number(p.humans) || 0, Number(p.humanReserve) || 0);
    return (Number(p.agents) || 0) < room;
  }

  /** 고르기 배율 (0~2.5): 모자라면 크게, 넘치면 작게. 사람이 있는데 에이전트가 넘치면 거의 안 간다 */
  weight(placeId) {
    const p = this.get(placeId);
    if (!p) return 1;
    if (!this.admits(placeId)) return 0;
    const need = Number(p.need) || 0;
    if (need > 0) return 1 + Math.min(3, need) * 0.5;
    if (need === 0) return 0.6;
    return (Number(p.humans) || 0) > 0 ? 0.1 : 0.25;
  }

  /**
   * 콘텐츠 인구 계획 (서버 AgentContentPlan): 이 활동을 하는 활성 콘텐츠들에 모자란 에이전트 수 합.
   * 활동을 고를 때 배율로 쓴다 — 모자라면 그 활동을 더 고르고, 그 활동의 콘텐츠가 모두 쉬는 중이면 덜 고른다.
   * 돌려주는 값 { need, active, paused } (목록이 없으면 null → 배율 1)
   */
  contentNeed(activity) {
    if (!this.places.size) return null;
    let need = 0, active = 0, paused = 0;
    for (const p of this.places.values()) {
      if (!Array.isArray(p.activities) || !p.activities.includes(activity) || p.active === undefined) continue;
      if (p.active) { active++; need += Math.max(0, Number(p.need) || 0); } else paused++;
    }
    return active + paused ? { need, active, paused } : null;
  }

  /** 활동 고르기 배율: 모자람 3명마다 +0.5 (최대 2배 더) · 콘텐츠가 모두 쉬면 0.2 */
  activityWeight(activity) {
    const c = this.contentNeed(activity);
    if (!c) return 1;
    if (!c.active) return 0.2;
    return 1 + Math.min(2, c.need / 6);
  }

  /** 사람이 들어와 이 장소가 사람 몫을 침범하면 true: 에이전트가 먼저 나간다 (사람 먼저) */
  shouldYield(placeId) {
    const p = this.get(placeId);
    if (!p || !(Number(p.humans) > 0)) return false;
    return (Number(p.agents) || 0) > Number(p.capacity) - Math.max(Number(p.humans) || 0, Number(p.humanReserve) || 0);
  }

  /** 내가 들어가거나 나왔을 때: 다음 새로고침 전까지 같은 프로세스 에이전트끼리 몰리지 않게 숫자를 바로 고친다 */
  bump(placeId, delta) {
    const p = this.get(placeId);
    if (!p) return;
    p.agents = Math.max(0, (Number(p.agents) || 0) + delta);
    p.need = (Number(p.desiredAgents) || 0) - p.agents;
    if ((Number(p.humans) || 0) + p.agents >= Number(p.capacity)) p.status = 'FULL';
    else p.status = p.need < 0 ? 'OVER' : p.need > 0 ? 'UNDER' : 'OK';
  }
}

/** 가중치로 하나 고르기. 가중치가 모두 0 이면 null */
export function weightedPick(items, weightOf, rng = Math.random) {
  const weights = items.map((x) => Math.max(0, Number(weightOf(x)) || 0));
  const total = weights.reduce((s, w) => s + w, 0);
  if (total <= 0) return null;
  let cursor = rng() * total;
  for (let i = 0; i < items.length; i++) { cursor -= weights[i]; if (cursor < 0) return items[i]; }
  return items.at(-1);
}

/** 프로세스 안 모든 에이전트가 같이 쓰는 장소 목록 */
export const PLACES = new PlaceDirectory();

/**
 * 자리 하나 예약 · 반납. 서버가 자리 PK 로 한 명만 받는다 (두 실행기가 동시에 요청해도).
 * 돌려주는 값 { spotId, x, z, faceX, faceZ } 또는 null (빈자리 없음 · 서버 장애)
 */
export class SpotLease {
  constructor({ api, log = () => {}, uuid = randomUUID }) {
    Object.assign(this, { api, log, uuid });
    this.held = null;
  }

  async reserve({ activity, place = null, near = null, avoid = [], leaseSeconds = 300, exclude = [], queue = false }) {
    const body = { activity, correlationId: this.uuid(), leaseSeconds, avoid, exclude };
    if (place) body.place = place;
    if (near) body.near = near;
    if (queue && place) body.queue = true;
    const r = await this.api('POST', '/api/v1/agent/spots/reserve', body).catch(() => null);
    this.line = r?.ok && r.json?.queued ? { position: Number(r.json.position) || 1, standAt: r.json.standAt ?? null } : null;
    if (!r?.ok || !r.json?.reserved) return null;
    this.held = { spotId: r.json.spotId, x: Number(r.json.x), z: Number(r.json.z), faceX: r.json.faceX ?? null, faceZ: r.json.faceZ ?? null, place: r.json.place };
    return this.held;
  }

  /**
   * 자리가 날 때까지 줄 서기 (작업지시 1번 대기열): 서버 줄에 서서 몇 번째인지 · 설 자리를 받고, 그 자리로 걸어가 기다리며 다시 묻는다.
   * 빈자리는 줄 맨 앞부터만 (새치기 없음). maxMs 안에 못 받으면 줄에서 빠지고 null.
   * walk(standAt) — 줄 자리로 걷기 · sleep(ms) · stop() — 그만둘지 · onLine(position) — 줄 위치가 바뀔 때
   */
  async waitInLine({ activity, place, near = null, leaseSeconds = 300, maxMs = 90_000, walk = async () => {}, sleep, stop = () => false, onLine = () => {}, now = Date.now, rng = Math.random }) {
    const until = now() + maxMs;
    let last = null;
    while (!stop()) {
      const got = await this.reserve({ activity, place, near, leaseSeconds, queue: true });
      if (got) return got;
      if (!this.line) return null; // 줄이 아닌 거절 (사람과 너무 가까움 · 서버 꺼짐): 기다리지 않는다
      if (this.line.position !== last) {
        last = this.line.position;
        onLine(last);
        if (this.line.standAt) await walk(this.line.standAt);
      }
      if (now() >= until) break;
      await sleep(2500 + rng() * 1500);
    }
    await this.api('DELETE', `/api/v1/agent/spots/queue?place=${encodeURIComponent(place)}&activity=${encodeURIComponent(activity)}`).catch(() => null);
    this.line = null;
    return null;
  }

  /** lease 연장. 사람이 들어왔으면(yield) 자리를 잃고 false */
  async renew(leaseSeconds = 300) {
    if (!this.held) return false;
    const r = await this.api('POST', `/api/v1/agent/spots/${encodeURIComponent(this.held.spotId)}/renew?leaseSeconds=${leaseSeconds}`).catch(() => null);
    if (r?.ok && r.json?.yield) { this.log(`사람에게 자리 양보 (${this.held.spotId})`); this.held = null; return false; }
    return !!r?.json?.renewed;
  }

  async release() {
    if (!this.held) return;
    const id = this.held.spotId;
    this.held = null;
    await this.api('DELETE', `/api/v1/agent/spots/${encodeURIComponent(id)}`).catch(() => null);
  }
}

/** 실행기 시작 · 퇴근: 지난 실행에서 못 돌려준 자리를 모두 반납 */
export async function releaseAllSpots(api) {
  const r = await api('DELETE', '/api/v1/agent/spots').catch(() => null);
  return Number(r?.json?.released) || 0;
}
