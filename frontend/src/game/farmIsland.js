// 농장섬: 서울섬 동쪽 외해 남동쪽의 농사 전용 섬 (순수 데이터 — DOM/three 없이 동작)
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

// 배가 다니는 농장섬 바다: 서울섬 동쪽 해안(강원 항로와 같은 x ≥ W(75))부터 섬 둘레 SEA_MARGIN 칸까지.
//  서울 해안에서 섬으로 곧장 건너갈 수 있고, 북쪽 끝이 강원 항로(z ≤ W(15)+RIVER_D)와 겹쳐 이어진다.
const SEA_MARGIN = 12;
export function isFarmSeaTile(m, k) {
  if (m.wk[k] !== WK.OUT) return false;
  const x = k % NX - HX, z = Math.floor(k / NX) - HZ;
  const { x: cx, z: cz, rx, rz } = FARM_ISLAND;
  return x >= W(75) && x <= cx + rx + SEA_MARGIN && z >= cz - rz - SEA_MARGIN && z <= cz + rz + SEA_MARGIN;
}

// 선착장: 북쪽 해안 가운데에서 바다(−z) 쪽으로
export const FARM_PIER = Object.freeze({ id: 'farm', name: '농장섬', x: FARM_ISLAND.x, shore: FARM_ISLAND.z - FARM_ISLAND.rz + 2.5, dir: -1 });

// 마을 광장 (농부 집 · 작물 직판장 자리) — 섬 중심에서 북쪽
export const FARM_PLAZA = Object.freeze({ x0: FARM_ISLAND.x - 7, x1: FARM_ISLAND.x + 7, z0: FARM_ISLAND.z - 14, z1: FARM_ISLAND.z - 6 });

// 밭 필지 8칸 (4열 × 2줄, 한 칸 7 × 5). 부동산 필지 좌표 정본(propertyLots)이 main에 들어오면 그쪽으로 옮긴다.
export const FARM_PLOT_W = 7, FARM_PLOT_D = 5;
export const FARM_PLOT_SITES = Object.freeze([-14, -5, 5, 14].flatMap((dx, col) => [3, 10].map((dz, row) => Object.freeze({
  parcelCode: `FARMISLAND-F0${row * 4 + col + 1}`,
  x: FARM_ISLAND.x + dx, z: FARM_ISLAND.z + dz,
}))).sort((a, b) => a.parcelCode.localeCompare(b.parcelCode)));

const inRect = (r, x, z) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;
const plotRect = (p) => ({ x0: p.x - FARM_PLOT_W / 2, x1: p.x + FARM_PLOT_W / 2, z0: p.z - FARM_PLOT_D / 2, z1: p.z + FARM_PLOT_D / 2 });
const PLOT_RECTS = FARM_PLOT_SITES.map(plotRect);
// 길: 선착장 → 광장 → 밭 사이 세로 길, 두 줄 밭 사이 가로 길
const PATHS = [
  { x0: FARM_ISLAND.x - 1.5, x1: FARM_ISLAND.x + 1.5, z0: FARM_ISLAND.z - FARM_ISLAND.rz, z1: FARM_ISLAND.z + 12.5 },
  { x0: FARM_ISLAND.x - 18.5, x1: FARM_ISLAND.x + 18.5, z0: FARM_ISLAND.z + 5.5, z1: FARM_ISLAND.z + 7.5 },
];

export function farmIslandTile(x, z) {
  const { x: cx, z: cz, rx, rz } = FARM_ISLAND;
  if (inRect(FARM_PLAZA, x, z)) return { tile: T.PLAZA, zone: ZN.LANDMARK };
  if (PLOT_RECTS.some((r) => inRect(r, x, z))) return { tile: T.SOIL, zone: ZN.NONE };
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
}

// 필지 안 칸 배치: 4열 × 3줄(최대 12칸). 0번 줄이 밭 사이 가로 길 쪽이라 기본 4칸이 길에서 바로 닿는다.
export const FARM_CELL_COLS = 4, FARM_CELL_ROWS = 3;
const ROW_PATH_Z = FARM_ISLAND.z + 6.5;
export const FARM_SITE_BY_CODE = new Map(FARM_PLOT_SITES.map((s) => [s.parcelCode, s]));

/** 필지 parcelCode 의 slot 번 칸 가운데 (월드 좌표). 모르는 필지 · 칸이면 null */
export function farmCell(parcelCode, slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= FARM_CELL_COLS * FARM_CELL_ROWS) return null;
  if (parcelCode === FARM_ISLAND_PARCEL_CODE) {
    // 기존 섬의 밭만 사용한다. 확장한 칸도 8구역 안에 배치한다.
    const site = FARM_PLOT_SITES[slot % FARM_PLOT_SITES.length];
    return farmCell(site.parcelCode, Math.floor(slot / FARM_PLOT_SITES.length));
  }
  const site = FARM_SITE_BY_CODE.get(parcelCode);
  if (!site || !(slot >= 0 && slot < FARM_CELL_COLS * FARM_CELL_ROWS)) return null;
  const cw = FARM_PLOT_W / FARM_CELL_COLS, cd = FARM_PLOT_D / FARM_CELL_ROWS;
  const col = slot % FARM_CELL_COLS, row = Math.floor(slot / FARM_CELL_COLS);
  const toward = Math.sign(ROW_PATH_Z - site.z) || 1;            // 길 쪽 방향 (+z 또는 −z)
  return { x: site.x - FARM_PLOT_W / 2 + cw * (col + 0.5), z: site.z + toward * (FARM_PLOT_D / 2 - cd * (row + 0.5)), w: cw, d: cd };
}

// 농부 보리: 광장 북쪽(선착장에서 오는 길 옆), 선착장 쪽(−z)을 바라봄
export const FARMER_SPOT = Object.freeze({ x: FARM_ISLAND.x + 3, z: FARM_PLAZA.z0 + 2, face: Math.PI });
