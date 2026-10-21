// ============================================================
//  교통 계획 조립 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  기반 지형 → 역 앵커 → 선로 → 예약대 → 입체교차 포털 → 시멘트 도로 → 선로 높이
//  World · Railway · Car · 미니맵은 이 결과(map.transport)를 그대로 쓰고 다시 추론하지 않음
//  기준을 못 맞추면 예전 지도로 조용히 돌아가지 않고 원인과 metrics 를 담아 오류를 던짐
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX, RC, geo, isMovingSurface, W, WXZ } from './mapConst.js';
import { STATIONS } from './subwayStations.js';
import {
  planRailTiles, railPassable, railCoreMask, straightenRail, sampleTiles, vertexTiles, railLine, resampleLoop, railReserveMask, riverCorridor, surfaceNear, railHeights, flatOverlapTiles, surfacesNearSample, selfCrossings,
  RESERVE_R, RAMP_SAMPLES, RAIL_STEP, PORTAL_H, DECK, CLEARANCE,
} from './railPlan.js';
import { planRoads, RoadPlanError, ROAD_LIMITS, roadBaseCost, labelRegions, BIG_REGION } from './roadPlan.js';

const N = NX * NZ;
const PLATFORM = 2.4, EXIT = 4.1; // 선로 → 승강장 가운데 · 내리는 곳 (railway.js 승강장과 같은 값)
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

export function planTransport(m) {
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
  if (twists) throw new Error(`교통 계획 실패: 선로가 스스로 ${twists}번 엇갈림`);
  const samples = resampleLoop(line, RAIL_STEP);
  const railTiles = vertexTiles(vertices);
  const offTrack = [...railTiles, ...sampleTiles(samples)].find((k) => !passable[k]);
  if (offTrack !== undefined) throw new Error(`교통 계획 실패: 다듬은 선로가 금지 칸을 지남 (${offTrack % NX + 0.5 - HX}, ${((offTrack / NX) | 0) + 0.5 - HZ})`);
  const railReserve = railReserveMask(railTiles, RESERVE_R);
  const base = railHeights(m, samples, corridor);
  const roadCost = roadBaseCost(m, railReserve), regions = labelRegions((k) => roadCost[k] < Infinity);
  const stations = spots.map((sp) => placeStation(m, sp, samples, base.H, railReserve, (k) => regions.label[k] >= 0 && regions.size[regions.label[k]] >= BIG_REGION));
  lap('rail');
  // 4) 입체교차 포털 + 시멘트 도로 (A* 실패면 문제 포털을 빼고 최대 3번 다시)
  const rail = { cost: roadCost, regions, reserve: railReserve, samples, baseTop: base.top, stations, stationSamples: stations.map((s) => s.sample), rampSamples: RAMP_SAMPLES, step: RAIL_STEP };
  const banPortals = new Set();
  let roads = null;
  for (let attempt = 0; !roads; attempt++) {
    try { roads = planRoads(m, rail, { banPortals }); }
    catch (e) {
      if (!(e instanceof RoadPlanError) || e.blame === undefined || attempt >= ROAD_LIMITS.portalReselect) throw e;
      banPortals.add(e.blame);
    }
  }
  lap('roads');
  // 5) 지도에 칠하기: 시멘트 차도는 T.ROAD (+roadClass), 지천을 건너는 칸은 작은 다리
  const { roadClass, portalMask, portals } = roads;
  for (let k = 0; k < N; k++) {
    if (!roadClass[k]) continue;
    if (m.tile[k] === T.WATER) { m.tile[k] = T.BRIDGE; m.bkind[k] = 2; }
    else if (m.tile[k] !== T.BRIDGE) m.tile[k] = T.ROAD;
  }
  const bridgesBefore = new Uint8Array(N);
  for (let k = 0; k < N; k++) bridgesBefore[k] = m.tile[k] === T.BRIDGE ? 1 : 0;
  m.pruneDeadEndBridges();
  // 도로 계획이 간선마다 양쪽 둑 규칙을 이미 지켰으므로 여기서 사라지는 다리가 있으면 계획 오류
  const lost = [];
  for (let k = 0; k < N; k++) if (bridgesBefore[k] && m.tile[k] !== T.BRIDGE) lost.push(`${k % NX + 0.5 - HX},${((k / NX) | 0) + 0.5 - HZ}`);
  if (lost.length) throw new Error(`교통 계획 실패: 지천 다리 ${lost.length}칸이 한쪽 둑에만 닿음 (${lost.slice(0, 6).join(' ')})`);
  // 6) 선로 높이: 포털 평탄부는 PORTAL_H, 앞뒤 RAMP_SAMPLES 비탈
  const portalTops = new Map();
  for (const p of portals) for (let d = -p.plateau; d <= p.plateau; d++) portalTops.set((p.sample + d + samples.length) % samples.length, PORTAL_H);
  const { H } = railHeights(m, samples, corridor, portalTops);
  const railSamples = samples.map((s, i) => ({ x: s.x, z: s.z, tx: s.tx, tz: s.tz, h: H[i], over: surfacesNearSample(m, s, OVER_XZ).length > 0 }));
  // 고가 밑에 지상 이동면이 있으면 그 자리는 등록된 교차(한강 수교·포털)여야 함
  const registered = new Uint8Array(samples.length);
  base.top.forEach((v, i) => { if (v) for (let d = -RAMP_SAMPLES; d <= RAMP_SAMPLES; d++) registered[(i + d + samples.length) % samples.length] = 1; });
  for (const i of portalTops.keys()) for (let d = -RAMP_SAMPLES; d <= RAMP_SAMPLES; d++) registered[(i + d + samples.length) % samples.length] = 1;
  const stray = railSamples.findIndex((s, i) => s.over && !registered[i]);
  if (stray >= 0) throw new Error(`교통 계획 실패: 등록되지 않은 선로·도로 교차 (${railSamples[stray].x.toFixed(1)}, ${railSamples[stray].z.toFixed(1)})`);
  const railCrossings = portals.map((p) => ({
    tile: p.tile, x: p.x, z: p.z, roadEdgeId: p.edge.id, railSample: p.sample, angleDeg: p.angleDeg, railHeight: +railSamples[p.sample].h.toFixed(3),
    plateau: p.plateau, demand: +p.demand.toFixed(2), line: p.line,
  }));
  const roadEdges = roads.edges.map((e) => ({ id: e.id, from: e.a, to: e.b, class: e.cls, tiles: e.tiles, fixed: e.fixed || null, path: e.path || null, narrow: !!e.narrow }));
  const plan = {
    railTiles: Int32Array.from(railTiles), railReserve, railCrossings, roadClass, roadEdges, portalMask, railSamples,
    stationAnchors: stations, anchors: roads.anchors.map((a) => ({ id: a.id, k: a.k, x: a.x, z: a.z, type: a.type, types: a.types, name: a.name, terminal: roads.isTerminal(a) })),
    habitable: roads.habitable,
  };
  lap('heights');
  // 7) 측정값
  const roadMask = new Uint8Array(N);
  for (let k = 0; k < N; k++) roadMask[k] = roadClass[k] ? 1 : 0;
  const flat = flatOverlapTiles(m, railSamples);
  plan.metrics = {
    flatOverlapCount: flat.length,
    railTileCount: railTiles.length,
    railOnSurfaceTiles: railTiles.filter((k) => isMovingSurface(m, k)).length,
    crossingCount: railCrossings.length,
    minCrossingAngle: Math.min(...railCrossings.map((c) => c.angleDeg)),
    minCrossingHeight: Math.min(...railCrossings.map((c) => c.railHeight)),
    deckClearance: +(PORTAL_H - DECK).toFixed(3),
    habitableCoveragePct: roads.metrics.habitableCoveragePct,
    mainlandComponentCount: componentCount(roadMask),
    deadEndRatio: roads.metrics.deadEndRatio,
    roadTileCount: roadMask.reduce((s, v) => s + v, 0),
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
