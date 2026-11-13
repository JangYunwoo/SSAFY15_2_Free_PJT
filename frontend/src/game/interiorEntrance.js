// ============================================================
//  🚪 가게 안 입구 벽 (+z, 문 발판 쪽) — 겉모습 정면의 문·창을 안에서 본 모습
//  - 벽 · 걸레받이는 다른 벽과 같은 색 · 두께 (Interior.buildRoom)
//  - 문 · 창은 겉모습과 같은 부품(shopFront.js doubleDoor · shopWindow)을 180° 돌려 안쪽 면에 붙임
//    → 겉모습 색을 바꾸면 안도 같이 바뀜 (색은 shopFront.js FRONTS · interior.js SHOP_INFO.front)
//  - 겉모습보다 방이 넓어서 문은 가운데 그대로, 창은 정면 폭 비율대로 바깥쪽으로 옮기고 조금 키움
//  - 카메라가 이 벽 밖에 있으면 반투명 (Interior.cameraWalls 'front' → interiorCamera.js)
// ============================================================
import * as THREE from 'three';
import { box } from './world.js';
import { Merger, vcMat } from './city.js';
import { doubleDoor, shopWindow, SCALLOP } from './shopFront.js';

export const ENTRANCE_DOOR = { w: 1.3, h: 2.1 };
const WIN = { y: 1.45, h: 1.2, grow: 1.3 }; // 창 가운데 높이 · 높이 · 겉모습보다 키우는 배율
const SKY = new THREE.Color('#a9dcf5'); // 유리 너머 바깥 하늘 (가게 유리색과 반반)
let GLASS_MAT = null;

// 겉모습 정면(폭 facade)의 창 자리 · 폭 → 방 벽(반폭 halfX)에서의 자리 · 폭
//  shopFront: 자리 = min(1.45, 폭/2 - 0.85), 폭 = min(1.25, 폭/2 - 1.0) · building(): wx·ww 를 직접
export function entranceWindows(front, halfX) {
  const fw = front.facade ?? 4.4;
  const wx = front.wx ?? Math.min(1.45, fw / 2 - 0.85), ww = front.ww ?? Math.min(1.25, fw / 2 - 1.0);
  const x = (wx * halfX * 2) / fw;
  return [-x, x].map((cx) => ({ x: cx, w: ww * WIN.grow }));
}

// 유리 위쪽에 비치는 바깥 차양 끝 (줄무늬 띠 + 물결 테)
function awningEdge(M, { x, top, z, w, colors }) {
  const n = Math.max(4, Math.round(w / 0.2)), sw = w / n;
  for (let i = 0; i < n; i++) {
    const cx = x - w / 2 + (i + 0.5) * sw, c = colors[i % 2];
    M.box(sw, 0.1, 0.02, c, cx, top - 0.05, z, 0, 0, 0, true);
    M.geom(SCALLOP, c, cx, top - 0.1, z, 0, sw / 2, 0.07, 0.01); // 물결 테 (반원 판 · 겉모습 차양과 같은 모양)
  }
}

// 외문 (내 집 · building()): 문틀 · 문짝 · 문판 두 칸 · 동그란 손잡이
function singleDoor(M, { w, h, color, frame, knob = '#ffd166' }) {
  M.box(w + 0.2, h + 0.14, 0.1, frame, 0, (h + 0.14) / 2, 0);
  M.box(w, h, 0.08, color, 0, h / 2, 0.05);
  for (const y of [h * 0.28, h * 0.7]) M.box(w - 0.32, h * 0.3, 0.03, color, 0, y, 0.1);
  M.sphere(0.07, knob, w / 2 - 0.16, h * 0.48, 0.12);
}

// 입구 벽 한 채. front: { door(색, null 이면 문 없음), doorStyle, single, trim, glass, awnings, flowers, windows, facade, wx, ww }
//  doorArt: 문 그림 재질 (논현 홈데코 무늬 문 · homeDecor.decorMat) — 있으면 외문 대신 문틀 크기 그림 한 장 (출입은 문 앞 발판 그대로)
//  decorWindow: (x) => void — 논현 홈데코 창문이면 겉모습 창 대신 그 창을 방 x 자리(입구 벽 안쪽)에 끼우는 함수 (Interior.decorWindow)
//  반환: 걷기 막는 상자 [{ x0, x1, z0, z1 }] (창턱 꽃 상자)
export function entranceWall(S, { halfX, halfZ, wallH = 3.4, wall, accent, front, doorArt = null, decorWindow = null }) {
  const z = halfZ + 0.35, hasDoor = !!front.door, dw = ENTRANCE_DOOR.w / 2 + 0.1;
  box(halfX * 2 + 0.6, wallH, 0.3, wall, 0, wallH / 2, z, S);
  // 걸레받이: 문 자리는 비움
  const x0 = -halfX - 0.3, x1 = halfX + 0.3;
  if (accent) for (const [a, b] of hasDoor ? [[x0, -dw], [dw, x1]] : [[x0, x1]]) box(b - a, 0.25, 0.32, accent, (a + b) / 2, 0.12, halfZ + 0.32, S); // 걸레받이 (집 기본 벽은 없음)

  // 문 · 창: 겉모습 부품 그대로, 안쪽(-z)을 보게 돌려서 벽 안쪽 면에
  const g = new THREE.Group(); g.position.set(0, 0, halfZ + 0.2); g.rotation.y = Math.PI; S.add(g);
  const M = new Merger(), frame = front.trim ?? '#fff8ec', glass = front.glass ?? '#e6f6ff';
  // 유리 = 밝은 바깥: 안쪽 면은 햇빛 반대라 어두워져서, 유리 앞에 빛을 안 받는 하늘색 판을 한 겹 (창살·X 살은 그 앞)
  const bright = new Merger(), sky = '#' + new THREE.Color(glass).lerp(SKY, 0.5).getHexString(), pane = M.pane.bind(M);
  M.pane = (w, h, d, color, x = 0, y = 0, z = 0, ry = 0) => {
    bright.box(w, h, 0.004, sky, x, y, z + d / 2 + 0.003, 0, 0, 0, true);
    return pane(w, h, d, color, x, y, z, ry);
  };
  if (hasDoor && doorArt) {
    // 그림 문: 문틀 두께만큼 얇은 판 + 그 앞에 그림 (문틀 1.5 × 2.24 m)
    const fw = ENTRANCE_DOOR.w + 0.2, fh = ENTRANCE_DOOR.h + 0.14;
    M.box(fw - 0.04, fh - 0.02, 0.1, '#edeae6', 0, (fh - 0.02) / 2, 0);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), doorArt);
    art.position.set(0, fh / 2, 0.052); g.add(art);
  } else if (hasDoor && front.single) {
    singleDoor(M, { ...ENTRANCE_DOOR, color: front.door, frame: '#fff8ec' });
  } else if (hasDoor) {
    doubleDoor(M, { z: 0, ...ENTRANCE_DOOR, y0: 0, color: front.door, frame, style: front.doorStyle, glass });
  }
  const blocks = [];
  if (front.windows !== false) for (const { x, w } of entranceWindows(front, halfX)) {
    if (decorWindow) { decorWindow(-x); continue; } // 무늬 창: 꽃 상자 · 차양 없이 그 그림 한 장 (돌려서 x 가 뒤집힘)
    const flowers = front.flowers !== false;
    shopWindow(M, { x, y: WIN.y, z: 0.01, w, h: WIN.h, frame, glass, flowers });
    if (front.awnings) awningEdge(M, { x, top: WIN.y + WIN.h / 2, z: 0.092, w, colors: front.awnings });
    if (flowers) blocks.push({ x0: -x - w / 2, x1: -x + w / 2, z0: halfZ - 0.05, z1: halfZ + 0.2 }); // 돌려서 x 가 뒤집힘
  }
  M.lit.fill(0); // 밤 불빛(창이 노랗게)은 바깥에서 본 모습 — 안에서는 늘 밝은 바깥
  if (!M.empty) g.add(M.build(vcMat()));
  if (!bright.empty) g.add(bright.build((GLASS_MAT ||= new THREE.MeshBasicMaterial({ vertexColors: true }))));
  return blocks;
}
