// 👗 피팅룸 탈의실 (성수 편집샵): 피팅룸을 누르면 가게 · 다른 주민 대신 천막 친 탈의실 배경 (interior.js setFitting)
//  캐릭터 발밑 기준 · 앞(+z)이 거울 시점 카메라 쪽
//  둘레: 크림 · 분홍 줄무늬 천막 (안쪽 면만 · 카메라가 어디로 가도 가게가 안 보이게 넉넉히)
//  뒤: 주름진 장밋빛 커튼 + 금색 커튼봉 · 고리 · 물결 덮개 · 양옆은 끈으로 묶어 젖힌 커튼
//  바닥: 나무 마루 + 둥근 러그 · 소품: 작은 의자 · 옷걸이 고리와 옷 · 쇼핑백
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { toonMat } from './toon.js';
import { canvasTexture } from './textures.js';

const ROSE = ['#e08a96', '#d27583'], GOLD = '#d9a83a', CREAM = '#fff4e2', WOOD = '#d9b48a', WOOD_DK = '#b98c5e';
export const BOOTH_BG = '#f6dfe2'; // 천막 밖(멀리) 배경색
const TENT = { w: 24, h: 9, d: 24 };

export function fittingBooth() {
  const g = new THREE.Group(); g.name = 'fittingBooth';
  // 천막: 안쪽을 보는 상자 (줄무늬 캔버스) · 바닥은 따로 그림
  const tentMat = toonMat({ map: stripeCanvas(), side: THREE.BackSide });
  tentMat.map.wrapS = tentMat.map.wrapT = THREE.RepeatWrapping; tentMat.map.repeat.set(10, 1);
  const tent = new THREE.Mesh(new THREE.BoxGeometry(TENT.w, TENT.h, TENT.d), tentMat);
  tent.position.set(0, TENT.h / 2 - 0.01, 0); g.add(tent);

  const M = new Merger(), F = new Merger({ round: false });
  // 바닥: 나무 마루 (판자 줄) + 둥근 러그
  F.box(TENT.w, 0.02, TENT.d, WOOD, 0, 0.0, 0);
  for (let x = -TENT.w / 2 + 0.5; x < TENT.w / 2; x += 0.5) F.box(0.025, 0.022, TENT.d, WOOD_DK, x, 0.002, 0);
  F.cyl(1.35, 1.35, 0.02, '#f4c6cf', 0, 0.02, 0.15, 40);
  F.cyl(1.1, 1.1, 0.022, '#fbe3e7', 0, 0.022, 0.15, 40);

  // 뒤 커튼: 반원 주름을 이어 붙인 장밋빛 천 (가운데가 캐릭터 뒤)
  const back = -1.55, top = 3.4, half = 3.0;
  for (let x = -half, i = 0; x < half; x += 0.3, i++) M.cyl(0.17, 0.19, top, ROSE[i % 2], x + 0.15, top / 2, back, 10, 1, 0.55);
  // 커튼봉 · 고리 · 물결 덮개
  M.geom(new THREE.CylinderGeometry(0.05, 0.05, half * 2 + 1.4, 10), GOLD, 0, top + 0.12, back + 0.05, 0, 1, 1, 1, 0, Math.PI / 2);
  for (const s of [-1, 1]) M.sphere(0.1, GOLD, s * (half + 0.7), top + 0.12, back + 0.05);
  for (let x = -half + 0.15; x < half; x += 0.3) M.geom(new THREE.TorusGeometry(0.07, 0.015, 6, 12), GOLD, x, top + 0.07, back + 0.05);
  M.box(half * 2 + 0.9, 0.42, 0.12, ROSE[0], 0, top + 0.42, back + 0.12);
  for (let x = -half - 0.3, i = 0; x < half + 0.4; x += 0.45, i++) M.sphere(0.23, ROSE[1], x, top + 0.2, back + 0.17, 1, 0.6, 0.35);
  M.box(half * 2 + 0.9, 0.05, 0.14, GOLD, 0, top + 0.64, back + 0.13);
  // 양옆: 끈으로 묶어 젖힌 커튼 (위는 넓고 허리에서 묶임 · 아래로 퍼짐)
  for (const s of [-1, 1]) {
    const x = s * (half + 0.35);
    M.cyl(0.5, 0.18, 1.7, ROSE[0], x, top - 0.85, back + 0.25, 12, 1, 0.6);
    M.cyl(0.18, 0.45, 1.7, ROSE[1], x, 0.85, back + 0.25, 12, 1, 0.6);
    M.geom(new THREE.TorusGeometry(0.2, 0.04, 6, 14), GOLD, x, 1.7, back + 0.25, 0, 1, 1, 0.65, Math.PI / 2);
    M.sphere(0.07, GOLD, x + s * 0.18, 1.62, back + 0.42);
  }
  // 소품: 작은 둥근 의자 (오른쪽) · 옷걸이 고리와 옷 · 쇼핑백 (왼쪽)
  M.cyl(0.32, 0.32, 0.12, '#f7d6dc', 2.05, 0.52, -0.75, 18);
  M.cyl(0.33, 0.33, 0.04, GOLD, 2.05, 0.45, -0.75, 18);
  for (const a of [0.4, 2.0, 3.6, 5.2]) M.box(0.04, 0.45, 0.04, GOLD, 2.05 + Math.cos(a) * 0.22, 0.22, -0.75 + Math.sin(a) * 0.22);
  M.box(0.06, 0.06, 0.25, GOLD, -2.3, 2.45, back + 0.18);
  M.geom(new THREE.TorusGeometry(0.06, 0.012, 6, 10, Math.PI), '#9aa3ab', -2.3, 2.42, back + 0.3, 0, 1, 1, 1, Math.PI);
  M.box(0.55, 0.03, 0.03, '#9aa3ab', -2.3, 2.3, back + 0.3, 0, 0, 0);
  M.box(0.5, 0.75, 0.06, '#8fd3b6', -2.3, 1.88, back + 0.32);
  M.box(0.22, 0.5, 0.06, '#8fd3b6', -2.62, 2.0, back + 0.32, 0, 0, -0.3);
  M.box(0.22, 0.5, 0.06, '#8fd3b6', -1.98, 2.0, back + 0.32, 0, 0, 0.3);
  M.box(0.4, 0.42, 0.2, '#f2c94c', -1.95, 0.22, -0.9, 0.4);
  M.geom(new THREE.TorusGeometry(0.1, 0.015, 6, 12, Math.PI), '#5a4a3a', -1.95, 0.43, -0.9, 0.4);

  for (const [mesh, sh] of [[M.build(vcMat()), true], [F.build(vcMat()), false]]) { mesh.castShadow = sh; mesh.receiveShadow = true; g.add(mesh); }
  return g;
}

// 천막 천: 크림 · 연분홍 세로 줄 + 위쪽 주름 그늘
function stripeCanvas() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = CREAM; x.fillRect(0, 0, 128, 256);
  x.fillStyle = '#f5c9d1'; x.fillRect(0, 0, 64, 256);
  const shade = x.createLinearGradient(0, 0, 128, 0);
  for (const [o, a] of [[0, 0.1], [0.25, 0], [0.5, 0.1], [0.75, 0], [1, 0.1]]) shade.addColorStop(o, `rgba(120,60,70,${a})`);
  x.fillStyle = shade; x.fillRect(0, 0, 128, 256);
  return canvasTexture(c, true);
}
