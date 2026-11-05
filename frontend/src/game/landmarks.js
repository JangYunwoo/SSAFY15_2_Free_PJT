// 서울 25개 구 랜드마크 (도트 섬과 같은 상자 그래픽)
import * as THREE from 'three';
import { basic, rbox, toonMat, U } from './toon.js';
import { buildLoveLocks } from './loveLocks.js';
import { Merger, vcMat, lmat } from './city.js';
import { LANDMARKS, GU, T, SEOKCHON_LAKES, SEOKCHON_WALK, SEOKCHON_ISLAND, seokchonLake, seokchonLakePoint } from './seoulMap.js';
import { box, mat, makeChicken } from './world.js';
import { buildRoseGarden, buildRoseTunnel } from './roseGarden.js';
import { gyeongbokNight } from './gyeongbokNight.js';
import { buildChangpowonGarden } from './changpowonScene.js';
import { buildLicenseSite } from './licenseSiteScene.js';
import { HOUSE } from './licenseHill.js';
import { buildHongdaePlayground } from './hongdaePlayground.js';
import { buildInfoBooth } from './plazaInfoBooth.js';
import { flowerPot } from './flowerKit.js';
import { buildGwanghwamunPlaza, flowerBed as plazaFlowerBed, bedFence as plazaBedFence, northStripGeo, yulgokEdgeZ } from './gwanghwamunPlaza.js';
import { buildCityHall } from './cityHall.js';
import { buildDdp } from './ddpBuilding.js';
import { buildKaraoke, buildClawShop } from './hongdaeShops.js';
import { LANDMARK_SITES } from '../data/landmarkSites.js';
import { ASSEMBLY_SHIFT, ASSEMBLY_BUSHES } from './assemblyYard.js';
import { giraffeGeometry } from './animalModels.js';
import { hallOfFame } from './racingTitles.js';
import { signTexture, plankTexture, roofTexture, waterTexture } from './textures.js';
import { SHOP_BUILDERS } from './shops.js';
import { SEONGSU, brickCourses } from './shopFront.js';
import { camelliaBush, borderShrubs, steppingStones, leafMesh } from './seongsuYard.js';
import { DECK_LEVEL } from './tour.js';
import { CAFE_BUILDERS } from './seoulBuildingModels.js';
import { buildWorldcupStadium } from './worldcupStadium.js';
import { buildJamsilBallpark } from './jamsilBallpark.js';
import { buildGocheokDome } from './gocheokDome.js';
import { createBaseball } from './minigames/baseball.js';
import { lotteTower, lotteAdventure, gyroDrop, rubberDuck, magicCastle, ddpGarden, coexComplex, gangnamTower, b63Building, assemblyHall, mokdongApts, gasanTowers } from './landmarkDetails.js';
import { SEBIT_ISLANDS, SEBIT_WALKS, sebitParts, sebitWalkArea, floatingBoatBlocks, onIsland } from './floatingIslands.js';
import { FOUNTAIN_RAINBOW } from './glowSpots.js';
import { flowerGeometries } from './nature.js';
import { buildGyeongdongMarket } from './gyeongdongMarket.js';
import { buildItaewonFestival } from './itaewonFestival.js';
import { buildNamsanCafe } from './namsanCafe.js';

const RED = '#a8322d', RED_DOOR = '#8e2a26', DAN = '#3d8a6e', GIWA = '#4a4f58', STONE = '#c9c1b2', STONE2 = '#b3ab9b', WHITE = '#f1ece2';
let VC; // 공용 정점색 재질

// ── 암사동 움집 (신석기 원뿔 초가 · 낮은 흙둔덕 · 앞으로 내민 출입구 · 꼭대기 엇갈린 서까래) ──
const STRAW = '#d8b066', STRAW_LT = '#e6c57f', STRAW_DK = '#b98d47', ROPE = '#7b5733', HUT_WOOD = '#7a5434';
const HUT_POLE = new THREE.CylinderGeometry(0.022, 0.03, 0.75, 5).toNonIndexed();
const POT_TIP = new THREE.ConeGeometry(0.1, 0.16, 10).toNonIndexed();
function pitHouse(M, x, z, ry = 0, s = 1) {
  const H = 2.05 * s, R = 1.0 * s, rAt = (y) => R * (1 - y / H);
  const c = Math.cos(ry), sn = Math.sin(ry);
  const P = (lx, lz) => [x + lx * c + lz * sn, z - lx * sn + lz * c];
  // 흙둔덕 + 둘레 돌
  M.cyl(R + 0.14 * s, R + 0.26 * s, 0.14 * s, '#a88458', x, 0.07 * s, z, 20);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.2, rr = R + 0.24 * s;
    M.sphere(0.075 * s, i % 3 ? '#a49a8a' : '#8c8274', x + Math.cos(a) * rr, 0.06 * s, z + Math.sin(a) * rr, 1.2, 0.6, 1);
  }
  // 짚 지붕: 아래가 살짝 벌어진 층 넷 (기와처럼 겹침) + 처마 끝 늘어진 짚 가닥 + 새끼줄 띠
  const tiers = [[0.08, 0.66, STRAW_DK], [0.56, 1.1, STRAW], [1.0, 1.48, STRAW_LT], [1.38, 1.78, STRAW]];
  tiers.forEach(([a, b, col], t) => {
    const y0 = a * s, y1 = b * s, rb = rAt(y0) + 0.08 * s, rt = rAt(y1);
    M.cyl(rt, rb, y1 - y0, col, x, (y0 + y1) / 2, z, 18);
    M.cyl(rAt(y1 - 0.12 * s) + 0.012 * s, rAt(y1 - 0.12 * s) + 0.012 * s, 0.035 * s, ROPE, x, y1 - 0.12 * s, z, 18);
    if (t === 0) return;
    const n = Math.round(rb * 40);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + t * 0.4, k = (i * 7 + t) % 3;
      const rr = rb - 0.025 * s;
      M.cyl(0.026 * s, 0.012 * s, 0.11 * s, k === 0 ? STRAW_DK : k === 1 ? STRAW : STRAW_LT, x + Math.cos(ang) * rr, y0 + 0.02 * s, z + Math.sin(ang) * rr, 4);
    }
  });
  // 꼭대기: 묶은 짚 다발 + 엇갈려 튀어나온 서까래 셋
  M.cyl(0.03 * s, rAt(1.72 * s) + 0.04 * s, 0.34 * s, STRAW_DK, x, 1.86 * s, z, 10);
  M.cyl(0.07 * s, 0.07 * s, 0.05 * s, ROPE, x, 1.9 * s, z, 10);
  for (const [rx, rz] of [[0, 0.38], [0, -0.38], [0.38, 0], [-0.3, 0.1]]) M.geom(HUT_POLE, HUT_WOOD, x, H - 0.02 * s, z, 0, s, s, s, rx, rz);
  // 출입구: 짚 볼 둘 + 박공 짚 지붕 + 어두운 입구 + 나무 문틀 · 문지방
  const put = (fn, lx, lz, ...rest) => { const [px, pz] = P(lx * s, lz * s); fn(px, pz, ...rest); };
  put((px, pz) => M.box(0.5 * s, 0.62 * s, 0.5 * s, '#2e2016', px, 0.31 * s, pz, ry), 0, 0.86);
  for (const sd of [-1, 1]) {
    put((px, pz) => M.box(0.1 * s, 0.62 * s, 0.52 * s, STRAW_DK, px, 0.31 * s, pz, ry), sd * 0.3, 0.86);
    put((px, pz) => M.box(0.44 * s, 0.07 * s, 0.64 * s, STRAW, px, 0.79 * s, pz, ry, 0, -sd * 0.62), sd * 0.17, 0.9);
    put((px, pz) => M.cyl(0.035 * s, 0.04 * s, 0.74 * s, HUT_WOOD, px, 0.37 * s, pz, 6), sd * 0.26, 1.13);
  }
  put((px, pz) => M.box(0.09 * s, 0.09 * s, 0.68 * s, STRAW_DK, px, 0.92 * s, pz, ry), 0, 0.9);
  put((px, pz) => M.box(0.62 * s, 0.06 * s, 0.07 * s, HUT_WOOD, px, 0.72 * s, pz, ry), 0, 1.13);
  put((px, pz) => M.box(0.66 * s, 0.05 * s, 0.22 * s, '#8a6a45', px, 0.03 * s, pz, ry), 0, 1.2);
}
// 빗살무늬토기 (뾰족한 바닥을 모래에 꽂음 · 몸통에 빗금 띠)
function combPot(M, x, z, h = 1) {
  M.geom(POT_TIP, '#a8683f', x, 0.05 * h, z, 0, h, h, h, Math.PI);
  M.cyl(0.13 * h, 0.1 * h, 0.2 * h, '#b8784c', x, 0.23 * h, z, 12);
  for (const y of [0.18, 0.25, 0.31]) M.cyl(0.131 * h, 0.131 * h, 0.018 * h, '#7d4a2b', x, y * h, z, 12);
  M.cyl(0.135 * h, 0.135 * h, 0.03 * h, '#9a5f3a', x, 0.34 * h, z, 12);
}
// 돌 두른 화덕 + 장작 + 불씨
function campfire(M, x, z) {
  M.cyl(0.32, 0.36, 0.03, '#8a7358', x, 0.015, z, 14);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; M.sphere(0.08, i % 2 ? '#9d9488' : '#857b6e', x + Math.cos(a) * 0.3, 0.06, z + Math.sin(a) * 0.3, 1.2, 0.75, 1); }
  M.box(0.42, 0.07, 0.07, '#5c3d22', x, 0.08, z, 0.6); M.box(0.42, 0.07, 0.07, '#6b4626', x, 0.11, z, -0.7);
  M.sphere(0.1, '#ff8a3a', x, 0.13, z, 1, 0.6, 1);
  M.geom(new THREE.ConeGeometry(0.09, 0.26, 7).toNonIndexed(), '#ffc94f', x, 0.28, z);
  combPot(M, x + 0.55, z - 0.12, 1.1); combPot(M, x - 0.5, z + 0.2, 0.9); combPot(M, x - 0.42, z - 0.32, 0.75);
}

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

const siteName = (id) => { const n = LANDMARK_SITES[id]?.name; return n ? (n.match(/\((.+)\)$/)?.[1] ?? n) : id; };

// 청계광장 돌 화분 (0.6 × 0.3 × 0.6): 돌 테 · 흙 · 광화문광장과 같은 꽃 (튤립 · 코스모스 · 아네모네 · 장미) + 잎
export function stonePlanter(M, x, z, seed = 1) {
  M.box(0.6, 0.3, 0.6, '#9a8b78', x, 0.15, z);
  M.box(0.64, 0.05, 0.64, '#b3a48f', x, 0.3, z); // 위 테
  M.box(0.5, 0.02, 0.5, '#6b4a33', x, 0.31, z);  // 흙
  flowerPot(M, { x0: x - 0.22, x1: x + 0.22, z0: z - 0.22, z1: z + 0.22, y: 0.32, n: 4, k: 0.85, seed, kinds: ['tulip', 'cosmos', 'anemone', 'rose'] });
  flowerPot(M, { x0: x - 0.18, x1: x + 0.18, z0: z - 0.05, z1: z + 0.05, y: 0.32, n: 2, k: 0.75, seed: seed + 7, kinds: ['cosmos', 'tulip'] });
}

// 지도에서 꼭 보여야 하는 곳 (1104: 큰 지도에서 '도봉운전면허시험장' 이름이 노원구 · 도봉구 · 서울창포원 이름에 밀려 안 보였음)
//  mapLabel: 지도 이름표 (검색 이름은 그대로) · mapPriority: 구 이름(2)보다 먼저 자리를 잡음
export const MAP_PIN_EMPHASIS = Object.freeze({
  license: Object.freeze({ mapLabel: '운전면허시험장', mapPriority: 3 }),
});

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
    const g = new THREE.Group(); g.position.set(l.x, world.groundY?.(l.x, l.z) || 0, l.z); g.scale.setScalar(s); // 언덕 위 랜드마크(남산 N서울타워)는 꼭대기 대지 높이에
    const M = new Merger();
    const firstIt = world.interactables.length; // 이 랜드마크가 만든 상호작용만 보려고
    const ctx = {
      l, g, M, world, map, s,
      col(x0, x1, z0, z1) { world.addCollider({ type: 'r', x0: l.x + Math.min(x0, x1) * s, x1: l.x + Math.max(x0, x1) * s, z0: l.z + Math.min(z0, z1) * s, z1: l.z + Math.max(z0, z1) * s }); },
      colC(x, z, r) { world.addCollider({ type: 'c', x: l.x + x * s, z: l.z + z * s, r: r * s }); },
      sign(title, name, lines, dx, dz, ry = 0, { hidden = false } = {}) {
        // 설명은 건물 출입구에서 확인한다. 독립된 안내판·충돌체는 만들지 않는다.
        //  가게 문(E → 가게 안)이 있는 건물은 문이 우선: 설명은 숨기고 자리만 문 앞으로 (지도 핀·주민 길찾기용)
        //  hidden: 설명 E 는 빼고 자리만 남김 (지도 핀·주민 길찾기용)
        const shopDoor = world.interactables.slice(firstIt).find((it) => it.kind === 'shop');
        const [ex, ez] = shopDoor ? [shopDoor.x - l.x, shopDoor.z - l.z] : l.door || [(dx + Math.sin(ry) * 0.6) * s, (dz + Math.cos(ry) * 0.6) * s]; // l.door 는 이미 배율 적용
        places.set(l.id, { name: name.replace(/ \(.+\)$/, ''), x: l.x + ex, z: l.z + ez });
        world.interactables.push({ x: l.x + ex, z: l.z + ez, r: 1.4, label: `${title} 살펴보기`, kind: 'dialog', name, lines, at: l.id, hidden: hidden || !!shopDoor });
      },
      marker(x, y, z) { world.addMarker(l.x + x * s, y * s, l.z + z * s); },
      mini(game, label, x, z, rx, rz, r = 1.8) { world.interactables.push({ x: l.x + x * s, z: l.z + z * s, r, label, kind: 'minigame', game, ret: [l.x + rx * s, l.z + rz * s] }); },
      tree(x, z, kind = 'round', ts = 1) { world.treeList.push({ x: l.x + x * s, z: l.z + z * s, kind, s: ts, ry: (x * 7 + z) % 3 }); world.addCollider({ type: 'c', x: l.x + x * s, z: l.z + z * s, r: 0.4 * ts, decor: true }); },
      add(o) { g.add(o); return o; },
    };
    fn(ctx, L);
    if (!M.empty) g.add(M.build(VC));
    if (l.id === 'namsan' || l.id === 'b63') (world.distanceCullExempt ||= []).push(g);
    world.scene.add(g);
    tops[l.id] = new THREE.Box3().setFromObject(g).max.y; // 장소 라벨을 건물 꼭대기 위에 띄우려고
    // 설명 안내판이 없는 랜드마크(홍대 인형뽑기 등)는 landmarkSites.js 한글 이름 ('동네 (이름)' 이면 괄호 안) · 없으면 id
    if (!places.has(l.id)) places.set(l.id, { name: siteName(l.id), x: l.x + (l.door?.[0] || 0), z: l.z + (l.door?.[1] || 0) });
  }
  // 지도 표시용 · a: 장소 라벨 자리 (랜드마크 가운데 꼭대기, 크기) · MAP_PIN_EMPHASIS: 지도 이름표를 짧게 · 먼저 (구 이름에 가리지 않게)
  world.landmarkPins = [...places].map(([id, p]) => {
    const m = L[id];
    return { id, ...p, ...MAP_PIN_EMPHASIS[id], a: { x: m.x, z: m.z, y: Number.isFinite(tops[id]) ? tops[id] : 2, hw: m.hw, hd: m.hd } };
  });
  world.guLabels = GU.map((g) => ({ name: g.name, x: g.c[0], z: g.c[1] }));
}

// 각 랜드마크 (좌표는 랜드마크 중심 기준)
const B = {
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
    const { M, col, colC, sign, l } = ctx;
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
    M.box(0.9, 0.18, 1.2, '#7fb069', px - 0.2, 0.25, pz - 3.3); // 작은 섬 (궁 안 나무는 모두 뺌)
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

    // 밤: 금빛으로 비춘 궁 + 흥례문 앞 마당에서 하늘로 부채꼴 서치라이트 (가운데 어도는 비워 둠)
    gyeongbokNight(ctx, lit, [[-5.6, 8.6, 0.42, -0.3], [-3.6, 8.4, 0.2, -0.38], [-2.0, 8.9, 0.07, -0.22], [2.0, 8.9, -0.07, -0.22], [3.6, 8.4, -0.2, -0.38], [5.6, 8.6, -0.42, -0.3]]);
    for (const x of [-2.4, 0, 2.4]) ctx.world.glowSpots?.push([l.x + x * ctx.s, 0.8 * ctx.s, l.z + (hd + 1.0) * ctx.s, 2.4, '#ffc35c', [l.x + x * ctx.s, l.z + (hd + 0.7) * ctx.s]]); // 광화문 석축 앞 빛 고임
    sign('경복궁', '경복궁 (종로구)', ['조선의 법궁, 경복궁이에요.\n1395년 태조 때 처음 지어졌어요.', '광화문 → 흥례문 → 영제교 → 근정문을 지나면\n왕이 나랏일을 보던 근정전이 나와요.', '서쪽 연못 위 누각은 경회루,\n북쪽 둥근 연못 속 정자는 향원정이에요.'], 0, hd + 0.8);
  },
  // ── 광화문광장 (경복궁 정문 앞 분수 광장 · gwanghwamunPlaza.js) ──
  gwanghwamun(ctx) { buildGwanghwamunPlaza(ctx); },
  // ── 서울시청 (광화문광장 서쪽 · 시계탑 건물 + 벽돌 앞마당 + 길가 가로수 · cityHall.js) ──
  cityhall(ctx) { buildCityHall(ctx); },
  // ── 청계광장 (청계천이 시작되는 곳 · 광화문광장 동쪽 · 남쪽 가장자리 바로 밑으로 청계천 물길) ──
  //  광장 가운데 화강석 바닥 위 광장 안내소 부스 (plazaInfoBooth.js · 1.5배 · 길 안내 미니게임 · 안내원 별이)
  //  남동쪽 꽃밭 (광화문광장과 같은 꽃 · 돌기둥 철 울타리) · 화강석 바닥 · 꽃 화분 · 가로등 (모델은 칸 단위 그대로)
  cheonggye({ M, col, colC, sign, add, world, l }) {
    const hd = l.hd; // 큰길 바로 밑부터 청계천 물길까지 (자리는 남쪽 끝 기준)
    // 화강석 바닥: 부지(x −4 ~ 4) + 서쪽 광화문광장과 사이 한 칸 틈(x −5 ~ −4 · 출입구)까지 같은 돌로 (2026-11-01 · 틈 잔디가 보이지 않게)
    const PAVE = '#e2dbcc', JOINT = '#d1c8b6', X0 = -5, X1 = 4;
    M.box(X1 - X0, 0.03, hd * 2, PAVE, (X0 + X1) / 2, 0.015, 0);
    for (let x = X0 + 1; x <= X1 - 1; x++) M.box(0.025, 0.032, hd * 2, JOINT, x, 0.016, 0);
    for (let z = -hd + 1; z <= hd - 1; z++) M.box(X1 - X0, 0.032, 0.025, JOINT, (X0 + X1) / 2, 0.016, z);
    // 북쪽 율곡로와 사이에 남던 잔디 띠: 같은 돌로 연석까지 (사다리꼴 판 · 줄눈 이어서)
    const roadZ = (x) => yulgokEdgeZ(l.x + x) - l.z;
    M.geom(northStripGeo(X0, X1, roadZ, -hd).toNonIndexed(), PAVE);
    M.box(X1 - X0, 0.032, 0.025, JOINT, (X0 + X1) / 2, 0.016, -hd);
    for (let x = X0 + 1; x <= X1 - 1; x++) { const z0 = roadZ(x); M.box(0.025, 0.032, -hd - z0, JOINT, x, 0.016, (z0 - hd) / 2); }
    // 틈 · 북쪽 띠 위에 섬 나무 · 덤불 · 꽃이 흩뿌려지지 않게
    const clear = (x, z, r) => { const c = { x: l.x + x, z: l.z + z, r }; (world.propClear ||= []).push(c); (world.flowerClear ||= []).push(c); (world.viewClear ||= []).push(c); };
    for (let z = -hd + 0.5; z <= hd; z += 1) clear(-4.5, z, 0.7);
    for (let x = X0 + 0.5; x <= X1; x += 1) clear(x, -hd - 0.3, 0.7);
    // 광장 안내소: 둘레와 같은 화강석 바닥 위에 바로 (따로 깐 판 없음) · 광장 가운데 (2026-11-02: 남쪽 꽃밭 옆 → 북쪽으로)
    //  부스 모양은 배율 전 단위라 그룹째 1.5배
    const bx = -1.4, bz = -2, K = 1.5;
    const bg = new THREE.Group(), BM = new Merger(), bl = { x: l.x + bx, z: l.z + bz };
    bg.position.set(bx, 0, bz); bg.scale.setScalar(K);
    buildInfoBooth({
      M: BM, world, l: bl, s: K,
      col: (x0, x1, z0, z1) => world.addCollider({ type: 'r', x0: bl.x + Math.min(x0, x1) * K, x1: bl.x + Math.max(x0, x1) * K, z0: bl.z + Math.min(z0, z1) * K, z1: bl.z + Math.max(z0, z1) * K }),
      colC: (x, z, r) => world.addCollider({ type: 'c', x: bl.x + x * K, z: bl.z + z * K, r: r * K }),
      marker: (x, y, z) => world.addMarker(bl.x + x * K, y * K, bl.z + z * K),
      mini: (game, label, x, z, rx, rz, r = 1.8) => world.interactables.push({ x: bl.x + x * K, z: bl.z + z * K, r, label, kind: 'minigame', game, ret: [bl.x + rx * K, bl.z + rz * K] }),
    });
    bg.add(BM.build(vcMat())); add(bg);
    // 남동쪽 꽃밭 (옛 2단 폭포 자리 · 광화문광장 꽃밭과 같은 꽃 · 돌 경계 + 마당 쪽 돌기둥 철 울타리)
    {
      const bx0 = 1.3, bx1 = 3.7, bz0 = hd - 4.2, bz1 = hd - 0.5, F = new Merger();
      M.box(bx1 - bx0 + 0.3, 0.12, bz1 - bz0 + 0.3, STONE2, (bx0 + bx1) / 2, 0.06, (bz0 + bz1) / 2);
      plazaFlowerBed(F, bx0, bx1, bz0, bz1, 5);
      add(F.build(vcMat()));
      plazaBedFence(M, bx0 - 0.1, bz0, bz1);
      col(bx0 - 0.25, bx1 + 0.15, bz0 - 0.15, bz1 + 0.15);
    }
    // 남쪽 물길 둑 돌 턱 (보행교 자리 x −1~0 은 비움)
    for (const [x0, x1] of [[-4, -1.05], [0.05, 4]]) M.box(x1 - x0, 0.16, 0.16, STONE, (x0 + x1) / 2, 0.08, hd + 0.06);
    // 청계천 표석 + 꽃 화분 + 가로등
    M.box(0.9, 0.5, 0.32, '#8a8476', -3.1, 0.25, hd - 0.65); M.box(0.7, 0.18, 0.02, '#2f3e46', -3.1, 0.32, hd - 0.48);
    [-3.2, -1.6, 0, 1.6].forEach((x, i) => stonePlanter(M, x, -hd + 0.45, i + 1));
    for (const [x, z] of [[-3.6, -hd + 0.4], [-3.6, hd - 0.4], [3.6, -hd + 0.4], [3.6, 0], [-3.6, -3]]) {
      M.cyl(0.035, 0.05, 1.5, '#3b3f45', x, 0.75, z, 6); M.sphere(0.1, '#fff2c4', x, 1.55, z);
      world.glowSpots?.push([l.x + x, 1.55, l.z + z, 1.5, '#ffb867', [l.x + x, l.z + z]]);
    }
    void colC;
    sign('청계광장', '청계광장 (종로구)', ['청계천이 시작되는 청계광장이에요.\n광화문광장 앞 물길이 이 앞을 지나 동쪽으로 흘러요.', '광장 안내소에서 길을 묻는 여행자들을 도와줄 수 있어요.', '청계천은 동쪽으로 흘러\n중랑천까지 이어져요.'], -4.3, 0, -Math.PI / 2);
  },
  ddp({ M, colC, sign, add, world, l, s }) {
    ddpGarden({ M, add, world, l, s }); // 남동쪽 품 LED 장미 정원 (밤에 빛남) · 바닥 LED 점 + DDP 글씨 조형 (landmarkDetails.js)
    // 부지 앞뒤 한 칸 잔디 띠 (율곡로 쪽 · 청계천 쪽)는 비움: 나무(viewClear) · 길가 벤치 · 덤불(propClear) 없이
    for (let x = -l.hw; x <= l.hw + 1e-6; x += 1.3) for (const z of [-(l.hd + 0.5), l.hd + 0.5]) {
      const c = { x: l.x + x, z: l.z + z, r: 1.2 };
      (world.viewClear ||= []).push(c); (world.propClear ||= []).push(c);
    }
    // 서쪽 큰 몸통 → 북쪽 가장자리를 따라 동쪽으로 가늘어지는 펄빛 곡면 (밤엔 LED 타일 · 밑단 하늘빛) · 남동쪽 품은 LED 장미밭 (ddpBuilding.js)
    buildDdp({ add, world, colC, l, s });
    sign('DDP', '동대문디자인플라자 (중구)', ['은빛 곡선의 동대문디자인플라자(DDP)예요.\n밤새 불 켜진 동대문 패션타운이 바로 옆!'], -2.6, -2.1);
  },
  // ── 중구: 남산서울타워 ──
  namsan({ M, col, colC, sign, tree, l, marker, mini, world, add, s }) {
    // 타워만 T 배 (부지는 1.0 그대로) · 1.4 에서 30% 낮춤 (높이 약 22 → 15.6 · 굵기도 같은 배율이라 모양 비율 그대로 · 가까이서 꼭대기가 덜 잘리게)
    //  2026-10-31: 기둥을 DROP 만큼 짧게 (전망대 창 띠 10.5 → DECK_LEVEL · 전망대 · 안테나는 같이 내림 · tour.js 카메라 높이도 DECK_LEVEL)
    const T = 1.4 * 0.7, DROP = 10.5 - DECK_LEVEL;
    M.box(2.6 * T, 0.9 * T, 2.2 * T, '#e8e2d6', 0, 0.45 * T, 0); M.box(2.8 * T, 0.12 * T, 2.4 * T, '#b9b3a6', 0, 0.96 * T, 0);
    M.cyl(0.36 * T, 0.5 * T, (9.2 - DROP) * T, '#f4f4f2', 0, (5.5 - DROP / 2) * T, 0, 8);
    M.cyl(0.38 * T, 0.38 * T, 0.25 * T, '#e8413a', 0, 2.6 * T, 0, 8);
    M.cyl(1.05 * T, 0.85 * T, 0.75 * T, '#e9e6df', 0, (10.4 - DROP) * T, 0, 10); M.cyl(1.08 * T, 1.08 * T, 0.18 * T, '#6fa8d6', 0, (10.5 - DROP) * T, 0, 10);
    M.cyl(0.8 * T, 1.0 * T, 0.55 * T, '#dcd8cf', 0, (11.05 - DROP) * T, 0, 10);
    M.cyl(0.55 * T, 0.7 * T, 0.4 * T, '#f0ede6', 0, (11.5 - DROP) * T, 0, 8);
    for (let i = 0; i < 6; i++) M.cyl(0.1 * T, 0.12 * T, 0.7 * T, i % 2 ? '#ffffff' : '#e8413a', 0, (12.05 - DROP + i * 0.7) * T, 0, 6);
    col(-1.4 * T, 1.4 * T, -1.2 * T, 1.2 * T);
    // 전망대 엘리베이터 (서쪽 면 · 언덕길 입구 쪽): 유리문 + 위 간판 → E 로 전망대에 올라 서울 한 바퀴 (tour.js · 야경은 밤에)
    const ex = -1.3 * T - 0.03;
    M.box(0.06, 0.62, 0.7, '#8fc3e6', ex, 0.36, 0, 0, 0, 0, true); M.box(0.07, 0.04, 0.72, '#5b6670', ex, 0.36, 0, 0, 0, 0, true);
    M.box(0.07, 0.16, 0.9, '#2f3a4a', ex, 0.8, 0, 0, 0, 0, true);
    world.interactables.push({ x: l.x + ex - 0.7, z: l.z, r: 1.4, label: '🔭 전망대 올라가기', kind: 'tour', name: '남산서울타워 전망대' });
    (world.viewClear ||= []).push({ x: l.x + ex - 1.6, z: l.z, r: 2.0 }); // 엘리베이터 앞은 나무 없이 (입구에서 문이 보이게)
    // 전망대 입구 부스: 문 앞 빨간 지붕 차양 + 기둥 위 "전망대" 간판 (서쪽을 봄) · 바닥 돌판 · 양옆 동전 망원경 (노랑 · 하늘색)
    const bx0 = ex - 1.1; // 차양 바깥 끝 (기둥 줄)
    M.box(1.1, 0.03, 1.5, '#e9dcc4', ex - 0.55, 0.015, 0);
    for (const z of [-0.66, 0.66]) M.box(0.08, 1.75, 0.08, '#4a5560', bx0, 0.875, z);
    M.box(1.2, 0.08, 1.56, '#e8413a', ex - 0.55, 1.22, 0, 0, 0, 0.14); M.box(1.24, 0.04, 1.6, '#ffffff', ex - 0.55, 1.17, 0, 0, 0, 0.14);
    {
      const frame = toonMat('#4a5560'), board = new THREE.Mesh(rbox(1.4, 0.4, 0.06), [frame, frame, frame, frame, toonMat({ map: signTexture('🔭 전망대', { w: 112, h: 32, size: 17, bg: '#fffaf0', fg: '#d9342c' }) }), frame]);
      board.position.set(bx0 - 0.02, 1.62, 0); board.rotation.y = -Math.PI / 2; add(board); // 앞면(+z)이 서쪽
    }
    for (const [z, c] of [[-1.05, '#ffd23f'], [1.05, '#5cc8e8']]) {
      const x = bx0 + 0.05;
      M.cyl(0.13, 0.16, 0.06, '#4a5560', x, 0.03, z, 10); M.cyl(0.04, 0.05, 0.72, '#4a5560', x, 0.38, z, 8);
      M.box(0.26, 0.2, 0.34, c, x, 0.82, z, 0, 0, 0.18); // 망원경 머리 (서쪽으로 살짝 들림)
      for (const dz of [-0.08, 0.08]) M.cyl(0.055, 0.055, 0.1, '#2f3a4a', x - 0.15, 0.85, z + dz, 10); // 렌즈 두 개 (서쪽)
      col(x - 0.2, x + 0.15, z - 0.2, z + 0.2);
    }
    // 밤 조명: 전망대 띠를 감싸는 빛 띠가 노을이 지면 켜지고 파랑 → 보라 → 분홍으로 천천히 바뀜 (실제 N서울타워 조명처럼)
    {
      const m = basic({ color: '#7fb4ff', transparent: true, opacity: 0, depthWrite: false }); m.defines = { NO_GRADE: '' };
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1.13 * T, 1.13 * T, 0.26 * T, 28, 1, true), m);
      band.position.y = (10.5 - DROP) * T; band.visible = false; add(band);
      (world.landmarkTicks ||= []).push((dt, t) => {
        const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9);
        band.visible = k > 0.01; if (!band.visible) return;
        band.material.color.setHSL(0.6 + 0.32 * (0.5 - 0.5 * Math.cos(t * 0.3)), 0.85, 0.68); band.material.opacity = k * 0.85;
      });
    }
    // 전망대 창 띠 밤 불빛 (멀리서도 타워가 반짝이게 · 빛 번짐 점은 거리로 숨기지 않음)
    const gy = world.groundY?.(l.x, l.z) || 0;
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, x = l.x + Math.cos(a) * 1.12 * T, z = l.z + Math.sin(a) * 1.12 * T; world.glowSpots?.push([x, gy + DECK_LEVEL * T, z, 2.2, '#ffe2a0', [l.x, l.z]]); }
    // 사랑의 자물쇠: 금속 난간 + 자물쇠 수백 개 · 양 끝 자물쇠 나무 · 하트 포토존 · 전구줄 (loveLocks.js)
    buildLoveLocks({ M, add, col, colC, world, l, s });
    for (const x of [-3, -1, 1, 3]) { const c = { x: l.x + x * s, z: l.z + 2.4 * s, r: 1.5 * s }; (world.viewClear ||= []).push(c); (world.propClear ||= []).push(c); } // 자물쇠 마당엔 길가 나무 · 소품 없이
    const r = (a) => Math.sin(a * 12.9898) * 0.5 + 0.5;
    // 둘레 나무는 듬성듬성, 시청 쪽(북쪽)은 비워서 시내가 보이게
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, d = 3.4 + r(i) * (l.hw - 4);
      const x = Math.cos(a) * d, z = Math.sin(a) * d * 0.9;
      if (Math.sin(a) < -0.2) continue;
      if (Math.abs(x + l.hw) < 2.2 && Math.abs(z) < 1.4) continue;
      if (Math.abs(x + 1.2) < 2.2 && z > 2 && z < 4.6) continue; // 자물쇠 찾기 입구 자리
      if (Math.abs(x) < 3.8 && z > 1.2 && z < 3.4) continue; // 사랑의 자물쇠 마당 (난간 · 자물쇠 나무 · 하트)
      if (x > -4.4 && x < -1.2 && Math.abs(z) < 2.2) continue; // 전망대 엘리베이터 앞 (입구에서 문이 보이게)
      tree(x, z, i % 3 ? 'round' : (i % 2 ? 'pine' : 'maple'));
    }
    // 미니게임: 사랑의 자물쇠 찾기
    marker(-1.2, 2.3, 2.6);
    mini('locks', '사랑의 자물쇠 찾기', -1.2, 2.7, -1.2, 3.3, 1.7);
    sign('N서울타워', '남산서울타워 (중구)', ['남산 꼭대기의 N서울타워예요.\n언덕길을 따라 걸어 올라왔죠?', '타워 서쪽 엘리베이터로 전망대에 오르면 서울이 한눈에!\n밤에 오르면 반짝이는 서울 야경이 펼쳐져요.', '울타리엔 사랑의 자물쇠가 주렁주렁.'], -2.8, 1.6);
  },
  // ── 용산구: 남산 숲속 카페 (옛 국립중앙박물관 자리) ── namsanCafe.js
  namsan_cafe(ctx) { buildNamsanCafe(ctx); },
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
  // ── 용산구: 이태원 지구촌 축제 (퍼레이드) · 무대 · 먹거리 부스 · 입구 아치 (itaewonFestival.js · 배치 itaewonFestivalPlan.js) ──
  itaewon(ctx) { buildItaewonFestival(ctx); },
  // ── 마포구: 홍대 놀이터 (홍대 거리 서쪽 끝 · 동쪽으로 코인노래방 · 인형뽑기) ──
  hongdaePark(ctx) { buildHongdaePlayground(ctx); },
  // ── 마포구: 홍대 코인노래방 (리듬게임) · 홍대 인형뽑기 가게 (코인노래방 옆) ── 두 가게는 같은 크기 (hongdaeShops.js)
  karaoke(ctx) { buildKaraoke(ctx); },
  clawshop(ctx) { buildClawShop(ctx); },
  // ── 노원구: 도봉운전면허시험장 (카트 레이싱) ──
  //  오두막 시험장 · 주차장 · 뒤쪽 창포원 언덕은 licenseSiteScene.js (월드 좌표) · 여기는 레이싱 센터 입구 · 안내판 · 명예의 전당만
  license({ sign, marker, mini, add, l, s, world }) {
    buildLicenseSite(world);
    const at = (x, z) => [(x - l.x) / s, (z - l.z) / s]; // 월드 좌표 → 부지 기준 (배율 전)
    const [dx, dz] = at(HOUSE.doorX, HOUSE.z1 + 0.75), [rx, rz] = at(HOUSE.doorX, HOUSE.z1 + 1.5);
    marker(dx, 2.3, dz - 0.3);
    mini('racing', '레이싱 센터', dx, dz, rx, rz, 1.4); // 레이싱 리그 (src/racing) — 전체 화면 전환 · 오두막 문 앞 (부릉이 지킴)
    sign('운전면허시험장', '도봉운전면허시험장 (노원구)', ['노원구 상계동에 있는 도봉운전면허시험장이에요.\n레이싱 센터에서 카트부터 F1까지 달려 봐요!', '시험장 옆 나무 계단을 오르면 창포원이에요.'], 0, 0);
    // 명예의 전당 동상: 지난 시즌 레이싱 리그 다이아 1위 (레이싱 리그 6a) — 이름판은 서버에서 받아 바꿈 · 오두막 앞마당
    const [hx, hz] = at(56.25, -115.9);
    world.addCollider({ type: 'c', x: 56.25, z: -115.9, r: 0.5 });
    const hof = new THREE.Group(); hof.position.set(hx, 0, hz);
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
  // ── 동대문구: 농부의마켓 (과일 받기) ──
  gyeongdong(ctx) { buildGyeongdongMarket(ctx); },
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
    const HW = l.hw / (l.scale || 1), HD = l.hd / (l.scale || 1), W = HW * 2, D = HD * 2, ASPH = '#6d757f', CONC = '#c7cbd0', YEL = '#f2c230', WH = '#f4f6f8';
    // 바닥: 터미널 앞 콘크리트 계류장 + 아스팔트 유도로 · 활주로 (보도블럭 타일을 덮음)
    M.box(W, 0.03, 2.6, CONC, 0, 0.025, -HD + 1.3);
    M.box(W, 0.03, D - 2.6, ASPH, 0, 0.025, 1.3);
    for (let x = -HW + 1; x < HW; x += 1.4) M.box(0.03, 0.005, 2.6, '#b4b9bf', x, 0.042, -HD + 1.3); // 콘크리트 줄눈
    // 활주로: 가장자리 흰 선 · 가운데 점선 · 서쪽 끝 피아노 건반 · 파란 가장자리 등
    for (const z of [2.0, 3.3]) M.box(W - 0.4, 0.005, 0.06, WH, 0, 0.042, z);
    for (let x = -4.6; x < HW - 0.6; x += 1.1) M.box(0.6, 0.005, 0.07, WH, x, 0.042, 2.65);
    for (let z = 2.15; z < 3.2; z += 0.17) M.box(0.9, 0.005, 0.09, WH, -HW + 0.8, 0.042, z);
    for (let x = -HW + 0.4; x < HW; x += 1.3) for (const z of [1.85, 3.42]) { M.cyl(0.03, 0.04, 0.08, '#d9dde2', x, 0.06, z, 6); M.sphere(0.04, '#5aa8ff', x, 0.12, z); }
    // 비행기 세우는 자리: 노란 유도선 + 정지선 + 계류장 경계선
    M.box(6.6, 0.005, 0.07, YEL, 3.4, 0.042, 0.5);
    M.box(0.07, 0.005, 1.0, YEL, -0.25, 0.042, 0.5);
    M.box(W - 0.4, 0.005, 0.06, YEL, 0, 0.042, -HD + 2.62);
    M.box(W - 0.4, 0.005, 0.03, YEL, 0, 0.042, -HD + 2.72);
    // 터미널: 흰 몸체 + 유리 벽(밤에 불) + 앞으로 내민 지붕 · 파란 처마 · 기둥 · 옥상 설비
    const TX = -2.0, TZ = -2.4;
    M.box(4.4, 0.14, 1.6, '#b9c0c8', TX, 0.07, TZ);
    M.box(4.2, 1.15, 1.4, '#eef0f2', TX, 0.62, TZ);
    M.glow(4.0, 0.74, 0.04, '#7fb6dd', TX, 0.6, TZ + 0.71);
    for (let i = 0; i <= 10; i++) M.box(0.045, 0.78, 0.06, '#f7f9fa', TX - 2.0 + i * 0.4, 0.6, TZ + 0.73, 0, 0, 0, true);
    M.box(4.05, 0.05, 0.07, '#f7f9fa', TX, 0.99, TZ + 0.73, 0, 0, 0, true);
    M.box(0.6, 0.6, 0.05, '#3c4652', TX, 0.44, TZ + 0.75, 0, 0, 0, true);                    // 자동문
    M.box(4.9, 0.1, 2.15, '#ffffff', TX, 1.25, TZ + 0.3);                                    // 지붕 (앞 차양)
    M.box(4.92, 0.09, 0.06, '#2f6fd8', TX, 1.23, TZ + 1.37);                                 // 파란 처마 띠
    for (let i = 0; i < 5; i++) M.cyl(0.04, 0.04, 1.2, '#dfe3e8', TX - 2.2 + i * 1.1, 0.6, TZ + 1.25, 8);
    for (const [x, w] of [[-1.2, 0.7], [0.6, 0.5]]) M.box(w, 0.25, 0.5, '#c4cad1', TX + x, 1.42, TZ - 0.3);
    const tsg = new THREE.Mesh(rbox(1.7, 0.36, 0.06), toonMat({ map: signTexture('김포공항 GIMPO', { w: 112, h: 24, size: 12, bg: '#2f6fd8', fg: '#ffffff' }) }));
    tsg.position.set(TX, 1.5, TZ + 1.2); add(tsg);
    // 탑승교: 터미널 동쪽 끝 → 비행기 앞문 (둥근 회전실 + 관 + 다리)
    M.cyl(0.24, 0.24, 0.5, '#d4d9df', 0.95, 0.8, -1.55, 14);
    M.box(0.42, 0.42, 1.5, '#e2e6ea', 0.95, 0.82, -0.56);
    M.box(0.44, 0.06, 1.52, '#2f6fd8', 0.95, 1.03, -0.56);
    for (const z of [-1.55, -0.3]) M.box(0.08, 0.6, 0.08, '#8b939c', 0.95, 0.3, z);
    M.box(0.62, 0.42, 0.3, '#e2e6ea', 0.4, 0.82, -1.55);
    // 관제탑: 가늘어지는 기둥 + 띠 + 전망 데크 + 유리 관제실 + 지붕 · 안테나 · 빨간 등
    const CX = 3.5, CZ = -2.6;
    M.cyl(0.4, 0.45, 0.25, '#b9c0c8', CX, 0.12, CZ, 16);
    M.cyl(0.2, 0.32, 3.0, '#eef0f2', CX, 1.7, CZ, 16);
    for (const y of [1.2, 2.2]) M.cyl(0.29 - (y - 1.2) * 0.05, 0.3 - (y - 1.2) * 0.05, 0.08, '#2f6fd8', CX, y, CZ, 16);
    M.cyl(0.7, 0.36, 0.25, '#dfe3e8', CX, 3.25, CZ, 16);
    M.cyl(0.62, 0.55, 0.5, '#6fa8d6', CX, 3.62, CZ, 16);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; M.box(0.04, 0.5, 0.04, '#eef0f2', CX + Math.cos(a) * 0.6, 3.62, CZ + Math.sin(a) * 0.6, 0, 0, 0, true); }
    M.cyl(0.74, 0.7, 0.1, '#ffffff', CX, 3.92, CZ, 16);
    M.cyl(0.3, 0.45, 0.14, '#dfe3e8', CX, 4.03, CZ, 16);
    M.cyl(0.015, 0.02, 0.6, '#8b939c', CX + 0.12, 4.35, CZ, 6); M.sphere(0.05, '#ff3b30', CX + 0.12, 4.67, CZ);
    // 풍향 자루 (동쪽 끝 · 주황·흰 줄 원뿔이 바람에 펄럭이듯 비스듬)
    M.cyl(0.025, 0.03, 1.5, '#d9dde2', 6.3, 0.75, -2.9, 6);
    [['#ff7a2f', 0.13, 0.11], ['#ffffff', 0.11, 0.09], ['#ff7a2f', 0.09, 0.07]].forEach(([c, r0, r1], i) =>
      M.geom(new THREE.CylinderGeometry(r1, r0, 0.2, 10, 1, true).toNonIndexed(), c, 6.42 + i * 0.2, 1.4 - i * 0.03, -2.9, 0, 1, 1, 1, 0, -Math.PI / 2 + 0.15));
    // 수하물 견인차 + 짐 수레 둘 (비행기 동쪽)
    M.box(0.55, 0.3, 0.38, '#f2c230', 5.0, 0.25, -0.6); M.box(0.3, 0.22, 0.36, '#3c4652', 4.9, 0.5, -0.6);
    for (const x of [4.25, 3.55]) {
      M.box(0.6, 0.06, 0.42, '#8b939c', x + 0.15, 0.22, -0.6);
      [['#e8413a', 0], ['#2f6fd8', 0.2], ['#3aa86b', 0.4]].forEach(([c, dx]) => M.box(0.16, 0.18, 0.3, c, x - 0.05 + dx, 0.34, -0.6));
      for (const sx of [-0.2, 0.2]) for (const sz of [-0.2, 0.2]) M.cyl(0.06, 0.06, 0.04, '#2c3440', x + 0.15 + sx, 0.06, -0.6 + sz, 8);
    }
    for (const sx of [-0.2, 0.2]) for (const sz of [-0.2, 0.2]) M.cyl(0.07, 0.07, 0.05, '#2c3440', 5.0 + sx, 0.07, -0.6 + sz, 8);
    col(3.2, 5.35, -0.85, -0.35);
    // 주황 고깔 (비행기 날개 끝 · 엔진 앞)
    for (const [x, z] of [[2.3, -1.6], [-0.6, 0.5], [-0.6, 0.0]]) { M.geom(new THREE.ConeGeometry(0.09, 0.26, 8).toNonIndexed(), '#ff7a2f', x, 0.15, z); M.box(0.2, 0.03, 0.2, '#ff7a2f', x, 0.03, z); M.cyl(0.062, 0.07, 0.04, '#ffffff', x, 0.13, z, 8); }
    col(-4.3, 0.3, -3.3, -1.6); col(3.15, 3.85, -2.95, -2.25); col(0.7, 1.2, -1.8, -0.6);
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
  seongsu({ M, col, colC, sign, marker, mini, add, l }, L) {
    // 빨간 벽돌 공장을 고친 카페·팝업 가게 — 옷가게(shops.js)과 같은 벽돌·검은 철골·크림 간판 (shopFront.js SEONGSU)
    //  세 건물은 틈 없이 붙이고, 옷가게 서쪽 벽(아래 벽판 반폭 2.35)과는 GAP 만큼 띄움 · 뒷벽은 옷가게 뒷벽(깊이 3.4)과 한 줄
    const S = SEONGSU, s = l.scale || 1, B = L.boutique, GAP = 0.7; // 옷가게와 사이 (섬 칸)
    const E = (B.x - 2.35 - GAP - l.x) / s, BW = 1.8, cx = E - BW * 1.5; // 동쪽 끝 · 건물 폭 · 가운데 건물(POP-UP) x
    const zc = (B.z - 1.7 - l.z) / s + 0.7, zf = zc + 0.7; // 건물 가운데 · 앞면 z (깊이 1.4)
    for (const [x, w, h, name] of [[cx - BW, BW, 2.1, '카페'], [cx, BW, 2.1, 'POP-UP'], [cx + BW, BW, 2.1, '편집숍']]) { // 세 건물 같은 크기
      M.box(w, h, 1.4, S.brick, x, h / 2, zc);
      M.box(w + 0.04, 0.4, 1.44, S.brickDk, x, 0.2, zc); // 아래 벽판
      brickCourses(M, { x, z: zc, w, d: 1.4, y0: 0.4, y1: h });
      M.box(w + 0.1, 0.1, 1.5, S.steel, x, h + 0.05, zc); // 옥상 철골 테
      M.box(w * 0.7 + 0.1, 0.9, 0.05, S.steel, x, 0.7, zf); // 철골 창틀
      M.pane(w * 0.7, 0.8, 0.04, S.glass, x, 0.7, zf + 0.03);
      M.box(w * 0.7 + 0.1, 0.05, 0.3, S.steel, x, 1.2, zf + 0.13); // 창 위 철판 차양
      const sw = Math.min(1.4, w - 0.1);
      M.box(sw + 0.08, 0.38, 0.04, S.steel, x, h - 0.35, zf + 0.01);
      const sg = new THREE.Mesh(rbox(sw, 0.3, 0.05), toonMat({ map: signTexture(name, { w: 64, h: 14, size: 10, bg: S.cream, fg: S.brick }) }));
      sg.position.set(x, h - 0.35, zf + 0.05); add(sg);
    }
    col(cx - BW * 1.5 - 0.05, E, zc - 0.75, zf);
    // 앞마당: 풀과 보도블럭 경계(부지 남쪽 끝)에 풀숲 · 가운데는 비워서 도로 쪽으로 돌 징검다리
    //  양옆(카페 서쪽 · 옷가게 동쪽) 풀과 보도블럭 경계는 큰 동백 덤불 셋씩으로 가림
    const front = l.hd / s, west = -l.hw / s, bush = [], shrub = [];
    borderShrubs(col, shrub, west + 0.1, cx - 0.55, front, 0.34);
    borderShrubs(col, shrub, cx + 0.55, E, front, 0.34);
    steppingStones(M, [[cx - 0.1, front + 0.3, 0.25], [cx + 0.12, front + 0.85, 0.27], [cx - 0.08, front + 1.4, 0.24], [cx + 0.1, front + 1.95, 0.26]]);
    const ex = (B.x + B.hw - l.x) / s; // 옷가게 부지 동쪽 끝 (보도블럭 경계)
    for (const [x, sd] of [[west + 0.05, 1], [ex + 0.2, 4]]) [[-1.05, 0.42], [-0.05, 0.44], [0.95, 0.42]].forEach(([z, k], i) => camelliaBush(M, colC, bush, x, z, k, sd + i));
    leafMesh(add, bush, 'bush', 0.86); leafMesh(add, shrub, 'hedge');
    marker(cx, 2.1, 0.9);
    mini('fashion', '성수동 스트리트 스냅', cx, 1.1, cx, 1.7, 1.5);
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
  // 모델은 부지 가운데에서 서쪽으로 ASSEMBLY_SHIFT (부지 칸은 그대로): 서쪽 2호선 고가와 동쪽 마포대교 진입 차도 사이 가운데
  //  뒤(북쪽) · 양옆은 꽃 핀 동백 덤불로 두름 (seongsuYard.js) · 앞 계단 · 깃발 · 동쪽 출입구 자리(landmarkSites door)는 비움
  assembly({ M, col, colC, sign, add, world, l, g }) {
    const ox = ASSEMBLY_SHIFT;
    g.position.x += ox;
    assemblyHall({ M, add, world, l }); // 계단 · 열주 · 청동 돔 · 태극기 (landmarkDetails.js)
    col(-2.6 + ox, 2.6 + ox, -1.9, 2.0);
    const bush = [], colS = (x, z, r) => colC(x + ox, z, r);
    ASSEMBLY_BUSHES.forEach(([x, z, k], i) => camelliaBush(M, colS, bush, x, z, k, i * 3 + 1));
    leafMesh(add, bush, 'bush', 0.86);
    sign('국회의사당', '국회의사당 (영등포구)', ['초록 돔 지붕의 국회의사당이에요.\n여의도는 한강 한가운데 있는 섬이에요.', '봄이면 윤중로에 벚꽃이 가득!'], 1.8 + ox, 2.4);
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
    sign('강남역', '강남역 (강남구)', ['하루 수십만 명이 오가는 강남역 사거리예요.\n강남은 길이 바둑판처럼 반듯해요!'], -1.3, 1.3, 0, { hidden: true }); // 설명 E 가 무대 앞 유나(K-팝 입구)와 겹쳐 말을 못 걸어서 뺌
  },
  // ── 송파구: 롯데월드타워 · 석촌호수 ──
  //  롯데월드 (부지 12×11칸 · 배율 1.5 → 모델 ±4 × ±3.67): 동쪽 롯데월드타워·몰 · 서쪽 롯데월드 어드벤처 유리 돔 · 남쪽 앞마당 (석촌호수와 사이 길)
  lotte({ M, col, sign, add, tree, world }) {
    const tg = new THREE.Group(), TM = new Merger(); tg.position.set(1.85, 0, -1.25); // 타워는 가운데 기준 모델이라 따로 옮겨 그림
    lotteTower({ M: TM, add: (o) => tg.add(o) });
    tg.add(TM.build(VC)); add(tg); (world.distanceCullExempt ||= []).push(tg);
    col(1.85 - 2.1, 1.85 + 2.1, -1.25 - 2.1, -1.25 + 2.1);
    lotteAdventure({ M, add }, -2.0, -0.95, 3.6, 4.3);
    col(-3.85, -0.15, -3.15, 1.2); col(-2.95, -1.05, 1.2, 1.45);
    // 앞마당: 화단 + 벚나무 (정문·남쪽 출입구 앞은 비움)
    for (const [x, z] of [[-3.6, 2.6], [-0.4, 2.0], [1.0, 2.9], [3.5, 1.8], [3.6, 3.1]]) tree(x, z, 'maple', 0.8);
    for (const x of [-3.0, 2.6]) { M.box(1.2, 0.18, 0.5, '#c9b28a', x, 0.09, 3.2); M.box(1.1, 0.06, 0.4, '#ff9cbf', x, 0.2, 3.2); }
    sign('롯데월드', '롯데월드 (송파구)', ['123층, 555m! 우리나라에서 가장 높은 롯데월드타워예요.\n(이 섬에서도 제일 높아요)', '유리 돔 아래는 실내 놀이공원 롯데월드 어드벤처!\n남쪽 석촌호수엔 매직아일랜드 성이 떠 있어요.'], 0, 3.6);
  },
  //  석촌호수 (부지 18×15칸 · 배율 1.0 = 칸): 물·둘레 산책로 칸은 seoulMap.paintSeokchon · 서호 매직아일랜드(성·자이로드롭) + 나무다리 · 동호 러버덕 · 산책로 밖 벚나무
  seokchon({ M, col, colC, sign, tree, add, l, map, world }) {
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
    const [duckViewX, duckViewZ] = seokchonLakePoint(SEOKCHON_LAKES[1], 0, 1.08);
    world.interactables.push({
      x: l.x + duckViewX, z: l.z + duckViewZ, r: 1.5,
      label: '러버덕 바라보기', kind: 'dialog',
      name: '석촌호수 러버덕', tag: '#F3B51B',
      lines: ['물 위에 커다란 노란 러버덕이 둥둥 떠 있어요.', '복잡한 수수께끼는 잠깐 내려놓고, 오늘 서울 구경은 이 장면으로 마무리해요.'],
    });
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
  // ── 강동구: 암사동 선사유적지 (닭 몰이) ──
  amsa({ M, col, sign, marker, mini, add, world, l }) {
    // 움집 셋 (문은 대체로 남쪽 · 조금씩 돌려 자연스럽게) + 가운데 화덕 · 빗살무늬토기
    for (const [x, z, ry, s] of [[-2.2, -1.0, 0.3, 1], [-0.6, -1.4, -0.2, 0.92], [-2.0, 0.8, 0.55, 0.86]]) {
      pitHouse(M, x, z, ry, s);
      col(x - 0.75 * s, x + 0.75 * s, z - 0.75 * s, z + 0.75 * s);
    }
    campfire(M, -0.75, 0.25);
    col(-1.0, -0.5, 0.0, 0.5);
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
  // ── 용산구: 노들섬 (넓힌 한강 가운데 · 동서로 긴 섬) ── 보행교 없이 북쪽 수상택시 선착장(watertaxi.js NODEUL_PIER)으로만 오감 · 선착장에서 가운데까지 돌길
  //  서쪽 텃밭(벌레 잡기) · 동쪽 창고·나무·벤치 · 섬 둘레는 seoulMap.addIslands 타원 (크기 landmarkSites.js size)
  nodeul({ M, sign, marker, mini, tree, l, col }) {
    const crop = ['#5fae3e', '#4f9a35', '#7fcf4a'], hd = l.hd;
    // 돌길 (북쪽 선착장 → 섬 가운데) · 길 가장자리 낮은 돌 테두리
    const pz0 = -hd + 0.2, pz1 = 0.8;
    M.box(2.0, 0.04, pz1 - pz0, '#efd9b0', 0, 0.02, (pz0 + pz1) / 2);
    for (const x of [-1.05, 1.05]) M.box(0.1, 0.08, pz1 - pz0, '#d9bf91', x, 0.04, (pz0 + pz1) / 2);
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
    sign('노들섬 텃밭', '노들섬 (용산구)', ['한강 한가운데 있는 섬, 노들섬이에요.\n다리가 없어서 수상택시를 타고 북쪽 선착장으로 와요.', '텃밭에 벌레가 생겼대요! 노란 마름모에서 잡아 줘요.'], -1.5, -1.6);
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


// 비행기 (공항·하늘)
// 상점·내 집 건물 (shops.js)
Object.assign(B, SHOP_BUILDERS);
Object.assign(B, CAFE_BUILDERS);

export function makePlane(body = '#ffffff', stripe = '#2f6fd8') {
  // 둥근 동체(원통 + 늘인 공 기수 + 꼬리 원뿔) · 뒤로 젖힌 날개와 엔진 · 창문 줄 · 바퀴. 기수는 +z, 동체 가운데 높이 0.75 (조종 미니게임 좌석 기준 그대로)
  const g = new THREE.Group(), PI2 = Math.PI / 2, DARK = '#2c3440', GREY = '#c9cdd3';
  const part = (geom, color, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geom, mat(color)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
    m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
  };
  const cyl = (rt, rb, h, seg = 18) => new THREE.CylinderGeometry(rt, rb, h, seg);
  part(cyl(0.32, 0.32, 2.6), body, 0, 0.75, 0.1, PI2);                 // 동체
  part(new THREE.SphereGeometry(0.32, 18, 12), body, 0, 0.75, 1.4, 0, 0, 0, 1, 1, 1.65); // 기수
  part(cyl(0.32, 0.09, 1.0), body, 0, 0.8, -1.7, PI2, 0, 0, 1, 1, 0.85); // 꼬리 (살짝 들림)
  for (const sd of [-1, 1]) {
    box(0.02, 0.07, 3.0, stripe, sd * 0.318, 0.66, 0.0, g);           // 옆 줄무늬
    for (let z = -1.0; z <= 1.11; z += 0.21) box(0.02, 0.085, 0.075, '#33465e', sd * 0.32, 0.86, z, g); // 창문
    // 날개 (뒤로 젖힘) + 끝 윙렛
    part(new THREE.BoxGeometry(1.8, 0.06, 0.62), body, sd * 1.0, 0.6, 0.05, 0, sd * 0.38, 0);
    part(new THREE.BoxGeometry(0.05, 0.22, 0.2), stripe, sd * 1.84, 0.68, -0.3, 0, sd * 0.38, -sd * 0.25);
    // 엔진 (나셀 + 어두운 흡입구 + 받침)
    part(cyl(0.15, 0.13, 0.62), GREY, sd * 0.82, 0.43, 0.32, PI2);
    part(cyl(0.12, 0.12, 0.03), DARK, sd * 0.82, 0.43, 0.64, PI2);
    box(0.05, 0.14, 0.3, GREY, sd * 0.82, 0.55, 0.22, g);
    // 꼬리 수평 날개
    part(new THREE.BoxGeometry(0.8, 0.05, 0.36), body, sd * 0.44, 0.86, -1.85, 0, sd * 0.38, 0);
    // 주 바퀴
    box(0.04, 0.3, 0.04, DARK, sd * 0.32, 0.28, -0.05, g);
    part(cyl(0.1, 0.1, 0.09, 12), '#3a3f47', sd * 0.32, 0.11, -0.05, 0, 0, PI2);
  }
  part(new THREE.BoxGeometry(0.05, 0.62, 0.5), stripe, 0, 1.2, -1.95, -0.42);      // 수직 꼬리날개
  part(new THREE.BoxGeometry(0.4, 0.09, 0.14), DARK, 0, 0.93, 1.6, 0.55);            // 조종석 창
  box(0.02, 0.36, 0.18, '#d7dde4', -0.322, 0.78, 1.05, g);                            // 앞문 (왼쪽)
  box(0.04, 0.42, 0.04, DARK, 0, 0.3, 1.35, g);                                        // 앞바퀴
  part(cyl(0.08, 0.08, 0.07, 12), '#3a3f47', 0, 0.09, 1.35, 0, 0, PI2);
  return g;
}
