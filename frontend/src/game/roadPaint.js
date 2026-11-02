// ============================================================
//  판정 칸 칠하기: roads.json 중심선 → 시멘트 차도 칸(roadClass) · 입체교차 포털 (순수 데이터 — node --test 로 검사)
//   - 그린 차도와 같은 공식(rasterizeRoad: 칸 가운데가 중심선에서 반폭 안)으로 칸을 고름 → 그림과 판정이 같은 띠
//   - 4차선 2 (ARTERIAL) · 2차선 1 (LOCAL). 한강 다리 도로(상판 + 양 끝 진입로)도 같은 공식
//   - 못 까는 칸(한강·바다·랜드마크·공원 부지·강변 전용 띠·지천 보존 칸·선로 예약대)은 빼고 셈 (metrics.blockedTiles)
//   - 선로와 만나는 곳마다 포털: 예약대 안 차도 칸이 개구부, 선로는 그 위로 PORTAL_H 고가
//     도로 반폭 + 1.45 안의 선로 샘플이 평탄부 (예전 2차선 포털의 2.4 와 같은 여유, roadSource.portalPlateau)
//   - 지천 위 차도 칸은 transportPlan 이 작은 다리로 칠하고, 한쪽 둑에만 닿는 조각은 물로 되돌림
// ============================================================
import { NX, NZ, HX, HZ, T, WK, ZN, EX, RC } from './mapConst.js';
import { rasterizeRoad } from './roadData.js';
import { railHits, prepareRailSegments, portalPlateau, stationClash, plotAt } from './roadSource.js';
import { streamGuard } from './roadPlan.js';
export const STATION_ROAD_R = 30; // 역 출구에서 가장 가까운 차도까지 한도 (칸)

const N = NX * NZ;
const cx = (k) => (k % NX) + 0.5 - HX, cz = (k) => ((k / NX) | 0) + 0.5 - HZ;
export class RoadPaintError extends Error {
  constructor(msg) { super(`도로 칠하기 실패: ${msg}`); }
}

// rail = { reserve, samples, stations, stationSamples }
//  지천 위 교차는 개구부 칸이 작은 다리가 되고, 선로 높이는 지천 고가와 포털 중 높은 쪽 (railHeights 가 큰 값을 씀)
export function paintRoads(m, rail, roads) {
  const t0 = performance.now();
  const { reserve, samples, stationSamples } = rail;
  const n = samples.length, loop = samples.map((s) => [s.x, s.z]);
  const railSegments = prepareRailSegments(loop);
  const guard = streamGuard();
  const roadClass = new Uint8Array(N), portalMask = new Uint8Array(N);
  // 칸을 깔 수 있는지 (선로 예약대는 포털 개구부만)
  const paveOk = (k) => {
    const t = m.tile[k];
    if (t === T.WATER) return m.wk[k] === WK.STREAM && !guard[k];
    if (plotAt(m, k) || m.express[k] === EX.ROAD) return false;
    return !reserve[k] || portalMask[k] === 1;
  };
  const raster = roads.map((r) => rasterizeRoad(r));

  // ---------- 1) 포털 ----------
  const resTiles = [...new Set(raster.flat().filter((k) => reserve[k]))];
  const portals = [];
  const cyc = (a, b) => { const d = Math.abs(a - b) % n; return Math.min(d, n - d); };
  roads.forEach((r, ri) => {
    if (r.kind === 'bridge') return;
    for (const h of railHits(r.points, loop, railSegments)) {
      const rl = Math.hypot(...h.rail), t = [h.rail[0] / rl, h.rail[1] / rl];
      const sin = Math.sqrt(Math.max(0, 1 - (h.dir[0] * t[0] + h.dir[1] * t[1]) ** 2)), angle = (Math.asin(Math.min(1, sin)) * 180) / Math.PI;
      let sample = 0, best = Infinity;
      samples.forEach((s, i) => { const d = Math.hypot(s.x - h.p[0], s.z - h.p[1]); if (d < best) { best = d; sample = i; } });
      // 개구부: 예약대 안 차도 칸 중 교차점에서 도로 방향으로 reach 안 · 도로 줄: 그 앞뒤 2칸까지의 차도 칸
      const reach = (2 + 1.5 + r.halfWidth) / Math.max(sin, 0.5) + 1.5;
      const along = (k) => Math.abs((cx(k) - h.p[0]) * h.dir[0] + (cz(k) - h.p[1]) * h.dir[1]);
      const line = raster[ri].filter((k) => along(k) <= reach + 2);
      // 교차점 근처 예약대 칸에서 시작해, 차도가 예약대 안에서 이어지는 칸 전부 (굽은 도로·교차 근처에서 나뉜 같은 도로 조각)
      const inRes = new Set(resTiles), opening = line.filter((k) => reserve[k] && along(k) <= reach);
      for (const k of opening) inRes.delete(k);
      for (let h = 0; h < opening.length; h++) for (const d of [1, -1, NX, -NX]) { const q = opening[h] + d; if (inRes.has(q)) { inRes.delete(q); opening.push(q); } }
      for (const k of opening) if (!line.includes(k)) line.push(k);
      const badGround = opening.filter((k) => (m.tile[k] === T.WATER && (m.wk[k] !== WK.STREAM || guard[k])) || (m.tile[k] === T.BRIDGE && m.bkind[k] === 1) || m.zone[k] === ZN.LANDMARK || m.express[k] !== EX.NONE);
      if (badGround.length) throw new RoadPaintError(`${r.name} 철도 교차 (${h.p[0].toFixed(1)}, ${h.p[1].toFixed(1)}) 개구부에 땅이 아닌 칸 ${badGround.length}개 (${badGround.slice(0, 4).map((k) => `${cx(k)},${cz(k)} t${m.tile[k]} w${m.wk[k]} z${m.zone[k]} e${m.express[k]}`).join(" ")})`);
      const P = portalPlateau(samples, sample, h.p, h.dir, r.halfWidth), st = stationClash(n, stationSamples, sample, P);
      if (st !== undefined) throw new RoadPaintError(`${r.name} 철도 교차 (${h.p[0].toFixed(1)}, ${h.p[1].toFixed(1)}) 고가 비탈이 역 승강장에 걸림 (평탄부 ${P})`);
      const tile = (Math.floor(h.p[1] + HZ)) * NX + Math.floor(h.p[0] + HX);
      for (const k of opening) portalMask[k] = 1;
      portals.push({ sample, tile, x: h.p[0], z: h.p[1], line, opening, angleDeg: +angle.toFixed(1), plateau: P, demand: 0, road: ri, edge: { id: ri } });
    }
  });
  // 같은 교차를 조각 이음매에서 두 번 잡은 것은 하나로 (같은 샘플 근처)
  portals.sort((a, b) => a.sample - b.sample);
  for (let i = portals.length - 1; i > 0; i--) if (cyc(portals[i].sample, portals[i - 1].sample) <= 4) { portals[i - 1].line = [...new Set([...portals[i - 1].line, ...portals[i].line])]; portals.splice(i, 1); }

  // ---------- 2) 차도 칸 ----------
  let blocked = 0;
  roads.forEach((r, ri) => {
    const cls = r.lanes >= 4 || r.kind === 'arterial' || r.kind === 'expressway' ? RC.ARTERIAL : RC.LOCAL; // 큰길은 2차선 폭이어도 큰길 (레이스 코스 · 차선 폭은 모두 2차선으로 통일)
    for (const k of raster[ri]) {
      // 강변북로·올림픽대로(riverside)는 옛 강변 전용 띠 위에 깔리는 길 → 그 띠 칸 · 띠에 붙은 공원 가장자리 칸에도 칠함 (랜드마크 부지는 안 됨)
      const riverOk = r.riverside && (m.express[k] === EX.ROAD || m.zone[k] === ZN.PARK) && m.zone[k] !== ZN.LANDMARK && m.tile[k] !== T.WATER && (!reserve[k] || portalMask[k] === 1);
      const viaOk = r.kind === 'bridge' && !!m.viaduct?.[k]; // 한강공원 위 고가 진입로 (밑은 공원 땅 · 위 상판이 차도)
      if (!paveOk(k) && !riverOk && !viaOk) { blocked++; continue; }
      if (roadClass[k] < cls) roadClass[k] = cls;
    }
  });

  // ---------- 3) 출입구·역 출구가 차도에 닿는지 (가장 가까운 차도 칸) ----------
  const targets = [];
  const nearestRoad = (x, z, maxR = 6) => {
    const bx = Math.floor(x + HX), bz = Math.floor(z + HZ);
    let best = -1, bd = Infinity;
    for (let dz = -maxR; dz <= maxR; dz++) for (let dx = -maxR; dx <= maxR; dx++) {
      const X = bx + dx, Z = bz + dz;
      if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue;
      const k = Z * NX + X, d = Math.hypot(cx(k) - x, cz(k) - z);
      if (roadClass[k] && d < bd) { bd = d; best = k; }
    }
    return [best, bd];
  };
  for (const d of m.doors || []) { const [k, dist] = nearestRoad(d.x, d.z); targets.push({ type: 'door', name: d.id, x: d.x, z: d.z, k, dist: +dist.toFixed(2) }); }
  // 역(2호선 정류장)은 차도 진입로 없이 걸어서 → 출구에서 STATION_ROAD_R 칸 안 차도까지 (tests/roadPlan 과 같은 한도 · 출입구는 6칸)
  //  시청역: 남산 · 광화문 둘레에 차도가 없어(2026-10-29 지도 정리) 가장 가까운 차도가 남쪽 강변북로 26칸
  for (const s of rail.stations) { const [k, dist] = nearestRoad(s.exitX, s.exitZ, STATION_ROAD_R); targets.push({ type: 'station', name: s.id, x: s.exitX, z: s.exitZ, k, dist: +dist.toFixed(2) }); }

  const edges = roads.map((r, ri) => ({ id: ri, kind: r.kind, name: r.name, from: r.from, to: r.to, class: r.lanes >= 4 || r.kind === 'arterial' || r.kind === 'expressway' ? RC.ARTERIAL : RC.LOCAL, tiles: Int32Array.from(raster[ri].filter((k) => roadClass[k])), real: !!r.real }));
  const connectors = roads.filter((r) => r.kind === 'connector').map((r) => { let L = 0; for (let i = 1; i < r.points.length; i++) L += Math.hypot(r.points[i][0] - r.points[i - 1][0], r.points[i][1] - r.points[i - 1][1]); return L; });
  const metrics = {
    roadCount: roads.length, portalCount: portals.length, blockedTiles: blocked,
    unreachedTargets: targets.filter((t) => t.k < 0).length, maxTargetGap: Math.max(...targets.map((t) => (t.k < 0 ? Infinity : t.dist))),
    maxConnector: +Math.max(0, ...connectors).toFixed(1),
    phaseMs: +(performance.now() - t0).toFixed(1),
  };
  return { roadClass, portalMask, portals, edges, targets, metrics };
}
