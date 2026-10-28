// 동글스울 타일 상수 · 좌표 도우미 (seoulMap · railPlan · roadPlan · transportPlan 이 같이 씀)
// 순환 import 없이 교통 계획 모듈이 타일 종류를 읽을 수 있게 따로 둠
import { NX as NX0, NZ as NZ0, LONC, LATC, KX as KX0, KZ as KZ0, ROWS, GU as GU0 } from './seoulData.js';

// 섬 넓히기 배율: 건물·랜드마크 크기는 그대로 두고 칸 수·경위도 투영·절대 좌표만 이만큼 늘려
// 건물 사이 길과 빈 땅을 넓힘. 코드의 절대 좌표는 넓히기 전(1배) 값으로 적고 W() 로 감쌈
export const WORLD_SCALE = 1.5;
export const W = (v) => v * WORLD_SCALE;
// 서울 원본 영역은 그대로 확대하고, 동쪽으로만 108칸의 외해를 연장한다 (강원 아일랜드).
export const NX = Math.round((NX0 + 72) * WORLD_SCALE);
export { NX0, NZ0 }; // seoulData.js 의 원본 구 래스터 크기 (decode 에서만 씀)
const KX = KX0 * WORLD_SCALE, KZ = KZ0 * WORLD_SCALE;

// ---------- 한강 넓히기: 열마다 북쪽 땅과 남쪽 땅 사이(한강) 구간만 RIVER_D 칸 늘림 ----------
//  북쪽 땅은 그대로, 남쪽 땅은 통째로 RIVER_D 칸 아래로 (모양·크기 그대로), 강 안의 섬은 강 안에서 같은 비율 자리로
//  지도는 아래로 RIVER_D 칸 길어지고 원점(HZ)은 그대로라 북쪽 좌표는 바뀌지 않음
export const RIVER_D = 24;                                     // 한강 폭 약 16 → 40칸
export const NZ_BASE = Math.round(NZ0 * WORLD_SCALE);          // 넓히기 전 세로 칸 수
export const NZ = NZ_BASE + RIVER_D;
export const HX = Math.round(NX0 * WORLD_SCALE) / 2, HZ = NZ_BASE / 2; // 원점은 서울 원본 영역 가운데 (동쪽 외해·남쪽 강 넓히기로 늘어난 칸은 한쪽으로만)
// 열마다 [a, b): 넓히기 전 칸 좌표에서 늘릴 구간 (북쪽 땅 끝 다음 ~ 남쪽 땅 시작). 북쪽 땅이 없는 열은 남쪽 땅 바로 위 한강 줄
export const RIVER_SPAN = (() => {
  const src = [];
  for (const row of ROWS) { const out = []; let num = ''; for (const ch of row) { if (ch >= '0' && ch <= '9') { num += ch; continue; } for (let i = 0, n = num ? +num : 1; i < n; i++) out.push(ch); num = ''; } src.push(out); }
  const at = (tx, tz) => src[Math.min(NZ0 - 1, Math.floor((tz + 0.5) / WORLD_SCALE))]?.[Math.floor((tx + 0.5) / WORLD_SCALE)] ?? '.';
  const north = (ch) => ch >= 'a' && ch <= 'y' && GU0[ch.charCodeAt(0) - 97].north;
  const south = (ch) => ch >= 'a' && ch <= 'y' && !GU0[ch.charCodeAt(0) - 97].north;
  return Array.from({ length: NX }, (_, tx) => {
    let lastN = -1, firstS = NZ_BASE;
    for (let tz = 0; tz < NZ_BASE; tz++) { const ch = at(tx, tz); if (north(ch)) lastN = tz; else if (south(ch) && tz < firstS) firstS = tz; }
    if (firstS >= NZ_BASE) return [NZ_BASE, NZ_BASE];           // 남쪽 땅이 없는 열: 아무것도 안 옮김
    if (lastN >= 0) return [lastN + 1, firstS];
    let a = firstS; while (a > 0 && at(tx, a - 1) === '~') a--; // 남쪽 땅 바로 위로 이어진 한강
    return [a, firstS];
  });
})();
const spanAt = (x) => RIVER_SPAN[Math.min(NX - 1, Math.max(0, Math.floor(x + HX)))];
// 넓히기 전 좌표 z → 넓힌 좌표 (x 열 기준)
export function warpZ(x, z) {
  const [a, b] = spanAt(x), r = z + HZ;
  if (r < a) return z;
  if (r >= b) return z + RIVER_D;
  return a + ((r - a) * (b - a + RIVER_D)) / (b - a) - HZ;
}
// 넓힌 칸 줄 tz → 넓히기 전 칸 줄 (지도 풀 때). 늘린 구간은 비율로 되돌림
export function baseRow(tx, tz) {
  const [a, b] = RIVER_SPAN[tx];
  if (tz < a) return tz;
  if (tz >= b + RIVER_D) return tz - RIVER_D;
  if (b === a) return Math.max(0, a - 1);                        // 끼워 넣는 줄은 바로 위 칸(물)과 같게
  return Math.min(b - 1, a + Math.floor(((tz - a + 0.5) * (b - a)) / (b - a + RIVER_D)));
}
const warpXZ = ([x, z]) => [x, warpZ(x, z)];
export const WXZ = ([x, z]) => warpXZ([W(x), W(z)]);
export const T = { WATER: 0, GRASS: 1, SAND: 2, PATH: 3, SOIL: 4, PLAZA: 5, BRIDGE: 6, ROAD: 7 };
export const WK = { NONE: 0, HAN: 1, STREAM: 2, OUT: 3 }; // 물 종류
export const ZN = { NONE: 0, LANDMARK: 1, PARK: 2, FOREST: 3 }; // 용도 구역
export const EX = { NONE: 0, ROAD: 1, CROSS: 2 }; // 강변도로: 자동차 전용 칸 · 건널목(사람·차 모두)
export const RC = { NONE: 0, LOCAL: 1, ARTERIAL: 2 }; // 시멘트 차량도로 단면 (roadClass)
export const geoRaw = (lon, lat) => [(lon - LONC) * KX, -(lat - LATC) * KZ]; // 한강 넓히기 전 (열을 옮겨 쓸 때 그 열로 warpZ)
export const geo = (lon, lat) => warpXZ(geoRaw(lon, lat));
export { warpXZ };

// 지상 이동면: 선로와 같은 높이에서 겹치면 안 되는 칸 (차도·보행로·광장·다리·강변도로)
export function isMovingSurface(m, k) {
  const t = m.tile[k];
  return t === T.ROAD || t === T.PATH || t === T.PLAZA || t === T.BRIDGE || (m.express?.[k] ?? 0) !== EX.NONE;
}
