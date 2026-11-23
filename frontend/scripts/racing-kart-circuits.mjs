// ============================================================
//  동글서울 카트 블록 서킷 (Z 카트 맵 고르기 5곳): 실제 서킷 모양을 카트 크기로 줄여 그 구 자리에 둔다.
//   광진 = 상하이 · 강남 = 바레인 · 서초 = 앨버트 파크 · 용산 = 스즈카 · 노원 = 제다 (이름에는 실제 서킷 이름을 넣지 않음)
//   1. 실제 중심선(world/tracks/data/*.csv)을 예전 카트 코스 칸 비율에 맞게 돌리고 길이를 맞춤
//   2. 모양을 따라가되 카트가 못 도는 코너(반경 < 12 m)는 펴고, 다른 구간끼리는 21 m 이상 떨어지게 밀어 줌 (스즈카 8자 교차만 다리)
//   3. 경치: 예전 코스 자리 둘레 섬 칸(건물 · 숲 · 물)을 새 크기로 키워 깔고, 도로 · 벽 둘레 칸은 비움
//  카드의 코너 수는 실제 서킷 코너 셈(반경 120 m · 틈 25 m)을 축척만큼 줄여 세고, 난이도는 정한 값.
//  실행: node scripts/racing-kart-circuits.mjs [--write]
//   그다음 racing:tracks · racing-validate-tracks --tiers silver --write · racing-ai-laps --tiers silver --write · racing-trackinfo
//  실제 서킷 데이터 출처: world/tracks/data/README.md (TUMFTM LGPL-3.0 · © OpenStreetMap contributors ODbL)
// ============================================================
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SeoulMap, HX, HZ, NX, NZ, T, ZN } from '../src/game/seoulMap.js';

const root = resolve(import.meta.dirname, '..');
const TRACKS = join(root, '../shared/racing-tracks');
const DATA = join(root, 'src/racing/world/tracks/data');
const WRITE = process.argv.includes('--write');

/** 구 → 실제 서킷 · 길이(km) · 난이도. bridge: 8자 교차를 다리로. */
/** 한 바퀴 길이 (km): 2026-11-22 시연용으로 1.0~1.4 → 0.5 (카트 한 바퀴 약 30초, refs refLap 25~29 s). */
const KM = Number(process.env.KART_KM || 0.5);
/** 구마다 길이 (기본 KM). 실험: KART_KM_YONGSAN=0.55 처럼. */
const kmOf = (gu, km = KM) => Number(process.env[`KART_KM_${gu.toUpperCase()}`] || km);
const PLAN = [
  { gu: 'gwangjin', name: '광진', file: 'Shanghai', km: kmOf('gwangjin'), difficulty: 3, credit: 'TUMFTM racetrack-database (LGPL-3.0)' },
  { gu: 'gangnam', name: '강남', file: 'Sakhir', km: kmOf('gangnam', 0.45) /* 0.5~0.7 은 바레인 모양 구간끼리 21 m 안으로 붙음 */, difficulty: 3, credit: 'TUMFTM racetrack-database (LGPL-3.0)' },
  { gu: 'seocho', name: '서초', file: 'Melbourne', km: kmOf('seocho'), difficulty: 2, credit: '© OpenStreetMap contributors (ODbL)' },
  { gu: 'yongsan', name: '용산', file: 'Suzuka', km: kmOf('yongsan'), difficulty: 5, bridge: true, credit: 'TUMFTM racetrack-database (LGPL-3.0)' },
  { gu: 'nowon', name: '노원', file: 'Jeddah', km: kmOf('nowon'), difficulty: 5, credit: '© OpenStreetMap contributors (ODbL)' },
];
/** 새 코스 id (예전 기록과 섞이지 않게 새 id): 예전 `seoul-isl-kart-<gu>` · `…-rev` · `…-v2`(1.0~1.4 km) 는 지움. */
export const kartId = (gu) => `seoul-isl-kart-${gu}-v3`;
/** 지울 예전 id (이 구의 예전 코스들). */
const oldIds = (gu) => [`seoul-isl-kart-${gu}`, `seoul-isl-kart-${gu}-rev`, `seoul-isl-kart-${gu}-v2`];
const WIDTH = 10, RUNOFF = 3;
const RMIN = 12; // 카트 최소 반경 (검사 9 m, racing-island-courses 카트 11 m)
const SEP = (WIDTH / 2 + RUNOFF) * 2 + 5; // 서로 다른 구간 사이 (checkTrack 간격 20 m + 1)
const BRIDGE_H = 7, BRIDGE_RAMP = Number(process.env.KART_RAMP || 60); // 다리 높이 (m) · 꼭대기에서 바닥까지 (m) — 0.5 km 코스라 100 → 60 (100 이면 오르막이 다른 구간에 붙음)

const STEP = 2.5;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const len = (p) => p.reduce((s, q, i) => s + dist(q, p[(i + 1) % p.length]), 0);
function resample(p, step) {
  const out = [];
  let carry = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], l = dist(a, b);
    let t = carry;
    while (t < l) { out.push([a[0] + ((b[0] - a[0]) * t) / l, a[1] + ((b[1] - a[1]) * t) / l]); t += step; }
    carry = t - l;
  }
  return out;
}
const scaleTo = (p, km) => { const s = (km * 1000) / len(p); return p.map(([x, z]) => [x * s, z * s]); };
/** CSV (x 동, y 북) → [x, z] (z 남). */
const csv = (f) => readFileSync(join(DATA, `${f}.csv`), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const [x, y] = l.split(',').map(Number); return [x, -y]; });

function crossings(p) {
  const n = p.length, out = [];
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = p[i], b = p[(i + 1) % n], c = p[j], d = p[(j + 1) % n];
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (Math.abs(den) < 1e-9) continue;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t >= 0 && t < 1 && u >= 0 && u < 1) out.push({ i, j, at: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] });
  }
  return out;
}

/** 예전 코스 칸 비율(가로 / 세로)에 가장 잘 맞는 각으로 돌림. */
function fitRotation(p, aspect) {
  let best = 0, bs = Infinity;
  for (let d = 0; d < 180; d++) {
    const t = (d * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    const r = p.map(([x, z]) => [x * c - z * s, x * s + z * c]);
    const xs = r.map((v) => v[0]), zs = r.map((v) => v[1]);
    const score = Math.abs(Math.log((Math.max(...xs) - Math.min(...xs)) / (Math.max(...zs) - Math.min(...zs)) / aspect));
    if (score < bs) { bs = score; best = t; }
  }
  const c = Math.cos(best), s = Math.sin(best);
  return p.map(([x, z]) => [x * c - z * s, x * s + z * c]);
}

/**
 * 실제 모양 T 를 따라가며 (끌림) 반경 < RMIN 은 펴고 (곡률) 다른 구간끼리는 SEP 이상 밀고 (교차 둘레는 빼고 — 다리)
 * 점 간격 2.5 m (용수철) · 매번 Taubin 으로 떨림을 지움 → 8 m 로 솎아 Catmull-Rom 으로 다시, 길이는 목표로.
 */
function relax(real, km) {
  const T0 = resample(scaleTo(real, km), STEP), n = T0.length;
  const cross = crossings(T0).map((c) => c.at);
  let q = T0.map((v) => [...v]);
  const ITS = 5000;
  for (let it = 0; it < ITS; it++) {
    const pull = it < ITS * 0.6 ? 0.01 : 0.0015;
    const d = q.map(() => [0, 0]);
    const add = (i, x, z) => { d[i][0] += x; d[i][1] += z; };
    for (let i = 0; i < n; i++) {
      const p = q[i];
      add(i, (T0[i][0] - p[0]) * pull, (T0[i][1] - p[1]) * pull);
      const a = q[(i - 2 + n) % n], c = q[(i + 2) % n];
      const ar = Math.abs((p[0] - a[0]) * (c[1] - a[1]) - (p[1] - a[1]) * (c[0] - a[0]));
      const R = ar < 1e-9 ? 1e5 : (dist(a, p) * dist(p, c) * dist(a, c)) / (2 * ar);
      if (R < RMIN * 1.15) {
        const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        add(i, (mx - p[0]) * 0.35, (mz - p[1]) * 0.35);
        add((i - 2 + n) % n, (p[0] - mx) * 0.08, (p[1] - mz) * 0.08);
        add((i + 2) % n, (p[0] - mx) * 0.08, (p[1] - mz) * 0.08);
      }
      const nx = q[(i + 1) % n], l = dist(p, nx) || 1e-6, f = ((l - STEP) / l) * 0.25;
      add(i, (nx[0] - p[0]) * f, (nx[1] - p[1]) * f);
      add((i + 1) % n, -(nx[0] - p[0]) * f, -(nx[1] - p[1]) * f);
    }
    const grid = new Map(), cell = (x, z) => `${Math.floor(x / SEP)},${Math.floor(z / SEP)}`;
    q.forEach((v, i) => { const k = cell(v[0], v[1]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
    for (let i = 0; i < n; i++) {
      const [x, z] = q[i];
      if (cross.some((c) => dist(c, q[i]) < BRIDGE_RAMP * 0.5)) continue;
      const gx = Math.floor(x / SEP), gz = Math.floor(z / SEP);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) for (const j of grid.get(`${gx + ox},${gz + oz}`) ?? []) {
        if (Math.min(Math.abs(i - j), n - Math.abs(i - j)) * STEP < SEP * 3) continue;
        const dd = dist(q[i], q[j]);
        if (dd < SEP && dd > 1e-6) { const f = ((SEP - dd) / dd) * 0.25; add(i, (x - q[j][0]) * f, (z - q[j][1]) * f); }
      }
    }
    q = q.map((v, i) => [v[0] + d[i][0], v[1] + d[i][1]]);
    for (const lam of [0.5, -0.53]) q = q.map((v, i) => { const a = q[(i - 1 + n) % n], c = q[(i + 1) % n]; return [v[0] + lam * ((a[0] + c[0]) / 2 - v[0]), v[1] + lam * ((a[1] + c[1]) / 2 - v[1])]; });
  }
  const c = resample(q, 8), m = c.length, out = [];
  for (let i = 0; i < m; i++) {
    const p0 = c[(i - 1 + m) % m], p1 = c[i], p2 = c[(i + 1) % m], p3 = c[(i + 2) % m];
    for (let k = 0; k < 8; k++) {
      const t = k / 8, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  // 마무리 뒤에도 남은 급한 곳 (5 m 세 점 반경 < RMIN - 1): 그 둘레만 펴고 길이 다시
  let r = resample(scaleTo(out, km), STEP);
  for (let pass = 0; pass < 40 && minRadius(r) < RMIN - 1; pass++) {
    const k = r.length;
    for (let it = 0; it < 20; it++) {
      const bad = new Uint8Array(k);
      for (let i = 0; i < k; i++) {
        const a = r[(i - 2 + k) % k], b = r[i], c = r[(i + 2) % k];
        const ar = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
        if (ar > 1e-9 && (dist(a, b) * dist(b, c) * dist(a, c)) / (2 * ar) < RMIN) for (let o = -4; o <= 4; o++) bad[(i + o + k) % k] = 1;
      }
      r = r.map((v, i) => (bad[i] ? [(r[(i - 1 + k) % k][0] + v[0] * 2 + r[(i + 1) % k][0]) / 4, (r[(i - 1 + k) % k][1] + v[1] * 2 + r[(i + 1) % k][1]) / 4] : v));
    }
    r = resample(scaleTo(r, km), STEP);
  }
  return r;
}

/** 실제 코너 셈(tests/racing/trackInfo: 반경 < 120 m 이 이어진 구간, 25 m 안 끊김은 하나, 방향 변화 ≥ 20°)을 축척 sc 만큼. */
function corners(points, sc) {
  // 축척만큼 줄인 기준이 카트 최소 반경(RMIN)보다 작아지면 코너를 하나도 못 셈 (0.5 km 코스) → 카트 크기 바닥값
  const step = Math.max(STEP, 5 * Math.min(1, sc * 2)), p = resample(points, step), n = p.length, W = 4;
  const tightR = Math.max(120 * sc, RMIN * 4), joinGap = Math.max(25 * sc, 10);
  const radius = p.map((_, i) => {
    const a = p[(i - W + n) % n], b = p[i], c = p[(i + W) % n];
    const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    const d = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
    return d < 1e-4 ? 1e5 : (W * step) / d;
  });
  const heading = (i) => Math.atan2(p[(i + 1) % n][1] - p[i][1], p[(i + 1) % n][0] - p[i][0]);
  const start = radius.reduce((b, r, i) => (r > radius[b] ? i : b), 0);
  let count = 0, inCorner = false, gap = 0, turn = 0;
  for (let k = 0; k <= n; k++) {
    const i = (start + k) % n;
    if (radius[i] < tightR) {
      if (!inCorner) { inCorner = true; turn = 0; }
      gap = 0;
      const dh = heading(i) - heading((i - 1 + n) % n);
      turn += Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh)));
    } else if (inCorner && (gap += step) > joinGap) {
      inCorner = false;
      if (turn >= (20 * Math.PI) / 180) count++;
    }
  }
  return count;
}

/** 5 m 간격 세 점 반경 중 가장 작은 값 (tests/racingSeoulCourses 와 같은 검사). */
function minRadius(points) {
  const p = points.filter((_, i) => i % 2 === 0);
  let min = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
    const ar = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    if (ar > 1e-6) min = Math.min(min, (dist(a, b) * dist(b, c) * dist(a, c)) / (2 * ar));
  }
  return min;
}

/** 출발선: 가장 긴 곧은 구간 가운데로 0번을 옮김 (다리 · 교차에서 먼 곳). */
function startOnStraight(p) {
  const n = p.length;
  const head = (i) => Math.atan2(p[(i + 1) % n][1] - p[i][1], p[(i + 1) % n][0] - p[i][0]);
  let best = 0, bestLen = 0, run = 0, runStart = 0;
  for (let i = 0; i < n * 2; i++) {
    const dh = Math.abs(Math.atan2(Math.sin(head((i + 1) % n) - head(i % n)), Math.cos(head((i + 1) % n) - head(i % n))));
    if (dh < 0.012) { if (!run) runStart = i; run++; if (run > bestLen && run <= n) { bestLen = run; best = runStart + Math.floor(run * 0.55); } } else run = 0;
  }
  const s = best % n;
  return [...p.slice(s), ...p.slice(0, s)];
}

/** 8자 교차: 나중에 지나는 쪽을 다리로 (꼭대기 BRIDGE_H, 양쪽 BRIDGE_RAMP m 에 걸쳐 매끄럽게). 높이 없으면 null. */
function bridgeHeights(p) {
  const cs = crossings(p);
  if (!cs.length) return null;
  const n = p.length, h = new Array(n).fill(0);
  for (const c of cs) {
    const up = c.j, span = Math.round(BRIDGE_RAMP / STEP);
    for (let k = -span; k <= span; k++) {
      const t = 1 - Math.abs(k) / span, s = t * t * (3 - 2 * t);
      const i = (up + k + n) % n;
      h[i] = Math.max(h[i], Math.round(BRIDGE_H * s * 100) / 100);
    }
  }
  return h;
}

// ---- 섬 지도 경치 ----
const map = new SeoulMap();
const N = NX * NZ;
const islandRoad = new Uint8Array(N);
for (let i = 0; i < N; i++) islandRoad[i] = map.roadClass[i] > 0 && map.tile[i] !== T.WATER ? 1 : 0;
const idx = (x, z) => z * NX + x;
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** 예전 코스 칸 축척: 숲 칸 고리 폭 = 0.84 칸 (racing-island-courses ring(0.08)), 없으면 건물 0.72 칸. */
function oldScale(c) {
  const f = c.scenery.forests[0];
  if (f) return (f[2] - f[0]) / 0.84;
  const b = c.scenery.buildings[0];
  return (b[4] - b[2]) / 0.72;
}

/**
 * 경치: 예전 코스 둘레 칸들을 새 축척 sc 로 (예전 코스 중심 칸 = 새 코스 중심), 도로 · 벽에서 clear m 안 칸은 비움.
 * 칸 → m: (x - HX) * sc (racing-island-courses 와 같은 식) 라서 코스 점도 같은 틀로 옮긴다.
 */
function scenery(points, centerTile, sc, seed) {
  const R = rng(seed);
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  const pad = 70;
  const x0 = Math.max(0, Math.floor((Math.min(...xs) - pad) / sc + HX)), x1 = Math.min(NX - 1, Math.ceil((Math.max(...xs) + pad) / sc + HX));
  const z0 = Math.max(0, Math.floor((Math.min(...zs) - pad) / sc + HZ)), z1 = Math.min(NZ - 1, Math.ceil((Math.max(...zs) + pad) / sc + HZ));
  const clear = WIDTH / 2 + RUNOFF + 6;
  const grid = new Map(), G = 20;
  points.forEach((p) => { const k = `${Math.floor(p[0] / G)},${Math.floor(p[1] / G)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); });
  const nearRoad = (x, z, r) => {
    const gx = Math.floor(x / G), gz = Math.floor(z / G), reach = Math.ceil(r / G);
    for (let ox = -reach; ox <= reach; ox++) for (let oz = -reach; oz <= reach; oz++) for (const p of grid.get(`${gx + ox},${gz + oz}`) ?? []) if (Math.hypot(p[0] - x, p[1] - z) < r) return true;
    return false;
  };
  const W = (v, h) => Math.round((v - h) * sc * 10) / 10;
  const buildings = [], forests = [], water = [];
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const i = idx(x, z);
    if (islandRoad[i]) continue;
    const tile = map.tile[i], zone = map.zone[i];
    // 칸 가운데 · 네 모서리 중 하나라도 도로 · 벽 둘레면 비움 (칸이 커서 가운데만 보면 모서리가 길에 걸침)
    const cx = (x + 0.5 - HX) * sc, cz = (z + 0.5 - HZ) * sc;
    if (nearRoad(cx, cz, clear + sc * 0.71)) continue;
    const ring = (inset) => [W(x + inset, HX), W(z + inset, HZ), W(x + 1 - inset, HX), W(z + inset, HZ), W(x + 1 - inset, HX), W(z + 1 - inset, HZ), W(x + inset, HX), W(z + 1 - inset, HZ)];
    if (tile === T.WATER) water.push(ring(0));
    else if (zone === ZN.PARK || zone === ZN.FOREST || tile === T.GRASS) forests.push(ring(0.08));
    else buildings.push([Math.round(10 + R() * 36), 0, ...ring(0.14)]);
  }
  return { attribution: '경치: 동글서울 지도 (자체 제작)', buildings, forests, water, parking: [], roads: [] };
}

// ---- 만들기 ----
const maps = JSON.parse(readFileSync(join(TRACKS, 'maps.json'), 'utf8'));
const rows = [];
const made = [];
PLAN.forEach((m, n) => {
  // 경치 칸 축척 · 자리는 남아 있는 예전 코스 파일에서 (처음 섬 코스 → v2 → 지금 id 순)
  const oldId = [...oldIds(m.gu), kartId(m.gu)].find((id) => existsSync(join(TRACKS, `${id}.json`)));
  const old = JSON.parse(readFileSync(join(TRACKS, `${oldId}.json`), 'utf8'));
  const sc0 = old.scenery.forests.length || old.scenery.buildings.length ? oldScale(old) : 20;
  const oxs = old.points.map((p) => p[0]), ozs = old.points.map((p) => p[1]);
  const oldBox = [Math.max(...oxs) - Math.min(...oxs), Math.max(...ozs) - Math.min(...ozs)];
  const oldCenter = [(Math.max(...oxs) + Math.min(...oxs)) / 2, (Math.max(...ozs) + Math.min(...ozs)) / 2];
  const centerTile = [oldCenter[0] / sc0 + HX, oldCenter[1] / sc0 + HZ];
  const real = csv(m.file);
  let course = startOnStraight(relax(fitRotation(real, oldBox[0] / oldBox[1]), m.km));
  const xs = course.map((p) => p[0]), zs = course.map((p) => p[1]);
  const box = [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
  // 새 코스 중심 = 예전 코스 중심 칸
  // 축척은 섬 칸 한 칸 = 12 m 쯤 (건물 · 숲이 카트 크기에 맞게): 코스가 커진 만큼 둘레 칸을 더 넓게 깐다
  const sc = Math.max(sc0, 12);
  const mid = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...zs) + Math.min(...zs)) / 2];
  const at = [(centerTile[0] - HX) * sc, (centerTile[1] - HZ) * sc];
  course = course.map(([x, z]) => [Math.round((x - mid[0] + at[0]) * 10) / 10, Math.round((z - mid[1] + at[1]) * 10) / 10]);
  const heights = m.bridge ? bridgeHeights(course) : null;
  const km = Math.round(len(course) / 10) / 100;
  const sc1 = (km * 1000) / len(real);
  const card = { corners: corners(course, sc1), difficulty: m.difficulty };
  const doc = {
    id: kartId(m.gu), name: `${m.name} 카트 블록 서킷`, location: `동글서울 ${m.name}구`, roads: [], km, roadWidth: WIDTH, runoff: RUNOFF, theme: 'parkland',
    points: course, ...(heights ? { heights } : {}), card,
    scenery: scenery(course, centerTile, sc, n + 41),
    attribution: `코스: 동글서울 지도 도로 (자체 제작) · 모양: 실제 서킷 중심선 ${m.credit}`,
  };
  rows.push({ id: doc.id, km, corners: card.corners, difficulty: m.difficulty, minR: Math.round(minRadius(course) * 10) / 10, box: `${Math.round(box[0])}×${Math.round(box[1])}`, scale: `${sc0.toFixed(1)}→${sc.toFixed(1)} m/칸`, bridge: heights ? crossings(course).length : 0, scenery: doc.scenery.buildings.length + doc.scenery.forests.length });
  made.push({ m, doc, oldId });
});
console.table(rows);

if (WRITE) {
  for (const { m, doc, oldId } of made) {
    writeFileSync(join(TRACKS, `${doc.id}.json`), `${JSON.stringify(doc)}\n`);
    const gone = oldIds(m.gu).filter((id) => id !== doc.id);
    for (const id of gone) if (existsSync(join(TRACKS, `${id}.json`))) unlinkSync(join(TRACKS, `${id}.json`));
    const drop = (id) => id === doc.id || gone.includes(id);
    const meta = { id: doc.id, name: doc.name, location: doc.location, km: doc.km, roads: [] };
    maps.seoul = maps.seoul.filter((s) => !drop(s.id));
    maps.seoul.push(meta);
    maps.tiers.silver = maps.tiers.silver.filter((id) => !drop(id));
    maps.offer.silver = (maps.offer.silver ?? []).filter((id) => !drop(id));
    // 다른 클래스로 혼자 달리는 카트 코스 (casual) 도 새 id 로
    for (const t of Object.keys(maps.casual ?? {})) maps.casual[t] = maps.casual[t].map((id) => (gone.includes(id) ? doc.id : id));
    void oldId;
  }
  // 맵 고르기 순서 = PLAN 순서, 기록 맵 목록 맨 앞
  const ids = made.map((x) => x.doc.id);
  maps.tiers.silver = [...ids, ...maps.tiers.silver];
  maps.offer.silver = [...ids, ...maps.offer.silver];
  // 섬 지도 카트 코스 중 맵 고르기에 없는 성북도 역방향은 지움
  for (const id of [...maps.tiers.silver]) if (/^seoul-isl-kart-.*-rev$/.test(id)) {
    maps.tiers.silver = maps.tiers.silver.filter((x) => x !== id);
    maps.seoul = maps.seoul.filter((s) => s.id !== id);
    if (existsSync(join(TRACKS, `${id}.json`))) unlinkSync(join(TRACKS, `${id}.json`));
  }
  writeFileSync(join(TRACKS, 'maps.json'), `${JSON.stringify(maps, null, 2)}\n`);
  console.log('wrote', ids.join(', '));
}
