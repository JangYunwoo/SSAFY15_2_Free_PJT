// ============================================================
//  실제 도로 원본(shared/seoul-roads.src.json, 경위도) → 서울섬 도로망 (roads.json 모양) (순수 데이터 — node 에서 그대로 씀)
//   1) 경위도 → geo() (한강 넓히기 포함) → 1.5칸 허용 오차로 단순화 (자잘한 굽이는 버리고 큰 흐름만)
//   2) 잘라내기: 바다·한강 위, 랜드마크 부지, 강변 전용 띠(올림픽대로·강변북로) 위, 지천 보존 칸에서는 끊음 → 짧은 조각은 버림
//      지천(작은 물길)은 그대로 건넘 (나중에 작은 다리)
//   3) 차선: 도시고속도로 4차선 · 다리 잇는 대로는 다리 끝에서 BRIDGE_NEAR 칸까지 4차선, 그 뒤는 2차선 · 간선 2차선
//   4) 한강 다리 상판은 지도에 이미 있는 다리(bridgeInfo) 그대로
//   5) 연결로: 출입구·역 출구·다리 끝마다 가장 가까운 도로까지 강·지천·선로·랜드마크 부지·강변 띠를 피하는 가장 짧은 길
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX, RC, geo, W } from './mapConst.js';
import { HALF } from './roadPlan.js';
import { simplify, rasterizeRoad, segDist } from './roadData.js';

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

export function buildFromSource(map, src, { skyway = null } = {}) {
  const roads = [], report = { cut: [], dropped: [], connectors: [], long: [], trimmed: [] };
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
  // 한강 다리 상판 (지도의 다리 그대로, 양 끝 반듯하게)
  for (const b of map.bridgeInfo) {
    const cx = (b.x0 + b.x1) / 2;
    push({ kind: 'bridge', name: b.name, grade: 'bridge', lanes: 4, halfWidth: (b.x1 - b.x0) / 2, caps: 'flat', points: [[cx, b.z0], [cx, b.z1]] });
  }
  if (skyway) push({ kind: 'skyway', name: '북악스카이웨이', grade: 'arterial', lanes: 2, halfWidth: HALF[RC.LOCAL], points: skyway.map((p) => p.slice()) });

  // 연결로: 도로 띠에서 바깥으로 거리 지도(다익스트라, 8방향)를 퍼뜨리고 출입구·역 출구·다리 끝에서 거꾸로 따라감
  const N = NX * NZ, onRoad = new Uint8Array(N);
  for (const rd of roads) for (const k of rasterizeRoad(rd)) onRoad[k] = 1;
  const railRes = map.transport?.railReserve || map.railReserve;
  const walk = (k) => {
    const t = map.tile[k];
    if (t === T.WATER || (t === T.BRIDGE && map.bkind[k] === 1)) return false;
    if (map.zone[k] === ZN.LANDMARK) return false;
    if (map.express[k] === EX.ROAD) return false;   // 강변 전용 띠는 건널목(EX.CROSS)으로만
    if (railRes && railRes[k]) return false;
    return true;
  };
  const dist = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const heap = []; // [d, k]
  const hpush = (d, k) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const hpop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r2 = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r2 < heap.length && heap[r2][0] < heap[s][0]) s = r2; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return top; };
  for (let k = 0; k < N; k++) if (onRoad[k]) { dist[k] = 0; hpush(0, k); }
  const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.length) {
    const [d, k] = hpop();
    if (d > dist[k] || d > 80) continue;
    const x = k % NX, z = (k / NX) | 0;
    for (const [dx, dz, w] of D8) {
      const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue;
      const j = Z * NX + X;
      if (!walk(j)) continue;
      if (dx && dz && (!walk(z * NX + X) || !walk(Z * NX + x))) continue; // 대각선은 양 옆 칸도 지나갈 수 있어야
      const nd = d + w;
      if (nd < dist[j]) { dist[j] = nd; prev[j] = k; hpush(nd, j); }
    }
  }
  // 출발점 (출입구 바로 앞 칸이 랜드마크 부지면 가장 가까운 걸을 수 있는 칸으로)
  const starts = [];
  for (const d of map.doors || []) starts.push({ what: `출입구 ${d.id}`, x: d.x, z: d.z });
  for (const st of map.transport?.stationAnchors || []) starts.push({ what: `역 ${st.name}`, x: st.exitX, z: st.exitZ });
  for (const b of map.bridgeInfo) for (const [i, k] of [[0, b.nEnd], [1, b.sEnd]]) starts.push({ what: `${b.name} ${i ? '남' : '북'}쪽 끝`, x: (k % NX) + 0.5 - HX, z: ((k / NX) | 0) + 0.5 - HZ });
  for (const s of starts) {
    const [tx, tz] = tileOf(s.x, s.z);
    let best = -1, bd = Infinity;
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const X = tx + dx, Z = tz + dz; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue;
      const j = Z * NX + X, d = dist[j] + Math.hypot(dx, dz) * 0.5;
      if (d < bd) { bd = d; best = j; }
    }
    if (best < 0 || !Number.isFinite(dist[best])) { report.connectors.push({ what: s.what, len: null }); continue; }
    if (dist[best] === 0) { report.connectors.push({ what: s.what, len: 0 }); continue; }
    const path = [];
    for (let k = best; k >= 0; k = prev[k]) { path.push([(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ]); if (onRoad[k]) break; }
    const pts = simplify(path, 0.45), L = len(pts);
    report.connectors.push({ what: s.what, len: +L.toFixed(1) });
    if (L > CONNECTOR_MAX) report.long.push(`${s.what} ${L.toFixed(1)}칸`);
    if (pts.length >= 2) push({ kind: 'connector', name: `연결로 (${s.what})`, grade: 'connector', lanes: 2, halfWidth: HALF[RC.LOCAL], points: pts });
  }
  for (const r of roads) r.points = r.points.map(([x, z]) => [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000]);
  return { roads, report };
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
