// ============================================================
//  가게 안 · 내 집 안 장면
//  - 문에서 E → 이 장면으로 바뀜 (engine.js 의 mode 'interior')
//  - 주인에게 E → 대화 후 사고팔기 창 (React), 문 앞 발판에서 E → 밖으로
//  - 내 집: 옷장에서 E → 옷 갈아입기, 🛋 가구 배치 → 놓기·옮기기·돌리기
//  - 넓힌 단독주택 (homeSites.js levels): 단계마다 방이 넓어지고 4단계부터 2층 — 계단 E 로 오르내림
//    2층 방은 같은 장면에서 x 로 FLOOR2_X 만큼 옆에 지음 (카메라 먼 거리 · 다른 주민 숨김 거리 밖 → 서로 안 보임 · 같은 방 주민 동기화는 그대로)
// ============================================================
import { assignFish, isAquarium } from './aquariumSwim.js';
import * as THREE from 'three';
import { Avatar, npcLook } from './character.js';
import { box } from './world.js';
import { loadShowroomDisplayCar } from './seoulBuildingModels.js';
import { toonMat, basic, blobShadow } from './toon.js';
import { plankTexture, signTexture } from './textures.js';
import { makeFurniture, ghostOf } from './furniture.js';
import { wallGap, seatsOf, surfaceUnder, WALL_REACH, RUG } from './furnitureMount.js';
import { ITEMS } from '../data/catalog.js';
import { layoutError } from './placementRules.js';
import { DEMO_PROPERTIES, SERVER_CENTER_LIMITS, clampPlacementCenter, findFreePlacement, fitShelf, movePlacement, placementError } from './propertyDemo.js';
import { InteriorView } from './interiorCamera.js';
import { spinMirror, releaseMirror, faceFront, stepMirror } from './mirrorSpin.js';
import { moveDir } from './followCamera.js';
import { entranceWall } from './interiorEntrance.js';
import { FRONTS } from './shopFront.js';
import { fittingBooth, boothBackground } from './fittingBooth.js';
import { homeLevel as levelOf, homeRoom, stairsRect } from './homeSites.js';
import { pickStandSpot, seatAway, slideStep, PERSON_CLEAR } from './seatStand.js';
import { decorMat, tileUv, TILE_M, windowArt } from './homeDecor.js';
import { angledEditFit } from './editCamera.js';

const _clickRay = new THREE.Raycaster(), _clickAt = new THREE.Vector2(), _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _clickHit = new THREE.Vector3();

export const HOME_HALF = { x: 4.6, z: 3.6 }; // 백엔드 ShopService 와 같게 (넓힌 단독주택은 this.halfX · halfZ)
const HALF_X = 4.6, HALF_Z = 3.6;
export const FLOOR2_X = 200; // 2층 방 가운데 x (1층은 0)
const WALL_H = 3.4;
const WIN_SILL = 1.3; // 논현 홈데코 창문: 창턱 아래 끝 높이 (m)
const _camPos = new THREE.Vector3(), _camLook = new THREE.Vector3(), _fPos = new THREE.Vector3(), _fLook = new THREE.Vector3();

// ---------- 성수 옷가게 전신 마네킹 (얼굴 없는 아이보리 몸 + 옷 한 벌 · 앞 = +z) ----------
//  플레이어 아바타(키 1.7 · character.js PROP.human)와 같은 비율: 큰 머리 2등신 · 종 모양 몸통 · A자 팔 · 짧은 다리
//  치수는 Avatar(height 1.7) 관절 위치를 잰 값 (엉덩이 0.35 · 어깨 0.735 · 몸통 0.31~0.91 · 머리 중심 1.21 반지름 0.4)
const MQ_SKIN = '#f3e6d6', MQ_STAND = '#3b3b44', MQ_GOLD = '#d9b26a';
const MQ = { base: 0.05, hipX: 0.088, hip: 0.354, bodyY: [0.33, 0.9], bodyR: [0.16, 0.222], bodyZ: 0.84, shoulder: [0.165, 0.735], armA: 0.27, head: [1.207, 0.4] };
function mqMesh(geo, color, x, y, z, parent, rot) {
  const m = new THREE.Mesh(geo, toonMat(color));
  m.position.set(x, y, z); if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
  m.castShadow = true; parent.add(m);
  return m;
}
const mqCyl = (rt, rb, h, color, x, y, z, p, rot) => mqMesh(new THREE.CylinderGeometry(rt, rb, h, 20), color, x, y, z, p, rot);
const mqBall = (r, color, x, y, z, p, s) => { const m = mqMesh(new THREE.SphereGeometry(r, 20, 14), color, x, y, z, p); if (s) m.scale.set(...s); return m; };
// 몸통 높이 y 에서의 반지름 (위가 좁은 종 모양) · 앞면 z
const mqR = (y) => MQ.bodyR[1] + (MQ.bodyR[0] - MQ.bodyR[1]) * (y - MQ.bodyY[0]) / (MQ.bodyY[1] - MQ.bodyY[0]);
const mqFront = (y, x = 0) => Math.sqrt(Math.max(0, mqR(y) ** 2 - x * x)) * MQ.bodyZ;

/** outfit: 'casual' (베레모 · 노란 카디건 · 청바지 · 토트백) | 'dress' (선글라스 · 진주 목걸이 · 보라 원피스 · 리본 벨트 · 미니백) */
function mannequin(outfit) {
  const root = new THREE.Group(), dress = outfit === 'dress';
  const top = dress ? '#c3a6ff' : '#ffd166', legs = dress ? MQ_SKIN : '#5b7fb5', shoes = dress ? '#ff8fa3' : '#ffffff';
  // 받침: 둥근 판 + 금색 테 (머리가 커서 판도 넓게)
  mqCyl(0.36, 0.38, MQ.base, MQ_STAND, 0, MQ.base / 2, 0, root);
  mqMesh(new THREE.TorusGeometry(0.37, 0.012, 6, 36), MQ_GOLD, 0, MQ.base, 0, root, [Math.PI / 2, 0, 0]);
  const g = new THREE.Group(); g.position.y = MQ.base; root.add(g); // 이 안은 플레이어와 같은 높이 (발바닥 = 0)
  // 짧은 다리 · 신발
  for (const sx of [-1, 1]) {
    mqCyl(0.066, 0.058, MQ.hip, legs, sx * MQ.hipX, MQ.hip / 2 + 0.03, 0, g);
    mqBall(0.075, shoes, sx * MQ.hipX, 0.045, 0.05, g, [1, 0.62, 1.5]);
  }
  // 종 모양 몸통 (앞뒤로 조금 납작) · 목 · 얼굴 없는 큰 머리
  const [y0, y1] = MQ.bodyY;
  mqCyl(MQ.bodyR[0], MQ.bodyR[1], y1 - y0, top, 0, (y0 + y1) / 2, 0, g).scale.z = MQ.bodyZ;
  mqBall(MQ.bodyR[0], top, 0, y1, 0, g, [1, 0.35, MQ.bodyZ]); // 둥근 어깨선
  mqCyl(0.06, 0.07, 0.08, MQ_SKIN, 0, y1 + 0.02, 0, g);
  const [hy, hr] = MQ.head;
  mqBall(hr, MQ_SKIN, 0, hy, 0, g, [1.03, 1, 0.93]);
  // 팔: 소매 (윗팔) + 아이보리 아래팔 · 장갑 같은 둥근 손 (A자로 벌림)
  const hand = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(sx * MQ.shoulder[0], MQ.shoulder[1], 0); arm.rotation.z = sx * MQ.armA; g.add(arm);
    mqBall(0.058, top, 0, 0, 0, arm);
    mqCyl(0.056, 0.05, 0.19, top, 0, -0.095, 0, arm);
    mqCyl(0.045, 0.04, 0.17, MQ_SKIN, 0, -0.27, 0, arm);
    mqBall(0.055, MQ_SKIN, 0, -0.37, 0, arm);
    hand[sx] = [sx * (MQ.shoulder[0] + 0.37 * Math.sin(MQ.armA)), MQ.shoulder[1] - 0.37 * Math.cos(MQ.armA)];
  }
  const eyeY = hy - 0.05, faceZ = hr * 0.93; // 사람 눈 높이 (머리 중심 조금 아래) · 얼굴 앞면
  if (dress) {
    // 플레어 치마 · 치맛단 띠 · 리본 벨트 · 진주 목걸이 · 선글라스 · 오른손에 든 미니백
    mqCyl(0.205, 0.29, 0.3, top, 0, 0.35, 0, g).scale.z = 0.86;
    mqCyl(0.29, 0.29, 0.025, '#a98be6', 0, 0.2, 0, g).scale.z = 0.86;
    const bY = 0.5, bz = mqFront(bY);
    mqCyl(mqR(bY) + 0.006, mqR(bY) + 0.006, 0.045, '#ffffff', 0, bY, 0, g).scale.z = MQ.bodyZ;
    for (const sx of [-1, 1]) box(0.08, 0.06, 0.03, '#ffffff', sx * 0.045, bY, bz + 0.01, g).rotation.z = sx * 0.4;
    mqBall(0.022, '#ffffff', 0, bY, bz + 0.02, g);
    for (let i = 0; i < 11; i++) { const a = Math.PI * (0.1 + 0.8 * i / 10), x = Math.cos(a) * 0.13, y = 0.84 - Math.sin(a) * 0.1; mqBall(0.018, '#fffdf5', x, y, mqFront(y, x) + 0.01, g); }
    for (const sx of [-1, 1]) box(0.15, 0.085, 0.03, '#2b2b33', sx * 0.11, eyeY, faceZ - 0.02, g).rotation.y = sx * 0.28;
    box(0.06, 0.02, 0.03, '#2b2b33', 0, eyeY + 0.02, faceZ, g);
    const [hx, hy2] = hand[1];
    box(0.17, 0.13, 0.07, '#ff8fa3', hx + 0.02, hy2 - 0.1, 0.02, g).rotation.z = -0.1;
    mqMesh(new THREE.TorusGeometry(0.05, 0.009, 6, 16, Math.PI), MQ_GOLD, hx + 0.02, hy2 - 0.035, 0.02, g, [0, 0, -0.1]);
  } else {
    // 흰 티 (카디건 앞섶 사이) · 단추 · 주머니 · 청바지 허리 · 베레모 · 왼팔에 건 토트백
    box(0.1, 0.42, 0.02, '#ffffff', 0, 0.6, mqFront(0.6), g);
    for (let i = 0; i < 4; i++) { const y = 0.42 + i * 0.1; mqBall(0.015, '#c98b2b', 0.07, y, mqFront(y, 0.07) + 0.005, g); }
    for (const sx of [-1, 1]) box(0.09, 0.07, 0.02, '#f2b84b', sx * 0.12, 0.42, mqFront(0.42, 0.12), g).rotation.y = sx * 0.55;
    mqCyl(MQ.bodyR[1] + 0.004, MQ.bodyR[1] + 0.004, 0.05, '#2f4a73', 0, y0 + 0.01, 0, g).scale.z = MQ.bodyZ;
    mqBall(hr * 0.98, '#e86a6a', 0.03, hy + hr * 0.72, 0, g, [1.05, 0.36, 1.05]).rotation.z = -0.25;
    mqBall(0.022, '#e86a6a', -0.005, hy + hr * 0.72 + 0.14, 0, g);
    const [hx, hy2] = hand[-1];
    box(0.07, 0.25, 0.22, '#efe3c8', hx - 0.04, hy2 - 0.02, 0, g).rotation.z = 0.12;
    mqMesh(new THREE.TorusGeometry(0.11, 0.01, 6, 20, Math.PI), '#c9a46a', hx - 0.025, hy2 + 0.1, 0, g, [0, Math.PI / 2, 0.12]);
  }
  return root;
}

// 가게 판(#shopPanel)이 덮지 않는 화면 빈 곳: 가운데(NDC x, y)와 화면에서 차지하는 비율(w, h)
//  style.css: 넓은 화면은 왼쪽, 760px 이하는 아래에 붙음
// 창이 덮지 않는 빈 곳: x·y 는 빈 곳 가운데 (화면 가운데 0, 가장자리 ±1), w·h 는 화면에 대한 비율
//  왼쪽 창(가게) → 오른쪽 빈 곳 · 오른쪽 창(옷장) → 왼쪽 빈 곳 · 좁은 화면(아래 창) → 위쪽 빈 곳
export function freeArea() {
  const el = document.getElementById('shopPanel');
  if (!el) return { x: 0, y: 0, w: 1, h: 1 };
  const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  if (W <= 760) return { x: 0, y: 1 - r.top / H, w: 1, h: r.top / H };
  if (r.left + r.right > W) return { x: r.left / W - 1, y: 0, w: r.left / W, h: 1 }; // 창 가운데가 화면 오른쪽 (HUD 확대와 상관없이)
  return { x: r.right / W, y: 0, w: 1 - r.right / W, h: 1 };
}

export const SHOP_INFO = {
  noryangjin: { title: '노량진 수산시장', wall: '#ffffff', accent: '#3f8cb5', panel: null },
  boutique: {
    title: '성수 옷가게', floor: '#e9d6c0', wall: '#fff8ec', accent: '#7fcb98', panel: 'boutique', front: FRONTS.boutique,
    keeper: { name: '세련', tag: '#3B9E7A', look: npcLook({ type: 'cat', fur: '#3b3b44', shirt: '#ffffff', pants: '#3b3b44', accent: '#ffffff' }) },
    lines: ['어서 오세요, 성수 옷가게예요!\n오늘 들어온 옷 구경하고 가세요~', '옷과 머리·얼굴·등 액세서리를 골라 보세요.\n회원은 한 번 구매하면 계속 사용할 수 있어요.'],
  },
  clinic: {
    title: '뷰티 성형외과', floor: '#fff0f4', wall: '#ffffff', accent: '#ff8fa3', panel: 'clinic', front: FRONTS.clinic,
    keeper: { name: '닥터 하트', tag: '#E0628A', look: npcLook({ shirt: '#ffffff', pants: '#7bc8f6', hair: '#3b2416', skin: '#ffdcbf', hairStyle: 'bob' }) },
    lines: ['뷰티 성형외과에 오신 걸 환영해요.\n눈·코·입을 하나씩 골라 보세요.', '여기서만 파는 눈·코·입이에요.\n한 번 사면 옷장에서 언제든 바꿔 낄 수 있어요.'],
  },
  salon: {
    title: '홍대 미용실', floor: '#f2ecff', wall: '#fff8ec', accent: '#c3a6ff', panel: 'salon', front: FRONTS.salon,
    keeper: { name: '가위손 미미', tag: '#8A6BC7', look: npcLook({ type: 'bunny', fur: '#ffd6e0', shirt: '#c3a6ff', accent: '#ff8fa3' }) },
    lines: ['홍대 미용실이에요깡총!\n오늘은 어떤 머리로 해 드릴까깡총?', '회원은 헤어를 구매하면 무료로 다시 장착할 수 있어깡총.\n헤어 아이템은 사람 친구 전용이야깡총!'],
  },
  furniture: {
    title: '논현 가구점', floor: '#e2c49a', wall: '#fff3d6', accent: '#ffd166', panel: 'furniture', front: FRONTS.furniture,
    keeper: { name: '목수 곰돌이', tag: '#A86F1F', look: npcLook({ type: 'bear', fur: '#9b6b43', shirt: '#7bc8f6', pants: '#4a6fa5', accent: '#e6c8a0' }) },
    lines: ['논현 가구점이다곰! 튼튼한 가구만 판다곰.', '산 가구는 내 집에 놓을 수 있다곰.\n주민들이 그린 가구도 사고팔 수 있다곰.', '집 외관 · 벽지 · 바닥은\n길 건너 논현 홈데코에서 바꿔 준다곰.'],
  },
  // 논현 홈데코: 내 집 외관(배치형 단독주택) · 벽지 · 바닥 꾸미기 (HomeDecorShop.jsx)
  homedecor: {
    title: '논현 홈데코', floor: '#e9c99a', wall: '#eaf7f1', accent: '#7fc8b3', panel: 'homedecor', front: FRONTS.homedecor,
    keeper: { name: '페인트공 코코', tag: '#3F7D6E', look: npcLook({ type: 'cat', fur: '#f2a65a', shirt: '#ffffff', pants: '#3f7d6e', accent: '#ffffff' }) },
    lines: ['논현 홈데코예요냥! 집을 예쁘게 칠해 드려요냥.', '단독주택 외관 색 · 모양, 집 안 벽지랑 바닥을\n원하는 색으로 바꿔 드려요냥.', '놀러 온 주민도 바뀐 집을 보게 돼요냥!'],
  },
  cardealer: {
    title: '부릉부릉 자동차 매장', floor: '#e6edf5', wall: '#ffffff', accent: '#5aa9e6', panel: 'cardealer',
    front: { door: '#3a7bd5', trim: '#ffffff', glass: '#e6f6ff', awnings: ['#5aa9e6', '#ffffff'] },
    keeper: { name: '부릉 사장', tag: '#3A7BD5', look: npcLook({ type: 'dog', fur: '#c98a4b', shirt: '#5aa9e6', pants: '#3b3b44', accent: '#9a6a43' }) },
    lines: ['어서 오세요멍! 부릉부릉 자동차 매장이에요.\n내 차를 고르고 꾸밀 수 있어요멍.', '성능 상점에서 더 빠른 차를 골라 보세요멍.\n밖에서도 G 키를 누르면 같은 차고가 열려요멍!'],
  },
  realty: {
    title: '동글서울 부동산', floor: '#e8dcc8', wall: '#fff8ec', accent: '#8fc0a9', panel: 'realty', front: FRONTS.realty,
    keeper: { name: '복덕방 너구리', tag: '#5B8C6F', look: npcLook({ type: 'bear', fur: '#8a7a6a', shirt: '#8fc0a9', pants: '#4a5a6a' }) },
    lines: ['어서 오세요, 동글서울 부동산이에요.\n집 · 아파트 · 오피스텔 매물과 농장 빌딩 텃밭을 분양하고 있어요.', '집은 빈 집으로 넘겨 드려요. 가구는 직접 골라 꾸며 주세요.\n산 부동산을 팔 때도 여기로 오세요.'],
  },
  bank: {
    title: '동글서울 은행', floor: '#ece3d0', wall: '#fffaf0', accent: '#3b4a6b', panel: 'bank',
    front: { door: '#3b4a6b', trim: '#efe6d2', glass: '#e6f6ff' },
    keeper: { name: '창구 직원 금비', tag: '#3B4A6B', look: npcLook({ shirt: '#3b4a6b', pants: '#3b3b44', hair: '#2b1d14', skin: '#ffdcbf', hairStyle: 'bob' }) },
    lines: ['어서 오세요, 동글서울 은행이에요.\n오늘은 어떤 일로 오셨어요?', '로또는 1~20 중 번호 4개를 고르면 돼요. 한 장에 500냥이에요.\n매일 오후 5시에 추첨해요. 산 사람이 있으면 1등이 꼭 나와요!\n당첨금은 여기 창구에서 받아 가세요.'],
  },
  casino: { title: '크림슨 카지노', panel: null },
  home: { title: '내 집', floor: '#f3d3a6', wall: '#fff8ec', accent: '#ff8fa3', panel: null, front: FRONTS.home },
  // 주거 건물 로비·층 복도 (residenceInterior.js) — 제목은 건물·층으로 바꿈
  residence: { title: '로비', floor: '#e6ddcf', wall: '#fbf7ef', accent: '#7aa0b8', panel: null },
};

export class Interior {
  constructor(kind, { look, owner = '', house = [], onLayout, propertyId = null, canEdit = true, exteriorStyle = 'HANOK', propertyName = '', front, homeLevel = 1, wallpaper = null, floorColor = null, decor = null } = {}) {
    this.kind = kind;
    this.propertyId = propertyId;
    this.canEdit = canEdit;
    const property = DEMO_PROPERTIES.find((entry) => entry.id === propertyId);
    // 서버 집은 단계(homeLevel)만큼 넓은 방 · 4단계부터 2층 (단계가 없는 집 · 가게 · 데모 집은 예전 방)
    const level = kind === 'home' && propertyId && !property ? levelOf(homeLevel) : null;
    this.homeLevel = level?.level || 1;
    this.halfX = level?.halfX ?? HALF_X; this.halfZ = level?.halfZ ?? HALF_Z;
    this.floors = level?.floors || 1; this.floor = 0;
    this.serverRoom = !!level;
    this.info = property && kind === 'home' ? { ...SHOP_INFO.home, ...property, title: property.name } : SHOP_INFO[kind];
    if (kind === 'home' && propertyId && !property) {
      const palette = { COTTAGE: ['#d9d4b3','#eaffed','#7fcb98'], GARAGE: ['#cbd3d8','#edf2f4','#5c8295'],
        HOUSE: ['#e9c99a','#fff8ec','#c8664f'], APARTMENT: ['#e3d6c2','#fbf7ef','#7aa0b8'], OFFICETEL: ['#d6dbe2','#f4f6fa','#6f6aa8'],
        APT_SONGPA: ['#e3d6c2','#fbf7ef','#7aa0b8'], OFFICE_SONGPA: ['#d6dbe2','#f4f6fa','#6f6aa8'],
        WORKSHOP: ['#dcc9ab','#fff4df','#b17d46'], SHOP: ['#efdbca','#fff6ed','#c67379'] }[exteriorStyle];
      this.info = { ...this.info, title: propertyName || this.info.title,
        ...(palette ? { floor:palette[0],wall:palette[1],accent:palette[2] } : {}),
        ...(wallpaper ? { wall: wallpaper } : {}), ...(floorColor ? { floor: floorColor } : {}) }; // 논현 홈데코에서 바른 벽지 · 바닥 (서버 space_instances.wallpaper_color · floor_color)
      this.customFloor = floorColor; // 2층도 같은 바닥
      this.decor = decor || {}; // 논현 홈데코 무늬 { wallpaper, floor, door, stairs, window } (homeDecor.decorOf · 없으면 기본) — 2층도 같은 무늬
      if (this.decor.wallpaper) this.info.wall = this.decor.wallpaper.swatch; // 무늬 판 뒤 벽 상자 (윗면 테두리 · 바깥) 도 무늬 대표색
    }
    this.decor ||= {};
    this.baseboard = this.decor.wallpaper?.baseboard ? decorMat(null, { color: this.decor.wallpaper.baseboard }) : this.info.accent; // 무늬 벽지는 걸레받이 띠 색도 같이 (빛 없이 그 색 그대로)
    this.onLayout = onLayout;
    this.front = front === undefined ? this.info.front : front; // 입구 벽 문·창 (없으면 벽을 세우지 않음 — 카메라는 그대로 열린 앞)
    const S = (this.scene = new THREE.Scene());
    S.background = new THREE.Color(this.info.wall === '#ffffff' ? '#ffe9f0' : '#f6e6cc');
    S.add(new THREE.HemisphereLight('#ffffff', '#c9a77a', 2.2));
    const sun = new THREE.DirectionalLight('#fff1d6', 1.6); sun.position.set(3, 8, 6); S.add(sun);
    S.add(new THREE.AmbientLight('#ffffff', 0.25));
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    this.editMode = false;
    this.editBlend = 0;
    this.editAngle = Math.PI / 4; // 집 꾸미기 시점: 바로 위가 아니라 앞 위 45도에서 비스듬히 (가구 앞모습이 보이게) · 0 이면 위에서
    this.editInset = 0; // 비스듬한 꾸미기 시점에서 화면 왼쪽을 가린 판의 몫 (0..1 · 가구점 놓아 보기) → 남은 곳에 방이 꽉 차게
    this.editFocus = { x: 0, z: 0 };
    this.draft = false; // 회원 집 가구 배치: 놓을 때마다 저장하지 않고 모아 두었다가 한 번에 확정 (engine.commitHomeEdit)
    this.colliders = [];
    this.spots = [];
    this.buildRoom();
    this.buildEntrance();
    if (this.info.keeper) this.buildKeeper();
    this[`build_${kind}`]?.(owner);
    if (kind === 'home') { this.layout = house.map((h) => ({ ...h })); this.furn = []; this.rebuildFurniture(); }
    this.setLook(look);
    this.yaw = Math.PI;
    this.mirror = { yaw: 0, spin: 0, held: false }; // 거울 보며 돌린 캐릭터 방향 (mirrorSpin.js)
    // 따라가기 카메라 (cameraPose 로만 잡는 실내 = 농장 빌딩은 그대로)
    this.view = this.followCamera ? new InteriorView(this) : null;
  }
  // 가구 배치 판정 범위 (서버 집만 · 지금 층): homeSites.homeRoom — 1단계 1층은 예전 SERVER_CENTER_LIMITS 와 같음
  get placementLimits() { return this.serverRoom ? homeRoom(this.homeLevel, this.floor) : this.propertyId && !DEMO_PROPERTIES.some((e) => e.id === this.propertyId) ? SERVER_CENTER_LIMITS : null; }
  // 층의 방 가운데 x (2층은 옆으로 FLOOR2_X)
  get ox() { return this.floor ? FLOOR2_X : 0; }
  floorX(floor) { return floor ? FLOOR2_X : 0; }
  // 지금 층에 놓인 가구 (배치 판정은 같은 층 가구끼리만)
  floorLayout() { return this.layout.filter((h) => (h.floor || 0) === this.floor); }
  // 따라가기 카메라를 쓸지: cameraPose 가 있는 실내는 기본으로 그 시점만 (노량진은 둘 다 — C 전체 보기가 cameraPose)
  get followCamera() { return !this.cameraPose; }
  // 따라가기 카메라가 알아야 할 방 크기 (반폭·벽 높이) — 앞(+z) 입구 벽은 카메라가 넘어가면 반투명이라 앞으로 더 나가도 됨 (FOLLOW.front)
  //  centerX: 지금 층 방 가운데 (2층은 옆 방)
  cameraRoom() { return { halfX: this.halfX, halfZ: this.halfZ, wallH: WALL_H, centerX: this.ox }; }
  // 카메라가 넘어가면 반투명으로 잘라 낼 벽: at = 안쪽 면, out = 방 밖 방향, slab = 벽에 붙은 것으로 볼 두께 (x 벽은 지금 층 방 가운데 기준)
  cameraWalls() {
    const wall = (id, axis, half, out, c = 0) => ({ id, axis, out, at: c + out * (half + 0.2),
      slab: out < 0 ? [c - half - 0.75, c - half + 0.12] : [c + half - 0.12, c + half + 0.75] });
    const ox = this.ox, front = this.floor ? true : !!this.front;
    return [wall('back', 'z', this.halfZ, -1), wall('left', 'x', this.halfX, -1, ox), wall('right', 'x', this.halfX, 1, ox), ...(front ? [wall('front', 'z', this.halfZ, 1)] : [])];
  }

  setEditMode(enabled) {
    if (enabled && !this.canEdit) return;
    if (enabled && this.homeSeat) this.standSeat(); // 꾸미기를 켜면 앉은 자리에서 일어남
    if (enabled && !this.editMode) {
      this.editFocus = { x: 0, z: 0 };
      this.editBasePos = this.camPos?.clone();
      this.editBaseLook = this.camLook?.clone();
    }
    if (!enabled) { this.editBasePos = null; this.editBaseLook = null; }
    this.editMode = !!enabled;
    if (this.player) this.player.visible = !this.editMode;
  }

  buildEntrance() {
    const S = this.scene;
    // 문 앞 발판 = 나가기
    const mat = (this.exitMat = box(1.6, 0.04, 0.8, this.info.accent, 0, 0.03, this.halfZ - 0.1, S));
    mat.receiveShadow = false;
    this.spots.push({ kind: 'exit', x: 0, z: this.halfZ - 0.2, r: 1.0, label: '밖으로 나가기' });
  }

  // ---------- 방 ----------
  buildRoom() {
    const S = this.scene, info = this.info;
    this.buildShell(0, info.floor, info.wall, this.baseboard);
    // 간판 (뒷벽 가운데) · 집 안에는 걸지 않음
    if (this.kind !== 'home') {
      const t = signTexture(info.title, { w: 160, h: 40, size: 22 });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), toonMat({ map: t }));
      m.position.set(0, 2.85, -this.halfZ - 0.18); S.add(m);
      this.signMesh = m;
    }
    // 입구 벽: 겉모습 문·창을 안에서 본 모습 (interiorEntrance.js) · 창턱 꽃 상자는 걷기 막음
    const frontFrom = S.children.length;
    if (this.front) {
      this.colliders.push(...entranceWall(S, { halfX: this.halfX, halfZ: this.halfZ, wall: info.wall, accent: this.baseboard, front: this.front,
        doorArt: this.decor.door ? decorMat(this.decor.door) : null }));
      this.wallpaper(0, this.halfZ + 0.199, this.halfX * 2 + 0.4, Math.PI); // 입구 벽 안쪽 면 (문 · 창은 그 앞)
    }
    this.frontParts = S.children.slice(frontFrom); // 꾸미기(앞 위 45도 시점) 중에는 숨김 — 앞 벽이 방 앞쪽 바닥 · 가구를 가림
    if (this.floors > 1) this.buildUpstairs();
  }
  // 무늬 벽지 한 면: 벽 안쪽 면에 붙인 판 (x, z: 판 가운데 · w: 폭 · ry: 방 안쪽을 보게 돌리는 각) — 타일 줄은 바닥에서 시작
  //  걸레받이(높이 0.25)는 그 앞에 그대로 · 창 · 문은 판보다 방 쪽에 있어 가려지지 않음
  wallpaper(x, z, w, ry) {
    const pat = this.decor.wallpaper;
    if (!pat) return;
    this.wallMat ||= decorMat(pat, { tiled: true });
    const ws = pat.wainscot, wallGeo = tileUv(new THREE.PlaneGeometry(w, WALL_H), { origin: [-w / 2, -WALL_H / 2] });
    // rows (세이지 몰딩 패널 벽지): 위 무늬를 벽판 위 ~ 천장 사이에 딱 rows 줄로 (몰딩 액자가 띠 · 천장에 잘리지 않게) — 가로는 그대로 TILE_M
    if (pat.rows && ws) {
      const uv = wallGeo.attributes.uv, rowH = (WALL_H - ws.height) / pat.rows;
      for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) * TILE_M - ws.height) / rowH);
    }
    const m = new THREE.Mesh(wallGeo, this.wallMat);
    m.position.set(x, WALL_H / 2, z); m.rotation.y = ry; this.scene.add(m);
    // 벽판 (세이지 플로럴 벽지 등): 벽 아래 height m · 가로로만 반복 (그림 세로 한 장 = height) · 무늬 판 바로 앞
    if (!ws) return;
    this.wainscotMat ||= decorMat(ws, { tiled: 'x' });
    const geo = tileUv(new THREE.PlaneGeometry(w, ws.height), { origin: [-w / 2, -ws.height / 2] }), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * TILE_M / ws.height);
    const b = new THREE.Mesh(geo, this.wainscotMat);
    b.position.set(x + Math.sin(ry) * 0.003, ws.height / 2, z + Math.cos(ry) * 0.003); b.rotation.y = ry; this.scene.add(b);
  }
  // 바닥 · 세 벽 · 걸레받이 · 뒷벽 창 (cx: 층 방 가운데 x). 벽 · 창은 장면 바로 아래에 붙임 (카메라 벽 잘라 내기가 장면 자식만 봄)
  buildShell(cx, floorColor, wallColor, accent) {
    const S = this.scene, hx = this.halfX, hz = this.halfZ;
    // 바닥: 무늬 바닥(그림 한 장 = TILE_M 미터 · angle 만큼 돌려 깜 — 헤링본은 45° 로 V 자가 앞뒤로) · 없으면 나무판
    const pat = this.decor.floor, fw = hx * 2 + 0.4, fd = hz * 2 + 0.4;
    const geo = new THREE.PlaneGeometry(fw, fd);
    let fm;
    if (pat) { tileUv(geo, { rotation: (pat.angle || 0) * Math.PI / 180 }); fm = decorMat(pat, { tiled: true }); }
    else { const tex = plankTexture(floorColor, '#c99468', '#ffffff'); tex.repeat.set(Math.round(5 * hx / HALF_X), Math.round(4 * hz / HALF_Z)); fm = toonMat({ map: tex }); }
    const floor = new THREE.Mesh(geo, fm);
    floor.rotation.x = -Math.PI / 2; floor.position.x = cx; S.add(floor);
    box(hx * 2 + 0.6, WALL_H, 0.3, wallColor, cx, WALL_H / 2, -hz - 0.35, S);
    for (const sx of [-1, 1]) box(0.3, WALL_H, hz * 2 + 0.6, wallColor, cx + sx * (hx + 0.35), WALL_H / 2, 0, S);
    this.wallpaper(cx, -hz - 0.199, hx * 2 + 0.4, 0);
    for (const sx of [-1, 1]) this.wallpaper(cx + sx * (hx + 0.199), 0, hz * 2 + 0.4, -sx * Math.PI / 2);
    box(hx * 2 + 0.6, 0.25, 0.32, accent, cx, 0.12, -hz - 0.32, S);
    for (const sx of [-1, 1]) box(0.32, 0.25, hz * 2 + 0.6, accent, cx + sx * (hx + 0.32), 0.12, 0, S);
    // 뒷벽 창문 (넓은 방은 양끝에 하나씩 더 — 2층집은 오른쪽 끝이 계단이라 왼쪽만) · 논현 홈데코 창문이면 그 그림으로 바꿔 끼움
    const wins = hx > HALF_X + 0.5 ? [-2.6, 2.6, -(hx - 1.3), ...(this.floors > 1 ? [] : [hx - 1.3])] : [-2.6, 2.6];
    for (const sx of wins) {
      if (this.decor.window) this.decorWindow(cx + sx, -hz - 0.17, 1);
      else { box(1.3, 1.0, 0.1, '#ffffff', cx + sx, 2.2, -hz - 0.18, S); box(1.12, 0.82, 0.08, '#bfe6f7', cx + sx, 2.2, -hz - 0.12, S); }
    }
  }
  // 논현 홈데코 창문 한 짝: 벽 바로 앞 그림 판 + 앞으로 조금 나온 창턱 (face: 방 쪽 z 방향 · 1 = 뒷벽 · -1 = 앞벽)
  //  창턱 아래 끝이 바닥에서 WIN_SILL m — 기본 창(1.7 ~ 2.7 m)과 비슷한 높이에 유리가 오게
  decorWindow(x, z, face) {
    const p = this.decor.window, art = windowArt(p), S = this.scene;
    this.windowMat ||= decorMat(p);
    this.windowSillMat ||= decorMat(null, { color: p.sill || '#ffffff' });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(art.span, art.span), this.windowMat);
    m.position.set(x, WIN_SILL + art.center, z); m.rotation.y = face > 0 ? 0 : Math.PI; S.add(m);
    box(p.sillW || 1.3, 0.05, 0.14, this.windowSillMat, x, WIN_SILL + art.sillTop - 0.025, z + face * 0.07, S);
  }
  // ---------- 2층집 (4단계부터): 1층 뒷벽 오른쪽 계단 · 2층 방 (옆으로 FLOOR2_X) ----------
  buildUpstairs() {
    const S = this.scene, info = this.info, hx = this.halfX, hz = this.halfZ, st = stairsRect(hx, hz), wood = '#c99468', rail = '#a8743f';
    // 1층: 뒤로 올라가는 나무 계단 (뒷벽에 닿는 끝이 2층) · 옆 난간
    const steps = 8, run = (st.z1 - st.z0) / steps, w = st.x1 - st.x0 - 0.1, sx = (st.x0 + st.x1) / 2 - 0.05, rise = WALL_H / steps, lit = this.decor.stairs;
    if (lit) {
      // 논현 홈데코 무늬 계단 (원목 조명 계단): 원목 디딤판 · 단마다 앞면 그림 (디딤판 모서리 아래 간접조명 띠 — 빛 없이 늘 밝게) · 양옆 흰 벽 (난간 대신)
      //  계단 칸은 가구를 놓을 수 없는 자리 (homeSites.homeRoom) → 조명 띠가 가구에 가리지 않음
      const tread = decorMat(null, { color: '#d8b890' }), side = decorMat(null, { color: '#f6f4f2' }), riser = decorMat(lit), rg = new THREE.PlaneGeometry(w, rise);
      for (let i = 0; i < steps; i++) {
        const h = (i + 1) * rise, z = st.z1 - (i + 0.5) * run;
        box(w, h, run, tread, sx, h / 2, z, S);
        const face = new THREE.Mesh(rg, riser); face.position.set(sx, h - rise / 2, st.z1 - i * run + 0.004); S.add(face);
        for (const wx of [st.x0 - 0.04, st.x1 - 0.06]) box(0.08, h + 0.02, run, side, wx, (h + 0.02) / 2, z, S);
      }
    } else {
      for (let i = 0; i < steps; i++) {
        const h = (i + 1) * rise, z = st.z1 - (i + 0.5) * run;
        box(w, h, run, i % 2 ? wood : '#d6a678', sx, h / 2, z, S);
      }
      const len = st.z1 - st.z0, slope = Math.atan2(WALL_H, len); // 손잡이: 계단 따라 앞(+z)이 낮게
      box(0.07, 0.07, Math.hypot(len, WALL_H), rail, st.x0 + 0.04, WALL_H / 2 + 0.9, (st.z0 + st.z1) / 2, S).rotation.x = slope;
      box(0.1, 1.3, 0.1, rail, st.x0 + 0.04, 0.65, st.z1 - 0.06, S);
    }
    this.rect(st.x0, st.x1, st.z0, st.z1);
    this.spots.push({ kind: 'stairs', to: 1, x: sx, z: st.z1 + 0.55, r: 1.1, label: '⬆ 2층으로 올라가기' });
    // 2층 방: 같은 크기 · 조금 더 밝은 벽 · 앞벽에 창 · 계단 구멍(난간) — 내려가기는 구멍 앞에서 E
    const cx = FLOOR2_X, wall2 = info.wall, floor2 = this.customFloor || '#e8c9a0';
    this.buildShell(cx, floor2, wall2, this.baseboard);
    const frontFrom = S.children.length; // 2층 앞 벽 · 걸레받이 · 창 (꾸미기 중에는 숨김)
    box(hx * 2 + 0.6, WALL_H, 0.3, wall2, cx, WALL_H / 2, hz + 0.35, S);
    this.wallpaper(cx, hz + 0.199, hx * 2 + 0.4, Math.PI);
    box(hx * 2 + 0.6, 0.25, 0.32, this.baseboard, cx, 0.12, hz + 0.32, S);
    for (const fx of [-2.2, 2.2]) {
      if (this.decor.window) this.decorWindow(cx + fx, hz + 0.17, -1);
      else { box(1.6, 1.1, 0.1, '#ffffff', cx + fx, 1.9, hz + 0.18, S); box(1.42, 0.92, 0.08, '#bfe6f7', cx + fx, 1.9, hz + 0.12, S); }
    }
    this.frontParts.push(...S.children.slice(frontFrom));
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(st.x1 - st.x0, st.z1 - st.z0), toonMat('#7a5a3c'));
    hole.rotation.x = -Math.PI / 2; hole.position.set(cx + (st.x0 + st.x1) / 2, 0.01, (st.z0 + st.z1) / 2); S.add(hole);
    box(0.08, 0.9, st.z1 - st.z0, rail, cx + st.x0, 0.45, (st.z0 + st.z1) / 2, S);
    box(st.x1 - st.x0 - 1.0, 0.9, 0.08, rail, cx + (st.x0 + st.x1 + 1.0) / 2, 0.45, st.z1, S); // 앞 난간 (왼쪽 1m 는 내려가는 입구)
    for (const [x, z] of [[st.x0, st.z0], [st.x0, st.z1], [st.x1, st.z1]]) box(0.12, 1.0, 0.12, rail, cx + x, 0.5, z, S);
    this.rect(cx + st.x0, cx + st.x1, st.z0, st.z1);
    this.spots.push({ kind: 'stairs', to: 0, x: cx + st.x0 + 0.5, z: st.z1 + 0.55, r: 1.1, label: '⬇ 1층으로 내려가기' });
  }
  /** 계단 E: 다른 층으로 (그 층 계단 앞에 서서 방 쪽을 봄) · 꾸미기 중이면 그 층 가구를 꾸밈 */
  goFloor(floor) {
    if (floor === this.floor || floor < 0 || floor >= this.floors || this.saving) return false;
    if (this.placing) this.cancelPlacing();
    const st = stairsRect(this.halfX, this.halfZ);
    this.floor = floor;
    const x = floor ? FLOOR2_X + st.x0 + 0.5 : (st.x0 + st.x1) / 2 - 0.05;
    this.player.position.set(x, 0, st.z1 + 0.7);
    this.yaw = 0; this.player.rotation.y = 0;
    this.editFocus = { x: 0, z: 0 };
    if (this.editMode && this.editInset) this.aimEdit(this.editInset); // 판이 가린 왼쪽 몫은 새 층에서도 그대로
    this.camPos = null; this.camLook = null; this.editBasePos = null; this.editBaseLook = null; // 새 층에서 카메라 바로 잡음
    this.view?.reroom();
    return true;
  }
  rect(x0, x1, z0, z1) { this.colliders.push({ x0, x1, z0, z1 }); }

  buildKeeper() {
    const S = this.scene, k = this.info.keeper;
    box(2.6, 0.95, 0.7, '#fff8ec', 0, 0.48, -2.1, S);
    box(2.7, 0.1, 0.8, this.info.accent, 0, 1.0, -2.1, S);
    this.rect(-1.35, 1.35, -2.5, -1.7);
    this.keeper = new Avatar(k.look, { height: 1.7 }); // 내 캐릭터와 같은 키
    this.keeper.root.position.set(0, 0, -2.9);
    S.add(this.keeper.root);
    this.spots.push({ kind: 'keeper', x: 0, z: -1.25, r: 1.3, label: `${k.name}에게 말 걸기`, name: k.name, tag: k.tag, lines: this.info.lines });
  }

  // ---------- 가게별 꾸밈 ----------
  build_boutique() {
    const S = this.scene;
    // 전신 마네킹 2개 — 가운데 시야를 가리지 않게 양옆 벽 쪽에서 방 가운데를 봄 (행거 · 거울은 없앰)
    for (const [x, z, outfit] of [[-3.7, 0.3, 'casual'], [3.7, 0.3, 'dress']]) {
      const g = mannequin(outfit); g.position.set(x, 0, z); g.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; S.add(g);
      this.colliders.push({ x0: x - 0.4, x1: x + 0.4, z0: z - 0.4, z1: z + 0.4 });
    }
  }
  build_clinic() {
    const S = this.scene;
    // 진료 의자 2개 + 거울
    for (const sx of [-1, 1]) {
      const x = sx * 2.9;
      box(1.0, 0.5, 1.4, '#ff9fb8', x, 0.45, 0.2, S); box(1.0, 0.9, 0.25, '#ff9fb8', x, 0.95, -0.4, S);
      box(1.1, 1.3, 0.08, '#ffffff', x, 1.5, -HALF_Z - 0.12, S); box(0.95, 1.15, 0.06, '#e6f6ff', x, 1.5, -HALF_Z - 0.06, S);
      this.rect(x - 0.55, x + 0.55, -0.6, 0.95);
    }
    // 화분 (입구 앞 통로는 비워 둠: 들어오자마자 막히지 않게)
    const p = makeFurniture(ITEMS.cherry_blossom_vase); p.position.set(3.9, 0, 2.7); S.add(p);
  }
  build_salon() {
    const S = this.scene;
    for (const sx of [-1, 1]) {
      const x = sx * 3.0;
      // 미용 의자 + 큰 거울 + 드라이어
      const ch = new THREE.Group(); ch.position.set(x, 0, -0.6); ch.rotation.y = Math.PI; S.add(ch);
      box(0.62, 0.1, 0.62, '#c3a6ff', 0, 0.48, 0, ch); box(0.62, 0.62, 0.1, '#c3a6ff', 0, 0.82, -0.26, ch);
      for (const [dx, dz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) box(0.08, 0.46, 0.08, '#a8743f', dx, 0.23, dz, ch);
      box(1.2, 1.6, 0.08, '#ffffff', x, 1.5, -HALF_Z - 0.12, S); box(1.05, 1.45, 0.06, '#e6f6ff', x, 1.5, -HALF_Z - 0.06, S);
      box(0.6, 0.06, 0.4, '#e9b98f', x, 1.0, -HALF_Z + 0.15, S);
      this.rect(x - 0.4, x + 0.4, -1.0, -0.2);
    }
    // 샴푸대 (문 앞 들어오는 자리를 비워 두려고 왼쪽 벽 옆)
    box(1.2, 0.8, 0.8, '#ffffff', -3.4, 0.4, 1.8, S); box(0.8, 0.12, 0.5, '#bfe6f7', -3.4, 0.85, 1.8, S);
    this.rect(-4.05, -2.75, 1.35, 2.25);
  }
  build_cardealer() {
    const S = this.scene;
    // 쇼룸: 양옆 돌림판 위 전시 차 2대
    for (const [x, col, bay] of [[-3.0, '#ffd166', 'CENTER'], [3.0, '#7bc8f6', 'UPPER']]) {
      const g = new THREE.Group(); g.position.set(x, 0, 0.6); g.rotation.y = x < 0 ? 0.5 : -0.5; S.add(g);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.3, 0.12, 32), toonMat('#ffffff')); disc.position.y = 0.06; g.add(disc);
      const fallback = new THREE.Group(); g.add(fallback);
      box(1.7, 0.42, 0.82, col, 0, 0.5, 0, fallback);
      box(0.95, 0.38, 0.74, col, -0.1, 0.88, 0, fallback);
      for (const sx of [-1, 1]) box(0.4, 0.26, 0.76, '#bfe6f7', -0.1 + sx * 0.24, 0.9, 0, fallback);
      for (const dx of [-0.55, 0.55]) for (const dz of [-0.42, 0.42]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 14), toonMat('#3b3b44'));
        w.rotation.x = Math.PI / 2; w.position.set(dx, 0.22, dz); fallback.add(w);
      }
      loadShowroomDisplayCar(bay, col).then((car) => {
        car.position.y = 0.12;
        fallback.removeFromParent();
        fallback.traverse((part) => { if (part.geometry && !part.geometry.userData.shared) part.geometry.dispose(); });
        g.add(car);
      }).catch(() => {}); // 모델을 못 불러오면 기존 전시 차를 보여 준다.
      this.rect(x - 1.3, x + 1.3, -0.7, 1.9);
    }
  }
  build_bank() {
    const S = this.scene;
    // 왼쪽: 로또 추첨기 (투명 공 안에 번호 공들이 빙글빙글)
    box(1.1, 0.7, 1.1, '#3b4a6b', -3.2, 0.35, 0.2, S);
    const drum = new THREE.Group(); drum.position.set(-3.2, 1.35, 0.2); S.add(drum);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 16), new THREE.MeshBasicMaterial({ color: '#e6f6ff', transparent: true, opacity: 0.35, depthWrite: false }));
    drum.add(glass);
    const cols = ['#ff6b6b', '#ffd166', '#7fcb98', '#7bc8f6', '#c3a6ff', '#ff8fa3'];
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4, rr = 0.2 + (i % 3) * 0.12;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), toonMat(cols[i % cols.length]));
      ball.position.set(Math.cos(a) * rr, -0.3 + (i % 5) * 0.13, Math.sin(a) * rr); drum.add(ball);
    }
    this.drum = drum;
    const tag = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.36, 0.06), toonMat({ map: signTexture('매일 오후 5시 추첨', { w: 96, h: 26, size: 11 }) }));
    tag.position.set(-3.2, 0.5, 0.78); S.add(tag);
    this.rect(-3.8, -2.6, -0.4, 0.8);
    // 오른쪽 뒤: 둥근 금고 문
    const vault = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.16, 32).rotateX(Math.PI / 2), toonMat('#c9ced6'));
    vault.position.set(3.2, 1.3, -HALF_Z - 0.1); S.add(vault);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 8, 24), toonMat('#8a94a6'));
    wheel.position.set(3.2, 1.3, -HALF_Z + 0.02); S.add(wheel);
    for (let i = 0; i < 3; i++) { const sp = box(0.66, 0.05, 0.05, '#8a94a6', 3.2, 1.3, -HALF_Z + 0.03, S); sp.rotation.z = (i * Math.PI) / 3; }
    // 대기 의자 + 번호표 기계
    box(2.0, 0.45, 0.6, '#d9c7a3', 2.6, 0.3, 1.8, S); box(2.0, 0.5, 0.15, '#d9c7a3', 2.6, 0.6, 2.05, S);
    this.rect(1.55, 3.65, 1.45, 2.2);
    box(0.4, 1.1, 0.35, '#3b4a6b', 3.9, 0.55, -0.6, S); box(0.3, 0.12, 0.05, '#ffd166', 3.9, 0.9, -0.42, S);
    this.rect(3.65, 4.15, -0.85, -0.35);
  }
  // 홈데코: 양옆 벽에 벽지 견본 띠 · 바닥재 견본 판 · 페인트 통 (입구 통로는 비움)
  build_homedecor() {
    const S = this.scene, walls = ['#fde8ec', '#fff1b8', '#e3f6ec', '#e6f1fb', '#ece3fb', '#d7e4c8', '#3d4f7a'], floors = ['#e9c99a', '#cbd3d8', '#a9746e', '#d9d4b3', '#7a5a3c'];
    for (const sx of [-1, 1]) {
      walls.forEach((c, i) => box(0.04, 2.1, 0.52, c, sx * (HALF_X + 0.17), 1.4, -2.2 + i * 0.6, S));
      box(0.06, 0.12, 4.4, '#7fc8b3', sx * (HALF_X + 0.16), 2.5, -0.4, S);
    }
    // 바닥재 견본: 바닥에 납작하게 깔아 밟고 지나갈 수 있음 (충돌체 없음)
    floors.forEach((c, i) => { const p = box(0.9, 0.02, 0.6, c, -2.6 + i * 1.3, 0.02, 0.9, S); p.rotation.y = (i % 2 ? 1 : -1) * 0.12; });
    [['#ff8fa3', 3.6, 2.6], ['#7fb3d5', 3.95, 2.3], ['#ffd166', 3.6, 2.15]].forEach(([c, x, z]) => { box(0.32, 0.36, 0.32, '#d9dde2', x, 0.18, z, S); box(0.3, 0.03, 0.3, c, x, 0.37, z, S); });
    this.rect(3.35, 4.2, 1.95, 2.85);
  }
  build_furniture() {
    const S = this.scene;
    // 진열: 양옆 벽에 논현 가구 (바닥 가구만 · 0.8배) · 가운데 앞 둘
    const shown = ['darkwood_wardrobe', 'cream_sofa', 'lily_flower_stand', 'white_system_kitchen', 'iron_wood_bench', 'shell_fountain', 'log_armchair', 'oak_barrel'];
    const slots = [[-3.4, -1.2], [-3.4, 0.6], [-3.4, 2.2], [3.4, -1.2], [3.4, 0.6], [3.4, 2.2], [-1.6, 1.2], [1.6, 1.2]];
    slots.forEach(([x, z], i) => {
      const it = ITEMS[shown[i]], g = makeFurniture(it);
      g.position.set(x, 0, z); g.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; if (Math.abs(x) < 2) g.rotation.y = 0;
      g.scale.setScalar(0.8); S.add(g);
      const [w, d] = it.size || [1, 1], hw = Math.max(w, d) * 0.4;
      this.rect(x - hw, x + hw, z - hw, z + hw);
    });
    // 천장에 행잉 화분 둘 (걷기는 막지 않음)
    for (const x of [-1.6, 1.6]) { const g = makeFurniture(ITEMS.hanging_macrame_planter); g.position.set(x, 0, -0.4); S.add(g); }
  }
  build_home() {
    const S = this.scene;
    // 옷장 (뒷벽 왼쪽) — E: 옷 갈아입기
    // 넓힌 방도 뒷벽 왼쪽 구석 그대로 (1단계: x -3.5 · z -3.1)
    const cx = -this.halfX + 1.1, cz = -this.halfZ + 0.5;
    box(1.4, 2.1, 0.7, '#e9b98f', cx, 1.05, cz, S);
    box(0.02, 1.9, 0.02, '#a8743f', cx, 1.05, cz + 0.36, S);
    for (const sx of [-0.12, 0.12]) box(0.05, 0.3, 0.05, '#ffd166', cx + sx, 1.1, cz + 0.38, S);
    this.rect(cx - 0.75, cx + 0.75, -this.halfZ, cz + 0.4);
    // 남의 집(친구 집)은 옷장을 열 수 없음 — 내 집에서만 E 지점
    if (this.canEdit) this.spots.push({ kind: 'closet', x: cx, z: cz + 0.9, r: 1.2, label: '옷장 열기 (옷 갈아입기)' });
    this.furnRoot = new THREE.Group(); S.add(this.furnRoot);
  }

  // ---------- 내 집 가구 ----------
  rebuildFurniture() {
    this.furnRoot.clear();
    this.furn = this.layout.map((h, i) => {
      const it = ITEMS[h.itemId]; if (!it) return null;
      const on = this.surfaceOf(it, h); // 테이블 · 선반 위 소품: 받침 윗면 (선반장은 고른 단) 높이에
      // 러그는 나중에 깐 것(배치 순서)이 조금 위 — 겹쳐 깐 러그끼리 깜빡이지 않게
      const g = makeFurniture(it); this.placeModel(g, it, h.x, h.z, h.rot || 0, h.floor, on ? on.y : it.mount === RUG ? i * 0.002 : 0);
      this.furnRoot.add(g);
      return { h, g, it, on };
    }).filter(Boolean);
    this.ticking = this.furn.filter((f) => f.g.userData.tick); // 움직이는 가구 (벽난로 불꽃 …): 모형이 userData.tick(t) 를 달아 둠
    this.fillAquariums();
    // 수족관 앞에서 E: 물고기 넣기 · 꺼내기 · 구경 (방문자도 구경은 됨)
    this.spots = (this.spots || []).filter((s) => s.kind !== 'aquarium');
    for (const f of this.furn.filter((x) => isAquarium(x.it.id))) {
      this.spots.push({ kind: 'aquarium', x: f.h.x + this.floorX(f.h.floor), z: f.h.z, floor: f.h.floor || 0, r: 1.6,
        label: this.canEdit ? '수족관 보기 (물고기 넣기 · 꺼내기)' : '수족관 구경하기' });
    }
  }
  // 수족관 물고기 목록 (서버 GET /spaces/{id}/aquarium 의 fish) → 배치 순서대로 수조마다 나눠 넣음
  setAquariumFish(list) {
    this.aquariumFish = Array.isArray(list) ? list : [];
    this.fillAquariums();
  }
  fillAquariums() {
    const tanks = (this.furn || []).filter((f) => isAquarium(f.it.id) && f.g.userData.setFish);
    const parts = assignFish(tanks.map((f) => f.it.id), this.aquariumFish || []);
    tanks.forEach((f, i) => f.g.userData.setFish(parts[i]));
  }
  // 소품 h 를 받치는 가구 { h, it, shelf, y, shelves } (같은 층 · 칸이 받침 칸 안에 다 들어감 · furnitureMount.surfaceUnder) 또는 null
  surfaceOf(it, h, layout = this.layout) {
    const floor = h.floor || 0;
    return surfaceUnder(it, h.x, h.z, h.rot || 0, layout.filter((o) => o !== h && (o.floor || 0) === floor), (id) => ITEMS[id], h.shelf);
  }
  // 가구 모형 놓기: 칸 가운데 · 방향 · 벽걸이는 등 뒤 벽까지 밀어 붙임 (반 칸 격자라 저장 자리는 벽에서 조금 떨어짐)
  placeModel(g, it, x, z, rot, floor = 0, y = 0) {
    // 벽에 닿을 만큼 가까울 때만 밀어 붙임 (먼 곳이면 방 가운데 떠 있어 벽에 대야 한다는 걸 보임)
    const a = rot * Math.PI / 2, g0 = wallGap(it, x, z, rot, this.wallEdges()), gap = g0 <= WALL_REACH + 0.2 + 1e-6 ? g0 : 0;
    g.position.set(x + this.floorX(floor) - Math.sin(a) * gap, y, z - Math.cos(a) * gap);
    g.rotation.y = a;
  }
  // 벽 안쪽 면 (층 가운데 기준 · 바닥 끝과 같음: 벽 두께 0.3 이 바닥 끝 0.2 밖에서 시작)
  wallEdges() { return { minX: -this.halfX - 0.2, maxX: this.halfX + 0.2, minZ: -this.halfZ - 0.2, maxZ: this.halfZ + 0.2 }; }
  // 앉을 수 있는 자리 (방 좌표 · 지금 층): 소파 · 의자 · 벤치 (items.json seats)
  seatSpots() {
    return this.furn.filter((f) => f.it.seats && (f.h.floor || 0) === this.floor)
      .flatMap((f) => seatsOf(f.it, f.h.x + this.floorX(f.h.floor), f.h.z, f.h.rot || 0).map((seat) => ({ ...seat, f })));
  }
  furnColliders() {
    if (this.kind !== 'home') return [];
    return this.furn.filter((f) => !f.it.flat && !f.it.mount && !f.on).map(({ h, it }) => { // 받침 위 소품은 받침 가구가 막음
      const [w, d] = it.size || [1, 1], rot = (h.rot || 0) % 2, hw = (rot ? d : w) / 2 * 0.9, hd = (rot ? w : d) / 2 * 0.9, x = h.x + this.floorX(h.floor);
      return { x0: x - hw, x1: x + hw, z0: h.z - hd, z1: h.z + hd };
    });
  }
  startPlacing(itemId, from = null) {
    if (this.placementSaving) return false;
    const it = ITEMS[itemId]; if (!it) return false;
    if (this.placing) this.cancelPlacing();
    const rot = from?.rot || 0;
    const center = this.propertyId
      ? findFreePlacement(itemId, from?.x ?? 0, from?.z ?? (it.mount === 'wall' ? -this.halfZ : 0), rot, this.floorLayout(), this.placementLimits, from?.shelf) // 벽걸이는 뒷벽에서 시작
      : { x: 0, z: 0, shelf: from?.shelf || 0 };
    if (!center) return false;
    const real = makeFurniture(it), ghost = ghostOf(real);
    this.scene.add(ghost);
    ghost.position.set(center.x + this.ox, 0.02, center.z);
    this.placing = { it, ghost, rot, from, ...center };
    return true;
  }
  rotatePlacing() {
    if (!this.placing || this.placementSaving) return;
    const placing = this.placing;
    const nextRot = (placing.rot + 1) % 4;
    const next = this.propertyId ? clampPlacementCenter(placing.it.id, placing.x, placing.z, nextRot, this.placementLimits) : null;
    const shelf = next ? fitShelf(placing.it.id, next.x, next.z, nextRot, this.floorLayout(), this.placementLimits, placing.shelf) : placing.shelf;
    if (shelf < 0) return;
    placing.rot = nextRot; placing.shelf = shelf;
    if (next) Object.assign(placing, next);
  }
  // 선반장처럼 단이 여럿인 받침 위: 다음 빈 단으로 (T) → { shelf, shelves } · 단이 하나뿐이면 null
  shelfPlacing() {
    const p = this.placing; if (!p || this.placementSaving) return null;
    const on = this.surfaceOf(p.it, { x: p.x, z: p.z, rot: p.rot, floor: this.floor, shelf: p.shelf });
    if (!on || on.shelves < 2) return null;
    for (let k = 1; k < on.shelves; k++) {
      const s = (on.shelf + k) % on.shelves;
      if (this.propertyId && placementError(p.it.id, p.x, p.z, p.rot, this.floorLayout(), this.placementLimits, s)) continue;
      p.shelf = s;
      return { shelf: s, shelves: on.shelves };
    }
    return { shelf: on.shelf, shelves: on.shelves };
  }
  cancelPlacing() {
    if (this.placementSaving) return;
    const p = this.placing; if (!p) return;
    this.scene.remove(p.ghost);
    if (p.from) {
      this.layout.push(p.from); this.rebuildFurniture();
    }
    this.placing = null;
  }
  async storePlacing() {
    if (!this.placing?.from || this.placementSaving) return false;
    this.placementSaving = true;
    try {
      if (this.propertyId && !this.draft) {
        const saved = await this.onLayout?.(this.layout);
        if (saved?.ok === false) {
          this.lastPlacementError = saved.message;
          if (saved.items) this.setLayout(saved.items);
          return false;
        }
      }
    } catch (error) { this.lastPlacementError = error.message; return false; }
    finally { this.placementSaving = false; }
    this.scene.remove(this.placing.ghost);
    this.placing = null;
    return true;
  }
  async confirmPlacing() {
    const p = this.placing; if (!p || this.placementSaving) return false;
    // 칸 가운데 (placing.x · z): 그린 자리(ghost)는 벽걸이면 벽까지 밀려 있어 저장할 자리가 아님
    const x = p.x, z = p.z;
    const grid = this.propertyId ? 100 : 2;
    const next = { itemId: p.it.id, x: Math.round(x * grid) / grid, z: Math.round(z * grid) / grid, rot: p.rot, ...(this.floor ? { floor: this.floor } : {}) };
    const shelf = this.surfaceOf(p.it, { ...next, shelf: p.shelf })?.shelf; // 받침 위 소품만 단을 저장 (윗면 0 은 생략)
    if (shelf) next.shelf = shelf;
    {
      const max = this.placementLimits?.maxFurniture;
      this.lastPlacementError = max && this.layout.length >= max ? `이 집에는 가구를 ${max}개까지 놓을 수 있어요`
        : this.propertyId ? placementError(next.itemId, next.x, next.z, next.rot, this.floorLayout(), this.placementLimits, next.shelf) : layoutError([...this.layout, next]);
      if (this.lastPlacementError) return false;
      if (!this.draft) this.placementSaving = true;
      if (!this.draft) try {
        const saved = await this.onLayout?.([...this.layout, next]);
        if (saved?.ok === false) {
          this.lastPlacementError = saved.message;
          if (saved.items || saved.house) this.setLayout(saved.items || saved.house);
          return false;
        }
      } catch (error) { this.lastPlacementError = error.message; return false; }
      finally { this.placementSaving = false; }
    }
    this.layout.push(next);
    this.scene.remove(p.ghost);
    this.placing = null;
    this.rebuildFurniture();
    return true;
  }
  get saving() { return this.placementSaving; }
  set saving(value) { this.placementSaving = value; }
  pickUp(f) {
    if (this.saving) return;
    const i = this.layout.indexOf(f.h); if (i < 0) return;
    this.layout.splice(i, 1);
    this.rebuildFurniture();
    this.startPlacing(f.h.itemId, f.h);
  }
  // 비스듬한 꾸미기 시점의 카메라 거리 · 바라보는 곳 (editCamera.angledEditFit) — 화면 비율 · 방 크기가 같으면 다시 셈하지 않음
  angledEditFit() {
    const cam = this.camera, key = `${cam.aspect}|${cam.fov}|${this.editAngle}|${this.halfX}|${this.halfZ}|${this.editInset}`;
    if (this.editFitKey !== key) {
      this.editFitKey = key;
      this.editFit = angledEditFit({ aspect: cam.aspect, fov: cam.fov, angle: this.editAngle, halfX: this.halfX, halfZ: this.halfZ, wallH: WALL_H, inset: this.editInset || 0 });
    }
    return this.editFit;
  }
  // 꾸미기 중 화면 클릭 (x, y: -1..1): 놓는 중인 가구를 그 바닥으로 (비스듬한 시점이라 바닥 평면과 만나는 곳) · 선반장 위면 빈 단
  movePlacingTo(x, y) {
    const p = this.placing;
    if (!this.editMode || !p || !this.propertyId) return false;
    this.camera.updateMatrixWorld();
    _clickRay.setFromCamera(_clickAt.set(x, y), this.camera);
    if (!_clickRay.ray.intersectPlane(_floorPlane, _clickHit)) return false;
    Object.assign(p, clampPlacementCenter(p.it.id, Math.round((_clickHit.x - this.ox) * 4) / 4, Math.round(_clickHit.z * 4) / 4, p.rot, this.placementLimits));
    p.shelf = Math.max(0, fitShelf(p.it.id, p.x, p.z, p.rot, this.floorLayout(), this.placementLimits, p.shelf));
    return true;
  }
  // 꾸미기 판이 가린 화면 왼쪽 몫 (0..1): 방을 판 옆 남은 곳에 꽉 차게 · 가운데로 (가구점 놓아 보기 FurnitureTryRoom.aim 과 같음)
  //  꾸미기 카메라는 editFocus 를 두 번 더함 (보간 목표 + WASD 이동량) → 보이는 가로 폭의 inset/4 만큼
  aimEdit(inset) {
    this.editInset = inset;
    const dist = this.angledEditFit().d * (this.editZoom || 1);
    this.editFocus.x = -inset / 4 * 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect;
  }
  // 꾸미기 중 놓는 가구를 방에서 뺌 (옮기던 가구도 → 회원 집 한 번에 확정 배치)
  discardPlacing() {
    const p = this.placing; if (!p || this.placementSaving) return;
    this.scene.remove(p.ghost);
    this.placing = null;
  }
  // evenPlacing: 놓는 중에도 놓인 가구를 고름 (회원 집 한 번에 확정 배치: 지금 가구를 그 자리에 두고 다른 가구를 집음)
  pickFurnitureAt(x, y, evenPlacing = false) {
    if (!this.editMode || (this.placing && !evenPlacing)) return null;
    this.camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    for (const hit of ray.intersectObjects(this.furnRoot.children, true)) {
      const selected = this.furn.find(({ g }) => {
        for (let node = hit.object; node; node = node.parent) if (node === g) return true;
        return false;
      });
      if (selected) return selected;
    }
    return null;
  }
  // 서버가 돌려준 배치로 바꿈 (저장이 거절됐을 때)
  setLayout(items) {
    if (this.kind !== 'home') return;
    if (this.placing) { this.scene.remove(this.placing.ghost); this.placing = null; }
    this.layout = items.map(({ itemId, x, z, rot, floor, shelf }) => ({ itemId, x, z, rot: rot || 0, ...(floor ? { floor } : {}), ...(shelf ? { shelf } : {}) }));
    this.rebuildFurniture();
  }
  // 가구를 더 놓을 수 있는지: 가진 개수 - 놓인 개수
  placedCount(itemId) { return this.layout.filter((h) => h.itemId === itemId).length + (this.placing?.it.id === itemId ? 1 : 0); }

  // ---------- 플레이어 ----------
  setLook(look) {
    const pos = this.player ? this.player.position.clone() : new THREE.Vector3(...(this.spawn || [0, 0, this.halfZ - 1.2]));
    const ry = this.player ? this.player.rotation.y : Math.PI;
    if (this.avatar) this.scene.remove(this.avatar.root);
    this.avatar = new Avatar(look, { height: 1.7 });
    this.player = this.avatar.root;
    this.player.position.copy(pos); this.player.rotation.y = ry;
    this.player.visible = !this.editMode;
    this.scene.add(this.player);
  }
  // 👗 피팅룸 (성수 옷가게) · 💇 프라이빗 룸 (미용실) · 💬 상담실 (성형외과): 따로 된 방으로 바꿈 (fittingBooth.js · 가게마다 다른 방) — 가게 · 다른 주민 · 가게 주인은 숨기고 내 캐릭터 · 방 · 빛만 (카메라는 거울 시점 그대로)
  //  입어 볼 때마다 setLook 이 새 캐릭터를 장면에 붙여도 그대로 보임 · 끄면 숨겼던 것을 되돌림 (다른 주민은 engine 이 다음 프레임에 다시 보임)
  setFitting(on) {
    if (!!on === !!this.fitting) return;
    if (on) {
      this.booth ||= fittingBooth(this.kind);
      this.booth.position.set(this.player.position.x, 0, this.player.position.z);
      const hidden = this.scene.children.filter((o) => o.visible && !o.isLight && o !== this.player);
      for (const o of hidden) o.visible = false;
      this.fitting = { hidden, background: this.scene.background };
      this.scene.background = new THREE.Color(boothBackground(this.kind));
      this.scene.add(this.booth);
    } else {
      for (const o of this.fitting.hidden) if (o.parent === this.scene) o.visible = true;
      this.scene.background = this.fitting.background;
      this.scene.remove(this.booth);
      this.fitting = null;
    }
  }
  canWalk(x, z) {
    if (Math.abs(x - this.ox) > this.halfX - 0.35 || z < -this.halfZ + 0.35 || z > this.halfZ - 0.05) return false;
    for (const c of [...this.colliders, ...this.furnColliders(), ...(this.marketCollider ? [this.marketCollider] : [])]) if (x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3) return false;
    return true;
  }

  movePlayer(dx, dz) {
    const p = this.player.position;
    if (this.canWalk(p.x + dx, p.z)) p.x += dx;
    if (this.canWalk(p.x, p.z + dz)) p.z += dz;
  }

  // 매 프레임 몸 움직임 (앉는 자리가 있는 실내는 바꿔 씀) · 내 집 소파 · 의자 · 벤치에 앉았으면 다리를 접음
  animatePlayer(dt, t, moving) {
    this.avatar.animate(dt, t, { moving, yaw: this.yaw, fidget: !this.homeSeat });
    if (this.kind === 'home') this.avatar.seatPose(dt, !!this.homeSeat);
  }

  // 내 집 가구에 앉기 (가까이 가서 E): 서 있을 때 엉덩이 높이를 재 두고 좌석 윗면(seatH)에 엉덩이가 닿게 · 가구 정면을 봄
  sitSeat(seat) {
    if (!this.homeSeat) {
      const p = this.player.position;
      this.seatFrom = this.seatSlide ? [this.seatSlide.x1, this.seatSlide.z1] : [p.x, p.z]; // 앉기 전 서 있던 자리 (일어서면 먼저 그리로)
      this.seatSlide = null;
      this.seatDrop = this.avatar.seatDrop();
    }
    this.homeSeat = { x: seat.x, z: seat.z, yaw: seat.yaw, seatH: seat.seatH };
    this.yaw = this.player.rotation.y = seat.yaw;
  }
  // 일어나기: 앉기 전 자리 → 가구 앞 → 왼쪽 → 오른쪽 중 처음으로 빈 곳으로 짧게 미끄러져 섬 (seatStand.js) · people: 같은 방 다른 주민 [[x, z]]
  standSeat(people = []) {
    const s = this.homeSeat;
    if (!s) return;
    const seat = [s.x, s.z];
    const [x1, z1] = pickStandSpot({ seat, away: seatAway(seat, s.yaw), saved: this.seatFrom },
      (x, z) => this.canWalk(x, z) && !people.some(([px, pz]) => Math.hypot(px - x, pz - z) < PERSON_CLEAR));
    this.seatSlide = { x0: s.x, z0: s.z, x1, z1, t: 0 };
    if (Math.hypot(x1 - s.x, z1 - s.z) > 0.05) this.yaw = this.player.rotation.y = Math.atan2(x1 - s.x, z1 - s.z);
    this.player.position.y = 0;
    this.homeSeat = null;
    this.seatFrom = null;
  }

  // 거울 보며 캐릭터 돌리기 (mirrorSpin.js): 끄는 동안 손을 따라 돌고 놓으면 부드럽게 멈춤 · 정면 버튼
  spinMirror(dx, dt) { spinMirror(this.mirror, dx, dt); }
  releaseMirror(still = false) { releaseMirror(this.mirror, still); }
  faceFront() { faceFront(this.mirror); }

  // 매 프레임: 움직이고 가장 가까운 대상 돌려주기
  //  mirror: 거울 보며 고르는 중 ('face' 성형외과·미용실 / 'body' 옷) → 카메라 쪽으로 돌아서고 카메라가 다가감
  //  stick: 모바일 조이스틱 { x: 오른쪽, y: 앞 } (키를 안 누를 때만)
  update(dt, t, keys, busy, mirror = null, stick = null) {
    if (this.drum) this.drum.rotation.y = t * 0.9;
    if (this.ticking) for (const f of this.ticking) f.g.userData.tick(t, this.camera?.position || this.player?.position);
    const seat = this.homeSeat, slide = !seat && this.seatSlide;
    if (seat) this.player.position.set(seat.x, (seat.seatH - this.seatDrop) * (this.avatar.seatW || 0), seat.z); // 엉덩이가 좌석 윗면에
    if (slide) { // 일어서는 중: 짧게 미끄러져 선 곳으로 (그 사이엔 걷지 않음)
      const step = slideStep(slide, dt);
      this.player.position.set(step.x, 0, step.z);
      if (step.done) this.seatSlide = null;
    }
    busy = busy || !!seat || !!slide;
    let f = 0, r = 0, push = 1;
    if (!busy && !this.saving) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1;
      if (!f && !r && stick) { f = stick.y; r = stick.x; push = Math.max(0.35, Math.min(1, Math.hypot(f, r))); }
    }
    const moving = !!(f || r), p = this.player.position;
    // 카메라: 꾸미기(위에서) > 거울 > 따로 잡은 시점(cameraPose) · C 방 전체 보기 > 따라가기
    const camMode = this.editMode && this.kind === 'home' ? 'edit' : mirror ? 'mirror' : this.view && !this.view.overview ? 'follow' : 'fixed';
    if (camMode !== this.camMode) { this.camMode = camMode; this.camSwitchT = this.camPos ? 2 : 0; }
    if (moving && this.editMode && this.propertyId && this.placing) {
      const step = 3.8 * dt / Math.hypot(f, r);
      Object.assign(this.placing, movePlacement(this.placing.it.id, this.placing.x, this.placing.z,
        this.placing.rot, r * step, -f * step, this.floorLayout(), this.placementLimits, this.placing.shelf));
    } else if (moving && this.editMode && this.propertyId) {
      const step = 4.8 * dt / Math.hypot(f, r);
      this.editFocus.x = THREE.MathUtils.clamp(this.editFocus.x + r * step, -this.halfX, this.halfX);
      this.editFocus.z = THREE.MathUtils.clamp(this.editFocus.z - f * step, -this.halfZ, this.halfZ);
    } else if (moving && !this.editMode) {
      // 따라가기: W = 카메라 앞 (월드와 같음) · 고정 시점: W = 방 안쪽(-z)
      const m = moveDir(camMode === 'follow' ? this.view.yaw : 0, f, r), l = Math.hypot(m.x, m.z), sp = 3.8 * dt * push;
      const dx = (m.x / l) * sp, dz = (m.z / l) * sp;
      this.movePlayer(dx, dz);
      this.yaw = Math.atan2(dx, dz);
    }
    if (camMode === 'follow' && this.view.bodyYaw() !== null) this.yaw = this.view.bodyYaw(); // 1인칭: 몸은 늘 보는 쪽
    // 거울 보기: 정면을 보다가 끌어서 돌린 만큼 (손을 떼면 돌던 힘이 부드럽게 줄어듦) · 거울을 그만 보면 다음에 다시 정면부터
    if (mirror) { stepMirror(this.mirror, dt); this.yaw = this.mirror.yaw; }
    else Object.assign(this.mirror, { yaw: 0, spin: 0, held: false });
    this.animatePlayer(dt, t, moving && !this.editMode);
    if (this.keeper) {
      const d = Math.hypot(p.x, p.z + 2.9);
      this.keeper.animate(dt, t, { yaw: Math.atan2(p.x, p.z + 2.9), wave: d < 3 && Math.sin(t * 0.9) > 0.6 });
    }
    // 집 꾸미기 모드는 선택한 가구를 직접 움직이고, 기존 내 집 모드는 캐릭터 앞에 둔다.
    if (this.placing) {
      const g = this.placing.ghost;
      const gx = this.editMode && this.propertyId ? this.placing.x + this.ox : THREE.MathUtils.clamp(Math.round((p.x + Math.sin(this.yaw) * 1.4) * 2) / 2, this.ox - this.halfX + 0.5, this.ox + this.halfX - 0.5);
      const gz = this.editMode && this.propertyId ? this.placing.z : THREE.MathUtils.clamp(Math.round((p.z + Math.cos(this.yaw) * 1.4) * 2) / 2, -this.halfZ + 0.5, this.halfZ - 0.6);
      if (!(this.editMode && this.propertyId)) { this.placing.x = gx - this.ox; this.placing.z = gz; } // 기존 내 집: 캐릭터 앞 칸
      const on = this.surfaceOf(this.placing.it, { x: gx - this.ox, z: gz, rot: this.placing.rot, floor: this.floor, shelf: this.placing.shelf }); // 테이블 위로 옮기면 윗면 (선반장은 고른 단) 에 떠 보임
      this.placeModel(g, this.placing.it, gx - this.ox, gz, this.placing.rot, this.floor, (on ? on.y : 0) + 0.02 + Math.sin(t * 5) * 0.03);
    }
    // 카메라: 방 앞 위에서, 플레이어를 살짝 따라감
    //  거울 보기: 앞에서 가까이. 판이 덮지 않는 빈 곳 가운데에 얼굴(또는 온몸)이 빈 곳의 65% 크기로 오게
    let wantPos, wantLook;
    this.view?.update(dt, p, _fPos, _fLook, camMode === 'follow');
    if (this.editMode && this.kind === 'home') {
      const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
      const height = Math.max(9, (this.halfZ * 2 + 0.5) / (2 * Math.tan(halfFov)),
        (this.halfX * 2 + 0.5) / (2 * this.camera.aspect * Math.tan(halfFov))) * 1.35 * 1.5 * (this.editZoom || 1); // editZoom: 가구점 놓아 보기는 더 가까이
      if (this.editAngle) { // editAngle: 위가 아니라 앞 위에서 비스듬히 (내려다보는 각도 rad) · 방(바닥 + 벽)이 화면에 꽉 차는 거리 · 위아래 가운데
        const a = this.editAngle, { d, aim } = this.angledEditFit(), dist = d * (this.editZoom || 1);
        wantPos = _camPos.set(this.editFocus.x + this.ox, dist * Math.sin(a), this.editFocus.z + aim + dist * Math.cos(a));
        wantLook = _camLook.set(this.editFocus.x + this.ox, 0, this.editFocus.z + aim);
      } else {
        wantPos = _camPos.set(this.editFocus.x + this.ox, height, this.editFocus.z);
        wantLook = _camLook.set(this.editFocus.x + this.ox, 0, this.editFocus.z);
      }
    } else if (mirror) {
      const a = freeArea(), face = mirror === 'face', asp = this.camera.aspect;
      const size = face ? 1.2 : 2.1, focusY = face ? 1.45 : 0.95, fill = 0.65; // 머리+모자 / 온몸 (m)
      const half = Math.max(size / (fill * a.h), size / (fill * a.w * asp)) / 2; // 화면 절반 높이 (m)
      const d = half / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const lx = THREE.MathUtils.clamp(p.x - a.x * half * asp, this.ox - this.halfX + 0.6, this.ox + this.halfX - 0.6);
      const ly = p.y + focusY - a.y * half;
      wantLook = _camLook.set(lx, ly, p.z);
      wantPos = _camPos.set(lx, ly + d * 0.12, p.z + d); // 살짝 내려다봄
    } else if (camMode === 'fixed' && this.cameraPose) {
      const pose = this.cameraPose(p);
      wantPos = _camPos.set(...pose.position);
      wantLook = _camLook.set(...pose.target);
    } else if (camMode === 'follow') {
      const held = this.heldView?.(p); // 앉은 자리처럼 따로 잡은 시점 (멀티캠퍼스 책상)
      wantPos = held ? _camPos.set(...held.position) : _fPos;
      wantLook = held ? _camLook.set(...held.target) : _fLook;
    } else {
      const cx = this.ox + (p.x - this.ox) * 0.35;
      wantPos = _camPos.set(cx, 8.2, 9.6);
      wantLook = _camLook.set(cx, 0.6, -0.3);
    }
    // 따라가기는 상태를 그대로 따라감 (드래그가 밀리지 않게) · 시점이 바뀐 직후만 부드럽게 넘어가다 거의 닿으면 붙음
    if (this.camSwitchT) {
      this.camSwitchT = Math.max(0, this.camSwitchT - dt);
      if (camMode === 'follow' && this.camPos.distanceToSquared(wantPos) < 0.0025) this.camSwitchT = 0;
    }
    const k = !this.camPos ? 1 : camMode === 'follow' && !this.camSwitchT ? 1 : 1 - Math.exp(-dt * 5);
    this.camPos ||= new THREE.Vector3(); this.camLook ||= new THREE.Vector3();
    const topDown = this.editMode && this.kind === 'home';
    if (topDown) {
      // 배치 시점으로 진입하는 움직임만 보간하고, WASD 이동량은 그대로 더한다.
      this.editBasePos ||= this.camPos.clone();
      this.editBaseLook ||= this.camLook.clone();
      this.editBasePos.lerp(wantPos, k);
      this.editBaseLook.lerp(wantLook, k);
      this.camPos.copy(this.editBasePos);
      this.camLook.copy(this.editBaseLook);
      this.camPos.x += this.editFocus.x; this.camPos.z += this.editFocus.z;
      this.camLook.x += this.editFocus.x; this.camLook.z += this.editFocus.z;
    } else {
      this.camPos.lerp(wantPos, k);
      this.camLook.lerp(wantLook, k);
    }
    this.editBlend = THREE.MathUtils.clamp(this.editBlend + (topDown && !this.editAngle ? 1 : -1) * dt * 2.5, 0, 1); // 비스듬한 시점은 화면 위 = 하늘 그대로
    const blend = this.editBlend * this.editBlend * (3 - 2 * this.editBlend);
    this.camera.up.set(0, 1 - blend, -blend).normalize();
    if (topDown && (this.editBlend === 1 || this.editAngle) && this.editBasePos.distanceToSquared(wantPos) < 0.0001) {
      this.editBasePos.copy(wantPos);
      this.editBaseLook.copy(wantLook);
      this.camPos.copy(wantPos);
      this.camLook.copy(wantLook);
      this.camPos.x += this.editFocus.x; this.camPos.z += this.editFocus.z;
      this.camLook.x += this.editFocus.x; this.camLook.z += this.editFocus.z;
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    const hideFront = topDown && !!this.editAngle; // 비스듬히 꾸미는 중: 앞 벽을 숨겨 방 앞쪽까지 보이게
    if (this.frontHidden !== hideFront) { this.frontHidden = hideFront; for (const m of this.frontParts || []) m.visible = !hideFront; }
    // 1인칭: 머리만 숨김 (몸·손은 보임) · 눈앞 가구가 잘리지 않게 near 를 당김 · 좁은 방이 답답하지 않게 시야를 넓힘
    const fpT = camMode === 'follow' ? this.view.fpT : 0, fpSeen = (this.fpSeen = fpT >= 0.5);
    this.player.visible = !this.editMode;
    this.avatar.hideHeadNear(this.camPos, fpSeen);
    const near = fpSeen ? 0.03 : 0.1, fov = this.baseFov() + 16 * fpT * fpT * (3 - 2 * fpT);
    if (this.camera.near !== near || this.camera.fov !== fov) { this.camera.near = near; this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.view?.see(dt, this.camPos, p, camMode !== 'edit' && camMode !== 'mirror', camMode !== 'edit');

    if (seat && !this.editMode) return { kind: 'leaveSeat', x: seat.x, z: seat.z, r: 1, label: '일어나기' };
    if (busy || (this.editMode && this.propertyId)) return null;
    let best = null, bd = Infinity;
    for (const s of this.spots) { const d = Math.hypot(s.x - p.x, (s.y || 0) - p.y, s.z - p.z); if (d < s.r && d < bd) { bd = d; best = s; } }
    // 내 집 소파 · 의자 · 벤치: 가까운 빈 자리에 앉기 (놓는 중이 아닐 때)
    if (this.kind === 'home' && !this.placing) {
      for (const st of this.seatSpots()) {
        const d = Math.hypot(st.x - p.x, st.z - p.z);
        if (d < 0.95 && d < bd) { bd = d; best = { kind: 'seat', seat: st, x: st.x, z: st.z, label: `${st.f.it.name}에 앉기` }; }
      }
    }
    if (!best && this.kind === 'home' && !this.placing && !this.propertyId) {
      for (const fu of this.furn) {
        const d = Math.hypot(fu.h.x - p.x, fu.h.z - p.z);
        if (d < 1.4 && d < bd) { bd = d; best = { kind: 'furn', f: fu, label: `${fu.it.name} 옮기기` }; }
      }
    }
    return best;
  }

  baseFov() { return this.camera.aspect < 1 ? 58 : 40; }
  resize(aspect) { this.camera.aspect = aspect; this.camera.fov = this.baseFov(); this.camera.updateProjectionMatrix(); }
  dispose() { this.scene.traverse((o) => { if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose?.(); }); }
}

export { blobShadow, basic };
