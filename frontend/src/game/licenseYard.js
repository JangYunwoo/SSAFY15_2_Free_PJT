// ============================================================
//  도봉운전면허시험장 장내기능시험 코스 마당: 시험장 부지(14×10칸) 서쪽·남쪽 빈 잔디를 넓혀 한 바퀴 이어진 시험 코스로
//  - 칸: 도로를 깐 뒤 빈 잔디 → 랜드마크 구역 잔디 (나무·길가 소품이 안 들어옴) · 입구 칸은 큰 도로까지 이어 줌
//  - 코스(COURSE): 반시계로 한 방향 · 출발 → 일시정지 → 신호 교차로 → 직각주차 → S자 → 가속 → 종료
//    가운데 선 점(촘촘히) + 구간 자리 · 코스 위는 차도 속도 (licenseYardScene.js 가 map.surfaceAt 을 감쌈)
//  - 1102 다채로운 시험: 서쪽 직선 갈림길(가운데 섬 · 넓은 길) · 횡단보도 두 곳 (licenseTest.js 무작위 사건)
//  - 게임 차 0.75 × 1.3칸 · 회전 반경 천천히 약 1.2칸, 보통 속도 약 2칸 → 도로 폭 2.2칸 (S자 1.9) · 모서리 반경 1.5~3칸
//  - 모양: licenseYardScene.js
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX } from './mapConst.js';

export const YARD = Object.freeze({ x0: 29, x1: 52.5, z0: -127.5, z1: -91 }); // 마당 범위 (섬 좌표)
const ROAD_CLEAR = 1;

// ---------- 코스 ----------
export const ROAD_W = 2.2, S_W = 1.9;
// 일시정지: 동쪽 직선 (평지 · 북쪽으로 달림) 정지선 · "일시정지" 표지판 (1102: 경사로 정지가 어려워 평지 정지로)
export const STOP_SIGN = Object.freeze({ x: 47.5, z: -103.75 });
// 신호 교차로 (코스가 북쪽에서 서쪽으로 좌회전 · 동쪽 팔 = 입구 → 큰 도로)
export const CROSS = Object.freeze({ x: 47.5, z: -112.5, entryX: 53.2 });
// 직각주차 T자 칸: 북쪽으로 가는 길(x 44) 서쪽 · 칸 폭 1.5 · 깊이 2.3
export const PARKING = Object.freeze({ roadX: 44, x0: 40.6, x1: 42.9, zs: [-116.2, -117.8, -119.4], w: 1.5 });
export const LINES = Object.freeze({ start: { x: 47.5, z: -99 }, finish: { x: 43.4, z: -94.5 }, accel: [36, 42] });
// 종료 앞 속도 제한 구간 (LINES.accel 사이 · 표지판 숫자 · 면허 시험 판정 licenseTest.js)
export const SPEED_LIMIT_KMH = 20;

// 가운데 선 그리기: 시작점 · 진행 방향에서 직선(L) · 굽이(A: 반지름, 각도 + 왼쪽) · S자(S: 길이, 좌우 폭)를 차례로
//  섬 좌표는 북쪽이 -z → 왼쪽으로 꺾기 = 화면에서 반시계
function trace(x, z, dx, dz, steps, step = 0.25) {
  const pts = [[x, z, 0, '']];
  let s = 0;
  const push = (px, pz, tag) => { const [lx, lz] = pts[pts.length - 1]; s += Math.hypot(px - lx, pz - lz); pts.push([px, pz, s, tag]); };
  for (const [kind, a, b, tag = ''] of steps) {
    if (kind === 'L') {
      const n = Math.max(1, Math.round(a / step));
      for (let i = 1; i <= n; i++) push(x + dx * a * (i / n), z + dz * a * (i / n), tag);
      x += dx * a; z += dz * a;
    } else if (kind === 'A') {
      const R = a, turn = (b * Math.PI) / 180, side = Math.sign(turn); // 왼쪽 = + (화면 반시계)
      const nx = side > 0 ? dz : -dz, nz = side > 0 ? -dx : dx; // 굽이 가운데 쪽
      const cx = x + nx * R, cz = z + nz * R, a0 = Math.atan2(z - cz, x - cx), n = Math.max(2, Math.round((R * Math.abs(turn)) / step));
      for (let i = 1; i <= n; i++) { const ang = a0 - turn * (i / n); push(cx + Math.cos(ang) * R, cz + Math.sin(ang) * R, tag); }
      const ang = a0 - turn; x = cx + Math.cos(ang) * R; z = cz + Math.sin(ang) * R;
      const c = Math.cos(-turn), sn = Math.sin(-turn); [dx, dz] = [dx * c - dz * sn, dx * sn + dz * c];
    } else if (kind === 'S') {
      const L = a, A = b, n = Math.round(L / step), px = -dz, pz = dx; // 진행 방향 오른쪽 (화면) 으로 먼저 휨
      // 양 끝의 옆 방향 변화율을 0으로 맞춰 앞뒤 곡선과 꺾임 없이 이어진다.
      // 정규화해 기존 S자 최대 폭과 코스 양 끝 위치는 유지한다.
      for (let i = 1; i <= n; i++) { const t = i / n, off = A * Math.sin(t * Math.PI * 2) * Math.sin(t * Math.PI) ** 2 / (3 * Math.sqrt(3) / 8); push(x + dx * L * t + px * off, z + dz * L * t + pz * off, tag); }
      x += dx * L; z += dz * L;
    }
  }
  return pts;
}

// 한 바퀴 (반시계): 남쪽 직선 서쪽 끝에서 동쪽으로 출발해 남서쪽 모서리로 돌아옴
export const COURSE = Object.freeze(trace(35, -94.5, 1, 0, [
  ['L', 9.5, 0, 'accel'], ['A', 3, 90], ['L', 13.5, 0, 'east'], ['A', 1.5, 90, 'cross'], ['A', 2, -90], ['L', 7.5, 0, 'park'],
  ['A', 3, 90], ['L', 6, 0, 'north'], ['A', 3, 90], ['S', 14, 1.6, 's'], ['L', 2.5, 0, 'west'], ['L', 5.5, 0, 'fork'], ['L', 2.5, 0, 'west'], ['A', 3, 90],
]));
export const COURSE_LEN = COURSE[COURSE.length - 1][2];
// 갈림길: 서쪽 직선(남쪽으로 달림) 가운데 · 길이 넓어지고 가운데 섬 (왼쪽 = 동쪽 길 · 오른쪽 = 서쪽 길)
const forkPts = COURSE.filter((c) => c[3] === 'fork');
export const FORK_W = 3.7;
export const FORK = Object.freeze({ x: forkPts[0][0], s0: forkPts[0][2], s1: forkPts.at(-1)[2], z0: forkPts[0][1], z1: forkPts.at(-1)[1], taper: 1 });
export const ISLAND = Object.freeze({ x: FORK.x, z0: (FORK.z0 + FORK.z1) / 2 - 1.3, z1: (FORK.z0 + FORK.z1) / 2 + 1.3, hw: 0.3 });
export const onIsland = (x, z) => Math.abs(x - ISLAND.x) <= ISLAND.hw && z >= ISLAND.z0 && z <= ISLAND.z1;
const S_START = COURSE[COURSE.findIndex(p => p[3] === 's') - 1][2];
const S_END = COURSE.findLast(p => p[3] === 's')[2];
// 코스 폭: S자 양 끝은 1.5칸에 걸쳐 완만하게 좁아짐 · 갈림길은 양 끝 1칸에서 넓어짐
export function widthAt(tag, s = 0) {
  if (tag === 's') {
    const k = Math.max(0, Math.min(1, (s - S_START) / 1.5, (S_END - s) / 1.5));
    return ROAD_W + (S_W - ROAD_W) * k * k * (3 - 2 * k);
  }
  if (tag !== 'fork') return ROAD_W;
  const k = Math.max(0, Math.min(1, Math.min(s - FORK.s0, FORK.s1 - s) / FORK.taper));
  return ROAD_W + (FORK_W - ROAD_W) * k;
}
export const pointWidth = (i) => widthAt(COURSE[i][3], COURSE[i][2]);
// 횡단보도 (코스 가운데 선 위 · 진행 방향을 가로지름): 북쪽 직선 · 속도 제한(어린이 보호) 구간
export const CROSSWALKS = Object.freeze({
  north: Object.freeze({ x: 38, z: -125, dir: -1 }),  // dir: 차가 달리는 x 방향 (서쪽으로)
  school: Object.freeze({ x: 38.8, z: -94.5, dir: 1 }), // 동쪽으로
});

// 코스 가운데 선까지 거리 · 그 자리의 도로 폭 (촘촘한 점이라 점 사이 선분으로 잼)
export function courseNearest(x, z) {
  let best = Infinity, w = ROAD_W, at = 0;
  for (let i = 1; i < COURSE.length; i++) {
    const [ax, az, as] = COURSE[i - 1], [bx, bz, bs, tag] = COURSE[i], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)), d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
    if (d < best) { best = d; w = widthAt(tag, as + (bs - as) * t); at = as + (bs - as) * t; }
  }
  return { d: best, w, s: at };
}
// 차가 차도 속도로 달리는 곳: 코스 · 교차로 상자 · 입구 · 주차 칸 (갈림길 가운데 섬은 빼고)
export function onCourse(x, z, clearance = 0) {
  if (clearance === 0 && onIsland(x, z)) return false;
  if (x < YARD.x0 - 1 - clearance || x > CROSS.entryX + 0.5 + clearance || z < YARD.z0 - clearance || z > YARD.z1 + clearance) return false;
  if (Math.abs(z - CROSS.z) <= ROAD_W / 2 + clearance && x >= CROSS.x - ROAD_W / 2 - clearance && x <= CROSS.entryX + clearance) return true;
  if (x >= PARKING.x0 - clearance && x <= PARKING.roadX + clearance && z <= PARKING.zs[0] + PARKING.w / 2 + clearance && z >= PARKING.zs[PARKING.zs.length - 1] - PARKING.w / 2 - clearance) return true;
  const { d, w } = courseNearest(x, z);
  return d <= w / 2 + 0.05 + clearance;
}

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
