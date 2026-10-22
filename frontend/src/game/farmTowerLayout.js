// 농장 빌딩 한 층 배치 (순수 데이터 — DOM/three 없이 동작)
//  방 크기는 다른 실내와 같은 HOME_HALF(9.2 × 7.2). 텃밭 4개를 2 × 2 로 깔고, 오른쪽 벽은 엘리베이터 · 앞쪽은 통로 · 1층 발판.
//  텃밭 번호 ↔ 층 · 자리는 서버와 같은 식 (CropCatalog.FarmRules.floorOf · indexOnFloor, shared/crops.json farm.lotsPerFloor)
import { FARM_RULES } from '../data/catalog.js';

export const LOTS_PER_FLOOR = FARM_RULES.lotsPerFloor;
export const LOT_CELL_COLS = 4, LOT_CELL_ROWS = 3;      // 텃밭 하나 최대 12칸
export const LOT_CELL_W = 0.8, LOT_CELL_D = 0.7;
export const LOT_W = LOT_CELL_COLS * LOT_CELL_W, LOT_D = LOT_CELL_ROWS * LOT_CELL_D;

// 자리 1 ~ 4: 뒷줄 왼쪽 · 뒷줄 오른쪽 · 앞줄 왼쪽 · 앞줄 오른쪽 (가운데 = 텃밭 가운데)
const LOT_XS = [-2.35, 1.15], LOT_ZS = [-2.0, 0.85];
export const LOT_SITES = Object.freeze(Array.from({ length: 4 }, (_, i) => Object.freeze({ index: i + 1, x: LOT_XS[i % 2], z: LOT_ZS[Math.floor(i / 2)] })));

export const floorOf = (lotNo) => Math.floor((lotNo - 1) / LOTS_PER_FLOOR) + 1;
export const indexOnFloor = (lotNo) => ((lotNo - 1) % LOTS_PER_FLOOR) + 1;

/** 자리(1 ~ 4)의 slot 번 칸 가운데 (방 좌표). 0번 줄이 앞(+z, 카메라 쪽)이라 기본 4칸이 통로에서 바로 닿는다. 모르면 null */
export function lotCell(index, slot) {
  const site = LOT_SITES[index - 1];
  if (!site || !(slot >= 0 && slot < LOT_CELL_COLS * LOT_CELL_ROWS)) return null;
  const col = slot % LOT_CELL_COLS, row = Math.floor(slot / LOT_CELL_COLS);
  return { x: site.x - LOT_W / 2 + LOT_CELL_W * (col + 0.5), z: site.z + LOT_D / 2 - LOT_CELL_D * (row + 0.5), w: LOT_CELL_W, d: LOT_CELL_D };
}

/**
 * 엘리베이터 버튼판 층 목록 (위층이 위). myLots: 내 텃밭 번호들 → 그 층에 "내 텃밭" 표시
 *  floors 는 서버 /me/farm-lots 의 층 수 (텃밭이 다 차면 늘어남)
 */
export function towerElevatorFloors(floors, myLots = []) {
  const mine = new Set(myLots.map(floorOf));
  const out = [];
  for (let f = Math.max(1, floors); f >= 1; f--) out.push({ floor: f, note: mine.has(f) ? '🌱 내 텃밭' : f === 1 ? '입구' : '' });
  return out;
}
