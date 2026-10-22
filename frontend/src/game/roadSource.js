// ============================================================
//  실제 도로 원본(shared/seoul-roads.src.json, 경위도) → 서울섬 도로망 (roads.json 모양) (순수 데이터 — node 에서 그대로 씀)
//   1) 경위도 → geo() (한강 넓히기 포함) → 1.5칸 허용 오차로 단순화 (자잘한 굽이는 버리고 큰 흐름만)
//   2) 잘라내기: 바다·한강 위, 강변 전용 띠(올림픽대로·강변북로) 위, 지천 보존 칸에서는 끊음 · 랜드마크 부지는 차도 띠가 닿으면 끊음 → 짧은 조각은 버림
//      지천을 따라 달리는 구간은 옆 땅으로 비킴 (avoidStreams), 건너는 곳은 그대로 (판정에서 작은 다리)
//   3) 차선: 도시고속도로 4차선 · 다리 잇는 대로는 다리 끝에서 BRIDGE_NEAR 칸까지 4차선, 그 뒤는 2차선 · 간선 2차선
//   4) 한강 다리 상판은 지도에 이미 있는 다리(bridgeInfo) 그대로
//   5) 철도: 2차선은 철도를 건너지 않게 교차 앞뒤를 자르고, 4차선이 45° 보다 비스듬히 건너면 교차 앞뒤에서 꺾어 직각으로
//      4차선이라도 고가 비탈이 역 승강장에 걸리는 교차는 자름 · 교차가 아닌데 선로 예약대를 스치는 구간도 자름 (clipReserve)
//   6) 끊긴 조각 잇기·연결로(출입구·역 출구·다리 끝): 실제 하위 도로(secondary·tertiary)를 따라가는 길을 우선, 없으면 인공 연결로
//      강·바다·랜드마크 부지·강변 띠·선로·지천 보존 칸은 피함 (지천은 실제 하위 도로가 건너는 곳만)
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX, RC, geo, W } from './mapConst.js';
import { HALF, STREAM_KEEP } from './roadPlan.js';
import { PORTAL_H, RAMP_SAMPLES } from './railPlan.js';
import { deadEnds, terminiOf, nearOnLine, HAIRPIN_DEG, SHORT_FOUR } from './roadQuality.js';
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
export const SNAP_R = 3, SNAP_END = 1.5, SNAP_SKIP = 2.5; // 잇는 길·연결로 끝을 도로 중심선에 붙이는 거리 · 도로 끝점으로 붙이는 거리 · 붙인 끝에서 건너뛸 수 있는 점 거리
const STEP = 0.25;

// 지천 보존 칸 (roadPlan.streamGuard 와 같은 칸)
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

// 랜드마크·공원 부지 (공원 안 이미 깔린 다리 진입로는 뺌)
export const siteAt = (map, k) => map.zone[k] === ZN.LANDMARK || (map.zone[k] === ZN.PARK && map.tile[k] !== T.ROAD);

// 실제 도로가 지나갈 수 있는 칸인지 (없으면 그 자리에서 끊음). why: 끊은 까닭 (보고용)
export function roadCellBlocked(map, tx, tz) {
  if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return 'outside';
  const k = tz * NX + tx, t = map.tile[k];
  if (t === T.BRIDGE && map.bkind[k] === 1) return 'han-bridge';
  if (t === T.WATER && map.wk[k] !== 2) return 'water';            // 2 = 지천 (WK.STREAM)
  if (map.zone[k] === ZN.LANDMARK) return 'landmark';
  if (map.zone[k] === ZN.PARK && t !== T.ROAD) return 'park';       // 공원 부지(서울숲·올림픽공원 등)는 이미 깔린 다리 진입로만
  if (map.express[k] !== EX.NONE) return 'express';
  if (keepAt(tx, tz)) return 'stream-keep';
  return null;
}

export function buildFromSource(map, src, { skyway = null, minor = [] } = {}) {
  const roads = [], report = { cut: [], dropped: [], connectors: [], long: [], trimmed: [], railCut: [], bend: [], links: [], islands: [], stream: [] };
  const key = ([x, z]) => `${Math.round(x * 1000) / 1000},${Math.round(z * 1000) / 1000}`;
  const push = (r) => { r.id = roads.length; r.from = key(r.points[0]); r.to = key(r.points.at(-1)); roads.push(r); };
  // 다리 끝 (세계 좌표): 상판 가운데 줄의 북쪽·남쪽 끝
  const bridgeEnds = {};
  for (const b of map.bridgeInfo) bridgeEnds[b.name] = [[(b.x0 + b.x1) / 2, b.z0], [(b.x0 + b.x1) / 2, b.z1]];

  src.roads.forEach((r, order) => { for (const line of joinEnds(r.lines.map((l) => l.map(([lo, la]) => geo(lo, la))))) {
    const pts = simplify(line, SRC_SIMPLIFY);
    // 잘라내기 + 다리 잇는 대로 4차선 구간 나누기 → 같은 종류가 이어지는 조각마다 하나의 도로
    const dense = densify(pts), why = {};
    let run = [], runLanes = 0;
    const flush = () => {
      if (run.length >= 2) {
        const p = simplify(run, 0.05);
        if (len(p) >= MIN_PIECE) push({ priority: r.priority || 0, order, kind: runLanes === 4 ? (r.grade === 'expressway' ? 'expressway' : 'arterial') : 'local', name: r.name, grade: r.grade, lanes: runLanes, halfWidth: HALF[runLanes === 4 ? RC.ARTERIAL : RC.LOCAL], points: p });
        else report.dropped.push(`${r.name} ${len(p).toFixed(1)}칸`);
      }
      run = [];
    };
    const hw = HALF[r.lanes === 4 ? RC.ARTERIAL : RC.LOCAL];
    for (const p of dense) {
      const [tx, tz] = tileOf(p[0], p[1]), blocked = roadCellBlocked(map, tx, tz) || (bandTiles(p[0], p[1], hw).some((k) => siteAt(map, k)) ? 'landmark' : null);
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
  } });
  avoidStreams(roads, map, report);
  trimParallel(roads, report);
  // ---------- 철도와 만나는 곳 ----------
  //  2차선 도로는 철도를 건너지 않음 (교차 앞뒤 CROSS_CUT 칸을 잘라냄) · 4차선은 남기되 45° 보다 비스듬하면 교차 앞뒤에서 꺾어 직각으로
  const railSamples = map.transport?.railSamples || [], railLoop = railSamples.map((s) => [s.x, s.z]);
  if (railLoop.length) {
    cutRailCrossings(roads, railLoop, report, { samples: railSamples, stationSamples: (map.transport.stationAnchors || []).map((s) => s.sample) });
    bendLowAngle(roads, railLoop, map, report);
    clipReserve(roads, railLoop, map.transport.railReserve, report);
  }
  clipBand(roads, (k) => siteAt(map, k), report, '부지'); // 지천을 비키거나 철도에서 꺾으며 랜드마크·공원 부지에 닿은 구간
  trimParallel(roads, report, { sameOnly: true });          // 철도·부지에서 잘리며 새로 생긴 같은 노선 토막끼리 겹침
  // 한강 다리: 상판 + 양 끝 진입로 (지도에 깔린 다리 칸 중 가운데 두 줄의 끝까지, 양 끝 반듯하게)
  //  진입로는 공원 부지(서울숲 등) 앞에서 멈춤 (공원 안으로 뻗으면 막다른 넓은 길이 남음)
  for (const b of map.bridgeInfo) {
    const cx = (b.x0 + b.x1) / 2, col = Math.floor(cx + HX), laid = new Set(b.tiles);
    const reach = (z, dz) => { let e = z; for (let t = z + dz; t >= 0 && t < NZ; t += dz) { const k = t * NX + col; if (!laid.has(k) || map.zone[k] === ZN.PARK) break; e = t; } return e; };
    const zN = reach(Math.floor(b.z0 + HZ), -1) - HZ, zS = reach(Math.floor(b.z1 + HZ) - 1, 1) + 1 - HZ;
    push({ kind: 'bridge', name: b.name, grade: 'bridge', lanes: 4, halfWidth: (b.x1 - b.x0) / 2, caps: 'flat', points: [[cx, Math.min(b.z0, zN)], [cx, Math.max(b.z1, zS)]] });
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
    if (siteAt(map, k)) return false;
    if (map.express[k] === EX.ROAD) return false;   // 강변 전용 띠는 건널목(EX.CROSS)으로만
    if (railRes && railRes[k]) return false;
    if (keepAt(k % NX, (k / NX) | 0)) return false;
    return true;
  };
  const stepCost = (k) => (minorMask[k] ? 0.35 : 1.6);
  // 판정 칠하기(roadPaint)가 차도로 칠하는 칸 (선로 예약대는 4차선 교차의 포털 개구부만 → 덩어리 셈에서 따로)
  const paveOk = (k) => {
    const t = map.tile[k];
    if (t === T.WATER) return map.wk[k] === 2 && !keepAt(k % NX, (k / NX) | 0);
    return !siteAt(map, k) && map.express[k] !== EX.ROAD && !(railRes && railRes[k]);
  };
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
  // a → b 곧은 선이 지나갈 수 있는 칸(또는 이미 깐 도로 칸)만 지나는지
  const clearLine = (a, b) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP);
    for (let j = 0; j <= n; j++) {
      const [tx, tz] = tileOf(a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n);
      if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return false;
      const k = tz * NX + tx;
      if (!walk(k) && !paveOk(k)) return false;
    }
    return true;
  };
  // 잇는 길·연결로 끝(칸 가운데)을 닿는 도로 중심선 위로: SNAP_R 안의 가장 가까운 점, 그 도로 끝에서 SNAP_END 안이면 끝점 그대로
  //  (칸 가운데 끝점이 이어 붙는 도로 중심선과 어긋나 계단처럼 꺾이고 중앙선이 끊겨 보이지 않게 · 끝점이 같으면 같은 이음으로 봄)
  const snapEnd = (pts, first, ids) => {
    const i = first ? 0 : pts.length - 1, p = pts[i];
    let best = null;
    for (const id of ids) {
      const r = roads[id];
      if (!r || r.kind === 'bridge') continue;
      for (let j = 0; j < r.points.length - 1; j++) {
        const a = r.points[j], b = r.points[j + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)), q = [a[0] + dx * u, a[1] + dz * u], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d <= SNAP_R && (!best || d < best.d)) best = { d, q, r };
      }
    }
    if (!best) return pts;
    let q = best.q;
    for (const e of [best.r.points[0], best.r.points.at(-1)]) if (Math.hypot(e[0] - q[0], e[1] - q[1]) <= SNAP_END) q = e.slice();
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.05) return pts;
    // 원래 끝(닿은 칸 가운데)은 두고 중심선 위 점을 하나 더 이음 → 닿은 칸은 그대로 덮고 끝은 중심선에서 만남
    //  그 사이 점은 건너뛰어도 지나갈 수 있는 칸만 지나면 뺌 (칸 가운데로 옆걸음했다가 돌아오는 꺾임이 남지 않게)
    let out = first ? [q, ...pts] : [...pts, q].reverse();
    while (out.length > 2 && Math.hypot(out[1][0] - q[0], out[1][1] - q[1]) <= SNAP_SKIP && clearLine(out[0], out[2])) out.splice(1, 1);
    return first ? out : out.reverse();
  };
  // 도로 덩어리: 그린 도로 칸 + 강변 전용 띠(건널목 포함) — 띠는 다리 끝·강변을 잇는 큰길로 봄
  const components = () => {
    const on = new Int32Array(N).fill(-1), owner = new Int32Array(N).fill(-1);
    roads.forEach((rd, i) => { for (const k of rasterizeRoad(rd)) if (paveOk(k) || rd.kind === 'bridge' || (rd.lanes >= 4 && railRes?.[k])) { on[k] = 0; owner[k] = i; } });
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
        const { pts: raw, real, L } = toPath(end, prev), pts = snapEnd(snapEnd(raw, true, groups[comp[end]].roads), false, groups[gi].roads); // 닿은 덩어리 · 출발 덩어리의 도로에만 // 닿은 덩어리 · 출발 덩어리의 도로에만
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
  const onRoad = new Uint8Array(N), deck = new Uint8Array(N), owner = new Int32Array(N).fill(-1); // deck: 한강 다리 상판 (다리 끝 연결로의 도착으로 치지 않음)
  roads.forEach((rd, i) => { for (const k of rasterizeRoad(rd)) { onRoad[k] = 1; owner[k] = i; if (rd.kind === 'bridge') deck[k] = 1; } });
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
    const { pts: raw, real, L } = toPath(end, prev), pts = owner[end] >= 0 ? snapEnd(raw, true, [owner[end]]) : raw; // 닿은 도로에만 · 출입구·역·다리 끝 쪽은 그대로
    report.connectors.push({ what: s.what, len: +L.toFixed(1), real: real >= 0.6 });
    if (L > CONNECTOR_MAX) report.long.push(`${s.what} ${L.toFixed(1)}칸 (${real >= 0.6 ? '실제 하위 도로' : '인공'})`);
    if (pts.length >= 2) {
      push({ kind: 'connector', name: `연결로 (${s.what})`, grade: 'connector', real: real >= 0.6, lanes: 2, halfWidth: HALF[RC.LOCAL], points: pts });
      for (const k of rasterizeRoad(roads.at(-1))) { onRoad[k] = 1; if (owner[k] < 0) owner[k] = roads.length - 1; }
    }
  }
  snapNodes(roads, map, report);
  // ---------- 막다른 끝 ----------
  //  바다·한강 앞: 마지막 교차로(다른 길이 붙거나 엇갈리는 곳 · 출입구·역 연결로가 붙은 곳)까지 잘라냄
  //  그 밖: DEAD_LINK 칸 안의 다른 길·강변 띠까지 잇고, 못 이으면 DEAD_SHORT 칸 미만 토막은 지우고 긴 길은 마지막 교차로까지 자름
  //  출입구·역 출구 옆 끝(의도된 종점)은 그대로 (roadQuality.deadEnds)
  const termini = terminiOf(map);
  report.deadEnds = { linked: 0, trimmed: 0, removed: 0 }; report.deadLog = [];
  for (let round = 0; round < 200; round++) {
    const dead = deadEnds(map, roads, termini);
    if (!dead.length) break;
    const d = dead[0], r = d.road;
    if (d.why !== 'sea') {
      // 다른 길(자기 빼고)·강변 띠까지 길 찾기
      const mask = new Uint8Array(N);
      roads.forEach((o) => { if (o !== r) for (const k of rasterizeRoad(o)) mask[k] = 1; });
      for (let k = 0; k < N; k++) if (map.express[k] !== EX.NONE && map.tile[k] !== T.WATER) mask[k] = 1;
      const [tx, tz] = tileOf(d.p[0], d.p[1]), src = [];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const X = tx + dx, Z = tz + dz; if (X >= 0 && Z >= 0 && X < NX && Z < NZ && walk(Z * NX + X)) src.push(Z * NX + X); }
      const [end, prev] = src.length ? search(src, (k) => mask[k] === 1, DEAD_LINK * 1.6) : [-1];
      if (end >= 0) {
        const { pts: raw, real, L } = toPath(end, prev);
        if (L <= DEAD_LINK) {
          const hitRoads = roads.map((o, i) => i).filter((i) => roads[i] !== r && nearOnLine(raw[0], roads[i].points).d <= roads[i].halfWidth + 1);
          const pts = snapEnd([...raw.slice(0, -1), d.p.slice()], true, hitRoads);
          push({ kind: 'link', name: real >= 0.6 ? '실제 하위 도로' : '인공 연결로', grade: 'link', real: real >= 0.6, lanes: 2, halfWidth: HALF[RC.LOCAL], points: pts });
          report.deadEnds.linked++; report.deadLog.push(`잇기 ${r.name}#${r.id} (${d.why}) ${L.toFixed(1)}칸`); continue;
        }
      }
      if (len(r.points) < DEAD_SHORT) { roads.splice(roads.indexOf(r), 1); report.deadEnds.removed++; report.deadLog.push(`지움 ${r.name}#${r.id} (${d.why}) ${len(r.points).toFixed(1)}칸`); continue; }
    }
    // 마지막 교차로까지 자르기
    const cuts = [];
    for (const o of roads) {
      if (o === r) continue;
      for (const q of [o.points[0], o.points.at(-1)]) { const n = nearOnLine(q, r.points); if (n.d <= r.halfWidth + 0.3) cuts.push(n.s); }
      for (let i = 0; i < r.points.length - 1; i++) for (let j = 0; j < o.points.length - 1; j++) { const h = intersect(r.points[i], r.points[i + 1], o.points[j], o.points[j + 1]); if (h) cuts.push(nearOnLine(h.p, r.points).s); }
    }
    const total = len(r.points), keep = d.first ? cuts.filter((c) => c > 0.5) : cuts.filter((c) => c < total - 0.5);
    if (!keep.length) { roads.splice(roads.indexOf(r), 1); report.deadEnds.removed++; report.deadLog.push(`지움(교차로 없음) ${r.name}#${r.id} (${d.why}) ${total.toFixed(1)}칸`); continue; }
    const cut = d.first ? Math.min(...keep) : Math.max(...keep), piece = d.first ? slicePath(r.points, cut, total) : slicePath(r.points, 0, cut);
    if (len(piece) < 1) { roads.splice(roads.indexOf(r), 1); report.deadEnds.removed++; continue; }
    report.deadLog.push(`자름 ${r.name}#${r.id} (${d.why}) ${(total - len(piece)).toFixed(1)}칸 잘라냄`); r.points = piece; report.deadEnds.trimmed++;
  }
  removeHairpins(roads, report);
  mergeShortFour(roads, report);
  // 자르고 꺾은 뒤의 끝점으로 번호·이음 이름을 다시
  roads.forEach((r, i) => { r.points = r.points.map(([x, z]) => [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000]); r.id = i; r.from = key(r.points[0]); r.to = key(r.points.at(-1)); });
  return { roads, report };
}

export const DEAD_LINK = 16, DEAD_SHORT = 8; // 막다른 끝: 이 길이 안에서 다른 길로 잇기 · 못 이으면 이보다 짧은 토막은 지움

// 되접힌 꼭짓점(HAIRPIN_DEG 넘게 꺾임) 빼기: 그 꼭짓점을 건너뛰어 앞뒤를 바로 이음 (교차로 밖 차선 파편 · 노란 V자가 남지 않게)
function removeHairpins(roads, report) {
  const lim = Math.cos((HAIRPIN_DEG * Math.PI) / 180);
  let n = 0;
  for (const r of roads) {
    if (r.kind === 'bridge') continue;
    for (let again = true; again;) {
      again = false;
      for (let j = 1; j < r.points.length - 1; j++) {
        const a = r.points[j - 1], b = r.points[j], c = r.points[j + 1], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
        if ((u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1) < lim) { r.points.splice(j, 1); n++; again = true; break; }
      }
    }
  }
  report.hairpins = n;
}

// 6칸(SHORT_FOUR) 미만 4차선 토막: 같은 이름·같은 차선 수 길과 끝이 맞닿으면 합치고, 아니면 2차선으로 (차선 없는 넓은 토막이 남지 않게)
function mergeShortFour(roads, report) {
  let merged = 0, narrowed = 0;
  for (let again = true; again;) {
    again = false;
    for (const r of roads) {
      if (r.kind === 'bridge' || r.lanes < 4 || len(r.points) >= SHORT_FOUR) continue;
      const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
      const o = roads.find((x) => x !== r && x.kind !== 'bridge' && x.name === r.name && x.lanes === r.lanes && [x.points[0], x.points.at(-1)].some((e) => near(e, r.points[0]) || near(e, r.points.at(-1))));
      if (o) {
        const rp = r.points;
        if (near(o.points.at(-1), rp[0])) o.points = [...o.points, ...rp.slice(1)];
        else if (near(o.points.at(-1), rp.at(-1))) o.points = [...o.points, ...rp.slice(0, -1).reverse()];
        else if (near(o.points[0], rp.at(-1))) o.points = [...rp.slice(0, -1), ...o.points];
        else o.points = [...rp.slice(1).reverse(), ...o.points];
        roads.splice(roads.indexOf(r), 1); merged++; again = true; break;
      }
      r.lanes = 2; r.halfWidth = HALF[RC.LOCAL]; if (r.kind === 'expressway' || r.kind === 'arterial') r.kind = 'local'; narrowed++;
    }
  }
  report.shortFour = { merged, narrowed };
}

// ---------- 노드 정리: 도로 끝을 교차점 하나로 ----------
//  NODE_R 칸 안에 모인 도로 끝들 = 한 노드. 노드 자리: 그 자리를 지나가는 도로가 있으면 그 중심선 위(T자), 없으면 등급이 가장 높은 도로의 끝
//  (큰길은 그대로 두고 작은 길 끝을 옮김) → 각 끝을 노드로 옮기고 노드 NODE_CLEAR 칸 안 꼭짓점은 빼서 V자 꺾임이 없게
//  옮긴 구간이 부지·물·강변 전용 띠에 닿으면 그 끝은 그대로 · 노드에서 거의 같은 방향(OVERLAP_DEG 안)으로 겹쳐 나가는 낮은 등급 길은
//  겹친 앞부분을 잘라 상대 길 옆구리에 붙임 (끝이 한 점에서 안 만나 거리장 합집합이 부풀고, 교차로로 안 잡혀 차선이 안 끊기던 곳)
export const NODE_R = 3, NODE_CLEAR = 2.5, OVERLAP_DEG = 20, TURN_MAX = 100;
const nodeRank = (r) => (r.kind === 'bridge' ? 300 : r.grade === 'expressway' ? 200 : r.lanes >= 4 ? 150 : r.kind === 'link' ? 40 : r.kind === 'connector' ? 20 : 100);
function snapNodes(roads, map, report) {
  const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const nearOn = (p, r) => { let best = { d: Infinity }; for (let i = 0; i < r.points.length - 1; i++) { const a = r.points[i], b = r.points[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)), q = [a[0] + dx * u, a[1] + dz * u], d = d2(p, q); if (d < best.d) best = { d, q, i }; } return best; };
  // 옮긴 구간이 지나갈 수 있는지 · express: 강변 전용 띠도 허용 (한강 다리 끝 노드: 띠 칸은 그림에서 가려지고 판정에서 빠짐)
  const okBand = (pts, hw, express = false) => densify(pts).every(([x, z]) => { const [tx, tz] = tileOf(x, z); if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return false; return bandTiles(x, z, hw).every((k) => { const t = map.tile[k]; return !siteAt(map, k) && (express || map.express[k] !== EX.ROAD) && !(t === T.WATER && map.wk[k] !== 2) && !(t === T.BRIDGE && map.bkind[k] === 1); }); });
  // 끝 하나를 node 로: 끝 쪽 꼭짓점 중 node 에서 NODE_CLEAR 안인 것은 빼고 node 를 새 끝으로 · 바뀐 구간이 막힌 칸에 닿으면 그대로
  const moveEnd = (r, first, node, express = false) => {
    let pts = first ? r.points.slice() : r.points.slice().reverse();
    if (d2(pts[0], node) < 1e-3) return true;
    let j = 1; while (j < pts.length - 1 && d2(pts[j], node) < NODE_CLEAR) j++;
    const next = [node, ...pts.slice(j)];
    if (len(next) < 1) return false;
    // 끝을 옮긴 뒤 첫 구간이 원래 길 방향에서 TURN_MAX 넘게 꺾이면 (노드가 길 뒤쪽) 옮기지 않음 → 되접힘 방지
    const o = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]], nv = [next[1][0] - next[0][0], next[1][1] - next[0][1]];
    if ((o[0] * nv[0] + o[1] * nv[1]) / ((Math.hypot(...o) * Math.hypot(...nv)) || 1) < Math.cos((TURN_MAX * Math.PI) / 180)) return false;
    if (r.kind !== 'bridge' && !okBand(next.slice(0, 2), r.halfWidth, express)) return false;
    r.points = first ? next : next.reverse();
    return true;
  };
  let snapped = 0, kept = 0;
  const ends = [];
  roads.forEach((r) => { ends.push({ r, first: true }); ends.push({ r, first: false }); });
  const at = (e) => (e.first ? e.r.points[0] : e.r.points.at(-1));
  // 묶는 거리: NODE_R 과 두 길 반폭 합 + 0.5 중 큰 값 (반폭 3칸인 한강 다리 끝에 붙는 4차선 끝도 잡히게)
  //  무리 안의 모든 끝이 서로 묶는 거리 안일 때만 한 노드 (사슬처럼 이어 멀리 떨어진 끝까지 한 노드가 되면 길이 되접힘)
  const joinR = (a, b) => Math.max(NODE_R, a.r.halfWidth + b.r.halfWidth + 0.5);
  const pairs = [];
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) { const d = d2(at(ends[i]), at(ends[j])); if (ends[i].r !== ends[j].r && d <= joinR(ends[i], ends[j])) pairs.push([d, i, j]); }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const gid = ends.map((_, i) => i), members = new Map(ends.map((_, i) => [i, [i]]));
  for (const [, i, j] of pairs) {
    const gi = gid[i], gj = gid[j]; if (gi === gj) continue;
    const A = members.get(gi), B = members.get(gj);
    if (!A.every((a) => B.every((b) => ends[a].r !== ends[b].r && d2(at(ends[a]), at(ends[b])) <= joinR(ends[a], ends[b])))) continue;
    for (const b of B) gid[b] = gi;
    A.push(...B); members.delete(gj);
  }
  const groups = [...members.values()].map((ix) => ix.map((i) => ends[i]));
  for (const list of groups) {
    const mine = new Set(list.map((e) => e.r));
    const c = [list.reduce((a, e) => a + at(e)[0], 0) / list.length, list.reduce((a, e) => a + at(e)[1], 0) / list.length];
    // 지나가는 길 (끝이 아닌 몸통이 NODE_R 안) → T자: 그 중심선 위
    let node = null, through = null, atBridge = false;
    for (const o of roads) {
      if (mine.has(o)) continue;
      const n = nearOn(c, o);
      if (n.d > NODE_R || d2(n.q, o.points[0]) < 1.5 || d2(n.q, o.points.at(-1)) < 1.5) continue;
      if (!through || nodeRank(o) > nodeRank(through.o) || (nodeRank(o) === nodeRank(through.o) && n.d < through.d)) through = { o, ...n };
    }
    if (through) node = through.q;
    else if (list.length >= 2) { const top = list.slice().sort((a, b) => nodeRank(b.r) - nodeRank(a.r) || len(b.r.points) - len(a.r.points))[0]; node = at(top).slice(); atBridge = top.r.kind === 'bridge'; }
    else continue;
    for (const e of list) { if (d2(at(e), node) < 1e-3) continue; if (e.r.kind === 'bridge') { kept++; continue; } if (moveEnd(e.r, e.first, node, atBridge)) snapped++; else kept++; }
    if (through) { // 지나가는 길에 노드를 꼭짓점으로 (그림이 T자 교차로를 정확히 잡게)
      const o = through.o, i = through.i;
      if (d2(o.points[i], node) > 0.05 && d2(o.points[i + 1], node) > 0.05) o.points.splice(i + 1, 0, node.slice());
    }
  }
  // 노드에서 거의 같은 방향으로 겹쳐 나가는 길: 낮은 등급 길의 겹친 앞부분을 잘라 상대 길 옆구리에 붙임 (다 겹치면 뺌)
  const cosMax = Math.cos((OVERLAP_DEG * Math.PI) / 180), drop = new Set();
  let merged = 0;
  for (const a of roads) for (const first of [true, false]) {
    if (a.kind === 'bridge' || drop.has(a)) continue;
    const pa = first ? a.points[0] : a.points.at(-1), qa = first ? a.points[1] : a.points.at(-2), la = d2(pa, qa) || 1, ua = [(qa[0] - pa[0]) / la, (qa[1] - pa[1]) / la];
    for (const b of roads) {
      if (b === a || drop.has(b) || nodeRank(b) < nodeRank(a) || (nodeRank(b) === nodeRank(a) && len(b.points) <= len(a.points))) continue;
      const n = nearOn(pa, b); if (n.d > 0.05) continue;
      const bq = b.points[Math.min(n.i + 1, b.points.length - 1)], bp = b.points[n.i], lb = d2(bp, bq) || 1;
      const cos = Math.abs(ua[0] * (bq[0] - bp[0]) / lb + ua[1] * (bq[1] - bp[1]) / lb);
      if (cos < cosMax) continue;
      // a 를 끝에서부터 걸으며 b 띠 안(두 반폭 평균 + 0.3)인 동안은 겹침
      const dense = densify(first ? a.points : a.points.slice().reverse()), lim = (a.halfWidth + b.halfWidth) / 2 + 0.3;
      let k = 0; while (k < dense.length && nearOn(dense[k], b).d <= lim) k++;
      if (k <= 1) continue;
      if (k >= dense.length - 1) { if (a.kind === 'link' || a.kind === 'connector' || len(a.points) < 6) drop.add(a); continue; }
      const rest = simplify(dense.slice(k), 0.05), attach = nearOn(rest[0], b).q;
      const next = [attach, ...rest];
      if (!okBand(next.slice(0, 2), a.halfWidth)) continue;
      a.points = first ? next : next.reverse();
      merged++;
      break;
    }
  }
  // 양 끝이 같은 길(그 길 반폭 안)에 붙은 잇는 길·연결로는 그 길로 돌아오는 고리라 뺌 (다리 끝 연결로가 다리로 돌아오던 것)
  for (const a of roads) {
    if ((a.kind !== 'link' && a.kind !== 'connector') || drop.has(a)) continue;
    if (roads.some((o) => o !== a && !drop.has(o) && [a.points[0], a.points.at(-1)].every((p) => nearOn(p, o).d <= o.halfWidth + 0.3))) drop.add(a);
  }
  for (let i = roads.length - 1; i >= 0; i--) if (drop.has(roads[i]) || len(roads[i].points) < 0.5) roads.splice(i, 1);
  report.nodes = `끝 ${snapped}개를 노드로 옮김 (막힌 칸이라 그대로 ${kept}) · 겹쳐 들어오는 길 ${merged}개 정리 · ${drop.size}개 뺌`;
}

// 지천을 따라 달리는 도로: 차도 띠(반폭 + STREAM_MARGIN)에 지천 칸이 걸리면 옆으로 비켜 물가 땅 위로 (STREAM_SHIFT 칸까지)
//  옆으로 비켜도 물이 남는 곳(지천을 건너는 곳)은 그대로 → 판정에서 작은 다리
//  비키는 양은 1칸 가는 동안 SHIFT_SLOPE 칸 넘게 바뀌지 않게 앞뒤로 퍼뜨림 (꺾이거나 물결치지 않고 스르르 비킴)
export const STREAM_SHIFT = 5, SHIFT_SLOPE = 0.2, STREAM_MARGIN = 0.75, SHIFT_SIMPLIFY = 0.25;
function avoidStreams(roads, map, report) {
  const wet = (x, z) => {
    const [tx, tz] = tileOf(x, z);
    if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return false;
    const k = tz * NX + tx; return map.tile[k] === T.WATER && map.wk[k] === 2;
  };
  const W8 = Math.ceil(STREAM_SHIFT / SHIFT_SLOPE / STEP);
  for (const r of roads) {
    if (r.kind === 'bridge') continue;
    const d = densify(r.points), n = d.length, band = r.halfWidth + STREAM_MARGIN, nrm = [], side = [new Float64Array(n), new Float64Array(n)];
    let any = false;
    for (let i = 0; i < n; i++) {
      const a = d[Math.max(0, i - 2)], b = d[Math.min(n - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l; nrm.push([nx, nz]);
      const dryAt = (o) => {
        for (let s = -band; s <= band + 1e-9; s += 0.25) if (wet(d[i][0] + nx * (o + s), d[i][1] + nz * (o + s))) return false;
        return !roadCellBlocked(map, ...tileOf(d[i][0] + nx * o, d[i][1] + nz * o));
      };
      if (dryAt(0)) continue;
      any = true;
      // 양쪽으로 각각 처음 마르는 거리 (없으면 Infinity)
      for (const [si, sg] of [[0, 1], [1, -1]]) {
        side[si][i] = Infinity;
        for (let o = 0.25; o <= STREAM_SHIFT; o += 0.25) if (dryAt(sg * o)) { side[si][i] = o; break; }
      }
    }
    if (!any) continue;
    // 물에 걸린 구간(사이가 W8 안이면 한 구간)마다 한쪽 방향으로만: 마르는 점이 많은 쪽, 같으면 비키는 거리 합이 작은 쪽
    //  (점마다 방향이 섞이면 좌우 비킴이 서로 지워져 덜 비킴)
    const need = new Float64Array(n), hit = (k) => side[0][k] || side[1][k];
    for (let i = 0; i < n;) {
      if (!hit(i)) { i++; continue; }
      let last = i;
      for (let j = i; j < n && j - last <= W8; j++) if (hit(j)) last = j;
      const score = [0, 1].map((si) => { let ok = 0, c = 0; for (let k = i; k <= last; k++) if (hit(k) && Number.isFinite(side[si][k])) { ok++; c += side[si][k]; } return [ok, c]; });
      const si = score[0][0] !== score[1][0] ? (score[0][0] > score[1][0] ? 0 : 1) : score[0][1] <= score[1][1] ? 0 : 1;
      for (let k = i; k <= last; k++) if (hit(k) && Number.isFinite(side[si][k])) need[k] = (si ? -1 : 1) * side[si][k];
      i = last + 1;
    }
    const off = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let pos = 0, neg = 0;
      for (let j = Math.max(0, i - W8); j <= Math.min(n - 1, i + W8); j++) {
        const fall = SHIFT_SLOPE * Math.abs(i - j) * STEP;
        if (need[j] > 0) pos = Math.max(pos, need[j] - fall); else if (need[j] < 0) neg = Math.max(neg, -need[j] - fall);
      }
      off[i] = pos - neg;
    }
    let moved = 0, max = 0;
    for (const v of off) if (v) { moved += STEP; max = Math.max(max, Math.abs(v)); }
    r.points = simplify(d.map(([x, z], i) => [x + nrm[i][0] * off[i], z + nrm[i][1] * off[i]]), SHIFT_SIMPLIFY); // 0.25칸 계단으로 들쭉날쭉한 비킴이 물결로 남지 않게 (여유 STREAM_MARGIN 안)
    if (moved >= 1) report.stream.push(`${r.name} ${moved.toFixed(0)}칸 구간을 최대 ${max.toFixed(2)}칸 비킴`);
  }
}

// 같은 노선의 선 조각끼리 끝과 끝이 JOIN 칸 안이면 이어 붙임 (원본에서 머리핀을 끊거나 범위를 자르며 생긴 짧은 틈)
export const JOIN = 2;
function joinEnds(lines) {
  const out = lines.map((l) => l.slice());
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) for (let j = 0; j < out.length && !merged; j++) {
      if (i === j) continue;
      const a = out[i], b = out[j], d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
      // a 의 끝 → b 의 처음 (필요하면 b 를 뒤집음)
      const bb = d(a.at(-1), b[0]) <= JOIN ? b : d(a.at(-1), b.at(-1)) <= JOIN ? b.slice().reverse() : null;
      if (!bb) continue;
      out[i] = a.concat(bb); out.splice(j, 1); merged = true;
    }
  }
  return out;
}

// 칸 가운데가 (x, z) 에서 hw 안인 칸들 (차도 띠가 덮는 칸)
function bandTiles(x, z, hw) {
  const out = [];
  for (let tz = Math.floor(z + HZ - hw - 0.5); tz <= Math.floor(z + HZ + hw + 0.5); tz++) for (let tx = Math.floor(x + HX - hw - 0.5); tx <= Math.floor(x + HX + hw + 0.5); tx++) {
    if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) continue;
    if (Math.hypot(tx + 0.5 - HX - x, tz + 0.5 - HZ - z) <= hw + 1e-9) out.push(tz * NX + tx);
  }
  return out;
}
// 선로 예약대: 남은 철도 교차(4차선 포털) 앞뒤 RESERVE_REACH 칸 말고는 차도 띠가 예약대에 들어가지 않게 자름 (선로 옆을 스치는 도로)
export const RESERVE_REACH = 8;
function clipReserve(roads, loop, reserve, report) {
  const out = [];
  for (const r of roads) {
    const hits = railHits(r.points, loop).map((h) => h.s), dense = densify(r.points);
    let run = [], s = 0, cut = 0;
    const flush = () => { const p = simplify(run, 0.05); if (run.length >= 2 && len(p) >= MIN_PIECE) out.push({ ...r, points: p }); run = []; };
    for (let i = 0; i < dense.length; i++) {
      if (i) s += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
      const near = hits.some((h) => Math.abs(h - s) <= RESERVE_REACH);
      if (!near && bandTiles(dense[i][0], dense[i][1], r.halfWidth).some((k) => reserve[k])) { cut += STEP; flush(); } else run.push(dense[i]);
    }
    flush();
    if (cut >= 1) report.railCut.push(`${r.name} 선로 옆 ${cut.toFixed(0)}칸`);
  }
  roads.length = 0; out.forEach((r, i) => { r.id = i; roads.push(r); });
}

// 차도 띠가 bad 칸에 닿는 구간을 잘라냄 (짧게 남은 조각은 버림)
function clipBand(roads, bad, report, what) {
  const out = [];
  for (const r of roads) {
    const dense = densify(r.points); let run = [], cut = 0;
    const flush = () => { const p = simplify(run, 0.05); if (run.length >= 2 && len(p) >= MIN_PIECE) out.push({ ...r, points: p }); run = []; };
    for (const p of dense) { if (bandTiles(p[0], p[1], r.halfWidth).some(bad)) { cut += STEP; flush(); } else run.push(p); }
    flush();
    if (cut >= 1) report.cut.push(`${r.name}: ${what} ${cut.toFixed(0)}칸`);
  }
  roads.length = 0; out.forEach((r, i) => { r.id = i; roads.push(r); });
}

// 꺾은선 ab 와 cd 가 만나는 점 (없으면 null)
function intersect(a, b, c, d) {
  const r1 = [b[0] - a[0], b[1] - a[1]], r2 = [d[0] - c[0], d[1] - c[1]], den = r1[0] * r2[1] - r1[1] * r2[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * r2[1] - (c[1] - a[1]) * r2[0]) / den, u = ((c[0] - a[0]) * r1[1] - (c[1] - a[1]) * r1[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { p: [a[0] + r1[0] * t, a[1] + r1[1] * t], t, rail: [r2[0], r2[1]] } : null;
}
// 도로 꺾은선과 철도 고리가 만나는 곳들 (도로 위 거리 s, 점, 철도 방향)
export function railHits(points, loop) {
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
// 입체교차 고가 평탄부: 도로 중심선(교차점을 지나는 직선)에서 반폭 + PORTAL_SIDE 안의 선로 샘플 수 (한쪽)
//  역 승강장(샘플 ± PLATFORM_HALF)은 포털 비탈이 STATION_H 보다 낮아야 함 (railHeights 와 같은 비탈 공식)
export const PORTAL_SIDE = 1.45, PLATFORM_HALF = 4.2, STATION_H = 0.2;
export function portalPlateau(samples, sample, p, dir, halfWidth) {
  const n = samples.length, lineD = (s) => Math.abs(-(s.x - p[0]) * dir[1] + (s.z - p[1]) * dir[0]);
  let P = 0;
  while (P < 60 && (lineD(samples[(sample + P + 1) % n]) < halfWidth + PORTAL_SIDE || lineD(samples[(sample - P - 1 + n) % n]) < halfWidth + PORTAL_SIDE)) P++;
  return P;
}
export function stationClash(n, stationSamples, sample, P) {
  const cyc = (a, b) => { const d = Math.abs(a - b) % n; return Math.min(d, n - d); };
  const smooth01 = (u) => { const t = Math.min(1, Math.max(0, u)); return t * t * (3 - 2 * t); };
  const rampAt = (gap) => { const d = gap - P; return d <= 0 ? PORTAL_H : d > RAMP_SAMPLES ? 0 : PORTAL_H * smooth01(1 - d / (RAMP_SAMPLES + 1)); };
  return stationSamples.find((s) => rampAt(cyc(s, sample) - PLATFORM_HALF) >= STATION_H);
}
const nearestSample = (samples, p) => { let best = 0, bd = Infinity; samples.forEach((s, i) => { const d = Math.hypot(s.x - p[0], s.z - p[1]); if (d < bd) { bd = d; best = i; } }); return best; };

export const CROSS_CUT = 3;
//  2차선은 철도를 건너지 않음 · 4차선도 고가 비탈이 역 승강장에 걸리는 교차는 잘라냄 (rail.stations 가 있을 때)
function cutRailCrossings(roads, loop, report, rail) {
  const out = [];
  for (const r of roads) {
    let hits = railHits(r.points, loop);
    if (r.lanes >= 4) hits = rail ? hits.filter((h) => stationClash(rail.samples.length, rail.stationSamples, nearestSample(rail.samples, h.p), portalPlateau(rail.samples, nearestSample(rail.samples, h.p), h.p, h.dir, r.halfWidth)) !== undefined) : [];
    if (!hits.length) { out.push(r); continue; }
    const total = len(r.points); let s = 0;
    for (const h of hits) { const piece = slicePath(r.points, s, h.s - CROSS_CUT); if (len(piece) >= MIN_PIECE) out.push({ ...r, points: piece }); s = h.s + CROSS_CUT; }
    const tail = slicePath(r.points, s, total); if (len(tail) >= MIN_PIECE) out.push({ ...r, points: tail });
    report.railCut.push(`${r.name}${r.lanes >= 4 ? '(4차선, 역 승강장 가까이)' : ''} ${hits.length}곳`);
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
//  도시고속도로끼리(갈라지고 합쳐지는 곳)는 차도가 겹치는 EX_SPACING 칸 안만, 원본 노선 목록 앞쪽을 남김
//  같은 노선 조각끼리(원본에서 한 줄로 못 합친 양방향 차로 · 지천 양쪽 둑 등)는 SPACING 안에서 긴 조각을 남김 · 끝과 끝이 이어지는 곳은 그대로
export const SPACING = 8, EX_SPACING = 5;
const rank = (r) => (r.grade === 'expressway' ? 100 : r.grade === 'bridge' ? (r.lanes === 4 ? 90 : 50) : (r.priority || 1) + 10 * 0);
function trimParallel(roads, report, { sameOnly = false } = {}) {
  const order = roads.slice().sort((a, b) => rank(b) - rank(a) || a.order - b.order || len(b.points) - len(a.points));
  const kept = [];
  const both = (o, r) => o.grade === 'expressway' && r.grade === 'expressway';
  const parallelNear = (x, z, u, r) => kept.some((o) => {
    const same = o.name === r.name;
    if (sameOnly && !same) return false;
    if (!same && (both(o, r) ? o.order > r.order : rank(o) <= rank(r))) return false;
    const gap = same ? SPACING : both(o, r) ? EX_SPACING : SPACING;
    for (let i = 0; i < o.points.length - 1; i++) {
      const c = o.points[i], d = o.points[i + 1];
      if (segDist(x, z, c[0], c[1], d[0], d[1]) >= gap) continue;
      if (same) { // 가장 가까운 곳이 o 의 양 끝이면 이어지는 조각 → 겹침 아님
        const dx = d[0] - c[0], dz = d[1] - c[1], t = ((x - c[0]) * dx + (z - c[1]) * dz) / (dx * dx + dz * dz || 1);
        if ((i === 0 && t <= 0) || (i === o.points.length - 2 && t >= 1)) continue;
      }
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
