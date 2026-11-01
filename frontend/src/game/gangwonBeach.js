// ============================================================
//  강원 아일랜드 바닷가 꾸미기 (리조트 해변 · 동글동글한 그림체)
//   A 비치 바 (남동): 흰 판자 데크 위 초가지붕 매대 둘 · 바 카운터 · 스툴 · 슬러시 기계 · 과일 · 물가 쪽 파라솔 테이블
//   B 카바나 라운지 (남서): 커튼 달린 초가 카바나 · 바다를 보는 선베드 (누우면 하늘을 보는 정자세) · 코코넛 협탁 · 등나무 의자 · 전구 줄
//   C 모닥불 라운지 (카지노 뒤 북쪽 바닷가): 통나무 소파 · 줄무늬 쿠션 · 통나무 테이블 · 횃불 · 서핑보드 · 튜브 · 디딤돌
//   D 물가 소품: 광장 모서리 횃불 · 도착 광장 위 전구 줄 · 서핑보드 · 조개 · 분홍 꽃
//  앉는 자리 · 눕는 자리는 길가 벤치와 같은 상호작용 (props.js benchSpot · engine sitOnBench) — 선베드는 lie 표시 (lieSeat.js)
//  음료 사기는 다음 작업 (지금은 꾸미기만)
// ============================================================
import * as THREE from 'three';
import { basic, U } from './toon.js';
import { Merger, vcMat } from './city.js';
import { benchSpot } from './props.js';
import { GANGWON_ISLAND } from './seoulMap.js';

const { x: IX, z: IZ } = GANGWON_ISLAND;
// 구역 자리 (섬 좌표 · 야자수는 이 둘레를 비움 — gangwonCasino.js gangwonPalms)
export const BEACH_ZONES = {
  bar: { x: IX + 24, z: IZ + 17, r: 11 },     // A 비치 바 (남동)
  cabana: { x: IX - 24, z: IZ + 17, r: 11 },  // B 카바나 라운지 (남서)
  bonfire: { x: IX, z: IZ - 25, r: 10 },      // C 모닥불 라운지 (북쪽)
};
export const inBeachZone = (x, z, m = 0) => Object.values(BEACH_ZONES).some((b) => Math.hypot(x - b.x, z - b.z) < b.r + m);

// 색
const STRAW = '#d2aa6c', STRAW_DK = '#b98d52', STRAW_LT = '#e2c088', BAMBOO = '#d8bb84', BAMBOO_DK = '#b8975e';
const PLANK = '#f2ebde', PLANK_DK = '#e4d9c6', WOOD = '#d9b27a', WOOD_DK = '#a8794a', LOG = '#6b4630', LOG_LT = '#8a6040';
const WHITE = '#fbf6ec', CUSHION = '#a7d98a', CUSHION_DK = '#86c06a', LILAC = '#b9b0dc', NAVY = '#4b4f9a', CREAM = '#f3ead2';

// 구역 하나: (cx, cz) 에서 ry 만큼 돌린 그룹 · M 은 그룹 안 좌표 · 앉는 자리 · 충돌 · 불빛은 섬 좌표로 바꿔 등록
export function zone(world, cx, cz, ry, lights) {
  const M = new Merger(), c = Math.cos(ry), s = Math.sin(ry);
  const at = (lx, lz) => [cx + lx * c + lz * s, cz - lx * s + lz * c];
  const z = {
    M,
    at,
    seat(lx, lz, lry, seatH, seats, opts = {}) { const [wx, wz] = at(lx, lz); const it = benchSpot(wx, wz, ry + lry, seatH, seats, opts); if (opts.lie) Object.assign(it, { lie: true }); world.interactables.push(it); return it; },
    col(lx, lz, r) { const [wx, wz] = at(lx, lz); world.addCollider({ type: 'c', x: wx, z: wz, r }); },
    bulb(lx, y, lz, color = '#fff1c4') { const [wx, wz] = at(lx, lz); lights.bulbs.push([wx, y, wz, color]); },
    flame(lx, y, lz) { const [wx, wz] = at(lx, lz); lights.flames.push([wx, y, wz]); world.glowSpots?.push([wx, 0.4, wz, 2.2, '#ffb25c', [wx, wz]]); },
    done() { const g = M.build(vcMat()); g.position.set(cx, 0, cz); g.rotation.y = ry; g.castShadow = true; g.receiveShadow = true; world.scene.add(g); },
  };
  return z;
}

// ---- 조각들 (그룹 안 좌표 · 앞 = +z) ----
// 흰 판자 데크 (w × d · 판자 사이 살짝 틈)
function deck(M, x, z, w, d, ry = 0) {
  const n = Math.round(d / 0.36);
  for (let i = 0; i < n; i++) {
    const lz = -d / 2 + (i + 0.5) * (d / n), c = Math.cos(ry), s = Math.sin(ry);
    M.box(w, 0.08, d / n - 0.04, i % 2 ? PLANK : PLANK_DK, x + lz * s, 0.04, z + lz * c, ry);
  }
}
// 초가지붕: 층층이 쌓인 네모 짚단 (아래가 넓고 끝이 둥글게 처짐) + 꼭대기 짚 다발
function thatch(M, x, y, z, w, d, ry = 0) {
  const tiers = [[1.0, 0.34, STRAW_DK], [0.82, 0.32, STRAW], [0.62, 0.3, STRAW_LT], [0.42, 0.28, STRAW]];
  let yy = y;
  for (const [k, h, col] of tiers) {
    M.box(w * k, h, d * k, col, x, yy + h / 2, z, ry);
    M.box(w * k + 0.12, 0.08, d * k + 0.12, STRAW_DK, x, yy + 0.04, z, ry); // 처마 끝 짚 테
    yy += h * 0.86;
  }
  M.box(w * 0.28, 0.22, d * 0.5, STRAW_LT, x, yy + 0.1, z, ry);
}
// 대나무 기둥
const post = (M, x, z, h) => { M.cyl(0.09, 0.1, h, BAMBOO, x, h / 2, z, 8); for (let y = 0.5; y < h; y += 0.7) M.cyl(0.105, 0.105, 0.05, BAMBOO_DK, x, y, z, 8); };
// 흰 판자 카운터 (앞에 세로 판자 줄 · 위는 나무 상판)
function counter(M, x, z, w, ry = 0, h = 0.95) {
  M.box(w, h - 0.06, 0.55, WHITE, x, (h - 0.06) / 2, z, ry);
  const c = Math.cos(ry), s = Math.sin(ry);
  for (let i = 1; i < Math.round(w / 0.22); i++) { const lx = -w / 2 + i * (w / Math.round(w / 0.22)); M.box(0.02, h - 0.2, 0.02, PLANK_DK, x + lx * c + 0.28 * s, (h - 0.06) / 2, z - lx * s + 0.28 * c, ry); }
  M.box(w + 0.12, 0.08, 0.68, WOOD, x, h, z, ry);
}
// 슬러시 기계 (세 칸 · 초록 · 노랑 · 분홍)
function slush(M, x, y, z, ry = 0) {
  const c = Math.cos(ry), s = Math.sin(ry);
  M.box(0.75, 0.16, 0.38, WHITE, x, y + 0.08, z, ry);
  ['#a8e08a', '#ffe28a', '#ffb3c4'].forEach((col, i) => { const lx = (i - 1) * 0.24; M.box(0.2, 0.36, 0.3, col, x + lx * c, y + 0.34, z - lx * s, ry); });
  M.box(0.75, 0.06, 0.38, '#e8e2d6', x, y + 0.55, z, ry);
}
const fruitBowl = (M, x, y, z) => { M.cyl(0.2, 0.14, 0.1, WOOD_DK, x, y + 0.05, z, 10); for (const [dx, dz, col] of [[-0.07, 0, '#ff6b6b'], [0.07, 0.02, '#ffd166'], [0, -0.07, '#9bd36a'], [0.02, 0.07, '#ff9a5c']]) M.sphere(0.075, col, x + dx, y + 0.14, z + dz); };
const drink = (M, x, y, z, col = '#ff8a7a') => { M.cyl(0.05, 0.035, 0.16, col, x, y + 0.08, z, 8); M.cyl(0.006, 0.006, 0.12, '#ffffff', x + 0.02, y + 0.2, z, 4); M.sphere(0.03, '#ffd166', x - 0.04, y + 0.17, z); };
export const coconutDrink = (M, x, y, z) => { M.sphere(0.13, '#8fbf4a', x, y + 0.12, z, 1, 0.9, 1); M.sphere(0.06, '#ff7aa8', x + 0.06, y + 0.25, z); M.cyl(0.006, 0.006, 0.14, '#ffffff', x - 0.03, y + 0.27, z, 4); };
// 통나무 스툴 (앉는 높이 0.45)
const stump = (M, x, z) => { M.cyl(0.24, 0.27, 0.42, '#c79a62', x, 0.21, z, 12); M.cyl(0.23, 0.23, 0.04, '#ead2a6', x, 0.43, z, 12); };
// 바 의자 (높은 스툴 · 앉는 높이 0.62)
const barStool = (M, x, z) => { M.cyl(0.04, 0.06, 0.58, '#f4efe6', x, 0.29, z, 8); M.cyl(0.19, 0.19, 0.06, WOOD, x, 0.61, z, 12); M.cyl(0.16, 0.16, 0.02, '#f4efe6', x, 0.02, z, 12); };
// 파라솔 테이블
export function umbrellaTable(M, x, z) {
  M.cyl(0.42, 0.42, 0.05, WOOD, x, 0.72, z, 16); M.cyl(0.05, 0.06, 0.72, WOOD_DK, x, 0.36, z, 8); M.cyl(0.22, 0.22, 0.03, WOOD_DK, x, 0.02, z, 10);
  M.cyl(0.025, 0.025, 2.1, '#f4efe6', x, 1.05, z, 6);
  M.geom(new THREE.ConeGeometry(1.15, 0.45, 10, 1, true).toNonIndexed(), CREAM, x, 2.0, z); M.sphere(0.05, WOOD_DK, x, 2.24, z);
}
// 접이식 의자 (앉는 높이 0.42 · 앞 = ry)
function folding(M, x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry), p = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  for (const lx of [-0.22, 0.22]) for (const lz of [-0.18, 0.18]) { const [px, pz] = p(lx, lz); M.box(0.04, 0.42, 0.04, WOOD_DK, px, 0.21, pz, ry); }
  M.box(0.48, 0.04, 0.4, '#e9e4d0', x, 0.42, z, ry);
  const [bx, bz] = p(0, -0.2); M.box(0.48, 0.28, 0.03, '#e9e4d0', bx, 0.66, bz, ry, -0.12);
}
// 선베드 (길이 1.9 · 앞 = +z 발 쪽, 뒤 등받이 · 누운 높이 0.32)
export function lounger(M, x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry), p = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  for (const lx of [-0.3, 0.3]) { const [a, b] = p(lx, 0.1); M.box(0.06, 0.08, 1.5, WOOD_DK, a, 0.24, b, ry); }
  for (const [lx, lz] of [[-0.3, 0.75], [0.3, 0.75], [-0.3, -0.5], [0.3, -0.5]]) { const [a, b] = p(lx, lz); M.box(0.06, 0.24, 0.06, WOOD_DK, a, 0.12, b, ry); }
  const [mx, mz] = p(0, 0.2); M.box(0.62, 0.08, 1.3, CUSHION, mx, 0.3, mz, ry);
  for (let i = -2; i <= 2; i++) { const [a, b] = p(0, 0.2 + i * 0.26); M.box(0.63, 0.012, 0.03, CUSHION_DK, a, 0.345, b, ry); }
  const [hx, hz] = p(0, -0.62); M.box(0.62, 0.08, 0.6, CUSHION, hx, 0.42, hz, ry, -0.45); // 등받이 (살짝 세움)
}
// 등나무 공작 의자 (부채꼴 등받이 · 앉는 높이 0.45)
function peacock(M, x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry), p = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  M.cyl(0.22, 0.28, 0.42, '#b88a52', x, 0.21, z, 12);
  M.cyl(0.3, 0.3, 0.06, CUSHION, x, 0.45, z, 12);
  const [bx, bz] = p(0, -0.26); M.geom(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 18, 1, false, -Math.PI / 2, Math.PI).toNonIndexed(), '#c99a63', bx, 0.85, bz, ry, 1, 1, 1, Math.PI / 2, 0);
}
// 통나무 소파 (폭 2 · 앞 = ry · 앉는 높이 0.42) + 줄무늬 쿠션 셋
function logSofa(M, x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry), p = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  for (const lx of [-1.05, 1.05]) { const [a, b] = p(lx, 0); M.cyl(0.12, 0.12, 0.75, LOG, a, 0.37, b, 10); M.cyl(0.13, 0.13, 0.04, LOG_LT, a, 0.76, b, 10); }
  const [mx, mz] = p(0, 0); M.box(2.0, 0.26, 0.7, LOG, mx, 0.2, mz, ry);
  M.box(1.95, 0.12, 0.66, LILAC, mx, 0.38, mz, ry);
  const [bx, bz] = p(0, -0.32); M.box(2.0, 0.42, 0.14, LOG, bx, 0.55, bz, ry);
  for (const lx of [-0.62, 0, 0.62]) {
    const [a, b] = p(lx, -0.18);
    for (let k = 0; k < 5; k++) M.box(0.11, 0.4, 0.14, k % 2 ? NAVY : '#f4f2fb', a + (k - 2) * 0.11 * c, 0.66, b - (k - 2) * 0.11 * s, ry, -0.15);
  }
}
// 횃불 (대나무 막대 + 바구니 · 불꽃은 따로 그려 흔들림)
export function tikiTorch(Z, lx, lz) {
  const M = Z.M;
  M.cyl(0.045, 0.055, 1.5, BAMBOO_DK, lx, 0.75, lz, 8);
  M.cyl(0.12, 0.07, 0.2, '#8a5a33', lx, 1.58, lz, 8);
  Z.flame(lx, 1.72, lz);
}
// 전구 줄: 두 기둥 사이로 처진 줄 + 전구 n 개
export function stringLights(Z, ax, az, bx, bz, h = 2.4, n = 9) {
  const M = Z.M;
  for (const [x, z] of [[ax, az], [bx, bz]]) { M.cyl(0.05, 0.06, h + 0.1, BAMBOO, x, (h + 0.1) / 2, z, 8); }
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = ax + (bx - ax) * u, z = az + (bz - az) * u, y = h - 0.45 * 4 * u * (1 - u);
    if (i > 0 && i < n) Z.bulb(x, y - 0.1, z);
    if (i < n) { const u2 = (i + 1) / n, x2 = ax + (bx - ax) * u2, z2 = az + (bz - az) * u2, y2 = h - 0.45 * 4 * u2 * (1 - u2); M.box(Math.hypot(x2 - x, z2 - z), 0.015, 0.015, '#5a4a3a', (x + x2) / 2, (y + y2) / 2, (z + z2) / 2, -Math.atan2(z2 - z, x2 - x), 0, Math.atan2(y2 - y, Math.hypot(x2 - x, z2 - z))); }
  }
}
const surfboard = (M, x, z, ry, col = '#ff7a59', stripe = '#ffffff') => { M.sphere(1, col, x, 0.85, z, 0.24, 0.85, 0.05); M.box(0.06, 1.5, 0.055, stripe, x, 0.85, z, ry); M.box(0.5, 0.05, 0.3, WOOD_DK, x, 0.05, z + 0.1, ry); };
const lifeRing = (M, x, z) => { for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; M.geom(new THREE.TorusGeometry(0.3, 0.09, 6, 4, Math.PI / 4).toNonIndexed(), i % 2 ? '#e94d4d' : '#ffffff', x, 0.09, z, a, 1, 1, 1, Math.PI / 2, 0); } };
const shell = (M, x, z, col = '#fff6ee') => M.sphere(0.12, col, x, 0.04, z, 1, 0.45, 0.8);
export const flowers = (M, x, z) => { for (let i = 0; i < 3; i++) { const a = i * 2.1; M.cyl(0.012, 0.012, 0.3, '#5f9a4a', x + Math.cos(a) * 0.12, 0.15, z + Math.sin(a) * 0.12, 4); M.sphere(0.09, i % 2 ? '#ff8fb1' : '#ff6f9c', x + Math.cos(a) * 0.12, 0.33, z + Math.sin(a) * 0.12, 1, 0.8, 1); } };
export const plant = (M, x, z) => { M.cyl(0.2, 0.15, 0.32, '#b07a4a', x, 0.16, z, 10); for (let i = 0; i < 6; i++) { const a = i * 1.05; M.sphere(0.2, i % 2 ? '#4f9a4a' : '#3f8a40', x + Math.cos(a) * 0.14, 0.5, z + Math.sin(a) * 0.14, 0.6, 1.1, 0.35); } };

// ---- 구역 ----
// A 비치 바: 데크 위 매대 둘 (뒤 = 북쪽 카지노 쪽) · 앞 카운터와 스툴 · 물가 쪽 파라솔 테이블 둘
function beachBar(world, lights) {
  const b = BEACH_ZONES.bar, Z = zone(world, b.x, b.z, Math.PI / 2, lights) /* 앞(+z)이 동쪽 바다 · 해안과 나란히 */, M = Z.M;
  deck(M, 0, -0.5, 12, 8);
  for (const sx of [-2.8, 2.8]) {
    for (const [px, pz] of [[sx - 2, -4], [sx + 2, -4], [sx - 2, -1.2], [sx + 2, -1.2]]) post(M, px, pz, 2.4);
    thatch(M, sx, 2.4, -2.6, 5.2, 4.0);
    M.box(4.2, 0.9, 0.5, WOOD, sx, 0.45, -3.6); // 뒤 선반
    Z.col(sx - 1.4, -3.4, 0.7); Z.col(sx + 1.4, -3.4, 0.7);
  }
  slush(M, -3.6, 0.9, -3.6); fruitBowl(M, -1.8, 0.9, -3.6); M.cyl(0.12, 0.1, 0.4, '#f4efe6', 2.0, 1.1, -3.6, 10); slush(M, 3.8, 0.9, -3.6);
  // 앞 카운터 (두 칸) + 스툴
  counter(M, -2.8, -0.6, 4.4); counter(M, 2.8, -0.6, 4.4);
  for (const sx of [-2.8, 2.8]) { Z.col(sx - 1.2, -0.6, 0.6); Z.col(sx, -0.6, 0.6); Z.col(sx + 1.2, -0.6, 0.6); }
  drink(M, -3.8, 0.99, -0.6); drink(M, -1.9, 0.99, -0.6, '#ffd166'); drink(M, 2.0, 0.99, -0.6, '#9fd3ff'); fruitBowl(M, 3.6, 0.99, -0.6);
  const stools = [-4.2, -2.8, -1.4, 1.4, 2.8, 4.2];
  for (const sx of stools) { barStool(M, sx, 0.25); Z.seat(sx, 0.25, Math.PI, 0.62, [0], { label: '스툴에 앉기' }); }
  // 데크 앞 가장자리 통나무 스툴 + 파라솔 테이블 (물가 쪽)
  for (const [tx, tz] of [[-3.2, 4.8], [3.2, 5.2]]) {
    umbrellaTable(M, tx, tz); Z.col(tx, tz, 0.5);
    for (const [cx, cz, cry] of [[tx - 0.95, tz, Math.PI / 2], [tx + 0.95, tz, -Math.PI / 2]]) {
      folding(M, cx, cz, cry);
      const [wx, wz] = Z.at(tx, tz);
      Z.seat(cx, cz, cry, 0.42, [0], { label: '의자에 앉기', table: [wx, wz] });
    }
  }
  drink(M, -3.2, 0.74, 4.8, '#ff8a7a'); coconutDrink(M, 3.2, 0.74, 5.2);
  plant(M, 5.6, -3.9); plant(M, -5.6, -3.9); flowers(M, 6.2, 2.5); flowers(M, -6.2, 2.0); shell(M, 1.0, 6.5); shell(M, -1.2, 6.9, '#ffd9e2');
  tikiTorch(Z, -6.0, 3.2); tikiTorch(Z, 6.0, 3.2);
  stringLights(Z, -5.8, -4.6, 5.8, -4.6, 3.2, 12);
  Z.done();
}
// B 카바나 라운지: 데크 위 카바나 (커튼) · 등나무 의자 둘과 작은 테이블 · 데크 앞 모래에 선베드 셋 (바다 = 남쪽을 봄)
function cabana(world, lights) {
  const b = BEACH_ZONES.cabana, Z = zone(world, b.x, b.z, -Math.PI / 2, lights) /* 앞(+z)이 서쪽 바다 · 해안과 나란히 */, M = Z.M;
  deck(M, 0, -2.0, 11, 6);
  // 카바나 (왼쪽 · 커튼 둘)
  for (const [px, pz] of [[-5.0, -4.6], [-1.6, -4.6], [-5.0, -1.4], [-1.6, -1.4]]) post(M, px, pz, 2.5);
  thatch(M, -3.3, 2.5, -3.0, 4.4, 4.0);
  M.box(3.6, 0.06, 0.06, BAMBOO_DK, -3.3, 2.35, -1.4);
  for (const cx of [-4.5, -2.1]) { M.box(1.0, 2.2, 0.05, '#bfe3a2', cx, 1.25, -1.35); for (let k = 0; k < 4; k++) M.sphere(0.12, '#e4f5d6', cx - 0.3 + k * 0.2, 0.6 + (k % 2) * 0.9, -1.3, 1, 1, 0.2); }
  M.box(3.2, 0.3, 2.6, WHITE, -3.3, 0.2, -3.2); M.box(3.0, 0.12, 2.4, CUSHION, -3.3, 0.41, -3.2); // 카바나 안 평상
  Z.col(-3.3, -3.0, 1.6);
  Z.seat(-3.3, -3.2, 0, 0.47, [-0.7, 0.7], { label: '카바나에 앉기' });
  // 등나무 의자 둘 + 작은 테이블 (오른쪽 · 화분 상자)
  peacock(M, 1.6, -2.6, 0); peacock(M, 4.2, -2.6, 0);
  M.cyl(0.36, 0.36, 0.05, WOOD_DK, 2.9, 0.62, -2.4, 12); M.cyl(0.05, 0.05, 0.6, WOOD_DK, 2.9, 0.3, -2.4, 6); coconutDrink(M, 2.9, 0.64, -2.4);
  for (const [cx, cry] of [[1.6, 0], [4.2, 0]]) { Z.col(cx - 0.12 * Math.sin(cry), -2.6 - 0.12 * Math.cos(cry), 0.36); Z.seat(cx, -2.6, cry, 0.47, [0], { label: '의자에 앉기' }); }
  M.box(0.8, 0.7, 0.8, WOOD, 0.0, 0.35, -4.3); plant(M, 0.0, -4.3); Z.col(0.0, -4.3, 0.5);
  stringLights(Z, 0.6, -4.9, 5.2, -4.9, 2.8, 8);
  // 선베드 셋 (모래 · 남쪽 바다를 봄) + 코코넛 협탁
  for (const lx of [-3.6, -1.2, 1.2]) {
    lounger(M, lx, 3.0, 0); Z.col(lx, 2.55, 0.38); Z.col(lx, 3.25, 0.38);
    Z.seat(lx, 3.1, 0, 0.36, [0], { label: '선베드에 눕기', lie: true });
  }
  M.cyl(0.24, 0.2, 0.42, '#7a9a4a', 0.0, 0.21, 3.0, 10); coconutDrink(M, 0.0, 0.42, 3.0); Z.col(0.0, 3.0, 0.3);
  M.cyl(0.24, 0.2, 0.42, '#7a9a4a', -2.4, 0.21, 3.0, 10); coconutDrink(M, -2.4, 0.42, 3.0); Z.col(-2.4, 3.0, 0.3);
  tikiTorch(Z, 5.2, 1.0); tikiTorch(Z, -5.6, 1.0); flowers(M, 4.6, 3.2); shell(M, 3.4, 5.0); shell(M, -4.8, 5.4, '#ffd9e2');
  Z.done();
}
// C 모닥불 라운지: 통나무 테이블을 둘러싼 통나무 소파 셋 · 횃불 · 서핑보드 · 튜브 · 광장 쪽 디딤돌
function bonfire(world, lights) {
  const b = BEACH_ZONES.bonfire, Z = zone(world, b.x, b.z, 0, lights), M = Z.M;
  // 통나무 테이블 (나이테 상판) + 주전자 · 초 · 화분 · 줄무늬 매트
  M.cyl(1.05, 1.0, 0.16, LOG_LT, 0, 0.6, 0, 20); M.cyl(1.0, 1.0, 0.02, '#c79a62', 0, 0.69, 0, 20); M.cyl(0.6, 0.6, 0.021, '#b98a54', 0, 0.695, 0, 18);
  for (const [lx, lz] of [[-0.45, -0.3], [0.45, 0.3]]) M.cyl(0.22, 0.25, 0.52, LOG, lx, 0.26, lz, 10);
  for (let k = 0; k < 5; k++) M.box(0.12, 0.012, 0.55, k % 2 ? NAVY : '#f4f2fb', -0.2 + k * 0.12, 0.71, 0.1);
  M.sphere(0.16, '#f4f2ea', 0.25, 0.86, 0.05, 1, 0.85, 1); M.cyl(0.02, 0.02, 0.12, '#f4f2ea', 0.42, 0.88, 0.05, 6); // 주전자
  M.cyl(0.08, 0.08, 0.18, '#fff6dc', -0.45, 0.8, -0.2, 10); Z.flame(-0.45, 0.94, -0.2); // 초
  plant(M, -0.35, 0.45);
  Z.col(0, 0, 0.95);
  // 소파 셋 (테이블을 봄)
  for (const [lx, lz, lry] of [[0, -2.6, 0], [-2.7, 0.3, Math.PI / 2], [2.7, 0.3, -Math.PI / 2]]) {
    logSofa(M, lx, lz, lry);
    const c = Math.cos(lry), s = Math.sin(lry);
    for (const k of [-0.8, 0, 0.8]) Z.col(lx + k * c - 0.15 * s, lz - k * s - 0.15 * c, 0.38); // 등받이 쪽으로 (앞은 일어설 자리)
    Z.seat(lx, lz, lry, 0.44, [-0.6, 0, 0.6], { label: '소파에 앉기' });
  }
  tikiTorch(Z, -3.4, -2.6); tikiTorch(Z, 3.4, -2.6); tikiTorch(Z, 0, 3.2);
  surfboard(M, 4.6, -1.4, 0, '#5aa9e6'); surfboard(M, 5.3, -1.4, 0, '#f4f2fb', NAVY); lifeRing(M, -4.2, 2.6); Z.col(4.9, -1.2, 0.5);
  // 디딤돌: 테이블 앞 → 남쪽 카지노 뒤 광장으로
  for (let i = 0; i < 8; i++) { const lz = 3.6 + i * 0.9, lx = 0; M.cyl(0.32 + (i % 3) * 0.06, 0.34 + (i % 3) * 0.06, 0.05, '#c9c3dc', lx, 0.03, lz, 10); }
  shell(M, -2.0, 4.0); shell(M, 2.6, 3.4, '#ffd9e2'); flowers(M, -5.0, -1.2); flowers(M, 5.6, 1.8);
  Z.done();
}
// D 물가 소품: 광장 모서리 횃불 · 도착 광장 위 전구 줄 · 서핑보드 · 튜브 · 조개 · 꽃 (섬 좌표 그대로)
function shoreProps(world, lights) {
  const Z = zone(world, IX, IZ, 0, lights), M = Z.M;
  for (const [lx, lz] of [[-18.5, 9], [18.5, 9], [-18.5, 31], [18.5, 31]]) tikiTorch(Z, lx, lz);
  stringLights(Z, -11.5, 33.4, 11.5, 33.4, 2.8, 14); // 도착 광장 위 (선착장 바로 앞)
  surfboard(M, -29, 24, 0, '#ff7a59'); surfboard(M, 31, 22, 0, '#ffd166'); Z.col(-29, 24, 0.4); Z.col(31, 22, 0.4);
  lifeRing(M, 28, 26); lifeRing(M, -14, -27);
  for (const [lx, lz, col] of [[-20, 28, '#fff6ee'], [21, 30, '#ffd9e2'], [-33, 5, '#fff6ee'], [34, 6, '#ffd9e2'], [-12, -30, '#fff6ee'], [14, -31, '#ffd9e2']]) shell(M, lx, lz, col);
  for (const [lx, lz] of [[-36, -2], [37, -1], [-22, 30], [22, 31.5], [-9, -31], [10, -30.5]]) flowers(M, lx, lz);
  Z.done();
}

// more: 같은 전구 · 횃불을 쓰는 다른 구역 (수영장 gangwonPool.js) — (world, lights) 로 부름
export function buildGangwonBeach(world, more = []) {
  const lights = { bulbs: [], flames: [] };
  beachBar(world, lights); cabana(world, lights); bonfire(world, lights); shoreProps(world, lights);
  for (const build of more) build(world, lights);
  // 전구 (낮엔 하얀 유리알 · 밤엔 노랗게 빛남) · 횃불 불꽃 (밤에 켜지고 흔들림)
  const bulbMat = basic({ color: '#f4efe2' }); bulbMat.defines = { NO_GRADE: '' };
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), bulbMat, lights.bulbs.length), o = new THREE.Object3D();
  lights.bulbs.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.updateMatrix(); bulbs.setMatrixAt(i, o.matrix); });
  world.scene.add(bulbs);
  for (const [x, y, z] of lights.bulbs.filter((_, i) => i % 3 === 1)) world.glowSpots?.push([x, y, z, 1.4, '#ffe2a0', [x, z]]);
  const flameMat = basic({ color: '#ffb347', transparent: true, opacity: 0.95 }); flameMat.defines = { NO_GRADE: '' };
  const flames = new THREE.InstancedMesh(new THREE.ConeGeometry(0.1, 0.32, 7).translate(0, 0.16, 0), flameMat, lights.flames.length);
  flames.frustumCulled = false; world.scene.add(flames);
  const dayBulb = new THREE.Color('#f4efe2'), nightBulb = new THREE.Color('#ffd76a');
  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t, player) => {
    if (player && Math.hypot(player.x - IX, player.z - IZ) > 90) return;
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.25, 0.75);
    bulbMat.color.copy(dayBulb).lerp(nightBulb, k);
    lights.flames.forEach(([x, y, z], i) => {
      const f = k < 0.05 ? 0.001 : (0.8 + 0.25 * Math.sin(t * 11 + i * 2.3) + 0.12 * Math.sin(t * 23 + i)) * (0.4 + 0.6 * k);
      o.position.set(x, y, z); o.scale.set(f * 0.9, f, f * 0.9); o.updateMatrix(); flames.setMatrixAt(i, o.matrix);
    });
    flames.instanceMatrix.needsUpdate = true;
  });
}
