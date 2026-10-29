// ============================================================
//  교통 계획 조립 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  기반 지형 → 시멘트 도로(roads.json 에서 칠함) → 2호선 트램 경로(tramPlan.js: 도로 위·잔디 궤도·한강 트램 다리·정류장)
//  트램은 땅 위에서 도로와 평면으로 만남 (예약대·입체교차 포털 없음)
//  roads 를 안 주면 도로도 트램도 없이 기반 지형만 (scripts/export-roads.mjs 가 이 지도 위에서 roads.json 을 만듦 · 트램은 roads.json 을 따라 깜)
//  World · Railway · Car · 미니맵은 이 결과(map.transport)를 그대로 쓰고 다시 추론하지 않음
//  기준을 못 맞추면 예전 지도로 조용히 돌아가지 않고 원인과 metrics 를 담아 오류를 던짐
// ============================================================
import { NX, NZ, HX, HZ, T, WK, EX, RC, isMovingSurface } from './mapConst.js';
import { STATIONS } from './subwayStations.js';
import { TRAM_DETOURS } from '../data/tramStops.js';
import { RAMP_SAMPLES, surfacesNearSample } from './railPlan.js';
import { planTram, addLevelCrossings, tramHeights } from './tramPlan.js';
import LINE2_SRC from '../../../shared/seoul-line2.src.json' with { type: 'json' };
import { streamGuard, noFillMask } from './roadPlan.js';
import { paintRoads } from './roadPaint.js';

const N = NX * NZ;
const SMALL_POND = 8;             // 도로가 지천을 메워 떨어져 나온 물 조각이 이 칸 수 이하면 땅으로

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
  const prime2 = Math.imul(0x01000193, 0x01000193), prime4 = Math.imul(prime2, prime2);
  const eat = (v) => { h ^= v & 0xff; h = Math.imul(h, 0x01000193); h ^= (v >>> 8) & 0xff; h = Math.imul(h, 0x01000193); h ^= (v >>> 16) & 0xff; h = Math.imul(h, 0x01000193); h ^= (v >>> 24) & 0xff; h = Math.imul(h, 0x01000193); };
  for (const v of plan.railTiles) eat(v);
  // Uint8 값의 상위 세 바이트는 0: 기존 네 번의 FNV 곱셈과 정확히 같은 32비트 값이다.
  for (const values of [plan.railReserve, plan.roadClass]) {
    if (values instanceof Uint8Array) for (const v of values) h = Math.imul(h ^ v, prime4);
    else for (const v of values) eat(v);
  }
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

// 고가 기둥 자리 (x, z): 물·다리 칸이 아니고, 둘레 3×3 칸 중 길·광장 칸 가운데가 PILLAR_GAP 안(체비쇼프)에 없으면 세울 수 있음
const PILLAR_GAP = 0.8;
function pillarFree(m, x, z) {
  const [tx, tz] = m.t(x, z);
  if (!m.inb(tx, tz) || m.tile[m.i(tx, tz)] === T.WATER || m.tile[m.i(tx, tz)] === T.BRIDGE) return false; // 물·다리 위엔 가는 기둥 안 세움
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!m.inb(tx + dx, tz + dz) || !isMovingSurface(m, m.i(tx + dx, tz + dz))) continue;
    const cx = tx + dx + 0.5 - HX, cz = tz + dz + 0.5 - HZ;
    if (Math.max(Math.abs(cx - x), Math.abs(cz - z)) <= PILLAR_GAP) return false;
  }
  return true;
}

export function planTransport(m, roadsData = null, tramRoads = roadsData) {
  const t0 = performance.now();
  const phaseMs = {}; let lapT = t0;
  const lap = (name) => { const t = performance.now(); phaseMs[name] = +(t - lapT).toFixed(1); lapT = t; };
  // 1) 2호선 순환열차 경로·정류장 (tramRoads 를 비켜 감 · 도로 없는 지도에서도 roads.json 기준으로 같은 정류장)
  const tram = tramRoads ? planTram(m, tramRoads, LINE2_SRC, STATIONS, TRAM_DETOURS) : null;
  const samples = tram ? tram.samples : [], stations = tram ? tram.stops : [];
  const railReserve = new Uint8Array(N); // 트램은 도로·주민을 막지 않음 (예약대 없음)
  lap('rail');
  // 2) 시멘트 도로 칸 (roads.json 중심선에서, roadPaint.js) · 트램과는 평면으로 만나서 포털 없음 · 정류장 출구가 차도 옆인지만 셈
  const rail = { reserve: railReserve, samples: [], baseTop: [], stations, stationSamples: [], rampSamples: RAMP_SAMPLES };
  const roads = roadsData ? paintRoads(m, rail, roadsData)
    : { roadClass: new Uint8Array(N), portalMask: new Uint8Array(N), portals: [], edges: [], targets: [], metrics: { roadCount: 0, portalCount: 0 } };
  lap('roads');
  // 5) 지도에 칠하기: 시멘트 차도는 T.ROAD (+roadClass), 지천을 건너는 칸은 작은 다리
  const { roadClass, portalMask } = roads;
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
  // 3) 트램 샘플 그대로 (높이·한강 위는 tramPlan 이 정함) · 다리 밑 길(기둥 안 세움)은 차도를 칠한 뒤 다시 셈
  if (roadsData && tram) tramHeights(m, samples, (k) => isMovingSurface(m, k)); // 연결로까지 칠한 실제 차도·길 위도 고가로
  // 멀티캠퍼스 앞 도로는 선로 비탈과 겹친다. 도로 폭 전체에 보행자 머리 여유를 두고 양쪽 비탈에 부드럽게 연결한다.
  for (const s of samples) {
    const d = Math.hypot(s.x - 64, s.z - 105.7);
    const u = Math.max(0, Math.min(1, (8 - d) / 5));
    s.h = Math.max(s.h, 1.85 * u * u * (3 - 2 * u));
  }
  for (const s of samples) s.over = s.h > 0.5 && surfacesNearSample(m, s, 2.2).length > 0;
  // 고가 기둥: 다리 밑 길 근처라도 기둥 자리(선로 옆 ±0.7)가 길 칸에서 0.8칸 넘게 떨어지면 세움 (도로 옆 고가가 둑처럼 안 보이게)
  for (const s of samples) if (s.over) s.pillarClear = [-0.7, 0.7].map((off) => pillarFree(m, s.x - s.tz * off, s.z + s.tx * off));
  // 강둑에 내려앉는 철교 끝: 옆 기둥 자리(±0.7)가 한강 물이면 그 기둥만 뺌 (가는 기둥은 물 위에 안 세움)
  const hanWet = (x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) && m.tile[m.i(tx, tz)] === T.WATER && m.wk[m.i(tx, tz)] === WK.HAN; };
  for (const s of samples) if (!s.over && !s.han && s.h > 0.5) { const c = [-0.7, 0.7].map((off) => !hanWet(s.x - s.tz * off, s.z + s.tx * off)); if (c.includes(false)) s.pillarClear = c; }
  if (tram) addLevelCrossings(tram, (x, z) => m.i(...m.t(x, z)), (k) => roadClass[k] > 0);
  const railSamples = samples, railTiles = [...new Set(samples.map((s) => m.i(...m.t(s.x, s.z))))];
  const plan = {
    railTiles: Int32Array.from(railTiles), railReserve, railCrossings: [], roadClass, roadEdges: roads.edges, portalMask, railSamples,
    stationAnchors: stations, targets: roads.targets, tram,
  };
  lap('heights');
  // 7) 측정값
  const roadMask = new Uint8Array(N);
  for (let k = 0; k < N; k++) roadMask[k] = roadClass[k] ? 1 : 0;
  // 차도망 덩어리: 시멘트 차도 칸만 (옛 강변도로 띠는 화면에서 지워져 길로 치지 않음)
  const netMask = roadMask;
  plan.metrics = {
    tram: tram?.metrics || null,
    mainlandComponentCount: componentCount(netMask),
    roadTileCount: roadMask.reduce((s, v) => s + v, 0),
    filledStreamTiles: filled.length,
    apronCleared,
    keptStreamTiles: kept,
    ...roads.metrics,
    planMs: 0,
    determinismHash: '',
  };
  plan.metrics.determinismHash = planHash(plan);
  lap('metrics');
  plan.metrics.phaseMs = { ...phaseMs, roads: roads.metrics.phaseMs };
  plan.metrics.planMs = +(performance.now() - t0).toFixed(1);
  return plan;
}
