// ============================================================
//  서울식물원 정원 (순수 데이터 — three 없이, node --test 로 검사)
//  - 온실 부지(landmarks botanic)는 그대로 · 도로를 깐 뒤 둘레 넓은 빈 잔디를 식물원 정원 칸으로 (paintBotanicPark · map.botanic)
//    부지를 키우면 교통 계획이 바뀔 수 있어 칸 구역만 나중에 바꿈 (창포원 정원과 같은 방식)
//  - 조감도처럼 구역마다 다른 풍경: 호수원(수련 연못) · 습지원(구불구불한 물길 + 나무 데크) · 주제정원(기하학 꽃밭)
//    튤립 개울 · 정자 · 단풍·은행·초록 나무 숲 · 구역을 잇는 베이지 산책로 — 모양은 botanicParkScene.js
//  - 물(연못·물길)은 칸 계단 대신 곡선 물가 (terrainSurface.visibleTerrain → botanicWaterAt)
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX } from './mapConst.js';

export const BOTANIC = Object.freeze({ x0: -153, x1: -119.5, z0: -3, z1: 31.5 }); // 정원 칸 범위 (섬 좌표)
export const LAKE = Object.freeze({ x: -144.5, z: 9, rx: 4.6, rz: 3.0 });          // 호수원 연못
export const WETLAND = Object.freeze([[-149, 1.5], [-145, 3.2], [-140.5, 2.2], [-136, 3.6], [-131.5, 2.6], [-127.5, 5.2]]); // 습지원 물길 (서 → 동)
export const WET_HW = 0.75;                                                          // 물길 반폭
export const BROOK = Object.freeze([[-142, 29.5], [-139, 27.6], [-135.5, 28.4], [-132, 26.4]]); // 튤립 정원 실개울
export const BROOK_HW = 0.42;
const ROAD_CLEAR = 1;

const lakeEdge = (a) => 1 + 0.08 * Math.sin(3 * a + 1.1) + 0.05 * Math.sin(5 * a + 0.3);
export function lakeD(x, z) { const dx = (x - LAKE.x) / LAKE.rx, dz = (z - LAKE.z) / LAKE.rz; return Math.hypot(dx, dz) / lakeEdge(Math.atan2(dz, dx)); }
// 꺾은선(pts)까지 거리
export function lineD(pts, x, z) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    best = Math.min(best, Math.hypot(x - ax - dx * u, z - az - dz * u));
  }
  return best;
}
// 물길 폭은 사인으로 살짝 굵어졌다 가늘어짐 (습지 웅덩이 느낌)
const wetHW = (x) => WET_HW * (1 + 0.45 * Math.max(0, Math.sin(x * 0.55)));
export const isBotanicWater = (x, z) => lakeD(x, z) <= 1 || lineD(WETLAND, x, z) <= wetHW(x) || lineD(BROOK, x, z) <= BROOK_HW;
export const inBotanicRect = (x, z) => x >= BOTANIC.x0 && x < BOTANIC.x1 && z >= BOTANIC.z0 && z < BOTANIC.z1;

// 정원 안 물인지 (땅 그림·걷기 판정) · 정원 칸이 아니면 null
export function botanicWaterAt(map, x, z) {
  if (!map.botanic || !inBotanicRect(x, z)) return null;
  const [tx, tz] = map.t(x, z);
  if (!map.inb(tx, tz) || !map.botanic[map.i(tx, tz)]) return null;
  return isBotanicWater(x, z);
}

// 도로를 깐 지도에서 정원 칸 표시 (map.botanic) · 빈 잔디는 랜드마크 구역으로 (나무·길가 소품이 안 들어옴) · 물 칸은 물
//  L: 온실 부지 (부지 칸도 정원 · 물은 안 만듦)
export function paintBotanicPark(map, L) {
  const out = new Uint8Array(NX * NZ);
  const site = L && { x0: L.x - L.hw, x1: L.x + L.hw, z0: L.z - L.hd, z1: L.z + L.hd };
  const nearRoad = (tx, tz) => {
    for (let dz = -ROAD_CLEAR; dz <= ROAD_CLEAR; dz++) for (let dx = -ROAD_CLEAR; dx <= ROAD_CLEAR; dx++) {
      if (!map.inb(tx + dx, tz + dz)) return true;
      const k = map.i(tx + dx, tz + dz); if (map.roadClass?.[k] || map.express[k] !== EX.NONE || map.tile[k] === T.ROAD || map.tile[k] === T.BRIDGE) return true;
    }
    return false;
  };
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (!inBotanicRect(x, z)) continue;
    const k = map.i(tx, tz);
    if (site && x > site.x0 && x < site.x1 && z > site.z0 && z < site.z1) { out[k] = 2; continue; } // 온실 부지
    if (map.gu[k] < 0 || map.zone[k] !== ZN.NONE || map.tile[k] !== T.GRASS || nearRoad(tx, tz)) continue;
    out[k] = 1; map.zone[k] = ZN.LANDMARK;
    if (isBotanicWater(x, z)) map.tile[k] = T.WATER;
  }
  map.botanic = out;
  return out;
}
