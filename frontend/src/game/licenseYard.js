// ============================================================
//  도봉운전면허시험장 연습 코스 마당: 시험장 부지(14×10칸) 서쪽·남서쪽 빈 잔디를 기능시험 코스로 넓힘
//  - 칸: 도로를 깐 뒤 빈 잔디 → 랜드마크 구역 + 회색 포장 바닥 (map.licenseYard · map.downtown) — 도로망·그랜드 투어 출발은 그대로
//  - 모양(licenseYardScene.js): 바깥 순환 코스(아스팔트 · 흰 가장자리 선 · 가운데 점선) · S자 코스 · 직각 코스 · T자 주차 칸 · 라바콘 · 신호등 · 안내판
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX } from './mapConst.js';

export const YARD = Object.freeze({ x0: 33, x1: 52.5, z0: -124.5, z1: -99 }); // 마당 범위 (섬 좌표)
const ROAD_CLEAR = 1;

export function paintLicenseYard(map) {
  const out = new Uint8Array(NX * NZ);
  if (!map.downtown) map.downtown = new Uint8Array(NX * NZ);
  const nearRoad = (tx, tz) => {
    for (let dz = -ROAD_CLEAR; dz <= ROAD_CLEAR; dz++) for (let dx = -ROAD_CLEAR; dx <= ROAD_CLEAR; dx++) {
      if (!map.inb(tx + dx, tz + dz)) return true;
      const k = map.i(tx + dx, tz + dz); if (map.roadClass?.[k] || map.express[k] !== EX.NONE || map.tile[k] === T.ROAD || map.tile[k] === T.BRIDGE) return true;
    }
    return false;
  };
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (x < YARD.x0 || x >= YARD.x1 || z < YARD.z0 || z >= YARD.z1) continue;
    const k = map.i(tx, tz);
    if (map.gu[k] < 0 || map.zone[k] !== ZN.NONE || map.tile[k] !== T.GRASS || map.railReserve?.[k] || nearRoad(tx, tz) || map.changpo?.[k]) continue;
    out[k] = 1; map.zone[k] = ZN.LANDMARK; map.tile[k] = T.PLAZA; map.downtown[k] = 1;
  }
  map.licenseYard = out;
  return out;
}
