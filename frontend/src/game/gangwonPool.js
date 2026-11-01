// ============================================================
//  강원 아일랜드 리조트 수영장 (카지노 서쪽 · 가로세로 반듯하게)
//  - 흰 돌 데크 위 직사각형 수영장: 돌 테두리 · 물속 타일 무늬와 일렁이는 빛 · 한쪽 끝 계단과 사다리 · 밤엔 물속 조명
//  - 북쪽 줄 선베드 (누우면 하늘 보고 반듯이 · 바닷가와 같은 상호작용) · 파라솔 · 화분 · 횃불 · 물에 뜬 튜브와 플라밍고
//  - 지금은 물에 못 들어감 (물 둘레 충돌) · 물가에서 E → "수영복이 필요해요" (engine.js kind 'pool')
//    수영복 · 물 안 이동은 다음 작업: GANGWON_POOL 의 물 범위(water)와 수면 높이(WATER_Y)를 그대로 씀
// ============================================================
import * as THREE from 'three';
import { toonMat, U } from './toon.js';
import { GANGWON_ISLAND } from './seoulMap.js';
import { zone, lounger, umbrellaTable, tikiTorch, plant, flowers, coconutDrink } from './gangwonBeach.js';

const { x: IX, z: IZ } = GANGWON_ISLAND;
// 데크 가운데 · 크기 / 물 (데크 안 · 섬 좌표 기준 반폭)
export const GANGWON_POOL = { x: IX - 26, z: IZ - 5, deckW: 19, deckD: 13, water: { hw: 6.5, hd: 3.2, dz: 0.8 } };
export const POOL_WATER_Y = 0.2;      // 수면 높이 (테두리 윗면 0.3 바로 아래)
export const POOL_MESSAGE = '수영복을 입어야 들어갈 수 있어요 (수영장은 곧 열려요)';
// 수영장은 앞(+z)이 서쪽 바다를 보게 돌려 놓음 (POOL_RY) → 물의 긴 변(hw)이 남북 · 짧은 변(hd)이 동서
export const POOL_RY = -Math.PI / 2;
export const inPoolWater = (x, z) => {
  const { x: cx, z: cz, water: w } = GANGWON_POOL;
  return Math.abs(z - cz) < w.hw && Math.abs(x - (cx - w.dz)) < w.hd;
};

const STONE = '#f6f1e6', STONE_DK = '#e6dccb', COPING = '#fbf8f1', RAIL = '#dfe6ee';

// 물속 무늬: 하늘색 바탕 + 흰 타일 줄 + 일렁이는 빛 무늬 (밝은 그물) — 흐르게 offset
function poolTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 256, 256); gr.addColorStop(0, '#37b7e0'); gr.addColorStop(1, '#2a9fd0');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  g.strokeStyle = 'rgba(220,250,255,0.55)'; g.lineWidth = 3;
  for (let k = 0; k < 26; k++) {
    const x = (k * 71) % 256, y = (k * 113) % 256, r = 14 + (k * 7) % 18;
    g.beginPath();
    for (let a = 0; a <= 6.3; a += 0.5) { const rr = r * (0.75 + 0.25 * Math.sin(a * 3 + k)); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildGangwonPool(world, lights) {
  const P = GANGWON_POOL, W = P.water, Z = zone(world, P.x, P.z, POOL_RY, lights), M = Z.M;
  // 데크: 흰 돌판 (판 사이 얕은 줄)
  const n = 16;
  for (let i = 0; i < n; i++) M.box(P.deckW, 0.06, P.deckD / n - 0.03, i % 2 ? STONE : STONE_DK, 0, 0.03, -P.deckD / 2 + (i + 0.5) * (P.deckD / n));
  // 수영장 둘레 테두리 (넓은 흰 돌 · 높이 0.3) + 안쪽 벽 (짙은 하늘색 · 물 밑으로 깊어 보이게)
  const wz = W.dz, cw = 0.45;
  M.box(2 * W.hw + 2 * cw, 0.3, cw, COPING, 0, 0.15, wz - W.hd - cw / 2);
  M.box(2 * W.hw + 2 * cw, 0.3, cw, COPING, 0, 0.15, wz + W.hd + cw / 2);
  for (const sx of [-1, 1]) M.box(cw, 0.3, 2 * W.hd, COPING, sx * (W.hw + cw / 2), 0.15, wz);
  for (const [w, d, x, z] of [[2 * W.hw, 0.04, 0, wz - W.hd + 0.02], [2 * W.hw, 0.04, 0, wz + W.hd - 0.02], [0.04, 2 * W.hd, -W.hw + 0.02, wz], [0.04, 2 * W.hd, W.hw - 0.02, wz]]) M.box(w, 0.25, d, '#1f86b3', x, 0.12, z);
  // 동쪽 끝 계단 (물속으로 세 단 · 흰 모서리 줄) · 사다리 둘 (서쪽 끝 · 남쪽 변)
  for (let k = 0; k < 3; k++) { M.box(0.5, 0.05, 2.4, '#bfeaf7', W.hw - 0.25 - k * 0.5, POOL_WATER_Y - 0.03 - k * 0.04, wz); M.box(0.04, 0.051, 2.4, '#ffffff', W.hw - 0.48 - k * 0.5, POOL_WATER_Y - 0.02 - k * 0.04, wz); }
  for (const lx of [-W.hw + 1.2, -W.hw + 2.0]) {
    const z0 = wz - W.hd + 0.05;
    M.cyl(0.035, 0.035, 0.9, RAIL, lx, 0.65, z0 - 0.15, 8); M.box(0.07, 0.07, 0.45, RAIL, lx, 1.08, z0 - 0.02, 0, 0.5);
  }
  // 물: 잘게 나눈 판 (지평선 휨에 처지지 않게) · 무늬가 천천히 흐름 · 밤엔 물속 조명
  const tex = poolTexture(); tex.repeat.set(W.hw / 2, W.hd / 2);
  const waterMat = toonMat({ map: tex, transparent: true, opacity: 0.92, emissive: '#3fd6ff', emissiveIntensity: 0 });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2 * W.hw, 2 * W.hd, 26, 13).rotateX(-Math.PI / 2), waterMat);
  { const [x, z] = Z.at(0, wz); water.position.set(x, POOL_WATER_Y, z); } water.rotation.y = POOL_RY; water.receiveShadow = true; world.scene.add(water);
  for (const lx of [-4.5, -1.5, 1.5, 4.5]) { const [x, z] = Z.at(lx, wz); world.glowSpots?.push([x, 0.25, z, 2.4, '#7fe3ff', [x, z]]); }

  // 물에 못 들어가게 (물 + 테두리 안쪽 절반) — 수영 작업에서 이 충돌만 풀면 됨
  { const [x, z] = Z.at(0, wz); world.addCollider({ type: 'r', x0: x - W.hd - 0.2, x1: x + W.hd + 0.2, z0: z - W.hw - 0.2, z1: z + W.hw + 0.2, pool: true }); }
  // 물가 네 곳: E → 수영복 안내
  for (const [lx, lz] of [[0, wz - W.hd - 0.6], [0, wz + W.hd + 0.6], [-W.hw - 0.6, wz], [W.hw + 0.6, wz]]) {
    const [x, z] = Z.at(lx, lz);
    world.interactables.push({ x, z, r: 1.6, label: '🏊 수영장 들어가기', kind: 'pool' });
  }

  // 북쪽 줄: 선베드 넷 (수영장을 봄 · 누울 수 있음) + 사이사이 파라솔
  const LZ = -P.deckD / 2 + 1.6;
  for (const lx of [-6.6, -3.0, 3.0, 6.6]) {
    lounger(M, lx, LZ, 0); Z.col(lx, LZ - 0.45, 0.38); Z.col(lx, LZ + 0.25, 0.38);
    Z.seat(lx, LZ + 0.1, 0, 0.36, [0], { label: '선베드에 눕기', lie: true });
  }
  for (const lx of [-4.8, 4.8]) { umbrellaTable(M, lx, LZ - 0.2); Z.col(lx, LZ - 0.2, 0.5); coconutDrink(M, lx, 0.74, LZ - 0.2); }
  // 남쪽 줄: 의자 없이 화분 · 꽃 (산책로와 카바나 쪽으로 트임) · 네 모서리 횃불
  for (const lx of [-8, 8]) { plant(M, lx, P.deckD / 2 - 0.8); Z.col(lx, P.deckD / 2 - 0.8, 0.3); }
  for (const lx of [-3.2, 3.2]) flowers(M, lx, P.deckD / 2 - 0.6);
  for (const [lx, lz] of [[-P.deckW / 2 + 0.4, -P.deckD / 2 + 0.4], [P.deckW / 2 - 0.4, -P.deckD / 2 + 0.4], [-P.deckW / 2 + 0.4, P.deckD / 2 - 0.4], [P.deckW / 2 - 0.4, P.deckD / 2 - 0.4]]) { tikiTorch(Z, lx, lz); Z.col(lx, lz, 0.15); }
  Z.done();

  // 물에 뜬 튜브 · 플라밍고 (천천히 둥둥 · 흔들림)
  const ringMat = toonMat('#ff8fb1'), flamMat = toonMat('#ff9fbf'), beak = toonMat('#3a3030');
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.15, 10, 20).rotateX(Math.PI / 2), ringMat);
  const flamingo = new THREE.Group();
  flamingo.add(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.16, 10, 20).rotateX(Math.PI / 2), flamMat));
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.7, 8), flamMat); neck.position.set(0.4, 0.4, 0); flamingo.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), flamMat); head.position.set(0.48, 0.78, 0); flamingo.add(head);
  const bill = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 6).rotateZ(-Math.PI / 2), beak); bill.position.set(0.62, 0.74, 0); flamingo.add(bill);
  const floats = [[ring, -2.5, -0.6, 0], [flamingo, 2.2, 0.9, 1.7]];
  for (const [m] of floats) world.scene.add(m);
  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t, player) => {
    if (player && Math.hypot(player.x - P.x, player.z - P.z) > 70) return;
    tex.offset.set((t * 0.015) % 1, (t * 0.01) % 1);
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.25, 0.75);
    waterMat.emissiveIntensity = 0.55 * k;
    for (const [m, ox, oz, ph] of floats) {
      const [x, z] = Z.at(ox + 0.6 * Math.sin(t * 0.13 + ph), wz + oz + 0.4 * Math.cos(t * 0.11 + ph));
      m.position.set(x, POOL_WATER_Y + 0.05 + 0.03 * Math.sin(t * 1.4 + ph), z);
      m.rotation.set(0.06 * Math.sin(t * 1.2 + ph), t * 0.08 + ph, 0.06 * Math.cos(t * 1.1 + ph));
    }
  });
}
