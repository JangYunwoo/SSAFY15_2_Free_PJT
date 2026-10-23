// 농장 빌딩 한 층 = 야외 테라스 배치 (순수 데이터 — DOM/three 없이 동작)
//  실내 장면 단위(주민 키 1.7)는 섬의 두 배라, 칸 크기는 섬 바깥 텃밭과 비슷하게 보이도록 잡았다.
//  텃밭 16개 = 4열 × 4줄, 사이사이 흙길. 북쪽 가운데 엘리베이터 · 1층만 남쪽 가운데 출입구.
//  텃밭 번호 ↔ 층 · 자리는 서버와 같은 식 (CropCatalog.FarmRules.floorOf · indexOnFloor, shared/crops.json farm.lotsPerFloor)
import { FARM_RULES } from '../data/catalog.js';

export const LOTS_PER_FLOOR = FARM_RULES.lotsPerFloor;
export const LOT_COLS = 4, LOT_ROWS = 4;
export const LOT_CELL_COLS = 4, LOT_CELL_ROWS = 3;      // 텃밭 하나 최대 12칸
export const LOT_CELL_W = 1.5, LOT_CELL_D = 1.3;
export const LOT_W = LOT_CELL_COLS * LOT_CELL_W, LOT_D = LOT_CELL_ROWS * LOT_CELL_D;
export const LOT_GAP = 2.0;                             // 텃밭 사이 흙길 폭

const pitchX = LOT_W + LOT_GAP, pitchZ = LOT_D + LOT_GAP;
// 자리 1 ~ 16: 엘리베이터 쪽(북, −z) 줄부터, 줄 안에서는 서 → 동
export const LOT_SITES = Object.freeze(Array.from({ length: LOT_COLS * LOT_ROWS }, (_, i) => {
  const c = i % LOT_COLS, r = Math.floor(i / LOT_COLS);
  return Object.freeze({ index: i + 1, x: (c - (LOT_COLS - 1) / 2) * pitchX, z: (r - (LOT_ROWS - 1) / 2) * pitchZ + 1 });
}));

const fieldHalfX = (LOT_COLS * pitchX + LOT_GAP) / 2;
const fieldZ0 = LOT_SITES[0].z - LOT_D / 2 - LOT_GAP, fieldZ1 = LOT_SITES.at(-1).z + LOT_D / 2 + LOT_GAP;
/** 걸을 수 있는 테라스 (밭 + 흙길 + 둘레 잔디 한 줄). 그 밖은 울타리 · 난간 */
export const TERRACE = Object.freeze({ x0: -fieldHalfX - 1.5, x1: fieldHalfX + 1.5, z0: fieldZ0 - 4.5, z1: fieldZ1 + 1.5 });
/** 엘리베이터 건물(북쪽 가운데) — 충돌 상자 · 문 앞 E 자리 */
export const ELEVATOR = Object.freeze({ x0: -2.6, x1: 2.6, z0: TERRACE.z0 - 0.5, z1: TERRACE.z0 + 2.4, spot: { x: 0, z: TERRACE.z0 + 3.3 } });
/** 1층 출입구(남쪽 가운데) E 자리 · 밖에서 들어오면 서는 자리 */
export const EXIT_GATE = Object.freeze({ x: 0, z: TERRACE.z1 - 0.6, spawn: { x: 0, z: TERRACE.z1 - 2 } });

export const floorOf = (lotNo) => Math.floor((lotNo - 1) / LOTS_PER_FLOOR) + 1;
export const indexOnFloor = (lotNo) => ((lotNo - 1) % LOTS_PER_FLOOR) + 1;

/** 자리(1 ~ 16)의 slot 번 칸 가운데 (장면 좌표). 0번 줄이 남(+z, 카메라 쪽)이라 기본 4칸이 길에서 바로 닿는다. 모르면 null */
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
