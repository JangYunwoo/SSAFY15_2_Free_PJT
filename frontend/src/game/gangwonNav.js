import { NX, HX, HZ, WK, W, RIVER_D } from './mapConst.js';
import { T, inLandFill } from './seoulMap.js';

/** 서울 동쪽 외해에서 강원 아일랜드 선착장까지 열린 항해 구역. */
export function isNortheastSeaTile(m, k) {
  const x = k % NX - HX, z = Math.floor(k / NX) - HZ;
  // 강동 선착장·강원 아일랜드를 따라 한강 넓히기(RIVER_D)만큼 남쪽으로 옮긴 구역
  return m.wk[k] === WK.OUT && x >= W(75) && x <= W(200) && z >= W(-105) + RIVER_D && z <= W(15) + RIVER_D;
}

// 수상택시가 다니는 물: 지도(미니맵에 보이는 범위) 안의 한강·지천·바다 전부 · 지도 밖은 못 나감
export function boatWater(m, x, z) {
  const [tx, tz] = m.t(x, z);
  if (!m.inb(tx, tz)) return false;
  const t = m.tile[m.i(tx, tz)];
  return (t === T.WATER || t === T.BRIDGE) && !inLandFill(x, z); // 메운 물가(땅으로 그림)는 배가 못 지나감
}
