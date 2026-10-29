// ============================================================
//  운전면허시험장 뒤 창포원 고지대 (순수 데이터 — three 없이, node --test 로 검사)
//  - 서울창포원 정원 칸(map.changpo) + 시험장 부지 뒤쪽 띠(HILL)를 한 층(HILL_H) 높은 평평한 대지로
//    바깥 물가에서 한 칸 안쪽까지만 (물가는 낮은 둑 그대로 · 그 안쪽에 절벽)
//  - 오르내리는 곳은 넓은 나무 계단 셋 (STAIRWAYS: 시험장 부지 남쪽 STAIRS · 정원 동쪽 중랑천 다리 쪽 · 정원 서쪽) · 나머지 둘레는 절벽 (사람·차 모두 막음) · 계단 발치는 차만 막음
//  - 칸 데이터(map.tile)는 평지 그대로 · 높이는 world.groundY 를 감싸 얹음 (licenseHillScene.js)
// ============================================================
import { NX, NZ, HX, HZ, T } from './mapConst.js';

export const HILL_H = 1.3; // 대지 높이 (칸) — 섬 위 주민 키(1.36)쯤 · 단층 건물 한 층
// 시험장 부지(x 47~61, z -125~-115) 뒤쪽 언덕 띠 (부지 북쪽 4칸 + 창포원 정원까지 2칸) · 칸 경계에 맞춤
export const HILL = Object.freeze({ x0: 47, x1: 61, z0: -127, z1: -121 });
// 넓은 나무 계단: 언덕 남쪽 면에서 남쪽(+z)으로 내려옴 · z0 = 꼭대기(대지 가장자리) · z1 = 발치
export const STAIRS = Object.freeze({ x0: 55, x1: 56.6, z0: HILL.z1, z1: HILL.z1 + 2.6, steps: 8, dir: 's' });
// 정원 옆 계단 (dir: 내려가는 쪽) · 동쪽: 대지 동쪽 끝(x 68)에서 중랑천 다리(칸 x 71~72 · z -134~-132) 서쪽 끝까지 · 서쪽: 대지 서쪽 끝(x 36)에서 서쪽 잔디로
export const SIDE_STAIRS = Object.freeze([
  Object.freeze({ x0: 68, x1: 70.6, z0: -133.3, z1: -131.7, steps: 8, dir: 'e' }),
  Object.freeze({ x0: 33.4, x1: 36, z0: -132.8, z1: -131.2, steps: 8, dir: 'w' }),
]);
export const STAIRWAYS = Object.freeze([STAIRS, ...SIDE_STAIRS]);

// ---------- 시험장 부지 아래층 배치 (licenseSiteScene.js) ----------
// 오두막: 계단 동쪽 · 앞(+z, 남쪽)이 부지 앞마당 · 정면 서쪽에 퇴창, 동쪽에 출입문
export const HOUSE = Object.freeze({ x0: 57, x1: 61, z0: -120.7, z1: -117.4, wall: 1.75, doorX: 60, bayX: 58.25 });
// 주차장: 언덕 밑 북쪽 줄 6칸(앞이 절벽) · 남쪽 줄 4칸 · 가운데 통로 · 남쪽 울타리 동쪽 끝 틈(laneX0 ~ x1)으로 차가 드나듦
//  apronZ: 틈에서 앞마당을 건너 큰 도로(코스 입구 끝 · 연결로)에 닿는 데까지 (진한 블록 차로 · 차도 속도 · 앞마당 남쪽 끝보다 반 칸 더 내려가 도로와 이음)
export const PARK = Object.freeze({
  x0: 47.3, x1: 54.7, z0: -120.9, z1: -115.25, laneX0: 53.7, apronZ: -113.2,
  w: 1.0, depth: 1.6, north: { x0: 47.5, n: 6 }, south: { x0: 49.7, n: 4 },
});
// 계단 앞 가로등 자리 (예전 보행로 동쪽 끝)
export const WALK = Object.freeze({ x0: 54.85, x1: 55.55 });
// 앞마당 보도블록 (한 장으로 이어진 크림 보도블록 · 곧은 테두리 · world.js 땅 그림을 groundOverride 로 덮어 칠함 · 잔디와 맞닿는 테두리는 낮은 경계석)
//  주차장 쪽: 서쪽 울타리 줄 ~ 차로 · 언덕 절벽 밑 ~ 연습 코스 입구 도로(CROSS 동쪽 팔) 연석 바로 위 (큰 도로를 따라 걷는 인도)
//  오두막 쪽: 계단 · 명예의 전당 · 문 앞까지만 (오두막 동쪽 끝 · 문 앞 한 칸 남짓) — 그 앞 빈 땅은 잔디로 남겨 둘레 풍경과 섞임
export const FRONT = Object.freeze({ x0: 47.2, x1: HOUSE.x1, z0: HILL.z1, z1: -113.8 }); // 두 조각을 다 담는 범위
export const FRONT_RECTS = Object.freeze([
  Object.freeze({ x0: FRONT.x0, x1: PARK.x1, z0: FRONT.z0, z1: FRONT.z1 }),
  Object.freeze({ x0: PARK.x1, x1: HOUSE.x1, z0: FRONT.z0, z1: -114.8 }),
]);
export const inFront = (x, z) => FRONT_RECTS.some((r) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1);
export const onLane = (x, z) => x >= PARK.laneX0 && x < PARK.x1 && z >= PARK.z1 && z < PARK.apronZ;
export const onPaved = (x, z) => inFront(x, z) || onLane(x, z);
// 땅 그림 덮어 칠하기: 앞마당 안 → 보도블록 (차로는 진한 블록) · 둘레로 번진 보도블록 → 잔디 (부지 칸 가장자리가 둥글게 울퉁불퉁하던 것)
const FRONT_BLEED = 1.5;
export const FRONT_OVERRIDE = Object.freeze({
  x0: FRONT.x0 - FRONT_BLEED, x1: FRONT.x1 + FRONT_BLEED, z0: FRONT.z0, z1: FRONT.z1 + FRONT_BLEED,
  kind: (x, z, kind) => (onLane(x, z) ? 'plazaDark' : inFront(x, z) ? 'plaza' : kind === 'plaza' ? 'grass' : kind),
});
// 언덕 위 작은 습지 연못 · 가로지르는 데크 (z) · 데크 폭
export const MARSH = Object.freeze({ x: 51.1, z: -124.2, rx: 2.1, rz: 1.1, deckZ: -124.2, deckW: 1.0 });
export const inMarsh = (x, z, k = 1) => ((x - MARSH.x) / (MARSH.rx * k)) ** 2 + ((z - MARSH.z) / (MARSH.rz * k)) ** 2 < 1;

const inHillRect = (x, z) => x >= HILL.x0 && x < HILL.x1 && z >= HILL.z0 && z < HILL.z1;

// 대지 칸 표시 (map.plateau) — 창포원 정원(paintChangpowon)과 시험장 마당(paintLicenseYard)을 칠한 뒤
//  언덕 띠는 잔디로 (부지 바닥 보도블록 대신) · 정원 칸은 바깥 물(연못이 아닌 물)에서 한 칸 떨어진 곳만
export function paintPlateau(map) {
  const out = new Uint8Array(NX * NZ), garden = map.changpo;
  const outerWater = (tx, tz) => {
    if (!map.inb(tx, tz)) return true;
    const k = map.i(tx, tz);
    return map.tile[k] === T.WATER && !garden?.[k];
  };
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const k = map.i(tx, tz), x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (inHillRect(x, z)) {
      if (map.tile[k] === T.WATER || map.tile[k] === T.ROAD) continue;
      out[k] = 1; map.tile[k] = T.GRASS;
      continue;
    }
    if (!garden?.[k]) continue;
    let shore = false;
    for (let dz = -1; dz <= 1 && !shore; dz++) for (let dx = -1; dx <= 1; dx++) if (outerWater(tx + dx, tz + dz)) { shore = true; break; }
    if (!shore) out[k] = 1;
  }
  map.groundOverride = FRONT_OVERRIDE; // 앞마당 보도블록 (칸은 그대로 · 땅 그림만 곧은 테두리로 덮어 칠함 · 나무 · 꽃 · 덤불은 licenseSiteScene.js 가 비움)
  map.plateau = out;
  return out;
}

export const onPlateau = (map, x, z) => {
  if (!map.plateau) return false;
  const [tx, tz] = map.t(x, z);
  return map.inb(tx, tz) && map.plateau[map.i(tx, tz)] === 1;
};
export const onStairs = (x, z, s = STAIRS) => x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1;
// 계단 꼭대기(0) → 발치(1) 비율
export const stairT = (s, x, z) => (s.dir === 's' ? (z - s.z0) / (s.z1 - s.z0) : s.dir === 'e' ? (x - s.x0) / (s.x1 - s.x0) : (s.x1 - x) / (s.x1 - s.x0));
// 걷는 높이: 대지 위 HILL_H · 계단은 꼭대기에서 발치까지 고르게 · 그 밖은 null (원래 땅)
export function plateauY(map, x, z) {
  for (const s of STAIRWAYS) if (onStairs(x, z, s)) return HILL_H * (1 - stairT(s, x, z));
  return onPlateau(map, x, z) ? HILL_H : null;
}
// 계단이 대지 가장자리에 붙는 자리 → 절벽 줄을 끊을 구간 (n: 바깥 방향 · line: 가장자리 줄 좌표 · [a, b]: 줄을 따라 끊을 구간)
const stairCut = (s) => (s.dir === 's' ? { nx: 0, nz: 1, line: s.z0, a: s.x0, b: s.x1 } : s.dir === 'e' ? { nx: 1, nz: 0, line: s.x0, a: s.z0, b: s.z1 } : { nx: -1, nz: 0, line: s.x1, a: s.z0, b: s.z1 });

// 대지 둘레 (칸 변을 이은 곧은 줄) [{ ax, az, bx, bz, nx, nz }] — n = 바깥(낮은 쪽) 방향 · 계단 자리는 끊어 둠
export function plateauEdges(map) {
  const P = map.plateau;
  if (!P) return [];
  const at = (tx, tz) => map.inb(tx, tz) && P[map.i(tx, tz)] === 1;
  const runs = new Map(); // 같은 줄 · 같은 방향 변끼리 이어 붙임: key = 방향 + 줄 좌표
  const push = (key, a, b, line, nx, nz) => { if (!runs.has(key)) runs.set(key, { line, nx, nz, spans: [] }); runs.get(key).spans.push([a, b]); };
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    if (!at(tx, tz)) continue;
    const x0 = tx - HX, z0 = tz - HZ;
    if (!at(tx, tz - 1)) push(`n${tz}`, x0, x0 + 1, z0, 0, -1);
    if (!at(tx, tz + 1)) push(`s${tz}`, x0, x0 + 1, z0 + 1, 0, 1);
    if (!at(tx - 1, tz)) push(`w${tx}`, z0, z0 + 1, x0, -1, 0);
    if (!at(tx + 1, tz)) push(`e${tx}`, z0, z0 + 1, x0 + 1, 1, 0);
  }
  const edges = [];
  for (const { line, nx, nz, spans } of runs.values()) {
    spans.sort((p, q) => p[0] - q[0]);
    const merged = [];
    for (const [a, b] of spans) { const last = merged[merged.length - 1]; if (last && Math.abs(last[1] - a) < 1e-6) last[1] = b; else merged.push([a, b]); }
    for (let [a, b] of merged) {
      // 계단 자리: 계단이 붙은 면에서 계단 폭만큼 비움
      let parts = [[a, b]];
      for (const s of STAIRWAYS) {
        const c = stairCut(s);
        if (c.nx !== nx || c.nz !== nz || Math.abs(line - c.line) > 1e-6) continue;
        parts = parts.flatMap(([p, q]) => (p < c.b && q > c.a ? [[p, c.a], [c.b, q]].filter(([u, v]) => v - u > 1e-6) : [[p, q]]));
      }
      for (const [p, q] of parts) edges.push(nx ? { ax: line, az: p, bx: line, bz: q, nx, nz } : { ax: p, az: line, bx: q, bz: line, nx, nz });
    }
  }
  return edges;
}
