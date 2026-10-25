// ============================================================
//  서울창포원 정원 (순수 데이터 — three 없이, node --test 로 검사)
//  - 부지(landmarks changpowon · 11×9칸)는 그대로 · 도로를 깐 뒤 남서쪽 빈 잔디까지 정원으로 넓힘 (paintChangpowon)
//    부지를 키우면 교통 계획(도로·역 출구)이 운전면허시험장 둘레까지 바뀌어서, 칸 구역만 나중에 바꿈 (강남 도심과 같은 방식)
//  - 가운데 큰 연못 (물결 진 타원 · 칸 대신 곡선 물가: terrainSurface.visibleTerrain) + 연못을 남북으로 가로지르는 나무 아치 다리
//  - 모양(돌 테두리·징검돌·바위·울타리·벤치·창포꽃·수국·코스모스…)은 changpowonScene.js
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX } from './mapConst.js';

export const GARDEN = Object.freeze({ x0: 36, x1: 68.5, z0: -145.5, z1: -126.5 }); // 정원 칸 범위 (섬 좌표 · 땅·빈 잔디 칸만) · 서쪽 물가와 운전면허시험장 북쪽 앞까지
export const GARDEN_CORE = Object.freeze({ x0: 50, z1: -130.2 }); // 연못 둘레 안쪽 정원 (그 바깥 서쪽·남쪽은 꽃이 듬성한 들판 + 나무)
export const POND = Object.freeze({ x: 58.5, z: -134.8, rx: 5.3, rz: 3.15 });         // 연못 가운데·반지름 (물결: pondEdge)
export const ARCH = Object.freeze({ x: 58.6, z0: -138.9, z1: -130.8, hw: 0.62, h: 0.85 }); // 아치 다리: 남북 · 반폭 · 가운데 높이
const ROAD_CLEAR = 1;   // 차도 칸에서 이만큼은 정원으로 안 칠함

// 연못 물가 반지름 배율 (각도 a): 둥근 꽃잎처럼 살짝 물결
export const pondEdge = (a) => 1 + 0.07 * Math.sin(3 * a + 0.6) + 0.05 * Math.sin(5 * a + 2.1);
// 연못 안쪽 정도 (1 이하면 물)
export function pondD(x, z) {
  const dx = (x - POND.x) / POND.rx, dz = (z - POND.z) / POND.rz;
  return Math.hypot(dx, dz) / pondEdge(Math.atan2(dz, dx));
}
export const inGardenRect = (x, z) => x >= GARDEN.x0 && x < GARDEN.x1 && z >= GARDEN.z0 && z < GARDEN.z1;

// 아치 다리 위면 상판 높이, 아니면 null (걷는 높이 · world.groundY 가 씀)
export function archY(x, z) {
  if (Math.abs(x - ARCH.x) > ARCH.hw || z < ARCH.z0 || z > ARCH.z1) return null;
  const t = (z - ARCH.z0) / (ARCH.z1 - ARCH.z0);
  return 0.06 + ARCH.h * Math.sin(Math.PI * t);
}

// 정원 안 연못 물인지 (땅 그림·걷기 판정: terrainSurface) · 정원 칸이 아닌 곳은 null
export function changpowonWaterAt(map, x, z) {
  if (!map.changpo || !inGardenRect(x, z)) return null;
  const [tx, tz] = map.t(x, z);
  if (!map.inb(tx, tz) || !map.changpo[map.i(tx, tz)]) return null;
  return pondD(x, z) <= 1;
}

// 도로를 깐 지도에서 정원 칸 표시 (map.changpo) · 빈 잔디는 랜드마크 구역으로 (나무·길가 소품이 안 들어옴) · 연못 칸은 물
//  L: 창포원 부지 (LANDMARKS · 부지 칸은 그대로 정원)
export function paintChangpowon(map, L) {
  const site = L && { x0: L.x - L.hw, x1: L.x + L.hw, z0: L.z - L.hd, z1: L.z + L.hd };
  const out = new Uint8Array(NX * NZ);
  const nearRoad = (tx, tz) => {
    for (let dz = -ROAD_CLEAR; dz <= ROAD_CLEAR; dz++) for (let dx = -ROAD_CLEAR; dx <= ROAD_CLEAR; dx++) {
      if (!map.inb(tx + dx, tz + dz)) return true;
      const k = map.i(tx + dx, tz + dz); if (map.roadClass?.[k] || map.express[k] !== EX.NONE || map.tile[k] === T.ROAD || map.tile[k] === T.BRIDGE) return true;
    }
    return false;
  };
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (!inGardenRect(x, z)) continue;
    const k = map.i(tx, tz), own = site && x > site.x0 && x < site.x1 && z > site.z0 && z < site.z1;
    if (own) { if (map.tile[k] !== T.WATER) out[k] = 1; continue; }
    if (map.gu[k] < 0 || map.zone[k] !== ZN.NONE || map.tile[k] === T.WATER || map.tile[k] === T.SAND || nearRoad(tx, tz)) continue;
    out[k] = 1; map.zone[k] = ZN.LANDMARK;
    if (map.tile[k] !== T.GRASS) map.tile[k] = T.GRASS;
  }
  for (let k = 0; k < NX * NZ; k++) if (out[k]) { const x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ; if (pondD(x, z) <= 1) map.tile[k] = T.WATER; }
  map.changpo = out;
  return out;
}
