// 서울섬 타일 상수 · 좌표 도우미 (seoulMap · railPlan · roadPlan · transportPlan 이 같이 씀)
// 순환 import 없이 교통 계획 모듈이 타일 종류를 읽을 수 있게 따로 둠
import { NX, NZ, LONC, LATC, KX, KZ } from './seoulData.js';

export { NX, NZ };
// Seoul's decoded 264-column map keeps the same world coordinates after the
// east-only extension. HX must not be derived from the new total width.
export const HX = 132, HZ = NZ / 2;
export const T = { WATER: 0, GRASS: 1, SAND: 2, PATH: 3, SOIL: 4, PLAZA: 5, BRIDGE: 6, ROAD: 7 };
export const WK = { NONE: 0, HAN: 1, STREAM: 2, OUT: 3 }; // 물 종류
export const ZN = { NONE: 0, LANDMARK: 1, PARK: 2, FOREST: 3 }; // 용도 구역
export const EX = { NONE: 0, ROAD: 1, CROSS: 2 }; // 강변도로: 자동차 전용 칸 · 건널목(사람·차 모두)
export const RC = { NONE: 0, LOCAL: 1, ARTERIAL: 2 }; // 시멘트 차량도로 단면 (roadClass)
export const geo = (lon, lat) => [(lon - LONC) * KX, -(lat - LATC) * KZ];

// 지상 이동면: 선로와 같은 높이에서 겹치면 안 되는 칸 (차도·보행로·광장·다리·강변도로)
export function isMovingSurface(m, k) {
  const t = m.tile[k];
  return t === T.ROAD || t === T.PATH || t === T.PLAZA || t === T.BRIDGE || (m.express?.[k] ?? 0) !== EX.NONE;
}
