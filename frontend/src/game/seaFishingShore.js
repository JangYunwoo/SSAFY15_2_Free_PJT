import { HX, HZ, T, WK } from './mapConst.js';

// 낚시할 수 있는 물: 바다(외해) · 한강. 지천(작은 하천)은 아직 막아 둠
const FISHING_WATER = { [WK.OUT]: 'sea', [WK.HAN]: 'han' };
const waterKindAt = (map, tx, tz) => {
  if (!map.inb(tx, tz)) return null;
  const k = map.i(tx, tz);
  return map.tile[k] === T.WATER ? FISHING_WATER[map.wk[k]] || null : null;
};

// 선착장(수상택시 · 섬 선착장) 둘레는 배가 드나들어 낚시 금지 — 데크 끝 · 배 대는 곳 · 뭍 쪽 입구에서 이 거리 안
export const PIER_NO_FISHING_R = 6;
export const PIER_NO_FISHING_MESSAGE = '선착장 근처에서는 낚시할 수 없어요';
export function nearPier(piers, x, z, r = PIER_NO_FISHING_R) {
  for (const p of piers || []) {
    const spots = [[p.x, p.z], p.boatAt, p.land];
    for (const s of spots) if (s && Number.isFinite(s[0]) && Math.hypot(x - s[0], z - s[1]) < r) return p;
  }
  return null;
}

// 걸어서 닿는 물가(바다 · 한강)에서만 표시한다. 물 위에서는 시작하지 않는다.
// piers 를 주면 선착장 둘레에서는 { blocked: 'pier' } 가 붙은 자리를 돌려준다 (안내 문구용)
export function seaFishingSpot(map, x, z, piers = null) {
  const [tx, tz] = map.t(x, z);
  if (!map.inb(tx, tz) || map.tile[map.i(tx, tz)] === T.WATER) return null;

  let closest = null;
  let best = Infinity;
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const nx = tx + dx, nz = tz + dz;
    const water = waterKindAt(map, nx, nz);
    if (!water) continue;
    // 플레이어에서 물 타일의 가장자리까지 1.8칸 이내.
    const seaX = nx + 0.5 - HX, seaZ = nz + 0.5 - HZ;
    const edgeX = Math.max(0, Math.abs(x - seaX) - 0.5);
    const edgeZ = Math.max(0, Math.abs(z - seaZ) - 0.5);
    const edgeDistance = Math.hypot(edgeX, edgeZ);
    const centerDistance = Math.hypot(seaX - x, seaZ - z);
    if (edgeDistance <= 1.8 && centerDistance < best) {
      best = centerDistance;
      closest = { x: seaX, z: seaZ, dx: (seaX - x) / centerDistance, dz: (seaZ - z) / centerDistance, water };
    }
  }
  if (closest && nearPier(piers, x, z)) closest.blocked = 'pier';
  return closest;
}

export const isSeaFishingShore = (map, x, z, piers = null) => { const s = seaFishingSpot(map, x, z, piers); return !!s && !s.blocked; };

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// 찌가 떨어진 곳이 낚시할 수 있는 물인지 (바다 · 한강)
export const isSeaFishingWater = (map, x, z) => !!map && !!waterKindAt(map, ...map.t(x, z));
// 찌가 떨어진 물 종류: 'sea' · 'han' · null (서버가 구역을 정할 때 쓰는 힌트)
export const fishingWaterAt = (map, x, z) => (map ? waterKindAt(map, ...map.t(x, z)) : null);
export const isFishingWater = isSeaFishingWater;
// 플레이어에서 가장 가까운 낚시 자리 (김싸피 낚시 길 안내) — 칸 고리를 넓혀 가며 물 옆 땅 칸을 찾는다 · 선착장 둘레는 건너뜀
export function nearestSeaFishingShore(map, x, z, canWalk = () => true, maxR = 400, piers = null) {
  const [cx, cz] = map.t(x, z);
  for (let r = 0; r <= maxR; r++) {
    let best = null, bestD = Infinity;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const tx = cx + dx, tz = cz + dz;
      if (!map.inb(tx, tz) || map.tile[map.i(tx, tz)] === T.WATER || !SIDES.some(([sx, sz]) => waterKindAt(map, tx + sx, tz + sz))) continue;
      const wx = tx + 0.5 - HX, wz = tz + 0.5 - HZ;
      if (!isSeaFishingShore(map, wx, wz, piers) || !canWalk(wx, wz)) continue;
      const d = Math.hypot(wx - x, wz - z);
      if (d < bestD) { bestD = d; best = { x: wx, z: wz }; }
    }
    if (best) return best;
  }
  return null;
}
