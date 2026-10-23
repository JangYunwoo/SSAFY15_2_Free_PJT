// ============================================================
//  2호선 트램 경로 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  실제 2호선 본선(shared/seoul-line2.src.json, OSM)을 섬 좌표로 바꿔 땅 위 트램 경로로:
//   - 도로 위: 실제 경로 근처(NEAR_R 칸 안) 도로가 있으면 (더 먼 도로로 끌어오면 경로가 도로와 실제 자리 사이를 오락가락함) 그 도로 중심선을 따라감 (도로망 최단 경로로 이음)
//       방향마다 궤도 한 줄 = 중심선에서 TRACK_OFFSET (4차선 안쪽 차선 · 2차선 차선 가운데) · 도로 폭은 그대로
//       이어 보니 너무 돌아가거나(DETOUR) 붙은 도로보다 MAX_DEV 넘게 더 벗어나면 그 토막은 잔디 궤도
//   - 잔디 궤도: 도로가 없는 구간 · 도시고속도로 위 구간은 고속도로 옆으로 비켜서 (트램은 고속도로 차선을 안 씀)
//   - 한강 트램 다리: 당산철교·잠실철교 (한강 물 + 강가 BANK 칸은 다리 높이, 그 밖 RAMP 칸 비탈) · 한강 도로 다리와 BRIDGE_GAP 칸 띄움
//   - 정류장: 실제 역에서 가장 가까운 땅 높이 경로 옆 길가(연석 쪽) 승강장
//   - 교차로: 트램이 지나가는 도로 교차점 (나중에 신호등이 쓰는 자리 · tramJunctionAt)
//  트램은 차·주민과 부딪히지 않음 (충돌체 없음) · 예약대·포털 없음 (도로와 평면으로 만남)
// ============================================================
import { geo, NX, NZ, HX, HZ, T, WK, ZN } from './mapConst.js';
import { segDist, rasterizeRoad } from './roadData.js';
import { selfCrossings, surfacesNearSample } from './railPlan.js';
import { BRIDGE_H, PIER_R, PIER_BANK_GAP } from './bridgePiers.js';
import { RESIDENCES, residenceLotBounds } from '../data/residences.js';

export const TRAM_STEP = 0.5;      // 샘플 간격 (칸)
export const TRACK_OFFSET = 0.48;  // 경로 중심선 → 방향별 궤도 가운데
export const RAIL_GAUGE = 0.34;    // 궤도 한 줄의 레일 두 가닥 사이
const NEAR_R = 4.5, SHORT_GRASS = 6, SHORT_ROAD = 8, ANCHOR = 8, DETOUR = 1.5, MAX_DEV = 2.5; // 칸 · ANCHOR 는 샘플 수 · MAX_DEV: 붙은 도로가 실제 경로에서 떨어진 만큼보다 더 벗어나는 한도
const EXP_HIT = 2.5, EXP_CLEAR = 3.6;  // 고속도로 중심선에서 이 안이면 고속도로 위 · 잔디 궤도는 이만큼 비켜 놓음
const BRIDGE_GAP = 3, TRAM_HALF = 1.2; // 한강 도로 다리 상판과 트램 다리 사이 · 트램 다리 반폭
const BANK = 10, RAMP = 10, MIN_RAMP = 5; // 한강 물 앞뒤로 다리 높이 유지 · 비탈 · 차도 앞이라 줄인 비탈의 최소 (샘플 수)
const EASE = 24;                       // 비탈 밖 땅 위에서 트램 다리 자리(한강 도로 다리 옆으로 비킨 만큼)로 천천히 옮겨 가는 길이 (샘플 수)
const STOP_R = 14;                     // 정류장: 실제 역에서 이 안의 경로 옆
const STOP_BEND = 0.35;                // 정류장 자리: 앞뒤 3칸 사이 방향이 이보다 덜 꺾인 곳 (라디안, 약 20°)
const CURVE_STEP = 1.5;                // 모서리를 둥글게 할 때 점 간격 (클수록 굽이가 완만)
const FAIR = 4, FAIR_ITER = 6;          // 마지막 다듬기: 앞뒤 샘플 수 · 되풀이 횟수
const EXP_CROSS = 0.9;                 // 고속도로와 이만큼(라디안, 약 50°) 넘게 엇갈리면 건너는 곳 (띄우지 않음)
const GRASS_PUSH = 9;                  // 잔디 궤도가 부지·물·고속도로에서 옆으로 비키는 최대 거리 (칸, 코엑스처럼 큰 부지도 돌아가게)

const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const key = (p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;

// 닫힌 선을 step 간격으로 (점마다 종류 kind 를 따라감)
function resample(pts, step, closed = true) {
  const src = closed ? [...pts, pts[0]] : pts, out = [];
  let carry = 0;
  for (let i = 1; i < src.length; i++) {
    const a = src[i - 1], b = src[i], L = len(a, b);
    let d = carry;
    while (d < L) { const u = d / L; out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, b[2]]); d += step; }
    carry = d - L;
  }
  return out;
}
// 닫힌 선 Chaikin (모서리를 둥글게 · 종류는 가까운 쪽)
function chaikin(pts, iter) {
  let p = pts;
  for (let n = 0; n < iter; n++) {
    const q = [];
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2]], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, b[2]]); }
    p = q;
  }
  return p;
}
// 되돌아 붙는 짧은 고리 지우기 (도로망을 따라가다 막다른 가지에 들어갔다 나온 곳)
function eraseLoops(pts, window = 120) {
  const out = [];
  for (const p of pts) {
    for (let j = Math.max(0, out.length - window); j < out.length - 3; j++) if (len(out[j], p) < 0.35) { out.length = j; break; }
    out.push(p);
  }
  return out;
}

// 스스로 엇갈리는 짧은 고리(도로 구간과 잔디 구간이 바뀌는 곳에서 생긴 갈고리) 잘라내기: 선분 i 와 j(i 뒤 window 안)가 엇갈리면 그 사이를 버림
function cutLoops(pts, window = 160) {
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let pass = 0; pass < 20; pass++) {
    let cut = false;
    for (let i = 0; i < pts.length - 3 && !cut; i++) for (let j = i + 2; j < Math.min(pts.length - 1, i + window); j++) {
      const a = pts[i], b = pts[i + 1], c = pts[j], d = pts[j + 1];
      if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) { pts.splice(i + 1, j - i); cut = true; break; }
    }
    if (!cut) break;
  }
  return pts;
}

// 도로망 그래프: 꼭짓점 = 도로 점 + 도로끼리 엇갈리는 점(평면 교차) · 다른 도로 띠 옆에서 끝난 길 끝은 그 도로로 짧게 이음 (T자)
//  roads.json 은 교차를 그림(거리장)으로만 합치고 점을 공유하지 않아서 직접 나눔
function roadGraph(roads) {
  const lines = roads.map((r) => r.points.map((p) => p.slice()));
  const cuts = lines.map((L) => L.slice(0, -1).map(() => []));            // 선분마다 나눌 자리 [t, 점]
  const cross = (p, q, r, s) => { const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]); if (Math.abs(d) < 1e-9) return null; const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d, u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d; return t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6 ? [t, u] : null; };
  for (let a = 0; a < lines.length; a++) for (let i = 0; i < lines[a].length - 1; i++) for (let b = a + 1; b < lines.length; b++) for (let j = 0; j < lines[b].length - 1; j++) {
    const p = lines[a][i], q = lines[a][i + 1], r = lines[b][j], s = lines[b][j + 1], h = cross(p, q, r, s);
    if (!h) continue;
    const x = [p[0] + (q[0] - p[0]) * h[0], p[1] + (q[1] - p[1]) * h[0]];
    cuts[a][i].push([h[0], x]); cuts[b][j].push([h[1], x]);
  }
  // T자: 끝이 다른 도로 중심선에서 그 도로 반폭 + 0.8 안이면 붙은 자리(사영점)로 이음
  const links = [];
  lines.forEach((L, a) => { for (const e of [L[0], L.at(-1)]) {
    let best = null;
    lines.forEach((M, b) => { if (a === b) return; for (let j = 0; j < M.length - 1; j++) { const r = M[j], s = M[j + 1], dx = s[0] - r[0], dz = s[1] - r[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((e[0] - r[0]) * dx + (e[1] - r[1]) * dz) / l2)), q = [r[0] + dx * u, r[1] + dz * u], d = len(e, q); if (d < roads[b].halfWidth + 0.8 && (!best || d < best.d)) best = { d, b, j, u, q }; } });
    if (!best) continue;
    if (best.d < 1e-3 && (best.u < 1e-6 || best.u > 1 - 1e-6)) continue; // 이미 같은 점
    if (best.u > 1e-6 && best.u < 1 - 1e-6) cuts[best.b][best.j].push([best.u, best.q]);
    links.push([e, best.u <= 1e-6 ? lines[best.b][best.j] : best.u >= 1 - 1e-6 ? lines[best.b][best.j + 1] : best.q]);
  } });
  const nodes = new Map(), adj = new Map(), segs = [];
  const node = (p) => { const k = key(p); if (!nodes.has(k)) { nodes.set(k, p); adj.set(k, []); } return k; };
  const edge = (p, q, road) => { const a = node(p), b = node(q), w = len(p, q); if (a === b) return; adj.get(a).push([b, w]); adj.get(b).push([a, w]); if (road) segs.push({ a: p, b: q, ka: a, kb: b, road }); }; // T자 이음은 그래프에만 (붙을 선분 후보 아님)
  lines.forEach((L, ri) => { for (let i = 0; i < L.length - 1; i++) { const pts = [L[i], ...cuts[ri][i].sort((x, y) => x[0] - y[0]).map((c) => c[1]), L[i + 1]]; for (let k = 0; k < pts.length - 1; k++) edge(pts[k], pts[k + 1], roads[ri]); } });
  for (const [p, q] of links) edge(p, q, null);
  return { nodes, adj, segs };
}
function projAll(segs, x, z) {
  return segs.map((s) => {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / l2));
    const q = [s.a[0] + dx * u, s.a[1] + dz * u];
    return { d: len(q, [x, z]), q, s };
  });
}
// 선분 위 가장 가까운 점까지 거리² (u = 선분 위 자리)
function segD2(s, x, z) { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / l2)), ex = s.a[0] + dx * u - x, ez = s.a[1] + dz * u - z; return ex * ex + ez * ez; }
function nearestSeg(segs, x, z) {
  let best = null, bd = Infinity;
  for (const s of segs) { const d2 = segD2(s, x, z); if (d2 < bd) { bd = d2; best = s; } }
  return best && projAll([best], x, z)[0];
}
// 다음 닻(anchor)이 붙을 선분: 가까운 후보 몇 개 중 앞 닻에서 도로망으로 가장 싸게 닿는 것 (나란한 두 길 사이를 오가며 돌아가지 않게)
function matchNext(G, A, x, z) {
  const cands = projAll(G.segs, x, z).sort((p, q) => p.d - q.d), dmin = cands[0].d;
  let best = null;
  for (const c of cands.slice(0, 8)) {
    if (c.d > Math.max(NEAR_R, dmin + 2)) break;
    const path = shortest(G, A, c);
    if (!path) continue;
    const L = path.reduce((s, p, i) => (i ? s + len(path[i - 1], p) : 0), 0), cost = L + 2 * c.d;
    if (!best || cost < best.cost) best = { ...c, path, cost };
  }
  return best;
}
// 선분 위 점 A → 선분 위 점 B 최단 경로 (점 목록)
function shortest(G, A, B) {
  if (A.s === B.s) return [A.q, B.q];
  const dist = new Map(), prev = new Map(), heap = [];
  const push = (d, k) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let s = i; if (a < heap.length && heap[a][0] < heap[s][0]) s = a; if (b < heap.length && heap[b][0] < heap[s][0]) s = b; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return t; };
  for (const [k, p] of [[A.s.ka, A.s.a], [A.s.kb, A.s.b]]) { const d = len(A.q, p); if (d < (dist.get(k) ?? Infinity)) { dist.set(k, d); prev.set(k, null); push(d, k); } }
  const goal = new Map([[B.s.ka, len(B.q, B.s.a)], [B.s.kb, len(B.q, B.s.b)]]);
  let best = Infinity, end = null;
  while (heap.length) {
    const [d, k] = pop();
    if (d > (dist.get(k) ?? Infinity) || d >= best) continue;
    if (goal.has(k) && d + goal.get(k) < best) { best = d + goal.get(k); end = k; }
    for (const [j, w] of G.adj.get(k)) if (d + w < (dist.get(j) ?? Infinity)) { dist.set(j, d + w); prev.set(j, k); push(d + w, j); }
  }
  if (!end) return null;
  const ks = []; for (let k = end; k; k = prev.get(k)) ks.push(k);
  return [A.q, ...ks.reverse().map((k) => G.nodes.get(k)), B.q];
}

// 트램 경로 계획: roads = roads.json 의 roads · src = seoul-line2.src.json · stops = TRAM_STOPS
// 순환선 남북 넓히기: 섬에 지하철이 2호선 하나뿐이라 실제보다 조금 크게 · 한강 가운데(STRETCH_Z)에서 북쪽은 북쪽 끝이 NORTH 칸, 남쪽은 남쪽 끝이 SOUTH 칸 더 바깥으로 (그 사이는 비례)
//  실제 경로 북쪽 끝 z≈-5 (시청~동대문) · 남쪽 끝 z≈123 (사당~강남) · 동서는 그대로
export const LOOP_STRETCH = Object.freeze({ center: 40, north: 3, south: 8, zNorth: -5, zSouth: 123 });
export function tramGeo(lon, lat) {
  const [x, z] = geo(lon, lat), { center: c, north, south, zNorth, zSouth } = LOOP_STRETCH;
  return [x, z < c ? c + (z - c) * (1 + north / (c - zNorth)) : c + (z - c) * (1 + south / (zSouth - c))];
}

export function planTram(m, roads, src, stops, detours = []) {
  const tileOf = (x, z) => { const tx = Math.floor(x + HX), tz = Math.floor(z + HZ); return tx < 0 || tz < 0 || tx >= NX || tz >= NZ ? -1 : tz * NX + tx; };
  const hanAt = (x, z) => { const k = tileOf(x, z); return k >= 0 && (m.tile[k] === T.WATER || m.tile[k] === T.BRIDGE) && m.wk[k] === WK.HAN; };
  const usable = roads.filter((r) => !['bridge', 'skyway'].includes(r.kind) && r.grade !== 'expressway' && !r.name.includes('출입구'));
  const express = roads.filter((r) => r.grade === 'expressway');
  const G = roadGraph(usable), expG = roadGraph(express);
  // 1) 실제 경로 0.5칸 샘플 + 구간 종류
  let base = src.line.map(([lon, lat]) => { const [x, z] = tramGeo(lon, lat); return [x, z, 'real']; });
  for (const d of detours) { // 실제 경로 대신 지나는 길: 첫 점·끝 점에서 가장 가까운 실제 점 사이를 바꿈
    const near = (p) => base.reduce((b, q, i) => (len(q, p) < len(base[b], p) ? i : b), 0), a = near(d.via[0]), e = near(d.via.at(-1));
    const via = d.via.map(([x, z]) => [x, z, 'real']);
    base = a <= e ? [...base.slice(0, a), ...via, ...base.slice(e + 1)] : [...via, ...base.slice(e + 1, a)];
  }
  const real = resample(base, TRAM_STEP);
  const n = real.length;
  const cls = real.map(([x, z]) => {
    if (hanAt(x, z)) return 'han';
    const u = nearestSeg(G.segs, x, z), e = expG.segs.length ? nearestSeg(expG.segs, x, z) : null;
    if (e && e.d <= EXP_HIT && (!u || e.d < u.d)) return 'grass';
    return u && u.d <= NEAR_R ? 'road' : 'grass';
  });
  const runsOf = () => { const out = []; let s = 0; while (s < n && cls[s] === cls[(s - 1 + n) % n]) s++; if (s === n) return [{ c: cls[0], i: 0, len: n }]; for (let k = 0; k < n;) { const i = (s + k) % n; let L = 1; while (L < n - k && cls[(i + L) % n] === cls[i]) L++; out.push({ c: cls[i], i, len: L }); k += L; } return out; };
  // 짧은 잔디 구간(SHORT_GRASS 칸 미만)은 도로에 붙임 · 한강 앞뒤 BANK+RAMP 는 트램 다리 (강가·비탈)
  for (const r of runsOf()) if (r.c === 'grass' && r.len * TRAM_STEP < SHORT_GRASS) for (let k = 0; k < r.len; k++) cls[(r.i + k) % n] = 'road';
  for (const r of runsOf()) if (r.c === 'road' && r.len * TRAM_STEP < SHORT_ROAD) for (let k = 0; k < r.len; k++) cls[(r.i + k) % n] = 'grass'; // 잔디 사이 짧은 도로 토막은 잔디로 (오락가락하지 않게)
  const bridgeCore = new Uint8Array(n);
  for (const r of runsOf()) if (r.c === 'han') for (let k = -BANK; k < r.len + BANK; k++) bridgeCore[(r.i + k + n) % n] = 1;
  for (let i = 0; i < n; i++) if (bridgeCore[i]) cls[i] = 'bridge';
  for (const r of runsOf()) if (r.c === 'bridge') for (const [a, b] of [[r.i - RAMP, r.i], [r.i + r.len, r.i + r.len + RAMP]]) for (let k = a; k < b; k++) cls[(k + n) % n] = 'bridge';
  // 비탈 밖 땅 위 이음(EASE, 높이 0): 잔디 구간과 짧은 도로 토막(SHORT_ROAD×2 미만)만 · 긴 도로 구간은 그대로 도로 위
  const runAt = new Map(); for (const r of runsOf()) for (let k = 0; k < r.len; k++) runAt.set((r.i + k) % n, r);
  for (const r of runsOf()) if (r.c === 'bridge') for (const [a, b] of [[r.i - EASE, r.i], [r.i + r.len, r.i + r.len + EASE]]) for (let k = a; k < b; k++) {
    const q = (k + n) % n, run = runAt.get(q);
    if (run.c === 'grass' || (run.c === 'road' && run.len * TRAM_STEP < SHORT_ROAD * 2)) cls[q] = 'bridge';
  }

  // 2) 구간마다 모양
  const report = { roadRuns: 0, detourToGrass: [], shifted: 0 };
  const pieces = []; // 도로 경로가 부지(광장 등) 안을 지나면 그 토막은 잔디 궤도로 (실제 경로 따라 비킴)
  for (const r of runsOf()) {
    const idx = Array.from({ length: r.len }, (_, k) => (r.i + k) % n), pts = idx.map((i) => real[i]);
    if (r.c === 'road') {
      report.roadRuns++;
      const anchors = []; for (let k = 0; k < r.len; k += ANCHOR) anchors.push(k); if (anchors.at(-1) !== r.len - 1) anchors.push(r.len - 1);
      let out = [], A = null;
      for (let a = 0; a < anchors.length - 1; a++) {
        const k0 = anchors[a], k1 = anchors[a + 1];
        if (!A) A = nearestSeg(G.segs, pts[k0][0], pts[k0][1]);
        const B = matchNext(G, A, pts[k1][0], pts[k1][1]);
        let path = B?.path || null;
        const realLen = (k1 - k0) * TRAM_STEP, span = pts.slice(k0, k1 + 1);
        const pathLen = path ? path.reduce((s, p, i) => (i ? s + len(path[i - 1], p) : 0), 0) : Infinity;
        const dev = path ? Math.max(...path.map((p) => Math.min(...span.map((q) => len(p, q))))) : Infinity;
        if (!path || pathLen > realLen * DETOUR + 3 || dev > Math.max(A.d, B.d) + MAX_DEV || path.some(([x, z]) => { const k = tileOf(x, z); return k >= 0 && (m.zone[k] === ZN.LANDMARK || m.zone[k] === ZN.PARK); })) { report.detourToGrass.push([+pts[k0][0].toFixed(1), +pts[k0][1].toFixed(1)]); out.push(...span.map((p) => [p[0], p[1], 'grass'])); A = null; continue; }
        out.push(...path.map((p) => [p[0], p[1], 'road']));
        A = B;
      }
      pieces.push(out);
    } else if (r.c === 'grass') {
      pieces.push(pts.map((p) => [p[0], p[1], 'grass']));
    } else {
      // 한강 트램 다리: 한강 도로 다리 상판과 BRIDGE_GAP 칸 넘게 (동쪽으로) · 비키는 양은 구간 끝으로 갈수록 줄여 이어지게
      const need = pts.map(([x, z]) => {
        let dx = 0;
        for (const b of m.bridgeInfo) if (z > b.z0 - 2 && z < b.z1 + 2 && x > b.x0 - BRIDGE_GAP - TRAM_HALF && x < b.x1 + BRIDGE_GAP + TRAM_HALF) dx = Math.max(dx, b.x1 + BRIDGE_GAP + TRAM_HALF - x);
        return dx;
      });
      // 한강 물 구간(앞뒤 BANK 샘플까지)은 가장 많이 비켜야 하는 만큼 통째로 · 그 밖 땅 위 비탈에서만 줄여 이어지게
      const wetAt = pts.map(([x, z]) => hanAt(x, z)), b0 = Math.max(0, wetAt.indexOf(true) - BANK), b1 = Math.min(r.len - 1, wetAt.lastIndexOf(true) + BANK);
      const shift = Math.max(0, ...need.slice(b0, b1 + 1));
      const ease = (k) => { const e = k < b0 ? (k / Math.max(1, b0)) : k > b1 ? ((r.len - 1 - k) / Math.max(1, r.len - 1 - b1)) : 1; return e * e * (3 - 2 * e); };
      const moved = pts.map((p, k) => { const dx = shift * ease(k); if (dx) report.shifted++; return [p[0] + dx, p[1], 'bridge']; });
      // 물 위는 곧은 다리: 한강 물 구간의 처음·끝을 곧게 이음 (비킨 자리가 물결치지 않게)
      const wet = moved.map(([x, z]) => hanAt(x, z)), w0 = wet.indexOf(true), w1 = wet.lastIndexOf(true);
      if (w0 >= 0 && w1 > w0) { const A = moved[Math.max(0, w0 - 2)], B = moved[Math.min(moved.length - 1, w1 + 2)], a0 = Math.max(0, w0 - 2), a1 = Math.min(moved.length - 1, w1 + 2); for (let k = a0; k <= a1; k++) { const u = (k - a0) / (a1 - a0 || 1); moved[k][0] = A[0] + (B[0] - A[0]) * u; moved[k][1] = A[1] + (B[1] - A[1]) * u; } }
      pieces.push(moved);
    }
  }
  // 3) 잔디 궤도: 고속도로 띠 밖으로 · 부지·주거 단지·물에서 비킴 (진행 방향 옆으로 가까운 빈자리)
  const site = (k) => m.zone[k] === ZN.LANDMARK || m.zone[k] === ZN.PARK;
  const lots = RESIDENCES.map(residenceLotBounds), inLot = (x, z) => lots.some((b) => x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5);
  // 잔디 궤도 자리가 안 되는 곳: 궤도 바닥(진행 방향 옆으로 ±1.15) 아래 부지·주거 단지·물 · 고속도로 띠 · 한강 도로 다리 옆 (nx, nz = 진행 방향 옆)
  const nearRoadBridge = (x, z) => m.bridgeInfo.some((b) => z > b.z0 - 2 && z < b.z1 + 2 && x > b.x0 - BRIDGE_GAP - TRAM_HALF && x < b.x1 + BRIDGE_GAP + TRAM_HALF);
  // 칸 단위로 미리: 막힌 칸(부지·한강 물) · 주거 단지 근처 칸 · 고속도로 근처 칸 (근처일 때만 정확히 잼)
  const blocked = new Uint8Array(NX * NZ), lotNear = new Uint8Array(NX * NZ), expNear = new Uint8Array(NX * NZ);
  for (let k = 0; k < NX * NZ; k++) blocked[k] = site(k) || (m.tile[k] === T.WATER && m.wk[k] !== WK.STREAM) ? 1 : 0; // 개천(탄천 등)은 둑처럼 건넘
  for (const b of lots) for (let tz = Math.floor(b.z0 - 0.5 + HZ); tz <= Math.floor(b.z1 + 0.5 + HZ); tz++) for (let tx = Math.floor(b.x0 - 0.5 + HX); tx <= Math.floor(b.x1 + 0.5 + HX); tx++) if (tx >= 0 && tz >= 0 && tx < NX && tz < NZ) lotNear[tz * NX + tx] = 1;
  for (const sg of expG.segs) { const r = EXP_CLEAR + 1; for (let tz = Math.floor(Math.min(sg.a[1], sg.b[1]) - r + HZ); tz <= Math.floor(Math.max(sg.a[1], sg.b[1]) + r + HZ); tz++) for (let tx = Math.floor(Math.min(sg.a[0], sg.b[0]) - r + HX); tx <= Math.floor(Math.max(sg.a[0], sg.b[0]) + r + HX); tx++) if (tx >= 0 && tz >= 0 && tx < NX && tz < NZ) expNear[tz * NX + tx] = 1; }
  const groundBad = (x, z, nx = 1, nz = 0) => {
    for (const o of [0, 0.65, -0.65, 1.15, -1.15]) { const X = x + nx * o, Z = z + nz * o, k = tileOf(X, Z); if (k < 0 || blocked[k] || (lotNear[k] && inLot(X, Z))) return true; }
    return false;
  };
  // 고속도로 띠: 나란히 갈 때만 띄움 · 가로질러 건널 때(진행 방향이 고속도로와 EXP_CROSS 넘게 엇갈림)는 평면으로 건넘
  const expBad = (x, z, nx, nz, clear) => {
    if (!expNear[tileOf(x, z)]) return false;
    const c = nearestSeg(expG.segs, x, z);
    if (c.d >= clear) return false;
    const dx = c.s.b[0] - c.s.a[0], dz = c.s.b[1] - c.s.a[1], L = Math.hypot(dx, dz) || 1;
    return Math.abs((nz * dx - nx * dz) / L) > Math.cos(EXP_CROSS); // 진행 방향(nz, -nx)과 고속도로 방향이 나란함
  };
  const grassBad = (x, z, nx = 1, nz = 0) => groundBad(x, z, nx, nz) || expBad(x, z, nx, nz, EXP_CLEAR) || nearRoadBridge(x, z);
  let line = pieces.flat();
  line = eraseLoops(line);
  // 4) 다듬기: 0.5칸 간격 → 모서리 둥글게 → 다시 0.5칸 · 접선
  line = resample(chaikin(resample(cutLoops(resample(line, TRAM_STEP)), CURVE_STEP), 3), TRAM_STEP); // 듬성하게 찍은 뒤 둥글게 → 굽이 반지름이 1칸보다 넉넉
  // 다듬은 뒤 잔디 구간마다 (둥글게 깎으며 부지로 다시 들어가지 않게): 비켜야 하는 곳마다 덜 비키는 쪽으로 필요한 만큼 옆으로 · 비키는 양은 앞뒤로 넓히고 고르게 (들쭉날쭉하지 않게)
  const pushGrass = (line, movable) => {
    const nrm = (i) => { const a = line[(i - 3 + line.length) % line.length], b = line[(i + 3) % line.length], L = len(a, b) || 1; return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; };
    for (let i = 0; i < line.length;) {
      if (!movable(line[i])) { i++; continue; }
      let j = i; while (j < line.length && movable(line[j])) j++;
      const idx = Array.from({ length: j - i }, (_, k) => i + k), normals = idx.map(nrm);
      const need = (sg) => idx.map((q, k) => { for (let o = 0; o <= GRASS_PUSH; o += 0.25) if (!grassBad(line[q][0] + normals[k][0] * o * sg, line[q][1] + normals[k][1] * o * sg, normals[k][0], normals[k][1])) return o; return Infinity; }); // 못 비키는 쪽은 고르지 않게
      // 비켜야 하는 점끼리 묶음(앞뒤 8점 안이면 같은 묶음)마다 덜 비키는 쪽을 고름 → 부호 있는 비킴 양을 넓히고 고르게
      const plus = need(1), minus = need(-1), signed = new Array(idx.length).fill(0);
      for (let k = 0; k < idx.length;) {
        if (!plus[k] && !minus[k]) { k++; continue; }
        let e = k, gap = 0; while (e + 1 < idx.length && gap < 8) { e++; gap = plus[e] || minus[e] ? 0 : gap + 1; }
        const cap = (v) => Math.min(v, GRASS_PUSH * 3), sum = (arr) => arr.slice(k, e + 1).reduce((a, b) => a + cap(b), 0), sg = sum(plus) <= sum(minus) ? 1 : -1;
        for (let q = k; q <= e; q++) { const v = sg > 0 ? plus[q] : minus[q], w = sg > 0 ? minus[q] : plus[q]; signed[q] = Number.isFinite(v) ? v * sg : Number.isFinite(w) ? -w * sg : 0; } // 고른 쪽이 안 되면 반대쪽 · 둘 다 안 되면 그대로
        k = e + 1;
      }
      const wide = signed.map((_, k) => { const w = signed.slice(Math.max(0, k - 8), k + 9); const hi = Math.max(...w), lo = Math.min(...w); return Math.abs(hi) >= Math.abs(lo) ? hi : lo; });
      const soft = wide.map((_, k) => { const w = wide.slice(Math.max(0, k - 6), k + 7); return w.reduce((a, b) => a + b, 0) / w.length; });
      idx.forEach((q, k) => { if (soft[k]) { line[q][0] += normals[k][0] * soft[k]; line[q][1] += normals[k][1] * soft[k]; report.shifted++; } });
      i = j;
    }
  };
  pushGrass(line, (p) => p[2] === 'grass' || (p[2] === 'bridge' && !hanAt(p[0], p[1]))); // 잔디 궤도 + 트램 다리의 땅 위 비탈
  // 한강 위 트램 다리: 둥글게 깎으며 한강 도로 다리 쪽으로 붙은 점은 다시 BRIDGE_GAP 밖으로 (동쪽)
  for (const p of line) if (hanAt(p[0], p[1])) for (const b of m.bridgeInfo) if (p[1] > b.z0 - 2 && p[1] < b.z1 + 2 && p[0] > b.x1 - 1 && p[0] < b.x1 + BRIDGE_GAP + TRAM_HALF) p[0] = b.x1 + BRIDGE_GAP + TRAM_HALF;
  let smooth = cutLoops(resample(line, TRAM_STEP));
  // 도로 구간인데 레일이 차도 밖으로 나가는 샘플(도로와 잔디 구간 사이 잇는 토막 등)은 잔디 궤도로 (바닥 없이 풀 위에 레일만 뜨지 않게)
  const onRoad = (x, z) => G.segs.some((s) => { const w = s.road.halfWidth - 0.05; return segD2(s, x, z) <= w * w; });
  const offRoad = (line) => { let c = 0; for (let i = 0, M = line.length; i < M; i++) {
    const p = line[i]; if (p[2] !== 'road') continue;
    const a = line[(i - 1 + M) % M], b = line[(i + 1) % M], L = len(a, b) || 1, nx = (b[1] - a[1]) / L, nz = -(b[0] - a[0]) / L, w = TRACK_OFFSET + RAIL_GAUGE / 2;
    if (![w, -w].every((o) => onRoad(p[0] + nx * o, p[1] + nz * o))) { p[2] = 'grass'; p.conv = true; c++; }
  } return c; };
  // 잔디가 된 토막(도로 구간 사이 잇는 곳 등)만 다시 부지에서 비킴 → 다시 찍으며 경계가 밀린 곳이 없어질 때까지
  for (let pass = 0; pass < 4 && offRoad(smooth); pass++) {
    pushGrass(smooth, (p) => p.conv);
    smooth = cutLoops(resample(smooth, TRAM_STEP));
  }
  // 마지막 다듬기: 잔디 궤도의 급한 꺾임(비킨 토막 끝·건널목 앞뒤)을 앞뒤 FAIR 샘플 평균으로 펴기 · 도로 위·트램 다리는 그대로
  //  편 자리가 부지 등에 닿으면 그 점은 그대로 둠
  // 도로를 잠깐 스치는 짧은 도로 토막(SHORT_ROAD 칸 미만)은 잔디 궤도로 → 아래에서 펴서 비스듬히 곧게 건넘 (도로 중심선 꺾임을 따라 지그재그 하지 않게)
  { const M = smooth.length; let s0 = smooth.findIndex((p) => p[2] !== 'road');
    if (s0 >= 0) for (let n = 0; n < M;) { const a = (s0 + n) % M; if (smooth[a][2] !== 'road') { n++; continue; } let L = 0; while (L < M && smooth[(a + L) % M][2] === 'road') L++; n += L; if (L * TRAM_STEP < SHORT_ROAD) for (let k = 0; k < L; k++) smooth[(a + k) % M][2] = 'grass'; } }
  const fairable = (p) => p[2] === 'grass';
  // 펼 때는 고속도로 띠에서 조금 덜 띄움 (고속도로 옆 잔디 궤도가 굽은 곳에서 갈고리처럼 꺾이지 않게) · 차도 위로는 안 감
  const fairBad = (x, z, nx, nz) => groundBad(x, z, nx, nz) || expBad(x, z, nx, nz, EXP_CLEAR - 1) || nearRoadBridge(x, z);
  for (let it = 0; it < FAIR_ITER; it++) {
    const M = smooth.length, next = smooth.map((p) => p.slice());
    for (let i = 0; i < M; i++) {
      if (!fairable(smooth[i])) continue;
      let sx = 0, sz = 0, c = 0;
      for (let d = -FAIR; d <= FAIR; d++) { const q = smooth[(i + d + M) % M]; sx += q[0]; sz += q[1]; c++; }
      const x = sx / c, z = sz / c, a = smooth[(i - 3 + M) % M], b = smooth[(i + 3) % M], L = len(a, b) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      if (!fairBad(x, z, nx, nz) || fairBad(smooth[i][0], smooth[i][1], nx, nz)) { next[i][0] = x; next[i][1] = z; }
    }
    smooth = next;
  }
  smooth = cutLoops(resample(smooth, TRAM_STEP));
  offRoad(smooth);
  const N = smooth.length;
  const roadMask = new Uint8Array(NX * NZ); for (const r of roads) for (const k of rasterizeRoad(r)) roadMask[k] = 1;
  const samples = smooth.map((p, i) => {
    const a = smooth[(i - 1 + N) % N], b = smooth[(i + 1) % N], L = len(a, b) || 1;
    return { x: p[0], z: p[1], tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L, kind: p[2], h: 0, han: hanAt(p[0], p[1]) };
  });
  // 5) 높이: 트램 다리는 한강 물 앞뒤 BANK 샘플까지 BRIDGE_H, 그 밖 RAMP 샘플 비탈
  const core = samples.map((s) => s.han);
  for (let i = 0; i < N; i++) if (samples[i].han) for (let d = -BANK; d <= BANK; d++) core[(i + d + N) % N] = true;
  // 비탈이 차도를 어중간한 높이로 덮지 않게: 다리 끝에서 바깥으로 차도 칸(레일 자리 포함)이 나오기 전까지만 비탈 (짧아도 MIN_RAMP 샘플)
  const onRoadMask = (s) => [0, TRACK_OFFSET + RAIL_GAUGE, -TRACK_OFFSET - RAIL_GAUGE].some((o) => roadMask[tileOf(s.x + s.tz * o, s.z - s.tx * o)]);
  const rampLen = (edge, dir) => { let c = 0; while (c <= RAMP && !onRoadMask(samples[(edge + dir * (c + 1) + N) % N])) c++; return Math.max(MIN_RAMP, Math.min(RAMP, c - 1)); };
  for (let i = 0; i < N; i++) {
    if (samples[i].kind !== 'bridge') continue;
    let best = Infinity, dir = 0;
    for (let d = 0; d <= RAMP + 1 && best === Infinity; d++) { if (core[(i + d) % N]) { best = d; dir = -1; } else if (core[(i - d + N) % N]) { best = d; dir = 1; } }
    const R = best === Infinity || !best ? RAMP : rampLen((i - dir * best + N) % N, dir);
    const u = best === Infinity ? 0 : Math.max(0, 1 - best / (R + 1));
    samples[i].h = core[i] ? BRIDGE_H : BRIDGE_H * u * u * (3 - 2 * u);
  }
  for (const s of samples) s.over = s.h > 0.5 && surfacesNearSample(m, s, 2.2).length > 0; // 다리 밑 길(강변도로 등)에는 기둥 없음
  // 한강 위 교각을 세워도 되는 자리: 둘레 PIER_BANK_GAP + PIER_R 안이 모두 물 (강가가 비스듬해도 강가에 붙지 않게 · railSupports 가 봄)
  const wetTile = (x, z) => { const k = tileOf(x, z); return k >= 0 && (m.tile[k] === T.WATER || m.tile[k] === T.BRIDGE); };
  for (const s of samples) if (s.han) s.pierOk = Array.from({ length: 16 }, (_, a) => (a / 16) * Math.PI * 2).every((g) => wetTile(s.x + Math.cos(g) * (PIER_BANK_GAP + PIER_R), s.z + Math.sin(g) * (PIER_BANK_GAP + PIER_R)));
  // 6) 정류장: 실제 역에서 가장 가까운 땅 높이 샘플 옆 길가 (도로 칸·부지·물·주거 단지가 아닌 쪽)
  const free = (x, z) => { const k = tileOf(x, z); return k >= 0 && !roadMask[k] && !site(k) && m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE && !inLot(x, z); };
  const halfAt = (i) => { const s = samples[i]; if (s.kind !== 'road') return 1.05; const q = nearestSeg(G.segs, s.x, s.z); return q.s.road.halfWidth; };
  const stopAnchors = stops.map((st) => {
    const [cx, cz] = tramGeo(st.lon, st.lat);
    // 레일 깔린 차선 옆 길가(도로 구간)부터 · 실제 역에서 STOP_R 칸 안에 도로 구간이 없으면 잔디 궤도 옆
    const order = samples.map((s, i) => [Math.hypot(s.x - cx, s.z - cz), i]).filter(([d, i]) => d <= STOP_R && samples[i].h < 0.1).sort((p, q) => (samples[p[1]].kind === 'road' ? 0 : 1) - (samples[q[1]].kind === 'road' ? 0 : 1) || p[0] - q[0]);
    for (const [, i] of order) {
      const s = samples[i], nx = -s.tz, nz = s.tx, off = halfAt(i) + 0.55;
      const a = samples[(i - 6 + N) % N], b = samples[(i + 6) % N];
      if (a.tx * b.tx + a.tz * b.tz < Math.cos(STOP_BEND)) continue; // 굽은 곳 말고 곧은 곳에 (승강장이 선로에 걸치지 않게)
      for (const side of [1, -1]) {
        const px = s.x + nx * off * side, pz = s.z + nz * off * side;
        if (![-2, -1, 0, 1, 2].every((t) => free(px + s.tx * t, pz + s.tz * t) && free(px + s.tx * t + nx * side * 0.4, pz + s.tz * t + nz * side * 0.4))) continue;
        if (![-2, 0, 2].every((t) => { for (let d = -14; d <= 14; d++) { const q = samples[(i + d + N) % N]; if (Math.hypot(q.x - px - s.tx * t, q.z - pz - s.tz * t) < off - 0.05) return false; } return true; })) continue; // 승강장이 옆 선로에 걸치지 않음
        return { ...st, x: cx, z: cz, sample: i, side, platformX: px, platformZ: pz, exitX: px + nx * side * 0.7, exitZ: pz + nz * side * 0.7 };
      }
    }
    throw new Error(`트램 계획 실패: ${st.name} 정류장 승강장 자리가 없음`);
  });
  // 7) 교차로: 도로망에서 길 셋 이상 만나는 꼭짓점 중 트램 도로 구간이 지나가는 곳 + 잔디 궤도의 평면 건널목 (거리 s 는 경로 처음부터)
  const junctions = [];
  for (const [k, p] of G.nodes) {
    if (G.adj.get(k).length < 3) continue;
    let best = Infinity, bi = -1;
    for (let i = 0; i < N; i++) { if (samples[i].kind !== 'road') continue; const d = Math.hypot(samples[i].x - p[0], samples[i].z - p[1]); if (d < best) { best = d; bi = i; } }
    if (best <= 1 && !junctions.some((j) => Math.hypot(j.x - p[0], j.z - p[1]) < 2)) junctions.push({ x: p[0], z: p[1], sample: bi, s: bi * TRAM_STEP, legs: G.adj.get(k).length });
  }
  junctions.sort((a, b) => a.sample - b.sample);
  const lenOf = (k) => samples.filter((s) => s.kind === k).length * TRAM_STEP;
  return {
    samples, stops: stopAnchors, junctions,
    metrics: { length: N * TRAM_STEP, road: lenOf('road'), grass: lenOf('grass'), bridge: lenOf('bridge'), junctions: junctions.length, selfCrossings: selfCrossings(samples.map((s) => [s.x, s.z])).length, ...report },
  };
}

// 잔디 궤도가 차도 칸을 평면으로 지나는 곳(건널목)도 교차로: 차도 칸(paved(k)) 위 땅 높이 샘플이 이어진 토막마다 가운데 한 곳 (다리 위는 뺌)
//  차도를 따라 길게 지나는 곳은 들고 나는 두 끝과 그 사이 6칸마다 · 차도 칸은 도로를 칠한 뒤에 정해져서 transportPlan 이 부름
export function addLevelCrossings(plan, tileOf, paved) {
  const S = plan.samples, N = S.length, J = plan.junctions;
  const on = (s) => s.kind !== 'road' && s.h <= 0.1 && paved(tileOf(s.x, s.z));
  const first = S.findIndex((s) => !on(s));
  if (first >= 0) for (let n = 0; n < N;) {
    const a = (first + n) % N;
    if (!on(S[a])) { n++; continue; }
    let L = 0; while (L < N && on(S[(a + L) % N])) L++;
    n += L;
    // 짧은 건널목은 가운데 한 곳 · 차도를 따라 길게 지나면 들고 나는 두 끝과 그 사이 6칸마다
    const picks = L * TRAM_STEP <= 4 ? [L >> 1] : [0, ...Array.from({ length: Math.floor(L * TRAM_STEP / 6) }, (_, q) => Math.round((q + 1) * 6 / TRAM_STEP)).filter((d) => d < L - 1), L - 1];
    for (const d of picks) {
      const i = (a + d) % N, c = S[i];
      if (!J.some((j) => Math.hypot(j.x - c.x, j.z - c.z) < 2)) J.push({ x: c.x, z: c.z, sample: i, s: i * TRAM_STEP, legs: 2, crossing: true });
    }
  }
  J.sort((a, b) => a.sample - b.sample);
  plan.metrics.junctions = J.length;
}

// 신호등용: 트램 맨 앞이 경로 거리 head 에 있고 길이 trainLen 일 때 막고 있는 교차로 (경로 거리는 닫힌 선 길이로 감음)
export function tramJunctionAt(plan, head, trainLen, margin = 1.5) {
  const L = plan.samples.length * TRAM_STEP, wrap = (d) => ((d % L) + L) % L;
  return plan.junctions.filter((j) => { const back = wrap(head - j.s + margin); return back <= trainLen + 2 * margin; });
}

// 레이스 중 트램 멈춤 판정 (railway.js Railway.update 가 씀): 지금 앞·뒤가 코스 밖인데 look 칸 앞이 코스 위면 멈춤
//  at(d) = 거리 d 의 궤도 위 자리 · onCourse(x, z) = 코스 위인지 · 코스 위에 있으면 빠져나가게 그대로 감
export function tramHeldByRace(at, head, dir, trainLen, onCourse, step, look = 8) {
  const on = (d) => { const p = at(d); return onCourse(p.x, p.z); };
  if (on(head) || on(head - trainLen * dir)) return false;
  for (let k = 0; k <= look; k += 0.5) if (on(head + (k + step) * dir)) return true;
  return false;
}
