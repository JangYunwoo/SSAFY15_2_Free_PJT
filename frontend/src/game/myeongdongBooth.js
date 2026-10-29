// 명동 관광안내소 (중구): 짙은 갈색 나무 가로살 부스 하나 · 안에 계산대 · 안내원 별이 · 위에 동그라미 i 간판 · 앞에 지도 진열대 · 입간판
//  부지는 seoulMap LANDMARKS myeongdong (landmarkSites size 4×3칸 · 앞은 남쪽) · 모양은 부지 가운데 기준 칸 (배율 전, 그룹이 1.5배)
//  부스 뒤는 터 둠: 별이는 걸어 다니는 주민이라(서버 시간표) 안내소 시간(host.guide)에 뒤로 들어와 계산대 뒤에 섬
//  부지 밖 둘레(옛 가게 거리 자리)는 섬 좌표 그대로 화단 · 벤치 · 가로등 (배율 없이 · 벤치 앉기는 섬 좌표 자리)
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { bench } from './hanParkScene.js';
import { planterBox } from './shopFront.js';

const WOOD = '#6a4128', WOOD_DK = '#4a2c1a', WOOD_LT = '#83563a', PAPER = '#fff6dc';
// 부스 (배율 전): 폭 BW · 앞 z FRONT · 뒤 z BACK · 높이 TOP · 계산대 높이 DESK
const BW = 1.5, FRONT = 0.05, BACK = -0.85, TOP = 1.75, DESK = 0.55;
const HX = BW / 2;

let G = null;
function shapes() {
  if (G) return G;
  const disc = new THREE.CylinderGeometry(1, 1, 1, 28);
  const ring = new THREE.TorusGeometry(1, 0.09, 6, 28);
  const st = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.04 : 0.1, a = Math.PI / 2 + (i * Math.PI) / 5; i ? st.lineTo(Math.cos(a) * r, Math.sin(a) * r) : st.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const star = new THREE.ExtrudeGeometry(st, { depth: 0.04, bevelEnabled: false });
  G = { disc, ring, star };
  return G;
}

// 가로살 판: (x0, z0) → (x1, z1) 사이 · y0 ~ y1 높이에 살을 step 간격으로
function slats(M, x0, z0, x1, z1, y0, y1, step = 0.13) {
  const len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(-(z1 - z0), x1 - x0);
  for (let y = y0 + 0.04; y < y1; y += step) M.box(len, 0.07, 0.04, WOOD, (x0 + x1) / 2, y, (z0 + z1) / 2, ry);
}

export function buildMyeongdongBooth({ M, col, colC, sign, marker, mini, add, world, l, s }) {
  const g = shapes();
  // 기둥 넷 · 위 테두리 · 지붕 살 (앞뒤로 걸친 살 · 사이로 하늘이 조금 보임)
  for (const x of [-HX, HX]) for (const z of [BACK, FRONT]) M.box(0.09, TOP, 0.09, WOOD_DK, x, TOP / 2, z);
  for (const z of [BACK, FRONT]) M.box(BW + 0.1, 0.09, 0.1, WOOD_DK, 0, TOP, z);
  for (const x of [-HX, HX]) M.box(0.1, 0.09, FRONT - BACK + 0.1, WOOD_DK, x, TOP, (FRONT + BACK) / 2);
  for (let i = 0; i < 9; i++) M.box(0.11, 0.05, FRONT - BACK + 0.12, WOOD, -HX + 0.08 + i * ((BW - 0.16) / 8), TOP + 0.07, (FRONT + BACK) / 2);
  // 양옆 가로살 벽 (아래부터 지붕까지) · 앞면: 계산대 아래 살 · 창 위 살 (가운데 창으로 안내원이 보임) · 뒤는 비움 (별이가 드나듦)
  for (const x of [-HX, HX]) slats(M, x, BACK, x, FRONT, 0, TOP - 0.05);
  slats(M, -HX, FRONT, HX, FRONT, 0, DESK - 0.03);
  slats(M, -HX, FRONT, HX, FRONT, 1.32, TOP - 0.05);
  // 계산대: 앞 상판 · 안쪽 선반 · 안내 단말(화면) · 지도 더미 · 종
  M.box(BW, 0.05, 0.34, WOOD_LT, 0, DESK, FRONT - 0.12);
  M.box(BW - 0.1, 0.04, 0.24, WOOD, 0, DESK - 0.2, FRONT - 0.14);
  M.box(0.26, 0.04, 0.18, '#2c2f38', -0.32, DESK + 0.045, FRONT - 0.14);
  M.box(0.26, 0.17, 0.03, '#2c2f38', -0.32, DESK + 0.15, FRONT - 0.21, 0, -0.25);
  M.box(0.22, 0.12, 0.01, '#8f7cff', -0.32, DESK + 0.16, FRONT - 0.19, 0, -0.25, 0, true);
  for (let i = 0; i < 3; i++) M.box(0.2, 0.012, 0.14, ['#bfe3a6', PAPER, '#ffd6a0'][i], 0.28 + i * 0.012, DESK + 0.03 + i * 0.013, FRONT - 0.1 - i * 0.01, i * 0.12);
  M.cyl(0.035, 0.05, 0.03, '#e7c25a', 0.55, DESK + 0.04, FRONT - 0.1, 10); M.sphere(0.02, '#e7c25a', 0.55, DESK + 0.07, FRONT - 0.1);
  // 왼쪽 옆 접이 선반 (컵 · 쟁반)
  M.box(0.36, 0.04, 0.5, WOOD_LT, -HX - 0.2, DESK + 0.08, (FRONT + BACK) / 2 + 0.05);
  M.box(0.04, 0.3, 0.04, WOOD_DK, -HX - 0.32, DESK - 0.08, (FRONT + BACK) / 2 + 0.05, 0, 0, -0.55);
  M.box(0.22, 0.015, 0.16, '#8e939b', -HX - 0.2, DESK + 0.105, (FRONT + BACK) / 2 - 0.05);
  M.cyl(0.03, 0.025, 0.08, '#fff1dc', -HX - 0.15, DESK + 0.15, (FRONT + BACK) / 2 + 0.17, 8); M.cyl(0.031, 0.031, 0.025, '#7a4a2a', -HX - 0.15, DESK + 0.2, (FRONT + BACK) / 2 + 0.17, 8);
  // 부스 위: 동그라미 안에 i (파란 원판 · 흰 테 · 흰 i) · 옆에 작은 노란 별 둘
  const iy = TOP + 0.42, iz = FRONT - 0.02;
  M.box(0.05, 0.22, 0.05, WOOD_DK, 0, TOP + 0.13, iz - 0.04);
  M.geom(g.disc, '#3d8bd4', 0, iy, iz, 0, 0.3, 0.05, 0.3, Math.PI / 2);
  M.geom(g.ring, '#ffffff', 0, iy, iz + 0.03, 0, 0.27, 0.27, 0.27);
  M.sphere(0.04, '#ffffff', 0, iy + 0.13, iz + 0.04);
  M.box(0.065, 0.2, 0.03, '#ffffff', 0, iy - 0.05, iz + 0.04);
  M.box(0.11, 0.035, 0.03, '#ffffff', -0.02, iy + 0.04, iz + 0.04); M.box(0.13, 0.035, 0.03, '#ffffff', 0, iy - 0.14, iz + 0.04);
  for (const [x, y, k] of [[-0.43, iy + 0.12, 1], [0.42, iy + 0.02, 0.75]]) M.geom(g.star, '#ffd23f', x, y, iz, 0, k, k, k);
  // 부스 앞 오른쪽: 지도 · 리플릿 진열대 (세 단 · 칸마다 색 리플릿)
  const rx = 0.66, rz = 0.55, LEAF = ['#7fc8f0', '#ffd23f', '#a5e07f', '#f4a6c0', PAPER, '#ffb37a'];
  for (const sx of [-1, 1]) M.box(0.04, 0.5, 0.3, WOOD, rx + sx * 0.3, 0.25, rz);
  M.box(0.6, 0.06, 0.3, WOOD_DK, rx, 0.03, rz);
  for (let t = 0; t < 3; t++) {
    const y = 0.14 + t * 0.13, z = rz + 0.1 - t * 0.09;
    M.box(0.58, 0.1, 0.03, WOOD, rx, y, z + 0.04);
    for (let k = 0; k < 3; k++) M.box(0.15, 0.16, 0.01, LEAF[(t * 3 + k) % LEAF.length], rx - 0.18 + k * 0.18, y + 0.08, z, 0, -0.25);
  }
  col(rx - 0.33, rx + 0.33, rz - 0.17, rz + 0.17);
  // 부스 앞 왼쪽: 작은 입간판 (검은 틀 A자 · 앞판에 섬 지도 그림 · 글자 없음)
  const ax = -0.72, az = 0.5;
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) M.box(0.03, 0.62, 0.03, '#33363d', ax + sx * 0.17, 0.3, az + sz * 0.08, 0, -sz * 0.17);
  M.box(0.36, 0.42, 0.02, '#33363d', ax, 0.38, az + 0.1, 0, -0.17);
  M.box(0.32, 0.38, 0.01, '#f4f0e4', ax, 0.38, az + 0.112, 0, -0.17, 0, true);
  for (const [dx, dy, w, h, c] of [[-0.07, 0.07, 0.12, 0.1, '#a5e07f'], [0.07, -0.06, 0.1, 0.12, '#a5e07f'], [0, 0, 0.3, 0.025, '#c9b38a'], [0.02, 0.02, 0.025, 0.32, '#c9b38a'], [0.08, 0.09, 0.08, 0.06, '#7fc8f0']]) M.box(w, h, 0.005, c, ax + dx, 0.38 + dy, az + 0.118 - dy * 0.17, 0, -0.17, 0, true);
  M.sphere(0.025, '#e8413a', ax - 0.03, 0.41, az + 0.125);
  colC(ax, az, 0.2);
  // 부딪힘: 양옆 벽 · 앞 계산대 (뒤는 비움) · 옆 접이 선반
  for (const x of [-HX, HX]) col(x - 0.06, x + 0.06, BACK - 0.05, FRONT + 0.05);
  col(-HX, HX, FRONT - 0.3, FRONT + 0.05);
  col(-HX - 0.4, -HX, (FRONT + BACK) / 2 - 0.2, (FRONT + BACK) / 2 + 0.3);
  // 말 걸기는 계산대 앞 · 안내원 별이는 계산대 뒤 (npcs.js buildVillagers 가 hostAt 자리에 세움 · 남쪽을 봄)
  marker(0, TOP + 1.0, FRONT - 0.3);
  mini('guide', '명동 길 안내 도우미', 0, 0.55, 0, 1.35, 1.4);
  world.interactables.at(-1).hostAt = { x: l.x, z: l.z + (FRONT - 0.55) * s, face: 0 };
  sign('명동', '명동 (중구)', ['쇼핑과 길거리 음식으로 유명한 명동이에요.\n작은 관광안내소에서 여행자들에게 길을 알려 줘요.', '길을 묻는 여행자를 도와줄 수 있을까요?'], 1.3, 0.9);
  surroundings({ world, l });
}

// 부지 밖 둘레 (옛 가게 거리 자리 · 섬 좌표 그대로): 양옆 벤치 · 네 귀퉁이 화단 · 앞 양옆 가로등
//  비워 두는 자리: 앞쪽 가운데 (출입구 · 별이 생활 지점 myeongdong.shops) · 북동쪽 하숙집 지점 · 부스 뒤 (별이가 드나드는 길)
function surroundings({ world, l }) {
  const D = new Merger(), x0 = l.x - 3, x1 = l.x + 3; // 부지 양옆 바깥 (부지 반폭 2 + 1칸)
  const solid = (x, z, hw, hd) => world.addCollider({ type: 'r', x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd });
  for (const [x, ry] of [[x0 - 0.1, Math.PI / 2], [x1 + 0.1, -Math.PI / 2]]) { bench(D, x, l.z, ry, world); solid(x, l.z, 0.32, 0.9); }
  for (const x of [x0, x1]) for (const z of [l.z - 1.9, l.z + 1.7]) { planterBox(D, { x, z, w: 1.1, col: WOOD }); solid(x, z, 0.58, 0.22); }
  for (const x of [x0 + 0.9, x1 - 0.9]) {
    const z = l.z + 2.1;
    D.cyl(0.05, 0.07, 2.0, '#4c5560', x, 1.0, z, 6); D.box(0.28, 0.06, 0.28, '#4c5560', x, 2.02, z); D.sphere(0.13, '#fff3cf', x, 2.14, z);
    world.glowSpots?.push([x, (world.groundY?.(x, z) || 0) + 2.14, z, 2.4, '#ffb867', [x, z]]);
    world.addCollider({ type: 'c', x, z, r: 0.12 });
  }
  const mesh = D.build(vcMat());
  mesh.position.y = world.groundY?.(l.x, l.z) || 0;
  world.scene.add(mesh);
}
