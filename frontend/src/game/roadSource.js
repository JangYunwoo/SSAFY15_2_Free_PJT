// ============================================================
//  실제 도로 원본(shared/seoul-roads.src.json, 경위도) → 서울섬 도로망 (roads.json 모양) (순수 데이터 — node 에서 그대로 씀)
//   1) 경위도 → geo() (한강 넓히기 포함) → 1.5칸 허용 오차로 단순화 (자잘한 굽이는 버리고 큰 흐름만)
//   2) 잘라내기: 바다·한강 위, 랜드마크 부지, 강변 전용 띠(올림픽대로·강변북로) 위, 지천 보존 칸에서는 끊음 → 짧은 조각은 버림
//      지천(작은 물길)은 그대로 건넘 (나중에 작은 다리)
//   3) 차선: 도시고속도로 4차선 · 다리 잇는 대로는 다리 끝에서 BRIDGE_NEAR 칸까지 4차선, 그 뒤는 2차선 · 간선 2차선
//   4) 한강 다리 상판은 지도에 이미 있는 다리(bridgeInfo) 그대로
//   5) 철도: 2차선은 철도를 건너지 않게 교차 앞뒤를 자르고, 4차선이 45° 보다 비스듬히 건너면 교차 앞뒤에서 꺾어 직각으로
//   6) 끊긴 조각 잇기·연결로(출입구·역 출구·다리 끝): 실제 하위 도로(secondary·tertiary)를 따라가는 길을 우선, 없으면 인공 연결로
//      강·바다·랜드마크 부지·강변 띠·선로·지천 보존 칸은 피함 (지천은 실제 하위 도로가 건너는 곳만)
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX, RC, geo, W } from './mapConst.js';
import { HALF } from './roadPlan.js';
import { simplify, rasterizeRoad, segDist } from './roadData.js';

// 원본이 바뀌었는지 알아보는 지문 (FNV-1a, 원본 JSON 문자열)
export function roadsSourceHash(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) { const s = JSON.stringify(p); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } }
  return h.toString(16).padStart(8, '0');
}

export const SRC_SIMPLIFY = 1.5;   // 실제 도로 단순화 (칸)
export const BRIDGE_NEAR = 30;     // 다리 잇는 대로가 4차선인 구간 (다리 끝에서, 칸)
export const MIN_PIECE = 4;        // 이보다 짧게 잘린 조각은 버림 (칸)
export const CONNECTOR_MAX = 8;    // 연결로 길이 기준 (넘으면 보고)
const STEP = 0.25;

// 지천 보존 칸 (roadPlan.streamGuard 와 같은 칸)
const STREAM_KEEP = [[3, 34, -1, 1], [46, 49, -93, -89], [44, 47, -84, -83], [45, 47, -78, -77]]
  .map(([x0, x1, z0, z1]) => [Math.floor(W(x0)), Math.ceil(W(x1)), Math.floor(W(z0)), Math.ceil(W(z1))]);
const keepAt = (tx, tz) => STREAM_KEEP.some(([x0, x1, z0, z1]) => tx - HX >= x0 && tx - HX < x1 && tz - HZ >= z0 && tz - HZ < z1);

const tileOf = (x, z) => [Math.floor(x + HX), Math.floor(z + HZ)];
const len = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };
// 꺾은선을 STEP 칸 간격 점으로
function densify(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
    for (let j = 1; j <= n; j++) out.push([ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n]);
  }
  return out;
}

// 실제 도로가 지나갈 수 있는 칸인지 (없으면 그 자리에서 끊음). why: 끊은 까닭 (보고용)
export function roadCellBlocked(map, tx, tz) {
  if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return 'outside';
  const k = tz * NX + tx, t = map.tile[k];
  if (t === T.BRIDGE && map.bkind[k] === 1) return 'han-bridge';
  if (t === T.WATER && map.wk[k] !== 2) return 'water';            // 2 = 지천 (WK.STREAM)
  if (map.zone[k] === ZN.LANDMARK) return 'landmark';
  if (map.express[k] !== EX.NONE) return 'express';
  if (keepAt(tx, tz)) return 'stream-keep';
  return null;
}

export function buildFromSource(map, src, { skyway = null, minor = [] } = {}) {
  const roads = [], report = { cut: [], dropped: [], connectors: [], long: [], trimmed: [], railCut: [], bend: [], links: [], islands: [] };
  const key = ([x, z]) => `${Math.round(x * 1000) / 1000},${Math.round(z * 1000) / 1000}`;
  const push = (r) => { r.id = roads.length; r.from = key(r.points[0]); r.to = key(r.points.at(-1)); roads.push(r); };
  // 다리 끝 (세계 좌표): 상판 가운데 줄의 북쪽·남쪽 끝
  const bridgeEnds = {};
  for (const b of map.bridgeInfo) bridgeEnds[b.name] = [[(b.x0 + b.x1) / 2, b.z0], [(b.x0 + b.x1) / 2, b.z1]];

  for (const r of src.roads) for (const line of r.lines) {
    const pts = simplify(line.map(([lo, la]) => geo(lo, la)), SRC_SIMPLIFY);
    // 잘라내기 + 다리 잇는 대로 4차선 구간 나누기 → 같은 종류가 이어지는 조각마다 하나의 도로
    const dense = densify(pts), why = {};
    let run = [], runLanes = 0;
    const flush = () => {
      if (run.length >= 2) {
        const p = simplify(run, 0.05);
        if (len(p) >= MIN_PIECE) push({ priority: r.priority || 0, kind: runLanes === 4 ? (r.grade === 'expressway' ? 'expressway' : 'arterial') : 'local', name: r.name, grade: r.grade, lanes: runLanes, halfWidth: HALF[runLanes === 4 ? RC.ARTERIAL : RC.LOCAL], points: p });
        else report.dropped.push(`${r.name} ${len(p).toFixed(1)}칸`);
      }
      run = [];
    };
    for (const p of dense) {
      const [tx, tz] = tileOf(p[0], p[1]), blocked = roadCellBlocked(map, tx, tz);
      if (blocked) { why[blocked] = (why[blocked] || 0) + STEP; flush(); continue; }
      let lanes = r.lanes;
      if (r.grade === 'bridge') {
        const ends = bridgeEnds[r.bridge] || [];
        lanes = ends.some(([ex, ez]) => Math.hypot(p[0] - ex, p[1] - ez) < BRIDGE_NEAR) ? 4 : 2;
      }
      if (run.length && lanes !== runLanes) { const last = run.at(-1); flush(); run.push(last); }
      runLanes = lanes; run.push(p);
    }
    flush();
    const cut = Object.entries(why).filter(([, v]) => v >= 1).map(([k, v]) => `${k} ${v.toFixed(0)}칸`);
    if (cut.length) report.cut.push(`${r.name}: ${cut.join(', ')}`);
  }
  trimParallel(roads, report);
  // ---------- 철도와 만나는 곳 ----------
  //  2차선 도로는 철도를 건너지 않음 (교차 앞뒤 CROSS_CUT 칸을 잘라냄) · 4차선은 남기되 45° 보다 비스듬하면 교차 앞뒤에서 꺾어 직각으로
  const railLoop = (map.transport?.railSamples || []).map((s) => [s.x, s.z]);
  if (railLoop.length) {
    cutRailCrossings(roads, railLoop, report);
    bendLowAngle(roads, railLoop, map, report);
  }
  // 한강 다리 상판 (지도의 다리 그대로, 양 끝 반듯하게)
  for (const b of map.bridgeInfo) {
    const cx = (b.x0 + b.x1) / 2;
    push({ kind: 'bridge', name: b.name, grade: 'bridge', lanes: 4, halfWidth: (b.x1 - b.x0) / 2, caps: 'flat', points: [[cx, b.z0], [cx, b.z1]] });
  }
  if (skyway) push({ kind: 'skyway', name: '북악스카이웨이', grade: 'arterial', lanes: 2, halfWidth: HALF[RC.LOCAL], points: skyway.map((p) => p.slice()) });

  // ---------- 잇는 길 찾기 ----------
  //  실제 하위 도로(secondary·tertiary) 칸은 싸게, 나머지 땅은 비싸게 → 가까운 곳에 실제 길이 있으면 그 길을 따라감
  //  강·바다·한강 다리·랜드마크 부지·강변 전용 띠·선로는 못 지나감 (지천은 실제 하위 도로가 건너는 곳만 — 실제 다리)
  const N = NX * NZ, minorMask = new Uint8Array(N);
  for (const line of minor) for (const k of rasterizeRoad({ halfWidth: 0.6, points: line.map(([lo, la]) => geo(lo, la)) })) minorMask[k] = 1;
  const railRes = map.transport?.railReserve || map.railReserve;
  const walk = (k) => {
    const t = map.tile[k];
    if (t === T.BRIDGE && map.bkind[k] === 1) return false;
    if (t === T.WATER && !(map.wk[k] === 2 && minorMask[k])) return false;
    if (map.zone[k] === ZN.LANDMARK) return false;
    if (map.express[k] === EX.ROAD) return false;   // 강변 전용 띠는 건널목(EX.CROSS)으로만
    if (railRes && railRes[k]) return false;
    if (keepAt(k % NX, (k / NX) | 0)) return false;
    return true;
  };
  const stepCost = (k) => (minorMask[k] ? 0.35 : 1.6);
  const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  // 다익스트라: sources 칸들(비용 0)에서 퍼져 나가 stop(k) 인 칸에 처음 닿으면 멈춤. 반환: [닿은 칸, prev] 또는 [-1]
  const search = (sources, stop, limit) => {
    const dist = new Map(), prev = new Map(), heap = [];
    const hpush = (d, k) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const hpop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r2 = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r2 < heap.length && heap[r2][0] < heap[s][0]) s = r2; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return top; };
    for (const k of sources) { dist.set(k, 0); prev.set(k, -1); hpush(0, k); }
    while (heap.length) {
      const [d, k] = hpop();
      if (d > dist.get(k) || d > limit) continue;
      if (stop(k)) return [k, prev];
      const x = k % NX, z = (k / NX) | 0;
      for (const [dx, dz, w] of D8) {
        const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue;
        const j = Z * NX + X;
        if (!walk(j) && !stop(j)) continue;
        if (dx && dz && (!walk(z * NX + X) || !walk(Z * NX + x))) continue; // 대각선은 양 옆 칸도 지나갈 수 있어야
        const nd = d + w * stepCost(j);
        if (nd < (dist.has(j) ? dist.get(j) : Infinity)) { dist.set(j, nd); prev.set(j, k); hpush(nd, j); }
      }
    }
    return [-1];
  };
  // 찾은 길 → 꺾은선 + 실제 하위 도로 비율
  const toPath = (end, prev) => {
    const tiles = []; for (let k = end; k >= 0; k = prev.get(k)) tiles.push(k);
    const real = tiles.filter((k) => minorMask[k]).length / tiles.length;
    const pts = simplify(tiles.map((k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ]), real >= 0.6 ? 0.7 : 0.45);
    return { pts, real, L: len(pts) };
  };
  // 도로 덩어리: 그린 도로 칸 + 강변 전용 띠(건널목 포함) — 띠는 다리 끝·강변을 잇는 큰길로 봄
  const components = () => {
    const on = new Int32Array(N).fill(-1), owner = new Int32Array(N).fill(-1);
    roads.forEach((rd, i) => { for (const k of rasterizeRoad(rd)) { on[k] = 0; owner[k] = i; } });
    for (let k = 0; k < N; k++) if (map.express[k] !== EX.NONE && map.tile[k] !== T.WATER) on[k] = 0;
    const comp = new Int32Array(N).fill(-1), groups = [];
    for (let s = 0; s < N; s++) {
      if (on[s] < 0 || comp[s] >= 0) continue;
      const q = [s], tiles = []; comp[s] = groups.length;
      while (q.length) {
        const k = q.pop(); tiles.push(k);
        const x = k % NX, z = (k / NX) | 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue; const j = Z * NX + X; if (on[j] >= 0 && comp[j] < 0) { comp[j] = groups.length; q.push(j); } }
      }
      const roadIds = new Set(); for (const k of tiles) if (owner[k] >= 0) roadIds.add(owner[k]);
      groups.push({ tiles, roads: roadIds, length: [...roadIds].reduce((a, i) => a + len(roads[i].points), 0) });
    }
    return { comp, groups };
  };
  // 끊긴 조각 잇기: 가장 큰 덩어리가 아닌 덩어리마다 다른 덩어리까지 가장 싼 길 → 이을 수 없고 짧으면(8칸 미만) 뺌
  for (let pass = 0; pass < 40; pass++) {
    const { comp, groups } = components();
    if (groups.length <= 1) break;
    const order = groups.map((g, i) => i).sort((a, b) => groups[a].tiles.length - groups[b].tiles.length);
    let changed = false;
    for (const gi of order) {
      if (groups[gi].tiles.length === Math.max(...groups.map((g) => g.tiles.length))) continue; // 가장 큰 덩어리
      const [end, prev] = search(groups[gi].tiles, (k) => comp[k] >= 0 && comp[k] !== gi, 70);
      if (end >= 0) {
        const { pts, real, L } = toPath(end, prev);
        if (pts.length >= 2) {
          push({ kind: 'link', name: real >= 0.6 ? '실제 하위 도로' : '인공 연결로', grade: 'link', real: real >= 0.6, lanes: 2, halfWidth: HALF[RC.LOCAL], points: pts });
          report.links.push(`${[...groups[gi].roads].map((i) => roads[i]?.name).filter(Boolean).slice(0, 2).join('·') || '조각'} → ${real >= 0.6 ? '실제 하위 도로' : '인공 연결로'} ${L.toFixed(1)}칸 (실제 ${Math.round(real * 100)}%)`);
          changed = true; break;
        }
      } else if (groups[gi].length < CONNECTOR_MAX && groups[gi].roads.size) {
        const ids = [...groups[gi].roads].sort((a, b) => b - a);
        report.dropped.push(`이을 수 없는 조각: ${ids.map((i) => roads[i].name).join('·')} ${groups[gi].length.toFixed(1)}칸`);
        for (const i of ids) roads.splice(i, 1);
        roads.forEach((rd, i) => { rd.id = i; });
        changed = true; break;
      }
    }
    if (!changed) { const { groups: g2 } = components(); report.islands = g2.filter((g) => g.roads.size).map((g) => `${[...g.roads].map((i) => roads[i].name).slice(0, 3).join('·')} ${g.length.toFixed(0)}칸`); break; }
  }

  // ---------- 연결로: 출입구·역 출구·다리 끝마다 가장 가까운 도로까지 (실제 하위 도로가 있으면 그 길로) ----------
  const onRoad = new Uint8Array(N), deck = new Uint8Array(N); // deck: 한강 다리 상판 (다리 끝 연결로의 도착으로 치지 않음)
  for (const rd of roads) for (const k of rasterizeRoad(rd)) { onRoad[k] = 1; if (rd.kind === 'bridge') deck[k] = 1; }
  for (let k = 0; k < N; k++) if (map.express[k] === EX.CROSS) onRoad[k] = 1;
  const starts = [];
  for (const d of map.doors || []) starts.push({ what: `출입구 ${d.id}`, x: d.x, z: d.z });
  for (const st of map.transport?.stationAnchors || []) starts.push({ what: `역 ${st.name}`, x: st.exitX, z: st.exitZ });
  // 다리 끝: 상판 가운데 줄을 따라 바깥으로 강변 띠·건널목을 지나 처음 나오는 땅 칸에서 출발 (건널목은 도착으로 치지 않음)
  for (const b of map.bridgeInfo) for (const [i, z0, dz] of [[0, Math.floor(b.z0 + HZ) - 1, -1], [1, Math.floor(b.z1 + HZ), 1]]) {
    const tx = Math.floor((b.x0 + b.x1) / 2 + HX);
    let z = z0;
    for (let n = 0; n < 20 && z >= 0 && z < NZ; n++, z += dz) { const k = z * NX + tx; if (map.express[k] === EX.NONE && map.tile[k] !== T.WATER && !(map.tile[k] === T.BRIDGE && map.bkind[k] === 1)) break; }
    starts.push({ what: `${b.name} ${i ? '남' : '북'}쪽 끝`, x: tx + 0.5 - HX, z: z + 0.5 - HZ, bridgeEnd: true });
  }
  for (const s of starts) {
    const [tx, tz] = tileOf(s.x, s.z), src = [];
    // 출입구 앞 칸이 부지·선로에 끼어 있으면 조금 더 둘러서 출발 칸을 찾음 (가까운 반경부터)
    for (let r = 2; r <= 4 && !src.length; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const X = tx + dx, Z = tz + dz; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue;
      const j = Z * NX + X; if (walk(j) || onRoad[j]) src.push(j);
    }
    const hit = (k) => onRoad[k] === 1 && !(s.bridgeEnd && (map.express[k] === EX.CROSS || deck[k]));
    if (src.some(hit)) { report.connectors.push({ what: s.what, len: 0 }); continue; }
    const [end, prev] = src.length ? search(src, hit, 160) : [-1];
    if (end < 0) { report.connectors.push({ what: s.what, len: null }); continue; }
    const { pts, real, L } = toPath(end, prev);
    report.connectors.push({ what: s.what, len: +L.toFixed(1), real: real >= 0.6 });
    if (L > CONNECTOR_MAX) report.long.push(`${s.what} ${L.toFixed(1)}칸 (${real >= 0.6 ? '실제 하위 도로' : '인공'})`);
    if (pts.length >= 2) {
      push({ kind: 'connector', name: `연결로 (${s.what})`, grade: 'connector', real: real >= 0.6, lanes: 2, halfWidth: HALF[RC.LOCAL], points: pts });
      for (const k of rasterizeRoad(roads.at(-1))) onRoad[k] = 1;
    }
  }
  for (const r of roads) r.points = r.points.map(([x, z]) => [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000]);
  return { roads, report };
}

// 꺾은선 ab 와 cd 가 만나는 점 (없으면 null)
function intersect(a, b, c, d) {
  const r1 = [b[0] - a[0], b[1] - a[1]], r2 = [d[0] - c[0], d[1] - c[1]], den = r1[0] * r2[1] - r1[1] * r2[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * r2[1] - (c[1] - a[1]) * r2[0]) / den, u = ((c[0] - a[0]) * r1[1] - (c[1] - a[1]) * r1[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { p: [a[0] + r1[0] * t, a[1] + r1[1] * t], t, rail: [r2[0], r2[1]] } : null;
}
// 도로 꺾은선과 철도 고리가 만나는 곳들 (도로 위 거리 s, 점, 철도 방향)
function railHits(points, loop) {
  const hits = []; let s0 = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let j = 0; j < loop.length; j++) {
      const c = loop[j], d = loop[(j + 1) % loop.length];
      if (Math.hypot(d[0] - c[0], d[1] - c[1]) > 3) continue;
      const h = intersect(a, b, c, d);
      if (h) hits.push({ s: s0 + h.t * L, p: h.p, rail: h.rail, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] });
    }
    s0 += L;
  }
  return hits.sort((x, y) => x.s - y.s);
}
// 꺾은선을 길이 s0~s1 구간만 잘라낸 점 목록
function slicePath(points, s0, s1) {
  const out = []; let acc = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const lo = Math.max(s0, acc), hi = Math.min(s1, acc + L);
    if (hi > lo) {
      const at = (s) => [a[0] + ((b[0] - a[0]) * (s - acc)) / L, a[1] + ((b[1] - a[1]) * (s - acc)) / L];
      if (!out.length) out.push(at(lo));
      out.push(at(hi));
    }
    acc += L;
  }
  return out;
}
export const CROSS_CUT = 3;
function cutRailCrossings(roads, loop, report) {
  const out = [];
  for (const r of roads) {
    if (r.lanes >= 4) { out.push(r); continue; }
    const hits = railHits(r.points, loop);
    if (!hits.length) { out.push(r); continue; }
    const total = len(r.points); let s = 0;
    for (const h of hits) { const piece = slicePath(r.points, s, h.s - CROSS_CUT); if (len(piece) >= MIN_PIECE) out.push({ ...r, points: piece }); s = h.s + CROSS_CUT; }
    const tail = slicePath(r.points, s, total); if (len(tail) >= MIN_PIECE) out.push({ ...r, points: tail });
    report.railCut.push(`${r.name} ${hits.length}곳`);
  }
  roads.length = 0; out.forEach((r, i) => { r.id = i; roads.push(r); });
}
// 4차선이 철도와 45° 보다 비스듬히 만나면: 교차 앞뒤 BEND 칸 사이를 철도에 직각인 짧은 선분으로 바꿈 (곡선화가 부드럽게 이어 줌)
export const LOW_ANGLE = 45, BEND = 4;
export const WEAVE = 10;
function bendLowAngle(roads, loop, map, report) {
  // 짧은 거리(WEAVE 칸) 안에서 두 번 건너는 곳(철도 옆을 따라가며 넘나듦): 그 사이를 잘라 한쪽에 머물게
  const out = [];
  for (const r of roads) {
    const hits = r.lanes >= 4 ? railHits(r.points, loop) : [];
    const pair = hits.findIndex((h, i) => i + 1 < hits.length && hits[i + 1].s - h.s < WEAVE);
    if (pair < 0) { out.push(r); continue; }
    const total = len(r.points), a = slicePath(r.points, 0, hits[pair].s - 1.5), b = slicePath(r.points, hits[pair + 1].s + 1.5, total);
    for (const piece of [a, b]) if (len(piece) >= MIN_PIECE) out.push({ ...r, points: piece });
    report.bend.push(`${r.name} ${(hits[pair + 1].s - hits[pair].s).toFixed(1)}칸 사이에서 두 번 건넘 → 사이를 잘라 건너지 않게`);
  }
  roads.length = 0; out.forEach((r, i) => { r.id = i; roads.push(r); });
  for (let pass = 0; pass < 3; pass++) for (const r of roads) {
    if (r.lanes < 4) continue;
    for (const h of railHits(r.points, loop)) {
      const rl = Math.hypot(...h.rail), t = [h.rail[0] / rl, h.rail[1] / rl];
      const ang = Math.acos(Math.min(1, Math.abs(h.dir[0] * t[0] + h.dir[1] * t[1]))) * 180 / Math.PI;
      if (ang >= LOW_ANGLE) continue;
      const total = len(r.points), bend = Math.min(BEND, h.s - 0.5, total - h.s - 0.5); // 끝이 가까우면 짧게
      if (bend < 1.6) { report.bend.push(`${r.name} ${ang.toFixed(0)}° (도로 끝이 교차에 너무 가까워 그대로)`); continue; }
      const before = slicePath(r.points, 0, h.s - bend), after = slicePath(r.points, h.s + bend, total);
      if (before.length < 2 || after.length < 2) continue;
      let n = [-t[1], t[0]]; // 철도 직각, before 쪽에서 after 쪽으로
      const A = before.at(-1), B = after[0];
      if ((B[0] - A[0]) * n[0] + (B[1] - A[1]) * n[1] < 0) n = [-n[0], -n[1]];
      const q1 = [h.p[0] - n[0] * 1.6, h.p[1] - n[1] * 1.6], q2 = [h.p[0] + n[0] * 1.6, h.p[1] + n[1] * 1.6];
      const ok = [q1, q2].every(([x, z]) => !roadCellBlocked(map, Math.floor(x + HX), Math.floor(z + HZ)));
      if (!ok) { report.bend.push(`${r.name} ${ang.toFixed(0)}° (꺾을 자리가 막혀 그대로)`); continue; }
      r.points = [...before, q1, q2, ...after];
      report.bend.push(`${r.name} ${ang.toFixed(0)}° → 90°`);
      break; // 한 도로에 하나씩 (점이 바뀌었으니 다음 교차는 다음 호출에서)
    }
  }
}

// 나란히 가는 도로 간격: 등급 낮은 도로가 높은 도로와 SPACING 칸 안에서 30° 안쪽으로 나란히 가는 구간은 뺌
//  순위: 도시고속도로 > 다리 잇는 대로 4차선 구간 > 다리 잇는 대로 2차선 구간 = 간선 (간선끼리는 priority)
export const SPACING = 8;
const rank = (r) => (r.grade === 'expressway' ? 100 : r.grade === 'bridge' ? (r.lanes === 4 ? 90 : 50) : (r.priority || 1) + 10 * 0);
function trimParallel(roads, report) {
  const order = roads.slice().sort((a, b) => rank(b) - rank(a));
  const kept = [];
  const parallelNear = (x, z, u, r) => kept.some((o) => {
    if (o.name === r.name || rank(o) <= rank(r)) return false;
    for (let i = 0; i < o.points.length - 1; i++) {
      const c = o.points[i], d = o.points[i + 1];
      if (segDist(x, z, c[0], c[1], d[0], d[1]) >= SPACING) continue;
      const sb = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
      if (Math.abs(u[0] * (d[0] - c[0]) + u[1] * (d[1] - c[1])) / sb > Math.cos(Math.PI / 6)) return true;
    }
    return false;
  });
  const out = [];
  for (const r of order) {
    const dense = densify(r.points); let run = [], removed = 0;
    const flush = () => { const p = simplify(run, 0.05); if (run.length >= 2 && len(p) >= MIN_PIECE) out.push({ ...r, points: p }); run = []; };
    for (let i = 0; i < dense.length; i++) {
      const a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (parallelNear(dense[i][0], dense[i][1], [(b[0] - a[0]) / l, (b[1] - a[1]) / l], r)) { removed += STEP; flush(); } else run.push(dense[i]);
    }
    flush();
    if (removed >= 1) report.trimmed.push(`${r.name}${r.lanes === 4 ? '(4차선)' : ''} ${removed.toFixed(0)}칸`);
    kept.push(r);
  }
  roads.length = 0;
  for (const r of out) roads.push(r);
}

// 도로망 통계: 칸 수·육지 비율 · 철도 교차 · 나란히 붙은 노선
export function networkStats(map, roads) {
  const N = NX * NZ, mark = new Uint8Array(N);
  let land = 0;
  for (let k = 0; k < N; k++) if (map.tile[k] !== T.WATER && map.tile[k] !== T.BRIDGE) land++;
  for (const r of roads) for (const k of rasterizeRoad(r)) if (map.tile[k] !== T.WATER && !(map.tile[k] === T.BRIDGE && map.bkind[k] === 1)) mark[k] = Math.max(mark[k], r.lanes >= 4 ? 2 : 1);
  let tiles = 0, four = 0; for (let k = 0; k < N; k++) if (mark[k]) { tiles++; if (mark[k] === 2) four++; }
  // 철도 교차: 철도 표본 꺾은선과 도로 선분이 만나는 점 · 각도
  const rail = map.transport.railSamples, crossings = [];
  const inter = (a, b, c, d) => {
    const r1 = [b[0] - a[0], b[1] - a[1]], r2 = [d[0] - c[0], d[1] - c[1]], den = r1[0] * r2[1] - r1[1] * r2[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - a[0]) * r2[1] - (c[1] - a[1]) * r2[0]) / den, u = ((c[0] - a[0]) * r1[1] - (c[1] - a[1]) * r1[0]) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r1[0] * t, a[1] + r1[1] * t] : null;
  };
  for (const r of roads) {
    if (r.kind === 'bridge') continue;
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i], b = r.points[i + 1];
      for (let j = 0; j < rail.length; j++) {
        const s0 = rail[j], s1 = rail[(j + 1) % rail.length];
        if (Math.hypot(s1.x - s0.x, s1.z - s0.z) > 3) continue; // 순환선 이음매가 아닌 이웃 표본만
        const p = inter(a, b, [s0.x, s0.z], [s1.x, s1.z]);
        if (!p) continue;
        const u = [b[0] - a[0], b[1] - a[1]], v = [s1.x - s0.x, s1.z - s0.z];
        const ang = Math.acos(Math.min(1, Math.abs(u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)))) * 180 / Math.PI;
        crossings.push({ road: r.name, kind: r.kind, lanes: r.lanes, x: +p[0].toFixed(1), z: +p[1].toFixed(1), angle: +ang.toFixed(0), sample: j, elevated: !!s0.over });
      }
    }
  }
  // 같은 노선이 2칸 안에서 두 번 잡힌 교차(조각 이음매)는 하나로
  for (let i = crossings.length - 1; i >= 0; i--) if (crossings.some((c, j) => j < i && c.road === crossings[i].road && Math.hypot(c.x - crossings[i].x, c.z - crossings[i].z) < 2.5)) crossings.splice(i, 1);
  // 나란히 붙은 노선: 서로 다른 노선 사이, 8칸 안에서 30° 안쪽으로 나란히 가는 길이
  const near = [];
  const main = roads.filter((r) => r.kind !== 'connector' && r.kind !== 'bridge');
  for (let i = 0; i < main.length; i++) for (let j = 0; j < main.length; j++) {
    const A = main[i], B = main[j];
    if (A.name === B.name || i === j) continue;
    let L = 0;
    for (let a = 0; a < A.points.length - 1; a++) {
      const p = A.points[a], q = A.points[a + 1], seg = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = Math.max(1, Math.ceil(seg)), u = [(q[0] - p[0]) / seg, (q[1] - p[1]) / seg];
      for (let s = 0; s < n; s++) {
        const x = p[0] + (q[0] - p[0]) * ((s + 0.5) / n), z = p[1] + (q[1] - p[1]) * ((s + 0.5) / n);
        for (let b = 0; b < B.points.length - 1; b++) {
          const c = B.points[b], d = B.points[b + 1], sb = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
          if (segDist(x, z, c[0], c[1], d[0], d[1]) >= 8) continue;
          const v = [(d[0] - c[0]) / sb, (d[1] - c[1]) / sb];
          if (Math.abs(u[0] * v[0] + u[1] * v[1]) > Math.cos(Math.PI / 6)) { L += seg / n; break; }
        }
      }
    }
    if (L >= 6) near.push({ a: A.name, b: B.name, len: +L.toFixed(0) });
  }
  return { land, tiles, four, pct: +(tiles / land * 100).toFixed(2), crossings, near };
}
