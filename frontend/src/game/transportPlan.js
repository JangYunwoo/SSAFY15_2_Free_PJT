// ============================================================
//  교통 계획 조립 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  기반 지형 → 역 앵커 → 선로 → 예약대 → 시멘트 도로(roads.json 에서 칠함) · 입체교차 포털 → 선로 높이
//  roads 를 안 주면 도로 없이 선로까지만 (scripts/export-roads.mjs 가 이 지도 위에서 roads.json 을 만듦)
//  World · Railway · Car · 미니맵은 이 결과(map.transport)를 그대로 쓰고 다시 추론하지 않음
//  기준을 못 맞추면 예전 지도로 조용히 돌아가지 않고 원인과 metrics 를 담아 오류를 던짐
// ============================================================
import { NX, NZ, HX, HZ, T, WK, ZN, EX, RC, geo, isMovingSurface, W, WXZ } from './mapConst.js';
import { STATIONS } from './subwayStations.js';
import {
  planRailTiles, railPassable, railCoreMask, straightenRail, sampleTiles, vertexTiles, railLine, resampleLoop, railReserveMask, riverCorridor, surfaceNear, railHeights, flatOverlapTiles, surfacesNearSample, selfCrossings, isSite,
  RESERVE_R, RAMP_SAMPLES, RAIL_STEP, PORTAL_H, DECK, CLEARANCE,
} from './railPlan.js';
import { roadBaseCost, labelRegions, BIG_REGION, streamGuard, noFillMask } from './roadPlan.js';
import { paintRoads } from './roadPaint.js';

const N = NX * NZ;
const PLATFORM = 2.4, EXIT = 4.1; // 선로 → 승강장 가운데 · 내리는 곳 (railway.js 승강장과 같은 값)
const SMALL_POND = 8;             // 도로가 지천을 메워 떨어져 나온 물 조각이 이 칸 수 이하면 땅으로
const OVER_XZ = 2.2;              // 이 거리 안에 지상 이동면이 있는 샘플은 고가 밑을 비움 (기둥·충돌 없음)

// 역 자리: 실제 위치에서 가장 가까운, 주변(체비쇼프 3칸)에 지상 이동면이 없는 맨땅
export function stationSpots(m, ban = surfaceNear(m, RESERVE_R + 1)) {
  const land = (k) => m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE && m.zone[k] !== ZN.LANDMARK && m.express[k] === EX.NONE;
  const ok = (tx, tz) => {
    const k = m.i(tx, tz);
    if (!land(k) || ban[k] || m.zone[k] !== ZN.NONE) return false;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (!m.inb(tx + dx, tz + dz) || !land(m.i(tx + dx, tz + dz))) return false;
    return true;
  };
  return STATIONS.map((st) => {
    // 시청역을 독립문 앞 선로의 서쪽 굽이에 붙인다. 광장 바로 옆에
    // 앵커를 두면 홍대에서 온 선로가 역까지 갔다가 서쪽으로 되접힌다.
    const [cx, cz] = st.id === 'cityhall' ? WXZ([-17, -1]) : geo(st.lon, st.lat);
    for (let rad = 0; rad <= W(20); rad += 0.5) {
      const n = Math.max(1, Math.round(rad * 6));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, [tx, tz] = m.t(cx + Math.cos(a) * rad, cz + Math.sin(a) * rad);
        if (m.inb(tx, tz) && ok(tx, tz)) return { ...st, x: tx + 0.5 - HX, z: tz + 0.5 - HZ };
      }
    }
    throw new Error(`교통 계획 실패: ${st.name}역 자리를 못 찾음`);
  });
}

// 승강장 방향: 선로 법선 쪽 땅을 보고 고름 (railway.js 의 승강장·내리는 곳이 이 값을 씀)
function placeStation(m, spot, samples, H, reserve, exitOk) {
  const groundAt = (x, z) => { const [tx, tz] = m.t(x, z); if (!m.inb(tx, tz)) return false; const k = m.i(tx, tz); return m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE && m.zone[k] !== ZN.LANDMARK && m.express[k] === EX.NONE; };
  // 승강장 쪽: 땅이 있고, 내리는 곳이 예약대 밖의 큰 땅 조각(도로가 닿는 곳)에 놓이는 쪽
  const exitOn = (s, sg) => {
    const nx = -s.tz, nz = s.tx;
    if (![1.6, PLATFORM, 3.6, EXIT].every((d) => groundAt(s.x + nx * d * sg, s.z + nz * d * sg))) return null;
    for (let d = EXIT; d <= 8; d += 0.5) {
      const x = s.x + nx * d * sg, z = s.z + nz * d * sg, [tx, tz] = m.t(x, z), k = m.i(tx, tz);
      if (groundAt(x, z) && !reserve[k]) return exitOk(k) ? [x, z] : null;
    }
    return null;
  };
  // 역 자리에서 가까운 땅 높이(고가 비탈 아닌) 샘플부터 3칸 안에서, 승강장·출구가 놓이는 첫 자리
  const order = samples.map((s, i) => [Math.hypot(s.x - spot.x, s.z - spot.z), i]).filter(([d, i]) => d <= 3 && H[i] < 0.2).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  for (const [, si] of order) {
    const s = samples[si];
    for (const side of [1, -1]) {
      const exit = exitOn(s, side);
      if (!exit) continue;
      return {
        id: spot.id, name: spot.name, x: spot.x, z: spot.z, sample: si, side,
        platformX: s.x - s.tz * PLATFORM * side, platformZ: s.z + s.tx * PLATFORM * side, exitX: exit[0], exitZ: exit[1],
      };
    }
  }
  throw new Error(`교통 계획 실패: ${spot.name}역 승강장·출구 자리가 없음`);
}

function componentCount(mask) {
  const seen = new Uint8Array(N), q = new Int32Array(N);
  let count = 0;
  for (let s = 0; s < N; s++) {
    if (!mask[s] || seen[s]) continue;
    count++; let qn = 0, h = 0; q[qn++] = s; seen[s] = 1;
    while (h < qn) {
      const k = q[h++], x = k % NX, z = (k / NX) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
        const j = nz * NX + nx;
        if (mask[j] && !seen[j]) { seen[j] = 1; q[qn++] = j; }
      }
    }
  }
  return count;
}

// 같은 시드 → 같은 계획 배열 (FNV-1a)
export function planHash(plan) {
  let h = 0x811c9dc5;
  const eat = (v) => { h ^= v & 0xff; h = Math.imul(h, 0x01000193); h ^= (v >>> 8) & 0xff; h = Math.imul(h, 0x01000193); h ^= (v >>> 16) & 0xff; h = Math.imul(h, 0x01000193); h ^= (v >>> 24) & 0xff; h = Math.imul(h, 0x01000193); };
  for (const v of plan.railTiles) eat(v);
  for (const v of plan.railReserve) eat(v);
  for (const v of plan.roadClass) eat(v);
  for (const c of plan.railCrossings) { eat(c.tile); eat(c.railSample); }
  for (const s of plan.railSamples) eat(Math.round(s.h * 1000));
  return (h >>> 0).toString(16).padStart(8, '0');
}

// 물 칸 comp 를 땅으로 메우면 그 둘레의 지천 물이 큰 조각 둘 이상으로 떨어지는지 (comp 둘레 STREAM_BOX 칸 안에서만 봄)
const STREAM_BOX = 30, SMALL_GAP = 3; // 메우면 물길이 끊기는지 볼 범위 · 물로 되돌리는 조각 크기 (이보다 크면 도로가 끊기므로 메움)
function splitsStream(m, comp) {
  const inComp = new Set(comp), wet = (k) => !inComp.has(k) && (m.tile[k] === T.WATER || m.tile[k] === T.BRIDGE) && m.wk[k] !== WK.NONE;
  const xs = comp.map((k) => k % NX), zs = comp.map((k) => (k / NX) | 0);
  const x0 = Math.min(...xs) - STREAM_BOX, x1 = Math.max(...xs) + STREAM_BOX, z0 = Math.min(...zs) - STREAM_BOX, z1 = Math.max(...zs) + STREAM_BOX;
  const edge = [];
  for (const k of comp) for (const d of [1, -1, NX, -NX]) { const q = k + d; if (q >= 0 && q < N && wet(q)) edge.push(q); }
  // 둘레 물 칸에서 퍼져 나가 서로 다른 조각이 몇 개인지: SMALL_POND 칸 넘는 조각이 둘 이상이면 끊김 (작은 끄트머리는 땅으로 정리하므로 상관없음)
  const seen = new Set();
  let big = 0;
  for (const e of edge) {
    if (seen.has(e)) continue;
    const queue = [e]; seen.add(e);
    for (let h = 0; h < queue.length; h++) for (const d of [1, -1, NX, -NX]) {
      const q = queue[h] + d, x = q % NX, z = (q / NX) | 0;
      if (q < 0 || q >= N || x < x0 || x > x1 || z < z0 || z > z1 || seen.has(q) || !wet(q)) continue;
      seen.add(q); queue.push(q);
    }
    if (queue.length > SMALL_POND && ++big >= 2) return true;
  }
  return false;
}

export function planTransport(m, roadsData = null) {
  const t0 = performance.now();
  const phaseMs = {}; let lapT = t0;
  const lap = (name) => { const t = performance.now(); phaseMs[name] = +(t - lapT).toFixed(1); lapT = t; };
  // 1) 역 앵커 → 2) 선로 (지상 이동면 근처 하드 금지) → 3) 예약대
  const corridor = riverCorridor(m), near = surfaceNear(m, RESERVE_R);
  const spots = stationSpots(m);
  const pathTiles = planRailTiles(m, spots, { corridor, near });
  // 칸 길을 긴 직선으로 당기고 모서리만 둥글게 → 곧은 구간에 입체교차를 둘 수 있음
  const passable = railPassable(m, corridor, near);
  // 한강 수교 띠(강변도로·자전거길)는 A* 가 고른 짧은 직각 건너기를 그대로 둠 (비스듬히 당기면 강변도로 위를 길게 지남)
  const core = railCoreMask(passable);
  for (let k = 0; k < N; k++) if (corridor.mask[k]) core[k] = 0;
  const vertices = straightenRail(pathTiles, new Set(spots.map((sp) => m.i(...m.t(sp.x, sp.z)))), core);
  const line = railLine(vertices);
  const twists = selfCrossings(line).length;
  if (twists) throw new Error(`교통 계획 실패: 선로가 스스로 ${twists}번 엇갈림 (${selfCrossings(line).map(([x, z]) => `${x.toFixed(1)}, ${z.toFixed(1)}`).join(' · ')})`);
  const samples = resampleLoop(line, RAIL_STEP);
  const railTiles = vertexTiles(vertices);
  const offTrack = [...railTiles, ...sampleTiles(samples)].find((k) => !passable[k]);
  if (offTrack !== undefined) throw new Error(`교통 계획 실패: 다듬은 선로가 금지 칸을 지남 (${offTrack % NX + 0.5 - HX}, ${((offTrack / NX) | 0) + 0.5 - HZ})`);
  const railReserve = railReserveMask(railTiles, RESERVE_R);
  for (let k = 0; k < N; k++) if (railReserve[k] && isSite(m, k)) railReserve[k] = 0; // 부지 칸은 예약대에서 뺌 (도로는 원래 부지를 안 지나감)
  const base = railHeights(m, samples, corridor);
  const roadCost = roadBaseCost(m, railReserve), regions = labelRegions((k) => roadCost[k] < Infinity);
  const stations = spots.map((sp) => placeStation(m, sp, samples, base.H, railReserve, (k) => regions.label[k] >= 0 && regions.size[regions.label[k]] >= BIG_REGION));
  lap('rail');
  // 4) 시멘트 도로 칸 + 입체교차 포털 (roads.json 중심선에서, roadPaint.js)
  const rail = { reserve: railReserve, samples, baseTop: base.top, stations, stationSamples: stations.map((s) => s.sample), rampSamples: RAMP_SAMPLES };
  const roads = roadsData ? paintRoads(m, rail, roadsData)
    : { roadClass: new Uint8Array(N), portalMask: new Uint8Array(N), portals: [], edges: [], targets: [], metrics: { roadCount: 0, portalCount: 0 } };
  lap('roads');
  // 5) 지도에 칠하기: 시멘트 차도는 T.ROAD (+roadClass), 지천을 건너는 칸은 작은 다리
  const { roadClass, portalMask, portals } = roads;
  for (let k = 0; k < N; k++) {
    if (!roadClass[k]) continue;
    if (m.tile[k] === T.WATER) { m.tile[k] = T.BRIDGE; m.bkind[k] = 2; }
    else if (m.tile[k] !== T.BRIDGE) m.tile[k] = T.ROAD;
  }
  // 한강 다리 진입로로 미리 깔아 둔 칸 중 다리 도로·연결로가 덮지 않는 자투리는 풀밭으로 (판정 칸이 아닌 차도 칸이 네모로 남지 않게)
  let apronCleared = 0;
  if (roadsData) for (const b of m.bridgeInfo) for (const k of b.tiles) if (m.tile[k] === T.ROAD && !roadClass[k] && m.express[k] === EX.NONE) { m.tile[k] = T.GRASS; apronCleared++; }
  // 한쪽 둑에만 닿는 작은 다리(지천 끝자락을 건너거나 지천을 따라가며 물가를 덮는 도로)는 다리 대신 메워서 땅 위 차도로
  //  그 때문에 떨어져 나온 작은 물 조각(SMALL_POND 칸 이하)도 땅으로 → 물길이 그만큼 짧아지거나 좁아짐 (metrics.filledStreamTiles)
  //  메우면 옆 다리의 둑 모양이 바뀔 수 있어 더 바뀌지 않을 때까지 되풀이
  const filled = [], bridgesBefore = new Uint8Array(N), guard = streamGuard(), noFill = noFillMask();
  let kept = 0;
  for (let round = 0; round < 8; round++) {
    for (let k = 0; k < N; k++) bridgesBefore[k] = m.tile[k] === T.BRIDGE ? 1 : 0;
    m.pruneDeadEndBridges({ hanShore: false });
    // 메우면 안 되는 물길 칸(NO_FILL) · 메우면 물길이 끊기는 조각(대각선 지천을 비스듬히 건너는 다리의 외톨이 칸 등)은 메우지 않고 물로 되돌림 → 그 칸은 차도에서 뺌
    const lost = [], gone = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (bridgesBefore[k] && m.tile[k] !== T.BRIDGE) gone[k] = 1;
    for (let k = 0; k < N; k++) {
      if (gone[k] !== 1) continue;
      const comp = [k]; gone[k] = 2;
      for (let h = 0; h < comp.length; h++) for (const d of [1, -1, NX, -NX]) { const q = comp[h] + d; if (q >= 0 && q < N && gone[q] === 1) { gone[q] = 2; comp.push(q); } }
      if (comp.some((q) => noFill[q]) || (comp.length <= SMALL_GAP && splitsStream(m, comp))) { for (const q of comp) { m.tile[q] = T.WATER; m.bkind[q] = 0; roadClass[q] = RC.NONE; } kept += comp.length; continue; }
      for (const q of comp) { m.tile[q] = roadClass[q] ? T.ROAD : T.PATH; m.wk[q] = WK.NONE; m.bkind[q] = 0; lost.push(q); }
    }
    if (!lost.length) break;
    if (round === 7) throw new Error(`교통 계획 실패: 지천 다리 정리가 끝나지 않음 (${lost.length}칸)`);
    filled.push(...lost);
    const pond = new Uint8Array(N);
    for (const f of lost) for (const d of [1, -1, NX, -NX]) {
      const s0 = f + d;
      if (s0 < 0 || s0 >= N || pond[s0] || m.tile[s0] !== T.WATER || m.wk[s0] !== WK.STREAM) continue;
      const comp = [s0]; pond[s0] = 1;
      for (let h = 0; h < comp.length && comp.length <= SMALL_POND; h++) for (const e of [1, -1, NX, -NX]) {
        const q = comp[h] + e;
        if (q >= 0 && q < N && !pond[q] && m.tile[q] === T.WATER && m.wk[q] === WK.STREAM) { pond[q] = 1; comp.push(q); }
      }
      if (comp.length <= SMALL_POND && !comp.some((q) => guard[q])) for (const q of comp) { m.tile[q] = T.GRASS; m.wk[q] = WK.NONE; filled.push(q); }
    }
  }
  for (const k of filled) if (m.gu[k] < 0) { const g = [1, -1, NX, -NX].map((d) => m.gu[k + d]).find((v) => v >= 0); if (g !== undefined) m.gu[k] = g; }
  // 6) 선로 높이: 포털 평탄부는 PORTAL_H, 앞뒤 RAMP_SAMPLES 비탈
  const portalTops = new Map();
  for (const p of portals) for (let d = -p.plateau; d <= p.plateau; d++) portalTops.set((p.sample + d + samples.length) % samples.length, PORTAL_H);
  const { H } = railHeights(m, samples, corridor, portalTops);
  const hanAt = (s) => { const [tx, tz] = m.t(s.x, s.z); return m.inb(tx, tz) && m.tile[m.i(tx, tz)] === T.WATER && m.wk[m.i(tx, tz)] === WK.HAN; };
  const railSamples = samples.map((s, i) => ({ x: s.x, z: s.z, tx: s.tx, tz: s.tz, h: H[i], over: surfacesNearSample(m, s, OVER_XZ).length > 0, han: hanAt(s) })); // han: 한강 물 위 (교각 간격 규칙)
  // 고가 밑에 지상 이동면이 있으면 그 자리는 등록된 교차(한강 수교·포털)여야 함
  const registered = new Uint8Array(samples.length);
  base.top.forEach((v, i) => { if (v) for (let d = -RAMP_SAMPLES; d <= RAMP_SAMPLES; d++) registered[(i + d + samples.length) % samples.length] = 1; });
  for (const i of portalTops.keys()) for (let d = -RAMP_SAMPLES; d <= RAMP_SAMPLES; d++) registered[(i + d + samples.length) % samples.length] = 1;
  const stray = railSamples.findIndex((s, i) => s.over && !registered[i]);
  if (stray >= 0) throw new Error(`교통 계획 실패: 등록되지 않은 선로·도로 교차 (${railSamples[stray].x.toFixed(1)}, ${railSamples[stray].z.toFixed(1)})`);
  const railCrossings = portals.map((p) => ({
    tile: p.tile, x: p.x, z: p.z, roadEdgeId: p.edge.id, railSample: p.sample, angleDeg: p.angleDeg, railHeight: +railSamples[p.sample].h.toFixed(3),
    plateau: p.plateau, line: p.line,
  }));
  const plan = {
    railTiles: Int32Array.from(railTiles), railReserve, railCrossings, roadClass, roadEdges: roads.edges, portalMask, railSamples,
    stationAnchors: stations, targets: roads.targets,
  };
  lap('heights');
  // 7) 측정값
  const roadMask = new Uint8Array(N);
  for (let k = 0; k < N; k++) roadMask[k] = roadClass[k] ? 1 : 0;
  // 차도망 덩어리: 시멘트 차도 칸만 (옛 강변도로 띠는 화면에서 지워져 길로 치지 않음)
  const netMask = roadMask;
  const flat = flatOverlapTiles(m, railSamples);
  plan.metrics = {
    flatOverlapCount: flat.length,
    railTileCount: railTiles.length,
    railOnSurfaceTiles: railTiles.filter((k) => isMovingSurface(m, k)).length,
    crossingCount: railCrossings.length,
    minCrossingAngle: Math.min(...railCrossings.map((c) => c.angleDeg)),
    minCrossingHeight: Math.min(...railCrossings.map((c) => c.railHeight)),
    deckClearance: +(PORTAL_H - DECK).toFixed(3),
    mainlandComponentCount: componentCount(netMask),
    roadTileCount: roadMask.reduce((s, v) => s + v, 0),
    filledStreamTiles: filled.length,
    apronCleared,
    keptStreamTiles: kept,
    ...roads.metrics,
    planMs: 0,
    determinismHash: '',
  };
  if (flat.length) throw new Error(`교통 계획 실패: 선로와 지상 이동면이 ${flat.length}칸 평면 공유 · ${JSON.stringify(plan.metrics)}`);
  if (railCrossings.some((c) => c.railHeight - DECK < CLEARANCE)) throw new Error('교통 계획 실패: 입체교차 수직 여유 부족');
  plan.metrics.determinismHash = planHash(plan);
  lap('metrics');
  plan.metrics.phaseMs = { ...phaseMs, roads: roads.metrics.phaseMs };
  plan.metrics.planMs = +(performance.now() - t0).toFixed(1);
  return plan;
}
