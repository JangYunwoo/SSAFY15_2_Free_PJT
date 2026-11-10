import { clearSegment, nearestWalkable } from './navigation.js';
import { nearLandmark } from './seoulMap.js';
import { hostCode } from './npcResidents.js';

// ============================================================
//  🗓️ 주민 하루 생활 (설계 npc-life-companion 5-4, D1): 계획은 서버, 경로는 화면
//  - 서버(GET /api/v1/npcs/plan?day=N)가 섬 날짜마다 주민별 계획표 [{ id, at, from, anim, start, end, doing, slot, mutter?, meet?, talk? }] 를 뽑아 줌
//    (추첨은 서버 한 곳 — 여기서는 뽑지 않음)
//  - 여기서는 지금 시각의 행동을 찾고, 앞 행동 자리(from) → 이 행동 자리(at) 를 routeTo 로 이어 그 위를 시간 비례로 걸음
//    → 위치 = f(서버 섬 시계, 계획표, 지도) 라서 늦게 들어온 화면도 같은 자리 · 같은 행동 (원칙 2)
//  - 출발 · 도착을 데이터 지점으로 고정해 길을 찾음 (0단계: 지금 위치에서 찾으면 화면마다 길이 갈릴 수 있었음)
//  - 지점: 이미 있는 장소 안의 생활 지점 (새 건물 없음) · 같이 가기 명소 id(gyeongbok · bugak …)는 그 명소 입구
// ============================================================

// 섬 시계: 실제 7초 = 섬 10분, 서버 시각 0 = 섬 7시 (net.islandMinutes · 서버 NpcState 와 같은 식)
export const ISLAND_PER_SEC = 10 / 7;
export const DAY_MIN = 24 * 60;
export const islandTotal = (serverMs) => 7 * 60 + (serverMs / 1000) * ISLAND_PER_SEC;
export const islandDay = (serverMs) => Math.floor(islandTotal(serverMs) / DAY_MIN);

// 주민 생활 지점: near: [랜드마크, 넓히기 전 x, z] (seoulMap.nearLandmark) · spawn: [dx, dz] 시작 지점에서 떨어진 거리 (월드 단위)
//  서버 npc/activities.json 의 at 과 같은 이름 (tests/npcLife.test.js 가 빠진 이름을 잡음)
export const LIFE_SPOTS = {
  'gwanghwamun.post': { spawn: [2.4, 0] },               // 김싸피 원래 자리 (광장 남쪽 · 돌다리 앞 동쪽)
  'realty.front': { spawn: [-2.4, 0] },                  // 복덕방 앞 (몽실 사장 원래 자리 · 돌다리 앞 서쪽)
  'realty.back': { spawn: [-3.4, -1.0] },                // 복덕방 뒷방 쪽
  'gwanghwamun.stairs': { near: ['gwanghwamun', 0.5, -11.1] },     // 북쪽 입구 (광화문 쪽 생울타리 틈 · 볕 드는 곳)
  'gwanghwamun.cat_corner': { near: ['gwanghwamun', -1.5, -10.3] }, // 고양이 구석 (냥시장 옆 · 북서쪽 생울타리 밑)
  'gwanghwamun.fountain': { near: ['gwanghwamun', -1.3, -6.5] },  // 분수 옆 (북서쪽)
  'gwanghwamun.sejong': { near: ['gwanghwamun', -2.1, -5] },     // 서쪽 벤치 앞 (예전 세종대왕 동상 앞 · 이름은 서버 일과표 그대로)
  'gwanghwamun.center': { near: ['gwanghwamun', 0.5, -8] },      // 광장 가운데 (분수 북쪽 길)
  'gwanghwamun.south': { near: ['gwanghwamun', 1.7, 3.5] },        // 광장 남쪽 끝 (벽돌 광장 · 돌다리 옆 · 순찰 돌아 나오는 곳)
  'gwanghwamun.east': { near: ['gwanghwamun', 3.1, -5] },        // 동쪽 벤치 앞
  'gwanghwamun.alley': { near: ['gwanghwamun', -7, -7.5] },      // 광장 서쪽 바깥 잔디 (화단 생울타리 너머)
  'gyeongbok.wall': { near: ['gyeongbok', -2.0, -7.0] },           // 경복궁 담장 밑 (김싸피 잠자리)
};

// 미니 놀이 주인의 원래 자리 (npcs.js buildVillagers 가 it.hostSpot 에 둠): host.<주민 code> — 주민 데이터가 '일터'로 씀 (8단계)
export const HOST_SPOT = 'host.';

// 지점 이름 → 월드 자리 { x, z } (걸을 수 있는 가장 가까운 칸으로 붙임). 같이 가기 명소 id 는 그 명소 입구 (interactables 의 at)
// extra: 서버 데이터 지점 (world.json spots, 계획표와 같이 옴 — 주민을 늘려도 여기 코드를 안 고침). 못 찾으면 캐시하지 않음 (지점이 나중에 올 수 있음)
export function lifeSpot(world, id, cache = new Map(), extra = null) {
  if (cache.has(id)) return cache.get(id);
  const d = LIFE_SPOTS[id] || extra?.[id];
  let raw = null;
  if (d?.spawn) raw = { x: world.spawn.x + d.spawn[0], z: world.spawn.z + d.spawn[1] };
  else if (d?.near) { const [x, z] = nearLandmark(...d.near); raw = { x, z }; }
  else if (id.startsWith(HOST_SPOT)) {
    const it = world.interactables.find((i) => i.kind === 'minigame' && hostCode(i) === id.slice(HOST_SPOT.length));
    if (it?.hostSpot) raw = { x: it.hostSpot.x, z: it.hostSpot.z };
  } else { const it = world.interactables.find((i) => i.at === id); if (it) raw = { x: it.x, z: it.z }; }
  const walk = (x, z) => (world.canWalkUnder ? world.canWalkUnder(x, z) : world.canWalk(x, z)); // 2호선 낮은 비탈 밑은 피함
  const spot = raw ? (walk(raw.x, raw.z) ? raw : nearestWalkable(walk, raw.x, raw.z) || raw) : null;
  const out = spot ? { x: spot.x, z: spot.z } : null;
  if (out) cache.set(id, out);
  return out;
}

// 계획표에서 그 날의 섬 분(0~1440)에 하는 행동
export function entryAt(entries, minute) {
  if (!entries?.length) return null;
  for (const e of entries) if (minute >= e.start && minute < e.end) return e;
  return minute < entries[0].start ? entries[0] : entries.at(-1);
}

// 꺾인 길 path 를 처음부터 d 만큼 간 자리 { x, z, heading, done }
export function pointAlong(path, d) {
  let left = Math.max(0, d);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (left < len) {
      const k = left / len;
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, heading: Math.atan2(b.x - a.x, b.z - a.z), done: false };
    }
    left -= len;
  }
  const end = path.at(-1);
  return { x: end.x, z: end.z, heading: null, done: true };
}

// 주민 길찾기에 한 프레임(12ms 안에 부른 것끼리)에 쓰는 시간 (ms) · 계획표를 받은 직후 주민 여럿의 긴 길을 한꺼번에 찾느라 1.5초 멈추지 않게
export const PATH_BUDGET_MS = 4;
const PATH_FRAME_MS = 12;

export class NpcLife {
  // load(day) → Promise<{ day, days: { [day]: { code: entries } }, holds, linesVersion }> · spot(id) → {x,z}|null
  // canWalk · route(canWalk, from, to) → [{x,z}]|null · speed: 초당 거리 · now() → 서버 시각 ms
  // routeSearch(canWalk, from, to) (선택): route 를 나눠 돌리는 제너레이터 (navigation.routeSearch) → 한 프레임에 PATH_BUDGET_MS 씩만
  // onHolds({ code: until }) · onLines(version): 계획표와 같이 오는 멈춤 · 혼잣말 버전 (늦게 들어온 화면)
  // onCompanions({ code: { from, act, place, follow, x?, z?, yaw?, on? } }): 지금 누군가와 같이 다니는 주민 (실시간 동기화 S6)
  // onPeople({ code: { name, ui } }): 계획표와 같이 오는 주민 목록 (8단계 — 미니 놀이 주인을 주민으로 세움) · spots: 데이터 생활 지점 (world.json)
  // ready() → 지도가 다 지어졌나 (섬을 짓는 동안은 장식이 길을 막아 화면마다 길이 달라질 수 있음 → 그동안은 길을 안 만듦)
  constructor({ load, spot, canWalk, route, routeSearch = null, speed, now, onHolds, onCompanions, onLines, onPeople, ready = () => true, clock = () => performance.now() }) {
    Object.assign(this, { load, spot, canWalk, route, routeSearch, speed, now, onHolds, onCompanions, onLines, onPeople, ready, clock });
    this.spots = {};         // 데이터 생활 지점 (계획표와 같이 옴)
    this.days = new Map();   // 섬 날짜 → { code: entries }
    this.pending = new Set();
    this.failedAt = new Map(); // 날짜 → 실패한 서버 시각 (잠시 뒤 다시)
    this.paths = new Map();  // "from>at" → 꺾인 길 (지점끼리라 화면마다 같음)
    this.searches = new Map(); // "from>at" → 찾는 중인 길 (routeSearch 제너레이터)
    this.sliceAt = -Infinity; this.sliceUsed = 0;
  }

  // 그 날 계획표가 없으면 받아 옴 (받으면 그 날과 다음 날이 같이 옴)
  ensure(day) {
    if (this.days.has(day) || this.pending.has(day)) return;
    const failed = this.failedAt.get(day);
    if (failed && this.now() - failed < 20000) return;
    this.pending.add(day);
    this.load(day).then((r) => {
      if (r?.spots) this.spots = { ...this.spots, ...r.spots };
      if (r?.people) this.onPeople?.(r.people);
      for (const [k, v] of Object.entries(r?.days || {})) this.days.set(Number(k), v);
      for (const k of [...this.days.keys()]) if (k < day - 1) this.days.delete(k);
      if (r?.holds) this.onHolds?.(r.holds);
      if (r?.companions) this.onCompanions?.(r.companions);
      if (r?.linesVersion) this.onLines?.(r.linesVersion);
    }, () => this.failedAt.set(day, this.now())).finally(() => this.pending.delete(day));
  }

  // 주민 생각 (설계 ai-npc-world S7): 서버가 AI 로 그 날 계획표 한 줄을 바꿨다 → 그 날 · 다음 날을 다시 받는다 (모든 화면이 같은 자리)
  refresh(day) {
    const d = Number(day);
    if (!Number.isFinite(d)) return;
    this.days.delete(d);
    this.days.delete(d + 1);
    this.failedAt.delete(d);
    this.ensure(d);
  }

  // 꺾인 길 · 아직 찾는 중이면 { pending: true, from, to } (routeSearch 가 있을 때 · 다음 프레임에 이어서 찾음)
  path(from, at) {
    const key = `${from}>${at}`;
    if (this.paths.has(key)) return this.paths.get(key);
    const a = from && this.spot(from), b = this.spot(at);
    let path = null;
    if (b) {
      if (!a || Math.hypot(a.x - b.x, a.z - b.z) < 0.05) path = [b];
      else if (clearSegment(this.canWalk, a, b)) path = [a, b];
      else if (this.routeSearch) {
        let search = this.searches.get(key);
        if (!search) this.searches.set(key, (search = this.routeSearch(this.canWalk, a, b)));
        const r = this.advance(search);
        if (!r.done) return { pending: true, from: a, to: b };
        this.searches.delete(key);
        path = r.value?.length ? [a, ...r.value] : [b];
      } else {
        const r = this.route(this.canWalk, a, b);
        path = r?.length ? [a, ...r] : [b];
      }
    }
    this.paths.set(key, path);
    return path;
  }

  // 길찾기 제너레이터를 이번 프레임에 남은 시간만큼 돌림 (PATH_FRAME_MS 안에 부른 것끼리 PATH_BUDGET_MS 를 나눠 씀)
  advance(search) {
    const t = this.clock();
    if (t - this.sliceAt > PATH_FRAME_MS) { this.sliceAt = t; this.sliceUsed = 0; }
    let r = { done: false };
    while (this.sliceUsed < PATH_BUDGET_MS) {
      const t0 = this.clock();
      r = search.next();
      this.sliceUsed += this.clock() - t0;
      if (r.done) break;
    }
    return r;
  }

  // 지금(서버 시각 ms) 이 주민이 있어야 할 자리 · 동작 → { x, z, heading, moving, anim, entry, day } | null (계획표가 아직 없음)
  pose(code, ms = this.now()) {
    const total = islandTotal(ms), day = Math.floor(total / DAY_MIN), minute = total - day * DAY_MIN;
    this.ensure(day);
    if (minute > DAY_MIN - 60) this.ensure(day + 1); // 보통은 이미 같이 와 있음
    const e = entryAt(this.days.get(day)?.[code], minute);
    if (!e || !this.ready()) return null;
    const path = this.path(e.from, e.at);
    if (!path) return null;
    // 길을 찾는 중: 그 구간 출발 자리에 서 있음 (null 이면 주민이 집으로 가는 길을 또 찾음 · 몇 프레임 뒤 제자리로 합류)
    if (path.pending) { const p = pointAlong([path.from, path.to], 0); return { x: p.x, z: p.z, heading: p.heading, moving: false, anim: null, entry: e, day, minute, pending: true }; }
    const p = pointAlong(path, ((minute - e.start) / ISLAND_PER_SEC) * this.speed);
    return { x: p.x, z: p.z, heading: p.heading, moving: !p.done, anim: p.done ? e.anim : null, entry: e, day, minute };
  }
}
