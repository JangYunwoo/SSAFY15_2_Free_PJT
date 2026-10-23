// ============================================================
//  2호선 트램 (지하철 2호선 본선 순환선을 땅 위 트램으로) — 경로·높이·정류장은 교통 계획(map.transport, tramPlan.js) 그대로
//  - 선로는 예전 초록 순환열차처럼: 크림색 바닥 + 침목 + 초록 레일 두 줄 · 도로·길을 만나면 고가로 넘어감 (나무 기둥, 도로 위엔 안 세움)
//  - 한강 트램 다리(당산철교·잠실철교): 같은 선로 + 교각 (한강 다리와 같은 규칙)
//  - 정류장: 궤도 옆 승강장 · 열차를 타면 실제로 경로를 따라 달려감 (원래 서울섬 초록 열차)
//  - 레이스 중에는 땅 높이로 코스에 들어가기 전에 멈춤 (world.raceCourse · 고가로 넘어가는 곳은 상관없음)
// ============================================================
import * as THREE from 'three';
import { box } from './world.js';
import { toonMat, basic } from './toon.js';
import { signTexture } from './textures.js';
import { STATIONS } from './subwayStations.js';
import { railSupports } from './railPlan.js';
import { TRAM_STEP as STEP, STAIR_RUN, tramHeldByRace } from './tramPlan.js';
import { bridgePierRows } from './bridgePiers.js';
import { WORLD_SCALE } from './mapConst.js';

const GREEN = '#3cb44a', BED = '#fff4dc', SLEEPER = '#c99468', WOOD_DK = '#c99468';
const RAIL_FENCE_H = 0.6; // 이보다 높은 고가 구간에 난간
const CAR_GAP = 3.1;       // 열차 칸 사이
const TRAM_V = 11 * WORLD_SCALE;    // 달리는 속도
const COURSE_R = 2.5, LOOK = 8, AT_GRADE = 0.35; // 레이스 코스에서 이 안이면 코스 위 · 이만큼(칸) 앞을 보고 멈춤 · 이보다 낮으면 땅 높이

// ---------- 열차 (원래 서울섬 초록 열차) ----------
function makeCar(front) {
  const g = new THREE.Group();
  box(1.5, 1.2, 2.8, GREEN, 0, 0.85, 0, g);
  const win = basic({ color: '#ffffff' });
  const w = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.36, 2.2), win); w.position.set(0, 1.0, 0); g.add(w);
  box(1.3, 0.14, 2.6, '#ffffff', 0, 1.52, 0, g);
  for (const sx of [-0.55, 0.55]) for (const sz of [-0.9, 0.9]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12), toonMat('#4a4a4a'));
    wh.rotation.z = Math.PI / 2; wh.position.set(sx, 0.25, sz); g.add(wh);
  }
  if (front) {
    for (const sx of [-0.32, 0.32]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), toonMat('#2b3a2b')); e.position.set(sx, 1.0, 1.42); g.add(e); }
    for (const sx of [-0.5, 0.5]) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), basic({ color: '#ff8fa3', transparent: true, opacity: 0.7 })); c.position.set(sx, 0.82, 1.41); c.scale.set(1, 0.6, 0.4); g.add(c); }
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), basic({ color: '#fff1c8' })); lamp.position.set(0, 0.5, 1.42); g.add(lamp);
  }
  g.userData.win = win;
  return g;
}

// 레이스 코스 위 칸 (코스가 바뀔 때만 다시 셈)
function courseCells(course) {
  const cells = new Set();
  for (const p of course.points) for (let dz = -COURSE_R; dz <= COURSE_R; dz += 1) for (let dx = -COURSE_R; dx <= COURSE_R; dx += 1) cells.add(`${Math.floor(p.x + dx)},${Math.floor(p.z + dz)}`);
  return cells;
}

export class Railway {
  constructor(world, samples, stationIdx) {
    this.world = world;
    this.s = samples;             // 경로 중심선 [{ x, z, h, tx, tz, kind }]
    this.n = samples.length;
    this.len = this.n * STEP;
    this.stationIdx = stationIdx; // id → 샘플 번호
    this.cars = [0, 1, 2].map((i) => { const c = makeCar(i === 0); world.scene.add(c); return c; });
    this.head = 0; this.dir = 1;  // 맨 앞 칸 위치(거리)와 달리는 방향
    this.ride = null;
    this.held = false;            // 레이스 때문에 멈춤
  }
  wrap(d) { return ((d % this.len) + this.len) % this.len; }
  // 거리 d 의 선로 위 자리
  at(d) {
    const f = this.wrap(d) / STEP, i = Math.floor(f) % this.n, j = (i + 1) % this.n, u = f - Math.floor(f);
    const a = this.s[i], b = this.s[j];
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, h: a.h + (b.h - a.h) * u, tx: a.tx, tz: a.tz };
  }
  stationDist(id) { return this.stationIdx[id] * STEP; }
  route(fromId, toId) {
    const a = this.stationDist(fromId), b = this.stationDist(toId);
    const fwd = this.wrap(b - a), back = this.len - fwd;
    return fwd <= back ? { dir: 1, dist: fwd } : { dir: -1, dist: back };
  }
  rideSeconds(fromId, toId) { return Math.round(5 + Math.max(5, this.route(fromId, toId).dist / TRAM_V)); }

  placeTrain() {
    for (let i = 0; i < 3; i++) {
      const d = this.head - i * CAR_GAP * this.dir, p = this.at(d), q = this.at(d + 0.6 * this.dir);
      const c = this.cars[i];
      c.position.set(p.x, p.h + 0.04, p.z);
      c.rotation.set(0, Math.atan2(q.x - p.x, q.z - p.z), 0);
      c.rotateX(-Math.atan2(q.h - p.h, 0.6));
    }
  }
  setNight(on) { for (const c of this.cars) c.userData.win.color.set(on ? '#ffe7a8' : '#ffffff'); }

  // 레이스 중: 지금 코스 밖인데 LOOK 칸 앞이 땅 높이로 코스 위면 멈춤 (코스 위에 있으면 빠져나가게 그대로 감 · 고가로 넘는 곳은 상관없음 · tramPlan.tramHeldByRace)
  blockedByRace(step) {
    const course = this.world.raceCourse?.();
    if (!course) { this.cells = null; this.cellsOf = null; return false; }
    if (this.cellsOf !== course) { this.cells = courseCells(course); this.cellsOf = course; }
    return tramHeldByRace((d) => this.at(d), this.head, this.dir, 2 * CAR_GAP, (x, z, h) => h < AT_GRADE && this.cells.has(`${Math.floor(x)},${Math.floor(z)}`), step, LOOK);
  }
  // 평소: 경로를 천천히 빙글빙글
  update(dt) {
    if (!this.ride) { const step = dt * 5; this.held = this.blockedByRace(step); if (!this.held) this.head = this.wrap(this.head + step * this.dir); }
    this.placeTrain();
  }

  // ---------- 타기: 들어옴 → 탑승 → 달림 → 내림 ----------
  startRide(fromId, toId, player) {
    const { dir, dist } = this.route(fromId, toId);
    const s0 = this.stationDist(fromId) + CAR_GAP * dir; // 가운데 칸이 승강장 앞에 서게
    this.dir = dir;
    this.ride = { phase: 'arrive', t: 0, dir, s0, s1: s0 + dist * dir, dur: Math.max(5, dist / TRAM_V), to: toId, bx: player.x, bz: player.z };
    this.head = s0 - 24 * dir;
  }
  midCar() { return this.at(this.head - CAR_GAP * this.dir); }
  // 매 프레임: { x, z, y, yaw, walking, done, phase, heading } (플레이어 자리)
  updateRide(dt) {
    const r = this.ride, easeIO = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2), easeOut = (u) => 1 - (1 - u) * (1 - u);
    r.t += dt;
    const out = { walking: false, done: false, phase: r.phase };
    const exitOf = (id) => this.world.stations.find((s) => s.id === id).exit;
    if (r.phase === 'arrive') {
      const u = Math.min(1, r.t / 2.4);
      this.head = r.s0 - 24 * r.dir * (1 - easeOut(u));
      Object.assign(out, { x: r.bx, z: r.bz, y: 0 });
      if (u >= 1) { r.phase = 'board'; r.t = 0; out.event = 'boarding'; }
    } else if (r.phase === 'board') {
      const u = Math.min(1, r.t / 1.0), p = this.midCar();
      Object.assign(out, { x: r.bx + (p.x - r.bx) * u, z: r.bz + (p.z - r.bz) * u, y: p.h * u + 0.3 * u, yaw: Math.atan2(p.x - r.bx, p.z - r.bz), walking: true });
      if (u >= 1) { r.phase = 'ride'; r.t = 0; }
    } else if (r.phase === 'ride') {
      const u = Math.min(1, r.t / r.dur);
      this.head = r.s0 + (r.s1 - r.s0) * easeIO(u);
      const p = this.midCar(), q = this.at(this.head - CAR_GAP * r.dir + r.dir);
      Object.assign(out, { x: p.x, z: p.z, y: p.h + 0.3, yaw: Math.atan2(q.x - p.x, q.z - p.z), heading: [q.x - p.x, q.z - p.z] });
      if (u >= 1) { r.phase = 'alight'; r.t = 0; const m = this.midCar(); r.bx = m.x; r.bz = m.z; r.by = m.h; out.event = 'arrived'; }
    } else if (r.phase === 'alight') {
      const u = Math.min(1, r.t / 1.0), [ex, ez] = exitOf(r.to);
      Object.assign(out, { x: r.bx + (ex - r.bx) * u, z: r.bz + (ez - r.bz) * u, y: (r.by + 0.3) * (1 - u), yaw: Math.atan2(ex - r.bx, ez - r.bz), walking: true });
      if (u >= 1) { this.ride = null; out.done = true; }
    }
    return out;
  }
}

export function buildRailway(world) {
  const m = world.map, plan = m.transport;
  const samples = plan.railSamples;
  if (!samples.length) return null;
  const tileOf = (x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) ? m.i(tx, tz) : -1; };
  buildTrackMeshes(world, samples);
  // 선로 자리는 나무·꽃·소품을 비움 (고가 밑 포함)
  world.trackClear = samples.filter((_, i) => i % 4 === 0).map((s) => ({ x: s.x, z: s.z, r: 1.9 }));
  world.trackCells = new Set();
  for (const s of samples) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const k = tileOf(s.x + dx * 0.9, s.z + dz * 0.9); if (k >= 0) world.trackCells.add(k); }
  const stationIdx = {};
  for (const st of world.stations) { stationIdx[st.id] = st.sample; buildStop(world, st, samples[st.sample]); }
  const rail = new Railway(world, samples, stationIdx);
  rail.head = stationIdx[STATIONS[0].id] * STEP;
  rail.placeTrain();
  return rail;
}

// 예전 초록 순환열차 선로 (main 브랜치 그대로): 크림색 바닥(고가 구간은 두께가 있는 상판) + 침목 + 초록 레일 두 줄 + 나무 기둥 · 한강 위는 한강 다리 교각 규칙
function buildTrackMeshes(world, S) {
  const N = S.length, scene = world.scene;
  // 자갈 바닥 (고가 구간은 두께가 있는 다리 상판)
  const pos = [], idx = [], nor = [];
  const W = 1.1;
  for (let i = 0; i <= N; i++) {
    const s = S[i % N], nx = -s.tz, nz = s.tx, top = s.h + 0.04, bot = s.h > 0.3 ? s.h - 0.32 : s.h - 0.02;
    pos.push(s.x + nx * W, top, s.z + nz * W, s.x - nx * W, top, s.z - nz * W, s.x + nx * W, bot, s.z + nz * W, s.x - nx * W, bot, s.z - nz * W);
    nor.push(0, 1, 0, 0, 1, 0, nx, 0, nz, -nx, 0, -nz);
    if (i) {
      const o = (i - 1) * 4, p = i * 4;
      idx.push(o, p, o + 1, o + 1, p, p + 1);            // 윗면
      idx.push(o + 2, p + 2, o, o, p + 2, p);            // 옆면 (+n)
      idx.push(o + 1, p + 1, o + 3, o + 3, p + 1, p + 3); // 옆면 (-n)
    }
  }
  const bed = new THREE.BufferGeometry();
  bed.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bed.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  bed.setIndex(idx);
  const bedMesh = new THREE.Mesh(bed, toonMat({ color: BED, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  scene.add(bedMesh);
  // 침목
  const step = 2, count = Math.floor(N / step);
  const slp = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.08, 0.26), toonMat(SLEEPER), count);
  const dm = new THREE.Object3D();
  for (let c = 0; c < count; c++) {
    const s = S[c * step];
    dm.position.set(s.x, s.h + 0.1, s.z); dm.rotation.set(0, Math.atan2(s.tx, s.tz), 0); dm.updateMatrix();
    slp.setMatrixAt(c, dm.matrix);
  }
  slp.frustumCulled = false; scene.add(slp);
  // 초록 레일 두 줄
  for (const off of [-0.5, 0.5]) {
    const pts = S.map((s) => new THREE.Vector3(s.x - s.tz * off, s.h + 0.2, s.z + s.tx * off));
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), N, 0.07, 5, true);
    const rm = new THREE.Mesh(tube, toonMat(GREEN)); rm.frustumCulled = false; scene.add(rm);
  }
  // 고가 난간: 높이 RAIL_FENCE_H 넘는 구간 양옆에 낮은 나무 난간 (도로를 넘는 고가가 둑이 아니라 다리로 보이게)
  const fence = [], fidx = [];
  for (const side of [-1, 1]) {
    let prev = -1;
    for (let i = 0; i <= N; i++) {
      const s = S[i % N];
      if (s.h <= RAIL_FENCE_H) { prev = -1; continue; }
      const nx = -s.tz * side * 1.06, nz = s.tx * side * 1.06, v = fence.length / 3;
      fence.push(s.x + nx, s.h + 0.04, s.z + nz, s.x + nx, s.h + 0.34, s.z + nz);
      if (prev >= 0) fidx.push(prev, v, prev + 1, prev + 1, v, v + 1);
      prev = v;
    }
  }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fence, 3)); fg.setIndex(fidx); fg.computeVertexNormals();
  const fenceMesh = new THREE.Mesh(fg, toonMat({ color: '#e9b98f', side: THREE.DoubleSide })); fenceMesh.frustumCulled = false; scene.add(fenceMesh);
  // 고가 기둥 (원래 서울섬 다리처럼 둥근 나무 기둥) · 도로·강변도로 위(over)에는 세우지 않음 → 입체교차는 길 양옆에만 교각
  //  한강 물 위(han)는 한강 다리 교각과 같은 규칙·모양: 굵은 기둥 하나 + 물에 닿는 받침 + 선로 폭 머리 보 (bridgePiers.js)
  const { pillars, colliders } = railSupports(S, bridgePierRows(world.map)); // 한강 다리 교각 줄과 같은 z
  const pillarMat = toonMat(WOOD_DK), capMat = toonMat(BED);
  for (const p of pillars) {
    const hgt = p.h + 1.2;
    if (p.han) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, hgt, 14), pillarMat);
      col.position.set(p.x, p.h - 0.3 - hgt / 2 + 0.3, p.z); scene.add(col);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r + 0.08, 0.5, 14), capMat);
      base.position.set(p.x, -0.2, p.z); scene.add(base);
      const s = S[p.i], cap = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 0.8), capMat);
      cap.position.set(p.x, p.h - 0.36 - 0.15, p.z); cap.rotation.y = Math.atan2(s.tx, s.tz); scene.add(cap); // 선로에 가로로
      world.bridgePiers?.push({ x: p.x, z: p.z, r: p.r });
      continue;
    }
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, hgt, 10), pillarMat);
    mesh.position.set(p.x, p.h - 0.3 - hgt / 2 + 0.3, p.z); scene.add(mesh);
    world.bridgePiers?.push({ x: p.x, z: p.z, r: 0.3 });
  }
  // 걸어서 고가 비탈을 뚫고 지나가지 않게 (고가 밑 도로는 비워 둠)
  for (const c of colliders) world.addCollider({ type: 'c', x: c.x, z: c.z, r: c.r });
}


// 정류장: 궤도 옆 승강장 판 + 이름판 기둥 (자리·방향은 교통 계획 · 디자인은 다음 작업)
//  고가 승강장(st.h > 0, 도로가 촘촘한 시청 등): 선로 높이 승강장 + 다리 기둥 + 바깥쪽으로 내려가는 계단
function buildStop(world, st, s) {
  const H = st.h || 0, g = new THREE.Group(); g.position.set(st.x, H, st.z);
  g.rotation.y = Math.atan2(s.tx, s.tz); // 승강장 긴 쪽이 경로 방향 (안쪽 x = 선로 반대쪽이 -side)
  world.scene.add(g);
  box(0.8, 0.14, 4.0, '#f4efe4', 0, 0.07, 0, g);
  box(0.84, 0.03, 4.04, GREEN, 0, 0.15, 0, g);
  if (H > 0) {
    for (const lz of [-1.7, 1.7]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, H, 8), toonMat(WOOD_DK)); leg.position.set(0, -H / 2, lz); g.add(leg); }
    const run = H * STAIR_RUN, L = Math.hypot(run, H), out = -st.side; // 계단: 승강장 바깥 끝 → 땅
    const stair = box(L, 0.1, 0.8, '#f4efe4', out * (0.4 + run / 2), -H / 2 + 0.07, -1.2, g);
    stair.rotation.z = -out * Math.atan2(H, run);
  }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 8), toonMat(WOOD_DK)); pole.position.set(0, 0.95, 1.6); g.add(pole);
  const tex = signTexture(st.name, { w: 128, h: 48, size: 24, bg: GREEN, fg: '#ffffff' });
  const wood = toonMat('#e9b98f');
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 1.2), [toonMat({ map: tex }), toonMat({ map: tex }), wood, wood, wood, wood]);
  sign.position.set(0, 1.95, 1.6); g.add(sign);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), basic({ color: '#ffe7a8' })); bulb.position.set(0, 2.25, 1.6); g.add(bulb);
  const lx = st.x + Math.sin(g.rotation.y) * 1.6, lz = st.z + Math.cos(g.rotation.y) * 1.6;
  world.glowSpots?.push([lx, H + 2.25, lz, 2.2, '#ffb867', [lx, lz]]);
  world.signSpots.push({ x: st.x, z: st.z, r: 2.6 });
  world.interactables.push({ x: st.x, z: st.z, r: 2.2, label: `${st.name} 정류장 · 2호선 트램 타기`, kind: 'subway', station: st.id });
}
