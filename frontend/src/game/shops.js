// ============================================================
//  상점 건물 겉모습 (landmarks.js 에 붙어서 지도 위에 세워짐)
//  문 앞에서 E → 가게 안 (interior.js)
//  문은 모두 남쪽(+z)을 봄
// ============================================================
import * as THREE from 'three';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toonify } from './myVehicle.js';
import { addBuildingAsset } from './seoulBuildingModels.js';
import { shopFront, easel, wateringCan, planterBox, gumball, basket, cart, bunting, SEONGSU, brickCourses, FRONTS } from './shopFront.js';
import { buildBankPlaza } from './bankPlaza.js';
import { buildNoryangjinStreet } from './noryangjinStreet.js';

const W = 4.4, D = 3.4;

// 동글서울 은행 모델: seoul-building-kit-v1 의 한국은행 구 본관 (Blender 제작 · 1m 단위 · 정면 +z · 바닥 y=0)
//  원본은 폭 30.8m 라 섬 크기로 줄임. 부지·나무·가로등(GEO-SITE*)과 실제 은행 이름 글자(GEO-BRANDING)는 빼고
//  건물(GEO-BUILDING*)만 씀 — 바닥 광장과 간판은 게임이 그림
const BANK_GLB = `${import.meta.env.BASE_URL}models/bank_of_korea.glb`;
const BANK_SCALE = 0.21;
let bankModel = null;
function loadBankModel() {
  return (bankModel ??= new GLTFLoader().loadAsync(BANK_GLB).then(({ scene }) => {
    const drop = [];
    scene.traverse((o) => { if (o.isMesh && !o.name.startsWith('GEO-BUILDING')) drop.push(o); });
    for (const o of drop) o.removeFromParent();
    toonify(scene);
    scene.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
    scene.scale.setScalar(BANK_SCALE);
    return scene;
  }));
}

function signboard(add, text, { w = 3.0, h = 0.6, bg = '#fff6dc', fg = '#6b4f2e', y = 2.7, z = D / 2 + 0.08 } = {}) {
  const tex = signTexture(text, { w: Math.round(w * 40), h: Math.round(h * 40), size: Math.round(h * 24), bg, fg });
  const wood = toonMat('#e9b98f');
  const m = new THREE.Mesh(rbox(w, h, 0.12), [wood, wood, wood, wood, toonMat({ map: tex }), wood]);
  m.position.set(0, y, z);
  add(m);
  return m;
}

// Blender 외관에서도 기존 가게 내부와 돌아올 위치를 연결한다.
//  dx·dz 는 배율 전 값 (l.door 는 이미 배율이 곱해져 있어 넘기면 두 번 커짐) · 모델 현관 바로 앞에 둬야 입구에 서서 잡힘
function registerDoor(world, l, shop, label, dx, dz, { mapSearch = true } = {}) {
  const s = l.scale || 1; // 랜드마크 크기 배율 (landmarkSites.js)
  const it = { x: l.x + dx * s, z: l.z + dz * s, r: 1.5, label, kind: 'shop', shop, mapSearch, ret: [l.x + dx * s, l.z + dz * s + 0.8] };
  world.interactables.push(it);
  world.shopDoors ||= {};
  world.shopDoors[shop] = it;
}

// 공통 건물: 벽 · 문 · 창 · 지붕 · 차양
function building(ctx, o) {
  const { M, col, world, l } = ctx;
  const h = o.h || 2.6; // 문(1.85)이 주민 키 1.7 보다 높고 그 위로 처마·이름판이 들어갈 벽 높이
  M.box(W + 0.3, 0.2, D + 0.3, o.base || '#e8dcc8', 0, 0.1, 0);
  M.box(W, h, D, o.wall, 0, h / 2 + 0.2, 0);
  if (o.trim) M.box(W + 0.12, 0.18, D + 0.12, o.trim, 0, h + 0.2, 0);
  // 문 + 문 앞 돌계단
  M.box(1.0, 1.85, 0.12, o.door || '#c99468', 0, 1.13, D / 2 + 0.02);
  M.box(1.16, 0.08, 0.16, o.trim || '#fff8ec', 0, 2.09, D / 2 + 0.06); // 문 위 인방
  M.sphere(0.07, '#ffd166', 0.32, 1.1, D / 2 + 0.1);
  M.box(1.5, 0.1, 0.42, '#d9ccb4', 0, 0.05, D / 2 + 0.36);
  // 창문 (양옆): 흰 창틀 + 창살 · 창턱 · 밤에 불 켜지는 유리
  for (const sx of [-1, 1]) {
    M.box(1.0, 0.9, 0.08, '#ffffff', sx * 1.45, 1.35, D / 2 + 0.03);
    M.pane(0.86, 0.76, 0.06, o.glass || '#bfe6f7', sx * 1.45, 1.35, D / 2 + 0.07);
  }
  // 지붕
  if (o.roof === 'hip') {
    M.geom(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4).toNonIndexed(), o.roofCol, 0, h + 0.2 + 0.7, 0, 0, (W + 0.9) * 0.72, 1.4, (D + 0.9) * 0.72);
  } else if (o.roof === 'flat') {
    M.box(W + 0.3, 0.25, D + 0.3, o.roofCol, 0, h + 0.33, 0);
  }
  // 차양
  if (o.awning) {
    const aw = new THREE.Mesh(rbox(W - 0.3, 0.08, 0.9), toonMat({ map: stripeTex(o.awning[0], o.awning[1]) }));
    aw.position.set(0, 2.15, D / 2 + 0.45); aw.rotation.x = 0.28; ctx.add(aw);
  } else if (o.porch) {
    // 차양 대신 문 위 작은 지붕 (집)
    M.box(1.6, 0.08, 0.7, o.porch, 0, 2.3, D / 2 + 0.33, 0, 0.26);
    for (const sx of [-0.68, 0.68]) M.box(0.07, 0.3, 0.07, o.trim || '#fff8ec', sx, 2.16, D / 2 + 0.58);
  }
  col(-W / 2 - 0.15, W / 2 + 0.15, -D / 2 - 0.15, D / 2 + 0.15);
  // 문 앞에서 E → 가게 안
  const s = l.scale || 1;
  const it = { x: l.x, z: l.z + (D / 2 + 0.9) * s, r: 1.5, label: o.label, kind: 'shop', shop: o.shop, ret: [l.x, l.z + (D / 2 + 0.9) * s + 0.8] };
  world.interactables.push(it);
  world.shopDoors = world.shopDoors || {};
  world.shopDoors[o.shop] = it;
  return h;
}

// 동숲 상점 느낌 가게 (shopFront.js): 금속 박공지붕 · 아치 간판 · 차양 · 쌍여닫이 문 · 데크
//  부지·충돌체·문 앞 E 자리는 building() 과 같음 (문 = 정면 가운데, E = 정면 앞 0.9)
function acShop(ctx, o) {
  const { M, add, col, world, l } = ctx;
  shopFront(M, add, { w: W, d: D, ...o });
  col(-W / 2 - 0.15, W / 2 + 0.15, -D / 2 - 0.15, D / 2 + 0.15);
  const s = l.scale || 1;
  const it = { x: l.x, z: l.z + (D / 2 + 0.9) * s, r: 1.5, label: o.label, kind: 'shop', shop: o.shop, ret: [l.x, l.z + (D / 2 + 0.9) * s + 0.8] };
  world.interactables.push(it);
  world.shopDoors = world.shopDoors || {};
  world.shopDoors[o.shop] = it;
}

const stripeCache = {};
function stripeTex(a, b) {
  const key = a + b;
  if (stripeCache[key]) return stripeCache[key];
  const c = document.createElement('canvas'); c.width = 64; c.height = 16;
  const g = c.getContext('2d');
  for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * 16, 0, 16, 16); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1);
  return (stripeCache[key] = t);
}

export const SHOP_BUILDERS = {
  noryangjin(ctx) {
    addBuildingAsset(ctx, 'noryangjin');
    registerDoor(ctx.world, ctx.l, 'noryangjin', '노량진 수산시장 들어가기', 0, 1.67, { mapSearch: false }); // 명소 핀만 검색에 노출하고, 실제 입구 상호작용은 유지
    ctx.sign('노량진수산시장', '노량진수산시장 (동작구)', ['활어 판매장과 2층 전망 통로를 둘러보세요.'], -3.5, 2);
    buildNoryangjinStreet(ctx.world); // 문 앞 새벽 시장 골목 (노점 · 수조 · 어상자 · 그물 · 갈매기)
  },
  // ── 성동구: 성수동 옷가게 (카페거리와 같은 붉은 벽돌 창고 · 검은 철골 · 담쟁이 · 문 앞 뽑기 기계·장바구니·카트) ──
  boutique(ctx) {
    const { M, add, sign, colC } = ctx;
    acShop(ctx, {
      shop: 'boutique', label: '옷가게 들어가기', wall: SEONGSU.brick, wainscot: SEONGSU.brickDk, roof: SEONGSU.roof, seam: SEONGSU.steel,
      ...FRONTS.boutique, vines: true, bunting: false,
      sign: { text: 'SEONGSU CLOTHES\n성수 옷가게', bg: SEONGSU.cream, fg: SEONGSU.brick, rim: SEONGSU.steel, w: 2.9, h: 1.05 },
      items: [[['#ffd166', 'tall'], ['#fff8ec', 'ball'], ['#7bc8f6', 'box']], [['#c3a6ff', 'tall'], ['#ff8fa3', 'box'], ['#fff8ec', 'ball']]],
    });
    brickCourses(M, { w: W, d: D, y0: 0.75, y1: 2.5 }); // 아래 벽판(0.2~0.75) 위로 줄눈
    // 창 안의 마네킹 (머리 + 원피스)
    for (const sx of [-1.45, 1.45]) { M.sphere(0.13, '#fff8ec', sx, 1.72, D / 2 - 0.2); M.cyl(0.16, 0.26, 0.55, sx < 0 ? '#ffd166' : '#c3a6ff', sx, 1.35, D / 2 - 0.2, 10); }
    // 문 앞: 뽑기 기계 · 물뿌리개 튤립 · 노란·분홍 장바구니 · 카트 · 칠판
    gumball(M, { x: -2.55, z: D / 2 + 0.55, col: '#ff8fa3', add }); colC(-2.55, D / 2 + 0.55, 0.25);
    wateringCan(M, { x: -1.0, z: D / 2 + 0.6 });
    basket(M, { x: 1.55, z: D / 2 + 1.25, col: '#ffd166' }); basket(M, { x: 1.95, z: D / 2 + 1.35, col: '#ff8fa3' });
    cart(M, { x: 2.0, z: D / 2 + 0.55, ry: -0.4, y: 0.145 }); // 데크 위 (데크 윗면 0.145) colC(2.0, D / 2 + 0.55, 0.3); // 데크 오른쪽 끝 (동쪽 경계는 동백 덤불 자리)
    easel(M, add, { x: 1.1, z: D / 2 + 0.5, text: '새 옷\n들어왔어요!' });
    // 문 앞 잔디는 비움: 길가 가로등 · 꽃 없는 덤불이 가게 정면(첫 튜토리얼 '짜잔' 컷)을 가렸음 (1102) · 동쪽 동백 덤불은 그대로
    //  그 자리 것만 빼고 다른 데로 옮기지 않음 (섬의 다른 가로등 · 덤불 자리는 그대로): lampClear → world.buildLamps · bushClear → props.js
    const door = ctx.world.interactables.find((it) => it.shop === 'boutique');
    if (door) { const c = { x: door.x + 0.5, z: door.z + 2.2, r: 1.6 }; (ctx.world.lampClear ||= []).push(c); (ctx.world.bushClear ||= []).push(c); }
    sign('성수 옷가게', '성수 옷가게 (성동구)', ['성수동 카페거리 옆 옷가게예요.\n옷을 사고, 안 입는 옷은 반값에 팔 수 있어요.'], -2.9, D / 2 + 0.9);
  },
  // ── 강남구: 뷰티 성형외과 (연분홍 벽 · 민트 금속 지붕 · 하트 아치 간판 · 분홍 줄무늬 차양 · 옆으로 내민 십자 간판 · 문 앞 전신 거울) ──
  clinic(ctx) {
    const { M, add, sign, colC } = ctx;
    acShop(ctx, {
      shop: 'clinic', label: '성형외과 들어가기', wall: '#fbdde3', wainscot: '#f2b9c5', roof: '#79c6b4', seam: '#4f9d8b', ...FRONTS.clinic,
      bunting: false,
      sign: { text: '뷰티 성형외과', bg: '#fffafa', fg: '#d9587a', rim: '#d9587a', deco: '♥ ✿ ♥', w: 2.7, h: 1.05 },
    });
    // 처마 밑 하트 줄 (가구점 깃발 줄 대신)
    for (let i = 0; i < 9; i++) {
      const x = -1.9 + i * 0.475, y = 2.4 - 0.12 * Math.sin((i / 8) * Math.PI);
      M.sphere(0.06, i % 2 ? '#ffffff' : '#ff8fa3', x - 0.035, y, D / 2 + 0.12); M.sphere(0.06, i % 2 ? '#ffffff' : '#ff8fa3', x + 0.035, y, D / 2 + 0.12);
      M.box(0.085, 0.085, 0.06, i % 2 ? '#ffffff' : '#ff8fa3', x, y - 0.05, D / 2 + 0.12, 0, 0, Math.PI / 4);
    }
    // 오른쪽 모서리에 옆으로 내민 십자 간판 (약국·병원 간판처럼 길 따라 걸어오며 보임)
    const px = W / 2 + 0.42, py = 1.95, pz = D / 2 - 0.25;
    M.box(0.5, 0.05, 0.05, '#55504a', W / 2 + 0.22, py + 0.36, pz);
    for (const dz of [-0.2, 0.2]) M.box(0.02, 0.1, 0.02, '#55504a', px, py + 0.3, pz + dz);
    M.box(0.08, 0.56, 0.56, '#fffafa', px, py, pz);
    for (const sx of [-1, 1]) { M.box(0.03, 0.38, 0.12, '#ff6b81', px + sx * 0.045, py, pz); M.box(0.03, 0.12, 0.38, '#ff6b81', px + sx * 0.045, py, pz); }
    // 문 앞: 칠판 · 꽃 상자 · 분홍 전신 거울 · 하얀 화분
    easel(M, add, { x: 1.15, z: D / 2 + 0.5, text: '오늘의\n새 얼굴!' });
    planterBox(M, { x: -2.55, z: D / 2 + 0.55, w: 0.8, col: '#f2b9c5' }); colC(-2.55, D / 2 + 0.55, 0.3);
    const mx = 2.7, mz = D / 2 + 0.6;
    M.box(0.6, 0.06, 0.3, '#d9587a', mx, 0.03, mz);
    for (const sx of [-1, 1]) M.box(0.05, 1.05, 0.05, '#d9587a', mx + sx * 0.3, 0.55, mz);
    M.sphere(1, '#ff8fa3', mx, 1.0, mz, 0.3, 0.46, 0.05);
    M.sphere(1, '#e6f6ff', mx, 1.0, mz + 0.03, 0.24, 0.39, 0.03);
    M.box(0.06, 0.2, 0.02, '#ffffff', mx - 0.08, 1.1, mz + 0.06, 0, 0, 0.5); // 거울 반짝
    colC(mx, mz, 0.3);
    M.cyl(0.16, 0.12, 0.3, '#ffffff', -1.05, 0.15, D / 2 + 0.6, 12);
    for (const [dx, dz, c] of [[-0.05, -0.04, '#ff8fa3'], [0.05, 0, '#ffffff'], [0, 0.06, '#ff6b81']]) { M.box(0.02, 0.28, 0.02, '#5aa452', -1.05 + dx, 0.44, D / 2 + 0.6 + dz); M.sphere(0.06, c, -1.05 + dx, 0.6, D / 2 + 0.6 + dz, 1, 1.2, 1); }
    sign('뷰티 성형외과', '뷰티 성형외과 (강남구)', ['강남의 성형외과예요.\n여기서만 파는 눈·코·입으로 새 얼굴이 될 수 있어요.'], -2.9, D / 2 + 0.9);
  },
  // ── 마포구: 홍대 미용실 (연보라 벽 · 보라 금속 지붕 · 가위 아치 간판 · 보라 줄무늬 차양 · 깃발 줄 · 옆으로 내민 이발소 기둥) ──
  salon(ctx) {
    const { M, add, sign, world, l, colC } = ctx;
    acShop(ctx, {
      shop: 'salon', label: '미용실 들어가기', wall: '#e9e0ff', wainscot: '#cdb8f5', roof: '#6f5aa8', seam: '#4f3f80', ...FRONTS.salon,
      bunting: false,
      sign: { text: '홍대 미용실', bg: '#ffffff', fg: '#8a6bc7', rim: '#8a6bc7', deco: '✂ ✿ ✂', w: 2.7, h: 1.05 },
    });
    bunting(M, { x0: -W / 2 + 0.1, x1: W / 2 - 0.1, y: 2.38, z: D / 2 + 0.12, colors: ['#c3a6ff', '#ffffff', '#ff8fa3', '#7bc8f6'] });
    // 오른쪽 옆벽에 내민 이발소 기둥 (빨강·파랑 줄무늬가 돌아감 · 길 따라 걸어오며 보임)
    const px = W / 2 + 0.3, pz = D / 2 - 0.25;
    const c = document.createElement('canvas'); c.width = 32; c.height = 64;
    const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 32, 64);
    g.lineWidth = 6; ['#ff6b6b', '#7bc8f6'].forEach((col, i) => { g.strokeStyle = col; for (let y = -64; y < 128; y += 24) { g.beginPath(); g.moveTo(0, y + i * 12); g.lineTo(32, y + i * 12 + 24); g.stroke(); } });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 16), toonMat({ map: t }));
    pole.position.set(px, 1.5, pz); add(pole);
    M.sphere(0.2, '#ffffff', px, 2.1, pz); M.sphere(0.2, '#ffffff', px, 0.9, pz);
    for (const y of [2.1, 0.9]) M.box(0.3, 0.06, 0.06, '#55504a', W / 2 + 0.1, y, pz); // 벽 받침
    colC(px, pz, 0.2);
    world.spinners = world.spinners || []; world.spinners.push(t);
    // 문 앞: 칠판 · 꽃 상자 · 물뿌리개 튤립 · 기다리는 손님 보라 벤치
    easel(M, add, { x: 1.15, z: D / 2 + 0.5, text: '오늘의\n새 머리!' });
    planterBox(M, { x: -2.55, z: D / 2 + 0.55, w: 0.8, col: '#cdb8f5' }); colC(-2.55, D / 2 + 0.55, 0.3);
    wateringCan(M, { x: -1.05, z: D / 2 + 0.6, col: '#8a6bc7' });
    const bx = 2.55, bz = D / 2 + 0.75;
    M.box(0.9, 0.08, 0.36, '#c3a6ff', bx, 0.45, bz); M.box(0.9, 0.36, 0.06, '#c3a6ff', bx, 0.68, bz - 0.17);
    for (const dx of [-0.38, 0.38]) M.box(0.06, 0.42, 0.3, '#8a6bc7', bx + dx, 0.21, bz);
    colC(bx, bz, 0.4);
    // 입구 앞 (부지 앞 끝에서 남쪽 철길 쪽으로 3칸): 섬을 짓는 동안 나무·길가 소품이 문과 간판을 가리지 않게 비움 (장식 충돌체 → 다 지은 뒤엔 사람이 지나감)
    world.addCollider({ type: 'r', x0: l.x - l.hw, x1: l.x + l.hw, z0: l.z + l.hd, z1: l.z + l.hd + 3, decor: true });
    sign('홍대 미용실', '홍대 미용실 (마포구)', ['홍대 거리의 미용실이에요.\n머리 모양과 색을 바꿀 수 있어요. 동물 주민은 털색도!'], -2.9, D / 2 + 0.9);
  },
  // ── 강남구: 논현동 가구점 (노란 벽 · 파란 금속 지붕 · 아치 간판 · 깃발 줄 · 나무 데크 · 창 안에 소파) ──
  furniture(ctx) {
    const { M, add, sign, colC } = ctx;
    acShop(ctx, {
      shop: 'furniture', label: '가구점 들어가기', wall: '#f3d08a', wainscot: '#e3b468', roof: '#4a69b8', seam: '#344f8f', ...FRONTS.furniture,
      sign: { text: '논현 가구점', bg: '#fff6e2', fg: '#a9473a', rim: '#a9473a', deco: '♣ ✿ ♣', w: 2.6, h: 1.05 },
      items: [[['#ffd166', 'ball']], [['#c99468', 'tall']]],
    });
    // 창 안의 소파
    for (const sx of [-1.45, 1.45]) { M.box(0.75, 0.25, 0.3, '#7fcb98', sx, 0.95, D / 2 - 0.2); M.box(0.75, 0.32, 0.1, '#7fcb98', sx, 1.18, D / 2 - 0.32); for (const s of [-1, 1]) M.box(0.1, 0.32, 0.3, '#6bb886', sx + s * 0.38, 1.02, D / 2 - 0.2); }
    // 문 앞: 칠판 · 물뿌리개 튤립 · 꽃 상자 · 내놓은 나무 의자
    easel(M, add, { x: 1.15, z: D / 2 + 0.5, text: '오늘의\n가구!' });
    wateringCan(M, { x: -1.05, z: D / 2 + 0.6, col: '#4f8f6a' });
    planterBox(M, { x: -2.55, z: D / 2 + 0.55, w: 0.8 }); colC(-2.55, D / 2 + 0.55, 0.3);
    M.box(0.5, 0.08, 0.5, '#c99468', 2.7, 0.5, D / 2 + 0.6); M.box(0.5, 0.5, 0.08, '#c99468', 2.7, 0.75, D / 2 + 0.38);
    for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) M.box(0.06, 0.46, 0.06, '#a8743f', 2.7 + dx, 0.23, D / 2 + 0.6 + dz);
    colC(2.7, D / 2 + 0.6, 0.3);
    sign('논현 가구점', '논현 가구점 (강남구)', ['논현동 가구거리의 가구점이에요.\n가구를 사서 내 집(종로)을 꾸며 보세요.'], -2.9, D / 2 + 0.9);
  },
  // ── 강남구: 논현 홈데코 (가구점 서쪽 길 건너 · 민트 벽 · 테라코타 지붕 · 창 안에 벽지 견본 · 문 앞 페인트 통) ──
  homedecor(ctx) {
    const { M, add, sign, colC, world, l } = ctx;
    // 부지 앞 (남쪽 3칸 · 양옆 1칸 더): 흩뿌린 나무가 문 · 간판을 가리지 않게 비움 (미용실과 같은 장식 충돌체 → 다 지은 뒤엔 사람이 지나감)
    world.addCollider({ type: 'r', x0: l.x - l.hw - 1, x1: l.x + l.hw + 1, z0: l.z + l.hd, z1: l.z + l.hd + 3, decor: true });
    acShop(ctx, {
      shop: 'homedecor', label: '홈데코 들어가기', wall: '#cfeee2', wainscot: '#a9d9c6', roof: '#c8664f', seam: '#9e4c3a', ...FRONTS.homedecor,
      sign: { text: '논현 홈데코', bg: '#ffffff', fg: '#3f7d6e', rim: '#3f7d6e', deco: '◆ 🎨 ◆', w: 2.6, h: 1.05 },
      items: [[['#ff8fa3', 'tall'], ['#ffd166', 'tall']], [['#7fb3d5', 'tall'], ['#b39ddb', 'tall']]],
    });
    // 창 안의 벽지 견본 띠 (여러 색 세로 줄)
    ['#fde8ec', '#fff1b8', '#e3f6ec', '#e6f1fb', '#ece3fb'].forEach((c, i) => { for (const sx of [-1.45, 1.45]) M.box(0.14, 0.7, 0.04, c, sx - 0.3 + i * 0.15, 1.35, D / 2 - 0.25); });
    // 문 앞: 칠판 · 페인트 통 셋 · 둥근 붓 · 바닥재 견본 판
    easel(M, add, { x: 1.15, z: D / 2 + 0.5, text: '오늘의\n벽지!' });
    [['#ff8fa3', -1.3], ['#7fb3d5', -0.95], ['#ffd166', -1.12]].forEach(([c, x], i) => {
      const z = D / 2 + 0.55 + (i === 2 ? 0.28 : 0);
      M.cyl(0.14, 0.14, 0.26, '#d9dde2', x, 0.13, z, 14); M.cyl(0.13, 0.13, 0.02, c, x, 0.27, z, 14);
    });
    M.box(0.05, 0.42, 0.05, '#c99468', -0.62, 0.38, D / 2 + 0.62, 0.35, 0, 0.25); M.box(0.12, 0.12, 0.08, '#3f7d6e', -0.55, 0.12, D / 2 + 0.62);
    planterBox(M, { x: -2.55, z: D / 2 + 0.55, w: 0.8, col: '#a9d9c6' }); colC(-2.55, D / 2 + 0.55, 0.3);
    ['#e9c99a', '#cbd3d8', '#a9746e'].forEach((c, i) => M.box(0.6, 0.04 + i * 0.002, 0.3, c, 2.7, 0.1 + i * 0.05, D / 2 + 0.55 + (i - 1) * 0.06, 0, 0.15 * (i - 1), 0));
    colC(2.7, D / 2 + 0.55, 0.3);
    sign('논현 홈데코', '논현 홈데코 (강남구)', ['논현 가구점 옆 집 꾸미기 가게예요.\n내 단독주택 외관 · 집 안 벽지 · 바닥을 바꿀 수 있어요.'], -2.9, D / 2 + 0.9);
  },
  // ── 노원구: 부릉부릉 자동차 매장 (VOVOL 전시장 GLB · 전시 차량 포함) ──
  cardealer(ctx) {
    const { sign, world, l } = ctx;
    addBuildingAsset(ctx, 'cardealer');
    registerDoor(world, l, 'cardealer', '자동차 매장 들어가기', -1.615, 1.53); // 모델 왼쪽 로비 계단 앞
    sign('자동차 매장', '부릉부릉 자동차 매장 (노원구)', ['운전면허시험장 옆 VOVOL 전시장이에요.\n주민들이 직접 그린 자동차 디자인을 사고팔 수 있어요.'], -3.6, D / 2 + 0.9);
  },
  // ── 영등포구 여의도: 동글서울 은행 (한국은행 구 본관 모델 · 네 모서리 돔 · 가운데 현관) ──
  bank(ctx) {
    const { add, sign, col, world, l } = ctx;
    const k = BANK_SCALE, hw = 15.4 * k, back = 8.9 * k, face = 8.6 * k, porch = 11 * k;
    col(-hw, hw, -back, face);
    // 문 앞에서 E → 은행 안 (모델에 문 동작은 없어서 현관 앞 자리로 둠)
    const s = l.scale || 1;
    const it = { x: l.x, z: l.z + (porch + 0.7) * s, r: 1.5, label: '동글서울 은행 들어가기', kind: 'shop', shop: 'bank', ret: [l.x, l.z + (porch + 0.7) * s + 0.8] };
    world.interactables.push(it);
    // 첫 튜토리얼 로또 장면: 현관을 비스듬히 바라보는 카메라 앞의 벚나무를 비움.
    (world.viewClear ||= []).push(
      { x: it.x - 2.2, z: it.z + 5.2, r: 3 },
      { x: it.x - 1.2, z: it.z + 3.6, r: 2.5 },
    );
    world.shopDoors = world.shopDoors || {};
    world.shopDoors.bank = it;
    buildBankPlaza(world); // 문 앞 금융가 광장 (대칭 화단 · 가로등 · 엽전 조형물 · ATM · 수송차)
    // 모델을 받기 전(또는 못 받았을 때) 보이는 자리 건물: 같은 크기의 돌 상자 + 지붕
    const stand = new THREE.Group();
    const body = new THREE.Mesh(rbox(hw * 2, 10.2 * k, back + face), toonMat('#efe6d2'));
    body.position.set(0, 5.1 * k, (face - back) / 2);
    const roof = new THREE.Mesh(rbox(hw * 2 + 0.1, 0.3, back + face + 0.1), toonMat('#5f8f8f'));
    roof.position.set(0, 10.2 * k + 0.15, (face - back) / 2);
    stand.add(body, roof); add(stand);
    loadBankModel().then((model) => { stand.removeFromParent(); add(model.clone()); })
      .catch((e) => console.warn('은행 모델을 불러오지 못해 자리 건물로 둡니다', e));
    // 현관 위 간판 (모델의 실제 은행 이름 글자는 빼고 섬 이름으로)
    signboard(add, '동글서울 은행', { w: 1.5, h: 0.34, bg: '#3b4a6b', fg: '#ffe9a8', y: 4.4 * k, z: porch + 0.04 });
    sign('동글서울 은행', '동글서울 은행 (영등포구)', ['여의도 한가운데, 한국은행 구 본관을 닮은 동글서울 은행이에요.\n매일 오후 5시에 로또를 추첨하고, 당첨금은 은행 창구에서 받아요. 집을 살 때 모자란 냥은 대출도 돼요.'], -1.7, porch + 0.9);
  },
};
