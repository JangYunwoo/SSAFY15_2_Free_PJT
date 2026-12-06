// ============================================================
//  강원 아일랜드 바닷가 온탕 둘 (클럽과 모닥불 라운지 사이 북동쪽 물가 · 참고: 보랏빛 스파)
//  - 강낭콩 모양 탕: 짙은 회색 돌 타일 테두리 · 연보라 · 분홍빛 물 (낮에도 은은하게 · 밤엔 환하게 빛남) · 바닥 물빛 · 거품
//  - 검은 손잡이 사다리 · 옆에 회색 돌 화분 상자 (덤불) · 분홍 열대꽃 · 흰 레이스 깔개 · 흰 소파
//  - 수영복을 입고 E (수영장과 같은 kind 'pool'): 탕 안 자리 둘에 몸을 담금 · 탕 안에서는 WASD 로 헤엄 (swim.js) · 아니면 수영복 안내
// ============================================================
import * as THREE from 'three';
import { basic, toonMat, U } from './toon.js';
import { GANGWON_ISLAND } from './seoulMap.js';
import { zone } from './gangwonBeach.js';
import { insidePolygon, SWIM_MARGIN } from './swim.js';

const { x: IX, z: IZ } = GANGWON_ISLAND;
// 온탕 자리 (섬 좌표) · 야자수는 이 둘레를 비움 (gangwonBeach.js BEACH_ZONES.spa)
export const GANGWON_SPAS = [{ x: IX + 16.5, z: IZ - 21 }, { x: IX + 24, z: IZ - 16.5 }];
const STONE = '#6b6878', STONE_LT = '#86839a';
export const SPA_WATER_Y = 0.36;
const SPA_Y = SPA_WATER_Y;
const K = 1.6; // 탕 크기 배율 (가로 2.6·세로 1.5 → 약 4.2·2.4)

// 강낭콩 모양 (가로 2.6 · 세로 1.5 · 한쪽이 오목) 둘레 점
function kidney(n = 40, s = 1) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, r = 1 - 0.22 * Math.max(0, Math.sin(a)) ** 3; // 위(+z) 쪽 가운데가 오목
    pts.push([Math.cos(a) * 1.3 * s * r, Math.sin(a) * 0.78 * s * (0.9 + 0.1 * Math.cos(2 * a))]);
  }
  return pts;
}
const RNG = (i, k = 0) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

function lace(M, x, z, r) { // 흰 레이스 깔개 (동그라미 무늬)
  M.cyl(r, r, 0.012, '#f6f3f8', x, 0.006, z, 28);
  for (let ring = 1; ring <= 3; ring++) for (let i = 0; i < 8 * ring; i++) { const a = (i / (8 * ring)) * Math.PI * 2, rr = r * ring / 3.4; M.cyl(0.05, 0.05, 0.014, '#e3dbe8', x + Math.cos(a) * rr, 0.008, z + Math.sin(a) * rr, 8); }
}
function tropicalFlower(M, x, z) {
  M.box(0.26, 0.2, 0.26, '#a7816a', x, 0.1, z);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; M.sphere(0.2, i % 2 ? '#f2a8d8' : '#e88cc8', x + Math.cos(a) * 0.14, 0.42, z + Math.sin(a) * 0.14, 0.3, 0.12, 1.0); }
  M.sphere(0.06, '#ffe08a', x, 0.45, z);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; M.sphere(0.16, '#5f9a5a', x + Math.cos(a) * 0.12, 0.28, z + Math.sin(a) * 0.12, 0.35, 0.12, 1.0); }
}
function planterBox(M, x, z, w) {
  M.box(w, 0.5, 0.6, STONE, x, 0.25, z); M.box(w + 0.06, 0.05, 0.66, STONE_LT, x, 0.52, z);
  for (let i = 0; i < Math.round(w / 0.3); i++) M.sphere(0.24 + 0.06 * RNG(i, 3), ['#6f8f62', '#7d9c6c', '#5f7f54'][i % 3], x - w / 2 + 0.2 + i * 0.3, 0.68 + 0.08 * RNG(i, 4), z + (RNG(i, 5) - 0.5) * 0.2, 1, 0.75, 1);
}
function whiteSofa(M, x, z) { // 흰 소파 (등받이는 바다 반대쪽)
  M.box(2.2, 0.38, 0.9, '#f1eef4', x, 0.19, z); M.box(2.2, 0.5, 0.25, '#f6f4f8', x, 0.6, z - 0.33);
  for (const sx of [-1, 1]) M.box(0.25, 0.55, 0.9, '#f6f4f8', x + sx * 1.0, 0.36, z);
  for (const sx of [-0.5, 0.5]) M.box(0.9, 0.08, 0.6, '#ffffff', x + sx, 0.42, z + 0.08);
}

export function buildGangwonSpa(world, lights) {
  const waters = [];
  GANGWON_SPAS.forEach((S, si) => {
    const Z = zone(world, S.x, S.z, 0, lights), M = Z.M;
    // 테두리: 둘레를 따라 돌 타일 (높이 0.45 · 바깥 아래는 조금 넓게)
    const outer = kidney(56, 1.18 * K), inner = kidney(56, K);
    for (let i = 0; i < outer.length; i++) {
      const [ox, oz] = outer[i], [ix, iz] = inner[i], [nx, nz] = outer[(i + 1) % outer.length];
      const mx = (ox + ix + nx) / 3, mz = (oz + iz + nz) / 3, len = Math.hypot(nx - ox, nz - oz) + 0.04, wid = Math.hypot(ox - ix, oz - iz) + 0.08;
      const ang = Math.atan2(nz - oz, nx - ox);
      M.box(len, 0.45, wid, i % 2 ? STONE : STONE_LT, mx, 0.225, mz, -ang);
      M.box(len * 0.95, 0.02, wid * 0.6, '#9b98ad', mx, 0.455, mz, -ang); // 타일 줄
    }
    // 물: 강낭콩 판 (안쪽 · 연보라 · 분홍) + 바닥 물빛 원 (환한 가운데)
    const sh = new THREE.Shape(); inner.forEach(([x, z], i) => (i ? sh.lineTo(x, -z) : sh.moveTo(x, -z)));
    const waterMat = toonMat({ color: '#c9a6f2', emissive: '#e7b8ff', emissiveIntensity: 0.25, transparent: true, opacity: 0.92 });
    const water = new THREE.Mesh(new THREE.ShapeGeometry(sh, 8).rotateX(-Math.PI / 2), waterMat);
    water.position.set(S.x, SPA_Y, S.z); world.scene.add(water);
    const glowMat = basic({ color: '#ffd6f4', transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }); glowMat.defines = { NO_GRADE: '' };
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.75 * K, 24).rotateX(-Math.PI / 2).scale(1.4, 1, 0.8), glowMat); glow.position.set(S.x - 0.2 * K, SPA_Y + 0.005, S.z + 0.1 * K); world.scene.add(glow);
    waters.push({ waterMat, glowMat, S });
    for (let i = 0; i < 6; i++) M.cyl(0.03, 0.03, 0.005, '#b48ad8', (-0.6 + (i % 3) * 0.12) * K, SPA_Y - 0.02, (-0.15 + Math.floor(i / 3) * 0.12) * K, 6); // 바닥 물구멍
    // 사다리 (오목한 쪽 · 검은 손잡이 둘)
    for (const sx of [-0.3, 0.3]) {
      const curve = new THREE.CatmullRomCurve3([[sx, 0.2, -0.45 * K], [sx, 0.85, -0.62 * K], [sx, 0.9, -0.82 * K], [sx, 0.46, -0.98 * K]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      M.geom(new THREE.TubeGeometry(curve, 12, 0.03, 6, false).toNonIndexed(), '#2b2a33');
    }
    Z.col(0, 0, 1.2 * K); Z.col(-0.9 * K, 0, 0.75 * K); Z.col(0.9 * K, 0, 0.75 * K);
    // 탕 안 자리 (수면 SPA_Y 가 가슴께 · 들어가는 쪽(+z)을 봄)
    const swimArea = kidney(40, K - SWIM_MARGIN / 0.9); // 헤엄쳐 다닐 수 있는 곳 (물 가장자리에서 몸 반지름만큼 안쪽)
    const inWater = { seats: [[S.x - 0.4 * K, S.z - 0.05 * K], [S.x + 0.45 * K, S.z]], seatH: SPA_Y - 0.28, ry: 0, surfaceY: SPA_Y, inside: (x, z) => insidePolygon(swimArea, x - S.x, z - S.z) };
    world.interactables.push({ x: S.x, z: S.z + 1.3 * K, r: 1.5 * K, label: '🛁 온탕 들어가기', kind: 'pool', water: inWater });
    // 옆 소품
    planterBox(M, 3.0, -0.2, 0.7); Z.col(3.0, -0.2, 0.45);
    tropicalFlower(M, -2.7, 1.3); tropicalFlower(M, 2.3, 1.6);
    lace(M, si ? -3.3 : 3.1, si ? -1.9 : 2.3, 0.75);
    if (si) { whiteSofa(M, 0.6, -2.9); Z.col(0, -2.9, 0.6); Z.col(1.2, -2.9, 0.6); Z.seat(0.6, -2.8, 0, 0.44, [-0.5, 0.5], { label: '소파에 앉기' }); }
    Z.done();
    world.glowSpots?.push([S.x, 0.4, S.z, 2.6 * K, '#e7b8ff', [S.x, S.z]]);
  });
  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t, player) => {
    if (player && Math.hypot(player.x - GANGWON_SPAS[0].x, player.z - GANGWON_SPAS[0].z) > 70) return;
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.25, 0.75);
    for (const [i, w] of waters.entries()) {
      w.waterMat.emissiveIntensity = 0.25 + 0.75 * k + 0.05 * Math.sin(t * 1.5 + i);
      w.glowMat.opacity = 0.2 + 0.5 * k + 0.05 * Math.sin(t * 2.1 + i * 2);
    }
  });
}
