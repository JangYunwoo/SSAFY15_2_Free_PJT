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
