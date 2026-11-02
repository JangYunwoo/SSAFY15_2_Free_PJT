// 오리배 선착장 자리 (world.buildRiverSpots): 강둑을 따라 남쪽으로 내려가며 물가 땅 칸을 찾음 — three 없이 (node --test)
//  예전엔 강둑 모래 칸을 찾았는데 빈 땅 모래가 잔디로 바뀌어 선착장이 아예 안 생겼음 → 모래가 있으면 모래, 없으면 물 바로 앞 땅 칸
import { T, HZ } from './seoulMap.js';

const cell = (z) => Math.floor(z + HZ) + 0.5 - HZ;

export function duckDockZ(tileAt, x, z0, z1, step = 0.5) {
  let land = null;
  for (let z = z0; z < z1; z += step) {
    const t = tileAt(x, z);
    if (t === T.SAND) return cell(z);
    if (t === T.WATER) return land == null ? null : cell(land);
    land = t === T.ROAD || t === T.BRIDGE ? null : z; // 길 · 다리 위에는 안 지음
  }
  return null;
}
