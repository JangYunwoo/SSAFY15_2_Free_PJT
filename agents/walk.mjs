// ============================================================
//  에이전트 걷기 (2단계). 네트워크 없음 — runner.mjs 가 0.1초마다 step() 을 부르고 나온 자세를 섬에 보낸다.
//
//  WalkGrid: data/walkgrid.json (tools/bake-walkgrid.mjs 로 구운 걷기 칸) · 길 찾기(A*) · 길 다듬기
//  Wanderer: 사람처럼 돌아다니기
//    - 쉬기 (서서 가끔 고개 돌리기) → 어디 갈지 고르기 → 길 따라 걷기 → 도착하면 다시 쉬기
//    - 갈 곳: 대부분 명소 문 앞 (유저처럼 지도에서 찍고 자동으로 감) · 가끔 집(처음 자리) · 드물게 바로 근처
//      명소에 도착하면 건물 쪽을 보고 좀 오래 머묾 (구경 · 콘텐츠 앞에 선 유저처럼)
//    - 빠르기는 유저와 똑같이: 지도 자동 걷기 4.5 (걷는 동작), 가끔 Shift 달리기 7.2 (뛰는 동작)
//    - 쉬는 시간은 매번 다르고, 가끔 중간에 멈칫 (사인 곡선처럼 규칙적인 움직임은 쓰지 않는다)
//    - 성격(card.talk: 0~100)이 높을수록 자주, 멀리 돌아다닌다
// ============================================================
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// 브라우저 실제 빠르기 (월드 단위/초): movementSpeed.js WALK_SPEED 9 × 사람 배율 ACTOR 0.5 (seoulMap.js)
//  지도 자동 걷기 · 그냥 걷기 = 4.5 · Shift 달리기 = × sprintMultiplier 1.6 (shared/island-movement.json)
export const PLAYER_WALK_SPEED = 4.5;
export const PLAYER_RUN_SPEED = PLAYER_WALK_SPEED * 1.6;
// 연습차: 차 물리 기본 최고속 11 × carStride 0.75 = 월드 8.25 m/s (shared/island-movement.json · frontend car.js)
export const CAR_SPEED = 8.25;
export const CAR_MIN_PATH = 35; // 산책 목적지가 이보다 멀면 (버릇에 따라) 차를 탄다
// 내 차가 있는 에이전트는 차를 많이 탄다 (2026-11-16): 조금만 멀어도 거의 늘 내 차로
export const OWNER_CAR_MIN_PATH = 18;
export const OWNER_CAR_CHANCE = 0.95;
// 유저는 늘 Shift 로 달린다. 걷는 건 목적지 코앞뿐 · 차는 목적지 좀 전에 세우고 내려서 간다 (가게 · 좌판 안으로 차가 들어가지 않게)
export const WALK_LAST_M = 3;
export const PARK_BEFORE_M = 9;
export const COURSE_SPEED = 3.5; // 면허 코스: 사람이 시험 볼 때처럼 천천히 (m/s)
export const COURSE_STOP_S = 2.5; // 일시정지 · 신호에서 서 있는 시간
export const STATION_REACH = 14; // 역 출구에서 걷기 칸까지 이 안이어야 그 역을 쓴다

// 몸끼리 비켜 가기 (작업지시 1번 · 이동 관측 단계). 사람은 밀지 않고 에이전트만 양보한다.
//  - 앞(진행 방향 반원) BLOCK_M 안에 누가 있으면 멈춰 양보 → YIELD_S 뒤 오른쪽(없으면 왼쪽)으로 비켜 걷는다 (마주 오면 둘 다 오른쪽 → 엇갈림)
//  - STUCK_S 넘게 못 가면 '막힘'으로 보고, GIVE_UP_S 넘으면 목적지를 포기한다 (walkAndWait 가 실패로 끝내고 다른 일을 고른다)
//  - 서 있는데 OVERLAP_M 안에 누가 겹쳐 서 있으면 SEPARATE_M 옆 걷기 칸으로 한 걸음 비켜 선다
export const BLOCK_M = 0.9;
export const CAR_BLOCK_M = 2.2;
export const YIELD_S = 1.0;
export const STUCK_S = 5;
export const GIVE_UP_S = 20;
// 서로 양보하다 둘 다 멈추는 교착 (1108 검증: 14명 시뮬레이션에서 이동의 66% 가 포기): 막은 몸이 멈춰 선 에이전트면 이만큼 막힌 뒤 지나간다.
// 사람(에이전트 아님) · 이름 모르는 몸은 지나가지 않는다 (양보 · 비켜 걷기 · 5초 막힘 · 20초 포기 그대로)
export const PASS_STILL_AGENT_S = 2;
export const STILL_S = 1; // 이만큼 제자리면 '멈춘 몸'
// 목적지가 걷기 칸 밖(건물 안 NPC · 면허시험장 마당 가운데)이면 이 안의 가장 가까운 걷기 칸까지 간다 (1108 검증: 스토리 이동이 길 없음으로 바로 실패)
export const TARGET_SNAP_M = 24;
// 그래도 목적지가 남아 있으면(퀘스트 체크포인트 반경 3~4m · 면허시험장 마당) 이 안이면 마지막을 곧장 간다 (사람도 그 자리까지 걸어감)
export const FINAL_APPROACH_M = 24;
// walkTo offGrid: 걷기 칸에서 먼 목적지는 이 안에서 가장 가까운 걷기 칸까지 길로 간다 (없으면 섬 전체에서)
const OFF_GRID_END_R = 64;
export const ARRIVE_M = 1;
export const SIDESTEP_M = 1.4;
export const OVERLAP_M = 0.5;
export const SEPARATE_M = 0.9;
// 차도에서 머물지 않기: 쉴 때 이만큼 안의 인도 · 광장으로 비켜 서고, 근처에 인도가 없으면 차도 위에서는 이 초보다 오래 쉬지 않는다
export const CURB_RADIUS = 12;
export const ROAD_REST_MAX_S = 4;
const BODY_CHECK_S = 0.2; // 이웃 목록은 0.2초마다만 본다 (150명 · 10Hz 에서 계산량을 줄임)

const SQRT2 = Math.SQRT2;

export class WalkGrid {
  constructor(data) {
    this.nx = data.nx; this.nz = data.nz; this.hx = data.hx; this.hz = data.hz;
    this.bits = Buffer.from(data.bits, 'base64');
    // Off-grid approaches may use dry ground, but never water or rail bridges.
    // Old grids fail closed to the known walking cells until regenerated.
    this.approachBits = data.approachBits ? Buffer.from(data.approachBits, 'base64') : this.bits;
    this.heights = data.heights || {};
    this.spots = data.spots || [];
    this.markets = data.markets || [];     // 장보기 (노량진 수산시장 문 앞)
    this.fishSpots = data.fishSpots || []; // 낚시 자리 (물가 · 물 쪽 방향 dx, dz)
    this.cellList = [];
    for (let i = 0; i < this.nx * this.nz; i++) if (this.okIndex(i)) this.cellList.push(i);
    // 차도 칸 (roadcells.json · 같은 칸 크기일 때만). 없으면 차도를 모름 → 예전처럼
    const r = data.roads;
    this.roads = r && r.nx === this.nx && r.nz === this.nz && r.hx === this.hx && r.hz === this.hz ? Buffer.from(r.bits, 'base64') : null;
    // 지하철 역 (tramstops.json · 승강장 x,z · 출구 exit): 출구에서 걷기 칸이 가까운 역만 (멀면 그 역은 안 씀 — 광장 안 역 등)
    this.stations = (data.stations || []).map((s) => {
      const c = this.nearest(s.exit.x, s.exit.z, 16), d = Math.hypot(c.x - s.exit.x, c.z - s.exit.z);
      return d <= STATION_REACH ? { ...s, exit: { x: c.x, z: c.z } } : null;
    }).filter(Boolean);
  }

  /** walkgrid.json 을 읽는다. 옆에 tramstops.json 이 있으면 지하철 역도, roadcells.json 이 있으면 차도 칸도 같이 */
  static load(file) {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    const approach = join(dirname(file), 'approachgrid.json');
    if (existsSync(approach)) {
      const a = JSON.parse(readFileSync(approach, 'utf8'));
      if (a.nx === data.nx && a.nz === data.nz && a.hx === data.hx && a.hz === data.hz) data.approachBits = a.bits;
    }
    const stops = join(dirname(file), 'tramstops.json');
    if (!data.stations && existsSync(stops)) data.stations = JSON.parse(readFileSync(stops, 'utf8')).stations;
    const roads = join(dirname(file), 'roadcells.json');
    if (!data.roads && existsSync(roads)) data.roads = JSON.parse(readFileSync(roads, 'utf8'));
    return new WalkGrid(data);
  }

  okIndex(i) { return i >= 0 && i < this.nx * this.nz && (this.bits[i >> 3] & (1 << (i & 7))) !== 0; }
  index(x, z) {
    const tx = Math.floor(x + this.hx), tz = Math.floor(z + this.hz);
    return tx < 0 || tz < 0 || tx >= this.nx || tz >= this.nz ? -1 : tz * this.nx + tx;
  }
  center(i) { return { x: (i % this.nx) - this.hx + 0.5, z: Math.floor(i / this.nx) - this.hz + 0.5 }; }
  canWalk(x, z) { return this.okIndex(this.index(x, z)); }
  /** 차도 칸인가 (차도를 모르면 false) */
  isRoad(x, z) {
    if (!this.roads) return false;
    const i = this.index(x, z);
    return i >= 0 && (this.roads[i >> 3] & (1 << (i & 7))) !== 0;
  }

  /**
   * 차도 위 점이면 r 칸 안에서 가장 가까운 "걸을 수 있고 차도가 아닌" 칸 가운데 (인도 · 광장 · 산책로).
   * 차도가 아니면 그 점 그대로, 근처에 인도가 없으면 null
   */
  offRoad(p, r = 6) {
    if (!p || !this.isRoad(p.x, p.z)) return p;
    const tx = Math.floor(p.x + this.hx), tz = Math.floor(p.z + this.hz);
    let best = null, bd = Infinity;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const x = tx + dx, z = tz + dz;
      if (x < 0 || z < 0 || x >= this.nx || z >= this.nz) continue;
      const i = z * this.nx + x;
      if (!this.okIndex(i) || (this.roads[i >> 3] & (1 << (i & 7))) !== 0) continue;
      const c = this.center(i), d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bd && d <= r) { bd = d; best = c; }
    }
    return best;
  }
  heightAt(x, z) { return this.heights[this.index(x, z)] ?? 0; }

  /** 가장 가까운 걷기 칸 가운데 (r 칸 안, 없으면 전체에서) */
  nearest(x, z, r = 12) {
    let best = null, bd = Infinity;
    const scan = (list) => {
      for (const i of list) {
        const c = this.center(i), d = Math.hypot(c.x - x, c.z - z);
        if (d < bd) { bd = d; best = c; }
      }
    };
    const near = [];
    const tx = Math.floor(x + this.hx), tz = Math.floor(z + this.hz);
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const i = (tz + dz) * this.nx + (tx + dx);
      if (tx + dx >= 0 && tx + dx < this.nx && this.okIndex(i)) near.push(i);
    }
    scan(near.length ? near : this.cellList);
    return best;
  }

  /** 두 점 사이 선분이 지나는 칸이 모두 걷기 칸인가 (칸 경계를 하나씩 따라감 — 모서리를 스치는 칸도 봄) */
  clear(a, b, bits = this.bits) {
    let tx = Math.floor(a.x + this.hx), tz = Math.floor(a.z + this.hz);
    const ex = Math.floor(b.x + this.hx), ez = Math.floor(b.z + this.hz);
    const ok = (x, z) => {
      const i = z * this.nx + x;
      return x >= 0 && z >= 0 && x < this.nx && z < this.nz && (bits[i >> 3] & (1 << (i & 7))) !== 0;
    };
    if (!ok(tx, tz)) return false;
    const dx = b.x - a.x, dz = b.z - a.z;
    const sx = Math.sign(dx), sz = Math.sign(dz);
    const fx = a.x + this.hx, fz = a.z + this.hz;
    const tdx = sx ? Math.abs(1 / dx) : Infinity, tdz = sz ? Math.abs(1 / dz) : Infinity;
    let tmx = sx ? (sx > 0 ? (tx + 1 - fx) : (fx - tx)) * tdx : Infinity;
    let tmz = sz ? (sz > 0 ? (tz + 1 - fz) : (fz - tz)) * tdz : Infinity;
    for (let guard = 0; (tx !== ex || tz !== ez) && guard < 4096; guard++) {
      if (Math.abs(tmx - tmz) < 1e-9) {
        // 꼭짓점을 정확히 지남: 옆 두 칸도 걸을 수 있어야 (모서리 자르기 금지)
        if (!ok(tx + sx, tz) || !ok(tx, tz + sz)) return false;
        tx += sx; tz += sz; tmx += tdx; tmz += tdz;
      } else if (tmx < tmz) { tx += sx; tmx += tdx; } else { tz += sz; tmz += tdz; }
      if (!ok(tx, tz)) return false;
    }
    return true;
  }

  /** A* (8방향, 모서리 자르기 금지) → 칸 가운데 점들 · 못 가면 null */
  route(from, to, maxNodes = 40000, bits = this.bits) {
    const okIndex = i => i >= 0 && i < this.nx * this.nz && (bits[i >> 3] & (1 << (i & 7))) !== 0;
    const s = this.index(from.x, from.z), g = this.index(to.x, to.z);
    if (!okIndex(s) || !okIndex(g)) return null;
    const nx = this.nx, gx = g % nx, gz = (g - gx) / nx;
    const h = (i) => { const dx = Math.abs((i % nx) - gx), dz = Math.abs(Math.floor(i / nx) - gz); return dx + dz + (SQRT2 - 2) * Math.min(dx, dz); };
    const cost = new Map([[s, 0]]), prev = new Map();
    const open = new MinHeap();
    open.push(s, h(s));
    let seen = 0;
    while (open.size) {
      const c = open.pop();
      if (c === g) break;
      if (++seen > maxNodes) return null;
      const cx = c % nx, cz = (c - cx) / nx, cc = cost.get(c);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const x = cx + dx, z = cz + dz;
        if (x < 0 || x >= nx || z < 0 || z >= this.nz) continue;
        const j = z * nx + x;
        if (!okIndex(j)) continue;
        if (dx && dz && (!okIndex(cz * nx + x) || !okIndex(z * nx + cx))) continue;
        const nc = cc + (dx && dz ? SQRT2 : 1);
        if (nc < (cost.get(j) ?? Infinity)) { cost.set(j, nc); prev.set(j, c); open.push(j, nc + h(j)); }
      }
    }
    if (!cost.has(g)) return null;
    const cells = [];
    for (let c = g; c !== undefined; c = prev.get(c)) cells.push(c);
    cells.reverse();
    return this.smooth([from, ...cells.slice(1, -1).map((i) => this.center(i)), to], bits);
  }

  /** 곧게 보이는 곳은 건너뛰어 꺾이는 점만 남김 (칸 계단 모양 지그재그를 없앰) */
  smooth(points, bits = this.bits) {
    const out = [points[0]];
    let i = 0;
    while (i < points.length - 1) {
      let j = points.length - 1;
      while (j > i + 1 && !this.clear(points[i], points[j], bits)) j--;
      out.push(points[j]);
      i = j;
    }
    return out;
  }
}

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const { k, v } = this;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (v[p] <= v[i]) break; [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]]; i = p; }
  }
  pop() {
    const { k, v } = this, top = k[0], lk = k.pop(), lv = v.pop();
    if (k.length) {
      k[0] = lk; v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < k.length && v[l] < v[m]) m = l;
        if (r < k.length && v[r] < v[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]]; i = m;
      }
    }
    return top;
  }
}

/** 성격(talk 0~100)으로 정하는 돌아다니기 버릇 */
export function walkHabits(card) {
  const t = Math.max(0, Math.min(100, Number(card.talk) || 50)) / 100;
  return {
    restMin: 5 + (1 - t) * 5,            // 초: 수다쟁이 5 · 과묵 10 (길가 · 집에서 쉬기)
    restMax: 20 + (1 - t) * 20,          // 초: 수다쟁이 20 · 과묵 40
    spotRestMin: 15, spotRestMax: 40 + (1 - t) * 20, // 초: 명소 앞에 머무는 시간 (수다쟁이 15~40 · 과묵 15~60)
    nearRadius: 8 + t * 12,              // 바로 근처로 자리 옮기기 반경
    nearChance: 0.1,                     // 바로 근처로 갈 확률 (드물게)
    homeChance: 0.1 + (1 - t) * 0.1,     // 집(처음 자리)으로 돌아갈 확률
    nearbySpotBias: 0.6 + (1 - t) * 0.3, // 명소를 고를 때 가까운 쪽을 고를 확률 (과묵할수록 가까운 데만)
    runChance: 0.1 + t * 0.15,           // 한 번 갈 때 Shift 로 달릴 확률 (활발할수록)
    hesitateChance: 0.12,                // 걷는 중 잠깐 멈칫할 확률 (한 번 걸을 때)
    carChance: /차|레이싱|슈퍼카/.test(card.wish || '') || (card.likes || []).includes('car') ? 0.7 : 0.35, // 먼 길에 연습차를 탈 확률
    subwayChance: 0.6,                   // 아주 먼 길에 지하철을 탈 확률 (양쪽에 역이 가까울 때)
  };
}

/** 이웃 목록 반경 (m): 겹쳐 서기 · 앞 막힘을 볼 사람 */
const NEIGHBOUR_M = 6;

/**
 * 사람처럼 돌아다니는 자세 계산기.
 * step(dt) → { x, y, z, yaw, a: 'walk' | 'idle' }
 * rng: 0~1 난수 함수 (테스트에서 고정값을 넣는다)
 */
export class Wanderer {
  constructor(grid, card, { rng = Math.random } = {}) {
    this.grid = grid; this.rng = rng;
    this.habits = walkHabits(card);
    // 2026-11-12: 산 차(거래소 · 섬 차)가 있을 때만 스스로 차를 탄다. 없으면 걷거나 지하철 (runner 가 hasOwnCar 로 바꿔 끼움)
    this.canDrive = () => true;
    this.ownCar = () => false; // 내 차가 있으면 차를 많이 탄다 (runner 가 hasOwnCar 로 바꿔 끼움 · 2026-11-16)
    const home = grid.nearest(card.spot.x, card.spot.z);
    this.home = home;
    this.x = home.x; this.z = home.z;
    this.yaw = rng() * Math.PI * 2;
    this.path = null; this.i = 0; this.speed = 0;
    this.rest = this.rand(3, 10); // 들어오자마자 바로 걷지는 않음
    this.lookIn = this.rand(4, 12);
    this.hesitate = null;
    this.destination = null;
    this.autopilot = true;  // false 면 쉬기가 끝나도 스스로 걷지 않음 (다른 할 일이 걸음을 정함 — life.mjs)
    this.arrived = null;    // 마지막으로 도착한 목적지 이름 (walkTo 로 간 곳)
    this.anim = null;       // 서 있을 때 동작을 바꿈 (낚시 'fish' 등) · null 이면 idle
    this.place = 'world';   // 섬 안 자리 ('world' · 'shop:noryangjin' …)
    this.driving = false;   // 연습차를 타고 가는 중 (runner 가 { t:rental } · move.car 로 보냄)
    this.carOff = false;    // 차에서 막 내림: 다음 move 에 car:null 을 한 번 보내 서버 · 다른 화면의 차를 치운다
    this.pendingWarp = null; // 순간이동 알림 (teleport 뒤 runner 가 { t:warp, why } 를 한 번 보냄)
    // 이동 관측: 어디로 · 무엇으로 가는지 · 막혔는지 (heartbeat 로 서버에 남음)
    this.bodies = () => [];  // 주변 사람 · 에이전트 [{x,z}] (runner 가 섬 소식으로 채움 · 나는 빠져 있음)
    this.avoidBodies = true; // false 면 몸끼리 비켜 가기 · 겹쳐 서지 않기를 하지 않는다 (시연: runner 가 끔 — 주민끼리 · 사람과 겹쳐도 됨)
    this.bodiesNear = null;  // (x, z, r) → bodies() 중 r 미터 안만 같은 순서로 (있으면 이웃 목록에 씀 · 0.2초마다 전원 목록을 만들지 않게)
    this.isIdle = () => true;  // 할 일 없이 쉬는 중인가 (life 가 정함) — 그때만 차도에서 인도로 비켜 선다
    this.carrier = () => null; // 지하철을 타고 있으면 열차 칸 자리 { x, z, h, yaw } (tram.mjs) — 그동안 내 자리는 열차를 따라간다
    this.trip = null;        // { why, x, z, startedAt } 지금 가는 곳
    this.tripPhase = null;   // 지하철: 'to_station' · 'riding' · 'final' (life.travelAndWait 가 정함)
    this.blockedFor = 0;     // 초: 앞이 막혀 못 간 시간 (비켜 걷기 시작하면 이어서 셈)
    this.sidesteps = 0;      // 이번 막힘에서 비켜 걸은 횟수
    this.stuck = null;       // { reason: 'blocked' | 'no_path', since } 지금 막혀 있음
    this.lastStuck = null;   // 마지막 막힘 (포기 · 길 없음) — 관리자 '최근 실패'
    this.clock = 0;          // 초: step 누적 (테스트에서도 실제 시계 없이 셈)
    this.bodyCheckIn = 0;
    this.nearBodies = [];
    this.bodySeen = new Map(); // 이름 → { x, z, movedAt } 이웃이 마지막으로 움직인 때 (멈춘 몸 가리기)
  }

  /** 지금 이동 상태 (heartbeat). 서 있으면 mode=null */
  travelState() {
    const moving = !!this.path;
    const mode = this.tripPhase === 'riding' ? 'subway' : !moving ? null : this.driving ? 'car' : this.running ? 'run' : 'walk';
    const t = this.trip;
    return {
      mode,
      phase: this.tripPhase,
      dest: t ? String(t.why ?? '').slice(0, 80) || null : null,
      destX: t && Number.isFinite(t.x) ? +t.x.toFixed(1) : null,
      destZ: t && Number.isFinite(t.z) ? +t.z.toFixed(1) : null,
      stuckReason: this.stuck?.reason ?? null,
      stuckSeconds: this.stuck ? Math.max(0, Math.round(this.clock - this.stuck.since)) : 0,
    };
  }

  /** 새 길을 걷기 시작: 지금 가는 곳 기록 · 막힘 초기화 */
  beginTrip(why, end) {
    this.trip = { why, x: end?.x, z: end?.z, startedAt: this.clock };
    this.blockedFor = 0; this.sidesteps = 0; this.stuck = null;
  }

  /** 길이 끝남 (도착 · 포기 · 순간이동) */
  endTrip() {
    this.trip = null; this.blockedFor = 0; this.sidesteps = 0; this.stuck = null;
  }

  markStuck(reason) {
    if (!this.stuck || this.stuck.reason !== reason) this.stuck = { reason, since: this.clock };
  }

  /** 이웃 목록 (0.2초마다 새로 · 실내면 비움 — 방 좌표는 섬 좌표와 다름) */
  neighbours(dt) {
    this.bodyCheckIn -= dt;
    if (this.bodyCheckIn <= 0) {
      this.bodyCheckIn = BODY_CHECK_S;
      let list = [];
      if (!this.indoors) { try { list = (this.bodiesNear ? this.bodiesNear(this.x, this.z, NEIGHBOUR_M) : this.bodies()) || []; } catch { list = []; } }
      this.nearBodies = list.filter((b) => Number.isFinite(b?.x) && Number.isFinite(b?.z) && Math.hypot(b.x - this.x, b.z - this.z) < NEIGHBOUR_M);
      const seen = new Map();
      for (const b of this.nearBodies) {
        if (!b.name) continue;
        const prev = this.bodySeen.get(b.name);
        seen.set(b.name, !prev || Math.hypot(b.x - prev.x, b.z - prev.z) > 0.05 ? { x: b.x, z: b.z, movedAt: this.clock } : prev);
      }
      this.bodySeen = seen;
    }
    return this.nearBodies;
  }

  /** 진행 방향 앞 반원 안에 누가 있나 (r 미터) */
  blockedAhead(dirX, dirZ, r) {
    return this.blockersAhead(dirX, dirZ, r).length > 0;
  }

  /** 진행 방향 앞 반원 안의 몸들 (r 미터) */
  blockersAhead(dirX, dirZ, r) {
    const out = [];
    for (const b of this.nearBodies) {
      const bx = b.x - this.x, bz = b.z - this.z, d = Math.hypot(bx, bz);
      if (d < 1e-3) continue; // 완전히 겹친 건 서 있을 때 떼어 놓는다
      if (d < r && bx * dirX + bz * dirZ > 0) out.push(b);
    }
    return out;
  }

  /** 멈춰 선 에이전트인가 (STILL_S 동안 제자리). 사람 · 이름 모르는 몸은 false */
  stillAgent(b) {
    if (b?.agent !== true || !b.name) return false;
    const seen = this.bodySeen.get(b.name);
    return !!seen && this.clock - seen.movedAt >= STILL_S;
  }

  /** 오른쪽(없으면 왼쪽)으로 비켜 걷는 점을 길 앞에 끼워 넣는다. 끼우면 true */
  sidestep(dirX, dirZ) {
    const next = this.path[this.i];
    for (const side of [1, -1]) {
      // 진행 방향 (dx, dz) 의 오른쪽 = (dz, -dx) — 마주 오는 두 사람이 모두 자기 오른쪽으로 비켜 엇갈린다
      const sx = this.x + side * dirZ * SIDESTEP_M + dirX * 0.4, sz = this.z - side * dirX * SIDESTEP_M + dirZ * 0.4;
      const p = { x: sx, z: sz };
      if (!this.grid.canWalk(sx, sz) || !this.grid.clear({ x: this.x, z: this.z }, p) || !this.grid.clear(p, next)) continue;
      if (this.nearBodies.some((b) => Math.hypot(b.x - sx, b.z - sz) < BLOCK_M)) continue;
      this.path.splice(this.i, 0, p);
      this.length += SIDESTEP_M;
      return true;
    }
    return false;
  }

  /** 길을 포기: walkAndWait 가 실패로 끝낸다 (다른 일 · 재시도는 life 가 정함) */
  giveUp(reason) {
    this.lastStuck = { reason, at: Date.now(), dest: this.trip?.why ?? null };
    this.path = null; this.destination = null; this.running = false;
    if (this.driving) { this.driving = false; this.carOff = true; }
    this.keepCar = false; this.courseStops = null;
    this.endTrip();
    this.rest = this.rand(2, 6);
  }

  /** 서 있는데 누가 겹쳐 서 있으면 한 걸음 비켜 선다 (걷기 칸 위로만). 비켜 섰으면 true */
  separate() {
    if (!this.avoidBodies || this.indoors || this.driving) return false;
    const close = this.nearBodies.filter((b) => Math.hypot(b.x - this.x, b.z - this.z) < OVERLAP_M);
    if (!close.length) return false;
    let ax = 0, az = 0;
    for (const b of close) { ax += this.x - b.x; az += this.z - b.z; }
    let len = Math.hypot(ax, az);
    if (len < 1e-3) { const a = this.rng() * Math.PI * 2; ax = Math.cos(a); az = Math.sin(a); len = 1; } // 정확히 같은 자리: 아무 쪽으로
    for (const turn of [0, 0.8, -0.8, 1.6, -1.6]) {
      const c = Math.cos(turn), s = Math.sin(turn);
      const dx = (ax * c - az * s) / len, dz = (ax * s + az * c) / len;
      const x = this.x + dx * SEPARATE_M, z = this.z + dz * SEPARATE_M;
      if (this.grid.canWalk(x, z) && !this.nearBodies.some((b) => Math.hypot(b.x - x, b.z - z) < OVERLAP_M)) {
        this.x = x; this.z = z;
        return true;
      }
    }
    return false;
  }

  /** 걷기 · 차 중 고르기 (길이 · 버릇). drive: true 면 꼭 차, false 면 꼭 걷기 */
  chooseVehicle(drive, run = null) {
    // drive:true (운전면허 시험처럼 꼭 차가 필요한 일)는 그대로. 버릇으로 고르는 차는 산 차가 있을 때만
    // 차가 없으면(못 샀으면) 걷는다. 내 차가 있으면 조금만 멀어도 거의 늘 차 (2026-11-16)
    const own = this.ownCar() && this.canDrive();
    this.driving = drive === true || (drive == null && this.canDrive() && (own
      ? this.length >= OWNER_CAR_MIN_PATH && this.rng() < Math.max(this.habits.carChance, OWNER_CAR_CHANCE)
      : this.length >= CAR_MIN_PATH && this.rng() < this.habits.carChance));
    this.running = !this.driving && run !== false; // 유저처럼 늘 달린다 (run:false 는 시험용)
    this.speed = this.driving ? CAR_SPEED : this.running ? PLAYER_RUN_SPEED : PLAYER_WALK_SPEED;
  }

  /** 목적지가 가까워지면: 차에서 내려 달리고, 코앞에서는 걷는다 */
  nearEndStep() {
    const left = this.length - this.walked;
    if (this.keepCar) return; // 면허 코스: 끝까지 차를 탄 채
    if (this.driving && left <= PARK_BEFORE_M) { this.driving = false; this.running = true; this.speed = PLAYER_RUN_SPEED; this.carOff = true; }
    if (!this.driving && this.running && left <= WALK_LAST_M) { this.running = false; this.speed = PLAYER_WALK_SPEED; }
  }

  /** 걷기 지도 밖(농장섬 등)으로 옮겨 감: 자리를 그대로 쓰고, why 가 있으면 runner 가 순간이동을 알린다 */
  teleportRaw(x, z, why = null) {
    this.x = x; this.z = z; this.path = null; this.destination = null; this.driving = false; this.keepCar = false; this.endTrip();
    if (why) this.pendingWarp = why;
    this.rest = Infinity; this.lookIn = this.rand(2, 6);
  }

  /** 지하철로 옮겨 감: 그 자리에 바로 서고, runner 가 서버에 순간이동을 알린다 */
  teleport(target, why = 'subway') {
    const c = this.grid.nearest(target.x, target.z);
    this.x = c.x; this.z = c.z; this.path = null; this.destination = null; this.driving = false; this.keepCar = false; this.endTrip();
    this.pendingWarp = why; this.rest = this.rand(2, 5); this.lookIn = this.rand(2, 6);
  }

  /** 목적지가 걷기 칸이면 그대로, 아니면 TARGET_SNAP_M 안의 가장 가까운 걷기 칸 (없으면 그대로 → 길 없음) */
  walkableTarget(target) {
    if (!Number.isFinite(target?.x) || !Number.isFinite(target?.z) || this.grid.canWalk(target.x, target.z)) return target;
    const c = this.grid.nearest(target.x, target.z, TARGET_SNAP_M);
    return c && Math.hypot(c.x - target.x, c.z - target.z) <= TARGET_SNAP_M ? c : target;
  }

  /**
   * 정해 준 곳으로 걷기 (유저가 지도에서 찍은 것처럼). 길이 없으면 false.
   * offGrid: 목적지가 걷기 칸에서 TARGET_SNAP_M 보다 멀어도(공원 잔디 한가운데 · 광장 분수대 앞) 가장 가까운 걷기 칸까지 길로 가고
   * 남은 길은 마른 땅(approachBits)으로 걷는다. 사람이 실제로 서 있는 자리처럼 걸어서 닿는 곳에만 쓴다.
   */
  walkTo(target, { why = 'goto', look = null, run = null, drive = null, offGrid = false } = {}) {
    // 걷기 칸 밖(집 문 앞 잔디 등)에 서 있으면 가장 가까운 걷기 칸에서 출발한다 (첫 걸음은 그 칸으로 곧장)
    const from = this.grid.canWalk(this.x, this.z) ? { x: this.x, z: this.z } : this.grid.nearest(this.x, this.z, 6) ?? { x: this.x, z: this.z };
    const snapped = this.walkableTarget(target);
    let path = this.grid.route(from, snapped);
    if (!path && offGrid && snapped === target && Number.isFinite(target?.x) && Number.isFinite(target?.z)) {
      const end = this.grid.nearest(target.x, target.z, OFF_GRID_END_R);
      const road = end && this.grid.route(from, end);
      const tail = road && this.grid.route(end, { x: target.x, z: target.z }, 40000, this.grid.approachBits);
      if (road && tail) path = [...road, ...tail.slice(1)];
    }
    if (path && !this.grid.canWalk(this.x, this.z)) {
      const approach = this.grid.route({ x: this.x, z: this.z }, from, 40000, this.grid.approachBits);
      path = approach ? [...approach, ...path.slice(1)] : null;
    }
    if (!path || path.length < 2) {
      if (path && path.length === 1) { this.arrived = why; return true; }
      this.lastStuck = { reason: 'no_path', at: Date.now(), dest: why }; // 길 없음: 관리자 '최근 실패'
      return false;
    }
    this.beginTrip(why, target);
    this.path = path; this.i = 1; this.destination = why; this.lookAt = look;
    this.hesitate = null; this.walked = 0; this.length = pathLength(path);
    this.chooseVehicle(drive, run);
    this.arrived = null; this.rest = Infinity;
    return true;
  }

  /**
   * 가게 · 집 안(걷기 지도 밖 방 좌표)에서 한 점으로 걷기: 방 안은 막힌 칸이 없어서 곧장 간다.
   * to: [x, z]. 실내가 아니면 false (섬 위 걸음은 walkTo 로)
   */
  walkInside([x, z]) {
    if (!this.indoors) return false;
    return this.straightTo(x, z, 'inside');
  }

  /**
   * 섬 위에서 걷기 칸 밖 몇 걸음 (집 문 앞처럼 걷기 지도에 없는 잔디): maxDistance 안에서만 곧장 걷는다.
   * to: [x, z]. 멀거나 실내면 false
   */
  walkNear([x, z], maxDistance = 6, { why = 'near', drive = false } = {}) {
    if (this.indoors || !(Math.hypot(x - this.x, z - this.z) <= maxDistance)) return false;
    if (this.straightTo(x, z, why, { drive })) return true;
    // An entrance can be close across a stream. Find a dry detour rather
    // than crossing the water, or claiming arrival at the nearest road cell.
    const path = this.grid.route({ x: this.x, z: this.z }, { x, z }, 40000, this.grid.approachBits);
    if (!path || path.length < 2) return false;
    this.beginTrip(why, { x, z });
    this.path = path; this.i = 1; this.destination = why; this.lookAt = null;
    this.hesitate = null; this.walked = 0; this.length = pathLength(path);
    this.driving = !!drive; this.running = false; this.speed = drive ? CAR_SPEED : PLAYER_WALK_SPEED;
    this.arrived = null; this.rest = Infinity;
    return true;
  }

  /**
   * 정해 준 점들을 차례로 걷는다 (함께 걷기: 유저가 지나간 자리를 그대로 밟음). 지금 자리에서 출발하므로 뒤돌아 가는 첫 걸음이 없다.
   * 섬 위면 각 구간이 마른 땅(approachBits)으로 이어져야 한다. 못 걸으면 false (지금 가던 길은 그대로)
   */
  walkPath(points, why, { run = false } = {}) {
    const path = [{ x: this.x, z: this.z }, ...points.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.z)).map((p) => ({ x: p.x, z: p.z }))];
    if (path.length < 2) return false;
    if (!this.indoors && path.some((p, k) => k > 0 && !this.grid.clear(path[k - 1], p, this.grid.approachBits))) return false;
    this.beginTrip(why, path.at(-1));
    this.path = path; this.i = 1; this.destination = why; this.lookAt = null;
    this.hesitate = null; this.walked = 0; this.length = pathLength(path);
    this.driving = false; this.running = !!run && !this.indoors; this.speed = this.running ? PLAYER_RUN_SPEED : PLAYER_WALK_SPEED;
    this.arrived = null; this.rest = Infinity;
    return true;
  }

  /**
   * 걷기 지도 밖 땅(농장섬 등)에서 동행이 부른 사람 곁으로 곧장 몇 걸음. 둘 다 지도 밖일 때만 (interaction.followStep).
   */
  straightOffGrid(x, z, why, { run = false } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || this.indoors || this.grid.canWalk(this.x, this.z)) return false;
    if (Math.hypot(x - this.x, z - this.z) < 0.05) { this.arrived = why; return true; }
    this.beginTrip(why, { x, z });
    this.path = [{ x: this.x, z: this.z }, { x, z }]; this.i = 1; this.destination = why; this.lookAt = null;
    this.hesitate = null; this.walked = 0; this.length = pathLength(this.path);
    this.driving = false; this.running = !!run; this.speed = run ? PLAYER_RUN_SPEED : PLAYER_WALK_SPEED;
    this.arrived = null; this.rest = Infinity;
    return true;
  }

  /** drive: 차를 탄 채로 곧장 (면허시험장 마당 안). 아니면 걷는다 */
  straightTo(x, z, why, { drive = false } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (!this.indoors && !this.grid.clear(this, { x, z }, this.grid.approachBits)) return false;
    if (Math.hypot(x - this.x, z - this.z) < 0.05) { this.arrived = why; return true; }
    this.beginTrip(why, { x, z });
    this.path = [{ x: this.x, z: this.z }, { x, z }]; this.i = 1; this.destination = why; this.lookAt = null;
    this.hesitate = null; this.walked = 0; this.length = pathLength(this.path);
    this.driving = !!drive; this.running = false; this.speed = drive ? CAR_SPEED : PLAYER_WALK_SPEED; // 가게 안 · 마지막 몇 걸음은 걷는다
    this.arrived = null; this.rest = Infinity;
    return true;
  }

  /**
   * 면허 시험 코스 한 바퀴 (2026-11-13): 정해 준 점들을 차를 탄 채 차례로 (중간에 내리지 않음 · 길 찾기 없음 — 시험장 마당 안).
   * stop 이 붙은 점(일시정지 · 신호)에서는 stopSecs 동안 차에 앉은 채로 선다. 끝나도 차에서 내리지 않는다 (합격 신고는 운전 중에).
   */
  driveCourse(points, why, { speed = COURSE_SPEED, stopSecs = COURSE_STOP_S } = {}) {
    if (this.indoors || !Array.isArray(points) || points.length < 2) return false;
    this.beginTrip(why, points.at(-1));
    this.path = [{ x: this.x, z: this.z }, ...points.map((p) => ({ x: p.x, z: p.z }))]; this.i = 1; this.destination = why; this.lookAt = null;
    this.courseStops = new Set(points.map((p, i) => (p.stop ? i + 1 : -1)).filter((i) => i > 0)); this.courseStopSecs = stopSecs;
    this.hesitate = null; this.walked = 0; this.length = pathLength(this.path);
    this.driving = true; this.keepCar = true; this.running = false; this.speed = speed;
    this.arrived = null; this.rest = Infinity;
    return true;
  }

  /** 가게 · 집 안 (방 좌표, 바닥 높이 0) */
  get indoors() { return /^(shop|space):/.test(this.place); }

  rand(a, b) { return a + (b - a) * this.rng(); }

  pickDestination() {
    const { grid, habits: h } = this;
    const r = this.rng();
    if (r < h.homeChance) return { ...(grid.offRoad(this.home) ?? this.home), why: 'home' };
    if (r < h.homeChance + h.nearChance) {
      for (let k = 0; k < 20; k++) {
        const a = this.rng() * Math.PI * 2, d = this.rand(3, h.nearRadius);
        const x = this.x + Math.cos(a) * d, z = this.z + Math.sin(a) * d;
        if (grid.canWalk(x, z) && !grid.isRoad(x, z)) return { x, z, why: 'near' }; // 쉴 곳은 차도가 아닌 곳
      }
    }
    // 명소: 지금 있는 곳은 빼고, 대개 가까운 쪽 절반에서 (멀리 있는 곳은 가끔)
    const spots = grid.spots.filter((s) => Math.hypot(s.x - this.x, s.z - this.z) > 8);
    if (!spots.length) return { ...this.home, why: 'home' };
    spots.sort((a, b) => Math.hypot(a.x - this.x, a.z - this.z) - Math.hypot(b.x - this.x, b.z - this.z));
    const pool = this.rng() < h.nearbySpotBias ? spots.slice(0, Math.max(1, Math.ceil(spots.length / 2))) : spots;
    const s = pool[Math.floor(this.rng() * pool.length)];
    return { x: s.x, z: s.z, why: s.id, look: Number.isFinite(s.lx) ? { x: s.lx, z: s.lz } : null };
  }

  startWalk() {
    for (let k = 0; k < 5; k++) {
      const to = this.pickDestination();
      // 칸 가운데 그대로면 줄 맞춰 걷는 것처럼 보여서 도착점을 칸 안에서 조금 흔든다
      const jittered = { x: to.x + this.rand(-0.35, 0.35), z: to.z + this.rand(-0.35, 0.35) };
      const raw = this.grid.canWalk(jittered.x, jittered.z) ? jittered : to;
      const end = this.grid.offRoad(raw, CURB_RADIUS) ?? raw; // 명소 앞이 차도면 가까운 인도 · 광장에 선다 (차도에서 머물지 않게)
      const path = this.grid.route({ x: this.x, z: this.z }, end);
      if (path && path.length > 1) {
        this.beginTrip(to.why, end);
        this.path = path; this.i = 1; this.destination = to.why; this.lookAt = to.look ?? null;
        this.walked = 0; this.length = pathLength(path);
        // 유저처럼: 지도 자동 걷기(늘 같은 빠르기) · 가끔 Shift 달리기 · 멀면 가끔 연습차
        this.chooseVehicle(null, null);
        this.hesitate = !this.driving && this.rng() < this.habits.hesitateChance
          ? { at: this.rand(0.2, 0.8), for: this.rand(1, 4), done: false } : null;
        return true;
      }
    }
    return false;
  }

  step(dt) {
    this.clock += dt;
    if (this.externalDrive) return this.externalDrive(dt);
    const car = this.carrier?.();
    if (car) { // 지하철 안: 열차 칸 가운데에 서서 같이 간다 (서버는 타는 동안 이동 판정을 하지 않음)
      this.x = car.x; this.z = car.z; this.yaw = car.yaw;
      return { x: +car.x.toFixed(2), y: +(car.h + 0.3).toFixed(2), z: +car.z.toFixed(2), yaw: +car.yaw.toFixed(2), a: 'idle', pl: 'train' };
    }
    const x0 = this.x, z0 = this.z;
    const drove = this.driving;
    const moving = this.path && !this.pausing ? (this.running ? 'run' : 'walk') : null;
    if (this.path) this.walkStep(dt);
    else this.restStep(dt);
    // 도착한 바로 그 틱도 움직였으면 걷는 동작으로 (서 있는 자세로 미끄러지지 않게)
    const moved = Math.hypot(this.x - x0, this.z - z0) > 1e-6;
    // 앞이 막혀 양보 중이면 제자리 걸음 대신 서 있는 동작
    const a = drove && this.driving ? 'sit' : this.path && !this.pausing && !this.yielding ? (this.running ? 'run' : 'walk') : moved && moving ? moving : (this.anim || 'idle');
    const pose = { x: +this.x.toFixed(2), y: this.indoors ? 0 : this.grid.heightAt(this.x, this.z), z: +this.z.toFixed(2), yaw: +this.yaw.toFixed(2), a };
    // 차를 타고 가는 동안: 브라우저처럼 move.car { x, z, h, d:true } (운전자는 차 자리에 앉음)
    if (drove && this.driving) pose.car = { x: pose.x, z: pose.z, h: pose.yaw, d: true };
    else { pose.car = null; this.carOff = false; } // 이동 묶음에서 하차 틱이 합쳐져도 다음 자세로 하차를 복구한다.
    return pose;
  }

  restStep(dt) {
    this.rest -= dt;
    // 겹쳐 서 있으면 한 걸음 비켜 선다 (이웃 목록을 새로 본 틱에만)
    const before = this.bodyCheckIn;
    this.neighbours(dt);
    if (this.bodyCheckIn > before) {
      this.separate();
      // 그냥 쉬는 중(다른 일이 붙잡지 않음)인데 차도 위면 가까운 인도로 비켜 선다 (작업지시 1번: 차도에서 대기 금지)
      if (!this.indoors && !this.anim && this.isIdle() && Number.isFinite(this.rest) && this.rest > 1 && this.grid.isRoad(this.x, this.z)) {
        const off = this.grid.offRoad({ x: this.x, z: this.z }, CURB_RADIUS);
        const route = off ? this.grid.route({ x: this.x, z: this.z }, off) : null;
        if (route && route.length > 1) {
          const rest = this.rest;
          this.beginTrip('curb', off);
          this.path = route; this.i = 1; this.destination = 'curb'; this.lookAt = null; this.walked = 0; this.length = pathLength(route);
          this.driving = false; this.running = false; this.speed = PLAYER_WALK_SPEED; this.arrived = null; this.rest = Infinity;
          this.curbRest = rest; this.offRoadMoves = (this.offRoadMoves ?? 0) + 1;
        } else if (this.rest > ROAD_REST_MAX_S) {
          this.rest = ROAD_REST_MAX_S; // 근처에 인도가 없음: 차도 위에서 오래 서 있지 않고 곧 다른 곳으로
          this.roadRestCuts = (this.roadRestCuts ?? 0) + 1;
        }
      }
    }
    // 14단계: 서서 아무 이유 없이 고개를 휙휙 돌리지 않는다. 구경은 도착할 때 볼거리를 향해 서서 머무는 것으로만
    if (this.rest <= 0 && this.autopilot) {
      if (!this.startWalk()) this.rest = this.rand(5, 15);
    }
  }

  walkStep(dt) {
    if (this.pausing > 0) { this.pausing -= dt; if (this.pausing <= 0) this.pausing = 0; return; }
    if (this.hesitate && !this.hesitate.done && this.walked >= this.length * this.hesitate.at) {
      this.hesitate.done = true; this.pausing = this.hesitate.for; this.yaw += this.rand(-0.8, 0.8); return;
    }
    if (this.blockStep(dt)) return;
    this.nearEndStep();
    let move = this.speed * dt;
    while (move > 0 && this.path) {
      const t = this.path[this.i], dx = t.x - this.x, dz = t.z - this.z, d = Math.hypot(dx, dz);
      if (d > 1e-6) this.yaw = Math.atan2(dx, dz);
      if (d <= move) {
        this.x = t.x; this.z = t.z; move -= d; this.walked += d;
        if (this.keepCar && this.courseStops?.has(this.i) && this.i + 1 < this.path.length) { // 일시정지 · 신호: 차에 앉은 채 잠깐 섬
          this.courseStops.delete(this.i); this.i++; this.pausing = this.courseStopSecs; break;
        }
        if (++this.i >= this.path.length) {
          this.arrived = this.destination;
          this.endTrip();
          if (this.destination === 'curb' && this.curbRest) { // 차도에서 인도로 비켜 섬: 하던 쉬기를 이어서
            this.path = null; this.destination = null; this.running = false; this.rest = this.curbRest; this.curbRest = null; this.lookAt = null;
            break;
          }
          this.path = null; this.destination = null; this.running = false;
          if (this.keepCar) { this.keepCar = false; this.courseStops = null; this.rest = Infinity; break; } // 코스 끝: 차에 앉은 채 (합격 신고 뒤 내림)
          if (this.driving) { this.driving = false; this.carOff = true; }
          if (this.lookAt) {
            // 명소 앞: 건물 쪽을 보고 좀 오래 (구경 · 콘텐츠 앞에 선 유저처럼)
            this.yaw = Math.atan2(this.lookAt.x - this.x, this.lookAt.z - this.z);
            this.rest = this.rand(this.habits.spotRestMin, this.habits.spotRestMax);
            this.lookIn = this.rand(8, 20);
          } else {
            this.rest = this.rand(this.habits.restMin, this.habits.restMax);
            this.lookIn = this.rand(2, 8);
          }
          this.lookAt = null;
        }
      } else {
        this.x += dx / d * move; this.z += dz / d * move; this.walked += move; move = 0;
      }
    }
  }
}

/**
 * 앞이 막혔나 보고 양보 · 비켜 걷기 · 막힘 · 포기를 정한다. 이번 틱에 움직이지 말아야 하면 true.
 * 막힌 시간은 막힌 틱에 늘고, 풀린 틱에 같은 만큼 줄어 0 이 되면 막힘이 풀린 것으로 본다.
 */
Wanderer.prototype.blockStep = function blockStep(dt) {
  this.yielding = false;
  if (!this.path || this.indoors) return false;
  this.neighbours(dt);
  if (!this.avoidBodies) { this.blockedFor = 0; return false; } // 겹쳐도 됨: 앞에 누가 있어도 그대로 지나간다
  const t = this.path[this.i];
  const dx = t.x - this.x, dz = t.z - this.z, d = Math.hypot(dx, dz);
  if (d < 1e-6) return false;
  const dirX = dx / d, dirZ = dz / d;
  const ahead = this.blockersAhead(dirX, dirZ, this.driving ? CAR_BLOCK_M : BLOCK_M);
  // 앞을 막은 게 모두 멈춰 선 에이전트(서로 양보 중 · 목적지에 서 있음)이고 비켜 걷기로도 안 풀렸으면 지나간다 — 게임 안에 몸 충돌은 없다
  const passable = ahead.length > 0 && this.blockedFor >= PASS_STILL_AGENT_S && ahead.every((b) => this.stillAgent(b));
  if (passable) return false; // 막힌 시간은 그대로 (지나가는 동안 반 속도로 끊기지 않게) · 지나가면 아래에서 줄어든다
  if (!ahead.length) {
    if (this.blockedFor > 0) {
      this.blockedFor = Math.max(0, this.blockedFor - dt);
      if (this.blockedFor === 0) { this.stuck = null; this.sidesteps = 0; }
    }
    return false;
  }
  this.blockedFor += dt;
  if (this.blockedFor >= GIVE_UP_S) { this.giveUp('blocked'); return true; }
  if (this.blockedFor >= STUCK_S) this.markStuck('blocked');
  // 양보: 잠깐 서서 기다렸다가 (기다릴수록 길게) 오른쪽으로 비켜 걷는다. 비켜 걷기는 한 막힘에 3번까지
  if (this.sidesteps < 3 && this.blockedFor >= YIELD_S * (1 + this.sidesteps) && this.sidestep(dirX, dirZ)) {
    this.sidesteps += 1;
    return false;
  }
  this.yielding = true;
  return true;
};

export function pathLength(p) {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
  return l;
}

/** 자리 비움 💤 · 친구 수락 버릇 (성격 talk 0~100) */
export function idleHabits(card) {
  const t = Math.max(0, Math.min(100, Number(card.talk) || 50)) / 100;
  return {
    awayEveryMin: 20 + t * 40,      // 분: 이만큼~2배 사이마다 한 번 자리 비움 (수다쟁이는 덜 자주)
    awayForMin: [3, 8 + (1 - t) * 17], // 분: 자리 비움 길이 (과묵할수록 길게)
    acceptDelayMin: [0.5 + (1 - t) * 4.5, 3 + (1 - t) * 37], // 분: 친구 신청 수락까지 (수다쟁이 0.5~3 · 과묵 5~40)
  };
}
