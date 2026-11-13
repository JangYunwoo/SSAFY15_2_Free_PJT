// ============================================================
//  실제 도로 원본(shared/seoul-roads.src.json, 경위도) → 동글서울 도로망 (roads.json 모양) (순수 데이터 — node 에서 그대로 씀)
//   1) 경위도 → geo() (한강 넓히기 포함) → 1.5칸 허용 오차로 단순화 (자잘한 굽이는 버리고 큰 흐름만)
//   2) 잘라내기: 바다·한강 위, 강변 전용 띠(올림픽대로·강변북로) 위, 지천 보존 칸에서는 끊음 · 랜드마크 부지는 차도 띠가 닿으면 끊음 → 짧은 조각은 버림
//      지천을 따라 달리는 구간은 옆 땅으로 비킴 (avoidStreams), 건너는 곳은 그대로 (판정에서 작은 다리)
//   3) 차선: 도시고속도로 4차선 · 다리 잇는 대로는 다리 끝에서 BRIDGE_NEAR 칸까지 4차선, 그 뒤는 2차선 · 간선 2차선
//      중랑 장미터널 옆 동부간선도로(src/data/roseTunnel.js narrow 상자)는 2차선 (편도 1차선)
//   4) 한강 다리 상판은 지도에 이미 있는 다리(bridgeInfo) 그대로
//   5) 철도: 2호선 순환열차가 도로 위로 고가로 넘어가서 도로는 그대로 (자르지 않음)
//   6) 끊긴 조각 잇기·연결로(출입구·역 출구·다리 끝): 실제 하위 도로(secondary·tertiary)를 따라가는 길을 우선, 없으면 인공 연결로
//      강·바다·랜드마크 부지·강변 띠·선로·지천 보존 칸은 피함 (지천은 실제 하위 도로가 건너는 곳만)
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX, RC, WK, geo, W } from './mapConst.js';
import { HALF, STREAM_KEEP, noFillMask } from './roadPlan.js';
import { PORTAL_H, RAMP_SAMPLES } from './railPlan.js';
import { deadEnds, terminiOf, nearOnLine, HAIRPIN_DEG, SHORT_FOUR, wavy, linkTurns, junctionClusters, endGroups, hairpins, shortFourLane } from './roadQuality.js';
import { simplify, rasterizeRoad, segDist } from './roadData.js';
import { RESIDENCE_LANES, ROAD_PLAN_RESIDENCES as RESIDENCES, residenceLotBounds } from '../data/residences.js'; // 철거한 단독주택 자리도 도로 계획엔 그대로
import { inRoadCut, STREAM_ROAD_CROSSINGS, FIXED_ROADS, LATE_CUTS, LATE_CLIPS, LATE_MERGES } from '../data/roadCuts.js';
import { ROSE_TUNNEL } from '../data/roseTunnel.js';
import { alignSongpaResidentialRoads } from './songpaRoads.js';
import { alignRequestedBridgeRoads } from './bridgeRoadAlignment.js';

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
export const PULL_PAD = 0.3; // 곧게 당길 때 2차선 띠 둘레 여유 (칸)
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
// 주거 건물 바닥 칸 (주택은 앞마당까지, src/data/residences.js): 랜드마크 부지처럼 도로가 지나가지 않음 (단지 길이 살린 실제 도로 토막이 건물을 가로지르지 않게)
const RESIDENCE_SITE = new Uint8Array(NX * NZ);
for (const b of RESIDENCES) { const r = residenceLotBounds(b); for (let z = Math.floor(r.z0 + HZ); z < Math.ceil(r.z1 + HZ); z++) for (let x = Math.floor(r.x0 + HX); x < Math.ceil(r.x1 + HX); x++) if (x >= 0 && z >= 0 && x < NX && z < NZ) RESIDENCE_SITE[z * NX + x] = 1; }
const RESIDENCE_BLOCK_PAD = 2; // 단지 블록: 건물·앞마당 둘레 이만큼 (칸)
// 차도를 내지 않는 구역 (src/data/roadCuts.js): 부지처럼 다룸
const ROAD_CUT = new Uint8Array(NX * NZ);
for (let k = 0; k < NX * NZ; k++) if (inRoadCut((k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ)) ROAD_CUT[k] = 1;
// 부지만 (차도 안 내는 구역 roadCuts 빼고): 칠하기에서 씀 · roads.json 에 있는 길(직접 놓은 길 등)은 그 구역 안이어도 칠함
export const plotAt = (map, k) => map.zone[k] === ZN.LANDMARK || (map.zone[k] === ZN.PARK && map.tile[k] !== T.ROAD) || RESIDENCE_SITE[k] === 1;
export const siteAt = (map, k) => map.zone[k] === ZN.LANDMARK || (map.zone[k] === ZN.PARK && map.tile[k] !== T.ROAD) || RESIDENCE_SITE[k] === 1 || ROAD_CUT[k] === 1;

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

// trunkOnly: 원본 노선을 섬에 맞춰 자른 큰 도로 + 한강 다리·진입로까지만 (잇는 길·연결로 전) — 2호선 순환열차 경로·정류장이 비켜 갈 도로 (roads.json trunk)
//  정류장 출구에 맞춰 생기는 연결로와 상관없어서, 정류장 → 연결로 → 정류장으로 맞물리지 않음
export function buildFromSource(map, src, { skyway = null, minor = [], residenceLanes = RESIDENCE_LANES, trunkOnly = false } = {}) {
  const roads = [], report = { cut: [], dropped: [], connectors: [], long: [], trimmed: [], railCut: [], bend: [], links: [], islands: [], stream: [] };
  const key = ([x, z]) => `${Math.round(x * 1000) / 1000},${Math.round(z * 1000) / 1000}`;
  const push = (r) => { r.id = roads.length; r.from = key(r.points[0]); r.to = key(r.points.at(-1)); roads.push(r); };
  // 다리 끝 (세계 좌표): 상판 가운데 줄의 북쪽·남쪽 끝
  const bridgeEnds = {};
  for (const b of map.bridgeInfo) bridgeEnds[b.name] = [b.north.slice(), b.south.slice()];

  src.roads.forEach((r, order) => { for (const line of joinEnds(r.lines.map((l) => l.map(([lo, la]) => geo(lo, la))))) {
    const pts = simplify(line, SRC_SIMPLIFY);
    // 잘라내기 + 다리 잇는 대로 4차선 구간 나누기 → 같은 종류가 이어지는 조각마다 하나의 도로
    const dense = densify(pts), why = {};
    let run = [], runLanes = 0;
    const flush = () => {
      if (run.length >= 2) {
        const p = simplify(run, 0.05);
        if (len(p) >= MIN_PIECE) push({ priority: r.priority || 0, order, kind: runLanes === 4 ? (r.grade === 'expressway' ? 'expressway' : 'arterial') : 'local', name: r.name, grade: r.grade, lanes: 2, halfWidth: HALF[RC.LOCAL], points: p }); // 차선 폭은 모두 2차선으로 통일 (넓었다 좁아지는 길이 없게 · 한강 다리만 4차선)
        else report.dropped.push(`${r.name} ${len(p).toFixed(1)}칸`);
      }
      run = [];
    };
    const hw = HALF[RC.LOCAL];
    for (const p of dense) {
      const band = bandTiles(p[0], p[1], hw);
      const [tx, tz] = tileOf(p[0], p[1]), blocked = roadCellBlocked(map, tx, tz) || (band.some((k) => siteAt(map, k)) ? 'landmark' : null)
        || (band.some((k) => map.tile[k] === T.WATER && keepAt(k % NX, (k / NX) | 0)) ? 'stream-keep' : null); // 차도 띠가 지천 보존 물길에 닿음 (작은 다리도 못 놓아 끊김)
      if (blocked) { why[blocked] = (why[blocked] || 0) + STEP; flush(); continue; }
      let lanes = r.lanes;
      const nb = ROSE_TUNNEL.narrow;
      if (r.name === ROSE_TUNNEL.road && p[0] >= nb.x[0] && p[0] <= nb.x[1] && p[1] >= nb.z[0] && p[1] <= nb.z[1]) lanes = 2; // 장미터널 옆은 편도 1차선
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
  // 2호선 순환열차는 도로를 만나면 고가로 넘어가서(tramPlan) 도로를 자르거나 꺾지 않음
  clipBand(roads, (k) => siteAt(map, k), report, '부지'); // 지천을 비키며 랜드마크·공원 부지에 닿은 구간
  trimParallel(roads, report, { sameOnly: true });          // 부지에서 잘리며 새로 생긴 같은 노선 토막끼리 겹침
  // 한강 다리: 상판 + 양 끝 진입로 (지도에 깔린 다리 칸 중 가운데 두 줄의 끝까지, 양 끝 반듯하게)
  //  진입로는 공원 부지(서울숲 등) 앞에서 멈춤 (공원 안으로 뻗으면 막다른 넓은 길이 남음)
  //  다리 방향 그대로 (기울어진 다리: 가운데 줄을 따라 상판 끝에서 진입로 끝까지)
  for (const b of map.bridgeInfo) {
    const laid = new Set(b.tiles), at = (s) => [b.cx + b.ux * s, b.cz + b.uz * s];
    const reach = (s, ds, end) => { let e = s; for (let t = s + ds; ds < 0 ? t >= end : t <= end; t += ds) { const [tx, tz] = tileOf(...at(t)), k = tz * NX + tx; if (!laid.has(k) || (map.zone[k] === ZN.PARK && !map.viaduct?.[k])) break; e = t; } return e; }; // 공원 위 고가 진입로는 이어 감
    const sN = reach(b.s0, -0.25, b.sA), sS = reach(b.s1, 0.25, b.sB);
    // 차도 폭은 땅 위 4차선과 같게 (상판 인도·난간은 city.js 가 상판 폭 그대로 그림) → 진입로에서 아스팔트가 불룩해지지 않음
    push({ kind: 'bridge', name: b.name, grade: 'bridge', lanes: 4, halfWidth: HALF[RC.ARTERIAL], caps: 'flat', points: [at(sN).map((v) => Math.round(v * 1000) / 1000), at(sS).map((v) => Math.round(v * 1000) / 1000)] });
  }
  if (skyway) push({ kind: 'skyway', name: '북악스카이웨이', grade: 'arterial', lanes: 2, halfWidth: HALF[RC.LOCAL], points: skyway.map((p) => p.slice()) });
  if (trunkOnly) return { roads: roads.map((r) => ({ name: r.name, kind: r.kind, lanes: r.lanes, halfWidth: r.halfWidth, points: r.points.map(([x, z]) => [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000]) })), report };

  // ---------- 잇는 길 찾기 ----------
  //  실제 하위 도로(secondary·tertiary) 칸은 싸게, 나머지 땅은 비싸게 → 가까운 곳에 실제 길이 있으면 그 길을 따라감
  //  강·바다·한강 다리·랜드마크 부지·강변 전용 띠·선로는 못 지나감 (지천은 실제 하위 도로가 건너는 곳만 — 실제 다리)
  const N = NX * NZ, minorMask = new Uint8Array(N);
  for (const line of minor) for (const k of rasterizeRoad({ halfWidth: 0.6, points: line.map(([lo, la]) => geo(lo, la)) })) minorMask[k] = 1;
  for (const line of STREAM_ROAD_CROSSINGS) for (const k of rasterizeRoad({ halfWidth: 0.6, points: line })) minorMask[k] = 1; // 옮긴 지천을 건너는 실제 다리 자리 (src/data/roadCuts.js)
  const railRes = map.transport?.railReserve || map.railReserve;
  const onKeepWater = (pts, hw) => densify(pts).some(([x, z]) => bandTiles(x, z, hw).some((k) => map.tile[k] === T.WATER && keepAt(k % NX, (k / NX) | 0)));
  // 땅 높이 2호선 정류장 앞뒤 선로 둘레: 잇는 길·연결로를 놓지 않음 (선로가 그 길을 넘으려고 승강장 옆에서 고가로 오르지 않게)
  const stopTrack = new Uint8Array(N), rail = map.transport?.railSamples || [];
  for (const st of map.transport?.stationAnchors || []) {
    if (st.platformH) continue;
    for (let d = -STOP_TRACK; d <= STOP_TRACK; d++) {
      const p = rail[(st.sample + d + rail.length) % rail.length];
      for (const k of bandTiles(p.x, p.z, STOP_TRACK_R)) stopTrack[k] = 1;
    }
  }
  const keepWaterNear = new Uint8Array(N); // 지천 보존 물길 칸의 옆 칸 (8방향)
  for (let k = 0; k < N; k++) if (map.tile[k] === T.WATER && keepAt(k % NX, (k / NX) | 0)) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const x = (k % NX) + dx, z = ((k / NX) | 0) + dz; if (x >= 0 && z >= 0 && x < NX && z < NZ) keepWaterNear[z * NX + x] = 1; }
  // 한강공원 고가 진입로 밑 (높은 상판 구간 · seoulMap.hanBridges h0..s0 · s1..h1): 잇는 길·연결로가 고가 밑으로 지나가지 않게
  const underViaduct = new Uint8Array(N);
  for (const b of map.bridgeInfo || []) for (const [lo, hi] of [[b.h0, b.s0], [b.s1, b.h1]]) {
    if (!(hi - lo > 0.01)) continue;
    for (let s = lo; s <= hi; s += 0.5) for (let a = -b.hw - 0.5; a <= b.hw + 0.5; a += 0.5) { const [tx, tz] = tileOf(b.cx + b.ux * s + b.vx * a, b.cz + b.uz * s + b.vz * a); if (tx >= 0 && tz >= 0 && tx < NX && tz < NZ) underViaduct[tz * NX + tx] = 1; }
  }
  let crossStream = false; // 출입구 연결로를 낼 때만: 지천을 짧은 다리로 건너도 됨 (실제 하위 도로가 없어도)
  const walk = (k) => {
    const t = map.tile[k];
    if (t === T.BRIDGE && map.bkind[k] === 1) return false;
    if (t === T.WATER && !(map.wk[k] === 2 && (minorMask[k] || crossStream))) return false;
    if (siteAt(map, k)) return false;
    if (map.express[k] === EX.ROAD) return false;   // 강변 전용 띠는 건널목(EX.CROSS)으로만
    if (railRes && railRes[k]) return false;
    if (keepAt(k % NX, (k / NX) | 0)) return false;
    if (keepWaterNear[k]) return false; // 차도 띠(반폭 0.95)가 옆 지천 보존 물길 칸을 덮으면 그리기에서 끊김
    if (stopTrack[k]) return false;
    if (underViaduct[k]) return false;
    if (map.footOnly?.[k]) return false; // 사람만 건너는 다리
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
  const search = (sources, stop, limit, avoid = null) => {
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
        if ((!walk(j) || avoid?.[j]) && !stop(j)) continue;
        if (dx && dz && (!walk(z * NX + X) || !walk(Z * NX + x))) continue; // 대각선은 양 옆 칸도 지나갈 수 있어야
        const nd = d + w * stepCost(j);
        if (nd < (dist.has(j) ? dist.get(j) : Infinity)) { dist.set(j, nd); prev.set(j, k); hpush(nd, j); }
      }
    }
    return [-1];
  };
  // 찾은 길 → 꺾은선 + 실제 하위 도로 비율
  //  칸 경로 그대로 쓰면 번개처럼 꺾이고 실제 하위 도로를 따라 감겨 돌아감 → 곧게 당기기: 지금 점에서 2차선 띠가 막힌 칸에 안 닿는 한
  //  가장 먼 칸까지 곧은 선으로 잇고 거기서 다시 (장애물이 없으면 직선 하나, 지천·선로·부지에 걸릴 때만 꺾여 돌아감)
  const noFill = noFillMask();
  const passBand = (k) => !noFill[k] && (walk(k) || paveOk(k));
  const clearBand = (a, b) => densify([a, b]).every(([x, z]) => bandTiles(x, z, HALF[RC.LOCAL] + PULL_PAD).every(passBand));
  const pull = (pts) => {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1;) {
      let j = i + 1;
      while (j + 1 < pts.length && clearBand(pts[i], pts[j + 1])) j++;
      out.push(pts[j]); i = j;
    }
    return out;
  };
  const toPath = (end, prev) => {
    const tiles = []; for (let k = end; k >= 0; k = prev.get(k)) tiles.push(k);
    const real = tiles.filter((k) => minorMask[k]).length / tiles.length;
    const pts = pull(tiles.map((k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ]));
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
  // 도로 덩어리: 그린 도로 칸만 (옛 강변 띠는 화면에서 지워져 길로 치지 않음)
  const components = () => {
    const on = new Int32Array(N).fill(-1), owner = new Int32Array(N).fill(-1);
    roads.forEach((rd, i) => { for (const k of rasterizeRoad(rd)) if (paveOk(k) || rd.kind === 'bridge' || (rd.lanes >= 4 && railRes?.[k])) { on[k] = 0; owner[k] = i; } });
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
  //  처음 한 번 · 막다른 끝·겹침 정리로 다시 끊긴 곳이 있으면 맨 끝에 한 번 더 (joinIslands)
  const joinIslands = () => { for (let pass = 0; pass < 40; pass++) {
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
  } };
  joinIslands();

  // ---------- 연결로: 출입구·역 출구·다리 끝마다 가장 가까운 도로까지 (실제 하위 도로가 있으면 그 길로) ----------
  const starts = [];
  for (const d of map.doors || []) starts.push({ what: `출입구 ${d.id}`, x: d.x, z: d.z });
  for (const st of map.transport?.stationAnchors || []) starts.push({ what: `역 ${st.name}`, x: st.exitX, z: st.exitZ });
  // 다리 끝: 상판 가운데 줄을 따라 바깥으로 강변 띠·건널목을 지나 처음 나오는 땅 칸에서 출발 (건널목은 도착으로 치지 않음)
  //  다리 방향 그대로 (기울어진 다리는 가운데 줄을 따라 0.5칸씩)
  for (const b of map.bridgeInfo) for (const [i, s0, ds] of [[0, Math.min(b.s0, b.h0 ?? b.s0) - 0.5, -0.5], [1, Math.max(b.s1, b.h1 ?? b.s1) + 0.5, 0.5]]) { // 한강공원 고가 진입로는 비탈 끝에서
    let s = s0, x = 0, z = 0;
    for (let n = 0; n < 40; n++, s += ds) {
      x = b.cx + b.ux * s; z = b.cz + b.uz * s;
      const [tx, tz] = tileOf(x, z); if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) break;
      const k = tz * NX + tx; if (map.express[k] === EX.NONE && map.tile[k] !== T.WATER && !(map.tile[k] === T.BRIDGE && map.bkind[k] === 1)) break;
    }
    const [tx, tz] = tileOf(x, z);
    starts.push({ what: `${b.name} ${i ? '남' : '북'}쪽 끝`, x: tx + 0.5 - HX, z: tz + 0.5 - HZ, bridgeEnd: true });
  }
  // 연결로 내기 (only: 이 출발점들만 · 처음엔 전부, 정리 뒤엔 3칸 안에 길이 없는 출입구·역 출구만)
  const connect = (list) => {
    const onRoad = new Uint8Array(N), deck = new Uint8Array(N), owner = new Int32Array(N).fill(-1); // deck: 한강 다리 상판 (다리 끝 연결로의 도착으로 치지 않음)
    roads.forEach((rd, i) => { for (const k of rasterizeRoad(rd)) { onRoad[k] = 1; owner[k] = i; if (rd.kind === 'bridge') deck[k] = 1; } });
    for (const s of starts) {
      const [tx, tz] = tileOf(s.x, s.z), src = [];
      // 출입구 앞 칸이 부지·선로에 끼어 있으면 조금 더 둘러서 출발 칸을 찾음 (가까운 반경부터)
      //  출입구 칸에서 걸어서 닿는 칸만 (물·부지 너머 길을 '이미 닿음'으로 치지 않게 — 서울숲 출입구와 성수대교 진입로 사이 중랑천)
      const door = s.what.startsWith('출입구'), ring = new Map(); // 출입구: 칸 → 출입구 칸에서 체비쇼프 거리 (걸어서 닿는 칸만)
      if (door) {
        const q = [tz * NX + tx]; ring.set(q[0], 0);
        for (let h = 0; h < q.length; h++) for (const [ex, ez] of D8) {
          const X = (q[h] % NX) + ex, Z = ((q[h] / NX) | 0) + ez, r = Math.max(Math.abs(X - tx), Math.abs(Z - tz)), j = Z * NX + X;
          if (X < 0 || Z < 0 || X >= NX || Z >= NZ || r > 4 || ring.has(j) || !(walk(j) || onRoad[j])) continue;
          ring.set(j, r); q.push(j);
        }
      }
      for (let r = 2; r <= 4 && !src.length; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const X = tx + dx, Z = tz + dz; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue;
        const j = Z * NX + X; if ((walk(j) || onRoad[j]) && (!door || ring.has(j))) src.push(j);
      }
      const hit = (k) => onRoad[k] === 1 && !((s.bridgeEnd || door) && deck[k]) && !(s.bridgeEnd && map.express[k] === EX.CROSS); // 출입구도 한강 다리 상판 옆구리엔 안 붙임 (정리 때 지워짐)
      if (src.some(hit)) { report.connectors.push({ what: s.what, len: 0 }); continue; }
      crossStream = door;
      const [end, prev] = src.length ? search(src, hit, 160) : [-1];
      if (end < 0) { crossStream = false; report.connectors.push({ what: s.what, len: null }); continue; }
      const { pts: raw, real, L } = toPath(end, prev), pts = owner[end] >= 0 ? snapEnd(raw, true, [owner[end]]) : raw; // 닿은 도로에만 · 출입구·역·다리 끝 쪽은 그대로
      crossStream = false;
      report.connectors.push({ what: s.what, len: +L.toFixed(1), real: real >= 0.6 });
      if (L > CONNECTOR_MAX) report.long.push(`${s.what} ${L.toFixed(1)}칸 (${real >= 0.6 ? '실제 하위 도로' : '인공'})`);
      if (pts.length >= 2) {
        push({ kind: 'connector', name: `연결로 (${s.what})`, grade: 'connector', real: real >= 0.6, lanes: 2, halfWidth: HALF[RC.LOCAL], points: pts });
        for (const k of rasterizeRoad(roads.at(-1))) { onRoad[k] = 1; if (owner[k] < 0) owner[k] = roads.length - 1; }
      }
    }
  };
  connect(starts);
  snapNodes(roads, map, report);
  // ---------- 막다른 끝 ----------
  //  바다·한강 앞: 마지막 교차로(다른 길이 붙거나 엇갈리는 곳 · 출입구·역 연결로가 붙은 곳)까지 잘라냄
  //  그 밖: DEAD_LINK 칸 안의 다른 길까지 잇고, 못 이으면 DEAD_SHORT 칸 미만 토막은 지우고 긴 길은 마지막 교차로까지 자름
  //  출입구·역 출구 옆 끝(의도된 종점)은 그대로 (roadQuality.deadEnds) · 노드 정리와 번갈아 더 바뀌지 않을 때까지
  const termini = terminiOf(map);
  report.deadEnds = { linked: 0, trimmed: 0, removed: 0 }; report.deadLog = [];
  // 길 r 위 교차로 자리(다른 길 끝이 닿거나 가로지르는 곳)의 길이 위치 · 끝(first 쪽) 0.5칸 안은 뺌
  const junctionCuts = (r, first) => {
    const cuts = [];
    for (const o of roads) {
      if (o === r) continue;
      for (const q of [o.points[0], o.points.at(-1)]) { const n = nearOnLine(q, r.points); if (n.d <= r.halfWidth + 0.3) cuts.push(n.s); }
      for (let i = 0; i < r.points.length - 1; i++) for (let j = 0; j < o.points.length - 1; j++) { const h = intersect(r.points[i], r.points[i + 1], o.points[j], o.points[j + 1]); if (h) cuts.push(nearOnLine(h.p, r.points).s); }
    }
    const total = len(r.points);
    return { total, keep: first ? cuts.filter((c) => c > 0.5) : cuts.filter((c) => c < total - 0.5) };
  };
  const fixDeadEnds = () => {
    //  출입구·역 출구 옆 끝(의도된 종점)은 그대로 (roadQuality.deadEnds)
    const tried = new Set(); // 같은 끝을 두 번 잇지 않음 (두 번째는 자르기로)
    for (let round = 0; round < 300; round++) {
      const dead = deadEnds(map, roads, termini);
      if (!dead.length) break;
      const d = dead[0], r = d.road, tag = `${Math.round(d.p[0] * 10)},${Math.round(d.p[1] * 10)}`;
      const retry = tried.has(tag); tried.add(tag);
      if (d.why !== 'sea' && !retry) {
        // 다른 길(자기 빼고)·강변 띠까지 길 찾기
        const mask = new Uint8Array(N);
        roads.forEach((o) => { if (o !== r) for (const k of rasterizeRoad(o)) mask[k] = 1; });
        const [tx, tz] = tileOf(d.p[0], d.p[1]), src = [];
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const X = tx + dx, Z = tz + dz; if (X >= 0 && Z >= 0 && X < NX && Z < NZ && walk(Z * NX + X)) src.push(Z * NX + X); }
        // 자기 길 띠 안은 못 지나감 (자기 길을 따라 되돌아가는 잇는 길은 노드 정리에서 겹친 길로 지워져 다시 막다른 끝이 됨)
        const own = new Uint8Array(N); for (const k of rasterizeRoad(r)) own[k] = 1;
        const [end, prev] = src.length ? search(src, (k) => mask[k] === 1 && !own[k], DEAD_LINK * 1.6, own) : [-1];
        if (end >= 0) {
          const { pts: raw, real, L } = toPath(end, prev);
          if (L < 1) { // 이미 옆 길 칸에 닿아 있음 → 새 길 대신 끝을 그 길 중심선까지 늘림
            const o = roads.filter((x) => x !== r).map((x) => ({ x, n: nearOnLine(d.p, x.points) })).sort((a, b) => a.n.d - b.n.d)[0];
            if (o && o.n.d <= 3) { if (d.first) r.points.unshift(o.n.q.slice()); else r.points.push(o.n.q.slice()); report.deadEnds.linked++; report.deadLog.push(`늘림 ${r.name}#${r.id} → ${o.x.name} ${o.n.d.toFixed(1)}칸`); continue; }
          }
          // 잇는 길이 자기 길 안쪽 방향(BACK_DEG 안)으로 되돌아 나가면 큰길과 V자로 겹쳐 부풂 → 잇지 않고 마지막 교차로까지 자름
          const inw = d.first ? [r.points[1][0] - r.points[0][0], r.points[1][1] - r.points[0][1]] : [r.points.at(-2)[0] - r.points.at(-1)[0], r.points.at(-2)[1] - r.points.at(-1)[1]];
          const out1 = raw.length >= 2 ? [raw.at(-2)[0] - d.p[0], raw.at(-2)[1] - d.p[1]] : [0, 0];
          const back = (inw[0] * out1[0] + inw[1] * out1[1]) / ((Math.hypot(...inw) * Math.hypot(...out1)) || 1) > Math.cos((BACK_DEG * Math.PI) / 180);
          // 마지막 교차로 너머 꼬리가 잇는 길(DEAD_SHORT 칸 이상)보다 짧으면 잇지 않고 자름 (짧은 꼬리를 긴 잇는 길로 이으면 바로 옆 길로 돌아오는 고리가 됨)
          const jc = junctionCuts(r, d.first), tail = jc.keep.length ? (d.first ? Math.min(...jc.keep) : jc.total - Math.max(...jc.keep)) : Infinity;
          if (L >= 1 && L <= DEAD_LINK && !back && (tail >= L || L < DEAD_SHORT)) {
            const hitRoads = roads.map((o, i) => i).filter((i) => roads[i] !== r && nearOnLine(raw[0], roads[i].points).d <= roads[i].halfWidth + 1);
            const pts = snapEnd([...raw.slice(0, -1), d.p.slice()], true, hitRoads);
            if (!onKeepWater(pts, HALF[RC.LOCAL])) { // 끝을 길 노드로 붙이며 지천 보존 물길을 가로지르면 잇지 않음 (그리기에서 끊김)
              push({ kind: 'link', name: real >= 0.6 ? '실제 하위 도로' : '인공 연결로', grade: 'link', real: real >= 0.6, lanes: 2, halfWidth: HALF[RC.LOCAL], points: pts });
              report.deadEnds.linked++; report.deadLog.push(`잇기 ${r.name}#${r.id} (${d.why}) ${L.toFixed(1)}칸`); continue;
            }
          }
        }
        if (len(r.points) < DEAD_SHORT) { roads.splice(roads.indexOf(r), 1); report.deadEnds.removed++; report.deadLog.push(`지움 ${r.name}#${r.id} (${d.why}) ${len(r.points).toFixed(1)}칸`); continue; }
      }
      // 마지막 교차로까지 자르기
      const { total, keep } = junctionCuts(r, d.first);
      if (!keep.length) { roads.splice(roads.indexOf(r), 1); report.deadEnds.removed++; report.deadLog.push(`지움(교차로 없음) ${r.name}#${r.id} (${d.why}) ${total.toFixed(1)}칸`); continue; }
      // 자른 끝의 띠(둥근 끝 포함)가 선로 예약대·부지에 닿으면 끝을 길 안쪽으로 조금씩(최대 END_SLIDE 칸) 당기고, 그 끝에 붙어 있던 길 끝도 같이 옮김 (4차선 끝이 예약대 가장자리에 걸림)
      let cut = d.first ? Math.min(...keep) : Math.max(...keep);
      const endOf = (c) => (d.first ? slicePath(r.points, c, total)[0] : slicePath(r.points, 0, c).at(-1)), old = endOf(cut);
      for (let k = 1; old && !bandClearOn(map, [endOf(cut)], r.halfWidth) && k <= END_SLIDE * 2; k++) { const c = d.first ? Math.min(...keep) + k / 2 : Math.max(...keep) - k / 2; const e = endOf(c); if (e && bandClearOn(map, [e], r.halfWidth)) { cut = c; for (const o of roads) if (o !== r) for (const at of [0, o.points.length - 1]) if (dist2(o.points[at], old) <= 0.3) o.points[at] = e.slice(); } }
      const piece = d.first ? slicePath(r.points, cut, total) : slicePath(r.points, 0, cut);
      if (len(piece) < 1) { roads.splice(roads.indexOf(r), 1); report.deadEnds.removed++; continue; }
      report.deadLog.push(`자름 ${r.name}#${r.id} (${d.why}) ${(total - len(piece)).toFixed(1)}칸 잘라냄`); r.points = piece; report.deadEnds.trimmed++;
    }
  };
  // 주거 단지 안 길 (src/data/residences.js): 2차선 · 끝은 주거 건물 출입구 옆 종점 (roadQuality.terminiOf)
  //  끊긴 조각 잇기·연결로를 다 찾은 뒤에 넣음 (먼저 넣으면 단지 근처에서 잘린 실제 도로 토막이 단지 길로 이어졌다 지워지며 잇는 길만 남음)
  // 단지 블록(건물·앞마당 + RESIDENCE_BLOCK_PAD) 안엔 단지 길만: 그 안을 지나는 잇는 길·연결로는 뺌 (단지 길에 붙어 집 뒤를 도는 고리가 생김) → 남는 꼬리는 fixDeadEnds 가 정리
  const blocks = RESIDENCES.map(residenceLotBounds), inBlock = ([x, z]) => blocks.some((r) => x > r.x0 - RESIDENCE_BLOCK_PAD && x < r.x1 + RESIDENCE_BLOCK_PAD && z > r.z0 - RESIDENCE_BLOCK_PAD && z < r.z1 + RESIDENCE_BLOCK_PAD);
  for (let i = roads.length - 1; i >= 0; i--) if ((roads[i].kind === 'link' || roads[i].kind === 'connector') && roads[i].points.some(inBlock)) { report.deadLog.push(`단지 블록 ${roads[i].name}#${roads[i].id} 뺌`); roads.splice(i, 1); }
  roads.forEach((rd, i) => { rd.id = i; });
  if (!trunkOnly) for (const l of FIXED_ROADS) push({ priority: 0, fixed: true, ...(l.keepCurve ? { keepCurve: true } : {}), kind: 'local', name: l.name, grade: 'local', lanes: 2, halfWidth: HALF[RC.LOCAL], points: l.points.map((p) => p.slice()) }); // 직접 놓는 길 (src/data/roadCuts.js)
  for (const l of residenceLanes) push({ priority: 0, kind: 'local', name: l.name, grade: 'local', lanes: 2, halfWidth: HALF[RC.LOCAL], points: l.points.map((p) => p.slice()) });
  joinBridgeEnds(roads, map, report);
  fixDeadEnds();
  report.passes = [];
  for (let pass = 2; pass <= NODE_PASSES; pass++) {
    removeHairpins(roads, report);
    mergeShortFour(roads, report);
    contractShort(roads, map, report);
    snapNodes(roads, map, report, `${pass}차`); // 막다른 끝을 이으며 새로 생긴 끝도 노드로
    cutParallel(roads, report, map);
    resolveMessy(roads, map, report);
    snapNodes(roads, map, report, `${pass}차 끝`); // 겹침을 잘라내며 생긴 끝도 노드로
    removeHairpins(roads, report);
    const dead = deadEnds(map, roads, termini).length, messy = junctionClusters(roads).filter((k) => k.misaligned && k.count >= 3).length + hairpins(roads).length + shortFourLane(roads).length;
    report.passes.push([dead, messy]);
    if (!dead && !messy) break;
    if (dead) fixDeadEnds();
  }
  // 정리하며 출입구·역 출구 옆 길이 잘리거나 옮겨진 곳: 3칸 안에 길이 없으면 연결로를 다시 내고 끝을 한 번 더 정리
  const lost = starts.filter((st) => !st.bridgeEnd && !roads.some((o) => nearOnLine([st.x, st.z], o.points).d <= o.halfWidth + TERMINUS_GAP));
  if (lost.length) {
    connect(lost);
    for (let pass = 0; pass < 3; pass++) {
      snapNodes(roads, map, report, '연결로 다시');
      removeHairpins(roads, report);
      if (!deadEnds(map, roads, termini).length) break;
      fixDeadEnds();
    }
  }
  report.reconnected = lost.map((st) => st.what);
  // 물결·꺾임이 남은 길: 허용 오차를 키워 다시 단순화 (2차선 띠가 막힌 칸에 닿지 않는 단계까지만)
  //  원래 길이 덮던 칸은 허용
  const straightOk = (pts, r) => {
    const old = new Uint8Array(N); for (const k of rasterizeRoad(r)) old[k] = 1;
    // 옛 강변 띠 칸은 화면에 안 보이는 데이터라 다시 단순화할 때는 지나가도 됨 (판정 칠하기에서는 빠짐)
    return densify(pts).every(([x, z]) => bandTiles(x, z, r.halfWidth).every((k) => old[k] || walk(k) || paveOk(k) || (map.express[k] === EX.ROAD && map.tile[k] === T.ROAD)));
  };
  report.smoothed = 0;
  for (const r of roads) {
    if (r.kind === 'bridge' || r.keepCurve) continue;
    for (const eps of [0.3, 0.5, 0.8, 1.2]) {
      const bad = wavy([r]).length || (r.kind === 'link' || r.kind === 'connector' ? linkTurns([r]).sharp.length + linkTurns([r]).zigzag.length : 0);
      if (!bad) break;
      // 다른 길 끝이 붙은 꼭짓점은 고정하고 그 사이만 단순화 (T자로 붙은 끝이 떨어지지 않게) · 선분 중간에 붙은 끝은 먼저 꼭짓점으로 넣음
      for (const o of roads) for (const e of o === r ? [] : [o.points[0], o.points.at(-1)]) {
        const n = nearOnLine(e, r.points);
        if (n.d < 0.05 && Math.hypot(r.points[n.i][0] - e[0], r.points[n.i][1] - e[1]) > 0.05 && Math.hypot(r.points[n.i + 1][0] - e[0], r.points[n.i + 1][1] - e[1]) > 0.05) r.points.splice(n.i + 1, 0, e.slice());
      }
      const pins = r.points.map((p, i) => i === 0 || i === r.points.length - 1 || roads.some((o) => o !== r && [o.points[0], o.points.at(-1)].some((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < 0.05)));
      const next = []; let from = 0;
      for (let i = 1; i < r.points.length; i++) if (pins[i]) { const part = simplify(r.points.slice(from, i + 1), eps); next.push(...(next.length ? part.slice(1) : part)); from = i; }
      if (next.length >= 2 && straightOk(next, r)) { r.points = next; report.smoothed++; }
    }
  }
  // 정리하며 다리 끝에서 밀려난 끝을 한 번 더 끝 노드로 (되접힌 꼭짓점도 다시 정리)
  joinBridgeEnds(roads, map, report);
  removeHairpins(roads, report);
  joinIslands();
  // 강변북로·올림픽대로: 옛 강변 전용 띠(map.express · 강에서 2~3칸) 조각마다 가운데 선 → 2차선 도로
  //  한강 다리 차도와 만나는 곳에서 끊어 T자로 붙임 (다리 진입로가 강변도로를 가로지르는 교차로)
  if (!trunkOnly) for (const r of riversideRoads(map, roads.filter((o) => o.kind === 'bridge'), roads.filter((o) => o.kind !== 'bridge'))) push(r);
  // 강변도로가 다리 끝 노드로 들어오면 그 다리 끝 연결로는 할 일이 없음 (강변도로와 나란히 먼 동네 길까지 가던 것 · 성수대교 북쪽 끝)
  if (!trunkOnly) {
    const riverEnds = new Set(roads.filter((r) => r.riverside).flatMap((r) => [key(r.points[0]), key(r.points.at(-1))]));
    for (let i = roads.length - 1; i >= 0; i--) {
      const r = roads[i];
      if (r.kind === 'connector' && /대교 [남북]쪽 끝\)$/.test(r.name) && [r.points[0], r.points.at(-1)].some((p) => riverEnds.has(key(p))) && !bridgesGap(roads, i)) { report.bridgeJoins?.push(`${r.name}: 강변도로가 이어져 뺌`); roads.splice(i, 1); }
    }
  }
  // 다른 길과 안 만나는 실제 도로 끝이 강변도로 가까이(RIVERSIDE_DEAD_R)에 있으면 곧게 이어 붙임 (강변도로엔 그 자리에 꼭짓점 · 내부순환로가 난지 북쪽에서 끝남)
  if (!trunkOnly) {
    const river = roads.filter((r) => r.riverside), uses = new Map(), joins = [];
    for (const r of roads) for (const p of r.points) uses.set(key(p), (uses.get(key(p)) || 0) + 1);
    for (const r of roads) {
      if (r.riverside || r.kind === 'connector' || r.kind === 'bridge') continue;
      for (const last of [false, true]) {
        const e = last ? r.points.at(-1) : r.points[0];
        if (uses.get(key(e)) !== 1) continue;
        if (FIXED_ROADS.some((f) => f.points.some((p) => Math.hypot(p[0] - e[0], p[1] - e[1]) < 0.3))) continue; // 직접 놓는 길이 그 끝을 이음
        let best = null;
        for (const rv of river) { const n = nearOnLine(e, rv.points); if (n.d > 0.05 && n.d <= RIVERSIDE_DEAD_R && (!best || n.d < best.n.d)) best = { rv, n }; }
        if (!best) continue;
        const q = best.n.q.map((v) => Math.round(v * 1000) / 1000);
        best.rv.points.splice(best.n.i + 1, 0, q);
        joins.push({ kind: 'link', name: '인공 연결로', grade: 'local', lanes: 2, halfWidth: HALF[RC.LOCAL], riverside: true, points: [e.slice(), q] }); // 강변도로처럼 띠 옆 공원 가장자리 칸에도 칠함
        uses.set(key(q), 2); report.bridgeJoins?.push(`${r.name}: 막다른 끝을 강변도로에 이음 ${best.n.d.toFixed(1)}칸`);
      }
    }
    for (const j of joins) push(j);
  }
  if (!trunkOnly) for (let i = roads.length - 1; i >= 0; i--) if (lateCut(roads[i])) roads.splice(i, 1); // 다 만든 뒤 빼는 길 (src/data/roadCuts.js)
  if (!trunkOnly) lateClip(roads); // 다 만든 뒤 길 일부만 잘라 냄 (src/data/roadCuts.js LATE_CLIPS)
  if (!trunkOnly) lateMerge(roads); // 다 만든 뒤 갈림목을 합침 (src/data/roadCuts.js LATE_MERGES)
  if (!trunkOnly) mergeWedges(roads, report);
  if (!trunkOnly) trimStationStubs(roads, map.transport?.stationAnchors || [], report);
  if (!trunkOnly) alignRequestedBridgeRoads(roads);
  if (!trunkOnly) alignSongpaResidentialRoads(roads);
  // 자르고 꺾은 뒤의 끝점으로 번호·이음 이름을 다시
  roads.forEach((r, i) => { r.points = r.points.map(([x, z]) => [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000]); r.id = i; r.from = key(r.points[0]); r.to = key(r.points.at(-1)); });
  return { roads, report };
}

// 두 갈래로 나란히 갈라지는 길 (한 점에서 WEDGE_DEG 안으로 벌어짐 · 강변도로와 그 옆 동네 길 등): 덜 중요한 길을 둘이 WEDGE_SEP 칸 벌어지는 곳부터만 남기고
//  그 자리에서 중요한 길에 T자로 붙임 (중요한 길은 그 점에서 두 토막으로 나눠 노드로) · 끝까지 나란히 겹치는 길은 뺌 (끊기지 않을 때만)
export const WEDGE_DEG = 30, WEDGE_SEP = 3;
function mergeWedges(roads, report) {
  const rank = (r) => (r.kind === 'bridge' ? 4 : r.riverside || r.kind === 'expressway' ? 3 : r.kind === 'arterial' ? 2 : r.kind === 'local' || r.kind === 'skyway' ? 1 : 0);
  const lenOf = (pts) => pts.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
  const dirFrom = (pts, at, i) => { // at 에서 pts 를 따라 1.5칸 앞쪽 방향 (i: at 이 놓인 선분 · +1 이면 뒤쪽 꼭짓점들로)
    for (const q of pts.slice(i)) { const d = Math.hypot(q[0] - at[0], q[1] - at[1]); if (d >= 1.5) return [(q[0] - at[0]) / d, (q[1] - at[1]) / d]; }
    return null;
  };
  const rnd = (p) => p.map((v) => Math.round(v * 1000) / 1000);
  const nearBridgeEnd = (q) => roads.some((br) => br.kind === 'bridge' && [br.points[0], br.points.at(-1)].some((a) => Math.hypot(q[0] - a[0], q[1] - a[1]) <= 6.5) && segDist(q[0], q[1], br.points[0][0], br.points[0][1], br.points.at(-1)[0], br.points.at(-1)[1]) <= br.halfWidth + 2.6);
  let merged = 0, dropped = 0;
  for (let guard = 0; guard < 60; guard++) {
    let did = false;
    search: for (const B of roads) {
      if (B.kind === 'bridge' || B.fixed) continue;
      for (const first of [true, false]) {
        const pts = first ? B.points : B.points.slice().reverse(), e = pts[0], db = dirFrom(pts, e, 1);
        if (!db) continue;
        for (const A of roads) {
          if (A === B || A.kind === 'bridge' || rank(A) < rank(B) || (rank(A) === rank(B) && lenOf(A.points) < lenOf(B.points))) continue;
          const n = nearOnLine(e, A.points);
          if (n.d > 0.05) continue;
          const fwd = dirFrom(A.points, n.q, n.i + 1), back = dirFrom(A.points.slice().reverse(), n.q, A.points.length - 1 - n.i);
          if (![fwd, back].some((da) => da && da[0] * db[0] + da[1] * db[1] > Math.cos((WEDGE_DEG * Math.PI) / 180))) continue;
          const dense = densify(pts);
          if (nearBridgeEnd(e)) { // 한강 다리 끝에서 함께 출발: 중요한 길을 따라 다리 끝 옆구리(bridgeSideJoins)를 벗어난 첫 자리에서 덜 중요한 길이 떨어져 나가는 곳으로 T자
            const useFwd = fwd && fwd[0] * db[0] + fwd[1] * db[1] > Math.cos((WEDGE_DEG * Math.PI) / 180);
            const qa = densify(useFwd ? [n.q, ...A.points.slice(n.i + 1)] : [n.q, ...A.points.slice(0, n.i + 1).reverse()]).find((p) => !nearBridgeEnd(p) && Math.hypot(p[0] - e[0], p[1] - e[1]) >= WEDGE_SEP);
            const j = dense.findIndex((p) => nearOnLine(p, A.points).d >= 1.5);
            if (!qa || j < 0) continue;
            const q = rnd(qa), mq = nearOnLine(q, A.points), nb = [q, rnd(dense[j]), ...pts.slice(nearOnLine(dense[j], pts).i + 1)];
            B.points = first ? nb : nb.reverse();
            roads.push({ ...A, points: [q, ...A.points.slice(mq.i + 1)] }); A.points = [...A.points.slice(0, mq.i + 1), q];
            merged++; did = true; break search;
          }
          const k = dense.findIndex((p) => nearOnLine(p, A.points).d >= WEDGE_SEP);
          if (k < 0) { // 끝까지 나란히: 이 길에 붙은 다른 길 끝은 중요한 길 위 가장 가까운 점으로 옮겨 붙이고 (그 점에서 나눔) 이 길은 뺌
            for (const o of roads) {
              if (o === A || o === B) continue;
              for (const last of [false, true]) {
                const oe = last ? o.points.at(-1) : o.points[0];
                if (Math.hypot(oe[0] - e[0], oe[1] - e[1]) < 0.1 || nearOnLine(oe, B.points).d > 0.1) continue;
                const mo = nearOnLine(oe, A.points), qo = rnd(mo.q);
                if (last) o.points[o.points.length - 1] = qo; else o.points[0] = qo;
                if (Math.hypot(qo[0] - A.points[0][0], qo[1] - A.points[0][1]) > 0.05 && Math.hypot(qo[0] - A.points.at(-1)[0], qo[1] - A.points.at(-1)[1]) > 0.05) {
                  roads.push({ ...A, points: [qo, ...A.points.slice(mo.i + 1)] }); A.points = [...A.points.slice(0, mo.i + 1), qo];
                }
              }
            }
            if (bridgesGap(roads, roads.indexOf(B))) continue;
            roads.splice(roads.indexOf(B), 1); dropped++; did = true; break search;
          }
          const p = dense[k], m = nearOnLine(p, A.points), q = rnd(m.q), rest = pts.slice(nearOnLine(p, pts).i + 1);
          const nb = [q, rnd(p), ...rest];
          B.points = first ? nb : nb.reverse();
          if (Math.hypot(q[0] - A.points[0][0], q[1] - A.points[0][1]) > 0.05 && Math.hypot(q[0] - A.points.at(-1)[0], q[1] - A.points.at(-1)[1]) > 0.05) {
            const a2 = { ...A, points: [q, ...A.points.slice(m.i + 1)] };
            A.points = [...A.points.slice(0, m.i + 1), q];
            roads.push(a2);
          }
        }
      }
    }
    if (!did) break;
  }
  // 두 끝이 다 한 길 위에 붙은 짧은 잇는 길 (그 길 옆으로 잠깐 튀어나왔다 돌아오는 고리) 은 뺌
  for (let i = roads.length - 1; i >= 0; i--) {
    const r = roads[i];
    if ((r.kind !== 'link' && r.kind !== 'connector') || lenOf(r.points) > 12) continue;
    if (roads.some((o) => o !== r && [r.points[0], r.points.at(-1)].every((e) => nearOnLine(e, o.points).d < 0.1))) { roads.splice(i, 1); dropped++; }
  }
  // 한 점으로만 바깥과 이어진 짧은 고리 (길 4개 이하 · 둘레 20칸 안 · 그 안을 빙 도는 막다른 길): 고리째 뺌 (여의도 마포대교 남단)
  const k3 = (p) => p.map((v) => Math.round(v * 1000) / 1000).join(',');
  for (let guard = 0; guard < 20; guard++) {
    const deg = new Map(), adj = new Map();
    for (const r of roads) for (const e of [r.points[0], r.points.at(-1)]) deg.set(k3(e), (deg.get(k3(e)) || 0) + 1);
    for (const r of roads) { const a = k3(r.points[0]), b = k3(r.points.at(-1)); if (a === b) continue; for (const [u, v] of [[a, b], [b, a]]) { if (!adj.has(u)) adj.set(u, []); adj.get(u).push({ v, r }); } }
    const onOther = (key, ring) => roads.some((o) => !ring.includes(o) && o.points.slice(1, -1).some((p) => k3(p) === key)); // 다른 길 꼭짓점(선분 중간 T자)
    let loop = null;
    search: for (const [s] of adj) {
      const st = [[s, []]];
      while (st.length) {
        const [u, path] = st.pop();
        if (path.length > 4) continue;
        for (const { v, r } of adj.get(u) || []) {
          if (path.includes(r)) continue;
          const ring = [...path, r];
          if (v === s && ring.length >= 2 && ring.reduce((t, q) => t + lenOf(q.points), 0) < 20) {
            const nodes = new Set(ring.flatMap((q) => [k3(q.points[0]), k3(q.points.at(-1))]));
            const outside = [...nodes].filter((key) => deg.get(key) > 2 || onOther(key, ring));
            if (outside.length <= 1 && !ring.some((q) => q.kind === 'bridge' || q.riverside || q.fixed)) { loop = ring; break search; }
          } else if (v !== s) st.push([v, ring]);
        }
      }
    }
    if (!loop) break;
    for (const q of loop) { roads.splice(roads.indexOf(q), 1); dropped++; }
    // 고리를 빼고 남은 짧은 막다른 잇는 길 (출입구 연결로는 그대로)
    for (let i = roads.length - 1; i >= 0; i--) {
      const r = roads[i];
      if ((r.kind !== 'link' && r.kind !== 'connector') || /출입구/.test(r.name) || lenOf(r.points) > 6) continue;
      const dead = [r.points[0], r.points.at(-1)].some((e) => !roads.some((o) => o !== r && nearOnLine(e, o.points).d < 0.1));
      if (dead) { roads.splice(i, 1); dropped++; }
    }
  }
  report.wedges = { merged, dropped };
}

// 길 i 를 빼면 두 끝이 서로 못 가는지 (길끼리는 같은 꼭짓점으로 이어짐 · 노드 정리에서 갈림길은 꼭짓점이 됨) — 다리 끝 연결로가 유일한 연결이면 남김
function bridgesGap(roads, i) {
  const k = ([x, z]) => `${Math.round(x * 1000) / 1000},${Math.round(z * 1000) / 1000}`, par = new Map();
  const find = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
  const add = (a) => { if (!par.has(a)) par.set(a, a); };
  roads.forEach((r, j) => { if (j === i) return; const ks = r.points.map(k); ks.forEach(add); for (let n = 1; n < ks.length; n++) par.set(find(ks[n]), find(ks[0])); });
  const a = k(roads[i].points[0]), b = k(roads[i].points.at(-1));
  return !par.has(a) || !par.has(b) || find(a) !== find(b);
}

// 역(2호선 정류장)으로 가는 막다른 진입로를 뺌: 역 출구 가까이(STATION_STUB_R)에서 끝나고 그 끝에 다른 길이 없는 토막은
//  그 길에서 다른 길이 붙은 가장 가까운 꼭짓점(갈림길)까지 잘라냄 (길 전체가 진입로면 통째로) · 새로 막다른 끝이 생기면 되풀이
//  역을 지나 이어지는 길(그 출구에서 두 길이 만남)은 그대로 · 역(승강장·표지판·계단·시계)은 그대로, 사람은 걸어서 감
export const STATION_STUB_R = 4.5, STATION_STUB_MAX = 12; // 역 연결로는 출구 둘레 2~4칸 칸에서 출발 · 잘라낼 진입로 길이 상한
function trimStationStubs(roads, stations, report) {
  const exits = stations.map((s) => [s.exitX, s.exitZ]), near = (p) => exits.some((e) => Math.hypot(p[0] - e[0], p[1] - e[1]) <= STATION_STUB_R);
  const k = ([x, z]) => `${Math.round(x * 1000) / 1000},${Math.round(z * 1000) / 1000}`;
  let cut = 0;
  for (let changed = true, pass = 0; changed && pass < 8; pass++) {
    changed = false;
    const uses = new Map();
    for (const r of roads) for (const p of new Set(r.points.map(k))) uses.set(p, (uses.get(p) || 0) + 1);
    for (let i = roads.length - 1; i >= 0; i--) {
      const r = roads[i];
      for (const fromEnd of [false, true]) {
        const pts = fromEnd ? r.points.slice().reverse() : r.points;
        if (!near(pts[0]) || uses.get(k(pts[0])) !== 1) continue;
        const j = pts.findIndex((p, n) => n > 0 && uses.get(k(p)) >= 2), stub = pts.slice(0, j < 0 ? pts.length : j + 1);
        if (roadLenOf(stub) > STATION_STUB_MAX) continue; // 긴 실제 도로가 마침 역 옆에서 끝나는 것 (남부순환로 · 사당역)은 그대로
        if (j < 0) { roads.splice(i, 1); cut++; changed = true; break; } // 다른 길과 만나지 않는 토막 (역 연결로 등) 통째로
        const keep = pts.slice(j);
        r.points = fromEnd ? keep.reverse() : keep; cut++; changed = true;
        if (r.points.length < 2) { roads.splice(i, 1); break; }
      }
    }
  }
  if (cut) report.stationStubs = cut;
}

export const NODE_PASSES = 8, BACK_DEG = 45, TERMINUS_GAP = 2;
export const STOP_TRACK = 20, STOP_TRACK_R = 2.2; // 땅 높이 정류장 앞뒤 샘플 수 · 선로 둘레 반경 (칸) — 잇는 길·연결로 금지
export const DEAD_LINK = 16, DEAD_SHORT = 8; // 막다른 끝: 이 길이 안에서 다른 길로 잇기 · 못 이으면 이보다 짧은 토막은 지움

// 되접힌 꼭짓점(HAIRPIN_DEG 넘게 꺾임) 빼기: 그 꼭짓점을 건너뛰어 앞뒤를 바로 이음 (교차로 밖 차선 파편 · 노란 V자가 남지 않게)
//  길이 0 인 중복 점도 빼고, UTURN_SPAN 칸 안에서 꺾임 합이 UTURN_DEG 를 넘는 U자 갈고리(90° 두 번 등)는 가운데 꼭짓점을 빼 곧게
export const UTURN_SPAN = 3, UTURN_DEG = 150;
function removeHairpins(roads, report) {
  const lim = Math.cos((HAIRPIN_DEG * Math.PI) / 180);
  const turn = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]]; return Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * 180 / Math.PI; };
  let n = 0;
  for (const r of roads) {
    if (r.kind === 'bridge') continue;
    r.points = r.points.filter((p, i, a) => i === 0 || i === a.length - 1 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 0.05);
    for (let again = true; again && r.points.length > 3;) {
      again = false;
      for (let j = 1; j + 2 < r.points.length; j++) {
        const [a, b, c, d] = [r.points[j - 1], r.points[j], r.points[j + 1], r.points[j + 2]];
        if (Math.hypot(c[0] - b[0], c[1] - b[1]) < UTURN_SPAN && Math.abs(turn(a, b, c) + turn(b, c, d)) > UTURN_DEG) { r.points.splice(j, 2); n++; again = true; break; }
      }
    }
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
const SHORT_GAP = 1, JOIN_STRAIGHT = 8, END_SLIDE = 2;
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// 한강 다리 끝(다리 도로 양 끝 E)을 도로망과 끝에서 곧게 잇기
//  - E 에서 BRIDGE_JOIN 칸 안에 끝나는 4차선 끝은 E 로 당김 (한강대로·반포대로처럼 다리 앞에서 끊겨 있던 간선이 다리로 그대로 이어짐)
//  - 다리 도로 띠 옆 BRIDGE_SIDE 칸 안(E 근처)에 붙은 2차선 길 끝은 E 에서 짧게 이어 붙임 (옆구리 연결로 → 끝 노드)
//    이어 붙이면 되돌아가는 모양이 되는 길은 (옮긴 토막이 부지에 안 닿으면) 끝을 E 로 옮김
//  - 4차선이 이어진 끝은 다리 끝 연결로(예: '한강대교 북쪽 끝')가 할 일이 없어서 뺌
export const BRIDGE_JOIN = 6, BRIDGE_SIDE = 2.5;
function joinBridgeEnds(roads, map, report) {
  report.bridgeJoins ||= [];
  const pulled = []; // [옮기기 전 4차선 끝, 다리 끝 E] — 그 둘을 잇던 2차선 길은 4차선과 나란히 겹쳐서 뺌 (아래)
  for (const br of roads.filter((r) => r.kind === 'bridge')) for (const [E, side] of [[br.points[0], '북'], [br.points.at(-1), '남']]) {
    const [a, b] = [br.points[0], br.points.at(-1)];
    let four = false;
    for (const r of roads) {
      if (r === br || r.kind === 'bridge') continue;
      for (const first of [true, false]) {
        const i = first ? 0 : r.points.length - 1, p = r.points[i], dE = dist2(p, E);
        if (dE < 0.05 || dE > BRIDGE_JOIN) continue;
        const onSide = segDist(p[0], p[1], a[0], a[1], b[0], b[1]) <= br.halfWidth + BRIDGE_SIDE;
        if (!(r.lanes >= 4 || onSide)) continue;
        if (dist2(first ? r.points.at(-1) : r.points[0], E) < 0.6) continue; // 다른 끝이 이미 E (옮기면 길이 0)
        const nxt = r.points[first ? 1 : r.points.length - 2];
        const back = Math.abs(Math.atan2((p[0] - E[0]) * (nxt[1] - p[1]) - (p[1] - E[1]) * (nxt[0] - p[0]), (p[0] - E[0]) * (nxt[0] - p[0]) + (p[1] - E[1]) * (nxt[1] - p[1]))) > Math.PI / 2; // E→끝→다음 이 되돌아감
        const clear = !densify([E, nxt]).some(([x, z]) => bandTiles(x, z, r.halfWidth + 0.5).some((k) => siteAt(map, k))); // 끝을 옮긴 토막이 부지에 안 닿음
        if (r.lanes >= 4 || (back && clear) || r.name === `연결로 (${br.name} ${side}쪽 끝)`) { // 4차선·되돌아가는 길·이 다리 끝 연결로: 끝을 E 로 옮겨 곧게
          if (r.lanes >= 4) pulled.push([p.slice(), E.slice()]);
          r.points[i] = E.slice();
          const j = first ? 1 : r.points.length - 2;
          if (r.points.length > 2 && dist2(r.points[j], E) < 0.6) r.points.splice(j, 1); // 옮긴 끝 바로 옆 점은 뺌 (되접힘 방지)
        } else if (first) r.points.unshift(E.slice()); // 2차선: 원래 길은 그대로 두고 E 에서 짧게 이어 붙임 (끝을 옮기면 첫 토막이 부지 끝을 스칠 수 있음)
        else r.points.push(E.slice());
        if (r.lanes >= 4) four = true;
        report.bridgeJoins.push(`${br.name} ${side}: ${r.name} ${dE.toFixed(1)}칸 → 끝 노드`);
      }
    }
    // 다리 끝 연결로: 4차선이 이어졌거나, 두 끝이 다 다리 끝 근처(끝 노드에 다른 길이 이미 붙음)면 할 일이 없어서 뺌
    const joined = roads.some((r) => r !== br && r.kind !== 'bridge' && !r.name.endsWith(`${side}쪽 끝)`) && [r.points[0], r.points.at(-1)].some((p) => dist2(p, E) < 0.05));
    for (let k = roads.length - 1; k >= 0; k--) {
      const c = roads[k];
      if (c.kind !== 'connector' || c.name !== `연결로 (${br.name} ${side}쪽 끝)`) continue;
      if (four || (joined && [c.points[0], c.points.at(-1)].every((p) => dist2(p, E) <= BRIDGE_JOIN))) { report.bridgeJoins.push(`${br.name} ${side}: 다리 끝 연결로 뺌`); roads.splice(k, 1); }
    }
  }
  // 4차선 끝을 다리 끝으로 당기면 예전 4차선 끝 ↔ 다리 끝을 잇던 2차선 길(잇는 길·연결로)은 4차선과 나란히 겹침 → 뺌 (기울어진 다리 끝: 양화대교 남단 서부간선도로)
  for (const [P, E] of pulled) for (let k = roads.length - 1; k >= 0; k--) {
    const r = roads[k], a = r.points[0], b = r.points.at(-1);
    if (r.kind === 'bridge' || r.lanes >= 4) continue;
    if ((dist2(a, P) < 0.6 && dist2(b, E) < 0.6) || (dist2(b, P) < 0.6 && dist2(a, E) < 0.6)) { report.bridgeJoins.push(`${r.name}: 다리 끝으로 당긴 4차선과 같은 두 노드를 이어서 뺌`); roads.splice(k, 1); }
  }
  // 같은 노드로 당겨진 두 길이 겹치면 (예: 고산자로가 동부간선도로 첫 토막과 같아짐) 다른 길 위에 통째로 놓인 길은 뺌
  const onRoad = (p, o) => o.points.some((q, j) => j < o.points.length - 1 && segDist(p[0], p[1], q[0], q[1], o.points[j + 1][0], o.points[j + 1][1]) < 0.05);
  for (let k = roads.length - 1; k >= 0; k--) {
    const r = roads[k];
    if (r.kind === 'bridge' || !r.points.some((p) => roads.some((br) => br.kind === 'bridge' && [br.points[0], br.points.at(-1)].some((e) => dist2(e, p) < 0.05)))) continue;
    const cover = roads.find((o) => o !== r && o.lanes >= r.lanes && densify(r.points).every((p) => onRoad(p, o)));
    if (cover) { report.bridgeJoins.push(`${r.name}: ${cover.name} 위에 겹쳐서 뺌`); roads.splice(k, 1); }
  }
  roads.forEach((rd, i) => { rd.id = i; });
}
const turnAt = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]]; return (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1)))) * 180) / Math.PI; };
function mergeShortFour(roads, report) {
  let merged = 0, narrowed = 0;
  for (let again = true; again;) {
    again = false;
    for (const r of roads) {
      if (r.kind === 'bridge' || r.lanes < 4 || len(r.points) >= SHORT_FOUR) continue;
      // 철도를 직각으로 건너려고 꺾으며 1칸 안쪽 틈이 생긴 같은 노선 조각도 이어 붙임 (틈을 줄이면 교차 앞뒤 4차선이 2차선으로 줄어 예약대에 끝이 남음)
      const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < SHORT_GAP;
      const o = roads.find((x) => x !== r && x.kind !== 'bridge' && x.name === r.name && x.lanes === r.lanes && [x.points[0], x.points.at(-1)].some((e) => near(e, r.points[0]) || near(e, r.points.at(-1))));
      if (o) {
        const rp = r.points;
        const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05; // 맞닿은 끝은 한 점만 남김
        if (near(o.points.at(-1), rp[0])) o.points = [...o.points, ...rp.slice(same(o.points.at(-1), rp[0]) ? 1 : 0)];
        else if (near(o.points.at(-1), rp.at(-1))) o.points = [...o.points, ...rp.slice(0, same(o.points.at(-1), rp.at(-1)) ? -1 : undefined).reverse()];
        else if (near(o.points[0], rp.at(-1))) o.points = [...rp.slice(0, same(o.points[0], rp.at(-1)) ? -1 : undefined), ...o.points];
        else o.points = [...rp.slice(same(o.points[0], rp[0]) ? 1 : 0).reverse(), ...o.points];
        o.points = o.points.filter((q, i, a) => i === 0 || i === a.length - 1 || !rp.includes(q) || turnAt(a[i - 1], q, a[i + 1]) >= JOIN_STRAIGHT); // 틈을 이은 자리의 거의 곧은 꼭짓점은 뺌 (반올림으로 살짝 어긋난 점이 물결처럼 보임)
        roads.splice(roads.indexOf(r), 1); merged++; again = true; break;
      }
      r.lanes = 2; r.halfWidth = HALF[RC.LOCAL]; if (r.kind === 'expressway' || r.kind === 'arterial') r.kind = 'local'; narrowed++;
    }
  }
  report.shortFour = { merged, narrowed };
}

// 새로 그은 구간이 지나갈 수 있는지 (부지는 띠를 SITE_SLACK 좁혀서 · 한강·바다·한강 다리 상판·강변 전용 띠·선로 예약대는 안 됨)
function bandClearOn(map, pts, hw) {
  const res = map.transport?.railReserve;
  return densify(pts).every(([x, z]) => {
    const [tx, tz] = tileOf(x, z); if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return false;
    if (bandTiles(x, z, Math.max(0, hw - SITE_SLACK)).some((k) => siteAt(map, k))) return false;
    return bandTiles(x, z, hw).every((k) => { const t = map.tile[k]; return map.express[k] !== EX.ROAD && !res?.[k] && !(t === T.WATER && map.wk[k] !== 2) && !(t === T.BRIDGE && map.bkind[k] === 1); });
  });
}

// 나란히 포갠 구간 잘라내기: 잇는 길·연결로가 높은 등급 길과 띠가 겹치는 거리(두 반폭 합) 안을 PARALLEL_CUT 도 안의 방향으로 1칸 넘게 지나면
//  그 구간을 잘라내고, 남은 조각 끝은 상대 길 옆구리(중심선 위 가장 가까운 점)에 붙임 (나란히 겹쳐 아스팔트가 부푼 곳 · 얕은 T자)
export const PARALLEL_CUT = 30;
function cutParallel(roads, report, map) {
  const lim = Math.cos((PARALLEL_CUT * Math.PI) / 180);
  let cut = 0;
  for (let ai = 0; ai < roads.length; ai++) {
    const a = roads[ai];
    if (a.kind !== 'link' && a.kind !== 'connector') continue; // 실제 노선은 자르지 않음 (철도 교차·노선 모양을 지킴)
    for (const b of roads) {
      if (b === a || (nodeRank(b) < nodeRank(a)) || (nodeRank(b) === nodeRank(a) && len(b.points) <= len(a.points))) continue;
      const dense = densify(a.points), band = a.halfWidth + b.halfWidth; // 두 띠가 겹치는 동안
      const on = dense.map((p, i) => {
        const n = nearOnLine(p, b.points); if (n.d > band) return false;
        const q = dense[Math.min(dense.length - 1, i + 1)], o = dense[Math.max(0, i - 1)], u = [q[0] - o[0], q[1] - o[1]], lu = Math.hypot(...u) || 1;
        const sa = b.points[n.i], sb = b.points[n.i + 1], v = [sb[0] - sa[0], sb[1] - sa[1]], lv = Math.hypot(...v) || 1;
        return Math.abs(u[0] * v[0] + u[1] * v[1]) / (lu * lv) > lim;
      });
      if (on.filter(Boolean).length * STEP < 1) continue;
      const pieces = []; let run = [];
      const flush = (attachEnd) => {
        if (run.length >= 2) {
          let p = simplify(run, 0.05);
          if (attachEnd) { const q = nearOnLine(p.at(-1), b.points).q; if (bandClearOn(map, [p.at(-1), q], a.halfWidth)) p = [...p, q]; }
          if (len(p) >= 1) pieces.push(p);
        }
        run = [];
      };
      for (let i = 0; i < dense.length; i++) {
        if (on[i]) { if (run.length) flush(true); continue; }
        if (!run.length && i > 0 && on[i - 1]) { const q = nearOnLine(dense[i], b.points).q; if (bandClearOn(map, [q, dense[i]], a.halfWidth)) run.push(q); } // 앞이 잘린 조각: 옆구리에서 시작
        run.push(dense[i]);
      }
      flush(false);
      if (!pieces.length) { if (connectorRemovable(roads, a)) { roads.splice(ai, 1); ai--; cut++; } break; }
      if (a.kind === 'connector' && !pieces.some((p) => Math.hypot(p.at(-1)[0] - a.points.at(-1)[0], p.at(-1)[1] - a.points.at(-1)[1]) < 0.05) && !connectorRemovable(roads, a)) break; // 출입구 쪽 끝이 남는 조각이 없으면 그대로
      a.points = pieces[0];
      for (const p of pieces.slice(1)) roads.push({ ...a, points: p });
      cut++;
      break;
    }
  }
  report.parallelCut = (report.parallelCut || 0) + cut;
  return cut;
}

// 연결로를 지워도 되는지: 출입구·역·다리 끝 쪽 끝(마지막 점)이 다른 길 DOOR_KEEP 칸 안이면 (지워도 그 자리가 길에 닿음)
export const DOOR_KEEP = 2;
const connectorRemovable = (roads, a) => a.kind !== 'connector' || roads.some((o) => o !== a && nearOnLine(a.points.at(-1), o.points).d <= o.halfWidth + DOOR_KEEP);

// 짧은 간선 줄이기: CONTRACT_LEN 칸 미만 길의 한쪽 노드에 다른 길이 하나만 붙으면, 그 길 끝을 반대쪽 노드로 옮기고 짧은 길을 지움
//  (두 노드가 붙어 작은 삼각형처럼 엉키는 곳 · 옮긴 구간이 막힌 칸에 닿으면 그대로)
export const CONTRACT_LEN = 4;
function contractShort(roads, map, report) {
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
  let n = 0;
  for (let again = true; again;) {
    again = false;
    for (const r of roads) {
      if (r.kind === 'bridge' || len(r.points) >= CONTRACT_LEN) continue;
      for (const [p, q] of [[r.points[0], r.points.at(-1)], [r.points.at(-1), r.points[0]]]) {
        const at = roads.filter((o) => o !== r && [o.points[0], o.points.at(-1)].some((e) => near(e, p)));
        const atQ = roads.filter((o) => o !== r && [o.points[0], o.points.at(-1)].some((e) => near(e, q)));
        if (at.length !== 1 || !atQ.length || at[0].kind === 'bridge' || LANE_NAMES.has(at[0].name)) continue; // 주거 단지 길 끝은 데이터 그대로
        const o = at[0], first = near(o.points[0], p), pts = first ? o.points.slice() : o.points.slice().reverse();
        const next = [q.slice(), ...pts.slice(1)];
        if (len(next) < 1) continue;
        o.points = first ? next : next.reverse();
        roads.splice(roads.indexOf(r), 1); n++; again = true; break;
      }
      if (again) break;
    }
  }
  report.contracted = (report.contracted || 0) + n;
  return n;
}

// 한 점에서 못 만난 교차로(끝 3개 이상): 노드로 못 옮긴 잇는 길·연결로는 지워도 막다른 끝이 늘지 않으면 지움
function roadPieces(roads) {
  // 차도 칸(띠) 덩어리 수 (8방향) — 길을 지워 도로망이 갈라지는지 볼 때
  const N = NX * NZ, on = new Uint8Array(N), seen = new Uint8Array(N);
  for (const r of roads) for (const k of rasterizeRoad(r)) on[k] = 1;
  let n = 0;
  for (let s0 = 0; s0 < N; s0++) {
    if (!on[s0] || seen[s0]) continue;
    n++; const q = [s0]; seen[s0] = 1;
    while (q.length) { const k = q.pop(), x = k % NX, z = (k / NX) | 0; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue; const j = Z * NX + X; if (on[j] && !seen[j]) { seen[j] = 1; q.push(j); } } }
  }
  return n;
}
function resolveMessy(roads, map, report) {
  const termini = terminiOf(map);
  let n = 0;
  for (const k of junctionClusters(roads)) {
    if (!k.misaligned || k.count < 3) continue;
    const before = deadEnds(map, roads, termini).length, pieces = roadPieces(roads);
    const cand = [...k.list.filter((e) => Math.hypot(e.p[0] - k.node[0], e.p[1] - k.node[1]) > 0.05), ...k.through.map((t) => ({ r: t.o }))]; // 노드에 못 붙은 끝 · 옆을 스치는 길
    for (const e of cand) {
      if ((e.r.kind !== 'link' && e.r.kind !== 'connector') || !connectorRemovable(roads, e.r)) continue;
      const i = roads.indexOf(e.r); if (i < 0) continue;
      roads.splice(i, 1);
      if (deadEnds(map, roads, termini).length > before || roadPieces(roads) > pieces) { roads.splice(i, 0, e.r); continue; }
      n++; break;
    }
  }
  report.messyRemoved = (report.messyRemoved || 0) + n;
  return n;
}

// ---------- 노드 정리: 도로 끝을 교차점 하나로 ----------
//  NODE_R 칸 안에 모인 도로 끝들 = 한 노드. 노드 자리: 그 자리를 지나가는 도로가 있으면 그 중심선 위(T자), 없으면 등급이 가장 높은 도로의 끝
//  (큰길은 그대로 두고 작은 길 끝을 옮김) → 각 끝을 노드로 옮기고 노드 NODE_CLEAR 칸 안 꼭짓점은 빼서 V자 꺾임이 없게
//  옮긴 구간이 부지·물(지천 보존 칸 포함)·강변 전용 띠에 닿으면 그 끝은 그대로 · 노드에서 거의 같은 방향(OVERLAP_DEG 안)으로 겹쳐 나가는 낮은 등급 길은
//  겹친 앞부분을 잘라 상대 길 옆구리에 붙임 (끝이 한 점에서 안 만나 거리장 합집합이 부풀고, 교차로로 안 잡혀 차선이 안 끊기던 곳)
export const NODE_R = 3, NODE_CLEAR = 2.5, OVERLAP_DEG = 30, TURN_MAX = 100, SITE_SLACK = 0.4;
const LANE_NAMES = new Set(RESIDENCE_LANES.map((l) => l.name)); // 주거 단지 길: 끝점이 데이터로 고정 (출입구 옆 종점) → 다른 길 끝이 이쪽으로 옴
const fixedEnd = (r) => r.kind === 'bridge' || LANE_NAMES.has(r.name); // 끝을 옮기지 않는 길 (한강 다리 · 주거 단지 길)
const nodeRank = (r) => (r.kind === 'bridge' ? 300 : LANE_NAMES.has(r.name) ? 250 : r.grade === 'expressway' ? 200 : r.lanes >= 4 ? 150 : r.kind === 'link' ? 40 : r.kind === 'connector' ? 20 : 100);
function snapNodes(roads, map, report, pass = '') {
  const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const nearOn = (p, r) => { let best = { d: Infinity }; for (let i = 0; i < r.points.length - 1; i++) { const a = r.points[i], b = r.points[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)), q = [a[0] + dx * u, a[1] + dz * u], d = d2(p, q); if (d < best.d) best = { d, q, i }; } return best; };
  // 옮긴 구간이 지나갈 수 있는지 · express: 강변 전용 띠도 허용 (한강 다리 끝 노드: 띠 칸은 그림에서 가려지고 판정에서 빠짐)
  let allow = null; // 무리 안 도로들이 원래 덮던 칸 (그 안에서 끝을 옮기는 건 막힌 칸이어도 그림·판정이 이미 같은 자리)
  //  부지 칸은 띠를 SITE_SLACK 만큼 좁혀서 봄 (가장자리가 칸 가운데를 살짝 스치는 정도는 그림·판정 띠 테스트 0.5칸 안)
  const nearSite = (x, z, hw) => bandTiles(x, z, Math.max(0, hw - SITE_SLACK)).some((k) => !allow?.has(k) && siteAt(map, k));
  const okBand = (pts, hw, express = false) => densify(pts).every(([x, z]) => { const [tx, tz] = tileOf(x, z); if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return false; if (nearSite(x, z, hw)) return false; return bandTiles(x, z, hw).every((k) => { const t = map.tile[k]; return allow?.has(k) || ((express || map.express[k] !== EX.ROAD) && !map.transport?.railReserve?.[k] && !(t === T.WATER && (map.wk[k] !== 2 || keepAt(k % NX, (k / NX) | 0))) && !(t === T.BRIDGE && map.bkind[k] === 1)); }); }); // 지천 보존 칸(작은 다리도 못 놓음)은 건너지 않음
  // 끝 하나를 node 로: 끝 쪽 꼭짓점 중 node 에서 NODE_CLEAR 안인 것은 빼고 node 를 새 끝으로 · 바뀐 구간이 막힌 칸에 닿으면 그대로
  const moveEnd = (r, first, node, express = false, dry = false) => {
    let pts = first ? r.points.slice() : r.points.slice().reverse();
    if (d2(pts[0], node) < 1e-3) return true;
    if (r.fixed) return false; // 직접 놓는 길(roadCuts FIXED_ROADS) 끝은 그 자리 그대로
    let j = 1; while (j < pts.length - 1 && d2(pts[j], node) < NODE_CLEAR) j++;
    const next = [node, ...pts.slice(j)];
    if (len(next) < 1) return false;
    // 끝을 옮긴 뒤 첫 구간이 원래 길 방향에서 TURN_MAX 넘게 꺾이면 (노드가 길 뒤쪽) 옮기지 않음 → 되접힘 방지
    const o = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]], nv = [next[1][0] - next[0][0], next[1][1] - next[0][1]];
    if ((o[0] * nv[0] + o[1] * nv[1]) / ((Math.hypot(...o) * Math.hypot(...nv)) || 1) < Math.cos((TURN_MAX * Math.PI) / 180)) return false;
    if (r.kind !== 'bridge' && !okBand(next.slice(0, 2), r.halfWidth, express)) return false;
    if (!dry) r.points = first ? next : next.reverse();
    return true;
  };
  let snapped = 0, kept = 0;
  const at = (e) => (e.first ? e.r.points[0] : e.r.points.at(-1));
  const groups = endGroups(roads); // roadQuality 와 같은 묶기 (T자로 이미 붙은 끝은 뺌)
  for (const list of groups) {
    // 무리 안 같은 이름·같은 차선 수 두 조각의 끝: 끝을 옮기지 않고 두 조각을 한 줄로 이음 (조각 사이 틈 · 철도 교차 근처에서 나뉜 조각 등)
    //  이은 무리는 이번 차례엔 더 건드리지 않음 (끝 자리가 바뀜)
    let joined = false;
    for (let i = 0; i < list.length && !joined; i++) for (let j = i + 1; j < list.length && !joined; j++) {
      const A = list[i], B = list[j];
      if (A.r === B.r || A.r.name !== B.r.name || A.r.lanes !== B.r.lanes || A.r.kind === 'bridge' || !roads.includes(A.r) || !roads.includes(B.r)) continue;
      const pa = A.first ? A.r.points.slice().reverse() : A.r.points.slice(), pb = B.first ? B.r.points.slice() : B.r.points.slice().reverse();
      allow = new Set([...rasterizeRoad(A.r), ...rasterizeRoad(B.r)].filter((k) => !siteAt(map, k)));
      if (okBand([pa.at(-1), pb[0]], A.r.halfWidth)) { A.r.points = [...pa, ...pb]; roads.splice(roads.indexOf(B.r), 1); snapped++; joined = true; }
      allow = null;
    }
    if (joined) continue;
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
    // 노드 후보: 지나가는 길 위 점 → 등급순 끝점. 무리의 모든 끝을 옮길 수 있는 첫 후보 (하나라도 못 옮기면 그 끝만 떨어져 막다른 끝이 됨)
    const cands = [];
    if (through) cands.push({ q: through.q, bridge: false, through: true });
    for (const e of list.slice().sort((a, b) => nodeRank(b.r) - nodeRank(a.r) || len(b.r.points) - len(a.r.points))) cands.push({ q: at(e).slice(), bridge: e.r.kind === 'bridge', through: false });
    if (list.length < 2 && !through) continue;
    allow = new Set(); for (const e of list) for (const k of rasterizeRoad(e.r)) if (!siteAt(map, k) && !map.transport?.railReserve?.[k]) allow.add(k);
    const fits = (cd) => list.every((e) => d2(at(e), cd.q) < 1e-3 || (!fixedEnd(e.r) && moveEnd(e.r, e.first, cd.q, cd.bridge, true)));
    let pick = cands.find(fits);
    // 모두 옮길 수 있는 후보가 없으면: 가장 많이 옮길 수 있는 후보로 옮길 수 있는 끝만 (못 옮긴 끝은 resolveMessy 가 정리)
    if (!pick) {
      const score = (cd) => list.filter((e) => d2(at(e), cd.q) < 1e-3 || (!fixedEnd(e.r) && moveEnd(e.r, e.first, cd.q, cd.bridge, true))).length;
      pick = cands.map((cd) => ({ cd, n: score(cd) })).sort((a, b) => b.n - a.n)[0]?.cd;
      if (!pick) { kept += list.length; allow = null; continue; }
    }
    node = pick.q; atBridge = pick.bridge; if (!pick.through) through = null;
    for (const e of list) {
      if (d2(at(e), node) < 1e-3) continue;
      if (!fixedEnd(e.r) && moveEnd(e.r, e.first, node, atBridge)) { snapped++; continue; }
      // 노드로 못 옮긴 끝: 무리 안 다른 길 몸통의 가장 가까운 점(T자)에 붙여 봄
      const t = fixedEnd(e.r) ? null : list.filter((o) => o.r !== e.r).map((o) => nearOn(at(e), o.r)).filter((n) => n.d <= NODE_R).sort((a, b) => a.d - b.d)[0];
      if (t && moveEnd(e.r, e.first, t.q, atBridge)) snapped++; else kept++;
    }
    // 노드 옆을 NODE_R 안으로 스쳐 지나가는 잇는 길·연결로는 노드를 꼭짓점으로 지나가게 당김 (띠가 맞닿아 어긋나 보이던 곳)
    if (!pick.through) for (const o of roads) {
      if (mine.has(o) || (o.kind !== 'link' && o.kind !== 'connector')) continue;
      const n = nearOn(node, o);
      if (n.d < 0.05 || n.d > NODE_R || d2(n.q, o.points[0]) < 1.5 || d2(n.q, o.points.at(-1)) < 1.5) continue;
      const next = [...o.points.slice(0, n.i + 1), node.slice(), ...o.points.slice(n.i + 1)];
      if (okBand([o.points[n.i], node, o.points[n.i + 1]], o.halfWidth)) { o.points = next; snapped++; }
    }
    allow = null;
    if (through) { // 지나가는 길에 노드를 꼭짓점으로 (그림이 T자 교차로를 정확히 잡게)
      const o = through.o, i = through.i;
      if (d2(o.points[i], node) > 0.05 && d2(o.points[i + 1], node) > 0.05) o.points.splice(i + 1, 0, node.slice());
    }
  }
  // 노드에서 거의 같은 방향으로 겹쳐 나가는 길: 낮은 등급 길의 겹친 앞부분을 잘라 상대 길 옆구리에 붙임 (다 겹치면 뺌)
  const cosMax = Math.cos((OVERLAP_DEG * Math.PI) / 180), drop = new Set();
  let merged = 0;
  for (const a of roads) for (const first of [true, false]) {
    if (a.kind === 'bridge' || a.keepCurve || drop.has(a)) continue; // 수동 곡선 합류는 수직 T자로 다시 자르지 않음
    const pa = first ? a.points[0] : a.points.at(-1), qa = first ? a.points[1] : a.points.at(-2), la = d2(pa, qa) || 1, ua = [(qa[0] - pa[0]) / la, (qa[1] - pa[1]) / la];
    for (const b of roads) {
      if (b === a || drop.has(b) || nodeRank(b) < nodeRank(a) || (nodeRank(b) === nodeRank(a) && len(b.points) <= len(a.points))) continue;
      const n = nearOn(pa, b); if (n.d > 0.05) continue;
      // 끝점끼리 만나는 곳: 노드에서 바깥으로 나가는 두 방향이 OVERLAP_DEG 안(V자로 겹침)일 때만 정리, 이어지거나 꺾이는 곳은 그대로
      const atB0 = d2(pa, b.points[0]) < 0.05, atB1 = d2(pa, b.points.at(-1)) < 0.05;
      if (atB0 || atB1) {
        const q0 = atB0 ? b.points[0] : b.points.at(-1), q1 = atB0 ? b.points[1] : b.points.at(-2), lq = d2(q0, q1) || 1;
        if (ua[0] * (q1[0] - q0[0]) / lq + ua[1] * (q1[1] - q0[1]) / lq < cosMax) continue;
      }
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
  // 어떤 길 끝의 유일한 연결인 잇는 길·연결로는 지우지 않음 (지우면 그 끝이 다시 막다른 끝 → 막다른 끝 잇기와 번갈아 되풀이)
  //  (그 길을 따라 포개진 잇는 길 · 출입구·역 출구 옆 끝은 지켜 줄 필요 없음)
  const termini = terminiOf(map);
  const sole = (a) => [[a.points[0], a.points.at(-1)], [a.points.at(-1), a.points[0]]].some(([p, other]) => roads.some((r) => r !== a && !drop.has(r) && [r.points[0], r.points.at(-1)].some((e) => d2(e, p) < 0.05
    && nearOn(other, r).d > r.halfWidth + 0.3 && !termini.some((t) => d2(t, e) <= 3)
    && !roads.some((o) => o !== r && o !== a && !drop.has(o) && nearOn(e, o).d <= o.halfWidth + 0.3))));
  for (const a of [...drop]) if (sole(a) || !connectorRemovable(roads.filter((o) => !drop.has(o) || o === a), a)) drop.delete(a);
  for (let i = roads.length - 1; i >= 0; i--) if (drop.has(roads[i]) || len(roads[i].points) < 0.5) roads.splice(i, 1);
  report.nodes = (pass && report.nodes ? `${report.nodes} / ${pass}: ` : '') + `끝 ${snapped}개를 노드로 옮김 (막힌 칸이라 그대로 ${kept}) · 겹쳐 들어오는 길 ${merged}개 정리 · ${drop.size}개 뺌`;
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
// 강변북로·올림픽대로 (buildFromSource 끝에서): 강변 전용 띠(EX.ROAD·EX.CROSS) 조각마다 가운데 선 → 2차선 도로
//  조각 안 한쪽 끝 → 반대 끝 걸음 수(BFS)로 2칸씩 묶어 칸 가운데 평균 → 단순화 · 강 북쪽 구면 강변북로, 남쪽이면 올림픽대로
//  한강 다리를 만나면 다리 옆구리가 아니라 그 강둑 쪽 다리 끝 노드로 들어갔다 나옴 (나들목처럼 · 다리 차도 띠 안 점은 뺌)
//  조각 양 끝: 가까운 다리 끝 노드(NODE_R 칸 안)로 잇거나, 가까운 일반 도로(ATTACH_R 칸 안 · 물·랜드마크·선로 예약을 안 지나는 곧은 길)에 T자로 · 둘 다 없으면 마지막 다리 끝 노드까지만
export const RIVERSIDE_DEAD_R = 6;
export const RIVERSIDE_MIN = 20, RIVERSIDE_ATTACH_R = 14, RIVERSIDE_NODE_R = 9; // 이보다 짧은 띠 조각은 길로 안 만듦 · 끝을 이을 일반 도로를 찾는 거리 · 끝 가까이 다리 끝 노드가 있으면 그리로
// 다 만든 뒤 길 일부만 잘라 냄 (LATE_CLIPS): rect 밖 조각만 남기고 · 잘린 끝은 가까운 직접 놓는 길 꼭짓점에 붙임
function lateClip(roads) {
  const fixedPts = roads.filter((r) => r.fixed).flatMap((r) => r.points);
  for (const { rect: [x0, x1, z0, z1], names, riverside = false } of LATE_CLIPS) for (let i = roads.length - 1; i >= 0; i--) {
    const r = roads[i];
    if (r.fixed || r.kind === 'bridge' || (r.riverside && !riverside) || (names && !names.includes(r.name))) continue; // riverside: 강변도로(올림픽대로 · 강변북로) 토막도 자름
    const inR = ([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1, dense = densify(r.points);
    if (!dense.some(inR)) continue;
    const pieces = []; let cur = [];
    for (const p of dense) { if (inR(p)) { if (cur.length > 1) pieces.push(cur); cur = []; } else cur.push(p); }
    if (cur.length > 1) pieces.push(cur);
    const keep = pieces.map((pc) => simplify(pc, 0.05)).filter((pc) => pc.slice(1).reduce((t, p, j) => t + Math.hypot(p[0] - pc[j][0], p[1] - pc[j][1]), 0) >= 1.5).map((pc) => {
      for (const at of [0, pc.length - 1]) { const e = pc[at], f = fixedPts.reduce((b, q) => (Math.hypot(q[0] - e[0], q[1] - e[1]) < Math.hypot(b[0] - e[0], b[1] - e[1]) ? q : b), [Infinity, Infinity]); if (Math.hypot(f[0] - e[0], f[1] - e[1]) <= 1.5) pc[at] = f.slice(); }
      return { ...r, points: pc };
    });
    roads.splice(i, 1, ...keep);
    // 잘린 끝이 다른 길과 안 만나면 4칸 안 강변도로에 곧게 이어 붙임 (그 자리에 강변도로 꼭짓점)
    for (const pc of keep) for (const last of [false, true]) {
      const e = last ? pc.points.at(-1) : pc.points[0];
      if (roads.some((o) => o !== pc && nearOnLine(e, o.points).d < 0.1)) continue;
      let best = null;
      for (const rv of roads) if (rv.riverside || rv.name === '올림픽대로' || rv.name === '강변북로') { const n = nearOnLine(e, rv.points); if (n.d <= 5 && (!best || n.d < best.n.d)) best = { rv, n }; }
      if (!best) continue;
      const q = best.n.q.map((v) => Math.round(v * 1000) / 1000);
      best.rv.points.splice(best.n.i + 1, 0, q);
      if (last) pc.points.push(q); else pc.points.unshift(q);
    }
  }
}

// 다 만든 뒤 갈림목 합치기 (LATE_MERGES): from 자리 점을 to 로 옮기고(있으면) drop 꼭짓점은 지움 · 겹친 점은 하나로 · 두 점이 안 남는 길은 뺌
function lateMerge(roads) {
  const at = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05;
  for (const { from, to, drop = [] } of LATE_MERGES) for (let i = roads.length - 1; i >= 0; i--) {
    const pts = roads[i].points.filter((p) => !drop.some((d) => at(p, d))).map((p) => (from && at(p, from) ? to.slice() : p)).filter((p, j, a) => !j || !at(p, a[j - 1]));
    if (pts.length < 2) roads.splice(i, 1); else roads[i].points = pts;
  }
}

// 다 만든 뒤 뺄 길 (src/data/roadCuts.js LATE_CUTS 안에만 있는 일반 길)
const lateCut = (r) => !r.riverside && !r.fixed && r.kind !== 'bridge' && r.kind !== 'expressway' && LATE_CUTS.some(({ rect: [x0, x1, z0, z1] }) => r.points.every(([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));

export function riversideRoads(map, bridges = [], others = []) {
  const N = NX * NZ, seen = new Uint8Array(N), out = [];
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const center = (k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ];
  const bfs = (from, inPart) => {
    const d = new Map([[from, 0]]), q = [from];
    for (let h = 0; h < q.length; h++) {
      const k = q[h], x = k % NX, z = (k / NX) | 0;
      for (const [dx, dz] of N8) { const j = (z + dz) * NX + x + dx; if (inPart.has(j) && !d.has(j)) { d.set(j, d.get(k) + 1); q.push(j); } }
    }
    return d;
  };
  const segX = (p, q, c, d) => { // 선분 pq · cd 가 만나면 pq 위 비율 t
    const den = (q[0] - p[0]) * (d[1] - c[1]) - (q[1] - p[1]) * (d[0] - c[0]);
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - p[0]) * (d[1] - c[1]) - (c[1] - p[1]) * (d[0] - c[0])) / den, u = ((c[0] - p[0]) * (q[1] - p[1]) - (c[1] - p[1]) * (q[0] - p[0])) / den;
    return t > 0 && t < 1 && u > 0 && u < 1 ? t : null;
  };
  const clearLine = (a, b, parkOk = false) => densify([a, b]).every(([x, z]) => { const [tx, tz] = tileOf(x, z); if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return false; const k = tz * NX + tx; return (map.tile[k] !== T.WATER || map.wk[k] === WK.STREAM) && (!siteAt(map, k) || (parkOk && map.hanParkOf?.[k] >= 0)) && !map.transport?.railReserve?.[k] && (parkOk || !(map.tile[k] === T.BRIDGE && map.bkind[k] === 1)); }); // 지천은 작은 다리로 건넘 · parkOk: 다리 끝 노드로 가는 선 (한강공원 가장자리·그 다리 진입로 칸을 스쳐도 됨)
  // 끝 p 를 이을 일반 도로 위 가장 가까운 점 (없으면 null)
  const attach = (p) => {
    // 끝 가까이 다리 끝 노드가 있으면 그 노드로 (다른 띠 조각과도 같은 노드에서 이어짐)
    let node = null;
    for (const b of bridges) for (const e of [b.points[0], b.points.at(-1)]) { const d = Math.hypot(e[0] - p[0], e[1] - p[1]); if (d > 0.05 && d <= RIVERSIDE_NODE_R && clearLine(p, e, true) && (!node || d < node.d)) node = { d, e }; } // 다리 끝 노드까지는 한강공원 가장자리를 스쳐도 됨
    if (node) return node.e;
    let best = null;
    const bridgeEnds = bridges.flatMap((b) => [b.points[0], b.points.at(-1)]);
    for (const o of others) {
      const n = nearOnLine(p, o.points);
      if (n.d > RIVERSIDE_ATTACH_R || (best && n.d >= best.d) || !clearLine(p, n.q)) continue;
      if (bridgeEnds.some((e) => Math.hypot(e[0] - n.q[0], e[1] - n.q[1]) < 6)) continue; // 다리 끝 근처 옆구리 (다리 끝 노드로만 붙음)
      best = n;
    }
    return best && best.q;
  };
  for (let s0 = 0; s0 < N; s0++) {
    if (!map.express[s0] || seen[s0]) continue;
    const part = [s0]; seen[s0] = 1;
    for (let h = 0; h < part.length; h++) {
      const k = part[h], x = k % NX, z = (k / NX) | 0;
      for (const [dx, dz] of N8) { const nx = x + dx, nz = z + dz; if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue; const j = nz * NX + nx; if (map.express[j] && !seen[j]) { seen[j] = 1; part.push(j); } }
    }
    if (part.length < RIVERSIDE_MIN) continue;
    const inPart = new Set(part);
    const far = (d) => [...d].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const end = far(bfs(part[0], inPart)), dist = bfs(end, inPart);
    const bins = new Map();
    for (const [k, d] of dist) { const b = Math.floor(d / 2); if (!bins.has(b)) bins.set(b, []); bins.get(b).push(center(k)); }
    const pts = [...bins.keys()].sort((a, b) => a - b).map((b) => { const l = bins.get(b); return [l.reduce((t, p) => t + p[0], 0) / l.length, l.reduce((t, p) => t + p[1], 0) / l.length]; });
    const line = simplify(pts, 0.6);
    if (line.length < 2) continue;
    const name = part.filter((k) => map.north(k)).length * 2 > part.length ? '강변북로' : '올림픽대로';
    // 다리를 만나는 자리: 그 강둑 쪽 다리 끝 노드 · 다리 차도 띠(반폭 + 2) 안 점은 뺌
    const hits = [];
    for (let i = 0; i < line.length - 1; i++) for (const b of bridges) {
      const [c, d] = [b.points[0], b.points.at(-1)], t = segX(line[i], line[i + 1], c, d);
      if (t === null) continue;
      const at = [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t];
      hits.push({ i, t, b, node: Math.hypot(at[0] - c[0], at[1] - c[1]) < Math.hypot(at[0] - d[0], at[1] - d[1]) ? c : d });
    }
    hits.sort((a, b) => a.i - b.i || a.t - b.t);
    const nearBridge = (p, b) => segDist(p[0], p[1], b.points[0][0], b.points[0][1], b.points.at(-1)[0], b.points.at(-1)[1]) <= b.halfWidth + 2;
    const pieces = [];
    let cur = [], hi = 0;
    for (let i = 0; i < line.length; i++) {
      if (!hits.some((h) => nearBridge(line[i], h.b))) cur.push(line[i]);
      while (hi < hits.length && hits[hi].i === i) { cur.push(hits[hi].node); pieces.push({ pts: cur, startNode: pieces.length > 0 }); cur = [hits[hi].node]; hi++; }
    }
    pieces.push({ pts: cur, startNode: pieces.length > 0 });
    pieces.forEach((pc, n) => { pc.endNode = n < pieces.length - 1; });
    // 띠 양 끝: 일반 도로에 잇거나, 못 이으면 그 조각을 버림 (다리 끝 노드 사이 조각만 남음)
    const keep = [];
    for (const pc of pieces) {
      let pts = pc.pts;
      if (!pc.startNode) { const a = attach(pts[0]); if (a) pts = [a, ...pts]; else if (pc.endNode || pieces.length === 1) continue; }
      if (!pc.endNode) { const a = attach(pts.at(-1)); if (a) pts = [...pts, a]; else continue; }
      const span = Math.hypot(pts.at(-1)[0] - pts[0][0], pts.at(-1)[1] - pts[0][1]);
      if (pts.length >= 2 && span > 3 && roadLenOf(pts) < span * 2) keep.push(pts); // 다리 끝 노드로 갔다 바로 되돌아오는 토막은 버림
    }
    // 다른 길 끝(교차점)이 강변도로 가까이(NODE_R 안) 있으면 강변도로가 그 점을 꼭 지나게 (교차로가 한 점에 모이게)
    const nodes = others.flatMap((o) => [o.points[0], o.points.at(-1)]);
    for (const pts of keep) for (const e of nodes) {
      const n = nearOnLine(e, pts);
      if (n.d < 1e-6 || n.d > NODE_R) continue;
      if (Math.hypot(e[0] - pts[0][0], e[1] - pts[0][1]) < 1.5 || Math.hypot(e[0] - pts.at(-1)[0], e[1] - pts.at(-1)[1]) < 1.5) continue;
      if ([pts[0], pts.at(-1)].some((p) => Math.hypot(n.q[0] - p[0], n.q[1] - p[1]) < 1e-6)) continue; // 끝 너머 점 (끝에서 지나쳤다 되돌아오는 꺾임)
      pts.splice(n.i + 1, 0, e.slice());
      // 넣은 점 바로 옆 꼭짓점은 빼서 지그재그가 안 생기게 (양 끝은 그대로)
      for (let j = pts.length - 2; j >= 1; j--) if (pts[j] !== pts[n.i + 1] && Math.hypot(pts[j][0] - e[0], pts[j][1] - e[1]) < 3 && !(pts[j][0] === e[0] && pts[j][1] === e[1])) pts.splice(j, 1);
    }
    // 다른 길과 거의 겹쳐 나란히 가는 토막은 버림 (다리 끝 노드에서 이은 점까지 이미 있는 길을 그대로 따라가는 경우)
    const all = [...others.filter((o) => !lateCut(o)), ...bridges]; // 마지막에 뺄 길(LATE_CUTS)은 겹침으로 안 봄
    for (let i = keep.length - 1; i >= 0; i--) {
      const d = densify(keep[i]), on = d.filter((p) => all.some((o) => nearOnLine(p, o.points).d <= o.halfWidth + 0.5)).length;
      if (on > d.length * 0.6) keep.splice(i, 1);
    }
    for (const pts of keep) out.push({ kind: 'expressway', name, grade: 'expressway', lanes: 2, halfWidth: HALF[RC.LOCAL], riverside: true, points: pts.map(([x, z]) => [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000]) });
  }
  return out;
}
const roadLenOf = (pts) => pts.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

export function prepareRailSegments(loop) {
  const segments = [];
  for (let j = 0; j < loop.length; j++) {
    const c = loop[j], d = loop[(j + 1) % loop.length];
    if (Math.hypot(d[0] - c[0], d[1] - c[1]) > 3) continue;
    segments.push({ c, d, x0: Math.min(c[0], d[0]), x1: Math.max(c[0], d[0]), z0: Math.min(c[1], d[1]), z1: Math.max(c[1], d[1]) });
  }
  return segments;
}

// A fixed loop can share its prepared edges across all roads in one plan.
export function railHits(points, loop, segments = prepareRailSegments(loop)) {
  const hits = []; let s0 = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]);
    for (const segment of segments) {
      if (segment.x1 < x0 || segment.x0 > x1 || segment.z1 < z0 || segment.z0 > z1) continue;
      const h = intersect(a, b, segment.c, segment.d);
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
