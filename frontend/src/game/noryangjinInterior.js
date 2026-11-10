// ============================================================
//  🐟 노량진 수산시장 안 (한 층 · 22 × 18m)
//  - 입구(앞 가운데)로 들어오면 가운데 통로 끝 정면에 '생선 매입' 코너 → 매입상에게 E 로 생선 팔기
//  - 양옆 벽: 줄무늬 차양 아래 활어 수조 3개씩 · 통로 양옆: 지붕틀 달린 얼음 진열대 · 뒤 모서리: 회 손질대
//  - 배치 숫자 · 걷기 판정은 marketNavigation.js 한 곳에서 (손님 동선 · 안내 화살표도 같은 숫자)
//  - 다른 가게와 같은 둥근 툰 상자(world.js box)와 색으로 짓는다 — 따로 불러오는 모델 없음
// ============================================================
import * as THREE from 'three';
import { Interior } from './interior.js';
import { box } from './world.js';
import { toonMat } from './toon.js';
import { canvasTexture, signTexture, stripeTexture } from './textures.js';
import {
  MarketNavigation, MARKET_NAVIGATION as nav, MARKET_HALF, MARKET_WALL, MARKET_BUYER, MARKET_BUYER_COUNTER,
  MARKET_FISH_TANKS, MARKET_ICE_DISPLAYS, MARKET_FILLET_TABLES,
} from './marketNavigation.js';
import { MARKET_CAMERAS, marketCameraPose } from './marketCamera.js';
import { Avatar, npcLook } from './character.js';
import { makeSeaFishModel } from './seaFishModel.js';
import { Merger } from './city.js';
import { iceDisplayDetails, cashierDetails, buyerBackDetails, filletDetails, seeded } from './noryangjinDetails.js';
import { marketDisplaySpeciesForTub } from './seaFishCatalog.js';
import { MarketNpcVisitors, MARKET_CROWD_LOOKS } from './marketNpcVisitors.js';
import { MarketBuyerGuide } from './marketBuyerGuide.js';

// 시장 색: 크림 벽 · 흰 타일 징두리 · 바다색 띠 · 남색 받침 · 스테인리스 · 매입 코너만 노란색으로 눈에 띄게
export const MARKET_COLORS = Object.freeze({
  wall: '#fbf7ef', tile: '#eef4f3', trim: '#3f8cb5', navy: '#2f5d7a', steel: '#cfd8da', rim: '#a9bcc0',
  floor: '#cbd9d6', grout: '#a9bdb8', aisle: '#a9cfd9', ice: '#f3fafb', wood: '#d6a678', highlight: '#ffd34d',
});
const C = MARKET_COLORS;
const WALL_H = MARKET_WALL.height, HX = MARKET_HALF.x, HZ = MARKET_HALF.z, T = MARKET_WALL.thick;
const IN_X = HX - T / 2, IN_Z = HZ - T / 2;
const STALL_NAMES = ['바다상회', '은빛수산', '파도수산', '청해수산', '한빛상회', '동해수산'];
const FISH_SCALE = { MINNOW: 0.5, ANCHOVY: 0.55, JACK_MACKEREL: 0.68, MACKEREL: 0.72, ROCKFISH: 0.7, SEA_BREAM: 0.74 };

// 바닥 타일: 연한 물빛 회색 1m 타일 (캔버스 한 장 = 4 × 4 타일)
function floorTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = C.floor; ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) ctx.fillRect(i * 64 + 3, j * 64 + 3, 58, 58);
  ctx.strokeStyle = C.grout; ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath(); ctx.moveTo(i * 64, 0); ctx.lineTo(i * 64, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * 64); ctx.lineTo(256, i * 64); ctx.stroke();
  }
  return canvasTexture(c, true);
}

export class NoryangjinInterior extends Interior {
  constructor(options) { super('noryangjin', options); }

  buildRoom() {
    this.halfX = HX; this.halfZ = HZ;
    this.owned = []; // 이 입장에서 만든 재질 · 텍스처 (box 의 공용 재질 · 형상은 건드리지 않음)
    this.fishModels = [];
    this.scene.background = new THREE.Color('#dce9ed');
    this.camera.far = 200;
    this.navigation = new MarketNavigation();
    this.spawn = nav.spawn;
    this.cameraMode = 'wide'; // C 전체 보기 모양 — 따라가기는 view.overview = false
    this.loadState = 'ready';
    this.ready = Promise.resolve(true);
    const glass = this.own(toonMat({ color: '#bfe6ef', transparent: true, opacity: 0.22, depthWrite: false }));
    const water = this.own(toonMat({ color: '#4fa8c4', transparent: true, opacity: 0.3, depthWrite: false }));
    this.mats = { glass, water, lamp: this.own(toonMat({ color: '#fff6d8', emissive: '#fff1c4' })) };

    // 소품 디테일(부순 얼음 · 자갈 · 해초 · 금전등록기 · 회 접시 …)은 한 덩어리로 합쳐 한 번에 그림 (noryangjinDetails.js)
    this.detail = new Merger({ round: false }); // 작은 소품이라 모서리를 둥글게 깎지 않음 (삼각형 1/9)
    this.buildShell();
    MARKET_FISH_TANKS.forEach((tank, index) => this.buildWallStall(tank, index));
    MARKET_ICE_DISPLAYS.forEach((display, index) => this.buildIceDisplay(display, index));
    this.buildBuyerCorner();
    this.buildFilletStations();
    const detail = this.detail.build();
    this.own(detail.geometry); // 재질(vcMat)은 섬 전체가 같이 쓰므로 버리지 않음
    this.scene.add(detail);

    // 정면 매입상 (카운터 뒤에서 입구 쪽을 봄)
    this.buyer = new Avatar(npcLook({ type: 'bear', fur: '#9b7656', shirt: '#3f8cb5', pants: '#284a67', accent: '#e5c9a7' }), { height: 1.7 });
    this.buyer.root.position.set(MARKET_BUYER.x, 0, MARKET_BUYER.z);
    this.buyer.root.rotation.y = MARKET_BUYER.yaw;
    this.scene.add(this.buyer.root);
    // 떠 있는 🐟 표시 · 가운데 통로 바닥 화살표 (marketBuyerGuide.js)
    this.buyerGuide = new MarketBuyerGuide(this.scene);
    this.buyerGuide.setVisible(true);
    this.filletWorkers = MARKET_FILLET_TABLES.map(({ center: [x, , z], size: [, , d] }, index) => {
      const avatar = new Avatar(npcLook({ type: 'human', shirt: index ? '#f0efe5' : '#dbeef0',
        pants: '#304e62', hair: index ? '#44302b' : '#252d31', hairStyle: index ? 'bob' : 'short' }), { height: 1.7 });
      avatar.root.position.set(x, 0, z - d / 2 - 0.42);
      this.scene.add(avatar.root);
      return avatar;
    });
    this.marketVisitors = new MarketNpcVisitors({
      scene: this.scene, navigation: this.navigation, pooled: true, visible: true,
      createAvatar: (_route, index) => new Avatar(npcLook(MARKET_CROWD_LOOKS[index]), { height: 1.7 }),
    });
    const { spot } = MARKET_BUYER;
    this.spots.push({ kind: 'fish-buyer', x: spot.x, y: 0, z: spot.z, r: spot.r,
      label: '수산시장 매입상에게 생선 팔기', name: '수산시장 매입상' });
  }

  own(resource) { this.owned.push(resource); return resource; }

  // 벽 · 바닥에 붙는 메시: 카메라가 그 벽 밖으로 나가면 반투명 (cameraWalls 의 pick)
  wallBox(id, w, h, d, color, x, y, z) {
    const mesh = box(w, h, d, color, x, y, z, this.scene);
    mesh.userData.marketWallId = id;
    return mesh;
  }

  makeSign(text, w, h, { bg = C.wall, fg = C.navy, size = 30, px = 256 } = {}) {
    const map = this.own(signTexture(text, { w: px, h: Math.round(px * h / w), size, bg, fg }));
    return new THREE.Mesh(this.own(new THREE.PlaneGeometry(w, h)), this.own(toonMat({ map })));
  }

  // ---------- 바닥 · 벽 ----------
  buildShell() {
    const S = this.scene;
    const tex = this.own(floorTexture());
    tex.repeat.set(HX * 2 / 4, HZ * 2 / 4);
    const floor = new THREE.Mesh(this.own(new THREE.PlaneGeometry(HX * 2, HZ * 2)), this.own(toonMat({ map: tex })));
    floor.rotation.x = -Math.PI / 2; S.add(floor);
    // 입구 → 매입 카운터까지 이어지는 가운데 통로 띠 (들어오자마자 시선이 정면으로)
    const counterFront = MARKET_BUYER_COUNTER.center[2] + MARKET_BUYER_COUNTER.size[2] / 2;
    const runner = new THREE.Mesh(this.own(new THREE.PlaneGeometry(2.6, IN_Z - counterFront)), toonMat(C.aisle));
    runner.rotation.x = -Math.PI / 2; runner.position.set(0, 0.012, (IN_Z + counterFront) / 2); S.add(runner);
    for (const sx of [-1, 1]) box(0.08, 0.02, IN_Z - counterFront, C.trim, sx * 1.34, 0.016, (IN_Z + counterFront) / 2, S);
    // 입구 발판 (나가기)
    box(MARKET_WALL.door * 2 - 0.6, 0.04, 0.9, C.trim, 0, 0.03, IN_Z - 0.45, S);
    const exit = this.makeSign('출구  EXIT', 2.2, 0.42, { bg: C.trim, fg: '#ffffff', size: 26 });
    exit.rotation.x = -Math.PI / 2; exit.position.set(0, 0.055, IN_Z - 0.45); S.add(exit);

    // 벽 4면: 크림 벽 · 1.4m 흰 타일 징두리 · 바다색 띠 · 남색 걸레받이 · 위쪽 띠
    const wall = (id, w, d, x, z, inward) => {
      this.wallBox(id, w, WALL_H, d, C.wall, x, WALL_H / 2, z);
      const [ix, iz] = inward, along = w > d ? [w, 0.06, 0] : [0.06, 0, d];
      const ox = x + ix * (T / 2 + 0.03), oz = z + iz * (T / 2 + 0.03);
      const piece = (h, color, y, depth = 0.06) => this.wallBox(id, along[0] || depth, h, along[0] ? depth : along[2], color, ox, y, oz);
      piece(1.4, C.tile, 0.7);
      piece(0.14, C.trim, 1.45, 0.09);
      piece(0.22, C.navy, 0.11, 0.1);
      piece(0.12, C.trim, WALL_H - 0.12, 0.09);
    };
    wall('back', HX * 2 + T, T, 0, -HZ, [0, 1]);
    wall('left', T, HZ * 2, -HX, 0, [1, 0]);
    wall('right', T, HZ * 2, HX, 0, [-1, 0]);
    const frontW = HX - MARKET_WALL.door;
    for (const sx of [-1, 1]) wall('front', frontW, T, sx * (HX + MARKET_WALL.door) / 2, HZ, [0, -1]);
    // 입구 문틀 + 위 간판
    for (const sx of [-1, 1]) this.wallBox('front', 0.36, WALL_H, 0.5, C.navy, sx * MARKET_WALL.door, WALL_H / 2, HZ);
    this.wallBox('front', MARKET_WALL.door * 2 + 0.36, 0.9, 0.5, C.navy, 0, WALL_H - 0.45, HZ);
  }

  // ---------- 양옆 벽: 활어 수조 가게 ----------
  buildWallStall({ center: [x, , z], size: [w, h, d] }, index) {
    const S = this.scene, side = Math.sign(x), face = x - side * w / 2; // face: 통로 쪽 수조 앞면 x
    const species = marketDisplaySpeciesForTub(index);
    const baseH = 0.5;
    box(w, baseH, d, C.navy, x, baseH / 2, z, S);
    box(w + 0.04, 0.06, d + 0.04, C.trim, x, baseH, z, S);
    const glassH = h - baseH;
    const pane = (pw, pd, px, pz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(pw, glassH, pd), this.mats.glass);
      m.position.set(px, baseH + glassH / 2, pz); m.renderOrder = 3; S.add(m); this.own(m.geometry);
    };
    pane(0.05, d, face + side * 0.03, z);
    pane(w, 0.05, x, z - d / 2 + 0.03); pane(w, 0.05, x, z + d / 2 - 0.03);
    const waterBody = new THREE.Mesh(new THREE.BoxGeometry(w - 0.12, glassH - 0.18, d - 0.12), this.mats.water);
    waterBody.position.set(x, baseH + (glassH - 0.18) / 2, z); waterBody.renderOrder = 2; S.add(waterBody); this.own(waterBody.geometry);
    // 테두리 (스테인리스) · 앞 모서리 기둥
    box(0.08, 0.08, d, C.rim, face + side * 0.03, h, z, S);
    for (const sz of [-1, 1]) box(0.08, glassH, 0.08, C.rim, face + side * 0.03, baseH + glassH / 2, z + sz * (d / 2 - 0.04), S);
    // 물고기 3마리: 통로 쪽을 보며 헤엄
    for (const [i, dz] of [-0.75, 0.1, 0.8].entries()) {
      const fish = makeSeaFishModel(species.code);
      fish.scale.setScalar(FISH_SCALE[species.code] ?? 0.65);
      fish.position.set(x + side * (0.25 - i * 0.18), baseH + 0.35 + i * 0.17, z + dz);
      fish.rotation.y = (side < 0 ? 0 : Math.PI) + (i - 1) * 0.5;
      S.add(fish); this.fishModels.push(fish);
    }
    // 수조 위 벽: 줄무늬 차양 · 가게 이름판 · 차양 아래 등
    const stripe = this.own(stripeTexture(C.trim, '#ffffff'));
    stripe.repeat.set(d / 0.5, 1);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, d + 0.3), this.own(toonMat({ map: stripe })));
    this.own(awning.geometry);
    awning.position.set(side * (IN_X - 0.6), 2.55, z);
    awning.rotation.z = side * 0.32; S.add(awning);
    box(0.06, 0.16, d + 0.3, C.trim, side * (IN_X - 1.17), 2.38, z, S);
    const name = this.makeSign(STALL_NAMES[index] ?? '수산', 2.3, 0.6, { bg: '#ffffff', fg: C.navy, size: 32 });
    name.position.set(side * (IN_X - 0.03), 3.3, z); name.rotation.y = -side * Math.PI / 2; name.userData.marketWallId = side < 0 ? 'left' : 'right';
    S.add(name);
    box(0.08, 0.06, d - 0.4, this.mats.lamp, side * (IN_X - 0.3), 2.25, z, S);
    // 앞면 가격표 (작은 흰 판)
    const tag = this.makeSign(species.name, 0.7, 0.26, { bg: '#ffffff', fg: C.navy, size: 22, px: 160 });
    tag.position.set(face + side * 0.07, baseH - 0.2, z); tag.rotation.y = -side * Math.PI / 2; S.add(tag);
  }

  // ---------- 통로 양옆: 얼음 진열대 (생선이 얼음 위에 누워 있음) ----------
  buildIceDisplay({ center: [x, , z], size: [w, h, d] }, index) {
    const S = this.scene;
    box(w - 0.2, h - 0.12, d - 0.2, C.navy, x, (h - 0.12) / 2, z, S);
    box(w - 0.12, 0.08, d - 0.12, C.trim, x, 0.14, z, S);
    box(w, 0.1, d, C.steel, x, h - 0.07, z, S);
    // 얼음 바닥: 가운데가 조금 높은 두 단
    box(w - 0.3, 0.1, d - 0.3, C.ice, x, h + 0.02, z, S);
    box(w * 0.36, 0.14, d - 0.5, '#ffffff', x, h + 0.1, z, S);
    // 생선: 진열대 양쪽 반을 어종 구역 여섯 칸으로 나눠, 칸마다 여러 마리를 제각각 방향 · 크기로 흩어 쌓음
    //  (겹치는 자리는 먼저 놓인 생선 위로 조금씩 올라가 포개짐 · 비늘 없는 가벼운 'pile' 모델)
    const r = seeded(91 + index), sections = 6, len = (d - 0.8) / sections, leafSpots = [], tagSpots = [], placed = [];
    for (const side of [-1, 1]) for (let i = 0; i < sections; i++) {
      const species = marketDisplaySpeciesForTub(index * 3 + i + (side > 0 ? 1 : 0));
      const z0 = z - d / 2 + 0.4 + i * len, xin = x + side * w * 0.1, xout = x + side * (w / 2 - 0.28);
      const count = species.code === 'MINNOW' || species.code === 'ANCHOVY' ? 9 : species.code === 'SEA_BREAM' ? 4 : 6;
      for (let k = 0; k < count; k++) {
        const fx = xin + (xout - xin) * r(), fz = z0 + 0.08 + (len - 0.16) * r();
        const near = placed.filter((p) => Math.hypot(p.x - fx, p.z - fz) < 0.22).length; // 겹치면 위로 포갬
        const holder = new THREE.Group();
        const fish = makeSeaFishModel(species.code, { detail: 'pile' });
        fish.rotation.x = -Math.PI / 2 + (r() - 0.5) * 0.35 * Math.min(1, near); // 위에 얹힌 생선은 살짝 기울어짐
        holder.add(fish);
        holder.scale.setScalar((FISH_SCALE[species.code] ?? 0.6) * 0.8 * (0.85 + r() * 0.3));
        holder.position.set(fx, h + 0.13 + Math.min(near, 3) * 0.045, fz);
        holder.rotation.y = (side > 0 ? 0 : Math.PI) + side * (r() - 0.5) * 2.2; // 대체로 손님 쪽, 제각각
        S.add(holder); this.fishModels.push(fish);
        placed.push({ x: fx, z: fz });
      }
      leafSpots.push({ x: x + side * w * 0.3, z: z0 + len * 0.5, yaw: side * 0.4 + r() });
      tagSpots.push({ x: x + side * (w / 2 - 0.18), z: z0 + len * 0.5, yaw: side > 0 ? 0 : Math.PI });
    }
    iceDisplayDetails(this.detail, { x, z, w, h, d, leafSpots, tagSpots, seed: 31 + index });
    // 가격표 (긴 면마다 3개)
    for (const side of [-1, 1]) for (const dz of [-d / 3, 0, d / 3]) {
      box(0.04, 0.22, 0.4, '#ffffff', x + side * (w / 2 + 0.01), h - 0.22, z + dz, S);
    }
    // 지붕틀: 네 기둥 · 위 틀 · 아래로 비추는 등 · 양쪽 이름판
    const top = 2.85;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.1, top - h, 0.1, C.navy, x + sx * (w / 2 - 0.12), (top + h) / 2, z + sz * (d / 2 - 0.12), S);
    for (const sx of [-1, 1]) box(0.12, 0.12, d, C.navy, x + sx * (w / 2 - 0.12), top, z, S);
    for (const sz of [-1, 1]) box(w, 0.12, 0.12, C.navy, x, top, z + sz * (d / 2 - 0.12), S);
    box(0.1, 0.06, d - 0.6, this.mats.lamp, x, top - 0.08, z, S);
    for (const dz of [-d / 4, d / 4]) box(w - 0.4, 0.06, 0.08, this.mats.lamp, x, top - 0.08, z + dz, S);
    const label = index ? '제철 선어' : '오늘의 횟감';
    for (const sz of [-1, 1]) {
      const plate = this.makeSign(label, 2.4, 0.55, { bg: '#ffffff', fg: C.navy, size: 32 });
      plate.position.set(x, top + 0.38, z + sz * (d / 2 - 0.12)); plate.rotation.y = sz > 0 ? 0 : Math.PI;
      S.add(plate);
      box(2.55, 0.68, 0.06, C.trim, x, top + 0.38, z + sz * (d / 2 - 0.12) - sz * 0.04, S);
    }
  }

  // ---------- 정면 끝: 생선 매입 코너 ----------
  buildBuyerCorner() {
    const S = this.scene;
    const { center: [x, , z], size: [w, h, d] } = MARKET_BUYER_COUNTER;
    // 카운터: 남색 몸통 · 노란 앞판 · 스테인리스 상판 · 저울 · 계량 접시
    box(w - 0.1, h - 0.08, d - 0.1, C.navy, x, (h - 0.08) / 2, z, S);
    box(w - 0.6, 0.5, 0.06, C.highlight, x, 0.5, z + d / 2 - 0.02, S);
    const front = this.makeSign('생선 팔아요 · 매입', 3.2, 0.36, { bg: C.highlight, fg: '#3b2a05', size: 24 });
    front.position.set(x, 0.5, z + d / 2 + 0.02); S.add(front);
    box(w + 0.1, 0.1, d + 0.1, C.steel, x, h, z, S);
    box(0.7, 0.05, 0.6, '#ffffff', x - 1.2, h + 0.07, z, S);
    box(0.55, 0.08, 0.45, C.navy, x + 1.25, h + 0.08, z, S);
    box(0.5, 0.32, 0.08, '#e8f2df', x + 1.25, h + 0.28, z - 0.18, S);
    box(0.62, 0.05, 0.5, C.rim, x + 1.25, h + 0.15, z + 0.04, S);
    cashierDetails(this.detail, { x, z, w, d, h });
    // 위 지붕틀 + 큰 노란 간판 (입구에서 곧장 보임)
    const top = 3.35;
    for (const sx of [-1, 1]) box(0.14, top, 0.14, C.navy, x + sx * (w / 2 + 0.1), top / 2, z, S);
    box(w + 0.5, 0.16, 0.2, C.navy, x, top, z, S);
    box(w - 0.4, 0.06, 0.1, this.mats.lamp, x, top - 0.12, z + 0.05, S);
    box(4.3, 0.95, 0.12, C.navy, x, top + 0.55, z - 0.02, S);
    const header = this.makeSign('🐟 생선 매입', 4.1, 0.8, { bg: C.highlight, fg: '#3b2a05', size: 40 });
    header.position.set(x, top + 0.55, z + 0.05); S.add(header);
    // 매입상 뒤: 왼쪽 얼음통 · 오른쪽 어상자 더미
    const bin = nav.colliders.find(({ name }) => name === 'buyer-ice-bin');
    const [bx, , bz] = bin.center, [bw, bh, bd] = bin.size;
    box(bw, bh, bd, C.trim, bx, bh / 2, bz, S);
    box(bw - 0.16, 0.06, bd - 0.16, C.ice, bx, bh + 0.01, bz, S);
    for (const [dx, dz] of [[-0.2, -0.9], [0.15, 0.2], [-0.1, 1.1]]) box(0.22, 0.1, 0.22, '#ffffff', bx + dx, bh + 0.06, bz + dz, S);
    const crates = nav.colliders.find(({ name }) => name === 'buyer-crate-stack');
    const [cx, , cz] = crates.center, [cw, , cd] = crates.size;
    const rowsZ = [], layers = (row) => (row === 1 ? 3 : 2);
    for (let row = 0; row < 3; row++) {
      const zz = cz - cd / 2 + 0.55 + row * (cd - 1.1) / 2;
      rowsZ.push(zz);
      for (let layer = 0; layer < layers(row); layer++) {
        box(cw - 0.1, 0.36, 0.95, layer % 2 ? '#e4e8de' : '#ffffff', cx, 0.19 + layer * 0.38, zz, S);
        box(cw - 0.25, 0.04, 0.8, C.rim, cx, 0.38 + layer * 0.38, zz, S);
      }
    }
    // 얼음통 · 어상자 맨 위 칸: 부순 얼음 + 얼음에 묻은 생선 두 마리씩
    const topY = (zz) => 0.38 + (layers(rowsZ.indexOf(zz)) - 1) * 0.38 + 0.02;
    buyerBackDetails(this.detail, { bin: { x: bx, z: bz, w: bw, d: bd, h: bh }, crates: { x: cx, w: cw, rowsZ }, topY });
    rowsZ.forEach((zz, row) => {
      for (const k of [-1, 1]) {
        const code = ['MACKEREL', 'JACK_MACKEREL', 'ROCKFISH'][(row + (k > 0 ? 1 : 0)) % 3];
        const holder = new THREE.Group(), fish = makeSeaFishModel(code);
        fish.rotation.x = -Math.PI / 2; holder.add(fish);
        holder.scale.setScalar(0.42);
        holder.position.set(cx, topY(zz) + 0.1, zz + k * 0.2);
        holder.rotation.y = Math.PI / 2 + k * 0.2;
        S.add(holder); this.fishModels.push(fish);
      }
    });
  }

  // ---------- 뒤 모서리: 회 손질대 ----------
  buildFilletStations() {
    const S = this.scene;
    MARKET_FILLET_TABLES.forEach(({ center: [x, , z], size: [w, h, d] }, index) => {
      box(w - 0.15, h - 0.1, d - 0.15, C.trim, x, (h - 0.1) / 2, z, S);
      box(w, 0.1, d, C.steel, x, h - 0.05, z, S);
      box(1.0, 0.07, 0.62, C.wood, x - 0.4, h + 0.03, z, S);
      box(0.62, 0.04, 0.6, '#ffffff', x + 0.75, h + 0.02, z, S);
      // 도마 위 손질하는 생선 (손님 쪽을 보며 옆으로 누움)
      const holder = new THREE.Group(), fish = makeSeaFishModel(index ? 'ROCKFISH' : 'SEA_BREAM');
      fish.rotation.x = -Math.PI / 2; holder.add(fish);
      holder.scale.setScalar(0.5);
      holder.position.set(x - 0.45, h + 0.1, z - 0.05);
      holder.rotation.y = 0.15;
      S.add(holder); this.fishModels.push(fish);
      filletDetails(this.detail, { x, z, w, d, h, seed: 51 + index });
      const sign = this.makeSign('회 뜨는 곳', 2.2, 0.55, { bg: '#ffffff', fg: C.navy, size: 32 });
      sign.position.set(x, 2.55, -IN_Z + 0.06); sign.userData.marketWallId = 'back'; S.add(sign);
      this.wallBox('back', 2.35, 0.68, 0.06, C.trim, x, 2.55, -IN_Z + 0.02);
    });
  }

  buildEntrance() {
    const [x, , z] = nav.exit.center;
    this.spots.push({ kind: 'exit', x, y: 0, z, r: 1.5, label: '수산시장 밖으로 나가기' });
  }

  // 생선을 들고 들어왔을 때: 바닥 화살표를 더 밝게 (매입상 앞에 닿으면 꺼짐)
  guideToBuyer() { this.buyerGuide?.guide(true); return true; }

  canWalk(x, z) { return this.navigation.canWalk(x, z); }

  // 카메라: '가까이' = 따라가기 (다른 건물 안과 같음) · '전체' = C 전체 보기 (cameraPose)
  get followCamera() { return true; }
  // 천장이 없으니 벽 위 · 입구 밖으로 여유를 두어 들어오자마자 정면 매입 코너까지 보이게
  cameraRoom() { return { halfX: HX, halfZ: HZ, wallH: WALL_H + 1.5, front: 7 }; }
  // 카메라가 벽 밖으로 나가면 그 벽(붙은 간판 · 창 포함)만 반투명
  cameraWalls() {
    const wall = (id, axis, at, out) => ({ id, axis, at, out, pick: (mesh) => mesh.userData.marketWallId === id });
    return [wall('back', 'z', -IN_Z, -1), wall('left', 'x', -IN_X, -1), wall('right', 'x', IN_X, 1), wall('front', 'z', IN_Z, 1)];
  }
  setCameraMode(mode) {
    if (!MARKET_CAMERAS.some((entry) => entry.id === mode)) return false;
    if (mode !== 'close') this.cameraMode = mode;
    this.view.overview = mode !== 'close';
    return true;
  }
  // 지금 시점 버튼 (HUD): 따라가기면 'close', 전체 보기면 'wide'
  marketMode() { return this.view.overview ? this.cameraMode : 'close'; }
  cameraPose(p) { return marketCameraPose(this.cameraMode, p, this.camera.aspect); }
  movePlayer(dx, dz) { this.navigation.move(this.player.position, dx, dz); }

  update(dt, t, keys, busy, mirror, stick) {
    const nearest = super.update(dt, t, keys, busy, mirror, stick);
    this.buyer?.animate(dt, t, { fidget: true, yaw: MARKET_BUYER.yaw });
    this.buyerGuide?.update(t, this.player.position);
    this.marketVisitors.update(dt, t);
    this.filletWorkers.forEach((avatar, index) => {
      avatar.animate(dt, t, { yaw: 0 });
      const slice = Math.sin(t * 5 + index * 1.7);
      avatar.joints.armR.rotation.x = -0.52 + slice * 0.22;
      avatar.joints.elbowR.rotation.x = -0.8 + slice * 0.18;
      avatar.joints.armL.rotation.x = -0.5;
      avatar.joints.elbowL.rotation.x = -0.65;
    });
    return nearest;
  }

  dispose() {
    this.disposed = true;
    this.buyer?.dispose();
    this.marketVisitors?.dispose();
    this.filletWorkers?.forEach((avatar) => avatar.dispose());
    this.buyerGuide?.dispose();
    for (const fish of this.fishModels) fish.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    for (const resource of this.owned) resource.dispose?.();
    this.avatar?.dispose();
    this.view?.dispose();
    this.scene.clear();
  }
}
