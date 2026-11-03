// 관리자 섬 지도(히트맵) 계산 — 화면 없이 돌아가는 순수 함수 (tests/adminIslandHeatmap.test.js)
//  서버(/admin/heatmap)는 좌표를 cell 칸으로 묶은 [칸 x, 칸 z, 개수] 만 준다. 어느 섬인지는 게임과 같은 섬 범위로 여기서 가른다.
import { FARM_ISLAND, onFarmIsland } from '../src/game/farmIsland.js';
import { GANGWON_ISLAND, onGangwonIsland, GU, HX, HZ, NZ, T, WK, W } from '../src/game/seoulMap.js';

export const ISLANDS = [
  { id: 'seoul', label: '서울' },
  { id: 'gangwon', label: '강원' },
  { id: 'farm', label: '농장섬' },
];

/** 월드 좌표가 어느 섬인지 */
export function islandOf(x, z) {
  if (onFarmIsland(x, z)) return 'farm';
  if (onGangwonIsland(x, z)) return 'gangwon';
  return 'seoul';
}

const MARGIN = 6;
const around = (e) => ({ x0: e.x - e.rx - MARGIN, x1: e.x + e.rx + MARGIN, z0: e.z - e.rz - MARGIN, z1: e.z + e.rz + MARGIN });

/** 섬마다 지도에 그릴 범위 (월드 좌표). 서울은 동쪽 바다(강원 · 농장섬 쪽)를 뺀 본토 */
export function islandBounds(id) {
  if (id === 'farm') return around(FARM_ISLAND);
  if (id === 'gangwon') return around(GANGWON_ISLAND);
  return { x0: -HX, x1: W(140), z0: -HZ, z1: NZ - HZ };
}

/** 칸 목록을 섬별로 나눈다. 칸 가운데 좌표로 섬을 정한다 */
export function splitByIsland(cells, cell) {
  const out = Object.fromEntries(ISLANDS.map((i) => [i.id, { cells: [], total: 0, max: 0 }]));
  for (const [cx, cz, n] of cells || []) {
    const x = (cx + 0.5) * cell, z = (cz + 0.5) * cell;
    const g = out[islandOf(x, z)];
    g.cells.push({ x: cx * cell, z: cz * cell, n });
    g.total += n;
    g.max = Math.max(g.max, n);
  }
  return out;
}

/** 0~1 → 파랑 · 초록 · 노랑 · 빨강 (진할수록 사람이 많음). 적은 곳도 보이게 로그 눈금은 부르는 쪽에서 */
export function heatColor(t) {
  const v = Math.max(0, Math.min(1, t));
  const stops = [[0, [59, 130, 246]], [0.35, [34, 197, 94]], [0.7, [250, 204, 21]], [1, [220, 38, 38]]];
  let i = 0;
  while (i < stops.length - 2 && v > stops[i + 1][0]) i++;
  const [a, ca] = stops[i], [b, cb] = stops[i + 1];
  const f = (v - a) / (b - a || 1);
  const c = ca.map((x, j) => Math.round(x + (cb[j] - x) * f));
  return `rgba(${c[0]},${c[1]},${c[2]},${(0.35 + 0.5 * v).toFixed(2)})`;
}

/** 칸 개수 → 0~1 (가장 많은 칸 = 1, 로그 눈금) */
export const heatLevel = (n, max) => (max > 0 ? Math.log1p(n) / Math.log1p(max) : 0);

/** 가장 붐빈 칸 몇 개 + 가까운 구 이름 (서울만, 강원 · 농장섬은 섬 이름) */
export function hotspots(group, island, count = 5) {
  const label = ISLANDS.find((i) => i.id === island)?.label || island;
  const total = group.total || 1;
  return [...group.cells].sort((a, b) => b.n - a.n).slice(0, count).map((c) => {
    const x = c.x + 1, z = c.z + 1;
    let where = label;
    if (island === 'seoul') {
      let best = null, bestD = Infinity;
      for (const g of GU) { const d = Math.hypot(g.c[0] - x, g.c[1] - z); if (d < bestD) { bestD = d; best = g; } }
      if (best) where = `${best.name} 근처`;
    }
    return { x: Math.round(x), z: Math.round(z), n: c.n, share: c.n / total, where };
  });
}

// 바탕 지도 색 (게임 미니맵과 비슷하게, 음영 없이)
const TILE_RGB = {
  [T.GRASS]: [108, 198, 63], [T.SAND]: [248, 213, 133], [T.PATH]: [238, 194, 122], [T.SOIL]: [224, 181, 140],
  [T.PLAZA]: [255, 246, 230], [T.BRIDGE]: [255, 248, 236], [T.ROAD]: [125, 129, 138],
};
const SEA = [54, 178, 224], RIVER = [79, 192, 230];

/** 지도 칸 k 의 색 [r, g, b] */
export function tileRgb(map, k) {
  const t = map.tile[k];
  if (t === T.WATER) return map.wk[k] === WK.OUT ? SEA : RIVER;
  return TILE_RGB[t] || TILE_RGB[T.GRASS];
}
