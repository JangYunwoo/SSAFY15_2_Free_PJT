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

// 농장 상점 (분양 · 넓히기 · 씨앗 · 작물 팔기): 선착장 흙길 동쪽 · 정면(출입구)이 길 쪽(−x) — 배에서 내리면 바로 보임
//  (2026-11-06 하천 개편: 예전 자리 광장 서쪽은 하천 건너 벌통 · 꽃밭)
export const FARM_SHOP = Object.freeze({ x: FARM_ISLAND.x + 9, z: FARM_PLAZA.z0 - 4.5, w: 6, d: 5, h: 3 });
export const FARM_SHOP_YARD = Object.freeze({ x0: FARM_SHOP.x - FARM_SHOP.w / 2 - 2.5, x1: FARM_SHOP.x + FARM_SHOP.w / 2 + 1, z0: FARM_SHOP.z - FARM_SHOP.d / 2 - 1.5, z1: FARM_SHOP.z + FARM_SHOP.d / 2 + 2 }); // 칸 경계에 맞춤
export const FARM_SHOP_DOOR = Object.freeze({ x: FARM_SHOP.x - FARM_SHOP.w / 2 - 0.7, z: FARM_SHOP.z, retX: FARM_SHOP.x - FARM_SHOP.w / 2 - 1.9 });
// 지도 · 검색 · 택시 핀: 문 앞 흙길 (광장 가운데 '농장섬' 핀과 떨어진 헛간) · 라벨은 지붕 위
export const FARM_SHOP_PIN = Object.freeze({ id: 'farm-shop', name: '농장 상점', x: FARM_SHOP_DOOR.retX, z: FARM_SHOP_DOOR.z,
  a: Object.freeze({ x: FARM_SHOP.x, z: FARM_SHOP.z, y: FARM_SHOP.h + 1, hw: FARM_SHOP.w / 2, hd: FARM_SHOP.d / 2 }) });

// 하천 (2026-11-06): 섬 서쪽 1/3 을 북쪽 바다 → 남쪽 바다로 굽이쳐 흐름 · 칸은 지천 물(WK.STREAM)
//  광장 · 빌딩 마당 · 선착장 길과는 1칸 넘게 떨어짐 · 아치 돌다리 · 나무다리로 건넘 (farmIslandRiver.js)
export const FARM_RIVER_HALF = 1.2; // 물 반폭 (칸)
const RIVER_KNOTS = [[240.6, 33.5], [241.4, 36.2], [243.6, 39.2], [245.6, 42.6], [245.7, 46.2], [244.4, 49.6], [243.4, 53.2], [245, 57.2], [244.8, 61.4], [242.8, 65.6], [243.2, 69.8], [245.4, 73.6], [246.6, 77.6], [245.6, 82], [244.6, 86.4], [244.4, 88.6]];
// 가운데 줄 (Catmull-Rom 으로 부드럽게 · 0.25칸 안팎 간격)
export const FARM_RIVER_LINE = Object.freeze((() => {
  const P = RIVER_KNOTS, out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2, n = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.25);
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push(Object.freeze([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]));
    }
  }
  out.push(Object.freeze([...P.at(-1)]));
  return out;
})());
// 가운데 줄까지 거리
export function farmRiverDist(x, z) {
  let best = Infinity;
  const L = FARM_RIVER_LINE;
  for (let i = 0; i + 1 < L.length; i++) {
    const [ax, az] = L[i], [bx, bz] = L[i + 1], dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
export const onFarmRiver = (x, z) => onFarmIsland(x, z) && farmRiverDist(x, z) <= FARM_RIVER_HALF;
// 하천 가운데 x (그 z 에서 · 다리 자리 잡기용)
export function farmRiverX(z) {
  const L = FARM_RIVER_LINE;
  for (let i = 0; i + 1 < L.length; i++) if ((L[i][1] - z) * (L[i + 1][1] - z) <= 0) {
    const t = L[i + 1][1] === L[i][1] ? 0 : (z - L[i][1]) / (L[i + 1][1] - L[i][1]);
    return L[i][0] + (L[i + 1][0] - L[i][0]) * t;
  }
  return null;
}

const inRect = (r, x, z) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;
// 길: 선착장 → 광장 → 빌딩 마당
const PATHS = [
  { x0: FARM_ISLAND.x - 1.5, x1: FARM_ISLAND.x + 1.5, z0: FARM_ISLAND.z - FARM_ISLAND.rz, z1: FARM_TOWER_YARD.z0 },
];
// 입구 흙길 (선착장 → 아치): 가장자리가 들쭉날쭉하게 칸마다 폭이 조금씩 다름 · 아치 뒤 마을 안은 잔디 + 돌길
export const FARM_DIRT_END = FARM_PLAZA.z0 - 0.3; // 아치 자리
export const dirtHalf = (z) => 1.5 + 0.55 * Math.sin(z * 1.3) + 0.35 * Math.sin(z * 2.9 + 1);
const onDirt = (x, z) => z >= FARM_ISLAND.z - FARM_ISLAND.rz && z < FARM_DIRT_END && Math.abs(x - FARM_ISLAND.x) < dirtHalf(z);

export function farmIslandTile(x, z) {
  if (onFarmRiver(x, z)) return { tile: T.WATER, zone: ZN.NONE, wk: WK.STREAM };
  if (inRect(FARM_PLAZA, x, z)) return { tile: T.PLAZA, zone: ZN.LANDMARK };
  if (inRect(FARM_TOWER_YARD, x, z) || inRect(FARM_SHOP_YARD, x, z)) return { tile: T.PLAZA, zone: ZN.LANDMARK };
  if (PATHS.some((r) => inRect(r, x, z)) || onDirt(x, z)) return { tile: T.PATH, zone: ZN.NONE };
  return { tile: T.GRASS, zone: ZN.NONE }; // 모래사장 없이 바닷가까지 잔디 (2026-11-06)
}

// SeoulMap 위에 섬을 칠한다. 외해 칸만 바꾸므로 서울 본토와 강원 아일랜드는 그대로다.
export function paintFarmIsland(m) {
  const { x, z, rx, rz } = FARM_ISLAND;
  m.each(x - rx - 1, x + rx + 1, z - rz - 1, z + rz + 1, (k, cx, cz) => {
    if (!onFarmIsland(cx, cz) || m.tile[k] !== T.WATER || m.wk[k] !== WK.OUT) return;
    const { tile, zone, wk = WK.NONE } = farmIslandTile(cx, cz);
    m.tile[k] = tile;
    m.zone[k] = zone;
    m.wk[k] = wk;
    m.gu[k] = -1;
  });
  // 광장 · 마당 · 길은 칸(광장: 나무 안 남 · 길)은 그대로 두고 그림만 잔디 (world.buildGround groundOverrides · 섬 전체를 잔디 한 장으로)
  //  선착장 → 아치 입구 흙길만 흙 그림 그대로
  (m.groundOverrides ||= []).push({ x0: x - rx - 1, x1: x + rx + 1, z0: z - rz - 1, z1: z + rz + 1, kind: farmGroundKind });
}

// 농장섬 바닥 그림 종류: 보도블록(plaza) · 흙길(path) · 모래(sand) → 잔디 (입구 흙길만 무늬 없는 흙 dirt) · 섬 밖은 그대로
const PAVED = new Set(['plaza', 'path', 'sand']);
export function farmGroundKind(x, z, orig) {
  if (!PAVED.has(orig) || !onFarmIsland(x, z)) return orig;
  return orig === 'path' && z < FARM_DIRT_END && Math.abs(x - FARM_ISLAND.x) < 2.6 ? 'dirt' : 'grass'; // 입구는 무늬 없는 흙 (world.js PT.dirt)
}

// 농부 보리: 광장 북쪽(선착장에서 오는 길 옆), 선착장 쪽(−z)을 바라봄
export const FARMER_SPOT = Object.freeze({ x: FARM_ISLAND.x + 3, z: FARM_PLAZA.z0 + 2, face: Math.PI });
