// ============================================================
//  가산디지털단지 산업단지: G밸리 탑 셋(landmarks gasan) 둘레를 오피스·지식산업센터·공장으로 빽빽하게
//  - 바닥: 단지 안 빈 잔디 칸을 포장 칸(T.PLAZA)으로 · 그림은 강남 도심과 같은 회색 바닥 (map.downtown 에 같이 표시)
//  - 건물: 포장 칸 위 GRID 칸 격자마다 한 채 (차도·선로·물·랜드마크에서 띄움 · 종류·크기·색은 자리마다 고정)
//  - paintIndustrial 은 도로를 깐 뒤(seoulMap) · 칸만 바꿔서 도로망(roads.json)은 그대로 · 모양은 gasanIndustrialScene.js
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX } from './mapConst.js';
import { stripNear, lotOnStrip } from './railStrip.js';

// 안양천 동쪽 · 남부순환로 위아래 · 1호선 양옆 빈 땅 (섬 좌표 [x0, x1, z0, z1])
export const INDUSTRIAL_RECTS = Object.freeze([
  Object.freeze([-84, -58, 99, 132]),
]);
const GRID = 2.6;      // 건물 자리 간격 (칸) · 강남 도심(3칸)보다 촘촘
const ROAD_GAP = 1;    // 차도 칸에서 이만큼(칸) 떨어진 곳에만 건물
const RAIL_GAP = 1;    // 선로 칸 둘레 이만큼은 건물 자리(map.industrial)에서 뺌 · 바닥은 포장으로 채우고 녹지 띠는 선로 곡선을 따라 따로 (railStrip.js)

export const inIndustrialRect = (x, z) => INDUSTRIAL_RECTS.some(([x0, x1, z0, z1]) => x >= x0 && x < x1 && z >= z0 && z < z1);

// 도로를 깐 지도에서 단지 안 빈 잔디 칸 → 포장 칸 (map.industrial · map.downtown 에도 표시해 회색 바닥으로 그림)
export function paintIndustrial(map) {
  const ind = new Uint8Array(NX * NZ), rail = new Uint8Array(NX * NZ);
  for (const k of map.transport?.railTiles || []) {
    const tx = k % NX, tz = (k / NX) | 0;
    for (let dz = -RAIL_GAP; dz <= RAIL_GAP; dz++) for (let dx = -RAIL_GAP; dx <= RAIL_GAP; dx++) if (map.inb(tx + dx, tz + dz)) rail[map.i(tx + dx, tz + dz)] = 1;
  }
  if (!map.downtown) map.downtown = new Uint8Array(NX * NZ);
  for (let k = 0; k < NX * NZ; k++) {
    const x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ;
    if (!inIndustrialRect(x, z) || map.gu[k] < 0) continue;
    if ((map.tile[k] === T.ROAD || map.roadClass?.[k]) && map.express[k] === EX.NONE) { map.downtown[k] = 1; continue; } // 차도 칸 밑도 바닥 그림만 포장 (곡선 차도 가장자리에 잔디 얼룩이 안 남게)
    if (map.tile[k] !== T.GRASS || map.zone[k] !== ZN.NONE || map.roadClass?.[k] || map.express[k] !== EX.NONE || map.railReserve?.[k]) continue;
    if (rail[k]) { map.downtown[k] = 1; continue; } // 바닥 그림만 (칸은 잔디 그대로)
    ind[k] = 1; map.downtown[k] = 1;
    map.tile[k] = T.PLAZA;
  }
  map.industrial = ind;
  return ind;
}

const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

// 건물 자리: 격자 가운데 · 둘레까지 다 단지 바닥 · 차도에서 ROAD_GAP 칸 떨어짐
//  kind: office(유리 띠 오피스 · 높음) · center(지식산업센터 · 넓고 중간 높이 · 격자 창) · factory(낮은 공장 · 톱니 지붕 · 굴뚝)
export function industrialLots(map) {
  const ind = map.industrial;
  if (!ind) return [];
  const out = [], r = rnd(20261025), track = stripNear(map.transport?.railSamples || []);
  const at = (x, z) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) ? map.i(tx, tz) : -1; };
  const nearRoad = (x, z, w, d) => {
    for (let dz = -d / 2 - ROAD_GAP; dz <= d / 2 + ROAD_GAP; dz += 0.5) for (let dx = -w / 2 - ROAD_GAP; dx <= w / 2 + ROAD_GAP; dx += 0.5) {
      const k = at(x + dx, z + dz); if (k < 0 || map.roadClass?.[k] || map.express[k] !== EX.NONE) return true;
    }
    return false;
  };
  for (const [x0, x1, z0, z1] of INDUSTRIAL_RECTS) {
    for (let z = z0 + GRID / 2; z < z1; z += GRID) for (let x = x0 + GRID / 2; x < x1; x += GRID) {
      const p = r(), kind = p < 0.34 ? 'office' : p < 0.7 ? 'center' : 'factory';
      const w = kind === 'office' ? 1.4 + r() * 0.5 : 1.8 + r() * 0.5, d = kind === 'office' ? 1.4 + r() * 0.5 : 1.6 + r() * 0.5;
      const h = kind === 'office' ? 3.6 + r() * 3.4 : kind === 'center' ? 2.4 + r() * 1.4 : 1.0 + r() * 0.5;
      const c = r(), cx = x + (r() - 0.5) * 0.2, cz = z + (r() - 0.5) * 0.2, ry = r() < 0.5 ? 0 : Math.PI / 2;
      const [fw, fd] = ry ? [d, w] : [w, d]; // 바닥에서 차지하는 폭
      let ok = true;
      for (let dz = -fd / 2 - 0.3; dz <= fd / 2 + 0.3 && ok; dz += 0.5) for (let dx = -fw / 2 - 0.3; dx <= fw / 2 + 0.3 && ok; dx += 0.5) { const k = at(cx + dx, cz + dz); if (k < 0 || !ind[k]) ok = false; }
      if (!ok || nearRoad(cx, cz, fw, fd) || lotOnStrip(track, cx, cz, fw, fd)) continue;
      out.push({ kind, x: cx, z: cz, w, d, h, c, ry, fw, fd });
    }
  }
  return out;
}
