// ============================================================
//  동글서울 지도로 만든 레이싱 코스 (레이싱 경험 5단계): 우리 섬 지도(game/seoulMap.js)의 실제 도로로 닫힌 코스를 굽는다.
//   1. 도로가 아닌 땅 덩어리(블록) 찾기 → 2. 이웃 블록을 사이 도로째 합쳐 키우기 → 3. 둘레가 전부 섬 도로이고 구멍이 없으면
//   그 둘레 도로 한가운데를 중심선으로 → 4. 코너를 클래스 최소 반경으로 둥글게 · 클래스마다 크기(칸 → m) →
//   5. 구마다 · 모양마다 다양하게 골라 shared/racing-tracks/seoul-isl-*.json (서울 코스와 같은 형식) + maps.json 에 등록.
//   주변 경치: 그 칸의 섬 땅 · 공원 · 물을 건물 · 숲 · 물로 (OsmData 형식, 자체 지도라 OSM 표기 없음).
//  카트(실버)는 scripts/racing-kart-circuits.mjs 가 실제 서킷 모양으로 굽는다 — 여기서는 투어링 · GT3 · F1 만.
//  모든 클래스는 한 바퀴 30초 안쪽을 목표로 한 스프린트 길이. 속도가 빠를수록 더 긴 코스를 쓴다.
//  실행: node scripts/racing-island-courses.mjs [--write]   (그다음 racing:tracks · racing-validate-tracks · racing-trackinfo)
// ============================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SeoulMap, HX, HZ, NX, NZ, T, ZN } from '../src/game/seoulMap.js';
import { GU } from '../src/game/seoulData.js';

const root = resolve(import.meta.dirname, '..');
const TRACKS = join(root, '../shared/racing-tracks');
const WRITE = process.argv.includes('--write');

// 클래스: 칸 → m 크기, 둘레 길이 범위(km), 코너 반경(m), 도로 폭, 고를 수
// 크기는 모양(섬 지도 그대로)을 클래스 길이에 맞춰 scale 범위 안에서 정한다
const CLASSES = {
  silver: { scale: [6, 40], km: [0.34, 0.56], target: 0.45, radius: 11, width: 10, count: 10, label: '카트', tol: [0.9, 1.6, 2.4] },
  gold: { scale: [9, 55], km: [0.55, 0.88], target: 0.68, radius: 16, width: 12, count: 10, label: '투어링' },
  platinum: { scale: [11, 70], km: [0.7, 1.08], target: 0.82, radius: 21, width: 13, count: 10, label: 'GT3' },
  diamond: { scale: [13, 85], km: [0.96, 1.48], target: 1.16, radius: 27, width: 14, count: 10, label: 'F1' },
};

const map = new SeoulMap();
const N = NX * NZ;
const road = new Uint8Array(N);
for (let i = 0; i < N; i++) road[i] = map.roadClass[i] > 0 && map.tile[i] !== T.WATER ? 1 : 0;
const idx = (x, z) => z * NX + x;
const inb = (x, z) => x >= 0 && z >= 0 && x < NX && z < NZ;

// 1. 블록: 도로가 아닌 4-이웃 덩어리 (물 · 지도 가장자리에 닿으면 버림)
const block = new Int32Array(N).fill(-1);
const blocks = [];
for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
  const i = idx(x, z);
  if (road[i] || block[i] >= 0) continue;
  const id = blocks.length, tiles = [];
  let bad = false;
  const stack = [i];
  block[i] = id;
  while (stack.length) {
    const k = stack.pop();
    tiles.push(k);
    const kx = k % NX, kz = (k / NX) | 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = kx + dx, nz = kz + dz;
      if (!inb(nx, nz)) { bad = true; continue; }
      const n = idx(nx, nz);
      if (!road[n] && block[n] < 0) { block[n] = id; stack.push(n); }
    }
  }
  blocks.push({ id, tiles, bad: bad || tiles.length > 3000 });
}

/** 영역(칸 집합)의 둘레 → 닫힌 직각 다각형 (칸 모서리 좌표, 왼쪽이 영역). 구멍이 있으면 null. */
function outline(set) {
  const edges = new Map();
  const add = (ax, az, bx, bz) => edges.set(`${ax},${az}`, [bx, bz]);
  for (const k of set) {
    const x = k % NX, z = (k / NX) | 0;
    if (!set.has(idx(x, z - 1))) add(x + 1, z, x, z); // 위 (북)
    if (!set.has(idx(x, z + 1))) add(x, z + 1, x + 1, z + 1); // 아래 (남)
    if (!set.has(idx(x - 1, z))) add(x, z, x, z + 1); // 왼쪽 (서)
    if (!set.has(idx(x + 1, z))) add(x + 1, z + 1, x + 1, z); // 오른쪽 (동)
  }
  const start = edges.keys().next().value;
  const loop = [];
  let key = start;
  for (let n = 0; n <= edges.size; n++) {
    const [ax, az] = key.split(',').map(Number);
    loop.push([ax, az]);
    const nx = edges.get(key);
    if (!nx) return null;
    key = `${nx[0]},${nx[1]}`;
    if (key === start) break;
  }
  if (loop.length !== edges.size) return null; // 고리가 둘 이상 = 구멍
  // 같은 방향 이어진 변은 하나로 → 꼭짓점만
  const v = loop.filter((p, i) => {
    const a = loop[(i - 1 + loop.length) % loop.length], b = loop[(i + 1) % loop.length];
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
  return v.length >= 4 ? v : null;
}

/** 둘레를 바깥으로 0.5 칸 (둘레 도로 칸 한가운데). */
function offset(poly) {
  const n = poly.length;
  return poly.map((p, i) => {
    const a = poly[(i - 1 + n) % n], b = poly[(i + 1) % n];
    const n1 = norm(p[0] - a[0], p[1] - a[1]), n2 = norm(b[0] - p[0], b[1] - p[1]);
    // 왼쪽이 영역 → 바깥 = 진행 방향 오른쪽: (dx, dz) → (-dz, dx)
    const o1 = [-n1[1], n1[0]], o2 = [-n2[1], n2[0]];
    return [p[0] + 0.5 * (o1[0] + o2[0]), p[1] + 0.5 * (o1[1] + o2[1])];
  });
}
function norm(x, z) { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; }

/** 중심선이 모두 섬 도로 칸 위인지 (0.25 칸마다). */
function onRoads(path) {
  for (let i = 0; i < path.length; i++) {
    const [ax, az] = path[i], [bx, bz] = path[(i + 1) % path.length];
    const len = Math.hypot(bx - ax, bz - az), steps = Math.ceil(len / 0.25);
    for (let s = 0; s <= steps; s++) {
      const x = ax + ((bx - ax) * s) / steps, z = az + ((bz - az) * s) / steps;
      const tx = Math.floor(x), tz = Math.floor(z);
      if (!inb(tx, tz) || !road[idx(tx, tz)]) return false;
    }
  }
  return true;
}

// 2. 이웃 블록: 사이 도로 칸(두 블록에 4-이웃) → 합치기 후보
const ok = blocks.filter((b) => !b.bad);
const neighbors = new Map(ok.map((b) => [b.id, new Map()]));
for (let i = 0; i < N; i++) {
  if (!road[i]) continue;
  const x = i % NX, z = (i / NX) | 0;
  const near = new Set();
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inb(x + dx, z + dz)) { const b = block[idx(x + dx, z + dz)]; if (b >= 0 && !blocks[b].bad) near.add(b); }
  const list = [...near];
  for (let a = 0; a < list.length; a++) for (let c = 0; c < list.length; c++) if (a !== c) {
    const m = neighbors.get(list[a]);
    if (!m.has(list[c])) m.set(list[c], []);
    m.get(list[c]).push(i);
  }
}

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** 닫힌 다각형 줄이기 (Douglas-Peucker, tol 칸): 한 칸 계단을 펴서 코너다운 코너만. */
function simplify(path, tol) {
  const n = path.length;
  const keep = new Uint8Array(n);
  const dp = (a, b) => {
    const [ax, az] = path[a], [bx, bz] = path[b % n];
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) {
      const [px, pz] = path[i % n];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const d = Math.abs((bx - ax) * (az - pz) - (ax - px) * (bz - az)) / len;
      if (d > bd) { bd = d; best = i; }
    }
    if (best < 0) return;
    keep[best % n] = 1;
    dp(a, best); dp(best, b);
  };
  // 가장 먼 두 점으로 둘로 나눠 시작
  let far = 0, fd = 0;
  for (let i = 1; i < n; i++) { const d = Math.hypot(path[i][0] - path[0][0], path[i][1] - path[0][1]); if (d > fd) { fd = d; far = i; } }
  keep[0] = keep[far] = 1;
  dp(0, far); dp(far, n);
  return path.filter((_, i) => keep[i]);
}

/** 영역 → 후보 (둘레가 모두 도로 · 구멍 없음). */
function candidate(set, members) {
  const poly = outline(set);
  if (!poly) return null;
  const raw = offset(poly);
  if (!onRoads(raw)) return null;
  return { raw, members, ...shape(raw, 0.9), key: [...members].sort((a, b) => a - b).join('.') };
}

/** 줄인 모양 · 둘레 · 가장 짧은 변 (클래스마다 줄이는 정도가 다름: 작은 카트 코스는 더 펴서 코너다운 코너만). */
function shape(raw, tol) {
  const path = simplify(raw, tol);
  let per = 0, minEdge = Infinity;
  for (let i = 0; i < path.length; i++) { const l = Math.hypot(path[(i + 1) % path.length][0] - path[i][0], path[(i + 1) % path.length][1] - path[i][1]); per += l; minEdge = Math.min(minEdge, l); }
  return { path, per, minEdge, corners: path.length };
}

// 3. 블록 하나부터 이웃을 붙여 가며 (시드 결정적) 둘레 길이 후보 모으기
const cands = new Map();
const R = rng(2026);
for (const b of ok) {
  for (let trial = 0; trial < 12; trial++) {
    const set = new Set(b.tiles);
    const members = new Set([b.id]);
    for (let step = 0; step < 14; step++) {
      const c = candidate(set, members);
      if (c && !cands.has(c.key)) cands.set(c.key, c);
      // 이웃 하나 붙이기
      const opts = [];
      for (const m of members) for (const [nb, corridor] of neighbors.get(m) ?? []) if (!members.has(nb)) opts.push([nb, corridor]);
      if (!opts.length) break;
      const [nb, corridor] = opts[Math.floor(R() * opts.length)];
      for (const k of blocks[nb].tiles) set.add(k);
      for (const k of corridor) {
        // 사이 도로: 합친 영역에 이웃한 칸만 (두 블록 모두와 4-이웃인 줄)
        const x = k % NX, z = (k / NX) | 0;
        const touch = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => { const q = idx(x + dx, z + dz); return set.has(q); }).length;
        if (touch >= 2) set.add(k);
      }
      members.add(nb);
    }
  }
}

/** 칸 다각형 → m 중심선: 코너를 반경 r 로 둥글게, 2.5 m 간격, 가장 긴 직선 가운데가 0번 (출발선). */
function course(path, scale, radius) {
  const P = path.map(([x, z]) => [(x - HX) * scale, (z - HZ) * scale]);
  const n = P.length, pts = [];
  for (let i = 0; i < n; i++) {
    const a = P[(i - 1 + n) % n], p = P[i], b = P[(i + 1) % n];
    const la = Math.hypot(p[0] - a[0], p[1] - a[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const u = [(a[0] - p[0]) / la, (a[1] - p[1]) / la], w = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
    // 원호 필렛: 꺾인 안쪽 각 θ 에서 접선 길이 d = R / tan(θ/2) (변의 45% 까지), 반경은 그 d 로 다시 (짧은 변이면 더 작아짐)
    const theta = Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1])));
    const t2 = Math.tan(theta / 2);
    const d = Math.min(radius / Math.max(t2, 1e-3), la * 0.45, lb * 0.45);
    const r = d * t2;
    const s0 = [p[0] + u[0] * d, p[1] + u[1] * d], e = [p[0] + w[0] * d, p[1] + w[1] * d];
    const bis = norm(u[0] + w[0], u[1] + w[1]);
    const cd = r / Math.max(Math.sin(theta / 2), 1e-3);
    const c = [p[0] + bis[0] * cd, p[1] + bis[1] * cd];
    const a0 = Math.atan2(s0[1] - c[1], s0[0] - c[0]), a1 = Math.atan2(e[1] - c[1], e[0] - c[0]);
    let da = a1 - a0; da = Math.atan2(Math.sin(da), Math.cos(da));
    const steps = Math.max(3, Math.ceil((Math.abs(da) * r) / 2));
    for (let k = 0; k <= steps; k++) { const t = a0 + (da * k) / steps; pts.push([c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r]); }
  }
  // 2.5 m 로 다시 찍기
  const out = [];
  let carry = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    let t = carry;
    while (t < len) { out.push([Math.round((ax + ((bx - ax) * t) / len) * 10) / 10, Math.round((az + ((bz - az) * t) / len) * 10) / 10]); t += 2.5; }
    carry = t - len;
  }
  // 출발선: 가장 긴 직선(방향이 거의 안 바뀌는 구간) 가운데
  let best = 0, bestLen = 0, runStart = 0, run = 0;
  const head = (i) => Math.atan2(out[(i + 1) % out.length][1] - out[i][1], out[(i + 1) % out.length][0] - out[i][0]);
  for (let i = 0; i < out.length * 2; i++) {
    const d = Math.abs(Math.atan2(Math.sin(head((i + 1) % out.length) - head(i % out.length)), Math.cos(head((i + 1) % out.length) - head(i % out.length))));
    if (d < 0.01) { if (!run) runStart = i; run++; if (run > bestLen && run <= out.length) { bestLen = run; best = runStart + Math.floor(run / 2); } } else run = 0;
  }
  const s0 = best % out.length;
  return [...out.slice(s0), ...out.slice(0, s0)];
}

/** 5 m 간격 세 점의 외접원 반경 중 가장 작은 값 (tests/racingSeoulCourses 와 같은 검사). */
function minRadius(points) {
  const p = points.filter((_, i) => i % 2 === 0);
  let min = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
    const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    if (area2 > 1e-6) min = Math.min(min, (ab * bc * ca) / (2 * area2));
  }
  return min;
}

/** 코스 둘레 섬 칸 → 경치 (건물 · 숲 · 물), 중심선에서 도로 폭 + 6 m 밖만. */
function scenery(path, scale, width, seed) {
  const R2 = rng(seed);
  const xs = path.map((p) => p[0]), zs = path.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 3), x1 = Math.min(NX - 1, Math.ceil(Math.max(...xs)) + 3);
  const z0 = Math.max(0, Math.floor(Math.min(...zs)) - 3), z1 = Math.min(NZ - 1, Math.ceil(Math.max(...zs)) + 3);
  const buildings = [], forests = [], water = [];
  const W = (v, h) => Math.round((v - h) * scale * 10) / 10;
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const i = idx(x, z);
    if (road[i]) continue;
    const tile = map.tile[i], zone = map.zone[i];
    const ring = (inset) => [W(x + inset, HX), W(z + inset, HZ), W(x + 1 - inset, HX), W(z + inset, HZ), W(x + 1 - inset, HX), W(z + 1 - inset, HZ), W(x + inset, HX), W(z + 1 - inset, HZ)];
    if (tile === T.WATER) water.push(ring(0));
    else if (zone === ZN.PARK || zone === ZN.FOREST || tile === T.GRASS) forests.push(ring(0.08));
    else {
      // 칸 안 건물 1~2 동 (높이 = 구마다 다르게, 시드 결정적)
      const h = Math.round(10 + R2() * 36);
      buildings.push([h, 0, ...ring(0.14)]);
    }
  }
  return { attribution: '경치: 동글서울 지도 (자체 제작)', buildings, forests, water, parking: [], roads: [] };
}

// 4. 클래스마다 고르기: 길이 범위 안, 코너 많고 구가 다양하게 (같은 블록 겹침 적게)
const guName = (members) => {
  const counts = new Map();
  for (const m of members) for (const k of blocks[m].tiles) { const g = map.gu[k]; if (g >= 0) counts.set(g, (counts.get(g) ?? 0) + 1); }
  const g = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return g === undefined ? null : GU[g];
};
const chosen = {};
const usedBlocks = new Set();
const all = [...cands.values()];
for (const [tier, c] of Object.entries(CLASSES)) {
  // 카트 블록 서킷은 실제 서킷 모양으로 따로 굽는다 (scripts/racing-kart-circuits.mjs): 여기서는 만들지 않음
  if (tier === 'silver') { chosen[tier] = []; continue; }
  // 모양별 크기: 목표 길이에 맞춘 scale (범위 안), 가장 짧은 직선에 코너 둘이 들어가야 함
  const fit = all.flatMap((x0) => (c.tol ?? [0.9]).map((tol) => ({ ...x0, ...shape(x0.raw, tol), key: `${x0.key}@${tol}` })))
    .map((x) => { const scale = Math.min(c.scale[1], Math.max(c.scale[0], (c.target * 1000) / x.per)); return { ...x, scale, km: (x.per * scale) / 1000 }; })
    .filter((x) => x.km >= c.km[0] && x.km <= c.km[1] && x.corners >= (tier === 'silver' ? 4 : 5) && x.minEdge * x.scale >= c.radius * 1.2);
  // 점수: 코너 많을수록 (모양 다양), 이미 쓴 블록 · 같은 구는 빼기
  fit.sort((a, b) => b.corners - a.corners || a.key.localeCompare(b.key));
  // 1차: 클래스 안에서 블록 · 구 겹치지 않게, 2차: 모자라면 다른 클래스가 쓴 곳도 (크기가 달라 다른 코스)
  const pick = [];
  const gus = new Set(), mine = new Set();
  for (const pass of [0, 1]) for (const x of fit) {
    if (pick.length >= c.count) break;
    // 다 만든 코스의 가장 급한 코너가 클래스 최소 반경보다 작으면 버림 (뾰족한 각의 둥글린 코너)
    if (minRadius(course(x.path, x.scale, c.radius)) < (tier === 'silver' ? 9.5 : 14)) continue;
    if (pick.some((p) => p.key.split('@')[0] === x.key.split('@')[0])) continue;
    if ([...x.members].some((m) => mine.has(m) || (pass === 0 && usedBlocks.has(m)))) continue;
    const gu = guName(x.members);
    if (!gu || gus.has(gu.name)) continue;
    pick.push({ ...x, gu });
    gus.add(gu.name);
    for (const m of x.members) mine.add(m);
  }
  for (const m of mine) usedBlocks.add(m);
  chosen[tier] = pick;
}

const maps = JSON.parse(readFileSync(join(TRACKS, 'maps.json'), 'utf8'));
let made = 0;
const sprintOffers = {};
for (const [tier, picks] of Object.entries(chosen)) {
  const c = CLASSES[tier];
  sprintOffers[tier] = [];
  picks.forEach((x, n) => {
    const eng = x.gu.eng.replace(/-gu$/, '').toLowerCase();
    const id = `seoul-isl-${tier === 'silver' ? 'kart' : tier === 'gold' ? 'gt4' : tier === 'platinum' ? 'gt3' : 'f1'}-${eng}`;
    const points = course(x.path, x.scale, c.radius);
    let km = 0;
    for (let i = 0; i < points.length; i++) km += Math.hypot(points[(i + 1) % points.length][0] - points[i][0], points[(i + 1) % points.length][1] - points[i][1]);
    km = Math.round(km / 10) / 100;
    const name = `${x.gu.name.replace(/구$/, '')} ${c.label === '카트' ? '카트 블록' : '시가지'} 서킷`;
    const doc = {
      id, name, location: `동글서울 ${x.gu.name}`, roads: [], km, roadWidth: c.width, runoff: 3, theme: 'parkland',
      points, scenery: scenery(x.path, x.scale, c.width, made + 7), attribution: '코스: 동글서울 지도 도로 (자체 제작)',
    };
    // 같은 길을 거꾸로 도는 코스 (출발점은 그대로): 코너 순서 · 오르막 내리막이 달라 다른 서킷
    const rev = { ...doc, id: `${id}-rev`, name: `${name} 역방향`, points: [points[0], ...points.slice(1).reverse()] };
    for (const d of [doc, rev]) {
      console.log(JSON.stringify({ tier, id: d.id, name: d.name, km, corners: x.corners, blocks: x.members.size }));
      if (!WRITE) continue;
      writeFileSync(join(TRACKS, `${d.id}.json`), `${JSON.stringify(d)}\n`);
      if (!maps.tiers[tier].includes(d.id)) maps.tiers[tier].push(d.id);
      sprintOffers[tier].push(d.id); // 맵 고르기 · 방 · 랭크전은 30초 목표 스프린트만
      const meta = { id: d.id, name: d.name, location: d.location, km, roads: [] };
      const at = maps.seoul.findIndex((s) => s.id === d.id);
      if (at >= 0) maps.seoul[at] = meta;
      else maps.seoul.push(meta);
    }
    made++;
  });
}
if (WRITE) {
  maps.offer = { ...sprintOffers, silver: maps.offer.silver }; // 카트는 racing-kart-circuits.mjs 몫
  writeFileSync(join(TRACKS, 'maps.json'), `${JSON.stringify(maps, null, 2)}\n`);
}
console.log(JSON.stringify({ candidates: cands.size, blocks: ok.length, made }));
