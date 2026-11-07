#!/usr/bin/env node
// ============================================================
//  장소 분산 · 자리 겹침 시뮬레이션 (터미널 3): 10명 → 30명 → 50명, 하루(24시간) 모의 시간
//
//  실제 실행기 코드(PlaceDirectory · SpotLease · weightedPick)를 그대로 쓰고, 서버 쪽은 AgentPlaces 의
//  desiredAgents · status 식과 world_spot_reservations 의 "자리 PK 한 명만" 규칙을 같은 식으로 흉내 낸다.
//  사람(유저)은 시간대별로 들어와 장소를 고르고, 에이전트보다 먼저 자리를 차지한다.
//
//  재는 것: 장소별 최대 인원 vs 수용 · 사람 몫 침범 · 같은 자리 두 명 · 실내 비율 · 콘텐츠 쏠림 · 전원 대기 ·
//           판단 한 번 평균/95% 시간.  실제 서버 · 화면 증거가 아니라 규칙 검증이다 (docs/agents/visible-life-verification.md).
//
//  node agents/tools/simulate-places.mjs            # 10 · 30 · 50명
//  node agents/tools/simulate-places.mjs 50 7       # 50명, 시드 7
// ============================================================
import { PlaceDirectory, SpotLease, weightedPick } from '../places.mjs';

// 서버 AgentPlaces.REGISTRY 와 같은 값 (테스트가 Java 쪽과 비교하지 않으므로 바꿀 때 같이 바꾼다)
export const REGISTRY = [
  { placeId: 'shop:casino', type: 'casino', capacity: 16, recommended: 4, humanReserve: 4, minVisible: 1, slots: { casino_slot: 3, casino_idle: 4 } },
  { placeId: 'shop:furniture', type: 'shop', capacity: 4, recommended: 1, humanReserve: 1, minVisible: 1, slots: { shop_browse: 6, shop_counter: 1 } },
  { placeId: 'shop:farmtower:1', type: 'farm', capacity: 8, recommended: 2, humanReserve: 2, minVisible: 0, slots: {} },
  { placeId: 'shop:farmtower:2', type: 'farm', capacity: 8, recommended: 2, humanReserve: 2, minVisible: 0, slots: {} },
  ...['karaoke', 'claw', 'kpop', 'stairs', 'conductor', 'factory', 'parade', 'locks'].map((id, i) => (
    { placeId: `mini:${id}`, type: 'minigame', capacity: 4, recommended: 1, humanReserve: 1, minVisible: i < 2 ? 1 : 0, slots: {} })),
  { placeId: 'world', type: 'outdoor', capacity: 400, recommended: 30, humanReserve: 0, minVisible: 0, slots: { fishing: 30 } },
];

export function timeFactor(type, hour) {
  const night = hour < 6;
  switch (type) {
    case 'casino': return night ? 0.5 : hour >= 18 ? 1.5 : hour >= 12 ? 1.0 : 0.6;
    case 'shop': case 'market': return night ? 0.2 : hour >= 10 && hour < 21 ? 1.0 : 0.5;
    case 'farm': return night ? 0.2 : hour < 12 ? 1.2 : 0.9;
    case 'minigame': return night ? 0.4 : hour >= 15 ? 1.3 : 1.0;
    default: return night ? 0.5 : 1.0;
  }
}

export function desiredAgents(p, humans, hour) {
  const room = Math.max(0, p.capacity - Math.max(humans, p.humanReserve));
  const crowd = humans >= Math.max(1, p.recommended) ? 0.3 : humans > 0 ? 0.7 : 1.0;
  const want = Math.round(p.recommended * timeFactor(p.type, hour) * crowd);
  const floor = hour < 6 ? 0 : p.minVisible;
  return Math.max(0, Math.min(room, Math.max(floor, want)));
}

function rngOf(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

/** 한 번 돌리기. 돌려주는 값: 지표 묶음 */
export function simulate({ agents = 10, hours = 24, stepMinutes = 2, seed = 1, humansPeak = 8 } = {}) {
  const rng = rngOf(seed);
  const at = new Map(); // id → { place, until, kind:'agent'|'human', spot }
  const held = new Map(); // spotId → id
  const spotsOf = new Map();
  for (const p of REGISTRY) for (const [activity, n] of Object.entries(p.slots)) for (let i = 1; i <= n; i++)
    spotsOf.set(`${p.placeId}:${activity}:${i}`, { id: `${p.placeId}:${activity}:${i}`, place: p.placeId, activity });
  const count = (placeId, kind) => [...at.values()].filter((x) => x.place === placeId && x.kind === kind).length;
  const api = (owner) => async (method, path, body) => {
    if (path === '/api/v1/agent/spots/reserve') {
      const free = [...spotsOf.values()].filter((s) => s.activity === body.activity && (!body.place || s.place === body.place) && !held.has(s.id));
      if (!free.length) return { ok: true, json: { reserved: false } };
      const s = free[Math.floor(rng() * free.length)];
      if (held.has(s.id)) return { ok: true, json: { reserved: false } };
      held.set(s.id, owner);
      return { ok: true, json: { reserved: true, spotId: s.id, x: 0, z: 0, place: s.place } };
    }
    if (method === 'DELETE') { const id = decodeURIComponent(path.split('/').pop()); if (held.get(id) === owner) held.delete(id); return { ok: true, json: {} }; }
    return { ok: true, json: { renewed: true } };
  };
  const dir = new PlaceDirectory({ ttlMs: 0 });
  const metrics = { maxOver: 0, reserveViolations: 0, doubleBooked: 0, idleAll: 0, indoorShare: 0, steps: 0, decisionsMs: [],
    byActivity: {}, maxAt: {}, emptyMainSteps: 0 };
  const lease = new Map();
  const steps = Math.round((hours * 60) / stepMinutes);
  for (let step = 0; step < steps; step++) {
    const minute = step * stepMinutes, hour = Math.floor(minute / 60) % 24;
    // 사람: 저녁에 많고 새벽에 적다. 먼저 들어와 자리를 고른다 (사람 먼저)
    const humanTarget = Math.round(humansPeak * (hour < 6 ? 0.2 : hour >= 18 ? 1 : 0.6));
    const humans = [...at.entries()].filter(([, v]) => v.kind === 'human');
    for (const [id, v] of humans) if (v.until <= minute) { at.delete(id); if (v.spot) held.delete(v.spot); }
    while ([...at.values()].filter((v) => v.kind === 'human').length < humanTarget) {
      const p = REGISTRY[Math.floor(rng() * REGISTRY.length)];
      const id = `h${step}-${rng().toString(36).slice(2, 6)}`;
      // 사람이 서고 싶은 자리에 에이전트가 있으면 그 에이전트가 비켜 준다 (renew → yield)
      const spot = [...spotsOf.values()].find((s) => s.place === p.placeId && !held.has(s.id))
        ?? [...spotsOf.values()].find((s) => s.place === p.placeId && String(held.get(s.id)).startsWith('a'));
      if (spot && held.has(spot.id)) { const agent = held.get(spot.id); held.delete(spot.id); const v = at.get(agent); if (v) v.until = minute; }
      if (spot) held.set(spot.id, id);
      at.set(id, { kind: 'human', place: p.placeId, until: minute + 20 + Math.floor(rng() * 60), spot: spot?.id ?? null });
    }
    // 사람이 들어와 사람 몫을 침범한 장소: 초과한 에이전트가 먼저 나간다 (실행기 PlaceDirectory.shouldYield)
    for (const p of REGISTRY) {
      const h = count(p.placeId, 'human');
      if (!h) continue;
      let over = count(p.placeId, 'agent') - Math.max(0, p.capacity - Math.max(h, p.humanReserve));
      for (const [id, v] of at) {
        if (over <= 0) break;
        if (v.kind !== 'agent' || v.place !== p.placeId) continue;
        if (v.spot && held.get(v.spot) === id) held.delete(v.spot);
        at.delete(id); over--; metrics.yields = (metrics.yields ?? 0) + 1;
      }
    }
    // 서버 장소 목록 (5초 캐시와 같은 효과: 이번 판단 주기 한 번)
    dir.load(REGISTRY.map((p) => {
      const h = count(p.placeId, 'human'), a = count(p.placeId, 'agent');
      const d = desiredAgents(p, h, hour);
      const status = h + a >= p.capacity ? 'FULL' : a > d ? 'OVER' : a < d ? 'UNDER' : 'OK';
      return { placeId: p.placeId, capacity: p.capacity, humanReserve: p.humanReserve, humans: h, agents: a, desiredAgents: d, need: d - a, status };
    }));
    // 에이전트: 할 일이 끝난 사람만 새로 고른다
    for (let i = 0; i < agents; i++) {
      const id = `a${i}`;
      const cur = at.get(id);
      if (cur && cur.until > minute) continue;
      if (cur) { if (cur.spot) lease.get(id)?.release(); dir.bump(cur.place, -1); at.delete(id); }
      const t0 = performance.now();
      const pick = weightedPick(REGISTRY, (p) => (p.placeId === 'world' ? 1.2 : dir.weight(p.placeId)), rng);
      metrics.decisionsMs.push(performance.now() - t0);
      if (!pick) { at.set(id, { kind: 'agent', place: 'world', until: minute + 10 }); continue; }
      const activity = Object.keys(pick.slots)[0] ?? null;
      let spot = null;
      if (activity) {
        const l = new SpotLease({ api: api(id) });
        lease.set(id, l);
        // 동기적으로 흉내: 예약은 바로 결정된다
        const free = [...spotsOf.values()].filter((s) => s.place === pick.placeId && s.activity === activity && !held.has(s.id));
        if (free.length) { spot = free[Math.floor(rng() * free.length)].id; held.set(spot, id); l.held = { spotId: spot }; }
        else { at.set(id, { kind: 'agent', place: 'world', until: minute + 6 }); continue; } // 자리가 없으면 겹치지 않고 다른 일
      }
      dir.bump(pick.placeId, 1);
      const stay = pick.type === 'outdoor' ? 30 + rng() * 60 : pick.type === 'casino' ? 10 + rng() * 20 : 6 + rng() * 14;
      at.set(id, { kind: 'agent', place: pick.placeId, until: minute + stay, spot });
      metrics.byActivity[pick.type] = (metrics.byActivity[pick.type] ?? 0) + 1;
    }
    // 측정
    metrics.steps++;
    const owners = new Map();
    for (const [id, v] of at) if (v.spot) { if (owners.has(v.spot)) metrics.doubleBooked++; owners.set(v.spot, id); }
    let indoor = 0, idle = 0;
    for (const p of REGISTRY) {
      const h = count(p.placeId, 'human'), a = count(p.placeId, 'agent');
      metrics.maxAt[p.placeId] = Math.max(metrics.maxAt[p.placeId] ?? 0, h + a);
      if (h + a > p.capacity) metrics.maxOver++;
      if (a > Math.max(0, p.capacity - Math.max(h, p.humanReserve)) && h > 0) metrics.reserveViolations++;
      if (p.placeId !== 'world') indoor += a;
    }
    for (let i = 0; i < agents; i++) if (!at.has(`a${i}`)) idle++;
    if (idle === agents) metrics.idleAll++;
    metrics.indoorShare += indoor / agents;
    if (hour >= 10 && hour < 22 && count('shop:casino', 'agent') + count('shop:casino', 'human') === 0) metrics.emptyMainSteps++;
  }
  const sorted = [...metrics.decisionsMs].sort((a, b) => a - b);
  const total = Object.values(metrics.byActivity).reduce((s, n) => s + n, 0);
  return {
    agents, hours, steps: metrics.steps,
    capacityExceeded: metrics.maxOver,
    humanReserveViolations: metrics.reserveViolations,
    doubleBookedSpots: metrics.doubleBooked,
    allIdleSteps: metrics.idleAll,
    agentYields: metrics.yields ?? 0,
    indoorShare: +(metrics.indoorShare / metrics.steps).toFixed(3),
    maxShareOneType: +(Math.max(...Object.values(metrics.byActivity)) / Math.max(1, total)).toFixed(3),
    visits: metrics.byActivity,
    casinoEmptyDaytimeSteps: metrics.emptyMainSteps,
    decisionMsAvg: +(sorted.reduce((s, x) => s + x, 0) / Math.max(1, sorted.length)).toFixed(4),
    decisionMsP95: +(sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(4),
    maxAt: metrics.maxAt,
  };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('simulate-places.mjs')) {
  const only = Number(process.argv[2]);
  const seed = Number(process.argv[3]) || 1;
  for (const n of only ? [only] : [10, 30, 50]) {
    const r = simulate({ agents: n, seed });
    console.log(JSON.stringify(r));
  }
}
