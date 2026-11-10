// ============================================================
//  강원 아일랜드 수영장 옆 '수영복 상점' — 수영장 데크 북쪽 끝 (건물 없이 생선 판매 카트 같은 손수레 노점)
//   생선 카트와 같은 나무 손수레 · 흰색 · 하늘색 줄무늬 차양 (얼음 · 생선 · 생선 간판은 빼고)
//   짐칸 위: 개어 놓은 수영복 셋 (깅엄 초록 · 도트 차콜 · 세일러 파랑) + 차양 아래 가로대에 걸린 작은 원피스 셋 · '수영복 상점' 세로 깃발
//  파는 것: 수영복 칸 (category 'swim') 만 (kind 'swim-cart' → engine openShopPanel('swimshop') → CustomizationShop 수영복 칸)
//  자리는 수영장 (GANGWON_POOL) 데크 북쪽 끝 바로 밖 · 손님 쪽(+z) 이 수영장을 봄
// ============================================================
import * as THREE from 'three';
import { zone } from './gangwonBeach.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { drawFishCart, drawEaveBulbs, eaveBulbs, FISH_CART_BED as BED, FISH_CART_FOOT } from './gangwonFishCart.js';
import { GANGWON_POOL } from './gangwonPool.js';

// 수영장 데크는 돌려 놓아 (POOL_RY) 긴 변 deckW 가 남북 → 북쪽 끝 = z - deckW / 2
export const SWIM_CART = Object.freeze({ x: GANGWON_POOL.x, z: GANGWON_POOL.z - GANGWON_POOL.deckW / 2 - 2.6, ry: 0 });
const SUITS = [['#3e8a3e', '#2e5a34', '#f2f0e2'], ['#fbf4e8', '#3e3a3e', '#f6f2ea'], ['#fbf8f2', '#2e5aa8', '#2e4a8a']]; // [상의, 스커트, 무늬]
// 차양 앞 처마 전구 줄 (생선 카트와 같음 · 2026-11-10): 가운데 간판이 없어 처마 끝에서 끝까지 일곱 개 · 가운데가 가장 처짐
export const SWIM_CART_BULBS = eaveBulbs([-1.05, -0.7, -0.35, 0, 0.35, 0.7, 1.05], (dx) => 1 - (dx / 1.05) ** 2);
const BANNER = Object.freeze({ x: BED.x1 + 0.45, z: BED.hw + 0.25, pole: 2.6, w: 0.42, h: 1.5, text: '수\n영\n복\n상\n점' });

// 카트 모양 (그룹 안 좌표): 손수레 · 차양 + 짐칸 위 개어 놓은 수영복 · 가로대에 걸린 작은 원피스
export function drawSwimCart(M) {
  drawFishCart(M, { fish: false, ice: false, sign: false });
  const { x0, x1, hw, y1 } = BED, mid = (x0 + x1) / 2;
  M.box(x1 - x0 - 0.1, 0.06, hw * 2 - 0.1, '#e9dcc6', mid, y1 - 0.02, 0); // 짐칸 덮은 천
  SUITS.forEach(([top, skirt, dot], i) => { // 개어 놓은 수영복 (스커트 위에 상의 · 무늬 줄)
    const x = mid + (i - 1) * 0.55;
    M.box(0.42, 0.07, 0.36, skirt, x, y1 + 0.05, 0.05);
    M.box(0.42, 0.012, 0.05, dot, x, y1 + 0.09, 0.05);
    M.box(0.34, 0.06, 0.26, top, x, y1 + 0.12, 0.02);
  });
  // 차양 아래 가로대 + 걸린 작은 원피스 셋 (크롭 상의 · 퍼진 스커트)
  const rodY = 1.95;
  M.box(x1 - x0 - 0.2, 0.035, 0.035, '#9a6438', mid, rodY, 0);
  SUITS.forEach(([top, skirt], i) => {
    const x = mid + (i - 1) * 0.55;
    M.box(0.02, 0.1, 0.02, '#9a6438', x, rodY - 0.06, 0);
    M.box(0.22, 0.14, 0.03, top, x, rodY - 0.18, 0);
    M.geom(new THREE.CylinderGeometry(0.11, 0.2, 0.22, 10), skirt, x, rodY - 0.4, 0);
  });
}

// lights: 해변 전구 · 횃불 목록 (buildGangwonBeach 가 more 로 부를 때 넘김)
export function buildGangwonSwimCart(world, lights = { bulbs: [], flames: [] }) {
  const { x, z, ry } = SWIM_CART;
  const Z = zone(world, x, z, ry, lights);
  drawSwimCart(Z.M);
  drawEaveBulbs(Z, SWIM_CART_BULBS); // 처마 전구 줄 (해변 전구 목록 → 노을부터 켜짐)
  // '수영복 상점' 세로 깃발: 짐칸 뒤 끝 · 손님 쪽 모서리 밖 장대 (흰 바탕 · 파란 글씨 · 앞뒤 두 장)
  Z.M.cyl(0.035, 0.045, BANNER.pole, '#b8975e', BANNER.x, BANNER.pole / 2, BANNER.z, 8);
  Z.M.box(BANNER.w + 0.1, 0.04, 0.04, '#b8975e', BANNER.x + BANNER.w / 2 + 0.02, BANNER.pole - 0.08, BANNER.z);
  Z.done();
  const tex = signTexture(BANNER.text, { w: 40, h: 150, size: 22, bg: '#fbfaf5', fg: '#2e5aa8' });
  const [wx, wz] = Z.at(BANNER.x + BANNER.w / 2 + 0.02, BANNER.z);
  for (const back of [0, Math.PI]) {
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(BANNER.w, BANNER.h), toonMat({ map: tex }));
    cloth.position.set(wx, BANNER.pole - 0.1 - BANNER.h / 2, wz); cloth.rotation.y = ry + back; world.scene.add(cloth);
  }
  // 충돌: 생선 카트와 같은 손수레 자리 · 깃발 장대
  const [ax, az] = Z.at(FISH_CART_FOOT.x0, -FISH_CART_FOOT.hw), [bx, bz] = Z.at(FISH_CART_FOOT.x1, FISH_CART_FOOT.hw);
  world.addCollider({ type: 'r', x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
  Z.col(BANNER.x, BANNER.z, 0.1);
  // 손님 자리: 짐칸 앞 (수영장 쪽)
  const [sx, sz] = Z.at(0, BED.hw + 0.95);
  const spot = { kind: 'swim-cart', x: sx, z: sz, r: 1.5, label: '👙 수영복 상점 둘러보기', title: '👙 수영복 상점' };
  world.interactables.push(spot);
  world.landmarkPins?.push({ id: 'gangwon-swim-cart', name: '수영복 상점', x: sx, z: sz, a: { x, z, y: 2.4, hw: 1.2, hd: 1.2 } }); // 지도 · 검색 핀
  return spot;
}
