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
// 유저는 늘 Shift 로 달린다. 걷는 건 목적지 코앞뿐 · 차는 목적지 좀 전에 세우고 내려서 간다 (가게 · 좌판 안으로 차가 들어가지 않게)
export const WALK_LAST_M = 3;
export const PARK_BEFORE_M = 9;
export const STATION_REACH = 14; // 역 출구에서 걷기 칸까지 이 안이어야 그 역을 쓴다

const SQRT2 = Math.SQRT2;

export class WalkGrid {
  constructor(data) {
    this.nx = data.nx; this.nz = data.nz; this.hx = data.hx; this.hz = data.hz;
    this.bits = Buffer.from(data.bits, 'base64');
    this.heights = data.heights || {};
    this.spots = data.spots || [];
    this.markets = data.markets || [];     // 장보기 (노량진 수산시장 문 앞)
    this.fishSpots = data.fishSpots || []; // 낚시 자리 (물가 · 물 쪽 방향 dx, dz)
    this.cellList = [];
    for (let i = 0; i < this.nx * this.nz; i++) if (this.okIndex(i)) this.cellList.push(i);
    // 지하철 역 (tramstops.json · 승강장 x,z · 출구 exit): 출구에서 걷기 칸이 가까운 역만 (멀면 그 역은 안 씀 — 광장 안 역 등)
    this.stations = (data.stations || []).map((s) => {
      const c = this.nearest(s.exit.x, s.exit.z, 16), d = Math.hypot(c.x - s.exit.x, c.z - s.exit.z);
      return d <= STATION_REACH ? { ...s, exit: { x: c.x, z: c.z } } : null;
    }).filter(Boolean);
  }

  /** walkgrid.json 을 읽는다. 옆에 tramstops.json 이 있으면 지하철 역도 같이 */
  static load(file) {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    const stops = join(dirname(file), 'tramstops.json');
    if (!data.stations && existsSync(stops)) data.stations = JSON.parse(readFileSync(stops, 'utf8')).stations;
    return new WalkGrid(data);
  }

  okIndex(i) { return i >= 0 && i < this.nx * this.nz && (this.bits[i >> 3] & (1 << (i & 7))) !== 0; }
  index(x, z) {
    const tx = Math.floor(x + this.hx), tz = Math.floor(z + this.hz);
    return tx < 0 || tz < 0 || tx >= this.nx || tz >= this.nz ? -1 : tz * this.nx + tx;
  }
  center(i) { return { x: (i % this.nx) - this.hx + 0.5, z: Math.floor(i / this.nx) - this.hz + 0.5 }; }
  canWalk(x, z) { return this.okIndex(this.index(x, z)); }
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
  clear(a, b) {
    let tx = Math.floor(a.x + this.hx), tz = Math.floor(a.z + this.hz);
    const ex = Math.floor(b.x + this.hx), ez = Math.floor(b.z + this.hz);
    const ok = (x, z) => x >= 0 && z >= 0 && x < this.nx && z < this.nz && this.okIndex(z * this.nx + x);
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
  route(from, to, maxNodes = 40000) {
    const s = this.index(from.x, from.z), g = this.index(to.x, to.z);
    if (!this.okIndex(s) || !this.okIndex(g)) return null;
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
        if (!this.okIndex(j)) continue;
        if (dx && dz && (!this.okIndex(cz * nx + x) || !this.okIndex(z * nx + cx))) continue;
        const nc = cc + (dx && dz ? SQRT2 : 1);
        if (nc < (cost.get(j) ?? Infinity)) { cost.set(j, nc); prev.set(j, c); open.push(j, nc + h(j)); }
      }
    }
    if (!cost.has(g)) return null;
    const cells = [];
    for (let c = g; c !== undefined; c = prev.get(c)) cells.push(c);
    cells.reverse();
    return this.smooth([from, ...cells.slice(1, -1).map((i) => this.center(i)), to]);
  }

  /** 곧게 보이는 곳은 건너뛰어 꺾이는 점만 남김 (칸 계단 모양 지그재그를 없앰) */
  smooth(points) {
    const out = [points[0]];
    let i = 0;
    while (i < points.length - 1) {
      let j = points.length - 1;
      while (j > i + 1 && !this.clear(points[i], points[j])) j--;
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

/**
 * 사람처럼 돌아다니는 자세 계산기.
 * step(dt) → { x, y, z, yaw, a: 'walk' | 'idle' }
 * rng: 0~1 난수 함수 (테스트에서 고정값을 넣는다)
 */
export class Wanderer {
  constructor(grid, card, { rng = Math.random } = {}) {
    this.grid = grid; this.rng = rng;
    this.habits = walkHabits(card);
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
  }

  /** 걷기 · 차 중 고르기 (길이 · 버릇). drive: true 면 꼭 차, false 면 꼭 걷기 */
  chooseVehicle(drive, run = null) {
    this.driving = drive === true || (drive == null && this.length >= CAR_MIN_PATH && this.rng() < this.habits.carChance);
    this.running = !this.driving && run !== false; // 유저처럼 늘 달린다 (run:false 는 시험용)
    this.speed = this.driving ? CAR_SPEED : this.running ? PLAYER_RUN_SPEED : PLAYER_WALK_SPEED;
  }

  /** 목적지가 가까워지면: 차에서 내려 달리고, 코앞에서는 걷는다 */
  nearEndStep() {
    const left = this.length - this.walked;
    if (this.driving && left <= PARK_BEFORE_M) { this.driving = false; this.running = true; this.speed = PLAYER_RUN_SPEED; this.carOff = true; }
    if (!this.driving && this.running && left <= WALK_LAST_M) { this.running = false; this.speed = PLAYER_WALK_SPEED; }
  }

  /** 걷기 지도 밖(농장섬 등)으로 옮겨 감: 자리를 그대로 쓰고, why 가 있으면 runner 가 순간이동을 알린다 */
  teleportRaw(x, z, why = null) {
    this.x = x; this.z = z; this.path = null; this.destination = null; this.driving = false;
    if (why) this.pendingWarp = why;
    this.rest = Infinity; this.lookIn = this.rand(2, 6);
  }

  /** 지하철로 옮겨 감: 그 자리에 바로 서고, runner 가 서버에 순간이동을 알린다 */
  teleport(target, why = 'subway') {
    const c = this.grid.nearest(target.x, target.z);
    this.x = c.x; this.z = c.z; this.path = null; this.destination = null; this.driving = false;
    this.pendingWarp = why; this.rest = this.rand(2, 5); this.lookIn = this.rand(2, 6);
  }

  /** 정해 준 곳으로 걷기 (유저가 지도에서 찍은 것처럼). 길이 없으면 false */
  walkTo(target, { why = 'goto', look = null, run = null, drive = null } = {}) {
    // 걷기 칸 밖(집 문 앞 잔디 등)에 서 있으면 가장 가까운 걷기 칸에서 출발한다 (첫 걸음은 그 칸으로 곧장)
    const from = this.grid.canWalk(this.x, this.z) ? { x: this.x, z: this.z } : this.grid.nearest(this.x, this.z, 6) ?? { x: this.x, z: this.z };
    const path = this.grid.route(from, target);
    if (!path || path.length < 2) {
      if (path && path.length === 1) { this.arrived = why; return true; }
      return false;
    }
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
  walkNear([x, z], maxDistance = 6) {
    if (this.indoors || !(Math.hypot(x - this.x, z - this.z) <= maxDistance)) return false;
    return this.straightTo(x, z, 'near');
  }

  straightTo(x, z, why) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (Math.hypot(x - this.x, z - this.z) < 0.05) { this.arrived = why; return true; }
    this.path = [{ x: this.x, z: this.z }, { x, z }]; this.i = 1; this.destination = why; this.lookAt = null;
    this.hesitate = null; this.walked = 0; this.length = pathLength(this.path);
    this.driving = false; this.running = false; this.speed = PLAYER_WALK_SPEED; // 가게 안 · 마지막 몇 걸음은 걷는다
    this.arrived = null; this.rest = Infinity;
    return true;
  }

  /** 가게 · 집 안 (방 좌표, 바닥 높이 0) */
  get indoors() { return /^(shop|space):/.test(this.place); }

  rand(a, b) { return a + (b - a) * this.rng(); }

  pickDestination() {
    const { grid, habits: h } = this;
    const r = this.rng();
    if (r < h.homeChance) return { ...this.home, why: 'home' };
    if (r < h.homeChance + h.nearChance) {
      for (let k = 0; k < 20; k++) {
        const a = this.rng() * Math.PI * 2, d = this.rand(3, h.nearRadius);
        const x = this.x + Math.cos(a) * d, z = this.z + Math.sin(a) * d;
        if (grid.canWalk(x, z)) return { x, z, why: 'near' };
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
      const end = this.grid.canWalk(jittered.x, jittered.z) ? jittered : to;
      const path = this.grid.route({ x: this.x, z: this.z }, end);
      if (path && path.length > 1) {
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
    const x0 = this.x, z0 = this.z;
    const drove = this.driving;
    const moving = this.path && !this.pausing ? (this.running ? 'run' : 'walk') : null;
    if (this.path) this.walkStep(dt);
    else this.restStep(dt);
    // 도착한 바로 그 틱도 움직였으면 걷는 동작으로 (서 있는 자세로 미끄러지지 않게)
    const moved = Math.hypot(this.x - x0, this.z - z0) > 1e-6;
    const a = drove && this.driving ? 'sit' : this.path && !this.pausing ? (this.running ? 'run' : 'walk') : moved && moving ? moving : (this.anim || 'idle');
    const pose = { x: +this.x.toFixed(2), y: this.indoors ? 0 : this.grid.heightAt(this.x, this.z), z: +this.z.toFixed(2), yaw: +this.yaw.toFixed(2), a };
    // 차를 타고 가는 동안: 브라우저처럼 move.car { x, z, h, d:true } (운전자는 차 자리에 앉음)
    if (drove && this.driving) pose.car = { x: pose.x, z: pose.z, h: pose.yaw, d: true };
    else if (this.carOff) { pose.car = null; this.carOff = false; } // 내렸다: 서버가 car 칸이 있을 때만 갱신하므로 한 번 null 을 보낸다
    return pose;
  }

  restStep(dt) {
    this.rest -= dt;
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
    this.nearEndStep();
    let move = this.speed * dt;
    while (move > 0 && this.path) {
      const t = this.path[this.i], dx = t.x - this.x, dz = t.z - this.z, d = Math.hypot(dx, dz);
      if (d > 1e-6) this.yaw = Math.atan2(dx, dz);
      if (d <= move) {
        this.x = t.x; this.z = t.z; move -= d; this.walked += d;
        if (++this.i >= this.path.length) {
          this.arrived = this.destination;
          this.path = null; this.destination = null; this.running = false;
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
