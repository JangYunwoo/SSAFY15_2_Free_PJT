// ============================================================
//  도봉운전면허시험장 장내기능시험 코스 마당: 시험장 부지(14×10칸) 서쪽·남쪽 빈 잔디를 넓혀 한 바퀴 이어진 시험 코스로
//  - 칸: 도로를 깐 뒤 빈 잔디 → 랜드마크 구역 잔디 (나무·길가 소품이 안 들어옴) · 입구 칸은 큰 도로까지 이어 줌
//  - 코스(COURSE): 반시계로 한 방향 · 출발 → 경사로 → 신호 교차로 → 직각주차 → S자 → 가속 → 종료
//    가운데 선 점(촘촘히) + 구간 자리 · 코스 위는 차도 속도 (licenseYardScene.js 가 map.surfaceAt 을 감쌈)
//  - 게임 차 0.75 × 1.3칸 · 회전 반경 천천히 약 1.2칸, 보통 속도 약 2칸 → 도로 폭 2.2칸 (S자 1.9) · 모서리 반경 1.5~3칸
//  - 모양: licenseYardScene.js
// ============================================================
import { NX, NZ, HX, HZ, T, ZN, EX } from './mapConst.js';

export const YARD = Object.freeze({ x0: 29, x1: 52.5, z0: -127.5, z1: -91 }); // 마당 범위 (섬 좌표)
const ROAD_CLEAR = 1;

// ---------- 코스 ----------
export const ROAD_W = 2.2, S_W = 1.9;
// 경사로: 동쪽 직선 (북쪽으로 오름) · 오르막 · 꼭대기 · 내리막 길이 (칸) · 높이
export const SLOPE = Object.freeze({ x: 47.5, z0: -100.5, up: 2.5, top: 1.5, down: 2.5, h: 0.35 });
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
      for (let i = 1; i <= n; i++) { const t = i / n, off = A * Math.sin(t * Math.PI * 2); push(x + dx * L * t + px * off, z + dz * L * t + pz * off, tag); }
      x += dx * L; z += dz * L;
    }
  }
  return pts;
}

// 한 바퀴 (반시계): 남쪽 직선 서쪽 끝에서 동쪽으로 출발해 남서쪽 모서리로 돌아옴
export const COURSE = Object.freeze(trace(35, -94.5, 1, 0, [
  ['L', 9.5, 0, 'accel'], ['A', 3, 90], ['L', 13.5, 0, 'east'], ['A', 1.5, 90, 'cross'], ['A', 2, -90], ['L', 7.5, 0, 'park'],
  ['A', 3, 90], ['L', 6, 0, 'north'], ['A', 3, 90], ['S', 14, 1.6, 's'], ['L', 10.5, 0, 'west'], ['A', 3, 90],
]));
export const COURSE_LEN = COURSE[COURSE.length - 1][2];
const widthAt = (tag) => (tag === 's' ? S_W : ROAD_W);

// 코스 가운데 선까지 거리 · 그 자리의 도로 폭 (촘촘한 점이라 점 사이 선분으로 잼)
export function courseNearest(x, z) {
  let best = Infinity, w = ROAD_W, at = 0;
  for (let i = 1; i < COURSE.length; i++) {
    const [ax, az, as] = COURSE[i - 1], [bx, bz, bs, tag] = COURSE[i], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)), d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
    if (d < best) { best = d; w = widthAt(tag); at = as + (bs - as) * t; }
  }
  return { d: best, w, s: at };
}
// 차가 차도 속도로 달리는 곳: 코스 · 교차로 상자 · 입구 · 주차 칸
export function onCourse(x, z, clearance = 0) {
  if (x < YARD.x0 - 1 - clearance || x > CROSS.entryX + 0.5 + clearance || z < YARD.z0 - clearance || z > YARD.z1 + clearance) return false;
  if (Math.abs(z - CROSS.z) <= ROAD_W / 2 + clearance && x >= CROSS.x - ROAD_W / 2 - clearance && x <= CROSS.entryX + clearance) return true;
  if (x >= PARKING.x0 - clearance && x <= PARKING.roadX + clearance && z <= PARKING.zs[0] + PARKING.w / 2 + clearance && z >= PARKING.zs[PARKING.zs.length - 1] - PARKING.w / 2 - clearance) return true;
  const { d, w } = courseNearest(x, z);
  return d <= w / 2 + 0.05 + clearance;
}
// 경사로 높이 (북쪽으로 오르막 → 꼭대기 → 내리막) · 경사로 밖은 null
const smooth = (t) => t * t * (3 - 2 * t);
export function slopeHeight(x, z) {
  const S = SLOPE, half = ROAD_W / 2 + 0.3;
  if (Math.abs(x - S.x) > half) return null;
  const d = S.z0 - z, L = S.up + S.top + S.down;
  if (d <= 0 || d >= L) return null;
  return S.h * (d < S.up ? smooth(d / S.up) : d < S.up + S.top ? 1 : smooth((L - d) / S.down));
}
export const SLOPE_STOP_Z = SLOPE.z0 - SLOPE.up - SLOPE.top / 2; // 꼭대기 정지선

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
