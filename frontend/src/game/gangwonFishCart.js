// ============================================================
//  강원 아일랜드(카지노섬) 생선 판매 카트 — 분수쇼 호수 서쪽 산책로 가장자리
//   나무 손수레 (리벳 박힌 판자 옆면 · 살 있는 큰 나무 바퀴 · 앞으로 길게 나온 손잡이)
//   + 얼음 위 수북한 생선 (은빛 · 푸른빛 · 주황빛) + 나무 기둥 4개 위 흰색 · 하늘색 줄무늬 차양
//  판매는 노량진 수산시장 매입상과 같은 창 · 같은 서버 규칙 (kind 'fish-buyer' → FishMarket.jsx · FishingMarketService)
//  자리는 shared/fishCart.json (서버 FishCartSpot 이 같은 파일로 "카트 앞에 서 있는지" 확인)
//  모양은 다른 바닷가 소품처럼 Merger 로 한 덩어리 (gangwonBeach.js zone)
// ============================================================
import * as THREE from 'three';
import CART from '../../../shared/fishCart.json' with { type: 'json' };
import { zone } from './gangwonBeach.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';

export const FISH_CART = Object.freeze({ x: CART.x, z: CART.z, ry: Math.PI / 2, sellRadius: CART.sellRadius });
// 그룹 안 치수 (앞 = +z = 손님 쪽 · 세계에서는 동쪽 분수 쪽) · 긴 쪽 = x (세계 남북)
const BED = { x0: -1.0, x1: 1.0, hw: 0.55, y0: 0.52, y1: 0.95 }; // 짐칸
const WHEEL = { x: 0.15, r: 0.46, z: 0.66 };
const HANDLE = 0.95; // 짐칸 앞(-x)으로 나온 손잡이 길이
export const FISH_CART_FOOT = Object.freeze({ x0: BED.x0 - HANDLE - 0.1, x1: BED.x1 + 0.12, hw: WHEEL.z + 0.1 });

const WOOD = '#c98f55', WOOD_LT = '#dcaa70', WOOD_DK = '#9a6438', RIVET = '#5d6470', BAND = '#7b828c';
const ICE = '#e3f4fb', ICE_DK = '#c4e4f2';
const FISH = [ // [몸, 등, 배]
  ['#c9d3dc', '#8e9aa8', '#eef2f5'], // 은빛
  ['#4f86c6', '#2f5f97', '#bcd6ee'], // 푸른빛
  ['#f08a3c', '#cf6420', '#ffd2a8'], // 주황빛
];
const STRIPE = ['#fbfaf5', '#7cc6ee'];

const hash = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

// 리벳 박힌 판자 벽 (길이 len 은 x 방향 · ry 로 돌림)
function plankWall(M, cx, cz, len, ry) {
  const h = BED.y1 - BED.y0, n = 3, c = Math.cos(ry), s = Math.sin(ry);
  for (let i = 0; i < n; i++) {
    const y = BED.y0 + (i + 0.5) * (h / n);
    M.box(len, h / n - 0.025, 0.06, i % 2 ? WOOD : WOOD_LT, cx, y, cz, ry);
  }
  // 위 · 아래 쇠띠 + 리벳 줄
  for (const y of [BED.y0 + 0.04, BED.y1 - 0.04]) {
    M.box(len + 0.02, 0.05, 0.075, BAND, cx, y, cz, ry);
  }
  const k = Math.max(2, Math.round(len / 0.32));
  for (let i = 0; i <= k; i++) {
    const t = -len / 2 + 0.06 + (i / k) * (len - 0.12);
    for (const y of [BED.y0 + 0.13, BED.y1 - 0.13]) {
      const lx = t * c, lz = -t * s; // 벽을 따라
      const ox = 0.04 * s, oz = 0.04 * c; // 벽 바깥쪽
      M.sphere(0.022, RIVET, cx + lx + ox, y, cz + lz + oz);
      M.sphere(0.022, RIVET, cx + lx - ox, y, cz + lz - oz);
    }
  }
}

// 살 있는 큰 나무 바퀴 (축 = z)
function wheel(M, x, z) {
  const { r } = WHEEL, y = r;
  M.geom(new THREE.TorusGeometry(r - 0.05, 0.06, 6, 22), WOOD_DK, x, y, z);          // 나무 테
  M.geom(new THREE.TorusGeometry(r - 0.005, 0.022, 4, 22), BAND, x, y, z);          // 쇠 바퀴띠
  for (let i = 0; i < 8; i++) M.box(0.045, r * 2 - 0.12, 0.04, WOOD, x, y, z, 0, 0, (i / 8) * Math.PI); // 살 8개
  M.geom(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 10), WOOD_DK, x, y, z, 0, 1, 1, 1, Math.PI / 2); // 바퀴통
  M.geom(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 8), RIVET, x, y, z, 0, 1, 1, 1, Math.PI / 2);
}

// 생선 한 마리 (몸 길이 len · 방향 ry · 살짝 기울기 rz) · i 로 은빛 · 푸른빛 · 주황빛을 돌려 씀 (노량진 골목 노점도 같이 씀)
export function drawFish(M, i, x, y, z, len, ry, rz) {
  const [body, back, belly] = FISH[i % 3];
  const c = Math.cos(ry), s = Math.sin(ry);
  const along = (d) => [x + d * c, z - d * s];
  M.geom(new THREE.SphereGeometry(1, 10, 7), body, x, y, z, ry, len / 2, 0.075, 0.09, 0, rz);
  M.geom(new THREE.SphereGeometry(1, 8, 5), back, x, y + 0.035, z, ry, len * 0.36, 0.035, 0.05, 0, rz);
  M.geom(new THREE.SphereGeometry(1, 8, 5), belly, x, y - 0.03, z, ry, len * 0.32, 0.03, 0.06, 0, rz);
  const [tx, tz] = along(-len / 2 - 0.03); // 꼬리 지느러미: 몸 뒤로 V 자로 벌어진 납작한 두 갈래
  for (const k of [-1, 1]) M.geom(new THREE.BoxGeometry(0.14, 0.035, 0.02), back, tx, y + k * 0.03, tz, ry, 1, 1, 1, 0, rz + k * 0.6);
  const [ex, ez] = along(len * 0.36); // 눈 (양쪽)
  for (const side of [-1, 1]) {
    M.sphere(0.022, '#ffffff', ex + side * 0.07 * s, y + 0.02, ez + side * 0.07 * c);
    M.sphere(0.012, '#1d1d24', ex + side * 0.082 * s, y + 0.022, ez + side * 0.082 * c);
  }
}

// 짐칸 크기 (그룹 안 좌표) — 노량진 골목이 짐칸 위에 3D 생선(seaFishModel)을 직접 올릴 때 씀
export const FISH_CART_BED = Object.freeze({ ...BED });

/** 카트 모양만 (그룹 안 좌표) — 테스트 · 미리보기용으로 따로 씀 · awning: false 면 차양 · 간판 없이 손수레만 (노량진 골목)
 *  fish: false 면 짐칸 위 둥근 생선 더미를 그리지 않음 (노량진 골목은 3D 생선을 따로 올림)
 *  ice · sign: false 면 얼음 · 처마 생선 간판도 빼고 손수레 · 차양만 (수영장 옆 수영복 상점 · gangwonSwimCart.js) */
export function drawFishCart(M, { awning = true, fish = true, ice = true, sign = true } = {}) {
  const { x0, x1, hw, y0 } = BED, len = x1 - x0, mid = (x0 + x1) / 2;
  // 짐칸 바닥 · 판자 옆면 4개 · 모서리 쇠 덧판
  M.box(len, 0.08, hw * 2, WOOD_DK, mid, y0, 0);
  plankWall(M, mid, hw, len, 0);
  plankWall(M, mid, -hw, len, 0);
  plankWall(M, x0, 0, hw * 2, Math.PI / 2);
  plankWall(M, x1, 0, hw * 2, Math.PI / 2);
  for (const sx of [x0, x1]) for (const sz of [-hw, hw]) M.box(0.1, BED.y1 - y0 + 0.04, 0.1, BAND, sx, (y0 + BED.y1) / 2, sz);
  // 바퀴 굴대 · 바퀴 둘 · 앞쪽 받침 다리 (손잡이 쪽이 내려앉지 않게)
  M.geom(new THREE.CylinderGeometry(0.04, 0.04, WHEEL.z * 2 + 0.1, 8), RIVET, WHEEL.x, WHEEL.r, 0, 0, 1, 1, 1, Math.PI / 2);
  wheel(M, WHEEL.x, WHEEL.z); wheel(M, WHEEL.x, -WHEEL.z);
  for (const sz of [-hw + 0.1, hw - 0.1]) M.box(0.08, y0, 0.08, WOOD_DK, x0 + 0.12, y0 / 2, sz);
  // 앞으로 길게 나온 손잡이 두 대 + 손으로 잡는 가로대
  const hy = y0 + 0.12;
  for (const sz of [-0.42, 0.42]) M.box(HANDLE + 0.3, 0.07, 0.07, WOOD_DK, x0 - HANDLE / 2 + 0.15, hy, sz, 0, 0, -0.08);
  M.geom(new THREE.CylinderGeometry(0.045, 0.045, 0.9, 8), WOOD_LT, x0 - HANDLE + 0.02, hy + 0.04, 0, 0, 1, 1, 1, Math.PI / 2);
  // 짐칸을 채운 얼음 (둥근 덩어리) + 수북한 생선 (가운데가 높은 둔덕)
  if (ice) M.box(len - 0.1, 0.12, hw * 2 - 0.1, ICE_DK, mid, BED.y1 - 0.06, 0);
  if (ice) for (let i = 0; i < 16; i++) M.sphere(0.13 + hash(i, 1) * 0.06, i % 2 ? ICE : ICE_DK, x0 + 0.15 + hash(i, 2) * (len - 0.3), BED.y1 + 0.01, (hash(i, 3) - 0.5) * (hw * 2 - 0.3), 1, 0.55, 1);
  let n = 0;
  if (fish) for (const [layer, count, spread] of [[0, 18, 1], [1, 14, 0.8], [2, 9, 0.6], [3, 5, 0.38], [4, 2, 0.16]]) {
    for (let k = 0; k < count; k++, n++) {
      const u = (hash(n, 4) - 0.5) * (len - 0.45) * spread, v = (hash(n, 5) - 0.5) * (hw * 2 - 0.3) * spread;
      drawFish(M, n, mid + u, BED.y1 + 0.08 + layer * 0.09, v, 0.42 + hash(n, 6) * 0.14, hash(n, 7) * Math.PI * 2, (hash(n, 8) - 0.5) * 0.5);
    }
  }
  if (!awning) return;
  // 차양: 짐칸 네 귀퉁이 나무 기둥 + 앞(손님 쪽)으로 살짝 기운 줄무늬 천 + 앞 가장자리 물결 술
  const top = 2.3, ax = len / 2 + 0.2, az0 = -hw - 0.15, az1 = hw + 0.4;
  for (const sx of [x0 + 0.06, x1 - 0.06]) for (const sz of [-hw + 0.04, hw - 0.04]) {
    M.cyl(0.045, 0.05, top - BED.y1 + (sz > 0 ? -0.12 : 0), WOOD_DK, sx, (BED.y1 + top + (sz > 0 ? -0.12 : 0)) / 2, sz, 8);
  }
  const strips = 9, sw = (ax * 2) / strips, tilt = Math.atan2(0.18, az1 - az0);
  for (let i = 0; i < strips; i++) {
    M.box(sw + 0.005, 0.05, az1 - az0, STRIPE[i % 2], mid - ax + (i + 0.5) * sw, top - 0.06, (az0 + az1) / 2, 0, tilt);
    for (let k = 0; k < 2; k++) { // 앞 술 (반원 두 개씩)
      const fx = mid - ax + (i + 0.25 + k * 0.5) * sw;
      M.geom(new THREE.CylinderGeometry(sw / 4, sw / 4, 0.03, 10, 1, false, Math.PI / 2, Math.PI), STRIPE[i % 2], fx, top - 0.17, az1 + 0.01, 0, 1, 1, 1, Math.PI / 2);
    }
  }
  M.box(ax * 2 + 0.06, 0.05, 0.05, WOOD_DK, mid, top - 0.02, az0); // 뒤 처마 나무대
  M.box(ax * 2 + 0.06, 0.05, 0.05, WOOD_DK, mid, top - 0.15, az1);
  // 앞 처마에 매단 나무 간판 (주황 생선 그림)
  if (!sign) return;
  M.box(0.7, 0.32, 0.05, WOOD_LT, mid, top - 0.42, az1 + 0.02);
  M.box(0.74, 0.04, 0.06, WOOD_DK, mid, top - 0.25, az1 + 0.02);
  M.geom(new THREE.SphereGeometry(1, 10, 6), FISH[2][0], mid + 0.03, top - 0.42, az1 + 0.055, 0, 0.2, 0.08, 0.02);
  M.geom(new THREE.ConeGeometry(0.07, 0.12, 3), FISH[2][1], mid - 0.22, top - 0.42, az1 + 0.055, 0, 1, 1, 0.3, 0, -Math.PI / 2);
  M.sphere(0.018, '#1d1d24', mid + 0.15, top - 0.4, az1 + 0.075);
}

// 차양 앞 처마 전구 줄 (그룹 안 좌표): 가운데 나무 간판을 비켜 양쪽에 셋씩 · 살짝 처짐 (2026-11-06)
const EAVE_Z = BED.hw + 0.4 + 0.03, EAVE_Y = 2.3 - 0.15;
// 처마 전구 자리: dx = 짐칸 가운데에서 · sag(dx) = 처짐 정도 0~1 (1 이 가장 아래) — 수영복 상점 손수레도 같이 씀
export const eaveBulbs = (dxs, sag) => Object.freeze(dxs.map((dx) => Object.freeze({
  x: (BED.x0 + BED.x1) / 2 + dx, y: EAVE_Y - 0.1 - 0.04 * sag(dx), z: EAVE_Z,
})));
export const FISH_CART_BULBS = eaveBulbs([-1.05, -0.8, -0.55, 0.55, 0.8, 1.05], (dx) => 1 - (Math.abs(dx) - 0.55) / 0.5);
// 처마 전구 줄: 처마 아래 가는 전선 + 전구 (해변 전구와 같은 lights.bulbs → 노을부터 노랗게 · 빛 번짐도 전구 높이)
export function drawEaveBulbs(Z, bulbs) {
  const M = Z.M;
  M.box(2.2, 0.012, 0.012, '#5a4a3a', (BED.x0 + BED.x1) / 2, EAVE_Y - 0.06, EAVE_Z);
  for (const b of bulbs) { M.box(0.01, EAVE_Y - 0.06 - b.y, 0.01, '#5a4a3a', b.x, (EAVE_Y - 0.06 + b.y) / 2, b.z); Z.bulb(b.x, b.y, b.z, '#ffe7a8'); }
}
// '생선 팔아요' 세로 깃발 배너: 짐칸 뒤 끝 · 손님 쪽 모서리 밖 대나무 장대 (손님 서는 자리 · 산책로를 가리지 않게)
//  turn 0: 천 면이 손님 쪽(+z · 세계 동쪽 분수)을 정면으로 봄 → 분수 쪽에선 정면, 산책로 남 · 북에선 비스듬히 보임
//   (면이 산책로와 나란하면 분수 쪽에서 장대만 보였음)
export const FISH_CART_BANNER = Object.freeze({ x: BED.x1 + 0.45, z: BED.hw + 0.25, pole: 2.6, w: 0.42, h: 1.5, turn: 0, text: '생\n선\n팔\n아\n요' });

function bannerAndLights(Z, world, ry) {
  const M = Z.M, B = FISH_CART_BANNER;
  // 천 가운데: 장대에서 가로대를 따라 카트 바깥쪽으로 (차양과 겹치지 않게) · 가로대 방향 (cos turn, -sin turn)
  const off = B.w / 2 + 0.02, cx = B.x + Math.cos(B.turn) * off, cz = B.z - Math.sin(B.turn) * off;
  // 장대 · 위 가로대 (천을 매다는 대나무)
  M.cyl(0.035, 0.045, B.pole, '#b8975e', B.x, B.pole / 2, B.z, 8);
  M.box(B.w + 0.1, 0.04, 0.04, '#b8975e', cx, B.pole - 0.08, cz, B.turn);
  drawEaveBulbs(Z, FISH_CART_BULBS); // 처마 전구 줄
  // 천: 흰 · 하늘 줄무늬 차양과 같은 색 · 남색 글씨 · 앞뒤 두 장 (뒤에서 봐도 글씨가 바로)
  const tex = signTexture(B.text, { w: 40, h: 150, size: 22, bg: '#fbfaf5', fg: '#2f4a8a' });
  const [wx, wz] = Z.at(cx, cz);
  for (const back of [0, Math.PI]) {
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(B.w, B.h), toonMat({ map: tex }));
    cloth.position.set(wx, B.pole - 0.1 - B.h / 2, wz);
    cloth.rotation.y = ry + B.turn + back; // 그룹 안에서 turn 만큼 돌린 면 (앞 · 뒤 두 장)
    world.scene.add(cloth);
  }
}

// lights: 해변 전구 · 횃불 목록 (buildGangwonBeach 가 more 로 부를 때 넘김 · 그래야 전구가 실제로 켜짐)
export function buildGangwonFishCart(world, lights = { bulbs: [], flames: [] }) {
  const { x, z, ry } = FISH_CART;
  const Z = zone(world, x, z, ry, lights);
  drawFishCart(Z.M);
  bannerAndLights(Z, world, ry);
  Z.done();
  // 충돌: 손잡이 끝부터 짐칸 뒤까지 (그룹 x → 세계 -z · 그룹 z → 세계 +x)
  const [ax, az] = Z.at(FISH_CART_FOOT.x0, -FISH_CART_FOOT.hw), [bx, bz] = Z.at(FISH_CART_FOOT.x1, FISH_CART_FOOT.hw);
  world.addCollider({ type: 'r', x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
  Z.col(FISH_CART_BANNER.x, FISH_CART_BANNER.z, 0.1); // 배너 장대
  // 손님 자리: 짐칸 앞(분수 쪽) — 노량진 매입상과 같은 'fish-buyer' (engine openFishBuyer → FishMarket 창)
  const [sx, sz] = Z.at(0, BED.hw + 0.95);
  const spot = { kind: 'fish-buyer', x: sx, z: sz, r: 1.5, label: '🐟 생선 판매 카트에 생선 팔기', name: '생선 판매 카트', title: '🐟 카지노섬 생선 판매 카트' };
  world.interactables.push(spot);
  world.landmarkPins?.push({ id: 'gangwon-fish-cart', name: '생선 판매 카트', x: sx, z: sz, a: { x, z, y: 2.4, hw: 1.2, hd: 1.2 } }); // 지도 · 검색 핀
  return spot;
}
