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
export const FLAME_GLOW_LIFT = 0.15; // 불꽃 빛 번짐: 불꽃 밑동(y)에서 이만큼 위 · 원뿔 불꽃(높이 0.32) 가운데쯤
// 구역 자리 (섬 좌표 · 야자수는 이 둘레를 비움 — gangwonCasino.js gangwonPalms)
export const BEACH_ZONES = {
  bar: { x: IX + 24, z: IZ + 17, r: 11 },     // A 비치 바 (남동)
  cabana: { x: IX - 24, z: IZ + 17, r: 11 },  // B 카바나 라운지 (남서)
  bonfire: { x: IX, z: IZ - 25, r: 10 },      // C 모닥불 라운지 (북쪽)
  spa: { x: IX + 20, z: IZ - 19, r: 6.5 },     // 온탕 둘 (클럽과 모닥불 사이 북동쪽 · gangwonSpa.js)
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
    // 빛 번짐은 불꽃 높이에 (예전엔 높이 0.4 로 고정돼 횃불 불이 바닥에 떨어진 것처럼 보였음 · 2026-11-06)
    flame(lx, y, lz) { const [wx, wz] = at(lx, lz); lights.flames.push([wx, y, wz]); world.glowSpots?.push([wx, y + FLAME_GLOW_LIFT, wz, 1.6, '#ffb25c', [wx, wz]]); },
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
export const coconutDrink = (M, x, y, z) => { M.sphere(0.13, '#8fbf4a', x, y + 0.12, z, 1, 0.9, 1); M.sphere(0.06, '#ff7aa8', x + 0.06, y + 0.25, z); M.cyl(0.006, 0.006, 0.14, '#ffffff', x - 0.03, y + 0.27, z, 4); };
// 통나무 스툴 (앉는 높이 0.45)
const stump = (M, x, z) => { M.cyl(0.24, 0.27, 0.42, '#c79a62', x, 0.21, z, 12); M.cyl(0.23, 0.23, 0.04, '#ead2a6', x, 0.43, z, 12); };
// 바 의자 (높은 스툴 · 앉는 높이 0.62)
// 파라솔 테이블
export function umbrellaTable(M, x, z) {
  M.cyl(0.42, 0.42, 0.05, WOOD, x, 0.72, z, 16); M.cyl(0.05, 0.06, 0.72, WOOD_DK, x, 0.36, z, 8); M.cyl(0.22, 0.22, 0.03, WOOD_DK, x, 0.02, z, 10);
  M.cyl(0.025, 0.025, 2.1, '#f4efe6', x, 1.05, z, 6);
  M.geom(new THREE.ConeGeometry(1.15, 0.45, 10, 1, true).toNonIndexed(), CREAM, x, 2.0, z); M.sphere(0.05, WOOD_DK, x, 2.24, z);
}
// 흰 판자 카운터 (앞에 세로 판자 줄 · 위는 나무 상판) — 바 옆 주스 스탠드 (장식)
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
// 선베드 (길이 1.9 · 앞 = +z 발 쪽, 뒤 등받이 · 누운 높이 0.32)
//  look: { cushion, cushionDk, frame, stripe } — 기본은 초록 쿠션 · 흰 선베드는 LOUNGER_WHITE
export const LOUNGER_WHITE = { cushion: '#fbf8f1', cushionDk: '#e9e2d4', frame: '#d9c4a0', stripe: null };
export const LOUNGER_STRIPE = { cushion: '#fbf3dc', cushionDk: '#e8dcb8', frame: '#c99a63', stripe: '#f2cf5c' };
export function lounger(M, x, z, ry, look = {}) {
  const L = { cushion: CUSHION, cushionDk: CUSHION_DK, frame: WOOD_DK, stripe: null, ...look };
  const c = Math.cos(ry), s = Math.sin(ry), p = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  for (const lx of [-0.3, 0.3]) { const [a, b] = p(lx, 0.1); M.box(0.06, 0.08, 1.5, L.frame, a, 0.24, b, ry); }
  for (const [lx, lz] of [[-0.3, 0.75], [0.3, 0.75], [-0.3, -0.5], [0.3, -0.5]]) { const [a, b] = p(lx, lz); M.box(0.06, 0.24, 0.06, L.frame, a, 0.12, b, ry); }
  { const [a, b] = p(0, 0.85); M.box(0.66, 0.06, 0.06, L.frame, a, 0.26, b, ry); } // 발 쪽 가로대
  const [mx, mz] = p(0, 0.2); M.box(0.62, 0.09, 1.3, L.cushion, mx, 0.3, mz, ry);
  for (let i = -2; i <= 2; i++) { const [a, b] = p(0, 0.2 + i * 0.26); M.box(0.63, 0.012, 0.03, L.cushionDk, a, 0.348, b, ry); }
  if (L.stripe) for (let i = -2; i <= 2; i += 2) { const [a, b] = p(0, 0.2 + i * 0.26 + 0.13); M.box(0.63, 0.013, 0.12, L.stripe, a, 0.349, b, ry); }
  for (let i = -2; i < 2; i++) for (const lx of [-0.15, 0.15]) { const [a, b] = p(lx, 0.33 + i * 0.26); M.sphere(0.018, L.cushionDk, a, 0.35, b); } // 단추
  const [hx, hz] = p(0, -0.62); M.box(0.62, 0.09, 0.6, L.cushion, hx, 0.42, hz, ry, -0.45); // 등받이 (살짝 세움)
  const [kx, kz] = p(0, -0.78); M.geom(new THREE.CapsuleGeometry(0.08, 0.42, 4, 8).toNonIndexed(), L.cushionDk, kx, 0.57, kz, ry, 1, 1, 1, 0, Math.PI / 2); // 목 베개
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
// A 비치 바 (참고: 해변 주스 바): 낡은 흰 판자를 엇갈려 깐 데크 위 초가 키오스크 둘
//  키오스크 = 둥글게 말린 짚 처마가 층층이 쌓인 초가지붕 + 꼭대기 엮은 짚 다발 · 대나무 기둥
//          + 앞 모서리를 깎은 흰 카운터 (판 무늬) · 그 위 가는 흰 기둥과 나무 차양 (아래로 물결 장식)
//          + 블렌더 · 과일 바구니 · 파르페 · 주스 팩 · 두 키오스크 사이 나무 장 위 슬러시 기계
//  앞에 통나무 의자 (앉기) · 바다 쪽 카페: 판자 위 파라솔 테이블 둘 + 캔버스 감독 의자 · 커피 · 화분 · 책
//  둘레: 큰 조개 · 분홍 프로테아 · 아네모네 · 바닥 등 · 자갈
const BAR = { straw: '#cfae7f', strawLt: '#e0c497', strawDk: '#b18f60', straw2: '#c6a271', white: '#f7f3ea', whiteDk: '#e6dfd1', plank: ['#f3efe8', '#e9e4dc', '#f8f6f1', '#dcd6ce', '#efe9e1'], wood: '#d8b07a', woodDk: '#b78a55', canvas: '#ece6cf' };
const RNG = (i, k = 0) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
// 낡은 흰 판자 데크: 앞뒤로 긴 판자를 엇갈려 (길이 · 끝이 들쭉날쭉 · 판마다 흰 · 회색빛이 조금씩)
function plankDeck(M, x, z, w, d, seed = 0) {
  const n = Math.round(w / 0.42);
  for (let i = 0; i < n; i++) {
    const lx = x - w / 2 + (i + 0.5) * (w / n), r = RNG(i, seed);
    const len = d * (0.78 + 0.3 * RNG(i, seed + 1)), off = (RNG(i, seed + 2) - 0.5) * d * 0.25;
    M.box(w / n - 0.06, 0.07 + 0.02 * r, len, BAR.plank[(i * 3 + seed) % 5], lx, 0.035, z + off);
    if (r > 0.6) M.box(0.02, 0.071 + 0.02 * r, len * 0.5, '#d2ccc4', lx + 0.08, 0.04, z + off); // 나뭇결
  }
}
// 둥글게 말린 짚 처마 층 (네 변 끝이 원기둥처럼 말림 · 위로 갈수록 작게) + 짚 결 + 꼭대기 엮은 짚 다발
function softThatch(M, x, y, z, w, d) {
  const tiers = [[1.0, BAR.strawDk], [0.84, BAR.straw2], [0.68, BAR.straw], [0.52, BAR.strawLt]];
  let yy = y;
  tiers.forEach(([k, col], ti) => {
    const tw = w * k, td = d * k, R = 0.2 - ti * 0.02;
    M.box(tw - 2 * R, 0.3, td - 2 * R, col, x, yy + 0.2, z);
    for (const sz of [-1, 1]) M.geom(new THREE.CapsuleGeometry(R, tw - 2 * R, 4, 10).toNonIndexed(), col, x, yy + R, z + sz * (td / 2 - R), 0, 1, 1, 1, 0, Math.PI / 2);
    for (const sx of [-1, 1]) M.geom(new THREE.CapsuleGeometry(R, td - 2 * R, 4, 10).toNonIndexed(), col, x + sx * (tw / 2 - R), yy + R, z, 0, 1, 1, 1, Math.PI / 2, 0);
    for (let i = 0; i < Math.round(tw / 0.22); i++) { // 처마 아래 짚 결 (앞 · 뒤)
      const lx = x - tw / 2 + 0.3 + i * 0.22;
      if (lx > x + tw / 2 - 0.3) break;
      for (const sz of [-1, 1]) M.box(0.03, 0.16, 0.03, BAR.strawDk, lx, yy + 0.06, z + sz * (td / 2 + 0.005));
    }
    yy += 0.34;
  });
  // 꼭대기: 앞뒤로 누운 짚 다발 셋 + 엮은 띠
  for (const dz of [-0.28, 0, 0.28]) M.geom(new THREE.CapsuleGeometry(0.15, w * 0.34, 4, 10).toNonIndexed(), BAR.strawLt, x, yy + 0.12, z + dz, 0, 1, 1, 1, 0, Math.PI / 2);
  for (const dx of [-0.42, -0.14, 0.14, 0.42]) M.box(0.06, 0.34, 0.95, BAR.strawDk, x + dx * w / 2.4, yy + 0.12, z);
}
// 앞 모서리를 깎은 흰 카운터 (8각 · 판 무늬 · 나무 상판이 살짝 넓게) — 앞 = +z
function kioskCounter(M, x, z, w, d = 0.9, h = 0.95) {
  const oct = new THREE.CylinderGeometry(1, 1, 1, 8).rotateY(Math.PI / 8).toNonIndexed(), k8 = Math.cos(Math.PI / 8);
  M.geom(oct, BAR.white, x, h / 2, z, 0, w / 2 / k8, h, d / 2 / k8);
  for (let i = 0; i < 3; i++) { const px = x - w * 0.3 + i * w * 0.3; M.box(w * 0.24, h * 0.62, 0.02, BAR.whiteDk, px, h * 0.48, z + d / 2 + 0.005); M.box(w * 0.2, h * 0.52, 0.025, BAR.white, px, h * 0.48, z + d / 2 + 0.01); } // 판 무늬
  M.box(w * 0.98, 0.06, 0.04, BAR.whiteDk, x, 0.06, z + d / 2 + 0.01); // 걸레받이
  M.geom(oct, BAR.wood, x, h + 0.04, z + 0.06, 0, (w / 2 + 0.12) / k8, 0.08, (d / 2 + 0.14) / k8);
  // 차양: 가는 흰 기둥 넷 + 나무 판 + 아래 물결 장식
  const top = h + 1.05;
  for (const sx of [-1, 1]) for (const sz of [-0.3, 0.38]) M.cyl(0.025, 0.025, top - h, '#fbfaf6', x + sx * (w / 2 - 0.08), (h + top) / 2, z + sz, 6);
  M.geom(oct, BAR.wood, x, top + 0.04, z + 0.12, 0, (w / 2 + 0.1) / k8, 0.09, 0.62 / k8);
  for (let i = 0; i < Math.round(w / 0.16); i++) M.sphere(0.075, '#fbfaf6', x - w / 2 + 0.08 + i * 0.16, top - 0.04, z + 0.62, 1, 0.75, 0.25);
}
const blender = (M, x, y, z) => { M.box(0.2, 0.12, 0.2, BAR.white, x, y + 0.06, z); M.cyl(0.08, 0.07, 0.24, '#f3f0c8', x, y + 0.24, z, 10); M.cyl(0.085, 0.085, 0.03, '#d9c86a', x, y + 0.37, z, 10); };
function fruitBasket(M, x, y, z) {
  M.cyl(0.24, 0.17, 0.12, '#a87545', x, y + 0.06, z, 12); M.cyl(0.245, 0.245, 0.02, '#8a5d34', x, y + 0.12, z, 12);
  for (const [dx, dz, c, r] of [[-0.09, 0, '#e2453b', 0.08], [0.07, 0.05, '#e2453b', 0.08], [0.02, -0.08, '#9fd04a', 0.08], [0.1, -0.05, '#f2a85a', 0.07], [-0.05, 0.09, '#f7d24a', 0.07], [0, 0.01, '#c9e26a', 0.07]]) M.sphere(r, c, x + dx, y + 0.18, z + dz);
  M.sphere(0.06, '#a8d45a', x + 0.02, y + 0.27, z - 0.02, 0.9, 1.3, 0.9); // 서양배
}
function slushMachine(M, x, z) {
  M.box(1.1, 0.95, 0.65, BAR.wood, x, 0.475, z); for (const dx of [-0.27, 0.27]) M.box(0.48, 0.8, 0.02, BAR.woodDk, x + dx, 0.48, z + 0.33);
  M.box(1.0, 0.22, 0.55, BAR.white, x, 1.06, z); for (let i = 0; i < 5; i++) M.box(0.04, 0.12, 0.01, '#cfc8bc', x - 0.32 + i * 0.16, 1.05, z + 0.28);
  ['#bfe6a0', '#ffe39b', '#ffc2cc'].forEach((c, i) => { const dx = (i - 1) * 0.32; M.box(0.28, 0.42, 0.42, c, x + dx, 1.38, z); M.box(0.3, 0.06, 0.44, '#f4f1ea', x + dx, 1.62, z); });
}
const fruitBowl = (M, x, y, z) => { M.cyl(0.2, 0.14, 0.1, WOOD_DK, x, y + 0.05, z, 10); for (const [dx, dz, col] of [[-0.07, 0, '#ff6b6b'], [0.07, 0.02, '#ffd166'], [0, -0.07, '#9bd36a'], [0.02, 0.07, '#ff9a5c']]) M.sphere(0.075, col, x + dx, y + 0.14, z + dz); };
const parfait = (M, x, y, z) => { M.cyl(0.07, 0.04, 0.2, '#ff8fa8', x, y + 0.1, z, 10); M.sphere(0.06, '#fff2f4', x, y + 0.22, z); M.sphere(0.025, '#e2453b', x, y + 0.29, z); M.cyl(0.006, 0.006, 0.14, '#ffffff', x + 0.03, y + 0.26, z, 4); };
const juicePack = (M, x, y, z) => { M.box(0.12, 0.26, 0.08, '#ffd27a', x, y + 0.13, z); M.box(0.121, 0.08, 0.081, '#ff9a3c', x, y + 0.17, z); };
const cup = (M, x, y, z, c = '#f7d58a') => { M.cyl(0.05, 0.04, 0.12, c, x, y + 0.06, z, 10); };
// 통나무 의자 (나이테 윗면)
const logStool = (M, x, z) => { M.cyl(0.26, 0.28, 0.42, '#e8d3a8', x, 0.21, z, 14); M.cyl(0.25, 0.25, 0.02, '#f2e3c2', x, 0.425, z, 14); M.cyl(0.15, 0.15, 0.021, '#e3cc9d', x, 0.426, z, 12); };
// 큰 조개 (반구 두 장 · 부채살 결)
function clam(M, x, z, ry = 0) {
  for (const [k, tilt] of [[1, -0.25], [0.96, 1.1]]) M.geom(new THREE.SphereGeometry(0.34 * k, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed(), '#f3ece4', x, 0.06, z, ry, 1, 0.5, 1.15, tilt, 0);
  for (let i = 0; i < 6; i++) M.box(0.02, 0.04, 0.32, '#e4dbd0', x + (i - 2.5) * 0.09, 0.2, z, ry);
}
const protea = (M, x, z) => { for (const [dx, dz] of [[0, 0], [0.22, 0.12], [-0.18, 0.16]]) { M.cyl(0.014, 0.014, 0.3, '#5c8e4a', x + dx, 0.15, z + dz, 4); for (let k = 0; k < 3; k++) M.sphere(0.12 - k * 0.03, ['#e98aa6', '#f2a4bb', '#f9c7d4'][k], x + dx, 0.33 + k * 0.05, z + dz, 1, 0.8, 1); M.sphere(0.07, '#5c9a4a', x + dx + 0.08, 0.2, z + dz, 1, 0.4, 0.6); } };
const anemone = (M, x, z) => { for (const [dx, dz] of [[0, 0], [0.2, -0.1]]) { M.cyl(0.012, 0.012, 0.26, '#5c8e4a', x + dx, 0.13, z + dz, 4); M.cyl(0.13, 0.13, 0.03, '#d98ac8', x + dx, 0.28, z + dz, 10); M.cyl(0.05, 0.05, 0.04, '#5a3a5e', x + dx, 0.3, z + dz, 8); } };
const floorLamp = (M, x, z) => { M.cyl(0.13, 0.13, 0.03, '#bfb4dc', x, 0.08, z, 12); M.cyl(0.08, 0.08, 0.035, '#f5f0ff', x, 0.09, z, 12); };
const pebbles = (M, x, z, seed) => { for (let i = 0; i < 7; i++) M.sphere(0.05 + 0.03 * RNG(i, seed), '#f1ece2', x + (RNG(i, seed + 1) - 0.5) * 0.9, 0.02, z + (RNG(i, seed + 2) - 0.5) * 0.6, 1, 0.45, 0.8); };
// 감독 의자 (나무 틀 + 크림 캔버스 · 앞 = ry · 앉는 높이 0.45)
function directorChair(M, x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry), p = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  for (const lx of [-0.25, 0.25]) {
    const [a, b] = p(lx, 0); M.box(0.05, 0.05, 0.5, BAR.woodDk, a, 0.62, b, ry); // 팔걸이
    for (const lz of [-0.2, 0.2]) { const [q, w] = p(lx, lz); M.box(0.05, 0.62, 0.05, BAR.woodDk, q, 0.31, w, ry); }
    const [bx, bz] = p(lx, -0.22); M.box(0.05, 0.48, 0.05, BAR.woodDk, bx, 0.86, bz, ry);
  }
  const [sx, sz] = p(0, 0); M.box(0.48, 0.04, 0.42, BAR.canvas, sx, 0.45, sz, ry);
  const [kx, kz] = p(0, -0.22); M.box(0.5, 0.24, 0.03, BAR.canvas, kx, 0.9, kz, ry);
  for (const lz of [-0.2, 0.2]) { const [a, b] = p(0, lz); M.box(0.5, 0.03, 0.03, BAR.woodDk, a, 0.18, b, ry); } // 가로대
}
function cafeTable(M, x, z) {
  M.cyl(0.55, 0.55, 0.06, BAR.wood, x, 0.72, z, 20); M.cyl(0.5, 0.5, 0.061, '#e2bd88', x, 0.72, z, 20);
  for (let i = 0; i < 4; i++) M.box(1.0, 0.062, 0.01, '#c99c64', x, 0.722, z - 0.36 + i * 0.24);
  M.cyl(0.06, 0.08, 0.72, BAR.woodDk, x, 0.36, z, 8); M.cyl(0.3, 0.3, 0.04, BAR.woodDk, x, 0.02, z, 12);
  M.cyl(0.025, 0.025, 2.2, '#efe9dc', x, 1.1, z, 6);
  M.geom(new THREE.ConeGeometry(1.25, 0.5, 8, 1, true).toNonIndexed(), '#f4ecd0', x, 2.06, z);
  M.sphere(0.07, BAR.woodDk, x, 2.34, z);
}
function beachBar(world, lights) {
  const b = BEACH_ZONES.bar, Z = zone(world, b.x, b.z, Math.PI / 2, lights) /* 앞(+z)이 동쪽 바다 · 해안과 나란히 */, M = Z.M;
  plankDeck(M, 0, -1.2, 12.5, 7.4, 1);
  // 키오스크 둘
  for (const [sx, k] of [[-3.0, 0], [3.0, 1]]) {
    for (const [px, pz] of [[sx - 2.2, -4.2], [sx + 2.2, -4.2], [sx - 2.2, -1.5], [sx + 2.2, -1.5]]) post(M, px, pz, 2.5);
    softThatch(M, sx, 2.5, -2.85, 5.4, 4.0);
    M.box(4.4, 1.0, 0.45, BAR.white, sx, 0.5, -4.0); M.box(4.5, 0.05, 0.5, BAR.wood, sx, 1.02, -4.0); // 뒤 선반
    kioskCounter(M, sx, -1.2, 3.4);
    Z.col(sx - 1.2, -1.2, 0.65); Z.col(sx, -1.2, 0.65); Z.col(sx + 1.2, -1.2, 0.65); Z.col(sx - 1.6, -3.9, 0.6); Z.col(sx + 1.6, -3.9, 0.6);
    if (!k) { blender(M, sx - 1.0, 0.99, -1.1); fruitBasket(M, sx + 0.25, 0.99, -1.1); cup(M, sx + 1.1, 0.99, -1.0); }
    else { parfait(M, sx - 0.9, 0.99, -1.0); juicePack(M, sx + 0.9, 0.99, -1.1); cup(M, sx + 0.3, 0.99, -0.95, '#ffb07a'); }
    for (let i = 0; i < 4; i++) { const c = ['#f7d58a', '#bfe6a0', '#ffc2cc', '#cfe7ff'][(i + k) % 4]; M.cyl(0.06, 0.06, 0.16, c, sx - 1.2 + i * 0.8, 1.13, -4.0, 8); } // 뒤 선반 병
  }
  slushMachine(M, 0, -3.0); Z.col(0, -3.0, 0.6);
  // 통나무 의자 (카운터 앞 · 앉기) + 음료 올린 통나무 탁자 하나
  for (const sx of [-4.0, -2.0, 2.0, 4.0]) { logStool(M, sx, 0.55); Z.seat(sx, 0.55, Math.PI, 0.45, [0], { label: '통나무 의자에 앉기' }); }
  logStool(M, 0, 1.4); parfait(M, 0, 0.43, 1.4); Z.col(0, 1.4, 0.3);
  // 바다 쪽 카페: 판자 위 파라솔 테이블 둘 + 감독 의자 (테이블을 봄)
  for (const [tx, tz, seed] of [[-3.4, 4.6, 3], [3.4, 4.9, 5]]) {
    plankDeck(M, tx, tz, 3.4, 2.4, seed);
    cafeTable(M, tx, tz); Z.col(tx, tz, 0.55);
    for (const [cx, cz, cry] of [[tx - 1.05, tz - 0.25, Math.PI / 2], [tx + 1.05, tz + 0.25, -Math.PI / 2]]) {
      directorChair(M, cx, cz, cry);
      const [wx, wz] = Z.at(tx, tz);
      Z.seat(cx, cz, cry, 0.45, [0], { label: '의자에 앉기', table: [wx, wz] });
    }
  }
  cup(M, -3.6, 0.75, 4.5, '#ffffff'); M.cyl(0.08, 0.08, 0.01, '#ffffff', -3.6, 0.751, 4.5, 10); plant(M, -3.1, 4.8); M.box(0.3, 0.04, 0.22, '#c99a63', -3.3, 0.76, 4.3);
  coconutDrink(M, 3.6, 0.75, 5.0); M.box(0.28, 0.04, 0.2, '#e6dccb', 3.1, 0.76, 4.7);
  // 둘레 장식
  clam(M, -6.4, -0.6, 0.3); clam(M, 6.0, 0.9, -0.4); clam(M, 1.2, 3.0, 0.1);
  protea(M, -1.4, 3.1); protea(M, 6.6, -4.8); protea(M, -6.8, 3.6); anemone(M, 5.6, 3.2); anemone(M, -5.8, -4.6);
  const lamps = [[-5.0, 0.6], [5.0, 0.6], [-1.0, 2.0], [1.4, 2.2]];
  for (const [lx, lz] of lamps) { floorLamp(M, lx, lz); Z.bulb(lx, 0.12, lz, '#e6dbff'); } // 바닥 등 (밤에 빛남)
  pebbles(M, -1.2, 6.2, 1); pebbles(M, 1.6, 6.8, 2); pebbles(M, -5.4, 2.6, 3); pebbles(M, 5.6, 6.4, 4);
  plant(M, 6.3, -4.4); plant(M, -6.3, -3.4);
  // 데크 북쪽 끝 주스 스탠드 (예전 흰 판자 카운터 + 슬러시 기계 · 장식)
  counter(M, 7.6, -2.0, 2.4); slush(M, 7.2, 0.99, -2.0); fruitBowl(M, 8.3, 0.99, -2.0);
  Z.col(7.0, -2.0, 0.5); Z.col(8.2, -2.0, 0.5);
  tikiTorch(Z, -6.4, 2.0); tikiTorch(Z, 6.6, 2.6);
  stringLights(Z, -6.0, -4.9, 6.0, -4.9, 3.4, 12);
  Z.done();
}
// B 카바나 라운지 (참고: 해변 카바나): 판자 데크 위 흰 탈의실 카바나 (둥근 짚 지붕 · 흰 기둥 · 주름 잡힌 흰 커튼 · 커튼 봉과 고리) · 커튼 앞 E 로 수영복 갈아입기
//  뒤로 나무 격자 담 · 등나무 공작 의자 둘과 코코넛 테이블 · 바닥 랜턴 · 나무 화분 상자 · 기둥 사이 전구 줄
//  앞 모래에 흰 선베드 둘 + 사이 나무 협탁 (코코넛 음료 · 꽃)
const LANTERN = (M, x, z) => { M.box(0.26, 0.04, 0.26, '#3b3b3b', x, 0.02, z); M.box(0.22, 0.3, 0.22, '#fff3cf', x, 0.19, z); for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box(0.03, 0.32, 0.03, '#3b3b3b', x + dx * 0.11, 0.19, z + dz * 0.11); M.geom(new THREE.ConeGeometry(0.2, 0.14, 4).rotateY(Math.PI / 4).toNonIndexed(), '#3b3b3b', x, 0.41, z); };
function lattice(M, x0, x1, z, h = 2.0) {
  const n = Math.round((x1 - x0) / 1.6);
  for (let i = 0; i <= n; i++) M.box(0.12, h + 0.2, 0.12, '#c99a63', x0 + i * (x1 - x0) / n, (h + 0.2) / 2, z);
  M.box(x1 - x0 + 0.1, 0.1, 0.12, '#c99a63', (x0 + x1) / 2, h + 0.15, z); M.box(x1 - x0 + 0.1, 0.1, 0.12, '#c99a63', (x0 + x1) / 2, 0.45, z);
  for (let k = -8; k < (x1 - x0) / 0.5 + 8; k++) for (const sgn of [-1, 1]) { // 대각선 살 (담 안에서만)
    const xa = x0 + k * 0.5, len = Math.SQRT2 * (h - 0.5), cx = xa + sgn * (h - 0.5) / 2;
    if (cx < x0 + 0.3 || cx > x1 - 0.3) continue;
    M.box(0.05, len, 0.05, '#d6a974', cx, 0.45 + (h - 0.5) / 2, z, 0, 0, sgn * Math.PI / 4);
  }
}
function curtain(M, x, z, w, h) {
  const n = Math.round(w / 0.12);
  for (let i = 0; i < n; i++) M.cyl(0.075, 0.09, h, i % 2 ? '#fbf9f4' : '#efeae0', x - w / 2 + (i + 0.5) * (w / n), 0.32 + h / 2, z + (i % 2 ? 0.03 : -0.03), 8);
  M.box(w * 0.4, 0.05, 0.2, '#e6dfd1', x - w * 0.18, 1.1, z + 0.06); // 묶는 끈
}
function cabana(world, lights) {
  const b = BEACH_ZONES.cabana, Z = zone(world, b.x, b.z, -Math.PI / 2, lights) /* 앞(+z)이 서쪽 바다 · 해안과 나란히 */, M = Z.M;
  plankDeck(M, 0, -2.2, 12, 5.8, 7);
  lattice(M, -5.6, 5.6, -5.0);
  // 흰 탈의실 카바나 (왼쪽)
  for (const [px, pz] of [[-5.1, -4.5], [-1.5, -4.5], [-5.1, -1.3], [-1.5, -1.3]]) { M.cyl(0.13, 0.15, 2.6, '#f7f3ea', px, 1.3, pz, 12); M.cyl(0.18, 0.18, 0.12, '#e6dfd1', px, 0.06, pz, 12); M.cyl(0.17, 0.17, 0.1, '#e6dfd1', px, 2.55, pz, 12); }
  softThatch(M, -3.3, 2.6, -2.9, 4.6, 4.2);
  M.box(3.7, 0.05, 0.05, '#c9b48a', -3.3, 2.4, -1.25); for (let i = 0; i < 12; i++) M.geom(new THREE.TorusGeometry(0.04, 0.012, 4, 8).toNonIndexed(), '#8a7a5a', -5.0 + i * 0.31, 2.37, -1.25);
  curtain(M, -4.35, -1.25, 1.35, 2.0); curtain(M, -2.25, -1.25, 1.35, 2.0);
  for (const sx of [-5.1, -1.5]) M.box(0.04, 2.1, 3.0, '#f4f0e7', sx, 1.35, -2.9); // 옆 흰 천
  M.box(3.2, 0.3, 2.6, '#f7f3ea', -3.3, 0.2, -3.2); M.box(3.0, 0.14, 2.4, '#fbf8f1', -3.3, 0.42, -3.2); // 안 평상 (흰 매트)
  for (const lx of [-4.2, -3.3, -2.4]) M.geom(new THREE.CapsuleGeometry(0.12, 0.4, 4, 8).toNonIndexed(), '#e9e2d4', lx, 0.6, -4.1, 0, 1, 1, 1, 0, Math.PI / 2); // 쿠션
  Z.col(-3.3, -3.0, 1.6);
  Z.seat(-3.3, -3.2, 0, 0.49, [-0.7, 0.7], { label: '카바나에 앉기' });
  // 탈의실: 커튼 앞에서 E → 수영복 ↔ 평소 옷 (engine.js kind 'changing' · 갈아입은 채로 돌아다님)
  { const [wx, wz] = Z.at(-3.3, -0.55); world.interactables.push({ x: wx, z: wz, r: 1.3, label: '👙 탈의실에서 갈아입기', kind: 'changing' }); }
  // 등나무 의자 둘 + 코코넛 테이블 · 랜턴 · 화분 상자
  peacock(M, 1.6, -2.6, 0); peacock(M, 4.2, -2.6, 0);
  M.cyl(0.36, 0.36, 0.05, '#7a5a3a', 2.9, 0.62, -2.4, 14); for (const [dx, dz] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) M.box(0.05, 0.6, 0.05, '#6a4a2e', 2.9 + dx, 0.3, -2.4 + dz); M.box(0.5, 0.04, 0.5, '#7a5a3a', 2.9, 0.22, -2.4); coconutDrink(M, 2.9, 0.64, -2.4);
  for (const cx of [1.6, 4.2]) { Z.col(cx, -2.72, 0.36); Z.seat(cx, -2.6, 0, 0.47, [0], { label: '의자에 앉기' }); }
  for (const [lx, lz] of [[0.6, -1.0], [5.2, -1.0]]) { LANTERN(M, lx, lz); Z.bulb(lx, 0.2, lz, '#ffe7a8'); }
  M.box(0.9, 0.75, 0.9, '#c79a62', -0.2, 0.375, -3.8); for (let k = 0; k < 3; k++) M.box(0.92, 0.04, 0.92, '#a87a48', -0.2, 0.2 + k * 0.22, -3.8); plant(M, -0.2, -3.8); Z.col(-0.2, -3.8, 0.5);
  stringLights(Z, 0.6, -4.7, 5.2, -4.7, 2.9, 8);
  // 앞 모래: 흰 선베드 둘 (바다를 봄) + 사이 나무 협탁
  for (const lx of [-3.0, 0.2]) {
    lounger(M, lx, 3.0, 0, LOUNGER_WHITE); Z.col(lx, 2.55, 0.38); Z.col(lx, 3.25, 0.38);
    Z.seat(lx, 3.1, 0, 0.37, [0], { label: '선베드에 눕기', lie: true });
  }
  M.cyl(0.24, 0.24, 0.06, '#7a9a5a', -1.4, 0.42, 3.0, 14); for (const [dx, dz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) M.box(0.05, 0.4, 0.05, '#7a5a3a', -1.4 + dx, 0.2, 3.0 + dz); coconutDrink(M, -1.4, 0.45, 3.0); Z.col(-1.4, 3.0, 0.3);
  tikiTorch(Z, 5.4, 1.4); tikiTorch(Z, -5.8, 1.4); flowers(M, 4.4, 3.4); flowers(M, 2.2, 2.0); shell(M, 3.4, 5.0); shell(M, -4.8, 5.4, '#ffd9e2');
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
