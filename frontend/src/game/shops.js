// ============================================================
//  상점·내 집 건물 겉모습 (landmarks.js 에 붙어서 지도 위에 세워짐)
//  문 앞에서 E → 가게 안 (interior.js)
//  문은 모두 남쪽(+z)을 봄
// ============================================================
import * as THREE from 'three';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toonify } from './myVehicle.js';

const W = 4.4, D = 3.4;

// 서울섬 은행 모델: seoul-building-kit-v1 의 한국은행 구 본관 (Blender 제작 · 1m 단위 · 정면 +z · 바닥 y=0)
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

// 공통 건물: 벽 · 문 · 창 · 지붕 · 차양
function building(ctx, o) {
  const { M, col, world, l } = ctx;
  const h = o.h || 2.4;
  M.box(W + 0.3, 0.2, D + 0.3, o.base || '#e8dcc8', 0, 0.1, 0);
  M.box(W, h, D, o.wall, 0, h / 2 + 0.2, 0);
  if (o.trim) M.box(W + 0.12, 0.18, D + 0.12, o.trim, 0, h + 0.2, 0);
  // 문 + 문 앞 돌계단
  M.box(1.0, 1.55, 0.12, o.door || '#c99468', 0, 0.98, D / 2 + 0.02);
  M.box(1.16, 0.08, 0.16, o.trim || '#fff8ec', 0, 1.79, D / 2 + 0.06); // 문 위 인방
  M.sphere(0.07, '#ffd166', 0.32, 0.95, D / 2 + 0.1);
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
    M.box(1.6, 0.08, 0.7, o.porch, 0, 2.0, D / 2 + 0.33, 0, 0.26);
    for (const sx of [-0.68, 0.68]) M.box(0.07, 0.3, 0.07, o.trim || '#fff8ec', sx, 1.86, D / 2 + 0.58);
  }
  col(-W / 2 - 0.15, W / 2 + 0.15, -D / 2 - 0.15, D / 2 + 0.15);
  // 문 앞에서 E → 가게 안
  const it = { x: l.x, z: l.z + D / 2 + 0.9, r: 1.5, label: o.label, kind: 'shop', shop: o.shop, ret: [l.x, l.z + D / 2 + 1.7] };
  world.interactables.push(it);
  world.shopDoors = world.shopDoors || {};
  world.shopDoors[o.shop] = it;
  return h;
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

// 앞마당 전시용 동글동글 자동차 (옆으로 긴 차 · 앞이 +x)
function toyCar(M, color, x, z, ry = 0) {
  const c = Math.cos(ry), sn = Math.sin(ry);
  const at = (dx, dz) => [x + dx * c + dz * sn, z - dx * sn + dz * c];
  const P = (dx, y, dz) => { const [px, pz] = at(dx, dz); return [px, y, pz]; };
  M.box(1.7, 0.42, 0.82, color, ...P(0, 0.5, 0), ry);
  M.box(0.95, 0.38, 0.74, color, ...P(-0.1, 0.88, 0), ry);
  for (const sx of [-1, 1]) M.box(0.4, 0.26, 0.76, '#bfe6f7', ...P(-0.1 + sx * 0.24, 0.9, 0), ry);
  const wheel = new THREE.CylinderGeometry(0.2, 0.2, 0.16, 14).rotateX(Math.PI / 2).toNonIndexed();
  for (const dx of [-0.55, 0.55]) for (const dz of [-0.42, 0.42]) M.geom(wheel, '#3b3b44', ...P(dx, 0.22, dz), ry);
  M.box(0.06, 0.12, 0.5, '#fff6dc', ...P(0.86, 0.55, 0), ry); // 전조등
}

export const SHOP_BUILDERS = {
  // ── 성동구: 성수동 편집샵 (빨간 벽돌 창고 카페 느낌) ──
  boutique(ctx) {
    const { M, add, sign } = ctx;
    building(ctx, { shop: 'boutique', label: '편집샵 들어가기', wall: '#e8957a', trim: '#fff8ec', roof: 'flat', roofCol: '#6b4f2e', door: '#3b3b44', glass: '#e6f6ff', awning: ['#7fcb98', '#ffffff'], h: 2.6 });
    for (let y = 0.5; y < 2.7; y += 0.32) M.box(W + 0.02, 0.03, D + 0.02, '#d07c62', 0, y, 0); // 벽돌 줄
    // 창 안의 마네킹
    for (const sx of [-1.45, 1.45]) { M.sphere(0.14, '#fff8ec', sx, 1.62, D / 2 - 0.15); M.cyl(0.18, 0.24, 0.5, sx < 0 ? '#ffd166' : '#c3a6ff', sx, 1.25, D / 2 - 0.15, 10); }
    signboard(add, 'SEONGSU SELECT\n성수 편집샵', { w: 3.0, h: 0.7, bg: '#3b3b44', fg: '#ffffff', y: 3.05 });
    // 옷걸이 간판
    M.cyl(0.04, 0.04, 0.9, '#3b3b44', 2.5, 2.4, D / 2 + 0.3, 6);
    sign('성수 편집샵', '성수 편집샵 (성동구)', ['성수동 카페거리 옆 편집샵이에요.\n옷을 사고, 안 입는 옷은 반값에 팔 수 있어요.'], -2.9, D / 2 + 0.9);
  },
  // ── 강남구: 압구정 성형외과 (분홍 2층 건물 · 하트 간판) ──
  clinic(ctx) {
    const { M, add, sign } = ctx;
    const h = building(ctx, { shop: 'clinic', label: '성형외과 들어가기', wall: '#ffd1dc', trim: '#ffffff', roof: 'flat', roofCol: '#ff9fb8', door: '#ffffff', glass: '#ffe9f0', h: 3.4 });
    for (const sx of [-1.45, 0, 1.45]) { M.box(0.9, 0.7, 0.08, '#ffffff', sx, 2.85, D / 2 + 0.03); M.pane(0.78, 0.58, 0.06, '#ffe9f0', sx, 2.85, D / 2 + 0.07); }
    // 2층 창 위 작은 차양
    for (const sx of [-1.45, 0, 1.45]) M.box(0.96, 0.06, 0.34, '#ff9fb8', sx, 3.27, D / 2 + 0.17, 0, 0.3);
    // 하트 간판
    const heart = new THREE.Shape();
    heart.moveTo(0, -0.35); heart.bezierCurveTo(-0.6, 0.05, -0.35, 0.5, 0, 0.25); heart.bezierCurveTo(0.35, 0.5, 0.6, 0.05, 0, -0.35);
    const hm = new THREE.Mesh(new THREE.ExtrudeGeometry(heart, { depth: 0.12, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 3 }), toonMat('#ff6b8b'));
    hm.position.set(0, h + 0.75, D / 2 - 0.2); hm.scale.setScalar(1.2); add(hm);
    signboard(add, '뷰티 성형외과', { w: 2.6, h: 0.5, bg: '#ffffff', fg: '#e0628a', y: 2.25 });
    sign('뷰티 성형외과', '뷰티 성형외과 (강남구)', ['압구정의 성형외과예요.\n눈·입·눈썹·볼을 바꿔서 새 얼굴이 될 수 있어요.'], -2.9, D / 2 + 0.9);
  },
  // ── 마포구: 홍대 미용실 (연보라 벽 · 빙글빙글 이발소 기둥) ──
  salon(ctx) {
    const { M, add, sign, world, l } = ctx;
    building(ctx, { shop: 'salon', label: '미용실 들어가기', wall: '#d8c8f5', trim: '#fff8ec', roof: 'hip', roofCol: '#8a6bc7', door: '#fff8ec', glass: '#f2ecff', awning: ['#c3a6ff', '#ffffff'] });
    // 이발소 기둥 (빨강·파랑 줄무늬가 돌아감)
    const c = document.createElement('canvas'); c.width = 32; c.height = 64;
    const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 32, 64);
    g.lineWidth = 6; ['#ff6b6b', '#7bc8f6'].forEach((col, i) => { g.strokeStyle = col; for (let y = -64; y < 128; y += 24) { g.beginPath(); g.moveTo(0, y + i * 12); g.lineTo(32, y + i * 12 + 24); g.stroke(); } });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 16), toonMat({ map: t }));
    pole.position.set(2.45, 1.4, D / 2 + 0.25); add(pole);
    M.sphere(0.2, '#ffffff', 2.45, 2.0, D / 2 + 0.25); M.sphere(0.2, '#ffffff', 2.45, 0.8, D / 2 + 0.25);
    world.spinners = world.spinners || []; world.spinners.push(t);
    signboard(add, '홍대 헤어살롱', { w: 2.6, h: 0.5, bg: '#ffffff', fg: '#8a6bc7', y: 2.62 });
    sign('홍대 헤어살롱', '홍대 헤어살롱 (마포구)', ['홍대 거리의 미용실이에요.\n머리 모양과 색을 바꿀 수 있어요. 동물 주민은 털색도!'], -2.9, D / 2 + 0.9);
    void l;
  },
  // ── 강남구: 논현동 가구점 (나무색 · 창 안에 소파) ──
  furniture(ctx) {
    const { M, add, sign } = ctx;
    building(ctx, { shop: 'furniture', label: '가구점 들어가기', wall: '#f5dcbc', trim: '#a8743f', roof: 'hip', roofCol: '#a8743f', door: '#a8743f', glass: '#fff3d6', awning: ['#ffd166', '#ffffff'] });
    for (const sx of [-1.45, 1.45]) { M.box(0.7, 0.25, 0.3, '#7fcb98', sx, 1.05, D / 2 - 0.2); M.box(0.7, 0.3, 0.1, '#7fcb98', sx, 1.25, D / 2 - 0.32); }
    signboard(add, '논현 가구점', { w: 2.6, h: 0.5, bg: '#fff6dc', fg: '#a8743f', y: 2.62 });
    // 앞에 내놓은 의자
    M.box(0.5, 0.08, 0.5, '#c99468', 2.7, 0.5, D / 2 + 0.6); M.box(0.5, 0.5, 0.08, '#c99468', 2.7, 0.75, D / 2 + 0.38);
    for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) M.box(0.06, 0.46, 0.06, '#a8743f', 2.7 + dx, 0.23, D / 2 + 0.6 + dz);
    sign('논현 가구점', '논현 가구점 (강남구)', ['논현동 가구거리의 가구점이에요.\n가구를 사서 내 집(종로)을 꾸며 보세요.'], -2.9, D / 2 + 0.9);
  },
  // ── 노원구: 부릉부릉 자동차 매장 (운전면허시험장 옆 · 파란 쇼룸 · 앞마당 전시 차) ──
  cardealer(ctx) {
    const { M, add, sign, col } = ctx;
    building(ctx, { shop: 'cardealer', label: '자동차 매장 들어가기', wall: '#dbe9f6', trim: '#ffffff', roof: 'flat', roofCol: '#3a7bd5', door: '#ffffff', glass: '#e6f6ff', awning: ['#5aa9e6', '#ffffff'], h: 2.6 });
    signboard(add, '부릉부릉 자동차', { w: 2.8, h: 0.55, bg: '#3a7bd5', fg: '#ffffff', y: 3.05 });
    // 앞마당 전시 차 (오른쪽) + 바퀴 멈춤 턱
    toyCar(M, '#ff8fa3', 3.7, 0.4, Math.PI / 2);
    M.box(1.3, 0.06, 2.2, '#f6f3ea', 3.7, 0.04, 0.4);
    col(3.15, 4.25, -0.6, 1.4);
    sign('자동차 매장', '부릉부릉 자동차 매장 (노원구)', ['운전면허시험장 옆 자동차 매장이에요.\n주민들이 직접 그린 자동차 디자인을 사고팔 수 있어요.'], -2.9, D / 2 + 0.9);
  },
  // ── 종로구: 흥인지문 옆 내 집 (분홍 지붕 · 굴뚝 · 우체통) ──
  myhome(ctx) {
    const { M, add, sign, world } = ctx;
    building(ctx, { shop: 'home', label: '내 집 들어가기', wall: '#fff8ec', trim: '#ff8fa3', roof: 'hip', roofCol: '#ff8fa3', door: '#c99468', glass: '#bfe6f7', porch: '#ff8fa3' });
    M.box(0.4, 1.0, 0.4, '#c99468', 1.2, 3.6, -0.6); // 굴뚝
    // 우체통 + 이름표 (이름은 들어올 때 바꿈)
    M.cyl(0.05, 0.05, 0.9, '#c99468', -2.6, 0.45, D / 2 + 0.7, 6);
    M.box(0.45, 0.32, 0.3, '#ff8fa3', -2.6, 1.0, D / 2 + 0.7);
    const plate = signboard(add, '우리 집', { w: 1.8, h: 0.42, y: 2.62 });
    world.homePlate = plate;
    // 꽃밭
    for (let i = 0; i < 6; i++) M.sphere(0.13, ['#ff8fa3', '#ffd166', '#ffffff'][i % 3], -2.1 + i * 0.25 + (i > 2 ? 3.0 : 0), 0.3, D / 2 + 0.35);
    sign('내 집', '내 집 (종로구)', ['흥인지문 옆, 서울섬에서 내 집이에요.\n가구점에서 산 가구를 놓고 옷장에서 옷을 갈아입을 수 있어요.'], 2.9, D / 2 + 0.9);
  },
  // ── 중구: 서울섬 은행 (한국은행 구 본관 모델 · 네 모서리 돔 · 가운데 현관) ──
  bank(ctx) {
    const { add, sign, col, world, l } = ctx;
    const k = BANK_SCALE, hw = 15.4 * k, back = 8.9 * k, face = 8.6 * k, porch = 11 * k;
    col(-hw, hw, -back, face);
    // 문 앞에서 E → 은행 안 (모델에 문 동작은 없어서 현관 앞 자리로 둠)
    const it = { x: l.x, z: l.z + porch + 0.7, r: 1.5, label: '서울섬 은행 들어가기', kind: 'shop', shop: 'bank', ret: [l.x, l.z + porch + 1.5] };
    world.interactables.push(it);
    world.shopDoors = world.shopDoors || {};
    world.shopDoors.bank = it;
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
    signboard(add, '서울섬 은행', { w: 1.5, h: 0.34, bg: '#3b4a6b', fg: '#ffe9a8', y: 4.4 * k, z: porch + 0.04 });
    sign('서울섬 은행', '서울섬 은행 (중구)', ['한국은행 구 본관을 닮은 서울섬 은행이에요.\n매일 밤 9시에 모두 같이 로또를 추첨해요. 대출 창구도 곧 열려요.'], -1.7, porch + 0.9);
  },
};
