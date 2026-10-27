// 서울 25개 구 랜드마크 (도트 섬과 같은 상자 그래픽)
import * as THREE from 'three';
import { basic, rbox, toonMat } from './toon.js';
import { Merger, vcMat, lmat } from './city.js';
import { LANDMARKS, GU, T, SEOKCHON_LAKES, SEOKCHON_WALK, SEOKCHON_ISLAND, seokchonLake, seokchonLakePoint } from './seoulMap.js';
import { box, mat, makeChicken } from './world.js';
import { placeFruitModel } from './fruitModels.js';
import { buildRoseGarden, buildRoseTunnel } from './roseGarden.js';
import { gyeongbokNight } from './gyeongbokNight.js';
import { buildChangpowonGarden } from './changpowonScene.js';
import { buildHongdaePlayground } from './hongdaePlayground.js';
import { giraffeGeometry } from './animalModels.js';
import { hallOfFame } from './racingTitles.js';
import { signTexture, stripeTexture, plankTexture, roofTexture, waterTexture } from './textures.js';
import { SHOP_BUILDERS } from './shops.js';
import { SEONGSU, brickCourses } from './shopFront.js';
import { addBuildingAsset, CAFE_BUILDERS } from './seoulBuildingModels.js';
import { buildWorldcupStadium } from './worldcupStadium.js';
import { buildJamsilBallpark } from './jamsilBallpark.js';
import { buildGocheokDome } from './gocheokDome.js';
import { createBaseball } from './minigames/baseball.js';
import { hanokHouse } from './hanokHouse.js';
import { lotteTower, lotteAdventure, gyroDrop, rubberDuck, magicCastle, ddpGarden, itaewonStreet, coexComplex, gangnamTower, b63Building, assemblyHall, mokdongApts, gasanTowers } from './landmarkDetails.js';
import { SEBIT_ISLANDS, SEBIT_WALKS, sebitParts, sebitWalkArea, floatingBoatBlocks, onIsland } from './floatingIslands.js';
import { FOUNTAIN_RAINBOW } from './glowSpots.js';
import { flowerGeometries } from './nature.js';

const RED = '#a8322d', RED_DOOR = '#8e2a26', DAN = '#3d8a6e', GIWA = '#4a4f58', STONE = '#c9c1b2', STONE2 = '#b3ab9b', WHITE = '#f1ece2';
let VC; // 공용 정점색 재질

// 전통 목조 건물 (기둥 + 창호 + 단청 띠 + 기와지붕)
function pavilion(M, w, d, h, x, z, y = 0, roofH = 0.8, walls = true) {
  const nx = Math.max(2, Math.round(w / 0.8)), nz = Math.max(2, Math.round(d / 0.8));
  for (let i = 0; i <= nx; i++) for (const sz of [-1, 1]) M.box(0.13, h, 0.13, RED, x - w / 2 + (w * i) / nx, y + h / 2, z + sz * d / 2);
  for (let i = 1; i < nz; i++) for (const sx of [-1, 1]) M.box(0.13, h, 0.13, RED, x + sx * w / 2, y + h / 2, z - d / 2 + (d * i) / nz);
  if (walls) M.box(w - 0.12, h * 0.8, d - 0.12, '#d9c39a', x, y + h * 0.4, z);
  M.box(w + 0.14, 0.16, d + 0.14, DAN, x, y + h - 0.08, z);
  M.box(w + 0.02, 0.06, d + 0.02, '#c8473a', x, y + h - 0.19, z);
  M.hanokRoof(w + 0.8, d + 0.8, roofH, GIWA, x, y + h, z);
}

function stoneGate(M, w, d, h, x, z, gap = 1.1) {
  const side = (w - gap) / 2;
  for (const s of [-1, 1]) M.box(side, h, d, STONE, x + s * (gap / 2 + side / 2), h / 2, z);
  M.box(gap, 0.4, d, STONE, x, h - 0.2, z);
  M.box(gap * 0.9, 0.25, d + 0.02, '#4a3f35', x, h - 0.5, z); // 홍예(아치) 그림자
  for (let i = 0; i < Math.round(w / 0.5); i++) M.box(0.06, 0.02, d + 0.03, STONE2, x - w / 2 + 0.25 + i * 0.5, h * 0.33 + (i % 2) * 0.3, z);
}

export function buildLandmarks(world, map) {
  VC = vcMat();
  world.markers = [];
  const L = Object.fromEntries(LANDMARKS.map((l) => [l.id, l]));
  const tops = {};
  const places = new Map();
  for (const l of LANDMARKS) {
    const fn = B[l.id];
    if (!fn) continue;
    // 크기 배율 s (landmarkSites.js): 모델은 그룹째로 키우고, 부지 기준 오프셋(충돌체·출입구·입구·나무·별 표시)도 같은 배율로
    const s = l.scale || 1;
    const g = new THREE.Group(); g.position.set(l.x, world.groundY?.(l.x, l.z) || 0, l.z); g.scale.setScalar(s); // 언덕 위 랜드마크(남산·북악산 팔각정)는 꼭대기 대지 높이에
    const M = new Merger();
    const firstIt = world.interactables.length; // 이 랜드마크가 만든 상호작용만 보려고
    const ctx = {
      l, g, M, world, map, s,
      col(x0, x1, z0, z1) { world.addCollider({ type: 'r', x0: l.x + Math.min(x0, x1) * s, x1: l.x + Math.max(x0, x1) * s, z0: l.z + Math.min(z0, z1) * s, z1: l.z + Math.max(z0, z1) * s }); },
      colC(x, z, r) { world.addCollider({ type: 'c', x: l.x + x * s, z: l.z + z * s, r: r * s }); },
      sign(title, name, lines, dx, dz, ry = 0) {
        // 설명은 건물 출입구에서 확인한다. 독립된 안내판·충돌체는 만들지 않는다.
        //  가게 문(E → 가게 안)이 있는 건물은 문이 우선: 설명은 숨기고 자리만 문 앞으로 (지도 핀·주민 길찾기용)
        const shopDoor = world.interactables.slice(firstIt).find((it) => it.kind === 'shop');
        const [ex, ez] = shopDoor ? [shopDoor.x - l.x, shopDoor.z - l.z] : l.door || [(dx + Math.sin(ry) * 0.6) * s, (dz + Math.cos(ry) * 0.6) * s]; // l.door 는 이미 배율 적용
        places.set(l.id, { name: name.replace(/ \(.+\)$/, ''), x: l.x + ex, z: l.z + ez });
        world.interactables.push({ x: l.x + ex, z: l.z + ez, r: 1.4, label: `${title} 살펴보기`, kind: 'dialog', name, lines, at: l.id, hidden: !!shopDoor });
      },
      marker(x, y, z) { world.addMarker(l.x + x * s, y * s, l.z + z * s); },
      mini(game, label, x, z, rx, rz, r = 1.8) { world.interactables.push({ x: l.x + x * s, z: l.z + z * s, r, label, kind: 'minigame', game, ret: [l.x + rx * s, l.z + rz * s] }); },
      tree(x, z, kind = 'round', ts = 1) { world.treeList.push({ x: l.x + x * s, z: l.z + z * s, kind, s: ts, ry: (x * 7 + z) % 3 }); world.addCollider({ type: 'c', x: l.x + x * s, z: l.z + z * s, r: 0.4 * ts, decor: true }); },
      add(o) { g.add(o); return o; },
    };
    fn(ctx, L);
    if (!M.empty) g.add(M.build(VC));
    world.scene.add(g);
    tops[l.id] = new THREE.Box3().setFromObject(g).max.y; // 장소 라벨을 건물 꼭대기 위에 띄우려고
    if (!places.has(l.id)) places.set(l.id, { name: l.id === 'sebitseom' ? '세빛섬' : l.id, x: l.x + (l.door?.[0] || 0), z: l.z + (l.door?.[1] || 0) });
  }
  // 지도 표시용 · a: 장소 라벨 자리 (랜드마크 가운데 꼭대기, 크기)
  world.landmarkPins = [...places].map(([id, p]) => {
    const m = L[id];
    return { id, ...p, a: { x: m.x, z: m.z, y: Number.isFinite(tops[id]) ? tops[id] : 2, hw: m.hw, hd: m.hd } };
  });
  world.guLabels = GU.map((g) => ({ name: g.name, x: g.c[0], z: g.c[1] }));
}

// 각 랜드마크 (좌표는 랜드마크 중심 기준)
const B = {
  // ── 종로구: 북악스카이웨이 팔각정 (야경 전망대) ── 남쪽(+z)이 서울 시내 쪽
  bugak({ M, col, colC, sign, marker, world, l }) {
    // 팔각정: 돌 기단 + 붉은 기둥 8개 + 2층 팔각 지붕
    const px = -0.7, pz = -0.4;
    M.cyl(1.35, 1.45, 0.35, STONE, px, 0.175, pz, 8);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; M.box(0.13, 1.1, 0.13, RED, px + Math.cos(a) * 1.1, 0.9, pz + Math.sin(a) * 1.1); }
    M.cyl(1.22, 1.22, 0.14, DAN, px, 1.5, pz, 8);
    M.cyl(0.75, 1.75, 0.45, GIWA, px, 1.8, pz, 8);            // 1층 지붕
    M.cyl(0.62, 0.62, 0.5, '#d9c39a', px, 2.25, pz, 8);       // 2층
    M.cyl(0.66, 0.66, 0.1, DAN, px, 2.5, pz, 8);
    M.cyl(0.08, 1.15, 0.6, GIWA, px, 2.85, pz, 8);            // 2층 지붕
    M.box(0.1, 0.25, 0.1, '#c9a24a', px, 3.25, pz);
    colC(px, pz, 1.35);
    // 전망 난간 (가운데는 스카이웨이로 나가는 입구)
    for (const [x0, x1] of [[-2.3, -0.6], [0.6, 2.3]]) {
      M.box(x1 - x0, 0.08, 0.08, '#7a4a26', (x0 + x1) / 2, 0.6, 1.5);
      for (let x = x0; x <= x1 + 0.01; x += 0.425) M.box(0.08, 0.6, 0.08, '#7a4a26', x, 0.3, 1.5);
      col(x0, x1, 1.42, 1.58);
    }
    // 한양도성 성곽 조각 (뒤쪽)
    for (let i = 0; i < 6; i++) M.box(0.9, 0.7 + (i % 2) * 0.12, 0.4, STONE2, -2.2 + i * 0.9, 0.38, -1.4);
    col(-2.4, 2.4, -1.6, -1.2);
    // 벤치
    M.box(0.9, 0.08, 0.32, '#a0703a', 1.6, 0.38, -0.6); for (const x of [1.25, 1.95]) M.box(0.08, 0.34, 0.28, '#6b4a2a', x, 0.17, -0.6);
    col(1.15, 2.05, -0.78, -0.42);
    // 망원경 (서울 시내 쪽을 보는 동전 쌍안경) → E: 서울 하늘 둘러보기 (main.js tour)
    const tx = 1.4, tz = 0.85;
    M.box(0.12, 0.85, 0.12, '#5b6470', tx, 0.43, tz); M.box(0.5, 0.28, 0.32, '#2f6fd8', tx, 0.98, tz); M.box(0.3, 0.06, 0.2, '#5b6470', tx, 0.82, tz);
    for (const s of [-0.12, 0.12]) M.box(0.11, 0.11, 0.18, '#1a1a1a', tx + s, 1.0, tz + 0.24);
    colC(tx, tz, 0.25);
    marker(tx, 2.0, tz);
    world.interactables.push({ x: l.x + tx * (l.scale || 1), z: l.z + (tz - 0.5) * (l.scale || 1), r: 1.3, label: '망원경으로 서울 내려다보기', kind: 'tour' });
    sign('북악스카이웨이', '북악스카이웨이 팔각정 (종로구)', ['북악산 고갯길을 따라 달리는 북악스카이웨이, 그 꼭대기의 팔각정이에요.', '망원경으로 서울을 내려다볼 수 있어요.\n해가 진 뒤에 오면 반짝이는 야경이 정말 멋져요!'], -2.0, 1.0);
  },
  // ── 송파구: 잠실야구장 (홈런 더비) ── 문은 남쪽(+z)
  ballpark({ M, col, sign, marker, mini }) {
    buildJamsilBallpark({ M, col });
    marker(0, 2.2, 1.1);
    mini('homerun', '잠실야구장 홈런 더비', 0, 1.1, 0, 2.6, 1.4);
    sign('잠실야구장', '잠실야구장 (송파구)', ['프로야구 팀들의 홈구장, 잠실야구장이에요.\n오늘은 홈런 더비가 열려요!'], 1.2, 2.5);
  },
  // ── 강서구: 마곡 서울식물원 (물 주기) ── 문은 동쪽(+x)
  botanic({ M, col, sign, marker, mini, add }) {
    // 온실: 아래 짙은 유리 원통(삼각 격자 창살) + 위로 넓게 벌어진 접시 지붕(반투명 판 · 흰 꽃잎 갈비 여덟 · 가운데 고리) + 흰 Y 기둥 · 동쪽 흰 별관
    const gx = -0.7, GL = '#6f9fb8', GL2 = '#8fbcd0', W = '#f6f6f2';
    M.cyl(2.25, 2.1, 1.7, GL, gx, 0.85, 0, 28);
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, x = gx + Math.cos(a) * 2.2, z = Math.sin(a) * 2.2; M.box(0.04, 1.7, 0.04, W, x, 0.85, z, -a, 0.42 * (i % 2 ? 1 : -1)); } // 비스듬한 창살 (삼각 격자)
    for (const y of [0.45, 0.95, 1.45]) M.cyl(2.27, 2.27, 0.04, W, gx, y, 0, 28);
    M.cyl(3.1, 2.3, 0.45, GL2, gx, 1.95, 0, 32); // 접시 지붕 (유리 판)
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; M.box(0.03, 0.03, 2.8, '#d6eef8', gx + Math.cos(a) * 1.6, 2.19, Math.sin(a) * 1.6, Math.PI / 2 - a); } // 가는 유리 줄눈
    M.geom(new THREE.TorusGeometry(3.12, 0.07, 6, 40), W, gx, 2.18, 0, 0, 1, 1, 1, Math.PI / 2, 0); // 지붕 테두리 (고리)
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; M.box(0.08, 0.12, 3.0, W, gx + Math.cos(a) * 1.55, 2.08, Math.sin(a) * 1.55, Math.PI / 2 - a, 0, 0); } // 꽃잎 갈비
    M.cyl(0.55, 0.5, 0.18, W, gx, 2.2, 0, 18); M.cyl(0.42, 0.42, 0.2, '#d8eef7', gx, 2.22, 0, 18); // 가운데 고리
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8, x = gx + Math.cos(a) * 2.75, z = Math.sin(a) * 2.75; M.box(0.12, 2.0, 0.12, W, x, 1.0, z); } // 흰 기둥
    M.box(1.3, 2.4, 2.0, W, 3.3, 1.2, -1.9); M.box(1.1, 0.5, 1.6, '#9fc4d4', 3.3, 2.6, -1.9); for (let y = 0.5; y < 2.2; y += 0.55) M.box(1.32, 0.18, 2.02, '#b7d7e4', 3.3, y, -1.9); // 별관
    col(2.6, 4.0, -2.95, -0.85);
    col(gx - 2.3, gx + 2.3, -2.3, 2.3);
    for (const [x, z, c] of [[1.8, -1.5, '#ff7aa8'], [1.8, 1.5, '#ffd23f'], [2.6, -1.5, '#b07cff'], [2.6, 1.5, '#ff8a5c']]) { M.box(0.7, 0.2, 0.5, '#8a5428', x, 0.1, z); M.box(0.6, 0.12, 0.4, c, x, 0.26, z); }
    marker(2.2, 2.0, 0);
    mini('garden', '서울식물원 물 주기', 2.2, 0, 3.6, 0, 1.4);
    sign('서울식물원', '서울식물원 (강서구)', ['마곡에 있는 커다란 식물원이에요.\n세계 여러 기후의 식물이 온실 안에 살아요.'], 2.9, -0.9, -Math.PI / 2);
    void add;
  },
  // ── 종로구: 경복궁 (22×22칸 · 모델은 칸 단위 그대로) ──
  //  남 → 북 한 줄: 광화문(석축 홍예 셋 + 2층 문루 · 앞 해치 한 쌍) → 흥례문 마당 → 흥례문 → 금천·영제교 → 근정문
  //   → 근정전 마당(박석 · 어도 · 품계석 · 사방 행각) → 2단 월대 위 2층 근정전 → 사정전
  //  서쪽 연못 위 경회루(돌기둥 누각 · 돌다리 셋) · 북동 둥근 연못 향원정(육각 2층 정자 · 취향교) · 동쪽 동궁(자선당) · 동·서·북 담장 문루
  //  가운데 길(어도)은 광화문부터 근정전 앞까지 막힘 없이 걸어 들어감 (문마다 가운데 칸만 열림)
  gyeongbok(ctx) {
    const { M, col, colC, sign, tree, l } = ctx;
    const hw = l.hw - 0.3, hd = l.hd - 0.3; // 궁성 담장 가운데 줄
    const WALL = '#d8c7a4', PAVE = '#d9d2c3', PAVE2 = '#cdc5b3', WATER = '#4fa8e0', BRONZE = '#6b5b3e';
    // 밤 조명 자리 (gyeongbokNight.js): [x, z, 폭, 깊이, 바닥 y, 높이, 빛 색] · 담장은 호박색, 석축은 금빛, 전각은 밝은 금빛
    const lit = [], AMBER = '#ffa53d', GOLD = '#ffc35c', HALL = '#ffd27a';
    // 궁성 담장: 돌 아랫단 + 흙벽 + 두 겹 기와 (충돌체는 담장 줄 그대로)
    const wall = (x0, z0, x1, z1, h = 1.25) => {
      const w = Math.abs(x1 - x0) || 0.34, d = Math.abs(z1 - z0) || 0.34, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      M.box(w + 0.06, 0.32, d + 0.06, STONE2, cx, 0.16, cz);
      M.box(w, h - 0.32, d, WALL, cx, 0.32 + (h - 0.32) / 2, cz);
      M.box(w + 0.34, 0.1, d + 0.34, GIWA, cx, h + 0.05, cz);
      M.box(w + 0.12, 0.12, d + 0.12, GIWA, cx, h + 0.15, cz);
      lit.push([cx, cz, w, d, 0, h + 0.1, AMBER]);
      col(cx - w / 2 - 0.04, cx + w / 2 + 0.04, cz - d / 2 - 0.04, cz + d / 2 + 0.04);
    };
    // 행각(회랑): 돌 기단 + 흙벽 + 붉은 기둥 줄 + 단청 띠 + 기와지붕
    const gallery = (x0, z0, x1, z1) => {
      const along = Math.abs(x1 - x0) >= Math.abs(z1 - z0), len = along ? Math.abs(x1 - x0) : Math.abs(z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const W2 = along ? len : 0.9, D2 = along ? 0.9 : len;
      M.box(W2 + 0.1, 0.18, D2 + 0.1, STONE, cx, 0.09, cz);
      M.box(W2 - 0.12, 0.8, D2 - 0.12, '#dcc9a2', cx, 0.58, cz);
      const n = Math.max(1, Math.round(len / 0.9));
      for (let i = 0; i <= n; i++) {
        const t = -len / 2 + (len * i) / n;
        for (const s of [-1, 1]) M.box(0.12, 0.92, 0.12, RED, along ? cx + t : cx + s * 0.45, 0.64, along ? cz + s * 0.45 : cz + t);
      }
      M.box(W2 + 0.06, 0.12, D2 + 0.06, DAN, cx, 1.08, cz);
      M.box(W2 + 0.02, 0.05, D2 + 0.02, '#c8473a', cx, 1.0, cz);
      M.hanokRoof(along ? len + 0.4 : 1.55, along ? 1.55 : len + 0.4, 0.5, GIWA, cx, 1.14, cz);
      lit.push([cx, cz, W2 - 0.12, D2 - 0.12, 0.18, 0.96, AMBER]);
      col(cx - W2 / 2, cx + W2 / 2, cz - D2 / 2, cz + D2 / 2);
    };
    // 문(행각 줄 가운데): 가운데 칸만 열린 3칸 문 · 옆 칸은 붉은 문짝 · 단청 · 기와지붕 (충돌체는 옆 칸만)
    const gateHouse = (x, z, w, d, h, openW, roofH) => {
      M.box(w + 0.2, 0.2, d + 0.2, STONE, x, 0.1, z);
      for (const px of [-w / 2, -openW / 2, openW / 2, w / 2]) for (const s of [-1, 1]) M.box(0.15, h, 0.15, RED, x + px, 0.2 + h / 2, z + s * d / 2);
      for (const s of [-1, 1]) M.box((w - openW) / 2 - 0.1, h * 0.85, 0.08, RED_DOOR, x + s * (openW + w) / 4, 0.2 + h * 0.43, z);
      M.box(w + 0.16, 0.16, d + 0.16, DAN, x, 0.2 + h - 0.08, z);
      M.box(w + 0.04, 0.06, d + 0.04, '#c8473a', x, 0.2 + h - 0.2, z);
      M.hanokRoof(w + 0.9, d + 0.9, roofH, GIWA, x, 0.2 + h, z);
      lit.push([x, z, w, d * 0.8, 0.2, h, HALL]);
      col(x - w / 2 - 0.08, x - openW / 2 + 0.08, z - d / 2 - 0.08, z + d / 2 + 0.08);
      col(x + openW / 2 - 0.08, x + w / 2 + 0.08, z - d / 2 - 0.08, z + d / 2 + 0.08);
    };

    // ── 궁성 담장 (남쪽은 광화문 자리만 비움) · 동 건춘문 · 서 영추문 · 북 신무문 (담장 위 문루 · 닫힘) ──
    wall(-hw, -hd, hw, -hd); wall(-hw, -hd, -hw, hd); wall(hw, -hd, hw, hd);
    wall(-hw, hd, -2.9, hd); wall(2.9, hd, hw, hd);
    for (const s of [-1, 1]) {
      M.box(0.95, 1.45, 1.9, STONE, s * hw, 0.72, 2.4); M.box(0.3, 0.9, 0.9, '#4a3f35', s * (hw - 0.34), 0.5, 2.4);
      pavilion(M, 0.95, 1.7, 0.42, s * hw, 2.4, 1.45, 0.42);
    }
    M.box(1.9, 1.45, 0.95, STONE, 0, 0.72, -hd); M.box(0.9, 0.9, 0.3, '#4a3f35', 0, 0.5, -hd + 0.34);
    pavilion(M, 1.7, 0.95, 0.42, 0, -hd, 1.45, 0.42);
    for (const [x, z] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) M.box(0.62, 1.5, 0.62, STONE2, x, 0.75, z); // 모서리 돌
    for (const s of [-1, 1]) lit.push([s * hw, 2.4, 0.95, 1.9, 0, 1.45, GOLD]);
    lit.push([0, -hd, 1.9, 0.95, 0, 1.45, GOLD]);

    // ── 광화문: 석축(홍예 셋 · 가운데가 가장 큼) + 2층 문루 + 현판 ──
    const gz = hd - 0.15, gd = 1.2;
    for (const [a, b] of [[-2.9, -2.05], [-1.15, -0.75], [0.75, 1.15], [2.05, 2.9]]) { M.box(b - a, 1.12, gd, STONE, (a + b) / 2, 0.56, gz); col(a, b, gz - gd / 2, gz + gd / 2); }
    M.box(5.8, 0.52, gd, STONE, 0, 1.38, gz); // 홍예 위 석축
    for (const [a, b] of [[-2.05, -1.15], [-0.75, 0.75], [1.15, 2.05]]) {
      const c = (a + b) / 2, w = b - a;
      M.box(w - 0.04, 0.22, gd + 0.02, '#4a3f35', c, 1.03, gz); // 홍예 그늘
      M.box(w + 0.12, 0.08, gd + 0.03, STONE2, c, 1.16, gz);    // 홍예 머릿돌 띠
    }
    for (let i = 0; i < 12; i++) M.box(0.04, 0.02, gd + 0.03, STONE2, -2.75 + i * 0.5, 0.35 + (i % 3) * 0.28, gz); // 돌 줄눈
    M.box(5.9, 0.14, gd + 0.12, STONE2, 0, 1.68, gz);
    pavilion(M, 4.4, 1.3, 0.78, 0, gz, 1.75, 0.42);        // 아래층 문루 (처마 지붕)
    pavilion(M, 3.4, 0.95, 0.52, 0, gz, 2.62, 0.78);       // 위층 문루 (겹처마 지붕)
    M.box(0.9, 0.28, 0.04, '#1d2a4d', 0, 2.88, gz + 0.5);  // 현판
    M.box(0.62, 0.06, 0.045, '#d9b04a', 0, 2.88, gz + 0.505);
    lit.push([0, gz, 5.8, gd, 0, 1.75, GOLD], [0, gz, 4.28, 1.18, 1.75, 0.78, HALL], [0, gz, 3.28, 0.83, 2.62, 0.52, HALL]);
    // 해치 한 쌍 (광화문 앞 · 돌 받침 위에 앉은 상상 속 동물)
    for (const s of [-1, 1]) {
      const x = s * 3.6, z = hd + 0.45;
      M.box(0.55, 0.32, 0.8, STONE2, x, 0.16, z);
      M.box(0.4, 0.38, 0.55, '#bdb5a5', x, 0.5, z - 0.05);
      M.sphere(0.2, '#c6beae', x, 0.86, z + 0.18); M.sphere(0.12, '#bdb5a5', x, 0.8, z + 0.36);
      for (const e of [-1, 1]) M.sphere(0.06, '#a89f8f', x + e * 0.11, 1.02, z + 0.14);
      colC(x, z, 0.36);
    }

    // ── 광화문에서 근정전 앞까지 어도 (가운데 돌길) ──
    M.box(1.3, 0.04, 6.5, '#e4ddcf', 0, 0.02, 7.0);
    M.box(1.3, 0.045, 4.2, '#e4ddcf', 0, 0.022, 1.45);
    // 흥례문 줄 (z 7) · 근정문 줄 (z 3.6)
    gallery(-6.6, 7, -1.75, 7); gallery(1.75, 7, 6.6, 7); gateHouse(0, 7, 3.4, 1.15, 1.0, 1.4, 0.62);
    gallery(-5.55, 3.6, -1.75, 3.6); gallery(1.75, 3.6, 5.55, 3.6); gateHouse(0, 3.6, 3.4, 1.15, 0.95, 1.4, 0.58);
    // 금천 + 영제교 (흥례문과 근정문 사이 · 다리 가운데로 건넘)
    M.box(13.2, 0.16, 1.05, STONE2, 0, 0.08, 5.3);
    M.box(13.0, 0.05, 0.72, WATER, 0, 0.17, 5.3);
    col(-6.6, -0.95, 4.94, 5.66); col(0.95, 6.6, 4.94, 5.66);
    M.box(1.9, 0.14, 1.35, STONE, 0, 0.2, 5.3);
    for (const s of [-1, 1]) {
      M.box(0.07, 0.2, 1.35, STONE2, s * 0.9, 0.37, 5.3);
      for (const z of [4.65, 5.3, 5.95]) M.box(0.12, 0.3, 0.12, STONE2, s * 0.9, 0.42, z);
      M.sphere(0.13, '#bdb5a5', s * 1.15, 0.3, 4.75); // 다리 지키는 돌짐승
    }

    // ── 근정전 마당: 박석 · 품계석 · 사방 행각 ──
    M.box(10.2, 0.02, 10.4, PAVE, 0, 0.011, -2.1);
    for (let i = 0; i < 46; i++) { const x = -4.7 + ((i * 37) % 47) / 5, z = -7.0 + ((i * 53) % 51) / 5; if (Math.abs(x) > 0.75) M.box(0.42 + (i % 3) * 0.1, 0.022, 0.32 + (i % 2) * 0.12, PAVE2, x, 0.012, z); }
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) M.box(0.13, 0.2 + (i === 0 ? 0.04 : 0), 0.13, '#bdb4a2', s * 1.25, 0.1, 3.0 - i * 0.48);
    gallery(-5.55, 3.15, -5.55, -7.6); gallery(5.55, 3.15, 5.55, -7.6); gallery(-5.55, -7.6, 5.55, -7.6);
    // 2단 월대 + 돌난간 + 앞 계단 + 드무(청동 물그릇)
    const jz = -3.7;
    M.box(7.0, 0.32, 5.0, STONE, 0, 0.16, jz); M.box(5.8, 0.3, 4.0, STONE2, 0, 0.47, jz - 0.2);
    for (const [w2, d2, y, cz] of [[7.0, 5.0, 0.32, jz], [5.8, 4.0, 0.62, jz - 0.2]]) {
      for (let x = -w2 / 2; x <= w2 / 2 + 0.01; x += 0.58) if (Math.abs(x) > 0.7) M.box(0.08, 0.2, 0.08, WHITE, x, y + 0.1, cz + d2 / 2);
      for (const s of [-1, 1]) for (let z = -d2 / 2; z <= d2 / 2 + 0.01; z += 0.62) M.box(0.08, 0.2, 0.08, WHITE, s * w2 / 2, y + 0.1, cz + z);
      for (const s of [-1, 1]) M.box(w2 / 2 - 0.7, 0.05, 0.06, WHITE, s * (w2 / 4 + 0.35), y + 0.18, cz + d2 / 2);
    }
    for (let i = 0; i < 3; i++) M.box(1.3 - i * 0.06, 0.11, 0.24, STONE, 0, 0.055 + i * 0.11, jz + 2.5 + 0.55 - i * 0.24);
    for (const s of [-1, 1]) { M.cyl(0.2, 0.15, 0.24, BRONZE, s * 3.0, 0.44, jz + 2.0, 10); M.box(0.3, 0.04, 0.3, '#3b3226', s * 3.0, 0.33, jz + 2.0); }
    col(-3.5, 3.5, jz - 2.5, jz + 2.5);
    // 근정전 (2층 · 겹처마)
    const by = 0.62, bz = jz - 0.35;
    pavilion(M, 4.6, 2.7, 1.3, 0, bz, by, 0.5);
    pavilion(M, 3.7, 1.9, 0.55, 0, bz, by + 1.42, 0.95);
    lit.push([0, bz, 4.48, 2.58, by, 1.3, HALL], [0, bz, 3.58, 1.78, by + 1.42, 0.55, HALL]);
    M.box(0.85, 0.26, 0.04, '#1d2a4d', 0, by + 1.72, bz + 0.98); M.box(0.6, 0.05, 0.045, '#d9b04a', 0, by + 1.72, bz + 0.985);
    // 사정전 (근정전 뒤 · 북쪽 행각 너머)
    M.box(3.8, 0.25, 1.9, STONE, 0, 0.125, -9.35); pavilion(M, 3.1, 1.3, 0.9, 0, -9.35, 0.25, 0.6);
    col(-1.95, 1.95, -10.3, -8.4);
    lit.push([0, -9.35, 2.98, 1.18, 0.25, 0.9, HALL]);

    // ── 경회루 (서쪽 네모 연못 · 돌기둥 누각 · 동쪽 돌다리 셋) ──
    const px = -8.4, pz = -5.3;
    M.box(3.6, 0.24, 8.6, STONE2, px, 0.12, pz);
    M.box(3.3, 0.06, 8.3, WATER, px, 0.22, pz);
    M.box(2.5, 0.28, 3.5, STONE, px, 0.28, pz + 0.2);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) M.cyl(0.08, 0.09, 0.9, '#e4ddcf', px - 0.9 + i * 0.6, 0.87, pz + 0.2 - 1.45 + j * 0.58, 8);
    M.box(2.6, 0.12, 3.6, '#8a5a3a', px, 1.37, pz + 0.2);
    pavilion(M, 2.3, 3.3, 0.72, px, pz + 0.2, 1.43, 0.78, false);
    for (const dz of [-1.1, 0.2, 1.5]) { M.box(0.62, 0.1, 0.42, STONE, px + 1.5, 0.36, pz + dz); M.box(0.62, 0.06, 0.04, STONE2, px + 1.5, 0.45, pz + dz + 0.19); }
    M.box(0.9, 0.18, 1.2, '#7fb069', px - 0.2, 0.25, pz - 3.3); tree(px - 0.2, pz - 3.3, 'round', 0.6); // 작은 섬
    col(px - 1.8, px + 1.8, pz - 4.3, pz + 4.3);

    // ── 향원정 (북동 둥근 연못 · 섬 위 육각 2층 정자 · 남쪽 나무다리 취향교) ──
    const hx = 8.3, hz = -8.2;
    M.cyl(2.05, 2.05, 0.22, STONE2, hx, 0.11, hz, 28); M.cyl(1.88, 1.88, 0.06, WATER, hx, 0.21, hz, 28);
    M.cyl(0.78, 0.85, 0.28, '#7fb069', hx, 0.26, hz, 16);
    M.cyl(0.55, 0.55, 0.12, STONE, hx, 0.46, hz, 6);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; M.box(0.07, 0.5, 0.07, RED, hx + Math.cos(a) * 0.44, 0.77, hz + Math.sin(a) * 0.44); }
    M.cyl(0.5, 0.5, 0.08, DAN, hx, 1.04, hz, 6); M.cyl(0.12, 0.92, 0.32, GIWA, hx, 1.24, hz, 6);
    M.cyl(0.34, 0.34, 0.3, '#d9c39a', hx, 1.52, hz, 6); M.cyl(0.36, 0.36, 0.06, DAN, hx, 1.68, hz, 6);
    M.cyl(0.04, 0.7, 0.38, GIWA, hx, 1.9, hz, 6); M.sphere(0.06, '#c9a24a', hx, 2.12, hz);
    M.box(0.32, 0.06, 1.3, '#a8743f', hx, 0.4, hz + 1.4);
    for (const s of [-1, 1]) M.box(0.04, 0.18, 1.3, RED, hx + s * 0.17, 0.52, hz + 1.4);
    colC(hx, hz, 2.08);

    // ── 동궁 (자선당 · 동쪽) ──
    M.box(3.2, 0.22, 1.9, STONE, 8.3, 0.11, 1.4); pavilion(M, 2.6, 1.3, 0.85, 8.3, 1.4, 0.22, 0.55);
    col(6.7, 9.9, 0.45, 2.35);
    lit.push([8.3, 1.4, 2.48, 1.18, 0.22, 0.85, HALL]);

    // ── 나무: 마당 가장자리 소나무 · 향원정 둘레 단풍 · 사정전 옆 은행 ──
    for (const [x, z] of [[-8.9, 1.3], [-9.0, 4.4], [-8.6, 9.0], [8.6, 5.0], [9.0, 9.0], [-7.4, -10.0]]) tree(x, z, 'pine', 0.6); // 마당 가운데 줄(광화문 → 근정전)은 비워 둠
    for (const [x, z] of [[9.6, -4.2], [6.9, -4.6]]) tree(x, z, 'maple', 0.65);
    for (const [x, z] of [[-3.4, -9.6], [3.4, -9.6]]) tree(x, z, 'ginkgo', 0.65);
    // 밤: 금빛으로 비춘 궁 + 흥례문 앞 마당에서 하늘로 부채꼴 서치라이트 (가운데 어도는 비워 둠)
    gyeongbokNight(ctx, lit, [[-5.6, 8.6, 0.42, -0.3], [-3.6, 8.4, 0.2, -0.38], [-2.0, 8.9, 0.07, -0.22], [2.0, 8.9, -0.07, -0.22], [3.6, 8.4, -0.2, -0.38], [5.6, 8.6, -0.42, -0.3]]);
    for (const x of [-2.4, 0, 2.4]) ctx.world.glowSpots?.push([l.x + x * ctx.s, 0.8 * ctx.s, l.z + (hd + 1.0) * ctx.s, 2.4, '#ffc35c', [l.x + x * ctx.s, l.z + (hd + 0.7) * ctx.s]]); // 광화문 석축 앞 빛 고임
    sign('경복궁', '경복궁 (종로구)', ['조선의 법궁, 경복궁이에요.\n1395년 태조 때 처음 지어졌어요.', '광화문 → 흥례문 → 영제교 → 근정문을 지나면\n왕이 나랏일을 보던 근정전이 나와요.', '서쪽 연못 위 누각은 경회루,\n북쪽 둥근 연못 속 정자는 향원정이에요.'], 0, hd + 0.8);
  },
  // ── 광화문광장 (남북으로 긴 광장 · 북쪽 끝이 광화문) ──
  //  가운데 세종대왕 동상(꽃밭 둘) · 남쪽 이순신 장군 동상 · 북쪽 육조마당 잔디 · 서쪽 역사물길과 나무 그늘
  //  남서쪽 해치마당 내려가는 길 · 동쪽 가장자리는 세종대로 쪽 낮은 돌 턱 (모델 단위 · 그룹이 BUILDING_SCALE 배)
  gwanghwamun(ctx) {
    const { M, sign, tree, world, l, s } = ctx;
    // 받침대가 포함된 GLB로 교체한다. 두 동상 모두 정면 +Z(남쪽).
    addBuildingAsset(ctx, 'king_sejong', { z: -1.2 });
    addBuildingAsset(ctx, 'yi_sun_sin', { z: 2 });
    // 화강석 판석 바닥 + 줄눈
    M.box(10, 0.03, 8, '#e6dfd1', 0, 0.015, 0);
    for (let x = -4; x <= 4; x++) M.box(0.025, 0.032, 8, '#d1c8b6', x, 0.016, 0);
    for (let z = -3; z <= 3; z++) M.box(10, 0.032, 0.025, '#d1c8b6', 0, 0.016, z);
    // 육조마당 (북쪽 잔디 · 광화문 앞)
    M.box(5.6, 0.04, 1.75, '#cfc6b4', 0.5, 0.02, -3.0); M.box(5.3, 0.06, 1.45, '#7dbf5e', 0.5, 0.03, -3.0);
    // 세종대왕 동상 양옆 꽃밭
    const FLOWER = ['#ff7aa8', '#ffd23f', '#b07cff', '#ff8a5c', '#ffffff'];
    for (const sx of [-1, 1]) {
      M.box(1.0, 0.14, 1.4, '#8a6a48', sx * 1.95, 0.07, -1.2); M.box(0.9, 0.06, 1.3, '#6aa84f', sx * 1.95, 0.16, -1.2);
      for (let i = 0; i < 12; i++) M.sphere(0.06, FLOWER[i % 5], sx * 1.95 - 0.33 + (i % 4) * 0.22, 0.22, -1.7 + Math.floor(i / 4) * 0.5);
    }
    // 역사물길 (서쪽 가장자리 얕은 물길 · 돌 표석)
    M.box(0.5, 0.05, 7.8, '#bfb6a4', -4.55, 0.026, 0); M.box(0.26, 0.06, 7.8, '#6fbfe8', -4.55, 0.035, 0);
    for (let z = -3.5; z <= 3.6; z += 0.9) M.box(0.42, 0.03, 0.08, '#9e9585', -4.55, 0.06, z);
    // 서쪽 나무 그늘 + 벤치
    for (const z of [-2.7, -1.0, 0.7, 2.4]) {
      tree(-3.75, z, 'ginkgo', 0.75);
      M.box(0.7, 0.07, 0.24, '#a0703a', -3.15, 0.27, z + 0.55); for (const dx of [-0.28, 0.28]) M.box(0.06, 0.24, 0.2, '#6b4a2a', -3.15 + dx, 0.12, z + 0.55);
    }
    // 해치마당 (남서쪽 · 땅 밑으로 내려가는 경사로 + 난간 + 해치 조각)
    M.box(1.5, 0.04, 1.1, '#8f877a', -3.0, 0.03, 3.3);
    for (let i = 0; i < 5; i++) M.box(1.4, 0.02, 0.05, '#7a7266', -3.0, 0.055, 2.85 + i * 0.22);
    for (const sx of [-1, 1]) M.box(0.06, 0.32, 1.1, '#8b9096', -3.0 + sx * 0.75, 0.18, 3.3);
    M.box(1.5, 0.32, 0.06, '#8b9096', -3.0, 0.18, 2.75);
    M.box(0.32, 0.22, 0.42, '#bdb5a5', -1.85, 0.11, 3.45); M.sphere(0.15, '#c6beae', -1.85, 0.36, 3.55);
    // 세종대로 쪽 낮은 돌 턱 (동쪽 가장자리)
    M.box(0.1, 0.1, 7.6, '#cfc6b4', 4.93, 0.05, 0);
    // 가로등 (동·서 가장자리)
    for (const [x, z] of [[-4.2, -3.4], [-4.2, 0], [-4.2, 3.4], [4.6, -3.4], [4.6, 0], [4.6, 3.4]]) {
      M.cyl(0.035, 0.05, 1.15, '#3b3f45', x, 0.58, z, 6); M.box(0.16, 0.05, 0.16, '#3b3f45', x, 1.17, z); M.sphere(0.08, '#fff2c4', x, 1.24, z);
      world.glowSpots?.push([l.x + x * s, 1.24 * s, l.z + z * s, 1.5, '#ffb867', [l.x + x * s, l.z + z * s]]);
    }
    sign('광화문광장', '광화문광장', ['세종대왕 동상과 이순신 장군 동상이 있는\n서울의 한가운데 광장이에요.', '서쪽 가장자리 얕은 물길은 역사물길이에요.', '북쪽으로 가면 경복궁, 동쪽엔 청계천이\n시작되는 청계광장이 있어요.'], 1.7, 0.4);
  },
  // ── 청계광장 (청계천이 시작되는 곳 · 광화문광장 동쪽) ──
  //  스프링(소라탑): 붉은·파란 리본이 용수철처럼 감겨 올라간 탑 · 동쪽 끝 2단 폭포에서 떨어진 물이 청계천으로 흐름
  //  팔석담(팔도에서 가져온 돌 여덟) · 화강석 바닥 · 꽃 화분 · 가로등 (모델은 칸 단위 그대로)
  cheonggye({ M, col, colC, sign, world, l }) {
    M.box(8, 0.03, 6, '#e2dbcc', 0, 0.015, 0);
    for (let x = -3; x <= 3; x++) M.box(0.025, 0.032, 6, '#d1c8b6', x, 0.016, 0);
    for (let z = -2; z <= 2; z++) M.box(8, 0.032, 0.025, '#d1c8b6', 0, 0.016, z);
    // 스프링 (소라탑): 붉은·파란 리본 두 가닥이 용수철처럼 감겨 올라간 탑
    const sx = -1.4, sz = -0.6, H = 4.3;
    M.cyl(1.05, 1.12, 0.2, '#cfc8bc', sx, 0.1, sz, 28); M.cyl(0.95, 0.95, 0.04, '#b9b1a3', sx, 0.22, sz, 28);
    const helix = (r0, phase, turns, n) => Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n, a = phase + t * turns * Math.PI * 2, r = r0 * Math.pow(1 - t, 1.25) + 0.05; // 아래는 넓게 벌어진 소라 입 · 위로 갈수록 빠르게 좁아짐
      return new THREE.Vector3(sx + Math.cos(a) * r, 0.24 + t * H + Math.sin(a * 0.5) * 0.04, sz + Math.sin(a) * r);
    });
    for (const [r0, phase, rad, c] of [[1.0, 0, 0.1, '#d8333b'], [0.84, Math.PI * 0.8, 0.075, '#2c4da6']]) {
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix(r0, phase, 3.8, 160)), 320, rad, 6, false);
      M.geom(g, c); g.dispose();
    }
    M.sphere(0.12, '#d8333b', sx, 0.24 + H + 0.05, sz);
    colC(sx, sz, 1.1);
    // 2단 폭포 → 못 → 청계천 (동쪽 끝 · 청계천이 칸 밖 바로 동쪽에서 이어짐)
    const fx = 2.95, fz = 1.0;
    M.box(2.1, 0.3, 2.3, STONE2, fx, 0.15, fz); M.box(1.8, 0.06, 2.0, '#5fb4e6', fx + 0.1, 0.3, fz);
    M.box(0.55, 0.95, 2.3, STONE, fx - 1.25, 0.47, fz);                   // 위 단 돌벽
    M.box(0.1, 0.62, 1.9, '#a9dcf5', fx - 0.93, 0.62, fz);                // 첫째 물줄기
    M.box(0.42, 0.46, 2.1, STONE, fx - 0.7, 0.23, fz);                    // 아래 단
    M.box(0.08, 0.3, 1.8, '#a9dcf5', fx - 0.46, 0.34, fz);                // 둘째 물줄기
    for (let i = 0; i < 7; i++) M.sphere(0.06, '#ffe7a8', fx - 1.45, 0.98, fz - 0.95 + i * 0.32);  // 폭포 위 조명
    world.glowSpots?.push([l.x + fx - 1.45, 1.0, l.z + fz, 1.8, '#9fd8ff', [l.x + fx, l.z + fz]]);
    // 팔석담 (못 가장자리 · 팔도 돌 여덟)
    ['#9c8f7c', '#b8a68a', '#8f9a9c', '#a89584', '#7f8c7a', '#b0a493', '#968a8e', '#a39a7f'].forEach((c, i) => M.box(0.26, 0.14, 0.26, c, fx - 0.6 + (i % 4) * 0.42, 0.37, fz + (i < 4 ? -1.02 : 1.02)));
    col(fx - 1.55, fx + 1.05, fz - 1.15, fz + 1.15);
    // 청계천 표석 + 꽃 화분 + 가로등
    M.box(0.9, 0.5, 0.32, '#8a8476', -3.1, 0.25, 2.35); M.box(0.7, 0.18, 0.02, '#2f3e46', -3.1, 0.32, 2.52);
    for (const x of [-3.2, -1.6, 0, 1.6]) { M.box(0.6, 0.3, 0.6, '#9a8b78', x, 0.15, -2.55); for (let i = 0; i < 4; i++) M.sphere(0.09, ['#ff7aa8', '#ffd23f', '#b07cff', '#ff8a5c'][i], x - 0.15 + (i % 2) * 0.3, 0.36, -2.55 - 0.15 + Math.floor(i / 2) * 0.3); }
    for (const [x, z] of [[-3.6, -2.6], [-3.6, 2.6], [3.6, -2.6]]) {
      M.cyl(0.035, 0.05, 1.5, '#3b3f45', x, 0.75, z, 6); M.sphere(0.1, '#fff2c4', x, 1.55, z);
      world.glowSpots?.push([l.x + x, 1.55, l.z + z, 1.5, '#ffb867', [l.x + x, l.z + z]]);
    }
    sign('청계광장', '청계광장 (종로구)', ['청계천이 시작되는 청계광장이에요.\n소라처럼 감겨 올라간 탑은 \'스프링\'이라는 작품이에요.', '두 단 폭포에서 떨어진 물이 동쪽으로 흘러\n중랑천과 만나요.'], -4.3, 0, -Math.PI / 2);
  },
  heunginjimun({ M, col, sign }) {
    M.box(3.4, 0.6, 2.4, STONE, 0, 0.3, -0.3); // 옹성 느낌의 둥근 석축
    stoneGate(M, 2.6, 1.0, 1.4, 0, 0.4, 0.9);
    pavilion(M, 2.0, 0.8, 0.6, 0, 0.4, 1.4, 0.4);
    M.box(2.2, 0.35, 1.0, RED, 0, 2.2, 0.4); M.hanokRoof(2.6, 1.5, 0.6, GIWA, 0, 2.35, 0.4);
    col(-1.7, 1.7, -1.4, 0.95);
    sign('흥인지문', '흥인지문 (동대문)', ['한양도성의 동쪽 대문, 흥인지문이에요.\n흔히 동대문이라고 불러요.'], 1.6, 1.4);
  },
  ddp({ M, col, sign, add }) {
    ddpGarden({ M, add }); // 앞마당 LED 장미 정원 + DDP 글씨 조형 (landmarkDetails.js)
    // 하나로 이어지는 비대칭 은빛 지붕. 외피와 패널 선이 같은 곡면을 사용한다.
    const surface = (nx, ny, nz, lift = 0) => new THREE.Vector3(
      2.95 * nx * (1 + 0.1 * nz) + 0.22 * ny,
      Math.max(0.16, 0.65 + 1.15 * ny * (1 - 0.2 * nx)) + lift,
      1.65 * nz * (1 - 0.12 * nx) + 0.12 * nx,
    );
    const shell = new THREE.SphereGeometry(1, 48, 24);
    const positions = shell.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const p = surface(positions.getX(i), positions.getY(i), positions.getZ(i));
      positions.setXYZ(i, p.x, p.y, p.z);
    }
    shell.computeVertexNormals();
    M.geom(shell, '#cbd0d6');
    shell.dispose();
    const panelLine = (points) => {
      const curve = new THREE.CatmullRomCurve3(points);
      const line = new THREE.TubeGeometry(curve, points.length * 2, 0.004, 3, false);
      M.geom(line, '#aeb7c0');
      line.dispose();
    };
    const panelPoint = (phi, theta) => surface(
      Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta), 0.012,
    );
    for (let row = 1; row <= 12; row++) {
      const phi = 0.18 + row * 0.135;
      panelLine(Array.from({ length: 65 }, (_, i) => panelPoint(phi, i * Math.PI / 32)));
    }
    for (let column = 0; column < 40; column++) {
      const theta = column * Math.PI / 20;
      panelLine(Array.from({ length: 25 }, (_, i) => panelPoint(0.2 + i * 1.58 / 24, theta)));
    }
    // 곡면 앞쪽의 낮은 유리 입구와 출입문.
    M.box(1.6, 0.52, 0.16, '#354b5e', -0.35, 0.3, 1.58);
    for (let i = 0; i < 5; i++) {
      M.box(0.035, 0.52, 0.18, '#b7c0c9', -1.1 + i * 0.375, 0.3, 1.6);
    }
    M.box(0.5, 0.44, 0.03, '#20323f', -0.35, 0.25, 1.68);
    M.box(0.035, 0.44, 0.04, '#cbd0d6', -0.35, 0.25, 1.7);
    M.box(1.9, 0.05, 0.5, '#d9dde2', -0.35, 0.6, 1.78); // 입구 차양
    // 밑단을 두르는 LED 점등 띠 · 동쪽 지붕으로 오르는 경사로
    for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2, p = surface(Math.cos(a), 0, Math.sin(a), 0.02); M.sphere(0.035, i % 3 ? '#bfe6ff' : '#ffe9a8', p.x * 1.02, 0.12, p.z * 1.02); }
    M.box(0.45, 0.06, 1.6, '#c4c9cf', 2.75, 0.32, 0.55, 0, 0.38); for (const sx of [2.55, 2.95]) M.box(0.03, 0.25, 1.6, '#aeb7c0', sx, 0.5, 0.55, 0, 0.38);
    col(-1.8, 1.8, -1.75, 1.75);
    col(-2.6, -1.8, -1.3, 1.3); col(1.8, 2.6, -1.3, 1.3);
    col(-3.0, -2.6, -0.8, 0.8); col(2.6, 3.0, -0.8, 0.8);
    sign('DDP', '동대문디자인플라자 (중구)', ['은빛 곡선의 동대문디자인플라자(DDP)예요.\n밤새 불 켜진 동대문 패션타운이 바로 옆!'], -2.6, -2.1);
  },
  sungnyemun({ M, col, sign }) {
    stoneGate(M, 3.0, 1.2, 1.5, 0, 0, 1.0);
    pavilion(M, 2.4, 0.9, 0.7, 0, 0, 1.5, 0.35);
    M.box(2.8, 0.1, 1.4, GIWA, 0, 2.25, 0); M.box(2.0, 0.42, 0.7, RED, 0, 2.45, 0); M.box(2.1, 0.1, 0.8, DAN, 0, 2.62, 0);
    M.hanokRoof(2.7, 1.5, 0.75, GIWA, 0, 2.66, 0);
    col(-1.5, -0.5, -0.6, 0.6); col(0.5, 1.5, -0.6, 0.6);
    sign('숭례문', '숭례문 (중구)', ['국보 제1호였던 숭례문, 한양도성의 남대문이에요.\n바로 옆엔 남대문시장이 있어요.'], 1.9, 1.3);
  },
  // ── 중구: 남산서울타워 ──
  namsan({ M, col, sign, tree, l, marker, mini }) {
    // 타워만 T 배 (부지는 1.0 그대로) · 1.4 에서 30% 낮춤 (높이 약 22 → 15.6 · 굵기도 같은 배율이라 모양 비율 그대로 · 가까이서 꼭대기가 덜 잘리게)
    const T = 1.4 * 0.7;
    M.box(2.6 * T, 0.9 * T, 2.2 * T, '#e8e2d6', 0, 0.45 * T, 0); M.box(2.8 * T, 0.12 * T, 2.4 * T, '#b9b3a6', 0, 0.96 * T, 0);
    M.cyl(0.36 * T, 0.5 * T, 9.2 * T, '#f4f4f2', 0, 5.5 * T, 0, 8);
    M.cyl(0.38 * T, 0.38 * T, 0.25 * T, '#e8413a', 0, 3.2 * T, 0, 8);
    M.cyl(1.05 * T, 0.85 * T, 0.75 * T, '#e9e6df', 0, 10.4 * T, 0, 10); M.cyl(1.08 * T, 1.08 * T, 0.18 * T, '#6fa8d6', 0, 10.5 * T, 0, 10);
    M.cyl(0.8 * T, 1.0 * T, 0.55 * T, '#dcd8cf', 0, 11.05 * T, 0, 10);
    M.cyl(0.55 * T, 0.7 * T, 0.4 * T, '#f0ede6', 0, 11.5 * T, 0, 8);
    for (let i = 0; i < 6; i++) M.cyl(0.1 * T, 0.12 * T, 0.7 * T, i % 2 ? '#ffffff' : '#e8413a', 0, (12.05 + i * 0.7) * T, 0, 6);
    col(-1.4 * T, 1.4 * T, -1.2 * T, 1.2 * T);
    // 사랑의 자물쇠 울타리
    for (let i = 0; i < 9; i++) { M.box(0.5, 0.5, 0.06, '#8a8f96', -2 + i * 0.5, 0.35, 2.0); M.box(0.08, 0.08, 0.03, ['#e8413a', '#ffd23f', '#9b5de5', '#3fb8e8'][i % 4], -2 + i * 0.5, 0.4, 2.04); }
    col(-2.3, 2.3, 1.9, 2.1);
    const r = (a) => Math.sin(a * 12.9898) * 0.5 + 0.5;
    // 둘레 나무는 듬성듬성, 명동·시청 쪽(북쪽)은 비워서 시내가 보이게
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, d = 3.4 + r(i) * (l.hw - 4);
      const x = Math.cos(a) * d, z = Math.sin(a) * d * 0.9;
      if (Math.sin(a) < -0.2) continue;
      if (Math.abs(x + l.hw) < 2.2 && Math.abs(z) < 1.4) continue;
      if (Math.abs(x + 1.2) < 2.2 && z > 2 && z < 4.6) continue; // 자물쇠 찾기 입구 자리
      tree(x, z, i % 3 ? 'round' : (i % 2 ? 'pine' : 'maple'));
    }
    // 미니게임: 사랑의 자물쇠 찾기
    marker(-1.2, 2.3, 2.6);
    mini('locks', '사랑의 자물쇠 찾기', -1.2, 2.7, -1.2, 3.3, 1.7);
    sign('N서울타워', '남산서울타워 (중구)', ['남산 꼭대기의 N서울타워예요.\n언덕길을 따라 걸어 올라왔죠?', '전망대에 오르면 서울이 한눈에 보인대요.\n울타리엔 사랑의 자물쇠가 주렁주렁.'], -2.8, 1.6);
  },
  museum({ M, col, sign }) {
    M.box(2.6, 1.5, 2.2, '#dcd3c3', -2.4, 0.75, 0); M.box(2.6, 1.5, 2.2, '#dcd3c3', 2.4, 0.75, 0);
    M.box(7.6, 0.25, 2.4, '#cfc6b5', 0, 1.62, 0); // 열린 마당 위 지붕
    for (let i = 0; i < 6; i++) M.box(0.04, 1.2, 0.04, '#b8ae9c', -3.6 + i * 0.4 + (i > 2 ? 5.2 : 0) - (i > 2 ? 1.2 : 0), 0.7, 1.11);
    M.box(1.2, 0.8, 0.5, '#efe9dd', 0, 0.4, -0.8); // 계단
    M.box(5.4, 0.05, 0.9, '#4fa8e0', 0, 0.03, 1.8); // 거울못
    col(-3.75, -1.05, -1.15, 1.15); col(1.05, 3.75, -1.15, 1.15); col(-0.7, 0.7, -1.1, -0.5); col(-2.7, 2.7, 1.35, 2.25);
    sign('국립중앙박물관', '국립중앙박물관 (용산구)', ['우리나라 최대의 박물관, 국립중앙박물관이에요.\n용산가족공원 바로 옆이에요.'], 0.9, -2.0, Math.PI);
  },
  //  서울숲 (14×19칸 · 배율 1.0 = 칸): 둘레는 빽빽한 나무 띠 (네 방향 숲 문) · 안쪽은 줄무늬 튤립 꽃밭 (가운데 십자 흙길 · 둘레 흙길)
  seoulforest({ sign, tree, l, M, add, world }) {
    const W = l.hw, H = l.hd, S = l.scale || 1, BELT = 2.4, RING = { x: W - BELT - 0.35, z: H - BELT - 0.35 }, PW = 0.45; // 나무 띠 두께 · 꽃밭 둘레 흙길 (가운데 선 · 반폭)
    const gate = (x, z) => (Math.abs(x) < 1.0 && Math.abs(z) > H - BELT - 0.2) || (Math.abs(z) < 1.0 && Math.abs(x) > W - BELT - 0.2); // 네 방향 숲 문
    const onPath = (x, z, m = 0) => Math.abs(x) < PW + m || Math.abs(z) < PW + m || (Math.abs(Math.abs(x) - RING.x) < PW + m && Math.abs(z) <= RING.z + PW) || (Math.abs(Math.abs(z) - RING.z) < PW + m && Math.abs(x) <= RING.x + PW);
    const PATH = '#d8bf93';
    // 흙길: 십자 (문에서 문까지) + 꽃밭 둘레 네모
    M.box(PW * 2, 0.02, H * 2, PATH, 0, 0.01, 0); M.box(W * 2, 0.02, PW * 2, PATH, 0, 0.011, 0);
    for (const sx of [-1, 1]) { M.box(PW * 2, 0.02, RING.z * 2 + PW * 2, PATH, sx * RING.x, 0.012, 0); M.box(RING.x * 2 + PW * 2, 0.02, PW * 2, PATH, 0, 0.013, sx * RING.z); }
    // 튤립 꽃밭: 둘레 흙길 안쪽 네 칸을 동서로 긴 줄무늬 (줄마다 색) · 흙 이랑 위에 세 줄씩
    const COLORS = ['#e8413a', '#ffd23f', '#ff8fb1', '#fff4e6', '#9b6fd8', '#ff9a3c'], spots = [];
    const fx = RING.x - PW, fz = RING.z - PW;
    for (let z = -fz + 0.2, band = 0; z < fz - 0.1; z += 1.0, band++) {
      const z1 = Math.min(z + 0.8, fz - 0.1);
      for (const [za, zb] of [[z, Math.min(z1, -PW - 0.05)], [Math.max(z, PW + 0.05), z1]]) if (zb - za > 0.1) // 흙 이랑 (가운데 동서 흙길은 비움)
        for (const sx of [-1, 1]) { const a = PW + 0.05, b = fx; M.box(b - a, 0.03, zb - za, '#9c7048', sx * (a + b) / 2, 0.015, (za + zb) / 2); }
      for (let zz = z + 0.14; zz < z1; zz += 0.26) for (let x = -fx + 0.12; x < fx; x += 0.24) {
        if (Math.abs(x) < PW + 0.15 || Math.abs(zz) < PW + 0.15) continue;
        spots.push([x + (((x * 31 + zz * 17) % 1 + 1) % 1 - 0.5) * 0.05, zz, COLORS[band % COLORS.length]]);
      }
    }
    world.addCollider({ type: 'r', x0: l.x - fx * S, x1: l.x + fx * S, z0: l.z - fz * S, z1: l.z + fz * S, decor: true }); // 꽃밭엔 나무·소품을 심지 않음 (걸어 들어갈 수는 있음)
    const fg = flowerGeometries(), tm = new THREE.InstancedMesh(fg.tulip, vcMat(), spots.length), sm = new THREE.InstancedMesh(fg.stem, vcMat(), spots.length), dummy = new THREE.Object3D(), c = new THREE.Color();
    spots.forEach(([x, z, col], i) => {
      const h = Math.sin(i * 12.9898) * 43758.5453, f = h - Math.floor(h);
      dummy.position.set(x, 0, z); dummy.rotation.set((f - 0.5) * 0.2, f * Math.PI * 2, 0); dummy.scale.setScalar(1.45 + f * 0.25); dummy.updateMatrix();
      tm.setMatrixAt(i, dummy.matrix); sm.setMatrixAt(i, dummy.matrix); tm.setColorAt(i, c.set(col));
    });
    add(tm); add(sm);
    // 둘레 나무 띠: 빈틈없이 (숲 문 · 길은 비움) · 은행·단풍·소나무·둥근 나무를 섞어
    for (let z = -H + 0.7; z <= H - 0.7; z += 1.15) for (let x = -W + 0.7; x <= W - 0.7; x += 1.15) {
      if (Math.abs(x) < W - BELT && Math.abs(z) < H - BELT) continue;
      const j = ((x * 13.7 + z * 7.3) % 1 + 1) % 1, jx = x + (j - 0.5) * 0.45, jz = z + (((j * 7) % 1) - 0.5) * 0.45;
      if (gate(jx, jz) || onPath(jx, jz, 0.35)) continue;
      tree(jx, jz, j < 0.22 ? 'ginkgo' : j < 0.36 ? 'maple' : j < 0.6 ? 'pine' : 'round', 0.85 + j * 0.3);
    }
    sign('서울숲', '서울숲 (성동구)', ['뚝섬 경마장이 있던 자리에 만든 큰 숲, 서울숲이에요.', '숲 한가운데엔 줄무늬 튤립 꽃밭이 펼쳐져 있어요.'], -1.4, -H + 0.4);
  },
  //  어린이대공원 (동물원 공원): 남북·동서로 가로지르는 돌길 + 길 양옆 꽃 화단 · 네 구역
  //   북서 판다 우리(대나무) · 북동 플라밍고 연못 · 남서 파스텔 회전목마(나무·벤치·버섯 등) · 남동 분수대 광장(기린 · 동물 먹이 주기)
  //   우리는 모래 바닥 + 바깥 산울타리 + 길 쪽 밧줄 울타리 (들어갈 수 없음)
  childrenpark({ M, col, colC, sign, tree, l, add, marker, mini, world }) {
    const S = l.scale || 1, W = l.hw / S, H = l.hd / S, PW = 0.75, B = PW + 0.55; // 돌길 반폭 · 화단 바깥 끝
    const HEDGE = '#4f9a48', SAND = '#dcc196', ROPE = '#c9a46a', POST = '#8a6a44';
    // 돌길 (회색 판석 · 줄눈)
    M.box(PW * 2, 0.03, H * 2, '#b5b3ad', 0, 0.015, 0); M.box(W * 2, 0.03, PW * 2, '#b5b3ad', 0, 0.016, 0);
    for (let z = -H + 0.35; z < H; z += 0.7) for (const x of [-0.37, 0.37]) M.box(0.66, 0.035, 0.62, (Math.round(z * 3) + (x > 0)) % 2 ? '#c4c2bc' : '#a9a7a1', x, 0.02, z);
    // 길가 꽃 화단: 둥근 덤불 줄 + 꽃 (분홍·하양·주황) · 길이 만나는 곳은 비움
    const FL = ['#f7a8d0', '#ffffff', '#ff9a3c', '#ffd1e8'];
    const border = (x0, z0, x1, z1) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 0.55));
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n;
        M.sphere(0.26, i % 2 ? '#5aa853' : '#4c9645', x, 0.2, z, 1, 0.8, 1);
        for (let k = 0; k < 3; k++) M.sphere(0.065, FL[(i + k) % 4], x + Math.cos(k * 2.1 + i) * 0.17, 0.36 + (k % 2) * 0.04, z + Math.sin(k * 2.1 + i) * 0.17);
      }
    };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { border(sx * (PW + 0.3), sz * (B + 0.3), sx * (PW + 0.3), sz * (H - 0.4)); border(sx * (B + 0.3), sz * (PW + 0.3), sx * (W - 0.4), sz * (PW + 0.3)); }
    // 우리 틀: 모래 바닥 + 바깥 두 변 산울타리 + 길 쪽 두 변 밧줄 울타리
    const pen = (sx, sz, floor = SAND) => {
      const x0 = sx * (B + 0.75), x1 = sx * (W - 0.15), z0 = sz * (B + 0.75), z1 = sz * (H - 0.15), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = Math.abs(x1 - x0), d = Math.abs(z1 - z0);
      M.box(w, 0.025, d, floor, cx, 0.018, cz);
      M.box(0.45, 0.6, d, HEDGE, x1, 0.3, cz); M.box(w, 0.6, 0.45, HEDGE, cx, 0.3, z1); // 산울타리 (바깥)
      for (let i = 0; i < 8; i++) { M.sphere(0.24, '#5aa853', x1, 0.62, z0 + ((z1 - z0) * (i + 0.5)) / 8, 1, 0.6, 1); M.sphere(0.24, '#5aa853', x0 + ((x1 - x0) * (i + 0.5)) / 8, 0.62, z1, 1, 0.6, 1); }
      for (const [ax, az, bx, bz] of [[x0, z0, x1, z0], [x0, z0, x0, z1]]) { // 밧줄 울타리 (길 쪽)
        const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 0.8), ry = Math.atan2(bx - ax, bz - az);
        for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; M.cyl(0.05, 0.06, 0.6, POST, x, 0.3, z, 6); M.sphere(0.06, POST, x, 0.62, z); }
        M.box(0.03, 0.03, L, ROPE, (ax + bx) / 2, 0.48, (az + bz) / 2, ry); M.box(0.03, 0.03, L, ROPE, (ax + bx) / 2, 0.28, (az + bz) / 2, ry);
      }
      col(Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1));
      return { cx, cz, w, d };
    };
    const part = (g, geo, c, x, y, z, rx = 0, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, lmat(c)); m.position.set(x, y, z); m.rotation.x = rx; m.scale.set(sx, sy, sz); g.add(m); };
    const ball = (r) => new THREE.SphereGeometry(r, 12, 9);
    // 북서: 판다 우리 · 대나무 숲 + 판다 두 마리
    {
      const p = pen(-1, -1);
      for (let i = 0; i < 14; i++) {
        const x = p.cx - p.w / 2 + 0.4 + (i % 4) * 0.25 + (i > 7 ? p.w - 1.4 : 0), z = p.cz - p.d / 2 + 0.4 + ((i * 0.37) % 1) * (p.d - 0.8), h = 1.4 + (i % 3) * 0.35;
        M.cyl(0.05, 0.06, h, i % 2 ? '#7cbf5a' : '#6aac4c', x, h / 2, z, 6);
        for (let k = 1; k < 4; k++) M.cyl(0.065, 0.065, 0.04, '#5a9640', x, (h * k) / 4, z, 6);
        M.sphere(0.2, '#8fd06a', x, h, z, 1.4, 0.6, 1.4);
      }
      for (const [dx, dz, ry, sit] of [[-0.4, 0.2, 0.6, true], [0.9, -0.3, -0.8, false]]) {
        const g = new THREE.Group(); g.position.set(p.cx + dx, 0, p.cz + dz); g.rotation.y = ry;
        const W_ = '#f6f4ef', K_ = '#222';
        if (sit) {
          part(g, ball(0.38), W_, 0, 0.4, 0, 0, 1, 1.1, 0.95); part(g, ball(0.28), W_, 0, 0.92, 0.04);
          for (const lx of [-0.24, 0.24]) { part(g, ball(0.12), K_, lx, 0.14, 0.26, 0, 1, 0.8, 1.4); part(g, ball(0.11), K_, lx * 1.2, 0.55, 0.18, 0, 0.9, 1.4, 0.9); }
        } else {
          part(g, ball(0.36), W_, 0, 0.42, 0, 0, 0.95, 0.9, 1.35); part(g, ball(0.26), W_, 0, 0.55, 0.52);
          for (const lx of [-0.2, 0.2]) for (const lz of [-0.3, 0.3]) part(g, ball(0.12), K_, lx, 0.16, lz, 0, 1, 1.4, 1);
          part(g, ball(0.3), K_, 0, 0.5, 0, 0, 1.25, 0.55, 0.6);
        }
        const hz = sit ? 0.04 : 0.52, hy = sit ? 0.92 : 0.55;
        for (const ex of [-0.17, 0.17]) { part(g, ball(0.08), K_, ex, hy + 0.21, hz, 0, 1, 1, 0.6); part(g, ball(0.07), K_, ex * 0.55, hy + 0.04, hz + 0.21, 0, 0.8, 1.1, 0.6); }
        part(g, ball(0.04), K_, 0, hy - 0.05, hz + 0.27);
        add(g);
      }
    }
    // 북동: 플라밍고 연못 · 돌 테두리 물 + 분홍 플라밍고 세 마리 + 연잎
    {
      const p = pen(1, -1, '#cfe3b4');
      M.cyl(1, 1, 0.08, '#cfc6b4', p.cx - 0.2, 0.04, p.cz + 0.1, 28, p.w * 0.36, p.d * 0.36);
      M.cyl(1, 1, 0.09, '#5fbfe3', p.cx - 0.2, 0.05, p.cz + 0.1, 28, p.w * 0.32, p.d * 0.32);
      for (let i = 0; i < 4; i++) M.sphere(0.16, '#7cc35c', p.cx - 1.2 + i * 0.7, 0.1, p.cz + 0.6 - (i % 2) * 0.6, 1, 0.25, 1);
      for (const [dx, dz, ry] of [[-0.8, -0.4, 0.4], [0.3, 0.3, -1.2], [1.3, -0.5, 2.2]]) {
        const g = new THREE.Group(); g.position.set(p.cx + dx, 0, p.cz + dz); g.rotation.y = ry;
        part(g, ball(0.22), '#ff8fb8', 0, 0.95, 0, 0, 0.8, 0.7, 1.3);
        part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), '#e8869a', 0, 0.45, 0.02);
        part(g, new THREE.CylinderGeometry(0.035, 0.04, 0.5, 6), '#ff8fb8', 0, 1.25, 0.2, -0.4);
        part(g, ball(0.08), '#ff8fb8', 0, 1.5, 0.3);
        part(g, new THREE.ConeGeometry(0.035, 0.14, 6), '#2a2a2a', 0, 1.46, 0.4, 2.2);
        add(g);
      }
    }
    // 남서: 파스텔 회전목마 + 둘레 나무 · 민트 벤치 · 버섯 등
    {
      const cx = -(B + (W - B) / 2), cz = B + (H - B) / 2 - 0.2, R = 1.35;
      M.cyl(R + 0.15, R + 0.2, 0.22, '#f7e3ea', cx, 0.11, cz, 20); M.cyl(R - 0.1, R - 0.1, 0.05, '#bfe8d8', cx, 0.24, cz, 20);
      M.cyl(0.16, 0.16, 1.9, '#fff4d6', cx, 1.15, cz, 10);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2, x = cx + Math.cos(a) * (R - 0.45), z = cz + Math.sin(a) * (R - 0.45), y = 0.75 + (i % 2) * 0.15, hc = i % 2 ? '#a8e0cf' : '#ffc4d3', ry = Math.PI / 2 - a;
        M.cyl(0.025, 0.025, 1.85, '#e8c96a', x, 1.15, z, 6);
        M.box(0.5, 0.22, 0.18, hc, x, y, z, ry); // 몸 (원을 따라)
        M.box(0.14, 0.26, 0.12, hc, x - Math.sin(a) * 0.22, y + 0.2, z + Math.cos(a) * 0.22, ry); // 목·머리
        for (const lz of [-0.16, 0.16]) M.box(0.05, 0.3, 0.05, hc, x - Math.sin(a) * lz, y - 0.22, z + Math.cos(a) * lz);
      }
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; M.box(0.1, 0.07, 0.72, i % 2 ? '#ffc4d3' : '#ffffff', cx + Math.cos(a) * (R + 0.1), 2.05, cz + Math.sin(a) * (R + 0.1), Math.PI / 2 - a + Math.PI / 2); } // 지붕 끝 주름
      M.geom(new THREE.ConeGeometry(R + 0.25, 0.85, 12).toNonIndexed(), '#ffd1dc', cx, 2.5, cz); M.geom(new THREE.ConeGeometry(0.5, 0.35, 12).toNonIndexed(), '#fff4f7', cx, 2.8, cz);
      M.cyl(0.02, 0.02, 0.5, '#e8c96a', cx, 3.15, cz, 4); M.box(0.25, 0.14, 0.02, '#7fd6a8', cx + 0.12, 3.32, cz);
      colC(cx, cz, R + 0.2);
      for (const [dx, dz] of [[-1.9, -0.9], [1.9, -0.9], [-2.2, 1.0], [2.1, 1.1]]) tree(cx + dx, cz + dz, 'round', 0.8);
      for (const dx of [-1.1, 1.1]) {
        const bx = cx + dx, bz = cz + 1.75;
        M.box(0.9, 0.08, 0.36, '#a8e0cf', bx, 0.42, bz); M.box(0.9, 0.3, 0.06, '#a8e0cf', bx, 0.62, bz + 0.16);
        for (const lx of [-0.38, 0.38]) M.box(0.06, 0.42, 0.3, '#f4f1ea', bx + lx, 0.21, bz);
      }
      for (const dx of [-1.6, 1.6]) {
        M.cyl(0.04, 0.05, 0.75, '#f4ead8', cx + dx, 0.375, cz + 0.4, 6); M.sphere(0.2, '#ffe9a8', cx + dx, 0.8, cz + 0.4, 1, 0.55, 1);
        world.glowSpots?.push([l.x + (cx + dx) * S, 0.8 * S, l.z + (cz + 0.4) * S, 1.6, '#ffd48a', [l.x + (cx + dx) * S, l.z + (cz + 0.4) * S]]);
      }
    }
    // 남동: 분수대 광장 · 기린 조형물 · 동물 먹이 판매대 (미니게임)
    const fx = B + (W - B) / 2 + 0.3, fz = B + (H - B) / 2 - 0.3;
    M.cyl(1.9, 1.9, 0.03, '#d9d2c4', fx, 0.02, fz, 28);
    M.cyl(1.0, 1.1, 0.35, STONE, fx, 0.17, fz, 12); M.cyl(0.9, 0.9, 0.06, '#7cc6f2', fx, 0.37, fz, 12);
    M.cyl(0.12, 0.16, 1.0, '#e9e3d6', fx, 0.8, fz, 6);
    colC(fx, fz, 1.1);
    const gx = fx + 2.2, gz = fz - 0.9;
    const giraffe = add(new THREE.Mesh(giraffeGeometry(), vcMat())); giraffe.position.set(gx, 0, gz); giraffe.scale.setScalar(0.85);
    col(gx - 0.35, gx + 0.35, gz - 0.55, gz + 0.8);
    const st = new THREE.Group(); st.position.set(fx - 2.0, 0, fz + 0.9);
    box(1.4, 0.7, 0.6, '#c98a46', 0, 0.35, 0, st); box(1.6, 0.08, 0.8, '#e8413a', 0, 1.55, 0, st);
    for (const x of [-0.7, 0.7]) box(0.08, 0.85, 0.08, '#f4ead8', x, 1.1, 0.3, st);
    for (const [x, c] of [[-0.45, '#ffd23f'], [-0.15, '#7fb0d8'], [0.15, '#5fae3e'], [0.45, '#c0503a']]) box(0.22, 0.14, 0.22, c, x, 0.77, 0, st);
    const fsg = new THREE.Mesh(rbox(1.4, 0.32, 0.06), toonMat({ map: signTexture('동물 먹이 주기', { w: 96, h: 22, size: 12, bg: '#ffd23f' }) }));
    fsg.position.set(0, 1.32, 0.34); st.add(fsg);
    add(st); col(fx - 2.7, fx - 1.3, fz + 0.6, fz + 1.2);
    marker(fx - 2.0, 2.5, fz + 1.4);
    mini('feed', '동물 먹이 주기', fx - 2.0, fz + 1.8, fx - 2.0, fz + 2.3, 1.6);
    world.addCollider({ type: 'r', x0: l.x - l.hw, x1: l.x + l.hw, z0: l.z - l.hd, z1: l.z + l.hd, decor: true }); // 공원 안엔 흩어 심는 나무·소품 없음
    sign('어린이대공원', '어린이대공원 (광진구)', ['동물원과 놀이동산이 있는 어린이대공원이에요.\n돌길을 따라 판다·플라밍고를 만나고 회전목마도 타 봐요!', '분수대 옆 판매대에서 동물 먹이를 줄 수 있어요.'], 0, H - 0.3);
  },
  // ── 중구: 명동 거리 (길 안내 도우미) ──
  myeongdong({ M, col, sign, marker, mini, add }) {
    // 양쪽 작은 가게들 + 가운데 길거리 음식 수레
    const shops = [['#f4a6c0', '화장품'], ['#7fc8f0', '환전'], ['#ffd23f', '기념품'], ['#a5e07f', '카페']];
    shops.forEach(([c, name], i) => {
      const x = -1.95 + i * 1.3;
      M.box(1.2, 1.6, 0.9, c, x, 0.8, -1.05); M.box(1.24, 0.14, 1.0, '#ffffff', x, 1.66, -1.0);
      M.box(0.9, 0.6, 0.04, '#bfe6fa', x, 0.65, -0.58);
      const sg = new THREE.Mesh(rbox(1.0, 0.26, 0.05), toonMat({ map: signTexture(name, { w: 48, h: 14, size: 10, bg: '#ffffff' }) }));
      sg.position.set(x, 1.35, -0.57); add(sg);
    });
    col(-2.6, 2.6, -1.55, -0.55);
    // 길거리 음식 수레 2개
    for (const [x, c] of [[-1.2, '#e8413a'], [1.4, '#2f7fd8']]) {
      M.box(0.8, 0.5, 0.5, '#c98a46', x, 0.45, 0.6); M.box(0.9, 0.06, 0.6, c, x, 1.15, 0.6);
      for (const dx of [-0.38, 0.38]) M.box(0.05, 0.5, 0.05, '#ddd', x + dx, 0.9, 0.6);
      M.box(0.12, 0.2, 0.12, '#1a1a1a', x - 0.3, 0.12, 0.6); M.box(0.12, 0.2, 0.12, '#1a1a1a', x + 0.3, 0.12, 0.6);
      col(x - 0.45, x + 0.45, 0.35, 0.85);
    }
    // 관광안내소 부스 (미니게임 입구)
    M.box(0.9, 1.1, 0.7, '#e8413a', 0.1, 0.55, 0.65); M.box(1.0, 0.1, 0.8, '#ffffff', 0.1, 1.15, 0.65);
    const ib = new THREE.Mesh(rbox(0.5, 0.5, 0.06), toonMat({ map: signTexture('i', { w: 16, h: 16, size: 14, bg: '#e8413a', fg: '#ffffff' }) }));
    ib.position.set(0.1, 1.5, 1.0); add(ib);
    col(-0.35, 0.55, 0.3, 1.0);
    marker(0.1, 2.3, 1.3);
    mini('guide', '명동 길 안내 도우미', 0.1, 1.5, 0.1, 2.0, 1.4);
    sign('명동', '명동 (중구)', ['쇼핑과 길거리 음식으로 유명한 명동이에요.\n세계 곳곳에서 온 여행자들로 늘 북적여요.', '길을 묻는 여행자를 도와줄 수 있을까요?'], 2.3, 1.2);
  },
  // ── 용산구: 이태원 지구촌 축제 (퍼레이드) ──
  itaewon({ M, col, sign, marker, mini, add }) {
    // 축제 아치 + 만국기 줄
    for (const x of [-2.2, 2.2]) { M.box(0.25, 2.6, 0.25, '#f4ead8', x, 1.3, -0.4); col(x - 0.15, x + 0.15, -0.55, -0.25); }
    const banner = new THREE.Mesh(rbox(4.6, 0.5, 0.08), toonMat({ map: signTexture('이태원 지구촌 축제', { w: 128, h: 16, size: 11, bg: '#2f7fd8', fg: '#ffffff' }) }));
    banner.position.set(0, 2.45, -0.4); add(banner);
    const flagC = ['#e8413a', '#ffd23f', '#2f7fd8', '#5fc04a', '#ffffff', '#9b5de5', '#f28c28'];
    for (let i = 0; i < 18; i++) { const x = -2.1 + i * 0.25; M.box(0.18, 0.2, 0.02, flagC[i % flagC.length], x, 2.02 - Math.sin((i / 17) * Math.PI) * 0.25, -0.4); }
    // 작은 무대
    M.box(3.2, 0.3, 1.2, '#8a5428', 0, 0.15, -1.1); M.box(3.2, 0.06, 1.2, '#c98a46', 0, 0.32, -1.1);
    col(-1.6, 1.6, -1.7, -0.5);
    for (const [x, c] of [[-1.0, '#e8413a'], [0, '#ffd23f'], [1.0, '#5fc04a']]) { M.box(0.08, 0.9, 0.08, '#ddd', x, 0.8, -1.5); M.box(0.4, 0.26, 0.02, c, x + 0.22, 1.1, -1.5); }
    itaewonStreet({ M, add }); // 서울중앙성원 · 푸드트럭 · 등불 줄 (landmarkDetails.js)
    col(-2.6, -1.5, 0.5, 1.35); col(1.0, 2.75, 0.95, 1.45);
    marker(0, 2.4, 0.6);
    mini('parade', '지구촌 축제 퍼레이드', 0, 0.8, 0, 1.5, 1.6);
    sign('이태원', '이태원 (용산구)', ['세계 여러 나라 음식점과 사람들이 모이는 이태원이에요.\n해마다 지구촌 축제가 열려요!'], 2.4, 0.9);
  },
  // ── 마포구: 홍대 놀이터 (홍대 거리 동쪽 끝) ──
  hongdaePark(ctx) { buildHongdaePlayground(ctx); },
  // ── 마포구: 홍대 코인노래방 (리듬게임) ──
  karaoke({ M, col, sign, marker, mini, add }) {
    // 2층 코인노래방: 짙은 보라 몸체 · 1층 유리 가게 앞(네온 테두리) · 2층 방 창문(분홍·하늘 네온 띠) · 옥상 세로 간판 · 마이크 조형 · 입구 계단·차양
    const BODY = '#3a2f4a', DARK = '#2a2236', PINK = '#ff6ec7', CYAN = '#59e0ff';
    M.box(3.2, 2.6, 2.4, BODY, 0, 1.3, -0.2);
    M.box(3.4, 0.12, 2.6, DARK, 0, 2.66, -0.2); M.box(3.3, 0.1, 2.5, DARK, 0, 1.32, -0.2); // 옥상 · 층 사이 띠
    M.box(2.6, 0.9, 0.04, '#1a1420', 0, 0.55, 1.01); // 1층 유리
    for (const x of [-1.3, 1.3]) M.box(0.06, 0.95, 0.06, PINK, x, 0.55, 1.03); M.box(2.66, 0.06, 0.06, PINK, 0, 1.03, 1.03); // 네온 테두리
    for (const x of [-0.9, 0, 0.9]) M.box(0.04, 0.88, 0.05, '#4b3d5e', x, 0.55, 1.03); // 창틀
    M.box(0.7, 0.85, 0.05, '#120d16', 0.45, 0.45, 1.05); // 문
    for (let i = 0; i < 4; i++) { const x = -1.2 + i * 0.8; M.box(0.55, 0.42, 0.04, '#2c1f3c', x, 1.85, 1.01); M.box(0.55, 0.05, 0.05, i % 2 ? CYAN : PINK, x, 2.08, 1.03); M.box(0.55, 0.05, 0.05, i % 2 ? CYAN : PINK, x, 1.62, 1.03); } // 2층 방 창 + 네온 띠
    M.box(3.6, 0.06, 0.6, PINK, 0, 1.16, 1.25); M.box(3.6, 0.04, 0.6, '#ffd1ef', 0, 1.2, 1.25); // 차양
    for (let i = 0; i < 2; i++) M.box(1.2, 0.08, 0.25, '#4b3d5e', 0.45, 0.04 + i * 0.08, 1.2 - i * 0.12); // 입구 계단
    // 마이크 조형 (가게 앞)
    M.cyl(0.05, 0.07, 0.75, '#c9c9d4', -1.3, 0.38, 1.35, 8); M.sphere(0.17, '#d8d8e2', -1.3, 0.85, 1.35); M.cyl(0.18, 0.18, 0.05, PINK, -1.3, 0.72, 1.35, 12);
    // 옥상 세로 간판 (노래방 글자 네온)
    M.box(0.12, 1.4, 0.12, '#5a5f66', 1.25, 3.2, 0.6);
    const vs = new THREE.Mesh(rbox(0.5, 1.3, 0.1), basic({ map: signTexture('노\n래\n방', { w: 24, h: 64, size: 14, bg: '#2a1036', fg: CYAN }) }));
    vs.position.set(1.25, 3.25, 0.72); add(vs);
    col(-1.6, 1.6, -1.4, 1.0); col(-1.45, -1.15, 1.2, 1.5);
    // 네온 간판 (조명 영향을 안 받아서 밤에 더 눈에 띔)
    const neon = new THREE.Mesh(rbox(2.6, 0.5, 0.08), basic({ map: signTexture('코인노래방', { w: 112, h: 24, size: 15, bg: '#2a1036', fg: '#ff7ad9' }) }));
    neon.position.set(0, 2.42, 1.06); add(neon);
    marker(0, 3.2, 1.5);
    mini('karaoke', '코인노래방 리듬게임', 0, 1.6, 0, 2.3, 1.6);
    sign('코인노래방', '홍대 코인노래방 (마포구)', ['홍대 앞 골목엔 코인노래방이 가득해요.\n오늘은 리듬게임으로 불러 봐요!'], 2.0, 1.4);
  },
  // ── 마포구: 홍대 인형뽑기 가게 (코인노래방 옆) ── 분홍 가게 · 차양 밑 가게 앞에 늘어선 인형뽑기 기계 세 대 · 큰 유리창 · 옥상 곰 인형
  clawshop({ M, col, marker, mini, add }) {
    const PINK = '#ff9ec4', HOT = '#ff6ec7', YEL = '#ffe14f';
    M.box(2.2, 2.0, 1.8, PINK, 0, 1.0, -0.3);
    M.box(2.3, 0.14, 1.9, HOT, 0, 2.07, -0.3);
    M.box(1.9, 1.25, 0.04, '#bfe6fa', 0, 0.82, 0.61); // 큰 유리 진열창
    for (const x of [-0.95, 0.95]) M.box(0.08, 1.3, 0.08, '#ffffff', x, 0.82, 0.63); M.box(1.98, 0.08, 0.08, '#ffffff', 0, 1.47, 0.63); // 창틀
    // 가게 앞 인형뽑기 기계 세 대 (차양 밑): 아래 몸통 · 유리 상자(인형 공) · 집게 · 위 지붕
    const prize = ['#ffd23f', '#a0703a', '#7fd6ff', '#ff8fb8', '#9be37a'];
    for (const [i, x] of [-0.6, 0, 0.6].entries()) {
      const c = [HOT, '#59c3ff', '#b58cff'][i];
      M.box(0.48, 0.45, 0.42, c, x, 0.23, 0.95); M.box(0.5, 0.06, 0.44, '#ffffff', x, 0.48, 0.95);
      M.box(0.46, 0.55, 0.4, '#e6f7ff', x, 0.78, 0.95); // 유리 상자 (밝은 하늘색)
      for (let k = 0; k < 5; k++) M.sphere(0.07, prize[(k + i) % prize.length], x - 0.14 + (k % 3) * 0.14, 0.58 + (k > 2 ? 0.1 : 0), 0.95 + ((k % 2) - 0.5) * 0.12);
      M.box(0.02, 0.18, 0.02, '#8a8f96', x, 0.98, 0.95); M.box(0.1, 0.04, 0.1, '#c9cdd2', x, 0.88, 0.95); // 집게
      M.box(0.5, 0.1, 0.44, YEL, x, 1.1, 0.95);
    }
    // 줄무늬 차양
    for (let i = 0; i < 6; i++) M.box(0.4, 0.06, 0.5, i % 2 ? '#ffffff' : HOT, -1.0 + i * 0.4, 1.66, 0.85, 0, 0.35);
    // 옥상 곰 인형 (앉은 모양)
    M.sphere(0.32, '#c98a56', 0, 2.45, -0.4, 1, 0.95, 0.9); M.sphere(0.24, '#c98a56', 0, 2.88, -0.35);
    for (const sx of [-0.17, 0.17]) M.sphere(0.08, '#a8733f', sx, 3.08, -0.35);
    M.sphere(0.08, '#f2d4b0', 0, 2.84, -0.14); M.sphere(0.025, '#2a1a10', -0.08, 2.92, -0.14); M.sphere(0.025, '#2a1a10', 0.08, 2.92, -0.14);
    M.box(0.16, 0.08, 0.04, HOT, 0, 2.62, -0.08); // 리본
    // 간판 둘레 전구
    for (let i = 0; i < 9; i++) M.sphere(0.035, i % 2 ? YEL : '#ffffff', -0.92 + i * 0.23, 1.95, 0.66);
    col(-1.1, 1.1, -1.2, 1.2);
    const neon = new THREE.Mesh(rbox(1.8, 0.36, 0.06), basic({ map: signTexture('인형뽑기', { w: 80, h: 18, size: 12, bg: '#2a1036', fg: YEL }) }));
    neon.position.set(0, 1.86, 0.66); add(neon);
    marker(0, 3.4, 1.0);
    mini('claw', '홍대 인형뽑기', 0, 1.1, 0, 1.7, 1.4);
  },
  // ── 노원구: 도봉운전면허시험장 (카트 레이싱) ──
  license({ M, col, sign, marker, mini, add, l }) {
    // 기능시험 코스 느낌의 작은 트랙 (아스팔트 + 흰 선 + 라바콘)
    M.box(l.hw * 2 - 0.4, 0.03, l.hd * 2 - 0.6, '#5d6066', 0, 0.02, -0.3);
    M.box(l.hw * 2 - 2.4, 0.04, l.hd * 2 - 2.6, '#6cbb48', 0, 0.03, -0.3);
    for (let i = 0; i < 8; i++) M.box(0.5, 0.045, 0.08, '#ffffff', -3.4 + i * 1.0, 0.03, l.hd - 0.85);
    for (const [x, z] of [[-3.8, -2.8], [-1.8, -2.8], [0.2, -2.8], [2.2, -2.8], [3.9, -1.2], [3.9, 0.8], [-3.9, 0.2]]) { M.cyl(0.02, 0.14, 0.32, '#f28c28', x, 0.16, z, 6); M.box(0.22, 0.03, 0.22, '#f28c28', x, 0.02, z); }
    // 시험장 건물 + 신호등
    M.box(2.2, 1.4, 1.2, '#e8e4dc', 0, 0.7, -0.6); M.box(2.4, 0.12, 1.4, '#2f7fd8', 0, 1.46, -0.6);
    col(-1.1, 1.1, -1.2, 0);
    M.box(0.1, 1.6, 0.1, '#3a3f46', -1.6, 0.8, 1.4); M.box(0.5, 0.18, 0.16, '#222222', -1.6, 1.62, 1.4);
    for (const [i, c] of [[-1, '#e8413a'], [0, '#ffd23f'], [1, '#5fc04a']]) M.box(0.12, 0.12, 0.04, c, -1.6 + i * 0.15, 1.62, 1.49);
    // 카트 한 대 전시
    const kart = new THREE.Group(); kart.position.set(1.6, 0, 1.5); kart.rotation.y = -0.6;
    box(0.6, 0.2, 0.9, '#e8413a', 0, 0.18, 0, kart); box(0.3, 0.3, 0.3, '#222', 0, 0.38, -0.1, kart);
    for (const [x, z] of [[-0.32, -0.3], [0.32, -0.3], [-0.32, 0.32], [0.32, 0.32]]) box(0.12, 0.2, 0.2, '#1a1a1a', x, 0.1, z, kart);
    add(kart);
    const bsg = new THREE.Mesh(rbox(2.2, 0.32, 0.06), toonMat({ map: signTexture('운전면허시험장', { w: 112, h: 18, size: 12, bg: '#ffffff', fg: '#1f4f9a' }) }));
    bsg.position.set(0, 1.25, 0.02); add(bsg);
    marker(0, 2.4, 2.4);
    mini('racing', '레이싱 센터', 0, 2.4, 0, 3.4, 1.7); // 레이싱 리그 (src/racing) — 전체 화면 전환
    sign('운전면허시험장', '도봉운전면허시험장 (노원구)', ['노원구 상계동에 있는 도봉운전면허시험장이에요.\n레이싱 센터에서 카트부터 F1까지 달려 봐요!'], -2.6, 3.0);
    // 명예의 전당 동상: 지난 시즌 레이싱 리그 다이아 1위 (레이싱 리그 6a) — 이름판은 서버에서 받아 바꿈
    const hof = new THREE.Group(); hof.position.set(-3.2, 0, -1.4);
    const gold = '#f2c14e';
    box(0.9, 0.5, 0.9, '#e8e4dc', 0, 0.25, 0, hof);
    box(0.24, 0.5, 0.18, gold, 0, 0.78, 0, hof); // 몸
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), toonMat(gold)); head.position.set(0, 1.16, 0); hof.add(head);
    box(0.42, 0.1, 0.2, gold, 0.25, 0.56, 0.22, hof); // 옆에 놓인 황금 F1
    const plate = new THREE.Mesh(rbox(0.86, 0.2, 0.04), toonMat({ map: signTexture('명예의 전당', { w: 80, h: 18, size: 11, bg: '#1f2a44', fg: '#f2c14e' }) }));
    plate.position.set(0, 0.28, 0.47); hof.add(plate);
    add(hof);
    hallOfFame().then((h) => {
      if (!h?.nickname) return;
      plate.material.map = signTexture(`🏆 S${h.season} ${h.nickname}`, { w: 96, h: 18, size: 10, bg: '#1f2a44', fg: '#f2c14e' });
      plate.material.needsUpdate = true;
    });
  },
  // ── 동대문구: 경동시장 (과일 받기) ──
  gyeongdong({ M, col, sign, marker, mini, add }) {
    const plank = toonMat({ map: plankTexture() }); plank.map.repeat.set(3, 2);
    const cols = [['#e8413a', '#fff4e0'], ['#2f7fd8', '#ffffff'], ['#2fa84f', '#fff4e0']];
    cols.forEach(([a, b], i) => {
      const st = new THREE.Group(); st.position.set(-2.2 + i * 2.2, 0, -0.6);
      box(1.9, 0.8, 0.9, plank, 0, 0.4, 0, st);
      for (const px of [-0.9, 0.9]) for (const pz of [-0.4, 0.4]) box(0.1, 1.9, 0.1, '#6b3b1c', px, 0.95, pz, st);
      const awn = stripeTexture(a, b); awn.repeat.set(2, 1);
      box(2.1, 0.12, 1.3, toonMat({ map: awn }), 0, 1.95, 0.1, st).rotation.x = 0.18;
      // 가판대마다 과일 세 종류, 칸마다 세 개씩 소복이 (수박은 크게 하나)
      const kinds = [['redApple', 'peach', 'watermelon'], ['grape', 'banana', 'orange'], ['apple', 'mango', 'orange']][i];
      // 혼자 서 있기 어려운 과일은 옆으로 넘어진 듯 눕힘 (포도는 좌우 번갈아, 망고는 원래 기운 쪽으로)
      const lie = (kind, n) => (kind === 'grape' ? (n % 2 ? -1.45 : 1.45) : kind === 'mango' ? -1.2 : 0);
      kinds.forEach((kind, k) => {
        const spots = kind === 'watermelon' ? [[0, 0, 0.78]] : [[-0.13, -0.14, 0.64], [0.13, -0.14, 0.64], [0, 0.13, 0.64]];
        spots.forEach(([x, z, sc], n) => {
          const f = placeFruitModel(kind, sc, lie(kind, n));
          f.position.set(-0.6 + k * 0.6 + x, 0.8, z); f.rotation.y = (k * 2 + n) * 1.3 - 0.4;
          st.add(f);
        });
      });
      add(st);
    });
    col(-3.3, 3.3, -1.1, -0.1);
    const ss = new THREE.Mesh(rbox(3.4, 0.6, 0.08), toonMat({ map: signTexture('경동시장', { w: 128, h: 28, size: 15, bg: '#ffd23f' }) }));
    ss.position.set(0, 2.55, 0.2); add(ss);
    marker(0, 3.2, 0.3);
    mini('fruit', '과일 받기 시작', 0, 1.0, 0, 2.2, 1.9);
    sign('경동시장', '경동시장 (동대문구)', ['과일, 채소, 약재가 가득한 경동시장이에요.\n노란 마름모 앞에서 과일 받기를 할 수 있어요!'], 3.0, 1.4);
  },
  // ── 중랑구: 중랑 장미공원 ── 대칭 정원 (분수 · 돌길 · 장미 화단 · 벤치 · 서쪽 장미 아치 입구) · roseGarden.js
  rosepark(ctx) {
    buildRoseGarden(ctx);
    buildRoseTunnel(ctx.world, ctx.map.roseTunnel); // 중랑천 동쪽 동부간선도로를 따라 + 서쪽 출입구로 T자 (roseTunnelPlan.js)
    ctx.sign('중랑장미공원', '중랑장미공원 (중랑구)', ['중랑천 따라 장미 터널이 5km나 이어지는 중랑장미공원이에요.\n5월이면 장미 축제가 열려요.', '가운데 분수에서 사방으로 돌길이 뻗어 있어요.\n벤치에 앉아 장미 향기를 맡아 보세요!'], -9, 0);
  },
  // 서울창포원: 부지 + 남서쪽 빈 잔디까지 정원 (changpowonGarden.js 칸 · changpowonScene.js 모양) · 큰 연못과 나무 아치 다리 · 보라 창포꽃
  changpowon(ctx) {
    buildChangpowonGarden(ctx);
    ctx.sign('창포원', '서울창포원 (도봉구)', ['보랏빛 붓꽃(창포)이 가득한 서울창포원이에요.\n도봉산이 바로 뒤에 있어요.'], 1.4, 2.4);
  },
  // ── 노원구: 화랑대 철도공원 ──
  hwarangdae({ M, col, sign }) {
    for (let i = 0; i < 14; i++) M.box(0.12, 0.05, 1.0, '#6b4a2a', -3.3 + i * 0.5, 0.03, 0);
    for (const s of [-0.3, 0.3]) M.box(7, 0.06, 0.06, '#8d9299', 0, 0.08, s);
    // 증기기관차
    M.geom(new THREE.CylinderGeometry(0.42, 0.42, 1.8, 10).toNonIndexed(), '#2b2f36', -1.8, 0.8, 0, 0, 1, 1, 1, 0, Math.PI / 2);
    M.box(0.9, 1.3, 0.9, '#2b2f36', -0.6, 0.95, 0); M.box(1.0, 0.1, 1.0, '#1f2228', -0.6, 1.65, 0);
    M.cyl(0.12, 0.15, 0.5, '#1f2228', -2.4, 1.35, 0, 6);
    M.box(0.06, 0.15, 0.9, '#e8413a', -2.75, 0.4, 0);
    for (const x of [-2.4, -1.8, -1.2, -0.6]) for (const s of [-0.45, 0.45]) M.geom(new THREE.CylinderGeometry(0.25, 0.25, 0.08, 8).toNonIndexed(), '#c0443a', x, 0.3, s, 0, 1, 1, 1, Math.PI / 2);
    // 객차
    M.box(2.2, 0.9, 0.86, '#2f7a44', 1.0, 0.75, 0); M.box(2.3, 0.1, 0.96, '#d8d4cc', 1.0, 1.25, 0);
    for (let i = 0; i < 4; i++) M.box(0.3, 0.25, 0.02, '#cfe8f4', 0.3 + i * 0.48, 0.9, 0.44);
    // 옛 화랑대역
    M.box(1.6, 0.9, 1.0, '#efe6d4', 2.5, 0.45, -1.2); M.hanokRoof(2.0, 1.4, 0.5, '#5a4a3a', 2.5, 0.9, -1.2);
    col(-2.8, 2.2, -0.5, 0.5); col(1.7, 3.3, -1.75, -0.65);
    sign('화랑대 철도공원', '화랑대 철도공원 (노원구)', ['서울에 마지막까지 남아 있던 간이역, 화랑대역이에요.\n옛 증기기관차가 쉬고 있어요.'], -3, 1.4);
  },
  eunpyeong_hanok({ M, col, sign }) {
    for (const [x, z, ry] of [[-2.4, -1.4, 0], [0.4, -1.6, 0], [2.6, -0.6, Math.PI / 2], [-2.6, 1.3, 0]]) {
      hanokHouse(M, x, z, ry);
      if (ry) col(x - 0.85, x + 0.85, z - 1.25, z + 1.25); else col(x - 1.25, x + 1.25, z - 0.85, z + 0.85);
    }
    M.box(4, 0.5, 0.2, '#d8c7a4', 0.5, 0.25, 2.6); M.box(4.1, 0.08, 0.3, GIWA, 0.5, 0.52, 2.6);
    col(-1.5, 2.5, 2.45, 2.75);
    sign('은평한옥마을', '은평한옥마을 (은평구)', ['북한산을 병풍처럼 두른 은평한옥마을이에요.\n새로 지은 한옥들이 모여 있어요.'], -1, 2.6);
  },
  // ── 서울역 (옛 독립문 자리에서 서쪽 빈 땅까지 넓힘 · 16×11칸) ── 남쪽(+z)이 역 앞 광장 · 북쪽은 선로와 KTX
  //  서쪽: 옛 서울역사(문화역서울 284) — 붉은 벽돌 · 흰 화강석 띠 · 가운데 초록 돔 · 아치 입구 셋 · 시계
  //  동쪽: 새 유리 역사 — 유리 벽 + 둥근 유리 지붕 · '서울역' 간판 · 뒤쪽 승강장에 KTX
  seoulstation({ M, col, sign, tree, add, world, l, s }) {
    const BRICK = '#a8483a', TRIM = '#ece4d3', DOME = '#5f9e8a', SLATE = '#56636a', GLASS = '#7fb0c8', PANE = '#a8dcf2', DARK = '#3a2a22';
    const HW = l.hw / s, HD = l.hd / s; // 부지 반폭·반깊이 (모델 단위)
    M.box(HW * 2, 0.03, HD * 2, '#ddd5c6', 0, 0.015, 0); // 광장 바닥
    for (let x = -4; x <= 4; x += 2) M.box(0.03, 0.032, 1.9, '#cdc4b3', x, 0.016, 2.7); // 앞 광장 줄눈
    // 옛 역사: 원점 (ox, oz) 기준으로 k 배 키워 그림 · 흰 기단 위 붉은 벽돌 몸통 (가운데 칸이 앞으로 조금 나오고 더 높음)
    const k = 1.4, ox = -2.9, oz = 0.55;
    const Q = {
      box: (w, h, d, c, x, y, z) => M.box(w * k, h * k, d * k, c, ox + x * k, y * k, oz + z * k),
      cyl: (rt, rb, h, c, x, y, z, seg) => M.cyl(rt * k, rb * k, h * k, c, ox + x * k, y * k, oz + z * k, seg),
      sphere: (r, c, x, y, z, sy = 1) => M.sphere(r * k, c, ox + x * k, y * k, oz + z * k, 1, sy, 1),
      geom: (g, c, x, y, z, sx = 1, sy = 1, sz = 1) => M.geom(g, c, ox + x * k, y * k, oz + z * k, 0, sx * k, sy * k, sz * k),
    };
    const fz = 0.66; // 날개 앞면 (가운데 칸은 0.1 더 앞)
    Q.box(2.9, 0.2, 1.4, TRIM, 0, 0.1, 0);
    Q.box(2.8, 1.1, 1.3, BRICK, 0, 0.75, 0);
    Q.box(1.0, 1.35, 1.5, BRICK, 0, 0.875, 0);
    for (const y of [0.75, 1.3]) Q.box(2.86, 0.06, 1.36, TRIM, 0, y, 0); // 층 띠 · 처마 띠
    Q.box(1.06, 0.08, 1.56, TRIM, 0, 1.55, 0);
    for (const x of [-1.37, -0.48, 0.48, 1.37]) Q.box(0.08, 1.1, 0.04, TRIM, x, 0.75, fz + (Math.abs(x) < 0.6 ? 0.1 : 0)); // 모서리 돌
    const hip = new THREE.CylinderGeometry(0.45, 0.7071, 1, 4).rotateY(Math.PI / 4); // 날개 지붕 (낮은 네모뿔 · 슬레이트)
    for (const x of [-0.95, 0.95]) Q.geom(hip, SLATE, x, 1.47, 0, 0.95, 0.3, 1.4);
    // 가운데 초록 돔: 벽돌 드럼 + 흰 테 + 돔 + 꼭대기 작은 탑
    Q.cyl(0.38, 0.38, 0.22, BRICK, 0, 1.7, 0, 20); Q.cyl(0.41, 0.41, 0.05, TRIM, 0, 1.82, 0, 20);
    Q.sphere(0.4, DOME, 0, 1.84, 0, 0.85);
    Q.cyl(0.08, 0.09, 0.16, TRIM, 0, 2.24, 0, 8); Q.sphere(0.1, DOME, 0, 2.33, 0, 0.8);
    Q.cyl(0.008, 0.025, 0.24, DOME, 0, 2.52, 0, 6);
    for (const sx of [-1, 1]) Q.cyl(0, 0.1, 0.28, DOME, sx * 0.42, 1.73, fz + 0.04, 4); // 가운데 칸 앞 모서리 작은 뾰족 지붕
    // 정면: 아치 입구 셋 + 큰 아치 창 + 시계
    const tubeZ = (r, h) => new THREE.CylinderGeometry(r, r, h, 16).rotateX(Math.PI / 2);
    for (const x of [-0.3, 0, 0.3]) {
      Q.box(0.3, 0.5, 0.03, TRIM, x, 0.45, fz + 0.1);
      Q.box(0.2, 0.36, 0.04, DARK, x, 0.38, fz + 0.12);
      Q.geom(tubeZ(0.1, 0.04), DARK, x, 0.56, fz + 0.12);
    }
    Q.box(0.5, 0.36, 0.04, PANE, 0, 1.02, fz + 0.12);
    Q.geom(tubeZ(0.13, 0.03), '#fbf8f0', 0, 1.4, fz + 0.12);
    Q.box(0.015, 0.09, 0.02, DARK, 0, 1.43, fz + 0.14); Q.box(0.07, 0.015, 0.02, DARK, 0.03, 1.4, fz + 0.14);
    // 날개 창: 두 층 · 창 위 흰 아치 머리
    for (const x of [-1.15, -0.75, 0.75, 1.15]) for (const y of [0.48, 1.03]) {
      Q.box(0.25, 0.3, 0.04, PANE, x, y, fz + 0.01);
      Q.box(0.31, 0.05, 0.05, TRIM, x, y + 0.18, fz + 0.01);
    }
    col(ox - 1.48 * k, ox + 1.48 * k, oz - 0.75 * k, oz + (fz + 0.16) * k);
    // 새 유리 역사 (동쪽): 유리 몸통 + 둥근 유리 지붕 + 간판 + 가운데 출입문
    const gx = 2.7, gz = -0.45, gw = 4.8, gd = 2.7, gh = 2.0, gf = gz + gd / 2;
    M.box(gw, gh, gd, GLASS, gx, gh / 2, gz);
    for (let i = -3; i <= 3; i++) for (const y of [0.5, 1.15]) if (i || y > 1) M.box(0.5, 0.55, 0.04, PANE, gx + i * 0.64, y, gf + 0.01);
    M.box(0.9, 0.62, 0.05, '#2c3e58', gx, 0.31, gf + 0.02); M.box(0.04, 0.62, 0.06, '#d9dee2', gx, 0.31, gf + 0.03); // 출입문
    M.box(gw + 0.04, 0.08, gd + 0.04, '#d9dee2', gx, gh, gz);
    const vault = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2); // 축이 x 인 반원통 (윗반쪽)
    M.geom(vault, '#9cc9de', gx, gh, gz, 0, gw + 0.1, 0.6, gd / 2 + 0.08);
    for (let x = -2; x <= 2; x += 0.8) M.geom(vault, '#e8edf0', gx + x, gh, gz, 0, 0.05, 0.61, gd / 2 + 0.1); // 지붕 갈비뼈
    const board = add(new THREE.Mesh(rbox(1.7, 0.36, 0.06), toonMat({ map: signTexture('서울역', { w: 96, h: 20, size: 15, bg: '#1f3d6b', fg: '#ffffff' }) })));
    board.position.set(gx, 1.72, gf + 0.06);
    col(gx - gw / 2, gx + gw / 2, gz - gd / 2, gf + 0.06);
    // 북쪽: 선로 둘 + 가운데 승강장(지붕) + KTX
    const r1 = -HD + 0.45, r2 = -HD + 1.35, pz = (r1 + r2) / 2;
    for (const rz of [r1, r2]) {
      M.box(HW * 2, 0.04, 0.5, '#8d8478', 0, 0.04, rz);
      for (let x = -HW + 0.2; x < HW; x += 0.35) M.box(0.08, 0.03, 0.46, '#6b4a2a', x, 0.07, rz);
      for (const e of [-0.13, 0.13]) M.box(HW * 2, 0.04, 0.035, '#9aa0a6', 0, 0.1, rz + e);
    }
    M.box(HW * 2 - 0.6, 0.14, 0.34, '#cfc8bc', 0, 0.07, pz); M.box(HW * 2 - 0.6, 0.02, 0.05, '#ffd23f', 0, 0.15, pz + 0.14);
    for (let x = -HW + 0.8; x < HW - 0.5; x += 1.6) M.box(0.05, 0.75, 0.05, '#7d858c', x, 0.52, pz);
    M.box(HW * 2 - 0.4, 0.04, 0.8, '#e6ebee', 0, 0.92, pz);
    const tx = -2.6, cars = 4; // KTX: 서쪽 끝이 뾰족한 앞코
    for (let i = 0; i < cars; i++) {
      const x = tx + i * 1.75;
      M.box(1.68, 0.46, 0.42, '#f4f5f6', x, 0.36, r1); M.box(1.69, 0.06, 0.43, '#1f3d6b', x, 0.27, r1);
      M.box(1.4, 0.11, 0.43, '#2c3e58', x, 0.47, r1); M.box(1.69, 0.03, 0.43, '#6fa8dc', x, 0.39, r1);
    }
    M.sphere(0.23, '#f4f5f6', tx - 0.84, 0.35, r1, 2.6, 1, 0.92); M.sphere(0.12, '#2c3e58', tx - 1.0, 0.44, r1, 1.6, 0.7, 1.4); // 앞코 · 운전석 창
    col(tx - 1.45, tx + (cars - 1) * 1.75 + 0.85, r1 - 0.22, r1 + 0.22);
    // 앞 광장: 가로등 넷 (밤 불빛) · 나무 · 화단 · 벤치
    for (const x of [-4.6, -1.6, 1.6, 4.6]) {
      M.cyl(0.035, 0.05, 1.3, '#3b3f45', x, 0.65, 3.2, 6); M.sphere(0.1, '#fff2c4', x, 1.35, 3.2);
      world.glowSpots?.push([l.x + x * s, 1.35 * s, l.z + 3.2 * s, 1.5, '#ffb867', [l.x + x * s, l.z + 3.2 * s]]);
    }
    for (const x of [-4.9, -0.5, 0.5, 4.9]) tree(x, 2.5);
    for (const x of [-3.8, -2.0]) { M.box(1.1, 0.22, 0.4, '#9a8b78', x, 0.11, 2.15); for (let i = 0; i < 5; i++) M.sphere(0.08, ['#ff7aa8', '#ffd23f', '#b07cff', '#ff8a5c', '#ffffff'][i], x - 0.4 + i * 0.2, 0.26, 2.15); }
    for (const x of [2.0, 3.4]) { M.box(0.9, 0.08, 0.3, '#a0703a', x, 0.3, 2.3); for (const e of [-0.35, 0.35]) M.box(0.08, 0.28, 0.26, '#6b4a2a', x + e, 0.14, 2.3); col(x - 0.48, x + 0.48, 2.13, 2.47); }
    sign('서울역', '서울역 (중구)', ['기차가 전국으로 출발하는 서울역이에요.\nKTX를 타면 부산까지 두 시간 반!', '붉은 벽돌에 초록 돔을 얹은 옛 역사는 1925년에 지어졌고,\n지금은 문화역서울 284라는 전시장이에요.', '동쪽 유리 건물이 지금 기차를 타는 새 역사,\n뒤쪽 승강장에는 KTX가 서 있어요.'], 0, HD);
  },
  // ── 마포구: 서울월드컵경기장 ──
  worldcup({ M, col, sign, marker, mini }) {
    buildWorldcupStadium({ M, col });
    // 미니게임: 3:3 축구 (경기장 한가운데)
    marker(0, 2.3, 0);
    mini('soccer', '3:3 축구 시작', 0, 0.2, 0, 1.4, 2.0);
    sign('월드컵경기장', '서울월드컵경기장 (마포구)', ['2002 한일 월드컵 개막식이 열린 서울월드컵경기장이에요.\n지붕은 전통 방패연 모양을 닮았대요.', '근처엔 하늘공원, 조금 동쪽엔 홍대 앞 거리가 있어요.'], 1.6, 4.3);
  },
  // ── 강서구: 김포공항 ──
  gimpo({ M, col, sign, add, world, l, marker, mini }) {
    M.box(13, 0.02, 0.12, '#ffffff', 0, 0.02, 0.8);
    for (let i = 0; i < 12; i++) M.box(0.6, 0.02, 0.1, '#ffffff', -6 + i * 1.1, 0.02, 0.2);
    M.box(4.2, 1.2, 1.4, '#e3e6ea', -2.0, 0.6, -2.4); M.box(4.4, 0.15, 1.6, '#9fb3c6', -2.0, 1.25, -2.4);
    for (let i = 0; i < 8; i++) M.box(0.35, 0.6, 0.02, '#6fa8d6', -3.8 + i * 0.5, 0.65, -1.69);
    M.cyl(0.25, 0.3, 3.2, '#e3e6ea', 3.5, 1.6, -2.6, 8); M.cyl(0.6, 0.45, 0.6, '#6fa8d6', 3.5, 3.4, -2.6, 8); M.cyl(0.65, 0.65, 0.12, '#cfd4da', 3.5, 3.75, -2.6, 8);
    col(-4.2, 0.2, -3.2, -1.6); col(3.2, 3.8, -2.9, -2.3);
    // 세워진 비행기
    const plane = makePlane('#ffffff', '#2f6fd8');
    plane.position.set(2.0, 0, 0.5); plane.rotation.y = -Math.PI / 2; add(plane);
    col(0.3, 3.7, -0.6, 1.6);
    // 하늘을 도는 비행기
    const fly = makePlane('#ffffff', '#e8413a');
    fly.scale.setScalar(1.3);
    world.scene.add(fly); world.flyPlane = fly;
    // 비행기 조종 미니게임 입구 (세워진 비행기 앞)
    marker(2.0, 2.6, 2.3);
    mini('flight', 'DS1017 비행기 조종하기 (김포 → 제주)', 2.0, 2.4, 2.0, 3.0, 1.6);
    sign('김포공항', '김포국제공항 (강서구)', ['서울의 하늘길, 김포공항이에요.\n하늘을 올려다보면 비행기가 서울 위를 돌고 있어요!', '강서구엔 마곡의 서울식물원도 있어요.', '세워진 비행기 앞에서 직접 조종해 제주까지 날아가 볼 수 있어요!'], l.hw - 0.2, 1.6);
  },
  // ── 성동구: 성수동 카페거리 (스트리트 스냅) ──
  seongsu({ M, col, sign, marker, mini, add }) {
    // 빨간 벽돌 공장을 고친 카페·팝업 가게 — 편집샵(shops.js)과 같은 벽돌·검은 철골·크림 간판 (shopFront.js SEONGSU)
    const S = SEONGSU;
    for (const [x, w, h, name] of [[-1.8, 1.65, 2.1, '카페'], [0, 1.65, 2.1, 'POP-UP'], [1.8, 1.65, 2.1, '편집숍']]) { // 세 건물 같은 크기
      M.box(w, h, 1.4, S.brick, x, h / 2, -1.0);
      M.box(w + 0.04, 0.4, 1.44, S.brickDk, x, 0.2, -1.0); // 아래 벽판
      brickCourses(M, { x, z: -1.0, w, d: 1.4, y0: 0.4, y1: h });
      M.box(w + 0.1, 0.1, 1.5, S.steel, x, h + 0.05, -1.0); // 옥상 철골 테
      M.box(w * 0.7 + 0.1, 0.9, 0.05, S.steel, x, 0.7, -0.3); // 철골 창틀
      M.pane(w * 0.7, 0.8, 0.04, S.glass, x, 0.7, -0.27);
      M.box(w * 0.7 + 0.1, 0.05, 0.3, S.steel, x, 1.2, -0.17); // 창 위 철판 차양
      const sw = Math.min(1.4, w - 0.1);
      M.box(sw + 0.08, 0.38, 0.04, S.steel, x, h - 0.35, -0.29);
      const sg = new THREE.Mesh(rbox(sw, 0.3, 0.05), toonMat({ map: signTexture(name, { w: 64, h: 14, size: 10, bg: S.cream, fg: S.brick }) }));
      sg.position.set(x, h - 0.35, -0.25); add(sg);
    }
    col(-2.9, 2.9, -1.75, -0.3);
    // 길가 포토존 액자
    M.box(0.1, 1.3, 0.1, S.steel, -0.55, 0.65, 0.7); M.box(0.1, 1.3, 0.1, S.steel, 0.55, 0.65, 0.7); M.box(1.2, 0.1, 0.1, S.steel, 0, 1.3, 0.7);
    marker(0, 2.1, 0.9);
    mini('fashion', '성수동 스트리트 스냅', 0, 1.1, 0, 1.7, 1.5);
    sign('성수동', '성수동 (성동구)', ['낡은 공장과 창고가 카페·팝업스토어로 바뀐 성수동이에요.\n멋쟁이들이 가득해요!', '오늘의 옷차림을 한 사람을 찾아 사진을 찍어 볼까요?'], 2.5, 1.2);
  },
  mokdong({ M, col, sign, add }) {
    mokdongApts({ M, add }); // 베란다·창·옥상·동 번호 + 놀이터 (landmarkDetails.js)
    col(-2.5, 2.5, -1.0, 0.2);
    sign('목동 아파트 단지', '목동 (양천구)', ['반듯반듯한 아파트 단지가 끝없이 이어지는 목동이에요.\n안양천 산책로가 바로 옆이에요.'], 0, 1.4);
  },
  gocheok({ M, col, sign, marker, mini, add }) {
    buildGocheokDome({ M, col });
    for (const [text, w, h, y, color] of [
      ['GOCHEOK', 1.1, 0.17, 2.27, '#596d7b'],
      ['SKY DOME', 2.1, 0.32, 1.98, '#a99b69'],
      ['고척스카이돔', 1.1, 0.17, 1.68, '#566d7e'],
    ]) {
      const name = new THREE.Mesh(rbox(w, h, 0.025), toonMat({ map: signTexture(text, { w: 384, h: 48, size: 37, bg: '#bac4ca', fg: color }) }));
      name.position.set(0, y, 2.47); add(name);
    }
    for (const x of [-1.34, 1.34]) {
      const banner = new THREE.Mesh(rbox(0.38, 0.48, 0.035), toonMat({ map: signTexture('HEROES', { w: 128, h: 96, size: 25, bg: '#73334a', fg: '#fff4e4' }) }));
      banner.position.set(x, 0.84, 2.44); add(banner);
    }
    const sculpture = createBaseball(0.37);
    sculpture.position.set(-2.35, 0.8, 2.5); add(sculpture);
    // 미니게임: 캐치볼 (돔 입구 앞)
    marker(-0.5, 2.4, 3.7);
    mini('catchball', '고척돔 수비왕', -0.5, 3.7, -0.6, 3.8, 1.6); // 돔 앞 길이 좁아서 돌아올 자리도 문 앞
    sign('고척스카이돔', '고척스카이돔 (구로구)', ['우리나라 첫 돔 야구장, 고척스카이돔이에요.\n구로구엔 구로디지털단지도 있어요.'], 1.4, 3.4);
  },
  gasan({ M, col, sign, marker, mini, add }) {
    const towers = [[-1.1, -1.0, 1.4, 9, '#7fa9cf'], [1.0, -0.9, 1.3, 7, '#7cbcb4'], [-0.2, 1.0, 1.2, 5.5, '#a3b6ca']];
    gasanTowers({ M, add }, towers); // 유리 커튼월 탑 셋 · G밸리 글씨 (landmarkDetails.js)
    for (const [x, z, w] of towers) col(x - w / 2, x + w / 2, z - w / 2, z + w / 2);
    M.box(0.8, 0.7, 0.6, '#8d9299', 1.45, 0.35, 0.6); M.box(0.5, 0.3, 0.05, '#ffe14f', 1.45, 0.55, 0.91); // 로봇 공장 입구
    col(1.05, 1.85, 0.3, 0.9);
    marker(1.45, 2.0, 1.1);
    mini('factory', '가산 로봇 공장', 1.45, 1.25, 1.45, 2.9, 1.3);
    sign('가산디지털단지', 'G밸리 가산디지털단지 (금천구)', ['옛 구로공단이 IT 회사들이 모인\n가산디지털단지로 바뀌었어요.'], 1.4, 2.2);
  },
  // ── 영등포구: 국회의사당 · 63빌딩 ──
  assembly({ M, col, sign, add }) {
    assemblyHall({ M, add }); // 계단 · 열주 · 청동 돔 · 태극기 (landmarkDetails.js)
    col(-2.6, 2.6, -1.9, 2.0);
    sign('국회의사당', '국회의사당 (영등포구)', ['초록 돔 지붕의 국회의사당이에요.\n여의도는 한강 한가운데 있는 섬이에요.', '봄이면 윤중로에 벚꽃이 가득!'], 1.8, 2.4);
  },
  b63({ M, col, sign, marker, mini }) {
    b63Building({ M }); // 금빛 사다리꼴 한 덩어리 · 층 띠 · 계단식 꼭대기 (landmarkDetails.js)
    col(-1.35, 1.35, -0.85, 0.85);
    marker(0.6, 2.2, 1.35);
    mini('stairs', '63빌딩 무한의 계단 (63층까지!)', 0.6, 1.35, 0.6, 2.4, 1.2);
    sign('63빌딩', '63빌딩 (영등포구)', ['금빛으로 반짝이는 63빌딩!\n한때 아시아에서 가장 높은 빌딩이었어요.'], -2.0, 1.2);
  },
  noryangjin: SHOP_BUILDERS.noryangjin,
  // ── 서초구: 예술의전당 (갓 모양 오페라하우스) ──
  artscenter({ M, col, sign, marker, mini }) {
    M.box(6.4, 0.8, 4.2, '#e7e1d5', 0, 0.4, 0.3);
    M.cyl(1.7, 1.9, 1.6, '#f0ebe1', 0, 1.6, 0.3, 16);
    M.cyl(3.0, 3.0, 0.12, '#3a3e45', 0, 2.45, 0.3, 20);
    M.cyl(1.05, 1.15, 1.3, '#3a3e45', 0, 3.1, 0.3, 16);
    M.cyl(1.07, 1.07, 0.1, '#7a2a2a', 0, 2.6, 0.3, 16);
    M.cyl(0.25, 0.32, 0.3, '#3a3e45', 0, 3.9, 0.3, 12); // 갓 꼭지
    for (let i = 0; i < 10; i++) M.box(0.4, 0.5, 0.02, '#8fb9d6', -2.6 + i * 0.58, 0.45, -1.81);
    // 양 옆 공연장 (왼쪽 음악당 · 오른쪽 미술관): 기단 위 낮은 상자 + 둥근 지붕 + 띠창
    for (const sx of [-1, 1]) {
      M.box(1.3, 0.85, 2.4, '#efe9dd', sx * 2.45, 1.22, 0.55); M.sphere(0.66, '#d9d2c4', sx * 2.45, 1.64, 0.55, 1, 0.45, 1.85);
      for (let z = -0.4; z <= 1.5; z += 0.45) M.box(0.02, 0.3, 0.28, '#8fb9d6', sx * 3.11, 1.2, z);
    }
    // 앞 기둥줄 · 넓은 계단
    for (let i = 0; i < 9; i++) M.cyl(0.07, 0.08, 0.75, '#f7f3ea', -2.6 + i * 0.65, 0.38, -1.92, 8);
    for (let i = 0; i < 3; i++) M.box(3.6 - i * 0.4, 0.12, 0.25, i % 2 ? '#d9d2c4' : '#e7e1d5', 0, 0.06 + i * 0.12, -2.45 + i * 0.22);
    // 음악분수 (앞마당 오른쪽)
    M.cyl(0.55, 0.6, 0.18, '#d9d2c4', 2.45, 0.09, -2.15, 18); M.cyl(0.48, 0.48, 0.19, '#7fd6ff', 2.45, 0.1, -2.15, 18);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; M.cyl(0.02, 0.04, 0.35 + (i % 2) * 0.2, '#e3f6ff', 2.45 + Math.cos(a) * 0.25, 0.3, -2.15 + Math.sin(a) * 0.25, 5); }
    col(-3.2, 3.2, -1.8, 2.4); col(1.85, 3.05, -2.7, -1.6);
    marker(-1.5, 2.2, -2.3);
    mini('conductor', '예술의전당 지휘자 체험', -1.5, -2.25, -1.5, -3.3, 1.4);
    sign('예술의전당', '예술의전당 (서초구)', ['선비의 갓을 닮은 지붕, 예술의전당 오페라하우스예요.\n뒤로는 우면산이 있어요.'], 2.0, -2.5, Math.PI);
  },
  coex({ M, col, sign, add }) {
    coexComplex({ M, add }); // 코엑스몰·전시장 · 무역센터·아셈타워 · 인터컨티넨탈 · 말춤 조형물 (landmarkDetails.js)
    col(-3.7, 1.5, -0.8, 2.7); col(2.0, 3.4, -2.3, -0.9); col(2.15, 3.35, 1.1, 2.3); col(-3.95, -2.65, -2.65, -1.75); col(-0.85, -0.35, -2.65, -2.15);
    sign('코엑스', '코엑스 · 무역센터 (강남구)', ['큰 전시장과 별마당 도서관이 있는 코엑스예요.\n옆의 높은 빌딩은 무역센터!', '바로 북쪽엔 천 년 넘은 절, 봉은사가 있어요.'], 0, -3.0, Math.PI);
  },
  //  봉은사 (부지 10×8칸 · 배율 1.5 → 모델 ±3.33 × ±2.67 · 남쪽이 코엑스 쪽 일주문): 낮은 돌담 · 일주문 → 연등 걸린 마당 → 돌 기단 위 대웅전
  //   동쪽 미륵대불(높은 돌 입상) · 서쪽 3층 석탑 · 남동쪽 범종각 · 소나무
  bongeunsa({ M, col, colC, sign, tree, l }) {
    const W = l.hw / (l.scale || 1), H = l.hd / (l.scale || 1);
    // 돌담 (남쪽 가운데 일주문 자리는 비움)
    for (const [x0, z0, x1, z1] of [[-W + 0.1, -H + 0.1, W - 0.1, -H + 0.1], [-W + 0.1, -H + 0.1, -W + 0.1, H - 0.1], [W - 0.1, -H + 0.1, W - 0.1, H - 0.1], [-W + 0.1, H - 0.1, -0.7, H - 0.1], [0.7, H - 0.1, W - 0.1, H - 0.1]]) {
      const L = Math.hypot(x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, ry = Math.atan2(x1 - x0, z1 - z0);
      M.box(0.18, 0.42, L, STONE2, cx, 0.21, cz, ry); M.box(0.3, 0.1, L + 0.1, GIWA, cx, 0.47, cz, ry); // 기와를 얹은 담
      col(Math.min(x0, x1) - 0.1, Math.max(x0, x1) + 0.1, Math.min(z0, z1) - 0.1, Math.max(z0, z1) + 0.1);
    }
    // 일주문 (기둥 두 줄 · 단청 · 겹지붕 · 현판)
    for (const sx of [-0.55, 0.55]) M.box(0.14, 0.95, 0.14, RED, sx, 0.47, H - 0.1);
    M.box(1.3, 0.14, 0.24, DAN, 0, 0.98, H - 0.1); M.box(0.6, 0.18, 0.04, '#2f2a24', 0, 0.84, H - 0.22);
    M.hanokRoof(1.7, 0.7, 0.45, GIWA, 0, 1.05, H - 0.1);
    col(-0.62, -0.48, H - 0.17, H - 0.03); col(0.48, 0.62, H - 0.17, H - 0.03);
    // 대웅전: 두 단 돌 기단 + 계단 + 큰 법당
    M.box(3.0, 0.16, 1.9, STONE, -0.3, 0.08, -1.25); M.box(2.8, 0.14, 1.7, STONE2, -0.3, 0.23, -1.25);
    for (let i = 0; i < 3; i++) M.box(0.8, 0.1, 0.18, STONE, -0.3, 0.05 + i * 0.1, -0.32 + i * -0.0 + (2 - i) * 0.12);
    pavilion(M, 2.4, 1.3, 1.0, -0.3, -1.3, 0.3, 0.75);
    M.box(0.7, 0.2, 0.04, '#2f2a24', -0.3, 1.18, -0.63); // 현판
    col(-1.8, 1.2, -2.2, -0.4);
    // 미륵대불 (동쪽 · 높은 돌 입상): 연꽃 받침 + 몸 + 두 손 + 머리 + 육계
    const bx = 2.3, bz = -1.1, SK = '#d9d3c6', SD = '#c3bcae';
    M.cyl(0.55, 0.6, 0.3, STONE2, bx, 0.15, bz, 12); M.cyl(0.5, 0.42, 0.22, '#e8c9c9', bx, 0.41, bz, 12); // 받침 · 연꽃
    M.cyl(0.3, 0.42, 2.0, SK, bx, 1.52, bz, 12); M.cyl(0.36, 0.3, 0.5, SD, bx, 2.7, bz, 12);   // 법의 · 어깨
    for (const s of [-1, 1]) M.box(0.12, 0.6, 0.14, SK, bx + s * 0.3, 2.05, bz + 0.25, 0, -0.5, 0); // 두 손
    M.sphere(0.32, SK, bx, 3.15, bz, 1, 1.1, 1); M.sphere(0.14, SD, bx, 3.5, bz); // 머리 · 육계
    for (const s of [-1, 1]) M.box(0.06, 0.26, 0.08, SK, bx + s * 0.3, 3.1, bz); // 귀
    colC(bx, bz, 0.62);
    // 3층 석탑 (서쪽)
    const px = -2.5, pz = 0.5;
    M.box(0.8, 0.25, 0.8, STONE2, px, 0.12, pz);
    for (let i = 0; i < 3; i++) { const s = 0.5 - i * 0.08, y = 0.25 + i * 0.5; M.box(s, 0.34, s, '#bdb6a8', px, y + 0.17, pz); M.box(s + 0.24, 0.07, s + 0.24, '#a39d90', px, y + 0.38, pz); }
    M.cyl(0.04, 0.06, 0.4, '#8d867a', px, 1.95, pz, 6);
    colC(px, pz, 0.45);
    // 범종각 (남동쪽): 기둥만 있는 정자 + 큰 범종
    pavilion(M, 1.0, 1.0, 0.9, 2.2, 1.4, 0.1, 0.5, false);
    M.cyl(0.24, 0.3, 0.55, '#6f5a3a', 2.2, 0.65, 1.4, 14); M.sphere(0.12, '#6f5a3a', 2.2, 0.95, 1.4);
    col(1.65, 2.75, 0.85, 1.95);
    // 연등: 마당 위 줄 세 가닥 (빨강·노랑·분홍·초록·파랑 등) + 기둥
    const LANT = ['#e8413a', '#ffd23f', '#ff8fb1', '#5fae3e', '#3fb8e8'];
    for (const z of [0.2, 0.9, 1.6]) {
      for (const x of [-1.9, 1.3]) M.box(0.06, 1.5, 0.06, '#6b3b1c', x, 0.75, z);
      M.box(3.2, 0.02, 0.02, '#6b3b1c', -0.3, 1.45, z);
      for (let i = 0; i < 9; i++) { const x = -1.75 + i * 0.37; M.sphere(0.11, LANT[(i + Math.round(z * 3)) % 5], x, 1.3 - Math.sin((i / 8) * Math.PI) * 0.12, z, 1, 1.15, 1); }
    }
    // 소나무
    for (const [x, z] of [[-2.8, -2.0], [-2.7, 1.8], [2.9, 0.3], [-1.6, 2.1], [1.1, 2.1]]) tree(x, z, 'pine', 0.7);
    sign('봉은사', '봉은사 (강남구)', ['빌딩 숲 한가운데 있는 천년 고찰 봉은사예요.\n동쪽엔 커다란 미륵대불이 서 있어요.', '봄이면 마당 가득 연등이 걸려요.\n남쪽 일주문 건너편이 코엑스예요.'], 0, H + 0.3);
  },
  gangnamstn({ M, col, sign, world, l, marker, mini, add }) {
    gangnamTower({ M, add }); // 유리 커튼월 · 계단식 꼭대기 · 헬기장 (landmarkDetails.js)
    col(-1.1, 1.1, -1.3, 0.9);
    // 대형 전광판
    const c = document.createElement('canvas'); c.width = 32; c.height = 20;
    const tex = new THREE.CanvasTexture(c); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(rbox(1.9, 1.2, 0.06), basic({ map: tex }));
    { const s = l.scale || 1; scr.position.set(l.x, 5.6 * s, l.z + 0.93 * s); scr.scale.setScalar(s); } world.scene.add(scr); // 그룹 밖이라 배율을 따로
    world.screen = { c, ctx: c.getContext('2d'), tex, t: 0 };
    M.box(1.0, 0.5, 0.6, '#3f9a4a', 1.2, 0.25, 1.2); M.box(1.0, 0.05, 0.6, '#ffffff', 1.2, 0.52, 1.2); // 지하철 입구 (2호선 초록)
    col(0.65, 1.75, 0.85, 1.55);
    M.box(1.0, 0.12, 0.7, '#ff6ec7', 0, 0.06, 1.3); // K-팝 댄스 무대 발판
    marker(0, 2.2, 1.3);
    mini('kpop', '강남 K-팝 포즈 챌린지', 0, 1.35, 0, 2.3, 1.2);
    sign('강남역', '강남역 (강남구)', ['하루 수십만 명이 오가는 강남역 사거리예요.\n강남은 길이 바둑판처럼 반듯해요!'], -1.3, 1.3);
  },
  // ── 송파구: 롯데월드타워 · 석촌호수 · 올림픽공원 ──
  //  롯데월드 (부지 12×11칸 · 배율 1.5 → 모델 ±4 × ±3.67): 동쪽 롯데월드타워·몰 · 서쪽 롯데월드 어드벤처 유리 돔 · 남쪽 앞마당 (석촌호수와 사이 길)
  lotte({ M, col, sign, add, tree }) {
    const tg = new THREE.Group(), TM = new Merger(); tg.position.set(1.85, 0, -1.25); // 타워는 가운데 기준 모델이라 따로 옮겨 그림
    lotteTower({ M: TM, add: (o) => tg.add(o) });
    tg.add(TM.build(VC)); add(tg);
    col(1.85 - 2.1, 1.85 + 2.1, -1.25 - 2.1, -1.25 + 2.1);
    lotteAdventure({ M, add }, -2.0, -0.95, 3.6, 4.3);
    col(-3.85, -0.15, -3.15, 1.2); col(-2.95, -1.05, 1.2, 1.45);
    // 앞마당: 화단 + 벚나무 (정문·남쪽 출입구 앞은 비움)
    for (const [x, z] of [[-3.6, 2.6], [-0.4, 2.0], [1.0, 2.9], [3.5, 1.8], [3.6, 3.1]]) tree(x, z, 'maple', 0.8);
    for (const x of [-3.0, 2.6]) { M.box(1.2, 0.18, 0.5, '#c9b28a', x, 0.09, 3.2); M.box(1.1, 0.06, 0.4, '#ff9cbf', x, 0.2, 3.2); }
    sign('롯데월드', '롯데월드 (송파구)', ['123층, 555m! 우리나라에서 가장 높은 롯데월드타워예요.\n(이 섬에서도 제일 높아요)', '유리 돔 아래는 실내 놀이공원 롯데월드 어드벤처!\n남쪽 석촌호수엔 매직아일랜드 성이 떠 있어요.'], 0, 3.6);
  },
  //  석촌호수 (부지 18×15칸 · 배율 1.0 = 칸): 물·둘레 산책로 칸은 seoulMap.paintSeokchon · 서호 매직아일랜드(성·자이로드롭) + 나무다리 · 동호 러버덕 · 산책로 밖 벚나무
  seokchon({ M, col, colC, sign, tree, add, l, map }) {
    const [ix, iz] = SEOKCHON_ISLAND;
    const CM = new Merger(); magicCastle({ M: CM }); const castle = CM.build(VC); castle.scale.setScalar(1.6); castle.position.set(ix, 0, iz - 0.4); add(castle);
    col(ix - 0.9, ix + 0.9, iz - 3.4, iz + 2.6);
    gyroDrop(M, ix, iz + 2.2, 7.5);
    // 매직아일랜드 나무다리 (북쪽 산책로 → 섬)
    const z0 = iz - 3.2, z1 = -l.hd + 2.4;
    M.box(1.0, 0.12, z0 - z1, '#b98a5a', ix, 0.32, (z0 + z1) / 2);
    for (const sx of [-1, 1]) { M.box(0.07, 0.4, z0 - z1, '#8a5f38', ix + sx * 0.5, 0.55, (z0 + z1) / 2); for (let z = z1; z <= z0; z += 0.8) M.box(0.1, 0.5, 0.1, '#8a5f38', ix + sx * 0.5, 0.45, z); }
    for (const sx of [-1, 1]) col(ix + sx * 0.5 - 0.05, ix + sx * 0.5 + 0.05, z1, z0);
    rubberDuck(M, SEOKCHON_LAKES[1].x, SEOKCHON_LAKES[1].z + 0.3, 1.5);
    // 산책로 밖 벚꽃길: 산책로 바깥부터 부지 둘레 잔디(부지 밖 1~1.5칸)까지 벚나무를 촘촘히 (엇갈린 줄 · 가운데 남북 산책로와 출입구 앞은 비움) · 산책로 안쪽 가장자리 벤치
    //  부지 밖은 잔디 칸만 (차도 옆은 world 가 다시 거름)
    const grassOut = (x, z) => (Math.abs(x) < l.hw && Math.abs(z) < l.hd) || map.tileAt(l.x + x, l.z + z) === T.GRASS;
    for (let z = -l.hd - 0.6, row = 0; z <= l.hd + 0.6; z += 1.05, row++) for (let x = -l.hw - 1.1 + (row % 2) * 0.55; x <= l.hw + 1.1; x += 1.1) {
      if (Math.abs(x) < 1.7 || seokchonLake(x, z) < SEOKCHON_WALK + 0.05 || !grassOut(x, z)) continue;
      tree(x, z, 'maple', 0.62 + ((row * 7 + Math.round(x * 3)) % 3) * 0.06);
    }
    for (const e of SEOKCHON_LAKES) for (const a of [0.5, 2.6, 3.7, 5.6]) {
      const [x, z, nx, nz] = seokchonLakePoint(e, a, 1.07), ry = Math.atan2(-nx, -nz); // 물가 산책로 위 · 호수를 바라봄 (등받이는 바깥)
      if (Math.abs(x) < 1.4 || Math.abs(x) > l.hw - 0.4 || Math.abs(z) > l.hd - 0.4) continue;
      M.box(0.9, 0.08, 0.3, '#a0703a', x, 0.36, z, ry); M.box(0.9, 0.3, 0.06, '#8a5f38', x - Math.sin(ry) * 0.15, 0.55, z - Math.cos(ry) * 0.15, ry);
      colC(x, z, 0.4);
    }
    // 산책로 가로등 (벤치 사이 · 호수 쪽 가장자리)
    for (const e of SEOKCHON_LAKES) for (const a of [1.57, 3.14, 4.71, 0]) {
      const [x, z] = seokchonLakePoint(e, a, 1.04);
      if (Math.abs(x) < 1.2 || Math.abs(x) > l.hw - 0.3 || Math.abs(z) > l.hd - 0.3) continue;
      M.cyl(0.05, 0.07, 1.7, '#3f4a52', x, 0.85, z, 6); M.box(0.22, 0.06, 0.22, '#3f4a52', x, 1.72, z); M.sphere(0.12, '#fff3cf', x, 1.84, z);
      colC(x, z, 0.15);
    }
    sign('석촌호수', '석촌호수 (송파구)', ['롯데월드 남쪽 석촌호수예요. 서호·동호를 한 바퀴 도는 산책로가 있어요.\n봄엔 벚꽃, 가을엔 단풍이 예뻐요.', '서호의 매직아일랜드 성은 나무다리로 건너가요.\n동호엔 커다란 러버덕이 둥둥!'], 0, -l.hd + 0.4, Math.PI);
  },
  olympic({ M, col, sign, tree, l }) {
    // 세계평화의 문 (서쪽 입구)
    const gx = -l.hw + 1.4;
    for (const s of [-1, 1]) { M.box(0.5, 2.2, 0.5, '#e6e1d6', gx, 1.1, s * 1.6); }
    M.box(1.6, 0.5, 4.6, '#efe9dd', gx, 2.45, 0, 0, 0, 0.12);
    M.box(1.62, 0.12, 4.62, '#3fb8e8', gx, 2.2, 0, 0, 0, 0.12);
    for (let i = 0; i < 5; i++) M.box(1.5, 0.06, 0.4, ['#e8413a', '#ffd23f', '#3fb8e8', '#2fa84f', '#9b5de5'][i], gx, 2.12, -1.6 + i * 0.8);
    col(gx - 0.3, gx + 0.3, -1.9, -1.3); col(gx - 0.3, gx + 0.3, 1.3, 1.9);
    // 몽촌토성 잔디 + 나홀로나무
    world_ltree(tree);
    M.box(0.25, 3.4, 0.25, '#e8e4dc', 2.0, 1.7, -2.6); M.box(0.25, 3.0, 0.25, '#e8e4dc', 2.5, 1.5, -2.6); M.box(0.25, 2.6, 0.25, '#e8e4dc', 3.0, 1.3, -2.6); // 오륜 기념탑 느낌
    col(1.8, 3.2, -2.8, -2.4);
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; const x = Math.cos(a) * (l.hw - 0.8), z = Math.sin(a) * (l.hd - 0.8); if (x < -l.hw + 2.6) continue; tree(x, z, i % 4 === 0 ? 'maple' : 'round'); }
    sign('올림픽공원', '올림픽공원 (송파구)', ['1988 서울올림픽을 기념하는 올림픽공원이에요.\n입구의 큰 지붕은 세계평화의 문!', '언덕 위에 혼자 서 있는 \'나홀로나무\'가 유명해요.\n백제의 몽촌토성도 공원 안에 있어요.'], gx + 0.2, 2.4);
  },
  // ── 강동구: 암사동 선사유적지 (닭 몰이) ──
  amsa({ M, col, sign, marker, mini, add, world, l }) {
    for (const [x, z] of [[-2.2, -1.0], [-0.6, -1.4], [-2.0, 0.8]]) {
      M.geom(new THREE.ConeGeometry(0.9, 1.6, 7).toNonIndexed(), '#c9a25a', x, 0.8, z);
      M.geom(new THREE.ConeGeometry(0.4, 0.4, 7).toNonIndexed(), '#a8843f', x, 1.55, z);
      M.box(0.4, 0.5, 0.1, '#3a2a1c', x, 0.25, z + 0.75);
      col(x - 0.7, x + 0.7, z - 0.7, z + 0.7);
    }
    // 닭장
    const coop = new THREE.Group(); coop.position.set(1.7, 0, -0.8);
    const cpl = toonMat({ map: plankTexture('#d9534a', '#a83a32', '#ea7a6e') }); cpl.map.repeat.set(2, 1);
    box(2.2, 1.4, 1.6, cpl, 0, 0.7, 0, coop);
    const cr = box(2.6, 0.25, 2.1, toonMat({ map: roofTexture() }), 0, 1.55, 0, coop); cr.rotation.x = 0.12;
    box(0.7, 0.8, 0.1, '#5b2f12', 0, 0.4, 0.82, coop);
    box(1.0, 0.08, 0.45, '#b5763b', 0, 0.04, 1.1, coop);
    add(coop);
    col(0.5, 2.9, -1.65, 0.05);
    marker(1.7, 2.6, 0.2);
    mini('chicken', '닭 몰이 시작', 1.7, 1.2, 1.7, 2.0, 1.7);
    world.coop = { x: l.x + 1.7 * (l.scale || 1), z: l.z + 1.6 * (l.scale || 1) }; // 닭이 노는 닭장 앞 (랜드마크 크기 배율만큼)
    sign('암사동 선사유적지', '암사동 유적 (강동구)', ['6천 년 전 신석기 사람들이 살던 움집터예요.\n강동구는 도시 텃밭과 농장이 많은 동네예요.', '닭장 앞 노란 마름모에서 닭 몰이를 할 수 있어요!'], -0.4, 1.8);
  },
  // ── 노들섬 (벌레 잡기 텃밭) ──
  // ── 용산구: 노들섬 (넓힌 한강 가운데 · 동서로 긴 섬) ── 가운데 남북으로 보행교와 이어진 돌길 (seoulMap.nodeulFootbridge)
  //  서쪽 텃밭(벌레 잡기) · 동쪽 창고·나무·벤치 · 섬 둘레는 seoulMap.addIslands 타원 (크기 landmarkSites.js size)
  nodeul({ M, sign, marker, mini, tree, l, col }) {
    const crop = ['#5fae3e', '#4f9a35', '#7fcf4a'], hd = l.hd;
    // 가운데 돌길 (북쪽 보행교 → 남쪽 보행교) · 길 가장자리 낮은 돌 테두리
    M.box(2.0, 0.04, hd * 2 - 0.4, '#efd9b0', 0, 0.02, 0);
    for (const x of [-1.05, 1.05]) M.box(0.1, 0.08, hd * 2 - 0.4, '#d9bf91', x, 0.04, 0);
    // 서쪽 텃밭: 흙 두둑 + 작물 · 나무 울타리
    const fx = -3.2;
    M.box(3.0, 0.05, 1.8, '#8f5d37', fx, 0.03, 0);
    for (let x = fx - 1.25; x <= fx + 1.26; x += 0.5) for (let z = -0.6; z <= 0.61; z += 0.6) {
      const k = Math.round(x * 3 + z * 5 + 19) % 3;
      M.box(0.3, 0.26 + k * 0.08, 0.3, crop[k], x, 0.15, z);
      if (k === 0) M.box(0.16, 0.16, 0.16, '#ff8a2e', x, 0.08, z + 0.18);
    }
    for (const z of [-1.05, 1.05]) for (let x = fx - 1.5; x <= fx + 1.51; x += 0.5) M.box(0.08, 0.36, 0.08, '#b98a5c', x, 0.18, z);
    for (const z of [-1.05, 1.05]) M.box(3.0, 0.06, 0.05, '#c99a6a', fx, 0.3, z);
    marker(fx, 1.8, 0);
    mini('bug', '벌레 잡기 시작', fx, 1.4, fx, 1.9, 1.6);
    // 동쪽: 작은 창고 + 벤치 + 나무
    M.box(1.3, 1.0, 1.0, '#e9e5dc', 3.0, 0.5, -0.9); M.box(1.45, 0.12, 1.15, '#7a8a96', 3.0, 1.06, -0.9); M.box(0.4, 0.6, 0.05, '#a0703a', 3.0, 0.3, -0.38);
    col(2.3, 3.7, -1.45, -0.35);
    M.box(0.9, 0.08, 0.32, '#a0703a', 2.6, 0.38, 0.9); for (const x of [2.25, 2.95]) M.box(0.08, 0.34, 0.28, '#6b4a2a', x, 0.17, 0.9);
    col(2.1, 3.1, 0.72, 1.08);
    tree(4.4, 0.6, 'round', 0.85); tree(-4.9, -1.5, 'pine', 0.75); tree(4.6, -1.6, 'maple', 0.75);
    sign('노들섬 텃밭', '노들섬 (용산구)', ['한강 한가운데 있는 섬, 노들섬이에요.\n북쪽·남쪽 강둑에서 나무 다리를 건너 걸어올 수 있어요.', '텃밭에 벌레가 생겼대요! 노란 마름모에서 잡아 줘요.'], -1.5, -1.6);
  },
  // ── 서초구: 세빛섬 (반포대교 남단 서쪽 강가에 떠 있는 섬 세 개 · floatingIslands.js) ── 칸은 물 그대로 · 섬·다리는 걷는 판 (walkRects)
  //  세빛섬(반포대교 쪽) · 솔빛섬(작은 섬, 북서) · 가빛섬(가장 큰 섬, 남서) 을 보행 다리로 잇고, 세빛섬·가빛섬에서 강둑으로 · 출입구(l.door)는 세빛섬 다리 끝 강둑
  //  배는 섬·다리에 부딪힘 (world.bridgePiers 에 둥근 범위로) · scale 1.0 이라 좌표는 랜드마크 가운데 기준 월드 칸
  sebitseom({ M, colC, sign, world, map, l, add }) {
    const RAIL = '#ffffff', WOOD = '#c98a50', PONTOON = '#8d99a6', DECK = '#e9edf1';
    const len = (w) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    // 다리가 섬 가장자리를 지나는 자리 (난간을 비움)
    const exits = SEBIT_ISLANDS.map((i) => SEBIT_WALKS.flatMap((w) => {
      const out = [];
      for (const [p, q] of [[w.a, w.b], [w.b, w.a]]) {
        if (!onIsland(i, p[0], p[1])) continue;
        for (let t = 0; t <= 1; t += 0.01) { const x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t; if (!onIsland(i, x, z)) { out.push({ x, z, r: w.hw + 0.2 }); break; } }
      }
      return out;
    }));
    // 섬: 물에 잠긴 회색 부교 + 밝은 상판 (윗면이 걷는 높이 0) + 가장자리 흰 난간 (다리 자리는 비움)
    SEBIT_ISLANDS.forEach((i, n) => {
      M.cyl(1, 1, 0.5, PONTOON, i.x, -0.3, i.z, 24, i.rx, i.rz);
      M.cyl(1, 1, 0.14, DECK, i.x, -0.07, i.z, 24, i.rx - 0.05, i.rz - 0.05);
      const per = Math.max(16, Math.round((Math.PI * (i.rx + i.rz)) / 0.45)), pts = [];
      for (let k = 0; k < per; k++) { const a = (k / per) * Math.PI * 2, x = i.x + Math.cos(a) * (i.rx - 0.08), z = i.z + Math.sin(a) * (i.rz - 0.08); pts.push(exits[n].some((e) => Math.hypot(x - e.x, z - e.z) < e.r) ? null : [x, z]); }
      pts.forEach((p, k) => {
        const q = pts[(k + 1) % per];
        if (!p) return;
        M.box(0.05, 0.32, 0.05, RAIL, p[0], 0.16, p[1]);
        if (q) M.box(0.05, 0.05, Math.hypot(q[0] - p[0], q[1] - p[1]), RAIL, (p[0] + q[0]) / 2, 0.32, (p[1] + q[1]) / 2, Math.atan2(q[0] - p[0], q[1] - p[1]));
      });
    });
    // 보행 다리: 나무 상판 + 양옆 흰 난간 + 물속 기둥 (섬 위 부분은 섬 상판이 덮음 · 난간·기둥은 강 위에서만, 강둑에 닿으면 끝)
    const river = (x, z) => map.tileAt(l.x + x, l.z + z) === T.WATER;
    for (const w of SEBIT_WALKS) {
      const L = len(w), ry = Math.atan2(w.b[0] - w.a[0], w.b[1] - w.a[1]), ux = (w.b[0] - w.a[0]) / L, uz = (w.b[1] - w.a[1]) / L, cx = (w.a[0] + w.b[0]) / 2, cz = (w.a[1] + w.b[1]) / 2;
      M.box(w.hw * 2, 0.1, L, WOOD, cx, -0.06, cz, ry);
      for (const side of [-1, 1]) {
        const ox = -uz * side * w.hw, oz = ux * side * w.hw;
        // 위 난간은 물 위 부분만 (섬 위로 건너가지 않게 · 섬 가장자리 난간에서 끊김)
        const at = (d) => [w.a[0] + ux * d + ox, w.a[1] + uz * d + oz], wet = (d) => river(...at(d)) && !SEBIT_ISLANDS.some((i) => onIsland(i, ...at(d), 0.06));
        let d0 = 0, d1 = L;
        while (d0 < L && !wet(d0)) d0 += 0.02;
        while (d1 > d0 && !wet(d1)) d1 -= 0.02;
        if (d1 > d0) { const [x0, z0] = at(d0), [x1, z1] = at(d1); M.box(0.05, 0.05, d1 - d0, RAIL, (x0 + x1) / 2, 0.32, (z0 + z1) / 2, ry); }
        for (let d = 0; d <= L + 1e-6; d += L / Math.max(2, Math.round(L / 1.2))) {
          const x = w.a[0] + ux * d + ox, z = w.a[1] + uz * d + oz;
          if (!river(x, z) || SEBIT_ISLANDS.some((i) => onIsland(i, x, z, -0.05))) continue;
          M.box(0.05, 0.32, 0.05, RAIL, x, 0.16, z); M.cyl(0.06, 0.06, 0.6, PONTOON, x, -0.35, z, 6);
        }
      }
    }
    // 유리 건물: 가빛섬이 가장 크고 솔빛섬이 가장 작음 (다리가 들어오는 쪽은 비움)
    const g = new THREE.SphereGeometry(1, 8, 4).toNonIndexed();
    const [sebit, solbit, gabit] = SEBIT_ISLANDS;
    const glowMat = () => { const m = basic({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }); m.defines = { NO_GRADE: '' }; return m; };
    const lights = { push(mesh, at) { if (at) { mesh.position.set(at.x, at.y, at.z); mesh.scale.set(at.sx, at.sy, at.sz); mesh.rotation.y = 0.3; } mesh.visible = false; (world.sebitLights ||= []).push({ m: mesh.material, mesh, ph: world.sebitLights.length * 0.17 }); } };
    for (const [i, dx, dz, r, h, rz, c] of [
      [sebit, 0.2, -0.4, 1.0, 1.15, 0.85, '#b8e3f2'], [sebit, 1.4, -0.45, 0.5, 0.65, 0.45, '#cfeef8'],
      [solbit, -0.35, -0.25, 0.55, 0.75, 0.5, '#cfeef8'],
      [gabit, 0, 0.4, 1.2, 1.5, 1.55, '#9fd0e8'],
    ]) {
      M.geom(g, c, i.x + dx, 0, i.z + dz, 0.3, r, h, rz);
      M.cyl(1, 1, 0.08, '#d6d8dc', i.x + dx, 0.04, i.z + dz, 12, r * 1.02, rz * 1.02);
      for (let o = -(rz - r * 0.9); o <= rz - r * 0.9 + 1e-6; o += Math.max(0.3, rz - r * 0.9)) colC(i.x + dx, i.z + dz + o, Math.min(r, rz) + 0.05);
      lights.push(add(new THREE.Mesh(g, glowMat())), { x: i.x + dx, y: 0, z: i.z + dz, sx: r * 1.03, sy: h * 1.03, sz: rz * 1.03 });
    }
    // 밤 불빛 (달빛무지개분수처럼): 유리 건물이 무지개색으로 빛나고 섬 가장자리에 무지개 띠 · 물 위 빛 고임 (World.update 가 노을에 맞춰 켬)
    SEBIT_ISLANDS.forEach((i, n) => {
      const pts = Array.from({ length: 40 }, (_, k) => new THREE.Vector3(i.x + Math.cos((k / 40) * Math.PI * 2) * (i.rx - 0.02), 0.02, i.z + Math.sin((k / 40) * Math.PI * 2) * (i.rz - 0.02)));
      lights.push(add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 60, 0.045, 5, true), glowMat())), null);
      world.glowSpots?.push([l.x + i.x, 1.2, l.z + i.z, Math.max(i.rx, i.rz) + 1.4, FOUNTAIN_RAINBOW[(n * 2) % FOUNTAIN_RAINBOW.length], [l.x + i.x, l.z + i.z]]);
    });
    // 걷는 판·배 충돌 (월드 좌표)
    const parts = sebitParts(l);
    world.walkRects.push(sebitWalkArea(parts));
    world.bridgePiers?.push(...floatingBoatBlocks(parts));
    world.signSpots?.push({ x: l.x + l.door[0], z: l.z + l.door[1], r: 1.6 }, ...parts.walks.filter((w) => w.bank).map((w) => ({ x: w.b[0], z: w.b[1], r: 1.4 }))); // 강둑 다리 끝 나무·소품 비움
    sign('세빛섬', '세빛섬 (서초구)', ['반포대교 남쪽 끝 옆 한강 위에 떠 있는 섬 세 개, 세빛섬이에요.\n가장 큰 가빛섬, 반포대교 쪽 세빛섬, 작은 솔빛섬이 다리로 이어져 있어요.', '해가 지면 반포대교 무지개분수와 함께 반짝여요!'], l.door[0], 1.5);
  },
};

function world_ltree(tree) { tree(2.6, 1.6, 'round', 1.25); }

// 비행기 (공항·하늘)
// 상점·내 집 건물 (shops.js)
Object.assign(B, SHOP_BUILDERS);
Object.assign(B, CAFE_BUILDERS);

export function makePlane(body = '#ffffff', stripe = '#2f6fd8') {
  const g = new THREE.Group();
  box(0.6, 0.6, 3.6, body, 0, 0.75, 0, g);
  box(0.62, 0.1, 3.0, stripe, 0, 0.8, 0, g);
  box(0.5, 0.45, 0.3, body, 0, 0.72, 1.9, g);
  box(0.4, 0.15, 0.05, '#2c3440', 0, 0.85, 2.06, g);
  box(3.8, 0.08, 0.8, body, 0, 0.62, 0.1, g);
  box(1.5, 0.06, 0.45, body, 0, 0.82, -1.6, g);
  box(0.06, 0.8, 0.6, stripe, 0, 1.3, -1.6, g);
  for (const s of [-1, 1]) box(0.25, 0.25, 0.6, '#c9cdd3', s * 0.9, 0.48, 0.3, g);
  for (const [x, z] of [[0, 1.3], [-0.5, -0.1], [0.5, -0.1]]) box(0.08, 0.35, 0.08, '#2c3440', x, 0.2, z, g);
  return g;
}
