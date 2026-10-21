import { NX, HX, HZ, WK } from './mapConst.js';

/** 서울 동쪽 외해에서 강원 아일랜드 선착장까지 열린 항해 구역. */
export function isNortheastSeaTile(m, k) {
  const x = k % NX - HX, z = Math.floor(k / NX) - HZ;
  return m.wk[k] === WK.OUT && x >= 75 && x <= 200 && z >= -105 && z <= 15;
}
