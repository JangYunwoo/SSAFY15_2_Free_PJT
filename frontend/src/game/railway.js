// ============================================================
//  초록 순환열차 (지하철 2호선) — 원래 서울섬의 땅 위로 다니는 초록 열차를 그대로
//  - 2호선 6개 역을 순서대로 잇는 선로를 길 위로 깔고 (길찾기: 길·광장은 싸고 풀밭·숲은 비쌈)
//  - 한강은 실제 2호선처럼 두 곳(당산철교 = 양화대교 옆, 잠실철교 = 잠실대교 옆)에서만 고가로 건넘
//  - 역은 원래 서울섬 역처럼 초록 지붕 승강장, 열차를 타면 실제로 선로를 따라 달려감
// ============================================================
import * as THREE from 'three';
import { NX, NZ, HX, HZ, T, WK, ZN } from './seoulMap.js';
import { box } from './world.js';
import { toonMat, basic } from './toon.js';
import { signTexture } from './textures.js';
import { STATIONS } from './subway.js';

const GREEN = '#3cb44a', BED = '#fff4dc', SLEEPER = '#c99468', WOOD_DK = '#c99468';
const STEP = 0.5;          // 선로 샘플 간격
const HAN_H = 1.8;         // 한강 위 높이 (수상택시가 밑으로 지나갈 수 있게)
const STREAM_H = 0.7;      // 지천 위 높이
const RAMP = 9;            // 비탈 길이 (샘플 수)
const CAR_GAP = 3.1;       // 열차 칸 사이
const CROSS = { 양화대교: -3, 잠실대교: 3 }; // 한강을 건너는 곳: 그 다리에서 몇 칸 옆

// ---------- 길찾기 (A*) ----------
function findPath(m, start, goal, cost) {
  const N = NX * NZ, g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = [];
  const push = (k, f) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return top; };
  const gx = goal % NX, gz = (goal / NX) | 0;
  const h = (k) => { const dx = Math.abs(k % NX - gx), dz = Math.abs(((k / NX) | 0) - gz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  g[start] = 0; push(start, h(start));
  const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  while (heap.length) {
    const [, k] = pop();
    if (closed[k]) continue;
    if (k === goal) break;
    closed[k] = 1;
    const x = k % NX, z = (k / NX) | 0;
    for (const [dx, dz, len] of D) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
      const j = nz * NX + nx, c = cost(j);
      if (!isFinite(c)) continue;
      if (dx && dz && (!isFinite(cost(z * NX + nx)) || !isFinite(cost(nz * NX + x)))) continue; // 모서리 끼어 지나가지 않게
      const ng = g[k] + c * len;
      if (ng < g[j]) { g[j] = ng; from[j] = k; push(j, ng + h(j)); }
    }
  }
  if (!isFinite(g[goal])) return null;
  const out = [];
  for (let k = goal; k !== -1; k = from[k]) out.push(k);
  return out.reverse();
}

// 닫힌 선 부드럽게 (Chaikin)
function chaikin(pts, iter) {
  let p = pts;
  for (let n = 0; n < iter; n++) {
    const q = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    p = q;
  }
  return p;
}

// ---------- 열차 (원래 서울섬 초록 열차 그대로) ----------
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

export class Railway {
  constructor(world, samples, stationIdx) {
    this.world = world;
    this.s = samples;             // [{ x, z, h, tx, tz }]
    this.n = samples.length;
    this.len = this.n * STEP;
    this.stationIdx = stationIdx; // id → 샘플 번호
    this.cars = [0, 1, 2].map((i) => { const c = makeCar(i === 0); world.scene.add(c); return c; });
    this.head = 0; this.dir = 1;  // 맨 앞 칸 위치(거리)와 달리는 방향
    this.ride = null;
  }
  wrap(d) { return ((d % this.len) + this.len) % this.len; }
  at(d) {
    const f = this.wrap(d) / STEP, i = Math.floor(f) % this.n, j = (i + 1) % this.n, u = f - Math.floor(f);
    const a = this.s[i], b = this.s[j];
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, h: a.h + (b.h - a.h) * u, tx: a.tx, tz: a.tz };
  }
  stationDist(id) { return this.stationIdx[id] * STEP; }
  // 두 역 사이: 짧은 쪽 방향과 거리
  route(fromId, toId) {
    const a = this.stationDist(fromId), b = this.stationDist(toId);
    const fwd = this.wrap(b - a), back = this.len - fwd;
    return fwd <= back ? { dir: 1, dist: fwd } : { dir: -1, dist: back };
  }
  rideSeconds(fromId, toId) { return Math.round(5 + Math.max(5, this.route(fromId, toId).dist / 11)); }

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

  // 평소: 선로를 천천히 빙글빙글
  update(dt) {
    if (!this.ride) this.head = this.wrap(this.head + dt * 5 * this.dir);
    this.placeTrain();
  }

  // ---------- 타기: 들어옴 → 탑승 → 달림 → 내림 (원래 서울섬 순서 그대로) ----------
  startRide(fromId, toId, player) {
    const { dir, dist } = this.route(fromId, toId);
    const s0 = this.stationDist(fromId) + CAR_GAP * dir; // 가운데 칸이 승강장 앞에 서게
    this.dir = dir;
    this.ride = { phase: 'arrive', t: 0, dir, s0, s1: s0 + dist * dir, dur: Math.max(5, dist / 11), to: toId, bx: player.x, bz: player.z };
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
  const m = world.map;
  const tileOf = (x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) ? m.i(tx, tz) : -1; };
  // 1) 역 자리 (subway.js 가 고른 빈 자리)
  const anchors = STATIONS.map((st) => world.stations.find((s) => s.id === st.id)).filter(Boolean);
  if (anchors.length < 3) return null;
  const anchorTiles = new Set();
  for (const a of anchors) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const k = tileOf(a.x + dx, a.z + dz); if (k >= 0) anchorTiles.add(k); }
  // 2) 한강 건너는 칸 (2호선 철교 자리)
  const crossCols = new Set();
  for (const b of m.bridgeInfo) if (b.name in CROSS) { const off = CROSS[b.name]; crossCols.add(Math.floor((off < 0 ? b.x0 : b.x1) + HX) + off); }
  const cost = (k) => {
    const t = m.tile[k], x = k % NX;
    if (t === T.WATER || t === T.BRIDGE) {
      if (m.wk[k] === WK.HAN) return crossCols.has(x) && t === T.WATER ? 3 : Infinity;
      if (m.wk[k] === WK.STREAM) return t === T.BRIDGE ? Infinity : 6;
      return Infinity;
    }
    if (m.zone[k] === ZN.LANDMARK && !anchorTiles.has(k)) return Infinity;
    if (t === T.PATH || t === T.ROAD) return 1;
    if (t === T.PLAZA) return 1.4;
    if (t === T.SAND) return 2.2;
    if (m.zone[k] === ZN.FOREST) return 8;
    return 3.5;
  };
  // 3) 역 → 다음 역 길찾기 (순환)
  let tiles = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i], b = anchors[(i + 1) % anchors.length];
    const seg = findPath(m, tileOf(a.x, a.z), tileOf(b.x, b.z), cost);
    if (!seg) { console.warn('선로 길을 못 찾음', a.name, '→', b.name); return null; }
    tiles = tiles.concat(i ? seg.slice(1) : seg);
  }
  tiles.pop(); // 처음 역과 겹침
  // 4) 부드럽게 → 고른 간격으로 다시 나누기
  const raw = tiles.filter((_, i) => i % 2 === 0).map((k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ]);
  const smooth = chaikin(raw, 3);
  const curve = new THREE.CatmullRomCurve3(smooth.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const L = curve.getLength(), N = Math.round(L / STEP);
  const pts = curve.getSpacedPoints(N).slice(0, N);
  // 5) 높이: 한강·지천 위는 고가, 양옆은 비탈
  const kind = pts.map((p) => { const k = tileOf(p.x, p.z); if (k < 0) return 0; const t = m.tile[k]; if (t === T.WATER || t === T.BRIDGE) return m.wk[k] === WK.HAN ? 2 : 1; return 0; });
  const H = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let best = 0;
    for (let d = -RAMP; d <= RAMP; d++) {
      const kd = kind[(i + d + N) % N]; if (!kd) continue;
      const top = kd === 2 ? HAN_H : STREAM_H;
      best = Math.max(best, top * THREE.MathUtils.smoothstep(1 - Math.abs(d) / (RAMP + 1), 0, 1) * (Math.abs(d) <= 1 ? 1 : 1));
    }
    H[i] = kind[i] ? (kind[i] === 2 ? HAN_H : STREAM_H) : best;
  }
  const samples = pts.map((p, i) => {
    const q = pts[(i + 1) % N], dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1;
    return { x: p.x, z: p.z, h: Math.max(0.06, H[i]), tx: dx / l, tz: dz / l };
  });
  // 6) 선로 그리기
  buildTrackMeshes(world, samples);
  // 나무·꽃 비우기 + 고가 밑 기둥 충돌
  world.trackClear = samples.filter((_, i) => i % 4 === 0).map((s) => ({ x: s.x, z: s.z, r: 1.9 }));
  world.trackCells = new Set();
  for (const s of samples) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const k = tileOf(s.x + dx * 0.9, s.z + dz * 0.9); if (k >= 0) world.trackCells.add(k); }
  // 7) 역: 선로 옆 초록 지붕 승강장
  const stationIdx = {};
  for (const a of anchors) {
    let bi = 0, bd = Infinity;
    samples.forEach((s, i) => { const d = Math.hypot(s.x - a.x, s.z - a.z) + (s.h > 0.2 ? 50 : 0); if (d < bd) { bd = d; bi = i; } });
    stationIdx[a.id] = bi;
    buildStation(world, a, samples[bi]);
  }
  const rail = new Railway(world, samples, stationIdx);
  rail.head = stationIdx[anchors[0].id] * STEP;
  rail.placeTrain();
  return rail;
}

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
  // 고가 기둥 (원래 서울섬 다리처럼 둥근 나무 기둥) · 밤에 레일 옆 초록 불빛
  for (let i = 0; i < N; i += 6) {
    const s = S[i];
    if (s.h > 0.5) for (const off of [-0.7, 0.7]) {
      const x = s.x - s.tz * off, z = s.z + s.tx * off, hgt = s.h + 1.2;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, hgt, 10), toonMat(WOOD_DK));
      p.position.set(x, s.h - 0.3 - hgt / 2 + 0.3, z); scene.add(p);
      world.bridgePiers?.push({ x0: x - 0.3, x1: x + 0.3, z0: z - 0.3, z1: z + 0.3 });
    }
    if (i % 12 === 0) world.glowSpots?.push([s.x - s.tz * 1.05, s.h + 0.35, s.z + s.tx * 1.05, 1.1, '#b7f0a0']);
  }
  // 걸어서 고가 비탈을 뚫고 지나가지 않게
  for (let i = 0; i < N; i += 2) { const s = S[i]; if (s.h > 0.6) world.addCollider({ type: 'c', x: s.x, z: s.z, r: 1.0 }); }
}

// 원래 서울섬 역: 하얀 승강장 + 초록 지붕 + 나무 기둥 + 초록 역 이름판
function buildStation(world, st, s) {
  const m = world.map, nx = -s.tz, nz = s.tx;
  const okSide = (sg) => {
    for (const d of [1.6, 2.4, 3.6]) { const x = s.x + nx * d * sg, z = s.z + nz * d * sg; if (!world.canWalk(x, z, 0.4) || m.tileAt(x, z) === T.WATER) return false; }
    return true;
  };
  const side = okSide(1) ? 1 : okSide(-1) ? -1 : 1;
  const cx = s.x + nx * 2.4 * side, cz = s.z + nz * 2.4 * side;
  const g = new THREE.Group(); g.position.set(cx, 0, cz);
  g.rotation.y = Math.atan2(nx * side, nz * side); // 앞(+z)이 선로 반대쪽 = 걸어오는 쪽
  world.scene.add(g);
  box(4.2, 0.15, 1.8, '#fff8ec', 0, 0.08, 0, g);
  box(4.4, 0.12, 2.0, GREEN, 0, 2.2, 0, g);
  for (const sx of [-1.9, 1.9]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.0, 8), toonMat(WOOD_DK)); p.position.set(sx, 1.15, 0.6); g.add(p); }
  const tex = signTexture(`${st.name}역`, { w: 128, h: 48, size: 24, bg: GREEN, fg: '#ffffff' });
  const wood = toonMat('#e9b98f');
  const sign = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 0.08), [wood, wood, wood, wood, toonMat({ map: tex }), toonMat({ map: tex })]);
  sign.position.set(0, 2.7, 0); g.add(sign);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), basic({ color: '#ffe7a8' })); bulb.position.set(0, 2.05, 0.6); g.add(bulb);
  world.glowSpots?.push([cx, 2.05, cz, 2.6, '#ffb867']);
  // 정보 갱신: 서는 곳(승강장) · 내리면 서는 곳(승강장 앞)
  st.x = cx; st.z = cz;
  st.exit = [cx + nx * side * 1.7, cz + nz * side * 1.7];
  world.signSpots.push({ x: cx, z: cz, r: 3.5 });
  world.interactables.push({ x: cx, z: cz, r: 2.6, label: `${st.name}역 · 초록 순환열차 타기`, kind: 'subway', station: st.id });
}
