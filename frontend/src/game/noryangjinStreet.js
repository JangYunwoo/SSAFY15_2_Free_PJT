// ============================================================
//  🐟 노량진 수산시장 앞 "새벽 시장 골목" (북적 · 물기 · 바닷가)
//   젖은 콘크리트 바닥 · 물웅덩이 · 가운데 문 앞 길은 비움
//   줄무늬 파라솔 노점 둘 (서쪽: 얼음 위 생선 · 동쪽: 빨간 대야에 꽃게 · 조개) · 바깥 활어 수조 · 어상자 · 스티로폼 얼음 상자 더미
//   차양 없는 생선 손수레 (gangwonFishCart.js drawFishCart) · 그물 걸이 · 주황 부표 · 밧줄 더미 · 갈매기
//   골목 서 · 앞 · 동쪽 가장자리 나무 장대 여덟 개 사이로 늘어진 전구 줄 (낮엔 하얀 유리알 · 밤엔 노랗게 · 강원 해변 전구와 같은 방식)
//   생선은 수산시장 안과 같은 3D 생선 (seaFishModel.js · 수조는 'display' · 얼음 위는 비늘 없는 'pile') — 재질별로 한 덩어리로 구워 그림
//   골목 양옆 잔디에 주황 단풍나무 (서쪽: 은행 덤불 울타리 뒤 건물 사이 · 동쪽: 골목 옆 한 줄)
//  자리는 수산시장 문(world.shopDoors.noryangjin) 기준 · 앞(+z) = 남쪽. Merger 한 덩어리 (gangwonBeach.js zone) · 충돌체만 따로
// ============================================================
import * as THREE from 'three';
import { zone } from './gangwonBeach.js';
import { iceBed, seeded } from './noryangjinDetails.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { drawFishCart, FISH_CART_FOOT, FISH_CART_BED } from './gangwonFishCart.js';
import { makeSeaFishModel } from './seaFishModel.js';
import { toonMat, basic, U } from './toon.js';

// 문 기준 칸 (앞 = +z 남쪽 · 건물 앞면은 z ≈ -0.7)
export const NORYANGJIN_STREET = Object.freeze({
  //  은행 금융가 광장(bankPlaza.js)과 앞 · 뒤 끝이 같은 줄 · 서쪽 끝과 은행 광장 사이 잔디 0.8칸
  pave: Object.freeze({ x0: -7.4, x1: 8.5, z0: -0.6, z1: 8.4 }), // 젖은 콘크리트 바닥
  path: 1.6,                                                    // 문 앞 길 반폭 (소품 없음)
  stalls: Object.freeze([Object.freeze({ x: -4.4, z: 2.3, goods: 'fish' }), Object.freeze({ x: 4.4, z: 2.3, goods: 'crab' })]),
  tank: Object.freeze({ x: -4.2, z: 5.6 }),
  crates: Object.freeze({ x: 7.2, z: 1.4 }),
  foam: Object.freeze({ x: -6.4, z: 5.6 }),                      // 스티로폼 얼음 상자 더미
  cart: Object.freeze({ x: 4.6, z: 5.7 }),
  net: Object.freeze({ x: -6.9, z: 1.6 }),
  odds: Object.freeze({ bucket: [-2.6, 3.4], boots: [2.55, 3.6], hose: [2.5, 0.9] }), // 양동이 · 장화 · 호스
  lamps: Object.freeze([[-2.2, 7.6], [2.2, 7.6]]),
  //  전구 줄 나무 장대 (서쪽 줄 → 앞 줄 → 동쪽 줄 순서로 이어짐 · 바닥 가장자리 안쪽 · 소품을 비켜) · 장대 높이 · 줄이 늘어지는 깊이 · 전구 간격
  stringPoles: Object.freeze([[-7.15, -0.25], [-7.15, 4.0], [-7.15, 8.15], [-3.0, 8.15], [3.0, 8.15], [8.25, 8.15], [8.25, 4.0], [8.25, -0.25]]),
  stringLight: Object.freeze({ h: 2.7, sag: 0.32, step: 0.55 }),
  //  주황 단풍나무 (city.js 'autumn') [x, z, 크기] — 서쪽 둘은 은행 건물과 수산시장 건물 사이 (골목 뒤 끝보다 북쪽) · 동쪽 셋은 골목 동쪽 잔디
  maples: Object.freeze([[-8.2, -2.4, 0.9], [-8.8, -4.6, 0.85], [10.5, -0.4, 1.0], [11.1, 3.2, 0.9], [10.6, 6.7, 1.0]]),
});

const CONCRETE = '#a3afb8', CONCRETE_DK = '#8f9ba5', PUDDLE = '#8fc7e0', PUDDLE_LT = '#cfeaf6';
const TARP = '#3f7fc2', TARP_DK = '#2f669f', TABLE = '#e8eef2', STRIPE = ['#ffffff', '#e8584a'];
const TANK_DK = '#5ab3d6', FRAME = '#8d97a3', ORANGE = '#f08a3c', ORANGE_DK = '#d06a22';
const FOAM = '#f7fbff', CRAB = '#e2553c', CRAB_DK = '#b8402c', SHELL = '#d9cfc2', NET = '#3f6a5a', ROPE = '#c8a46a';

// 3D 생선 (seaFishModel 몸+꼬리 약 1.34 → 골목 크기 약 0.45) · 자리는 [어종, detail, x, y, z, 방향 ry, 누움 여부, 크기 배율]
const FISH_K = 0.34, ICE_FISH = ['MACKEREL', 'JACK_MACKEREL', 'SEA_BREAM', 'ROCKFISH', 'MACKEREL', 'JACK_MACKEREL'], TANK_FISH = ['SEA_BREAM', 'ROCKFISH', 'MACKEREL'];
// 생선 자리를 받아 재질마다 한 덩어리로 구움 (생선 한 마리 = 조각 11개 → 수십 마리면 그리기 호출이 너무 많아짐)
function bakeFish(spots) {
  const buckets = new Map(), holder = new THREE.Group();
  for (const [code, detail, x, y, z, ry, lying, k = 1] of spots) {
    const fish = makeSeaFishModel(code, { detail });
    if (lying) fish.rotation.x = -Math.PI / 2; // 얼음 위: 옆으로 누움 (수산시장 안 얼음 진열대와 같게)
    const h = new THREE.Group(); h.add(fish); h.position.set(x, y, z); h.rotation.y = ry; h.scale.setScalar(FISH_K * k);
    holder.add(h);
  }
  holder.updateMatrixWorld(true);
  holder.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) g.deleteAttribute(key);
    const b = buckets.get(o.material) || []; b.push(g); buckets.set(o.material, b);
  });
  const out = [];
  for (const [mat, list] of buckets) {
    const keys = (g) => Object.keys(g.attributes).sort().join();
    const groups = new Map(); for (const g of list) { const k = keys(g); (groups.get(k) || groups.set(k, []).get(k)).push(g); } // 속성이 같은 것끼리만 합침
    for (const gs of groups.values()) { const m = new THREE.Mesh(mergeGeometries(gs), mat); m.castShadow = true; m.receiveShadow = true; out.push(m); gs.forEach((g) => g.dispose()); }
  }
  return out;
}

// 젖은 콘크리트 바닥 + 줄눈 + 물웅덩이
function ground(M, r) {
  const { x0, x1, z0, z1 } = NORYANGJIN_STREET.pave, w = x1 - x0, d = z1 - z0;
  M.box(w, 0.035, d, CONCRETE, (x0 + x1) / 2, 0.018, (z0 + z1) / 2);
  for (let x = x0 + 1.4; x < x1; x += 1.4) M.box(0.025, 0.04, d, CONCRETE_DK, x, 0.02, (z0 + z1) / 2);
  for (let z = z0 + 1.4; z < z1; z += 1.4) M.box(w, 0.04, 0.025, CONCRETE_DK, (x0 + x1) / 2, 0.02, z);
  for (const [px, pz, rx, rz] of [[-1.1, 3.2, 0.7, 0.4], [1.3, 5.4, 0.55, 0.35], [-2.6, 6.9, 0.5, 0.3], [6.4, 3.6, 0.45, 0.3], [0.4, 1.2, 0.4, 0.25], [-5.6, 7.6, 0.55, 0.32], [6.6, 7.7, 0.5, 0.3]]) {
    M.geom(new THREE.CylinderGeometry(1, 1, 0.012, 20), PUDDLE, px, 0.04, pz, r() * 3, rx, 1, rz);
    M.geom(new THREE.CylinderGeometry(1, 1, 0.012, 14), PUDDLE_LT, px - rx * 0.25, 0.046, pz - rz * 0.2, 0, rx * 0.35, 1, rz * 0.3);
  }
}

// 줄무늬 파라솔 (빨강 · 흰 조각 8개)
function parasol(M, x, z, h = 2.3, R = 1.45) {
  M.cyl(0.035, 0.035, h, '#f4efe6', x, h / 2, z, 6);
  for (let k = 0; k < 8; k++) M.geom(new THREE.ConeGeometry(R, 0.5, 6, 1, true, (k / 8) * Math.PI * 2, Math.PI / 4), STRIPE[k % 2], x, h - 0.05, z);
  M.sphere(0.06, '#f4efe6', x, h + 0.22, z);
}

// 노점: 파란 천을 두른 판매대 · 위에 상품 · 가격 팻말 · 파라솔
function stall(M, r, { x, z, goods }, seed, fish) {
  const w = 2.4, d = 0.95, h = 0.82;
  M.box(w, 0.08, d, TABLE, x, h, z);
  M.box(w, h - 0.08, d - 0.06, TARP, x, (h - 0.08) / 2, z);
  M.box(w + 0.02, 0.12, d - 0.04, TARP_DK, x, h - 0.14, z);
  if (goods === 'fish') {
    iceBed(M, r, { x0: x - w / 2 + 0.1, x1: x + w / 2 - 0.1, z0: z - d / 2 + 0.1, z1: z + d / 2 - 0.1, y: h + 0.04, size: 0.08, hump: 0.05, density: 0.55 });
    for (let i = 0; i < 9; i++) fish.push([ICE_FISH[(seed + i) % ICE_FISH.length], 'pile', x - 0.95 + (i % 5) * 0.47, h + 0.15 + (i > 4 ? 0.05 : 0), z + (i > 4 ? 0.14 : -0.16), (i % 2 ? 0.35 : -0.35) + (i > 4 ? Math.PI : 0), true, 0.9 + (i % 3) * 0.1]);
  } else {
    for (const [tx, tc] of [[-0.75, CRAB], [0, SHELL], [0.75, CRAB]]) {
      M.cyl(0.36, 0.3, 0.2, '#d93a3a', x + tx, h + 0.14, z, 16);
      if (tc === CRAB) for (let k = 0; k < 3; k++) crab(M, x + tx - 0.12 + k * 0.12, h + 0.27 + (k % 2) * 0.04, z + (k - 1) * 0.08, k);
      else for (let k = 0; k < 9; k++) M.sphere(0.07, SHELL, x + tx + Math.cos(k * 2.4) * 0.2, h + 0.26, z + Math.sin(k * 2.4) * 0.17, 1, 0.55, 0.8);
    }
  }
  for (const tx of [-0.8, 0.4]) { M.box(0.02, 0.22, 0.02, '#8a6a46', x + tx, h + 0.2, z + d / 2 - 0.08); M.box(0.26, 0.16, 0.02, '#fffdf5', x + tx, h + 0.36, z + d / 2 - 0.07); M.box(0.16, 0.03, 0.025, '#e8584a', x + tx, h + 0.38, z + d / 2 - 0.06); }
  parasol(M, x, z - 0.15);
}

// 꽃게 한 마리 (빨간 등딱지 · 집게 둘 · 다리)
function crab(M, x, y, z, k) {
  M.sphere(0.09, CRAB, x, y, z, 1.2, 0.5, 1);
  for (const sx of [-1, 1]) {
    M.sphere(0.035, CRAB_DK, x + sx * 0.12, y + 0.01, z + 0.06);
    for (let l = 0; l < 3; l++) M.box(0.08, 0.015, 0.015, CRAB_DK, x + sx * 0.1, y - 0.03, z - 0.04 + l * 0.04, sx * 0.3);
  }
  M.sphere(0.015, '#1d1d24', x - 0.03, y + 0.05, z + 0.07); M.sphere(0.015, '#1d1d24', x + 0.03, y + 0.05, z + 0.07);
}

// 바깥 활어 수조: 은색 틀 · 바닥 자갈 · 반투명 물(waterMesh) 속을 헤엄치는 3D 활어 · 거품 · 위에 갈매기
export const STREET_TANK = Object.freeze({ w: 2.0, h: 0.95, d: 0.9 });
function tank(M, fish) {
  const { x, z } = NORYANGJIN_STREET.tank, { w, h, d } = STREET_TANK;
  M.box(w, 0.12, d, FRAME, x, 0.06, z);
  M.box(w - 0.1, 0.04, d - 0.1, TANK_DK, x, 0.14, z);
  for (let i = 0; i < 14; i++) M.sphere(0.05, i % 3 ? '#d9d2c3' : '#b8b0a0', x - 0.85 + (i * 0.37) % 1.7, 0.17, z - 0.32 + ((i * 0.23) % 0.64), 1, 0.5, 1); // 바닥 자갈
  for (const [fx, fz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) M.box(0.06, h, 0.06, FRAME, x + fx, h / 2, z + fz);
  M.box(w + 0.06, 0.05, 0.06, FRAME, x, h, z + d / 2); M.box(w + 0.06, 0.05, 0.06, FRAME, x, h, z - d / 2);
  for (let i = 0; i < 6; i++) fish.push([TANK_FISH[i % 3], 'display', x - 0.6 + (i % 3) * 0.6, 0.38 + (i > 2 ? 0.26 : 0), z + (i > 2 ? -0.12 : 0.12), (i % 2 ? 0 : Math.PI) + (i - 2.5) * 0.12, false, 0.85]);
  for (let i = 0; i < 7; i++) M.sphere(0.03, '#ffffff', x + 0.75, 0.25 + i * 0.09, z + d / 2 - 0.03);
  seagull(M, x - 0.5, h + 0.04, z, 0.4);
}

// 어상자 더미 (주황 플라스틱 상자 · 스티로폼 얼음 상자)
function crates(M, r) {
  const { x, z } = NORYANGJIN_STREET.crates;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
    const cx = x - 0.38 + i * 0.76, cy = 0.18 + j * 0.36;
    M.box(0.72, 0.34, 0.55, j % 2 ? ORANGE_DK : ORANGE, cx, cy, z);
    M.box(0.6, 0.06, 0.04, '#7a3a14', cx, cy + 0.06, z + 0.28);
  }
  for (let i = 0; i < 2; i++) {
    const cx = x - 0.38 + i * 0.76;
    M.box(0.7, 0.32, 0.52, FOAM, cx, 0.18, z + 0.68);
    iceBed(M, r, { x0: cx - 0.3, x1: cx + 0.3, z0: z + 0.46, z1: z + 0.9, y: 0.34, size: 0.06, hump: 0.04, density: 0.5 });
  }
  seagull(M, x + 0.2, 1.08, z, -0.6);
}

// 그물 걸이: 나무 기둥 둘 · 가로대 · 늘어진 그물(격자 줄) · 매단 주황 부표 · 바닥 밧줄 더미 · 부표 더미
function netRack(M) {
  const { x, z } = NORYANGJIN_STREET.net, w = 1.6, h = 1.9;
  for (const sx of [-w / 2, w / 2]) M.cyl(0.05, 0.06, h, '#8a6040', x, h / 2, z + sx, 8);
  M.box(0.06, 0.06, w + 0.15, '#8a6040', x, h, z);
  for (let k = 0; k <= 8; k++) M.box(0.015, 1.3 - Math.sin((k / 8) * Math.PI) * 0.25, 0.015, NET, x + 0.03, h - 0.65 - Math.sin((k / 8) * Math.PI) * 0.12, z - w / 2 + 0.1 + k * ((w - 0.2) / 8));
  for (let j = 0; j < 6; j++) { const y = h - 0.12 - j * 0.22; M.box(0.015, 0.015, w - 0.2, NET, x + 0.03, y - Math.sin(j * 0.6) * 0.03, z); }
  for (const dz of [-0.45, 0.1, 0.5]) M.sphere(0.1, ORANGE, x + 0.08, h - 0.9 + dz * 0.3, z + dz);
  M.geom(new THREE.TorusGeometry(0.32, 0.07, 6, 16), ROPE, x + 0.6, 0.07, z - 0.4, 0, 1, 1, 1, Math.PI / 2);
  M.geom(new THREE.TorusGeometry(0.2, 0.06, 6, 14), ROPE, x + 0.6, 0.18, z - 0.4, 0, 1, 1, 1, Math.PI / 2);
  for (const [bx, bz, c] of [[0.5, 0.55, ORANGE], [0.75, 0.75, '#ffffff'], [0.45, 0.9, ORANGE]]) M.sphere(0.16, c, x + bx, 0.16, z + bz);
}

// 스티로폼 얼음 상자 더미 (2단 · 위 상자엔 얼음과 생선)
function foamStack(M, r, fish) {
  const { x, z } = NORYANGJIN_STREET.foam;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) M.box(0.66, 0.3, 0.5, FOAM, x - 0.35 + i * 0.7, 0.16 + j * 0.31, z - 0.28 + (j ? 0.04 : 0));
  for (let i = 0; i < 2; i++) M.box(0.66, 0.3, 0.5, '#eef4f8', x - 0.35 + i * 0.7, 0.16, z + 0.3);
  for (let i = 0; i < 2; i++) iceBed(M, r, { x0: x - 0.62 + i * 0.7, x1: x - 0.08 + i * 0.7, z0: z + 0.1, z1: z + 0.5, y: 0.31, size: 0.06, hump: 0.04, density: 0.5 });
  for (let i = 0; i < 3; i++) fish.push([ICE_FISH[i + 1], 'pile', x - 0.45 + i * 0.45, 0.38, z + 0.3, (i - 1) * 0.4 + 0.2, true, 0.8]);
  for (const [dx, c] of [[-0.4, '#3f7fc2'], [0.35, '#e8584a']]) M.box(0.4, 0.04, 0.3, c, x + dx, 0.78, z - 0.24); // 상자 위 장갑 · 앞치마
}

// 양동이 · 노란 장화 · 둘둘 만 초록 호스
function odds(M) {
  const { bucket: [bx, bz], boots: [kx, kz], hose: [hx, hz] } = NORYANGJIN_STREET.odds;
  for (const [dx, c] of [[0, '#3f7fc2'], [0.42, '#f08a3c']]) { M.cyl(0.18, 0.14, 0.32, c, bx + dx, 0.16, bz, 12); M.cyl(0.15, 0.15, 0.02, PUDDLE, bx + dx, 0.31, bz, 12); }
  for (const dx of [-0.1, 0.1]) { M.box(0.13, 0.36, 0.15, '#f5c23e', kx + dx, 0.18, kz); M.box(0.13, 0.08, 0.26, '#f5c23e', kx + dx, 0.04, kz + 0.06); M.box(0.14, 0.04, 0.16, '#d9a21a', kx + dx, 0.35, kz); }
  for (let k = 0; k < 3; k++) M.geom(new THREE.TorusGeometry(0.28 - k * 0.06, 0.035, 6, 18), '#3f9a55', hx, 0.04 + k * 0.05, hz, 0, 1, 1, 1, Math.PI / 2);
}

// 갈매기 (흰 몸 · 회색 날개 · 노란 부리 · 까만 눈)
// 전구 줄: 나무 장대(밑 받침 · 꼭대기 쇠고리) + 이웃 장대 사이로 늘어진 검은 전선 · 전선에 매단 전구 자리 [x, y, z] 를 돌려줌
export function stringLightBulbs() {
  const { stringPoles: P, stringLight: { h, sag, step } } = NORYANGJIN_STREET, out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1], n = Math.max(2, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k < n; k++) { const t = k / n; out.push([ax + (bx - ax) * t, h - 0.12 - sag * 4 * t * (1 - t) - 0.1, az + (bz - az) * t]); }
  }
  return out;
}
function stringPoles(M) {
  const { stringPoles: P, stringLight: { h, sag } } = NORYANGJIN_STREET;
  for (const [x, z] of P) {
    M.cyl(0.18, 0.22, 0.12, '#6f5a44', x, 0.06, z, 10);           // 밑 받침
    M.cyl(0.055, 0.07, h, '#8a6040', x, h / 2, z, 8);              // 나무 장대
    M.cyl(0.075, 0.075, 0.06, '#5a4a3a', x, h - 0.12, z, 8);        // 전선 거는 쇠고리
    M.sphere(0.07, '#8a6040', x, h + 0.02, z);
  }
  for (let i = 0; i < P.length - 1; i++) { // 늘어진 전선 (짧은 토막 여러 개)
    const [ax, az] = P[i], [bx, bz] = P[i + 1], n = 14, len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, y = (t) => h - 0.12 - sag * 4 * t * (1 - t);
      M.box(len / n + 0.02, 0.015, 0.015, '#2b2b33', ax + (bx - ax) * (t0 + t1) / 2, (y(t0) + y(t1)) / 2, az + (bz - az) * (t0 + t1) / 2, ry, 0, Math.atan2(y(t1) - y(t0), len / n));
    }
  }
  for (const [x, y, z] of stringLightBulbs()) M.box(0.01, 0.08, 0.01, '#2b2b33', x, y + 0.08, z); // 전구 꼭지
}

function seagull(M, x, y, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry);
  M.geom(new THREE.SphereGeometry(1, 10, 7), '#ffffff', x, y + 0.13, z, ry, 0.16, 0.11, 0.1);
  M.sphere(0.07, '#ffffff', x + 0.13 * c, y + 0.24, z - 0.13 * s);
  for (const side of [-1, 1]) M.geom(new THREE.BoxGeometry(0.2, 0.03, 0.08), '#9aa3ad', x - 0.02 * c + side * 0.09 * s, y + 0.17, z + 0.02 * s + side * 0.09 * c, ry, 1, 1, 1, side * 0.3, 0);
  M.geom(new THREE.ConeGeometry(0.025, 0.09, 6), '#f5c23e', x + 0.21 * c, y + 0.23, z - 0.21 * s, ry, 1, 1, 1, 0, -Math.PI / 2);
  M.sphere(0.012, '#1d1d24', x + 0.17 * c, y + 0.27, z - 0.17 * s + 0.04);
  for (const side of [-0.03, 0.03]) M.box(0.015, 0.1, 0.015, '#f5c23e', x + side * s, y + 0.04, z + side * c);
}

/** 수산시장 앞 골목 (shops.js noryangjin 이 문을 등록한 뒤 부름) · 돌려줌: { colliders, lamps } (테스트용) */
export function buildNoryangjinStreet(world) {
  const door = world.shopDoors?.noryangjin;
  if (!door) return null;
  const ox = door.x, oz = door.z, S = NORYANGJIN_STREET, r = seeded(1209);
  const Z = zone(world, ox, oz, 0, { bulbs: [], flames: [] });
  const M = Z.M, fish = [];
  ground(M, r);
  S.stalls.forEach((st, i) => stall(M, r, st, 40 + i * 20, fish));
  tank(M, fish);
  crates(M, r);
  foamStack(M, r, fish);
  netRack(M);
  odds(M);
  seagull(M, 1.2, 0.04, 6.6, 2.4);
  seagull(M, -6.2, 0.66, 5.4, 1.2);
  stringPoles(M);
  Z.done();
  // 전구 (낮엔 하얀 유리알 · 밤엔 노랗게 빛남 · 몇 개마다 바닥에 은은한 불빛)
  { const spots = stringLightBulbs(), bulbMat = basic({ color: '#f4efe2' }); bulbMat.defines = { NO_GRADE: '' };
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), bulbMat, spots.length), o = new THREE.Object3D();
    spots.forEach(([x, y, z], i) => { o.position.set(ox + x, y, oz + z); o.updateMatrix(); bulbs.setMatrixAt(i, o.matrix); });
    bulbs.name = 'noryangjin-string-lights'; world.scene.add(bulbs);
    for (const [x, y, z] of spots.filter((_, i) => i % 4 === 2)) world.glowSpots?.push([ox + x, y, oz + z, 1.4, '#ffe2a0', [ox + x, oz + z]]);
    const day = new THREE.Color('#f4efe2'), night = new THREE.Color('#ffd76a');
    (world.landmarkTicks ||= []).push((dt, t, player) => {
      if (player && Math.hypot(player.x - ox, player.z - oz) > 90) return;
      bulbMat.color.copy(day).lerp(night, THREE.MathUtils.smoothstep(U.uDusk.value, 0.25, 0.75));
    }); }
  // 생선 손수레 (차양 없이 · 손잡이는 북쪽 · 짐칸은 길 쪽)
  const cart = zone(world, ox + S.cart.x, oz + S.cart.z, 0, { bulbs: [], flames: [] });
  drawFishCart(cart.M, { awning: false, fish: false });
  cart.done();
  // 손수레 짐칸 얼음 위 생선 더미 (가운데가 높게 · 두 층)
  { const B = FISH_CART_BED, len = B.x1 - B.x0;
    for (let i = 0; i < 12; i++) {
      const layer = i < 8 ? 0 : 1, u = layer ? (i - 9.5) * 0.32 : ((i % 4) - 1.5) * (len - 0.5) / 3, v = layer ? 0 : (i < 4 ? -0.2 : 0.2);
      fish.push([ICE_FISH[i % ICE_FISH.length], 'pile', S.cart.x + (B.x0 + B.x1) / 2 + u, B.y1 + 0.06 + layer * 0.08, S.cart.z + v, (i % 2 ? 0.2 : -0.2) + (layer ? 0.4 : 0), true, 0.95]);
    } }
  // 3D 생선 (재질별 한 덩어리) · 수조 물 (반투명 · 생선이 비쳐 보임)
  const fishGroup = new THREE.Group(); fishGroup.name = 'noryangjin-street-fish'; fishGroup.position.set(ox, 0, oz);
  for (const m of bakeFish(fish)) fishGroup.add(m);
  const { w: tw, h: th, d: td } = STREET_TANK;
  const water = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.08, th - 0.2, td - 0.08), toonMat({ color: '#6fc3e3', transparent: true, opacity: 0.38, depthWrite: false }));
  water.position.set(S.tank.x, 0.16 + (th - 0.2) / 2, S.tank.z); water.renderOrder = 2; fishGroup.add(water);
  world.scene.add(fishGroup);

  const cols = [];
  const rect = (x0, x1, z0, z1) => { const c = { type: 'r', x0: ox + x0, x1: ox + x1, z0: oz + z0, z1: oz + z1 }; world.addCollider(c); cols.push(c); };
  for (const { x, z } of S.stalls) rect(x - 1.25, x + 1.25, z - 0.55, z + 0.55);
  rect(S.tank.x - 1.05, S.tank.x + 1.05, S.tank.z - 0.5, S.tank.z + 0.5);
  rect(S.crates.x - 0.8, S.crates.x + 0.8, S.crates.z - 0.32, S.crates.z + 1.0);
  rect(S.net.x - 0.15, S.net.x + 0.95, S.net.z - 0.9, S.net.z + 1.1);
  rect(S.foam.x - 0.72, S.foam.x + 0.72, S.foam.z - 0.55, S.foam.z + 0.58);
  rect(S.odds.bucket[0] - 0.2, S.odds.bucket[0] + 0.62, S.odds.bucket[1] - 0.2, S.odds.bucket[1] + 0.2);
  for (const [x, z] of S.stringPoles) { const c = { type: 'c', x: ox + x, z: oz + z, r: 0.2 }; world.addCollider(c); cols.push(c); }
  rect(S.cart.x + FISH_CART_FOOT.x0, S.cart.x + FISH_CART_FOOT.x1, S.cart.z - FISH_CART_FOOT.hw, S.cart.z + FISH_CART_FOOT.hw);

  // 단풍나무: 섬 나무와 같은 모델 (world.treeList · city.js buildTrees) · 자리를 정해 심은 나무라 garden
  const maples = S.maples.map(([x, z, s], i) => ({ x: ox + x, z: oz + z, kind: 'autumn', s, ry: i * 1.7, garden: true }));
  for (const t of maples) { (world.treeList ||= []).push(t); world.addCollider({ type: 'c', x: t.x, z: t.z, r: 0.42 * t.s, decor: true }); }

  const lamps = S.lamps.map(([x, z]) => ({ x: ox + x, z: oz + z, kind: 'basic', ry: 0 }));
  (world.gardenLamps ||= []).push(...lamps);

  const { x0, x1, z0, z1 } = S.pave;
  for (let x = x0 + 0.5; x <= x1; x += 1) for (let z = z0 + 0.5; z <= z1 + 0.5; z += 1) {
    const c = { x: ox + x, z: oz + z, r: 1.0 };
    (world.propClear ||= []).push(c); (world.flowerClear ||= []).push(c); (world.viewClear ||= []).push(c);
  }
  return { origin: [ox, oz], colliders: cols, lamps, maples, fish };
}
