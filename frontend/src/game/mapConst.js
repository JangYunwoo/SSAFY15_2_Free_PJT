// 서울섬 타일 상수 · 좌표 도우미 (seoulMap · railPlan · roadPlan · transportPlan 이 같이 씀)
// 순환 import 없이 교통 계획 모듈이 타일 종류를 읽을 수 있게 따로 둠
import { NX as NX0, NZ as NZ0, LONC, LATC, KX as KX0, KZ as KZ0 } from './seoulData.js';

// 섬 넓히기 배율: 건물·랜드마크 크기는 그대로 두고 칸 수·경위도 투영·절대 좌표만 이만큼 늘려
// 건물 사이 길과 빈 땅을 넓힘. 코드의 절대 좌표는 넓히기 전(1배) 값으로 적고 W() 로 감쌈
export const WORLD_SCALE = 1.5;
export const W = (v) => v * WORLD_SCALE;
export const WXZ = ([x, z]) => [W(x), W(z)];
// 서울 원본 영역은 그대로 확대하고, 동쪽으로만 108칸의 외해를 연장한다.
export const NX = Math.round((NX0 + 72) * WORLD_SCALE), NZ = Math.round(NZ0 * WORLD_SCALE);
export { NX0, NZ0 }; // seoulData.js 의 원본 구 래스터 크기 (decode 에서만 씀)
const KX = KX0 * WORLD_SCALE, KZ = KZ0 * WORLD_SCALE;
export const HX = Math.round(NX0 * WORLD_SCALE) / 2, HZ = NZ / 2;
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
