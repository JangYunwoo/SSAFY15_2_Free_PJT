// ============================================================
//  2호선 트램 (지하철 2호선 본선 순환선을 땅 위 트램으로) — 경로·높이·정류장은 교통 계획(map.transport, tramPlan.js) 그대로
//  - 도로 위: 아스팔트에 박힌 얇은 레일 (방향마다 궤도 한 줄 · 차선 표시가 그대로 보이게 가늘게)
//  - 잔디 궤도: 자갈 바닥 + 침목 + 레일 · 한강 트램 다리(당산철교·잠실철교): 상판 + 낮은 난간 + 교각 (한강 다리와 같은 규칙)
//  - 정류장: 길가(연석 쪽) 승강장 · 열차를 타면 실제로 경로를 따라 달려감 (차량은 원래 서울섬 초록 열차를 차선 폭에 맞춰 재사용)
//  - 트램은 차·주민과 부딪히지 않음 · 레이스 중에는 코스에 들어가기 전에 멈춤 (world.raceCourse)
// ============================================================
import * as THREE from 'three';
import { box } from './world.js';
import { toonMat, basic } from './toon.js';
import { signTexture } from './textures.js';
import { STATIONS } from './subwayStations.js';
import { railSupports } from './railPlan.js';
import { TRAM_STEP as STEP, TRACK_OFFSET, RAIL_GAUGE, tramHeldByRace } from './tramPlan.js';
import { bridgePierRows } from './bridgePiers.js';
import { WORLD_SCALE, T } from './mapConst.js';

const GREEN = '#3cb44a', BED = '#eadfc8', SLEEPER = '#c99468', WOOD_DK = '#c99468', RAIL = '#8f969e', DECK = '#efe3cc', BRICK = '#d9946a';
const CAR_GAP = 3.1;       // 열차 칸 사이
const CAR_SCALE = [0.55, 0.8, 0.9]; // 원래 열차(폭 1.5)를 차선 폭(약 0.95)에 맞춤 · 트램 디자인은 다음 작업
const TRAM_V = 11 * WORLD_SCALE;    // 달리는 속도
const COURSE_R = 2.5, LOOK = 8;     // 레이스 코스에서 이 안이면 코스 위 · 이만큼(칸) 앞을 보고 멈춤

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
  g.scale.set(...CAR_SCALE);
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
    this.head = 0; this.dir = 1;  // 맨 앞 칸 위치(거리)와 달리는 방향 (방향마다 오른쪽 궤도)
    this.ride = null;
    this.held = false;            // 레이스 때문에 멈춤
  }
  wrap(d) { return ((d % this.len) + this.len) % this.len; }
  // 거리 d 의 궤도 위 자리 (중심선에서 달리는 방향 오른쪽으로 TRACK_OFFSET)
  at(d) {
    const f = this.wrap(d) / STEP, i = Math.floor(f) % this.n, j = (i + 1) % this.n, u = f - Math.floor(f);
    const a = this.s[i], b = this.s[j], o = TRACK_OFFSET * this.dir;
    return { x: a.x + (b.x - a.x) * u + a.tz * o, z: a.z + (b.z - a.z) * u - a.tx * o, h: a.h + (b.h - a.h) * u, tx: a.tx, tz: a.tz };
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

  // 레이스 중: 지금 코스 밖인데 LOOK 칸 앞이 코스 위면 멈춤 (코스 위에 있으면 빠져나가게 그대로 감 · tramPlan.tramHeldByRace)
  blockedByRace(step) {
    const course = this.world.raceCourse?.();
    if (!course) { this.cells = null; this.cellsOf = null; return false; }
    if (this.cellsOf !== course) { this.cells = courseCells(course); this.cellsOf = course; }
    return tramHeldByRace((d) => this.at(d), this.head, this.dir, 2 * CAR_GAP, (x, z) => this.cells.has(`${Math.floor(x)},${Math.floor(z)}`), step, LOOK);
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
  // 차도 위 레일: 도로 구간 + 잔디 궤도가 차도를 평면으로 건너는 건널목 (아스팔트에 박힘 · 자갈 바닥·침목 없음)
  const paved = (s) => s.kind === 'road' || (s.h <= 0.1 && plan.roadClass[tileOf(s.x, s.z)] > 0);
  buildTrackMeshes(world, samples, paved);
  // 잔디 궤도·트램 다리 자리는 나무·꽃·소품을 비움 (도로 위 레일은 원래 차도라 상관없음)
  const own = samples.filter((s) => !paved(s));
  world.trackClear = own.filter((_, i) => i % 4 === 0).map((s) => ({ x: s.x, z: s.z, r: 1.6 }));
  world.trackCells = new Set();
  for (const s of own) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const k = tileOf(s.x + dx * 0.9, s.z + dz * 0.9); if (k >= 0) world.trackCells.add(k); }
  const stationIdx = {};
  for (const st of world.stations) { stationIdx[st.id] = st.sample; buildStop(world, st, samples[st.sample]); }
  const rail = new Railway(world, samples, stationIdx);
  rail.head = stationIdx[STATIONS[0].id] * STEP;
  rail.placeTrain();
  return rail;
}

// 띠 하나를 경로를 따라 쓸어 만든 평면 (offset: 중심선에서 옆으로 · width · y(s): 높이 · keep(s): 이 샘플을 그릴지)
function strip(S, offset, width, y, keep) {
  const pos = [], idx = [], N = S.length;
  let prev = -1, was = false;
  for (let i = 0; i <= N; i++) {
    const s = S[i % N], k = keep(s);
    // 샘플 i-1 → i 칸은 i-1 이 그릴 샘플이면 그림 (종류가 바뀌는 곳에서 띠가 한 칸 끊기지 않게)
    if (!k && !was) { prev = -1; continue; }
    const nx = s.tz, nz = -s.tx, a = offset - width / 2, b = offset + width / 2, h = y(s), v = pos.length / 3;
    pos.push(s.x + nx * a, h, s.z + nz * a, s.x + nx * b, h, s.z + nz * b);
    if (prev >= 0 && was) idx.push(prev, v, prev + 1, prev + 1, v, v + 1);
    prev = k ? v : -1; was = k;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function buildTrackMeshes(world, S, paved) {
  const scene = world.scene, N = S.length;
  const own = (s) => !paved(s), deck = (s) => s.kind === 'bridge' && s.h > 0.05;
  const bedTop = (s) => (deck(s) ? s.h + 0.04 : 0.05);
  const add = (geom, color) => { const mesh = new THREE.Mesh(geom, toonMat({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); mesh.frustumCulled = false; scene.add(mesh); return mesh; };
  // 잔디 궤도: 자갈 바닥 (두 궤도를 함께) · 트램 다리: 상판 + 옆면 + 낮은 벽돌 난간
  const wet = (s) => { const [tx, tz] = world.map.t(s.x, s.z); return world.map.inb(tx, tz) && world.map.tile[world.map.i(tx, tz)] === T.WATER; };
  add(strip(S, 0, 2.3, bedTop, (s) => own(s) && !deck(s) && !wet(s)), BED);
  add(strip(S, 0, 2.3, bedTop, (s) => own(s) && !deck(s) && wet(s)), DECK); // 개천 위는 낮은 나무 상판
  add(strip(S, 0, 2.6, bedTop, deck), DECK);
  for (const side of [-1, 1]) {
    const edge = side * 1.3, pos = [], idx = [];
    let prev = null;
    for (let i = 0; i <= N; i++) {
      const s = S[i % N];
      if (!deck(s)) { prev = null; continue; }
      const cur = [s.x + s.tz * edge, s.z - s.tx * edge, s.h];
      if (prev) { const v = pos.length / 3; pos.push(prev[0], prev[2] - 0.3, prev[1], cur[0], cur[2] - 0.3, cur[1], prev[0], prev[2] + 0.36, prev[1], cur[0], cur[2] + 0.36, cur[1]); idx.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
      prev = cur;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    add(g, BRICK); // 상판 옆면 + 낮은 난간
  }
  // 침목 (잔디 궤도·다리 위만 · 궤도마다)
  const ties = S.map((s, i) => [s, i]).filter(([s, i]) => own(s) && i % 2 === 0);
  const slp = new THREE.InstancedMesh(new THREE.BoxGeometry(0.78, 0.05, 0.18), toonMat(SLEEPER), Math.max(1, ties.length * 2));
  const dm = new THREE.Object3D();
  ties.forEach(([s], c) => { for (const [k, o] of [[0, TRACK_OFFSET], [1, -TRACK_OFFSET]]) { dm.position.set(s.x + s.tz * o, bedTop(s) + 0.03, s.z - s.tx * o); dm.rotation.set(0, Math.atan2(s.tx, s.tz), 0); dm.updateMatrix(); slp.setMatrixAt(c * 2 + k, dm.matrix); } });
  slp.frustumCulled = false; scene.add(slp);
  // 레일: 궤도마다 두 가닥 (도로 위는 아스팔트에 박혀 거의 같은 높이 · 가늘게)
  const railY = (s) => (paved(s) ? 0.014 : bedTop(s) + 0.06);
  for (const t of [TRACK_OFFSET, -TRACK_OFFSET]) for (const g of [RAIL_GAUGE / 2, -RAIL_GAUGE / 2]) add(strip(S, t + g, 0.045, railY, () => true), RAIL);
  // 트램 다리 기둥 (한강 위는 한강 다리 교각과 같은 규칙·모양 · 땅 위 비탈은 가는 기둥 · 다리 밑 길 위엔 안 세움)
  const { pillars, colliders } = railSupports(S, bridgePierRows(world.map));
  const pillarMat = toonMat(WOOD_DK), capMat = toonMat(DECK);
  for (const p of pillars) {
    const hgt = p.h + 1.2;
    if (p.han) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, hgt, 14), pillarMat);
      col.position.set(p.x, p.h - 0.3 - hgt / 2 + 0.3, p.z); scene.add(col);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r + 0.08, 0.5, 14), capMat);
      base.position.set(p.x, -0.2, p.z); scene.add(base);
      const s = S[p.i], cap = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 0.8), capMat);
      cap.position.set(p.x, p.h - 0.36 - 0.15, p.z); cap.rotation.y = Math.atan2(s.tx, s.tz); scene.add(cap);
      world.bridgePiers?.push({ x: p.x, z: p.z, r: p.r });
      continue;
    }
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, hgt, 10), pillarMat);
    mesh.position.set(p.x, p.h - 0.3 - hgt / 2 + 0.3, p.z); scene.add(mesh);
    world.bridgePiers?.push({ x: p.x, z: p.z, r: 0.3 });
  }
  // 트램 다리 비탈 옆을 걸어서 뚫고 지나가지 않게 (다리 밑 길은 비워 둠)
  for (const c of colliders) world.addCollider({ type: 'c', x: c.x, z: c.z, r: c.r });
}

// 정류장: 길가(연석 쪽) 승강장 판 + 이름판 기둥 (자리·방향은 교통 계획 · 디자인은 다음 작업)
function buildStop(world, st, s) {
  const g = new THREE.Group(); g.position.set(st.x, 0, st.z);
  g.rotation.y = Math.atan2(s.tx, s.tz); // 승강장 긴 쪽이 경로 방향
  world.scene.add(g);
  box(0.8, 0.14, 4.0, '#f4efe4', 0, 0.07, 0, g);
  box(0.84, 0.03, 4.04, GREEN, 0, 0.15, 0, g);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 8), toonMat(WOOD_DK)); pole.position.set(0, 0.95, 1.6); g.add(pole);
  const tex = signTexture(st.name, { w: 128, h: 48, size: 24, bg: GREEN, fg: '#ffffff' });
  const wood = toonMat('#e9b98f');
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 1.2), [toonMat({ map: tex }), toonMat({ map: tex }), wood, wood, wood, wood]);
  sign.position.set(0, 1.95, 1.6); g.add(sign);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), basic({ color: '#ffe7a8' })); bulb.position.set(0, 2.25, 1.6); g.add(bulb);
  const lx = st.x + Math.sin(g.rotation.y) * 1.6, lz = st.z + Math.cos(g.rotation.y) * 1.6;
  world.glowSpots?.push([lx, 2.25, lz, 2.2, '#ffb867', [lx, lz]]);
  world.signSpots.push({ x: st.x, z: st.z, r: 2.6 });
  world.interactables.push({ x: st.x, z: st.z, r: 2.2, label: `${st.name} 정류장 · 2호선 트램 타기`, kind: 'subway', station: st.id });
}
