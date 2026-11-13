export * from '../../../agents/license/course.mjs';
import { YARD, CROSS, ROAD_W } from '../../../agents/license/course.mjs';
import { NX, NZ, HX, HZ, T, ZN, EX } from './mapConst.js';
const ROAD_CLEAR = 1;

export function paintLicenseYard(map) {
  const out = new Uint8Array(NX * NZ);
  const nearRoad = (tx, tz) => {
    for (let dz = -ROAD_CLEAR; dz <= ROAD_CLEAR; dz++) for (let dx = -ROAD_CLEAR; dx <= ROAD_CLEAR; dx++) {
      if (!map.inb(tx + dx, tz + dz)) return true;
      const k = map.i(tx + dx, tz + dz); if (map.roadClass?.[k] || map.express[k] !== EX.NONE || map.tile[k] === T.ROAD || map.tile[k] === T.BRIDGE) return true;
    }
    return false;
  };
  // 입구: 교차로 동쪽 팔이 큰 도로 칸에 닿을 때까지 (도로 옆 띄움 칸도 마당으로)
  const entry = (x, z) => x >= CROSS.x && x <= CROSS.entryX && Math.abs(z - CROSS.z) <= ROAD_W / 2 + 0.6;
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (x < YARD.x0 || x >= YARD.x1 || z < YARD.z0 || z >= YARD.z1) continue;
    const k = map.i(tx, tz);
    if (map.gu[k] < 0 || map.zone[k] !== ZN.NONE || map.tile[k] !== T.GRASS || map.railReserve?.[k] || map.changpo?.[k]) continue;
    if (nearRoad(tx, tz) && !entry(x, z)) continue;
    out[k] = 1; map.zone[k] = ZN.LANDMARK; // 잔디 그대로 (화단) · 코스는 licenseYardScene.js 가 그 위에 깖
  }
  map.licenseYard = out;
  return out;
}
