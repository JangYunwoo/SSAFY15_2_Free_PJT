// 농장섬: 동글서울 동쪽 외해 남동쪽의 농사 전용 섬 (순수 데이터 — DOM/three 없이 동작)
//  강원 아일랜드와 같은 방식으로 외해(WK.OUT) 위에 칠한다. 강동 선착장에서 수상택시로 북쪽 선착장에 닿는다.
//  설계: docs/designs/farming-mvp.md (O2 해결: 농장섬)
import { NX, HX, HZ, T, WK, ZN, W, RIVER_D } from './mapConst.js';

// 중심 (255, 60), 반경 30 × 27 — 강원 아일랜드(255, −93) 남쪽, 지도 동쪽 끝까지 6칸 이상 바다를 남김
export const FARM_ISLAND = Object.freeze({ x: W(170), z: W(24) + RIVER_D, rx: W(20), rz: W(18) });
// 거래되는 부동산은 섬 한 개. 아래 8개 밭은 월드상의 경작 구역일 뿐 개별 매물이 아니다.
export const FARM_ISLAND_PARCEL_CODE = 'FARMISLAND';

export function onFarmIsland(x, z) {
  const { x: cx, z: cz, rx, rz } = FARM_ISLAND;
  return ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 <= 1;
}

// 배가 다니는 농장섬 바다: 동글서울 동쪽 해안(강원 항로와 같은 x ≥ W(75))부터 섬 둘레 SEA_MARGIN 칸까지.
//  서울 해안에서 섬으로 곧장 건너갈 수 있고, 북쪽 끝이 강원 항로(z ≤ W(15)+RIVER_D)와 겹쳐 이어진다.
const SEA_MARGIN = 12;
export function isFarmSeaTile(m, k) {
  if (m.wk[k] !== WK.OUT) return false;
  const x = k % NX - HX, z = Math.floor(k / NX) - HZ;
  const { x: cx, z: cz, rx, rz } = FARM_ISLAND;
  return x >= W(75) && x <= cx + rx + SEA_MARGIN && z >= cz - rz - SEA_MARGIN && z <= cz + rz + SEA_MARGIN;
}

// 선착장: 북쪽 해안 가운데에서 바다(−z) 쪽으로
export const FARM_PIER = Object.freeze({
  id: 'farm', name: '농장섬', x: FARM_ISLAND.x,
  shore: FARM_ISLAND.z - FARM_ISLAND.rz + 0.5, dir: -1,
  mooredAt: [FARM_ISLAND.x + 1.35, FARM_ISLAND.z - FARM_ISLAND.rz - 0.9],
});

// 마을 광장 (농부 집 · 작물 직판장 자리) — 섬 중심에서 북쪽
export const FARM_PLAZA = Object.freeze({ x0: FARM_ISLAND.x - 7, x1: FARM_ISLAND.x + 7, z0: FARM_ISLAND.z - 14, z1: FARM_ISLAND.z - 6 });

// 농장 빌딩 (수직 농장): 텃밭은 빌딩 안 층마다 있다 (farmTowerLayout.js · farmTowerInterior.js).
//  섬 가운데 남쪽, 정면(출입구)이 광장 · 선착장 쪽(−z). 둘레 마당은 나무가 나지 않는 광장 바닥.
export const FARM_TOWER = Object.freeze({ x: FARM_ISLAND.x, z: FARM_ISLAND.z + 6, w: 12, d: 9, floorHeight: 2.6 });
export const FARM_TOWER_YARD = Object.freeze({
  x0: FARM_TOWER.x - FARM_TOWER.w / 2 - 2, x1: FARM_TOWER.x + FARM_TOWER.w / 2 + 2,
  z0: FARM_TOWER.z - FARM_TOWER.d / 2 - 2.5, z1: FARM_TOWER.z + FARM_TOWER.d / 2 + 1.5,
});
// 출입구 E 자리(정면 벽 바로 앞)와 나왔을 때 서는 자리
export const FARM_TOWER_DOOR = Object.freeze({ x: FARM_TOWER.x, z: FARM_TOWER.z - FARM_TOWER.d / 2 - 0.6, retZ: FARM_TOWER.z - FARM_TOWER.d / 2 - 1.6 });
// 첫 튜토리얼 '농장섬' 장면 (firstTutorial.js shot_farm): 작물을 늘어놓는 밭 가운데 · 카메라가 서는 자리
//  밭 · 카메라 · 그 사이는 나무를 심지 않음 (farmIslandScene.js → world.viewClear)
export const FARM_SHOW_FIELD = Object.freeze({ x: FARM_TOWER_DOOR.x + 6.5, z: FARM_TOWER_DOOR.z - 3.5 });
export const FARM_SHOW_CAMERA = Object.freeze({ x: FARM_SHOW_FIELD.x + 3.2, z: FARM_SHOW_FIELD.z - 3.4 });

// 농장 상점 (분양 · 넓히기 · 씨앗 · 작물 팔기): 광장 서쪽, 정면(출입구)이 광장 쪽(+x)
export const FARM_SHOP = Object.freeze({ x: FARM_PLAZA.x0 - 6, z: (FARM_PLAZA.z0 + FARM_PLAZA.z1) / 2, w: 6, d: 5, h: 3 });
export const FARM_SHOP_YARD = Object.freeze({ x0: FARM_SHOP.x - FARM_SHOP.w / 2 - 1.5, x1: FARM_PLAZA.x0, z0: FARM_SHOP.z - FARM_SHOP.d / 2 - 1.5, z1: FARM_SHOP.z + FARM_SHOP.d / 2 + 1.5 });
export const FARM_SHOP_DOOR = Object.freeze({ x: FARM_SHOP.x + FARM_SHOP.w / 2 + 0.7, z: FARM_SHOP.z, retX: FARM_SHOP.x + FARM_SHOP.w / 2 + 1.9 });

const inRect = (r, x, z) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;
// 길: 선착장 → 광장 → 빌딩 마당
const PATHS = [
  { x0: FARM_ISLAND.x - 1.5, x1: FARM_ISLAND.x + 1.5, z0: FARM_ISLAND.z - FARM_ISLAND.rz, z1: FARM_TOWER_YARD.z0 },
];

export function farmIslandTile(x, z) {
  const { x: cx, z: cz, rx, rz } = FARM_ISLAND;
  if (inRect(FARM_PLAZA, x, z)) return { tile: T.PLAZA, zone: ZN.LANDMARK };
  if (inRect(FARM_TOWER_YARD, x, z) || inRect(FARM_SHOP_YARD, x, z)) return { tile: T.PLAZA, zone: ZN.LANDMARK };
  if (PATHS.some((r) => inRect(r, x, z))) return { tile: T.PATH, zone: ZN.NONE };
  return { tile: Math.hypot((x - cx) / rx, (z - cz) / rz) > 0.85 ? T.SAND : T.GRASS, zone: ZN.NONE };
}

// SeoulMap 위에 섬을 칠한다. 외해 칸만 바꾸므로 서울 본토와 강원 아일랜드는 그대로다.
export function paintFarmIsland(m) {
  const { x, z, rx, rz } = FARM_ISLAND;
  m.each(x - rx - 1, x + rx + 1, z - rz - 1, z + rz + 1, (k, cx, cz) => {
    if (!onFarmIsland(cx, cz) || m.tile[k] !== T.WATER || m.wk[k] !== WK.OUT) return;
    const { tile, zone } = farmIslandTile(cx, cz);
    m.tile[k] = tile;
    m.zone[k] = zone;
    m.wk[k] = WK.NONE;
    m.gu[k] = -1;
  });
  // 광장 · 상점 · 빌딩 마당은 칸은 광장(나무 안 남) 그대로 두고 그림만 흙 마당 (world.buildGround groundOverrides · 회색 보도블록이 아스팔트처럼 보였음)
  (m.groundOverrides ||= []).push({ x0: x - rx - 1, x1: x + rx + 1, z0: z - rz - 1, z1: z + rz + 1, kind: farmGroundKind });
}

// 농장섬 바닥 그림 종류: 보도블록(plaza) → 흙(path) · 섬 밖은 그대로
export function farmGroundKind(x, z, orig) {
  return orig === 'plaza' && onFarmIsland(x, z) ? 'path' : orig;
}

// 농부 보리: 광장 북쪽(선착장에서 오는 길 옆), 선착장 쪽(−z)을 바라봄
export const FARMER_SPOT = Object.freeze({ x: FARM_ISLAND.x + 3, z: FARM_PLAZA.z0 + 2, face: Math.PI });
