// 👗 피팅룸 탈의실 (성수 옷가게) · 💇 프라이빗 룸 (홍대 미용실) · 💬 상담실 (뷰티 성형외과)
//  누르면 가게 · 다른 주민 대신 따로 된 방 배경 (interior.js setFitting · 가게 종류로 방을 고름)
//  캐릭터 발밑 기준 · 앞(+z)이 거울 시점 카메라 쪽 · 미용실 · 성형외과는 얼굴 시점이라 머리 둘레(높이 0.6~2.6 m) 뒤가 잘 보임
//  둘레: 두 색 줄무늬 천 (안쪽 면만 · 카메라가 어디로 가도 가게가 안 보이게 넉넉히)
//  탈의실: 주름진 장밋빛 커튼 + 금색 커튼봉 · 고리 · 물결 덮개 · 젖힌 커튼 · 나무 마루 + 둥근 러그 · 작은 의자 · 옷걸이 · 쇼핑백
//  프라이빗 룸: 나무 살 벽 · 둥근 조명 링 · 제품 선반 · 매달린 조명 · 드라이어 · 화분 · 연회색 타일 바닥
//  상담실: 흰 벽 + 민트 징두리 · 머리 뒤 분홍 아치 · 얼굴 비율 액자 · 상장 · 흰 수납장과 병 · 화분 · 밝은 마루
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { toonMat } from './toon.js';
import { canvasTexture } from './textures.js';

const ROSE = ['#e08a96', '#d27583'], GOLD = '#d9a83a', CREAM = '#fff4e2', WOOD = '#d9b48a', WOOD_DK = '#b98c5e';
const TENT = { w: 24, h: 9, d: 24 };
// 방마다: 둘레 천 두 색 · 천막 밖(멀리) 배경색 · 꾸미기
const THEMES = {
  boutique: { stripes: [CREAM, '#f5c9d1'], bg: '#f6dfe2', dress: dressingRoom },
  salon: { stripes: ['#f6f0ff', '#e4d8fb'], bg: '#ece4fb', dress: salonRoom },
  clinic: { stripes: ['#ffffff', '#e3f4ef'], bg: '#eef8f5', dress: clinicRoom },
};
export const boothBackground = (kind) => (THEMES[kind] || THEMES.boutique).bg;

export function fittingBooth(kind = 'boutique') {
  const theme = THEMES[kind] || THEMES.boutique;
  const g = new THREE.Group(); g.name = 'fittingBooth';
  // 천막: 안쪽을 보는 상자 (줄무늬 캔버스) · 바닥은 따로 그림
  const tentMat = toonMat({ map: stripeCanvas(theme.stripes), side: THREE.BackSide });
  tentMat.map.wrapS = tentMat.map.wrapT = THREE.RepeatWrapping; tentMat.map.repeat.set(10, 1);
  const tent = new THREE.Mesh(new THREE.BoxGeometry(TENT.w, TENT.h, TENT.d), tentMat);
  tent.position.set(0, TENT.h / 2 - 0.01, 0); g.add(tent);

  const M = new Merger(), F = new Merger({ round: false });
  theme.dress(M, F, g);
  for (const [mesh, sh] of [[M.build(vcMat()), true], [F.build(vcMat()), false]]) { mesh.castShadow = sh; mesh.receiveShadow = true; g.add(mesh); }
  return g;
}

// 👗 탈의실 (옷가게 피팅룸)
function dressingRoom(M, F) {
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
}

// 💇 프라이빗 룸 (미용실): 혼자 쓰는 작은 방 — 머리 뒤는 나무 살 벽 · 양옆 조명 링 · 제품 선반
function salonRoom(M, F) {
  const back = -1.55, LILAC = '#c3a6ff', OAK = '#e2c39b', OAK_DK = '#c9a47a', STEEL = '#9aa3ab', PLUM = '#5a4a6a';
  // 바닥: 연회색 큰 타일 + 둥근 러그
  F.box(TENT.w, 0.02, TENT.d, '#e9e6ef', 0, 0, 0);
  for (let x = -TENT.w / 2 + 0.8; x < TENT.w / 2; x += 0.8) F.box(0.02, 0.022, TENT.d, '#d6d1df', x, 0.002, 0);
  for (let z = -TENT.d / 2 + 0.8; z < TENT.d / 2; z += 0.8) F.box(TENT.w, 0.022, 0.02, '#d6d1df', 0, 0.002, z);
  F.cyl(1.3, 1.3, 0.02, '#ddd0fb', 0, 0.022, 0.15, 40);
  // 뒤: 나무 살 벽 (밝은 원목 두 색 번갈아) + 위 · 아래 띠
  const wall = 6.4, h = 3.2;
  M.box(wall, h, 0.06, '#f4ecdf', 0, h / 2, back - 0.08);
  for (let x = -wall / 2 + 0.1, i = 0; x < wall / 2; x += 0.2, i++) M.box(0.12, h - 0.3, 0.06, i % 2 ? OAK : OAK_DK, x, h / 2, back);
  M.box(wall, 0.12, 0.12, WOOD_DK, 0, h, back + 0.02); M.box(wall, 0.18, 0.12, WOOD_DK, 0, 0.09, back + 0.02);
  // 왼쪽: 둥근 조명 링 (스탠드) · 오른쪽: 제품 선반 두 칸 (병 · 통)
  M.geom(new THREE.TorusGeometry(0.42, 0.05, 10, 32), '#fff6d8', -2.05, 1.75, back + 0.12);
  M.cyl(0.03, 0.03, 1.3, STEEL, -2.05, 0.65, back + 0.12, 8);
  M.cyl(0.22, 0.25, 0.04, STEEL, -2.05, 0.02, back + 0.12, 16);
  for (const y of [1.25, 1.85]) {
    M.box(1.1, 0.05, 0.3, OAK_DK, 2.1, y, back + 0.2);
    for (const x of [1.65, 2.55]) M.box(0.04, 0.12, 0.04, STEEL, x, y - 0.07, back + 0.1);
  }
  for (const [x, r, bh, c] of [[1.72, 0.09, 0.3, LILAC], [1.92, 0.07, 0.22, '#ffb3c7'], [2.1, 0.1, 0.34, '#8fd3b6'], [2.3, 0.07, 0.2, '#ffffff'], [2.48, 0.08, 0.28, '#f2c94c']]) {
    M.cyl(r, r, bh, c, x, 1.275 + bh / 2, back + 0.2, 12);
    M.cyl(r * 0.4, r * 0.4, 0.06, PLUM, x, 1.275 + bh + 0.03, back + 0.2, 8);
  }
  for (const [x, c] of [[1.75, '#ffffff'], [2.0, LILAC], [2.25, '#ffb3c7'], [2.47, '#ffffff']]) M.box(0.16, 0.2, 0.16, c, x, 1.975, back + 0.2);
  // 매달린 조명 둘 (줄 + 갓 + 전구)
  for (const x of [-1.15, 1.15]) {
    M.cyl(0.01, 0.01, 1.5, '#5a4a3a', x, 3.15, -0.6, 6);
    M.cyl(0.08, 0.3, 0.26, '#f7f2ea', x, 2.3, -0.6, 18);
    M.sphere(0.08, '#fff6d8', x, 2.16, -0.6);
  }
  // 드라이어 (벽 고리) · 화분 (오른쪽 바닥)
  M.box(0.06, 0.06, 0.2, STEEL, -1.25, 1.55, back + 0.12);
  M.cyl(0.08, 0.1, 0.32, PLUM, -1.25, 1.36, back + 0.25, 12);
  M.geom(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 14), PLUM, -1.25, 1.55, back + 0.3, 0, 1, 1, 1, Math.PI / 2);
  M.cyl(0.22, 0.17, 0.4, '#ffffff', 2.4, 0.2, -0.85, 16);
  for (const [dx, dz, s] of [[0, 0, 0.32], [0.14, 0.06, 0.24], [-0.13, -0.04, 0.26]]) M.sphere(s, '#7fbf8e', 2.4 + dx, 0.6 + s * 0.6, -0.85 + dz, 1, 1.2, 1);
}

// 💬 상담실 (성형외과): 깨끗한 흰 방 — 머리 뒤는 분홍 아치 · 양옆 얼굴 비율 액자 · 상장 · 흰 수납장
function clinicRoom(M, F, g) {
  const back = -1.55, MINT = '#bfe6dc', PINK = '#ffd9e1', GOLD_LT = '#e6c27a';
  // 바닥: 밝은 마루 + 둥근 연민트 러그
  F.box(TENT.w, 0.02, TENT.d, '#f1e6d8', 0, 0, 0);
  for (let x = -TENT.w / 2 + 0.6; x < TENT.w / 2; x += 0.6) F.box(0.02, 0.022, TENT.d, '#e2d3c0', x, 0.002, 0);
  F.cyl(1.3, 1.3, 0.02, '#d9f1ea', 0, 0.022, 0.15, 40);
  // 뒤: 흰 벽 + 민트 징두리 + 흰 띠
  const wall = 6.4;
  M.box(wall, 3.2, 0.06, '#fdfbf8', 0, 1.6, back - 0.08);
  M.box(wall, 0.9, 0.08, MINT, 0, 0.45, back - 0.02); M.box(wall, 0.05, 0.1, '#ffffff', 0, 0.92, back);
  // 가운데: 머리 뒤 분홍 아치 (아래 네모 + 위 반원) · 금색 테
  const aw = 1.9, ah = 1.5, ay = 0.95;
  M.box(aw, ah, 0.05, PINK, 0, ay + ah / 2, back + 0.02);
  M.geom(new THREE.CylinderGeometry(aw / 2, aw / 2, 0.05, 32, 1, false, -Math.PI / 2, Math.PI), PINK, 0, ay + ah, back + 0.02, 0, 1, 1, 1, Math.PI / 2);
  M.geom(new THREE.TorusGeometry(aw / 2, 0.03, 6, 32, Math.PI), GOLD_LT, 0, ay + ah, back + 0.06);
  for (const s of [-1, 1]) M.box(0.06, ah, 0.06, GOLD_LT, s * aw / 2, ay + ah / 2, back + 0.06);
  // 왼쪽: 얼굴 비율 액자 (그림) · 오른쪽: 작은 상장 액자
  const chart = faceChartCanvas();
  if (chart) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.0), toonMat({ map: canvasTexture(chart) }));
    m.position.set(-2.05, 1.85, back + 0.075); g.add(m);
  }
  M.box(0.92, 1.12, 0.05, GOLD_LT, -2.05, 1.85, back + 0.04);
  M.box(0.62, 0.46, 0.05, GOLD_LT, 2.05, 2.25, back + 0.04); M.box(0.54, 0.38, 0.06, '#fffaf0', 2.05, 2.25, back + 0.05);
  M.box(0.3, 0.03, 0.07, ROSE[0], 2.05, 2.3, back + 0.07); M.box(0.38, 0.02, 0.07, '#c9c2b8', 2.05, 2.18, back + 0.07);
  // 오른쪽 아래: 흰 수납장 (위에 병 · 거즈 통)
  M.box(1.1, 1.0, 0.45, '#ffffff', 2.05, 0.5, back + 0.25);
  M.box(0.02, 0.8, 0.02, '#d8d2ca', 2.05, 0.5, back + 0.48);
  for (const s of [-1, 1]) M.box(0.04, 0.12, 0.03, '#c9c2b8', 2.05 + s * 0.08, 0.6, back + 0.49);
  for (const [x, r, bh, c] of [[1.7, 0.07, 0.24, '#bfe6f7'], [1.9, 0.09, 0.3, '#ffffff'], [2.12, 0.06, 0.2, '#ffb3c7']]) {
    M.cyl(r, r, bh, c, x, 1.0 + bh / 2, back + 0.25, 12);
    M.cyl(r * 0.5, r * 0.5, 0.05, '#9aa3ab', x, 1.0 + bh + 0.025, back + 0.25, 8);
  }
  M.cyl(0.13, 0.13, 0.18, '#d9f1ea', 2.4, 1.09, back + 0.25, 16);
  // 왼쪽 아래: 화분
  M.cyl(0.22, 0.17, 0.4, '#f7d6dc', -2.4, 0.2, -0.85, 16);
  for (const [dx, dz, s] of [[0, 0, 0.3], [0.13, 0.05, 0.22], [-0.12, -0.05, 0.25]]) M.sphere(s, '#7fbf8e', -2.4 + dx, 0.58 + s * 0.6, -0.85 + dz, 1, 1.2, 1);
}

// 얼굴 비율 액자: 크림 바탕에 달걀형 얼굴 선 · 가로 · 세로 비율선 (점선) · 눈 · 코 · 입
function faceChartCanvas() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 160; c.height = 200; const x = c.getContext('2d');
  x.fillStyle = '#fffaf0'; x.fillRect(0, 0, 160, 200);
  x.strokeStyle = ROSE[0]; x.lineWidth = 3;
  x.beginPath(); x.ellipse(80, 102, 46, 62, 0, 0, Math.PI * 2); x.stroke();
  x.strokeStyle = '#8fc7b8'; x.lineWidth = 2; x.setLineDash([6, 5]);
  for (const y of [70, 100, 128]) { x.beginPath(); x.moveTo(22, y); x.lineTo(138, y); x.stroke(); }
  x.beginPath(); x.moveTo(80, 34); x.lineTo(80, 170); x.stroke();
  x.setLineDash([]); x.fillStyle = '#5a4a3a';
  for (const s of [-1, 1]) { x.beginPath(); x.ellipse(80 + s * 20, 100, 6, 4, 0, 0, Math.PI * 2); x.fill(); }
  x.strokeStyle = '#5a4a3a'; x.lineWidth = 2;
  x.beginPath(); x.moveTo(80, 106); x.lineTo(76, 122); x.lineTo(84, 122); x.stroke();
  x.strokeStyle = ROSE[0]; x.lineWidth = 3;
  x.beginPath(); x.arc(80, 132, 11, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
  return c;
}

// 둘레 천: 두 색 세로 줄 + 위쪽 주름 그늘
function stripeCanvas([a, b]) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = a; x.fillRect(0, 0, 128, 256);
  x.fillStyle = b; x.fillRect(0, 0, 64, 256);
  const shade = x.createLinearGradient(0, 0, 128, 0);
  for (const [o, a] of [[0, 0.1], [0.25, 0], [0.5, 0.1], [0.75, 0], [1, 0.1]]) shade.addColorStop(o, `rgba(120,60,70,${a})`);
  x.fillStyle = shade; x.fillRect(0, 0, 128, 256);
  return canvasTexture(c, true);
}
