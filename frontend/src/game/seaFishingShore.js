import { HX, HZ, T, WK } from './mapConst.js';

// 물 위나 한강에서는 시작하지 않고, 걸어서 접근할 수 있는 바다 해안에서만 표시한다.
export function seaFishingSpot(map, x, z) {
  const [tx, tz] = map.t(x, z);
  if (!map.inb(tx, tz) || map.tile[map.i(tx, tz)] === T.WATER) return null;

  let closest = null;
  let best = Infinity;
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const nx = tx + dx, nz = tz + dz;
    if (!map.inb(nx, nz)) continue;
    const k = map.i(nx, nz);
    if (map.tile[k] !== T.WATER || map.wk[k] !== WK.OUT) continue;
    // 플레이어에서 바다 타일의 가장자리까지 1.8칸 이내.
    const seaX = nx + 0.5 - HX, seaZ = nz + 0.5 - HZ;
    const edgeX = Math.max(0, Math.abs(x - seaX) - 0.5);
    const edgeZ = Math.max(0, Math.abs(z - seaZ) - 0.5);
    const edgeDistance = Math.hypot(edgeX, edgeZ);
    const centerDistance = Math.hypot(seaX - x, seaZ - z);
    if (edgeDistance <= 1.8 && centerDistance < best) {
      best = centerDistance;
      closest = { x: seaX, z: seaZ, dx: (seaX - x) / centerDistance, dz: (seaZ - z) / centerDistance };
    }
  }
  return closest;
}

export const isSeaFishingShore = (map, x, z) => !!seaFishingSpot(map, x, z);

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const seaAt = (map, tx, tz) => map.inb(tx, tz) && map.tile[map.i(tx, tz)] === T.WATER && map.wk[map.i(tx, tz)] === WK.OUT;
export const isSeaFishingWater = (map, x, z) => !!map && seaAt(map, ...map.t(x, z));
// 플레이어에서 가장 가까운 바다 낚시 자리 (김싸피 낚시 길 안내) — 칸 고리를 넓혀 가며 바다 옆 땅 칸을 찾는다
export function nearestSeaFishingShore(map, x, z, canWalk = () => true, maxR = 400) {
  const [cx, cz] = map.t(x, z);
  for (let r = 0; r <= maxR; r++) {
    let best = null, bestD = Infinity;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const tx = cx + dx, tz = cz + dz;
      if (!map.inb(tx, tz) || map.tile[map.i(tx, tz)] === T.WATER || !SIDES.some(([sx, sz]) => seaAt(map, tx + sx, tz + sz))) continue;
      const wx = tx + 0.5 - HX, wz = tz + 0.5 - HZ;
      if (!seaFishingSpot(map, wx, wz) || !canWalk(wx, wz)) continue;
      const d = Math.hypot(wx - x, wz - z);
      if (d < bestD) { bestD = d; best = { x: wx, z: wz }; }
    }
    if (best) return best;
  }
  return null;
}
