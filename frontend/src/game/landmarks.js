// 서울 25개 구 랜드마크 (도트 섬과 같은 상자 그래픽)
import * as THREE from 'three';
import { basic, rbox, toonMat } from './toon.js';
import { Merger, vcMat, lmat } from './city.js';
import { LANDMARKS, GU, T } from './seoulMap.js';
import { box, mat, makeChicken } from './world.js';
import { placeFruitModel } from './fruitModels.js';
import { roseGeometry, roseLeafGeometry } from './nature.js';
import { giraffeGeometry } from './animalModels.js';
import { signTexture, stripeTexture, plankTexture, roofTexture, waterTexture } from './textures.js';
import { SHOP_BUILDERS } from './shops.js';
import { addBuildingAsset, CAFE_BUILDERS } from './seoulBuildingModels.js';
import { buildWorldcupStadium } from './worldcupStadium.js';
import { buildJamsilBallpark } from './jamsilBallpark.js';
import { buildGocheokDome } from './gocheokDome.js';
import { createBaseball } from './minigames/baseball.js';
import { hanokHouse } from './hanokHouse.js';
import { SEBIT_ISLANDS, SEBIT_WALKS, sebitParts, sebitWalkArea, floatingBoatBlocks, onIsland } from './floatingIslands.js';
import { FOUNTAIN_RAINBOW } from './glowSpots.js';

const RED = '#a8322d', DAN = '#3d8a6e', GIWA = '#4a4f58', STONE = '#c9c1b2', STONE2 = '#b3ab9b', WHITE = '#f1ece2';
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
    const g = new THREE.Group(); g.position.set(l.x, 0, l.z); g.scale.setScalar(s);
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
    M.cyl(1.6, 2.0, 1.6, '#bfe6fa', -0.8, 0.8, 0, 12);                       // 유리 온실
    M.cyl(0.6, 1.6, 0.8, '#d8f0fb', -0.8, 2.0, 0, 12);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; M.box(0.06, 1.6, 0.06, '#ffffff', -0.8 + Math.cos(a) * 1.85, 0.8, Math.sin(a) * 1.85); }
    col(-2.8, 1.2, -2.0, 2.0);
    for (const [x, z, c] of [[1.8, -1.5, '#ff7aa8'], [1.8, 1.5, '#ffd23f'], [2.6, -1.5, '#b07cff'], [2.6, 1.5, '#ff8a5c']]) { M.box(0.7, 0.2, 0.5, '#8a5428', x, 0.1, z); M.box(0.6, 0.12, 0.4, c, x, 0.26, z); }
    marker(2.2, 2.0, 0);
    mini('garden', '서울식물원 물 주기', 2.2, 0, 3.6, 0, 1.4);
    sign('서울식물원', '서울식물원 (강서구)', ['마곡에 있는 커다란 식물원이에요.\n세계 여러 기후의 식물이 온실 안에 살아요.'], 2.9, -0.9, -Math.PI / 2);
    void add;
  },
  // ── 종로구: 경복궁 ──
  gyeongbok({ M, col, sign, tree, l }) {
    const hw = l.hw - 0.2, hd = l.hd - 0.2;
    const wall = (x0, z0, x1, z1) => {
      const w = Math.abs(x1 - x0) || 0.3, d = Math.abs(z1 - z0) || 0.3;
      M.box(w, 1.0, d, '#d8c7a4', (x0 + x1) / 2, 0.5, (z0 + z1) / 2);
      M.box(w + 0.25, 0.14, d + 0.25, GIWA, (x0 + x1) / 2, 1.05, (z0 + z1) / 2);
      col(x0 - 0.15, x1 + 0.15, z0 - 0.15, z1 + 0.15);
    };
    wall(-hw, -hd, hw, -hd); wall(-hw, -hd, -hw, hd); wall(hw, -hd, hw, hd);
    wall(-hw, hd, -1.7, hd); wall(1.7, hd, hw, hd);
    // 광화문
    M.box(3.6, 0.35, 1.3, STONE, 0, 2.05, hd);
    stoneGate(M, 3.4, 1.2, 1.9, 0, hd, 1.2);
    col(-1.8, -0.6, hd - 0.6, hd + 0.6); col(0.6, 1.8, hd - 0.6, hd + 0.6);
    pavilion(M, 2.8, 1.0, 0.85, 0, hd, 2.2, 0.75);
    // 근정전 (2단 월대 위)
    M.box(6, 0.25, 4.4, STONE, 0, 0.125, -1.5); M.box(4.9, 0.25, 3.6, STONE2, 0, 0.375, -1.5);
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) M.box(0.08, 0.2, 0.08, '#e9e3d6', s * 2.95, 0.35, -3.6 + i * 1.05);
    pavilion(M, 3.8, 2.2, 1.3, 0, -1.5, 0.5, 0.35);
    M.box(4.5, 0.12, 2.9, GIWA, 0, 2.0, -1.5);
    M.box(3.2, 0.5, 1.7, RED, 0, 2.3, -1.5); M.box(3.3, 0.12, 1.8, DAN, 0, 2.5, -1.5);
    M.hanokRoof(4.4, 2.8, 0.95, GIWA, 0, 2.55, -1.5);
    col(-2.3, 2.3, -2.9, -0.1);
    // 박석 길 (월대까지)
    M.box(1.2, 0.03, 4.2, '#d9d2c3', 0, 0.015, 3.6);
    // 경회루 (연못 위 누각)
    const px = -3.8, pz = -4.6;
    M.box(3.6, 0.12, 2.9, STONE2, px, 0.06, pz);
    M.box(3.3, 0.06, 2.6, '#4fa8e0', px, 0.1, pz);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) M.box(0.14, 0.75, 0.14, '#e4ddcf', px - 0.9 + i * 0.6, 0.45, pz - 0.5 + j * 0.5);
    M.box(2.2, 0.12, 1.4, STONE, px, 0.86, pz);
    pavilion(M, 1.9, 1.1, 0.7, px, pz, 0.92, 0.6, false);
    M.box(0.5, 0.06, 1.3, STONE, px + 1.6, 0.5, pz, 0, 0, -0.5);
    col(px - 1.8, px + 1.8, pz - 1.45, pz + 1.45);
    for (const [x, z] of [[4.6, -5.6], [5, 3.6], [-5, 3], [4.2, 1.5], [-4.8, 0.4], [3, -6.2]]) tree(x, z, 'pine', 0.9);
    sign('경복궁', '경복궁 (종로구)', ['조선의 법궁, 경복궁이에요.\n1395년 태조 때 처음 지어졌어요.', '정문인 광화문을 지나면 왕이 나랏일을 보던\n근정전이 나와요.', '왼쪽 연못 위 누각은 경회루!\n나라의 큰 잔치를 열던 곳이에요.'], 2.4, hd + 1.4);
  },
  // ── 광화문광장 (세종대왕·이순신 동상) ──
  gwanghwamun(ctx) {
    const { M, sign } = ctx;
    // 받침대가 포함된 GLB로 교체한다. 두 동상 모두 정면 +Z(남쪽).
    addBuildingAsset(ctx, 'king_sejong', { z: -1.2 });
    addBuildingAsset(ctx, 'yi_sun_sin', { z: 2 });
    for (let i = 0; i < 6; i++) M.box(0.12, 0.02, 0.5, '#7cc6f2', -1.6, 0.02, -2.8 + i * 1.1); // 바닥분수
    sign('광화문광장', '광화문광장', ['세종대왕 동상과 이순신 장군 동상이 있는\n서울의 한가운데 광장이에요.', '북쪽으로 가면 경복궁, 남쪽으로 가면 숭례문,\n동쪽엔 청계천이 흘러요.', '서울은 동서로 걸어서 약 1분!'], 1.7, 0.4);
  },
  heunginjimun({ M, col, sign }) {
    M.box(3.4, 0.6, 2.4, STONE, 0, 0.3, -0.3); // 옹성 느낌의 둥근 석축
    stoneGate(M, 2.6, 1.0, 1.4, 0, 0.4, 0.9);
    pavilion(M, 2.0, 0.8, 0.6, 0, 0.4, 1.4, 0.4);
    M.box(2.2, 0.35, 1.0, RED, 0, 2.2, 0.4); M.hanokRoof(2.6, 1.5, 0.6, GIWA, 0, 2.35, 0.4);
    col(-1.7, 1.7, -1.4, 0.95);
    sign('흥인지문', '흥인지문 (동대문)', ['한양도성의 동쪽 대문, 흥인지문이에요.\n흔히 동대문이라고 불러요.'], 1.6, 1.4);
  },
  ddp({ M, col, sign }) {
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
    sign('N서울타워', '남산서울타워 (중구)', ['남산 꼭대기의 N서울타워예요.\n(이 섬엔 산이 없어서 평지에 세웠어요!)', '전망대에 오르면 서울이 한눈에 보인대요.\n울타리엔 사랑의 자물쇠가 주렁주렁.'], -2.8, 1.6);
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
  seoulforest({ sign, tree, l, M, add, world }) {
    for (let i = 0; i < 30; i++) {
      const x = -l.hw + 1 + ((i * 37) % 9), z = -l.hd + 0.8 + ((i * 53) % 6);
      if (Math.abs(x + 4) < 1.6 && Math.abs(z) < 1.3) continue;
      if (Math.hypot(x - 1.5, z) < 1.8) continue;
      tree(x + ((i * 7) % 3) * 0.3, z + ((i * 3) % 5) * 0.2, i % 4 === 0 ? 'ginkgo' : i % 5 === 0 ? 'maple' : 'round', 0.9);
    }
    // 사슴 두 마리
    for (const [x, z, ry] of [[3.6, 0.4, 0.8], [4.3, -0.4, -2]]) { // 성수대교 진입로(부지 서쪽)를 비켜 동쪽에
      const d = new THREE.Group(); d.position.set(x, 0, z); d.rotation.y = ry;
      box(0.3, 0.3, 0.7, '#b47a45', 0, 0.62, 0, d); box(0.2, 0.32, 0.22, '#b47a45', 0, 0.9, 0.36, d); box(0.12, 0.08, 0.12, '#3a2a1c', 0, 0.92, 0.5, d);
      for (const lx of [-0.1, 0.1]) for (const lz of [-0.25, 0.25]) box(0.06, 0.48, 0.06, '#8a5a32', lx, 0.24, lz, d);
      for (const lx of [-0.07, 0.07]) box(0.04, 0.22, 0.04, '#e9dcc3', lx, 1.15, 0.33, d);
      box(0.08, 0.06, 0.06, '#fff3e0', 0, 0.62, -0.38, d);
      add(d); world.addCollider({ type: 'c', x: l.x + x * (l.scale || 1), z: l.z + z * (l.scale || 1), r: 0.4 * (l.scale || 1) });
    }
    M.box(1.6, 0.04, 1.2, '#4fa8e0', 3.2, 0.02, 1.8);
    sign('서울숲', '서울숲 (성동구)', ['뚝섬 경마장이 있던 자리에 만든 큰 숲, 서울숲이에요.\n사슴들이 살고 있어요!'], -l.hw + 0.5, 1.2);
  },
  childrenpark({ M, col, sign, tree, l, add, marker, mini }) {
    M.cyl(1.0, 1.1, 0.35, STONE, 0, 0.17, 0, 12); M.cyl(0.9, 0.9, 0.06, '#7cc6f2', 0, 0.37, 0, 12);
    M.cyl(0.12, 0.16, 1.0, '#e9e3d6', 0, 0.8, 0, 6);
    col(-1.1, 1.1, -1.1, 1.1);
    // 기린 조형물
    const gx = -2.2, gz = -1.4;
    const giraffe = add(new THREE.Mesh(giraffeGeometry(), vcMat())); giraffe.position.set(gx, 0, gz); giraffe.scale.setScalar(0.85);
    col(gx - 0.35, gx + 0.35, gz - 0.55, gz + 0.8);
    // 놀이터 회전목마
    M.cyl(0.9, 0.9, 0.15, '#e8413a', 2.1, 0.08, -1.2, 10); M.cyl(0.08, 0.08, 1.4, '#ffd23f', 2.1, 0.8, -1.2, 6); M.geom(new THREE.ConeGeometry(1.0, 0.6, 10).toNonIndexed(), '#3fb8e8', 2.1, 1.75, -1.2);
    col(1.2, 3.0, -2.1, -0.3);
    for (const [x, z] of [[-3, 2.5], [3, 2.6], [-3.2, -3], [3.2, -3], [0, -3]]) tree(x, z, 'round');
    // 미니게임: 동물 먹이 주기 (분수대 남서쪽 먹이 판매대)
    const st = new THREE.Group(); st.position.set(-1.6, 0, 2.0);
    box(1.4, 0.7, 0.6, '#c98a46', 0, 0.35, 0, st); box(1.6, 0.08, 0.8, '#e8413a', 0, 1.55, 0, st);
    for (const x of [-0.7, 0.7]) box(0.08, 0.85, 0.08, '#f4ead8', x, 1.1, 0.3, st);
    for (const [x, c] of [[-0.45, '#ffd23f'], [-0.15, '#7fb0d8'], [0.15, '#5fae3e'], [0.45, '#c0503a']]) box(0.22, 0.14, 0.22, c, x, 0.77, 0, st);
    const fsg = new THREE.Mesh(rbox(1.4, 0.32, 0.06), toonMat({ map: signTexture('동물 먹이 주기', { w: 96, h: 22, size: 12, bg: '#ffd23f' }) }));
    fsg.position.set(0, 1.32, 0.34); st.add(fsg);
    add(st); col(-2.3, -0.9, 1.7, 2.3);
    marker(-1.6, 2.5, 2.0);
    mini('feed', '동물 먹이 주기', -1.6, 2.9, -1.6, 3.4, 1.6);
    sign('어린이대공원', '어린이대공원 (광진구)', ['동물원과 놀이동산이 있는 어린이대공원이에요.\n분수대 앞이 약속 장소!'], 1.4, 2.8);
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
    marker(0, 2.4, 0.6);
    mini('parade', '지구촌 축제 퍼레이드', 0, 0.8, 0, 1.5, 1.6);
    sign('이태원', '이태원 (용산구)', ['세계 여러 나라 음식점과 사람들이 모이는 이태원이에요.\n해마다 지구촌 축제가 열려요!'], 2.4, 0.9);
  },
  // ── 마포구: 홍대 코인노래방 (리듬게임) ──
  karaoke({ M, col, sign, marker, mini, add }) {
    M.box(3.2, 2.6, 2.4, '#3a2f4a', 0, 1.3, -0.2);
    for (let y = 0.9; y < 2.5; y += 0.6) for (const x of [-1.1, 1.1]) M.box(0.5, 0.35, 0.04, '#ff6ec7', x, y, 1.01);
    M.box(0.9, 1.1, 0.06, '#1a1420', 0, 0.55, 1.01);
    M.box(3.4, 0.12, 2.6, '#2a2236', 0, 2.66, -0.2);
    col(-1.6, 1.6, -1.4, 1.0);
    // 네온 간판 (조명 영향을 안 받아서 밤에 더 눈에 띔)
    const neon = new THREE.Mesh(rbox(2.6, 0.55, 0.08), basic({ map: signTexture('코인노래방', { w: 112, h: 24, size: 15, bg: '#2a1036', fg: '#ff7ad9' }) }));
    neon.position.set(0, 2.2, 1.06); add(neon);
    marker(0, 2.9, 1.5);
    mini('karaoke', '코인노래방 리듬게임', 0, 1.5, 0, 2.2, 1.6);
    sign('코인노래방', '홍대 코인노래방 (마포구)', ['홍대 앞 골목엔 코인노래방이 가득해요.\n오늘은 리듬게임으로 불러 봐요!'], 2.0, 1.4);
  },
  // ── 마포구: 홍대 인형뽑기 가게 (코인노래방 옆) ──
  clawshop({ M, col, marker, mini, add }) {
    M.box(2.2, 2.0, 1.8, '#ff9ec4', 0, 1.0, -0.3);
    M.box(2.3, 0.14, 1.9, '#ff6ec7', 0, 2.07, -0.3);
    M.box(1.7, 1.2, 0.04, '#bfe6fa', 0, 0.85, 0.61);                       // 유리창
    // 창문 너머로 보이는 인형뽑기 기계 두 대
    for (const x of [-0.45, 0.45]) {
      M.box(0.6, 0.35, 0.4, '#ff6ec7', x, 0.4, 0.2); M.box(0.6, 0.1, 0.4, '#ffe14f', x, 1.3, 0.2);
      for (const [dx, c] of [[-0.12, '#a0703a'], [0.1, '#ffd23f']]) M.box(0.16, 0.18, 0.16, c, x + dx, 0.66, 0.2);
    }
    col(-1.1, 1.1, -1.2, 0.62);
    const neon = new THREE.Mesh(rbox(1.8, 0.4, 0.06), basic({ map: signTexture('인형뽑기', { w: 80, h: 18, size: 12, bg: '#2a1036', fg: '#ffe14f' }) }));
    neon.position.set(0, 1.7, 0.63); add(neon);
    marker(0, 2.6, 1.0);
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
    mini('kart', '카트 (옛 버전)', 2.6, 2.4, 2.6, 3.4, 1.2); // 옛 카트 미니게임: 레이싱 리그 7단계에서 정리
    sign('운전면허시험장', '도봉운전면허시험장 (노원구)', ['노원구 상계동에 있는 도봉운전면허시험장이에요.\n레이싱 센터에서 카트부터 F1까지 달려 봐요!'], -2.6, 3.0);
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
  rosepark({ M, col, sign }) {
    // 장미 터널: 둥근 철 아치 8개를 장미 넝쿨(잎 + 겹꽃잎 장미)이 덮고, 아래 양옆엔 장미 덤불
    const rose = roseGeometry(), leafG = roseLeafGeometry(), V = THREE.Vector3;
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const ROSES = ['#ff8fb8', '#f772a3', '#ffa9c8', '#e8415a', '#ff8fb8', '#fff0f3'];
    const LEAVES = ['#3f8a3c', '#4c9a44', '#367a35'];
    const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
    // 장미 한 송이: 위치 p, 바깥 방향 n 쪽으로 꽃이 향함
    const bloom = (p, n, size, color) => {
      _q.setFromUnitVectors(new V(0, 1, 0), n.clone().normalize());
      M.add(rose, color, _m.compose(p, _q, new V(size, size, size)));
    };
    // 잎 한 장: p 에서 바깥(n)으로 뻗고 끝은 살짝 아래로
    const leaf = (p, n, size, color) => {
      const down = n.clone().add(new V(0, -0.6, 0)).normalize(); // 바깥으로 뻗고 끝이 처짐
      const y = down.clone().negate(), z = new V().crossVectors(down, new V(0, 1, 0)).cross(down).normalize();
      if (z.dot(n) < 0) z.negate();
      const x = new V().crossVectors(y, z).normalize();
      M.add(leafG, color, _m.makeBasis(x.multiplyScalar(size * 0.75), y.multiplyScalar(size), z).setPosition(p));
    };
    // 넝쿨 덩어리: 가운데 짙은 공 + 둘레 잎 + 장미 몇 송이
    const clump = (c, r, nRose) => {
      M.sphere(r * 0.55, '#2f6e30', c.x, c.y, c.z); // 잎 사이로 비치는 짙은 속
      for (let i = 0; i < 16; i++) {
        const a = rnd() * Math.PI * 2, e = (rnd() - 0.35) * 1.5, n = new V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
        leaf(c.clone().addScaledVector(n, r * 0.45), n, r * (0.7 + rnd() * 0.3), LEAVES[(rnd() * 3) | 0]);
      }
      for (let i = 0; i < nRose; i++) {
        const a = rnd() * Math.PI * 2, e = 0.1 + rnd() * 0.9, n = new V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
        bloom(c.clone().addScaledVector(n, r * 0.6), n, r * (0.5 + rnd() * 0.15), ROSES[(rnd() * ROSES.length) | 0]);
      }
    };
    for (let i = 0; i < 8; i++) {
      const z = -4.2 + i * 1.2;
      // 아치: 곧은 기둥 두 개 + 위가 둥근 반원 (짙은 녹색 철)
      for (const sx of [-1, 1]) M.cyl(0.05, 0.06, 1.15, '#2f4a33', sx * 1.0, 0.575, z, 8);
      const pts = [];
      for (let j = 0; j <= 10; j++) { const a = (j / 10) * Math.PI; pts.push(new V(Math.cos(a) * 1.0, 1.15 + Math.sin(a) * 0.85, z)); }
      for (let j = 0; j < 10; j++) {
        const a = pts[j], b = pts[j + 1], mid = a.clone().add(b).multiplyScalar(0.5), d = b.clone().sub(a);
        _q.setFromUnitVectors(new V(0, 1, 0), d.clone().normalize());
        M.add(new THREE.CylinderGeometry(0.045, 0.045, d.length() + 0.02, 6), '#2f4a33', _m.compose(mid, _q, new V(1, 1, 1)));
      }
      // 아치를 따라 넝쿨 덩어리 (기둥 아래쪽부터 꼭대기까지)
      for (const sx of [-1, 1]) for (const y of [0.35, 0.8]) clump(new V(sx * 1.0, y, z + (rnd() - 0.5) * 0.15), 0.22, 2);
      for (let j = 0; j <= 10; j += 2) clump(pts[j].clone().add(new V(0, 0.02, (rnd() - 0.5) * 0.2)), 0.25, 3);
      // 아래 양옆 장미 덤불 (아치 바깥쪽)
      for (const sx of [-1, 1]) clump(new V(sx * 1.3, 0.22, z + 0.55), 0.24, 4);
    }
    for (let i = 0; i < 8; i++) for (const s of [-1, 1]) col(s * 1.0 - 0.12, s * 1.0 + 0.12, -4.32 + i * 1.2, -4.08 + i * 1.2);
    sign('장미터널', '중랑장미공원 (중랑구)', ['중랑천 따라 5km나 이어지는 장미 터널이에요.\n5월이면 장미 축제가 열려요.'], 1.4, 4.4);
  },
  korea_univ({ M, col, sign }) {
    M.box(5.4, 1.8, 1.8, '#b9b3a6', 0, 0.9, -0.3);
    for (let i = 0; i < 9; i++) M.box(0.22, 0.5, 0.05, '#4d5966', -2.4 + i * 0.6, 1.1, 0.62);
    M.box(1.5, 3.4, 1.5, '#c4beb1', 0, 1.7, 0.1); M.geom(new THREE.ConeGeometry(1.0, 1.3, 4).toNonIndexed(), '#4a4f58', 0, 4.05, 0.1, Math.PI / 4);
    M.box(0.6, 0.9, 0.06, '#3a2a1c', 0, 0.45, 0.86); M.box(0.5, 0.5, 0.04, '#8b1e2d', 0, 2.6, 0.86);
    for (const s of [-1, 1]) M.geom(new THREE.ConeGeometry(0.25, 0.6, 4).toNonIndexed(), '#4a4f58', s * 2.6, 2.1, -0.3, Math.PI / 4);
    col(-2.75, 2.75, -1.25, 0.9);
    sign('고려대학교', '고려대학교 (성북구)', ['돌로 지은 고딕 양식 본관이 멋진 고려대학교예요.\n성북구엔 옛 한양도성 성곽길도 있어요.'], 2.0, 1.6);
  },
  april19({ M, col, sign, tree }) {
    M.cyl(1.6, 1.8, 0.4, STONE, 0, 0.2, 0, 14);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.15 + 0.7 * (i / 6)) + Math.PI;
      M.box(0.3, 4.2 + (i % 2) * 0.6 - Math.abs(i - 3) * 0.35, 0.3, WHITE, Math.cos(a) * 0.9, 2.4 - Math.abs(i - 3) * 0.17, Math.sin(a) * 0.9 + 0.2);
    }
    M.box(0.5, 0.8, 0.4, '#5b6a5a', 0, 0.8, 0.9);
    col(-1.7, 1.7, -1.7, 1.5);
    for (const [x, z] of [[-2.5, -2], [2.5, -2], [-2.5, 2], [2.5, 2]]) tree(x, z, 'pine');
    sign('4·19 민주묘지', '국립4·19민주묘지 (강북구)', ['1960년 4·19 혁명의 희생자들을 기리는 곳이에요.\n북한산 자락 아래 조용한 곳이에요.'], 1.4, 2.6);
  },
  changpowon({ M, col, sign, tree }) {
    M.box(4.6, 0.04, 3.0, '#4fa8e0', 0, 0.02, -0.4); // 습지 연못
    for (let i = 0; i < 28; i++) M.box(0.14, 0.32, 0.14, i % 3 ? '#7a54c8' : '#9b7be0', -2.1 + ((i * 7) % 21) * 0.2, 0.16, -1.7 + ((i * 11) % 13) * 0.2);
    for (let i = 0; i < 28; i++) M.box(0.08, 0.3, 0.08, '#4f9a35', -2.0 + ((i * 5) % 21) * 0.2, 0.15, -1.6 + ((i * 3) % 13) * 0.2);
    M.box(0.9, 0.12, 3.2, '#b5763b', 0, 0.12, -0.4); // 나무 데크
    col(-2.35, -0.45, -1.95, 1.15); col(0.45, 2.35, -1.95, 1.15);
    for (const [x, z] of [[-3, 2], [3, 2], [-3, -2.4], [3, -2.4]]) tree(x, z, 'round');
    sign('창포원', '서울창포원 (도봉구)', ['보랏빛 붓꽃(창포)이 가득한 서울창포원이에요.\n도봉산이 바로 뒤에 있어요.'], 1.4, 2.4);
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
  dongnimmun(ctx) {
    const { M, col, sign } = ctx;
    addBuildingAsset(ctx, 'dongnimmun');
    // 서대문형무소 (붉은 벽돌)
    M.box(2.2, 1.3, 1.0, '#a5523e', -0.4, 0.65, -1.4 - 0.1);
    for (let i = 0; i < 5; i++) M.box(0.16, 0.25, 0.02, '#3a2a22', -1.25 + i * 0.4, 0.9, -0.99);
    col(-1.5, 0.7, -2.0, -1.0);
    sign('독립문', '독립문 (서대문구)', ['자주독립의 뜻을 담아 1897년에 세운 독립문이에요.\n뒤쪽 붉은 벽돌 건물은 서대문형무소역사관!'], 1.9, 1.3);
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
    // 빨간 벽돌 공장을 고친 카페·팝업 가게
    for (const [x, w, c, name] of [[-1.7, 2.2, '#a8452f', '카페'], [0.9, 1.6, '#3a3f4a', 'POP-UP'], [2.3, 1.0, '#b5563a', '편집숍']]) {
      M.box(w, 2.0, 1.4, c, x, 1.0, -1.0);
      if (c !== '#3a3f4a') for (let y = 0.35; y < 2; y += 0.35) M.box(w + 0.02, 0.04, 1.42, '#7a2f22', x, y, -1.0);
      M.box(w * 0.7, 0.8, 0.04, '#bfe6fa', x, 0.65, -0.29);
      const sg = new THREE.Mesh(rbox(Math.min(1.4, w - 0.1), 0.3, 0.05), toonMat({ map: signTexture(name, { w: 64, h: 14, size: 10, bg: '#fff8e6' }) }));
      sg.position.set(x, 1.65, -0.27); add(sg);
    }
    col(-2.9, 2.9, -1.75, -0.3);
    // 길가 포토존 액자
    M.box(0.1, 1.3, 0.1, '#2a2a2e', -0.55, 0.65, 0.7); M.box(0.1, 1.3, 0.1, '#2a2a2e', 0.55, 0.65, 0.7); M.box(1.2, 0.1, 0.1, '#2a2a2e', 0, 1.3, 0.7);
    marker(0, 2.1, 0.9);
    mini('fashion', '성수동 스트리트 스냅', 0, 1.1, 0, 1.7, 1.5);
    sign('성수동', '성수동 (성동구)', ['낡은 공장과 창고가 카페·팝업스토어로 바뀐 성수동이에요.\n멋쟁이들이 가득해요!', '오늘의 옷차림을 한 사람을 찾아 사진을 찍어 볼까요?'], 2.5, 1.2);
  },
  mokdong({ M, col, sign }) {
    for (let i = 0; i < 3; i++) {
      const x = -1.8 + i * 1.8;
      M.box(1.2, 7.5 + i * 0.6, 1.0, '#f2efe6', x, (7.5 + i * 0.6) / 2, -0.4);
      for (let f = 0; f < 14 + i; f++) M.box(1.22, 0.06, 1.02, '#c9d9e6', x, 0.6 + f * 0.5, -0.4);
      M.box(0.5, 0.3, 0.02, '#3f6f98', x, 7.0 + i * 0.6, 0.11);
    }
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
  gasan({ M, col, sign, marker, mini }) {
    const towers = [[-1.1, -1.0, 1.4, 9, '#5f92bd'], [1.0, -0.9, 1.3, 7, '#5fa69f'], [-0.2, 1.0, 1.2, 5.5, '#8fa3b8']];
    for (const [x, z, w, h, c] of towers) {
      M.box(w, h, w, c, x, h / 2, z);
      for (let y = 0.5; y < h; y += 0.5) M.box(w + 0.02, 0.05, w + 0.02, '#3f6f98', x, y, z);
      M.box(w * 0.5, 0.4, w * 0.5, '#8d9299', x, h + 0.2, z);
      col(x - w / 2, x + w / 2, z - w / 2, z + w / 2);
    }
    M.box(0.8, 0.7, 0.6, '#8d9299', 1.45, 0.35, 0.6); M.box(0.5, 0.3, 0.05, '#ffe14f', 1.45, 0.55, 0.91); // 로봇 공장 입구
    col(1.05, 1.85, 0.3, 0.9);
    marker(1.45, 2.0, 1.1);
    mini('factory', '가산 로봇 공장', 1.45, 1.25, 1.45, 2.9, 1.3);
    sign('가산디지털단지', 'G밸리 가산디지털단지 (금천구)', ['옛 구로공단이 IT 회사들이 모인\n가산디지털단지로 바뀌었어요.'], 1.4, 2.2);
  },
  // ── 영등포구: 국회의사당 · 63빌딩 ──
  assembly({ M, col, sign }) {
    M.box(5.4, 0.3, 4.0, STONE, 0, 0.15, 0);
    M.box(4.6, 1.8, 3.2, '#e6e1d6', 0, 1.2, 0);
    for (let i = 0; i < 8; i++) M.box(0.18, 1.9, 0.18, '#f4f1ea', -2.1 + i * 0.6, 1.25, 1.75);
    M.box(4.8, 0.25, 3.6, '#d9d3c6', 0, 2.25, 0.1);
    M.cyl(1.4, 1.5, 0.4, '#d9d3c6', 0, 2.55, 0, 14);
    M.geom(new THREE.SphereGeometry(1.4, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed(), '#6aa58f', 0, 2.75, 0, 0, 1, 0.7, 1);
    col(-2.6, 2.6, -1.9, 2.0);
    sign('국회의사당', '국회의사당 (영등포구)', ['초록 돔 지붕의 국회의사당이에요.\n여의도는 한강 한가운데 있는 섬이에요.', '봄이면 윤중로에 벚꽃이 가득!'], 1.8, 2.4);
  },
  b63({ M, col, sign, marker, mini }) {
    const parts = [[2.6, 7, 1.6], [2.2, 5, 1.4], [1.7, 4, 1.1]];
    let y = 0;
    for (const [w, h, d] of parts) {
      M.box(w, h, d, '#e2b94e', 0, y + h / 2, 0);
      for (let k = 0.5; k < h; k += 0.5) M.box(w + 0.02, 0.05, d + 0.02, '#b98f2a', 0, y + k, 0);
      M.box(0.15, h, d + 0.03, '#f6dc8a', -w / 2 + 0.3, y + h / 2, 0);
      y += h;
    }
    M.box(1.0, 0.6, 0.7, '#c99f3a', 0, y + 0.3, 0); M.cyl(0.04, 0.04, 1.4, '#ffffff', 0, y + 1.3, 0, 4);
    col(-1.35, 1.35, -0.85, 0.85);
    marker(0.6, 2.2, 1.35);
    mini('stairs', '63빌딩 무한의 계단 (63층까지!)', 0.6, 1.35, 0.6, 2.4, 1.2);
    sign('63빌딩', '63빌딩 (영등포구)', ['금빛으로 반짝이는 63빌딩!\n한때 아시아에서 가장 높은 빌딩이었어요.'], -2.0, 1.2);
  },
  noryangjin: SHOP_BUILDERS.noryangjin,
  snu({ M, col, sign, tree }) {
    // 샤 정문: 꼭짓점에서 만나는 ㅅ과 오른쪽으로 뻗는 가로 획.
    const silver = '#d8d6d0', thickness = 0.28, depth = 0.5;
    const apexX = -0.5, apexY = 2.9, feet = [-2.1, 1.1];
    const pillarX = 1.65, pillarHeight = 3.55, armLength = 0.7;
    const beam = (x0, y0, x1, y1) => {
      const dx = x1 - x0, dy = y1 - y0;
      M.box(thickness, Math.hypot(dx, dy), depth, silver,
        (x0 + x1) / 2, (y0 + y1) / 2, 0, 0, 0, -Math.atan2(dx, dy));
    };
    for (const foot of feet) beam(foot, 0.12, apexX, apexY);
    // 넓은 ㅅ 옆에 더 높은 ㅑ를 세우고, 두 가로 획은 상단에 모은다.
    M.box(thickness, pillarHeight, depth, silver, pillarX, pillarHeight / 2, 0);
    for (const y of [2.9, 1.95]) {
      M.box(armLength, thickness, depth, silver,
        pillarX + (armLength - thickness) / 2, y, 0);
    }
    // 캐릭터 높이의 사선 하단만 충돌 처리해 중앙 통로를 비워 둔다.
    for (let i = 0; i < 3; i++) {
      const t = (i + 0.5) / 8;
      for (const foot of feet) {
        const x = foot + (apexX - foot) * t;
        col(x - 0.25, x + 0.25, -0.3, 0.3);
      }
    }
    col(pillarX - 0.21, pillarX + 0.21, -0.3, 0.3);
    for (const [x, z] of [[-2.2, -1], [2.2, -1]]) tree(x, z, 'ginkgo');
    sign('서울대학교', '서울대학교 (관악구)', ['관악산 아래 서울대학교 정문이에요.\n관악구는 젊은 사람이 많이 사는 동네예요.'], 2.2, 0.9);
  },
  // ── 서초구: 예술의전당 (갓 모양 오페라하우스) ──
  artscenter({ M, col, sign, marker, mini }) {
    M.box(6.4, 0.8, 4.2, '#e7e1d5', 0, 0.4, 0.3);
    M.cyl(1.7, 1.9, 1.6, '#f0ebe1', 0, 1.6, 0.3, 16);
    M.cyl(3.0, 3.0, 0.12, '#3a3e45', 0, 2.45, 0.3, 20);
    M.cyl(1.05, 1.15, 1.3, '#3a3e45', 0, 3.1, 0.3, 16);
    M.cyl(1.07, 1.07, 0.1, '#7a2a2a', 0, 2.6, 0.3, 16);
    for (let i = 0; i < 10; i++) M.box(0.4, 0.5, 0.02, '#8fb9d6', -2.6 + i * 0.58, 0.45, -1.81);
    col(-3.2, 3.2, -1.8, 2.4);
    marker(-1.5, 2.2, -2.3);
    mini('conductor', '예술의전당 지휘자 체험', -1.5, -2.25, -1.5, -3.3, 1.4);
    sign('예술의전당', '예술의전당 (서초구)', ['선비의 갓을 닮은 지붕, 예술의전당 오페라하우스예요.\n뒤로는 우면산이 있어요.'], 2.0, -2.5, Math.PI);
  },
  coex({ M, col, sign }) {
    M.box(6.6, 1.4, 3.4, '#cfd8e0', -0.2, 0.7, 0.3);
    for (let i = 0; i < 12; i++) M.box(0.4, 0.9, 0.02, '#6fa8d6', -3.2 + i * 0.55, 0.7, -1.41);
    M.box(1.8, 12, 1.8, '#7f9bb5', 2.4, 6, -0.4);
    for (let y = 0.6; y < 12; y += 0.6) M.box(1.82, 0.06, 1.82, '#5a7690', 2.4, y, -0.4);
    M.box(1.2, 0.8, 1.2, '#a9b6c2', 2.4, 12.4, -0.4);
    col(-3.5, 3.3, -1.4, 2.0);
    sign('코엑스', '코엑스 · 무역센터 (강남구)', ['큰 전시장과 별마당 도서관이 있는 코엑스예요.\n옆의 높은 빌딩은 무역센터!', '바로 북쪽엔 천 년 넘은 절, 봉은사가 있어요.'], -2.5, -2.0, Math.PI);
  },
  bongeunsa({ M, col, sign }) {
    pavilion(M, 2.0, 1.2, 0.8, -0.6, -0.3, 0.2, 0.6);
    M.box(2.4, 0.2, 1.6, STONE, -0.6, 0.1, -0.3);
    for (let i = 0; i < 4; i++) M.box(0.5 - i * 0.08, 0.32, 0.5 - i * 0.08, '#b8b2a6', 1.2, 0.2 + i * 0.4, 0.3), M.box(0.62 - i * 0.08, 0.06, 0.62 - i * 0.08, '#a39d90', 1.2, 0.38 + i * 0.4, 0.3);
    M.box(0.5, 0.6, 0.5, STONE2, 1.5, 0.3, -0.8); M.box(0.4, 1.8, 0.3, '#c4beb2', 1.5, 1.5, -0.8); M.box(0.3, 0.32, 0.3, '#c4beb2', 1.5, 2.55, -0.8);
    for (let i = 0; i < 6; i++) M.box(0.16, 0.2, 0.16, ['#e8413a', '#ffd23f', '#3fb8e8', '#5fae3e'][i % 4], -1.6 + i * 0.4, 1.7, 0.6);
    M.box(2.4, 0.02, 0.02, '#6b3b1c', -0.6, 1.8, 0.6);
    col(-1.8, 0.6, -1.1, 0.5); col(0.9, 1.8, -1.1, 0.6);
    sign('봉은사', '봉은사 (강남구)', ['빌딩 숲 한가운데 있는 천년 고찰 봉은사예요.\n커다란 미륵대불이 서 있어요.'], -1.6, 1.3);
  },
  gangnamstn({ M, col, sign, world, l, marker, mini }) {
    M.box(2.2, 8, 2.2, '#5f92bd', 0, 4, -0.2);
    for (let y = 0.5; y < 8; y += 0.5) M.box(2.22, 0.05, 2.22, '#40709a', 0, y, -0.2);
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
  lotte({ M, col, sign, add }) {
    M.box(4.2, 1.2, 4.2, '#d6dde4', 0, 0.6, 0);
    const H = 28, n = 14;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const r0 = 1.5 * (1 - t0 * 0.72), r1 = 1.5 * (1 - t1 * 0.72);
      M.geom(new THREE.CylinderGeometry(r1, r0, H / n, 4).toNonIndexed(), i % 2 ? '#c9d6e2' : '#b9c9d8', 0, 1.2 + (i + 0.5) * (H / n), 0, Math.PI / 4);
    }
    for (const s of [-1, 1]) M.box(0.22, 2.4, 0.5, '#dfe7ee', s * 0.22, 1.2 + H + 1.2, 0);
    M.box(0.1, H, 0.1, '#e9f0f6', 0, 1.2 + H / 2, 1.1);
    // 모서리 불빛 줄 + 꼭대기 경고등 (조명 영향 없이 밝아서 밤에 빛나 보임)
    const glow = basic({ color: '#fff3cf' });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2, line = new THREE.Mesh(rbox(0.08, H, 0.08), glow);
      const r = 1.5 * (1 - 0.36); // 가운데 높이의 반지름
      line.position.set(Math.cos(a) * r, 1.2 + H / 2, Math.sin(a) * r);
      line.rotation.set(Math.sin(a) * 0.035, 0, -Math.cos(a) * 0.035); // 위로 갈수록 가늘어지는 몸통을 따라 살짝 기울임
      add(line);
    }
    const beacon = new THREE.Mesh(rbox(0.3, 0.3, 0.3), basic({ color: '#ff4a3a' }));
    beacon.position.set(0, 1.2 + H + 2.6, 0); add(beacon);
    col(-2.1, 2.1, -2.1, 2.1);
    sign('롯데월드타워', '롯데월드타워 (송파구)', ['123층, 555m! 우리나라에서 가장 높은 롯데월드타워예요.\n(이 섬에서도 제일 높아요)', '남쪽 석촌호수엔 놀이공원의 성이 떠 있어요.'], 2.5, 2.0);
  },
  seokchon({ M, col, sign, tree, l }) {
    // 호수 가운데 '매직아일랜드' 성
    M.box(1.2, 0.4, 3.6, '#e8e2d6', 0, 0.2, 0);
    M.box(0.9, 1.4, 0.9, '#f6f0f6', 0, 1.1, 0); M.geom(new THREE.ConeGeometry(0.6, 1.2, 8).toNonIndexed(), '#5a8fe0', 0, 2.4, 0);
    for (const s of [-1, 1]) { M.cyl(0.25, 0.25, 1.4, '#f6f0f6', 0.35 * s, 0.9, -1.1 * s, 8); M.geom(new THREE.ConeGeometry(0.32, 0.7, 8).toNonIndexed(), '#ff8fb0', 0.35 * s, 1.95, -1.1 * s); }
    col(-0.6, 0.6, -1.8, 1.8);
    for (const [x, z] of [[-3.6, -2.4], [-1.8, -2.6], [1.8, -2.6], [3.6, -2.4], [-3.8, 2.4], [3.8, 2.4], [0, 2.6]]) tree(x, z, 'round', 0.8);
    sign('석촌호수', '석촌호수 (송파구)', ['롯데월드타워 아래 석촌호수예요.\n봄엔 벚꽃, 가을엔 단풍이 예뻐요.'], 1.6, -2.6, Math.PI);
    void l;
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
  nodeul({ M, sign, marker, mini, l, map, col }) {
    const crop = ['#5fae3e', '#4f9a35', '#7fcf4a'];
    M.box(3.0, 0.04, 1.2, '#8f5d37', -0.6, 0.02, -0.2);
    for (let x = -1.9; x <= 0.7; x += 0.55) for (let z = -0.6; z <= 0.3; z += 0.45) {
      const k = Math.round(x * 3 + z * 5 + 9) % 3;
      M.box(0.3, 0.26 + k * 0.08, 0.3, crop[k], x, 0.15, z);
      if (k === 0) M.box(0.16, 0.16, 0.16, '#ff8a2e', x, 0.08, z + 0.18);
    }
    M.box(1.2, 1.0, 0.9, '#e9e5dc', 1.6, 0.5, -0.3); M.box(1.3, 0.1, 1.0, '#7a8a96', 1.6, 1.05, -0.3);
    col(1.0, 2.2, -0.75, 0.15);
    marker(-0.6, 1.8, -0.2);
    mini('bug', '벌레 잡기 시작', -0.6, 0.6, -0.6, 1.0, 1.6);
    sign('노들섬 텃밭', '노들섬 (용산구)', ['한강대교 가운데 있는 섬, 노들섬이에요.\n텃밭에 벌레가 생겼대요! 노란 마름모에서 잡아 줘요.'], 0.9, 0.6);
    void l; void map;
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
