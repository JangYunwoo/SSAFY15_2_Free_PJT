// 서울시청 (광화문광장 바로 서쪽 · 부지 11×17칸 · 북쪽 · 남쪽 끝은 광화문광장과 같이 · 바닥은 잔디 칸 · 모델은 칸 단위 그대로)
//  레퍼런스: 동물의 숲 주민 센터 — 보라 기와 모임지붕 · 가운데 크림색 시계탑 · 크림 벽 + 아래쪽 갈색 벽돌 · 흰 기둥 둘 박공 현관 · 갈색 쌍여닫이문 · 양옆 아치 창
//  서 → 동: 건물 (부지 서쪽에 남북으로 길게 · 정면 = 동쪽 광화문광장을 봄) → 현관 양옆 게시판 · 깃대 → 광화문광장과 같은 붉은 갈색 벽돌 앞마당 (둥근 꽃밭 둘)
//   2026-11-01: 건물을 광화문광장 분수와 남북 가운데를 맞춤 (oz) · 벤치 넷 · 깃발 가로등 넷 뺌 · 꽃밭은 광장 쪽 귀퉁이 정원(正圓)
//   2026-10-31: 남쪽(카메라 쪽)을 보던 건물을 90° 돌려 광장을 보게 · 광장과 사이 한 칸 잔디 띠까지 부지를 넓혀 벽돌로 이음
//  서쪽 대각선 큰길 동쪽 길가를 따라 가로수 줄 (섬 나무 · 북쪽 끝 하나는 분홍 꽃나무)
//  크기 기준: 사람 키 1.35 — 벽 높이 2.2 · 처마 2.3 · 지붕 끝 3.6 · 시계탑 끝 약 5.4
import * as THREE from 'three';
import { toonMat } from './toon.js';
import { Merger, vcMat } from './city.js';
import { clockFaceTexture } from './textures.js';
import { brickFloor, brickNorthStrip, plazaLayout, yulgokEdgeZ } from './gwanghwamunPlaza.js';
import { T } from './seoulMap.js';
import { sideGarden, railGarden, railSidePaving, railSideCurb, RAIL_GARDEN } from './cityHallGardens.js';

const CREAM = '#f1e6cc', CREAM_LT = '#f8f1e2', TRIM = '#e3d6b8', WALL_BRICK = '#9b6247', WALL_BRICK_DK = '#87533b';
const ROOF = '#6d69cf', ROOF_DK = '#5d59bd', ROOF_LT = '#7b77dc', WHITE = '#fbf9f4', STONE = '#cfc6b6', STONE_DK = '#b7ad9c';
const DOOR = '#6e4630', DOOR_DK = '#553421', GOLD = '#e2b64a', GLASS = '#a9d7ef', BOARD = '#3f7a4a', FLAG = '#3e9a55';

// 자리: 건물 · 현관 · 게시판 · 깃대는 '건물 기준' 좌표 (앞 = +z) → turn 만큼 돌려 부지 (ox, oz) 에 놓음
//  turn π/2: 건물 기준 (bx, bz) → 부지 (bz + ox, −bx + oz) · 앞(+z)이 동쪽(+x, 광화문광장)
//  꽃밭은 부지 기준 좌표 (부지 가운데 · 반폭 hw 5.5 · 반깊이 hd 8.5)
//  부지 남쪽 끝(+z) ~ 2호선 선로 사이 잔디는 부지 밖이지만 같은 벽돌로 이어 깔고 선로와 나란히 미니 정원 (2026-11-01)
// 광화문광장 분수의 남북 자리 (광장 부지 가운데 기준 · 광장과 시청 부지는 남북 가운데가 같음 · 광장 반깊이 8.5 = landmarkSites size)
const FOUNTAIN_Z = plazaLayout(8.5).fountain[1];
export const CITY_HALL = Object.freeze({
  body: { x0: -4, x1: 4, z0: -7.4, z1: -3.6 },          // 건물 몸통 (건물 기준 · z1 이 앞면)
  wallH: 2.2, brickH: 0.9,                               // 벽 높이 · 아래쪽 벽돌 띠 높이
  tower: { z: -5.3, w: 1.5, y0: 3.4, h: 1.4 },           // 시계탑 (지붕 위 · 앞으로 조금 당김)
  porch: { hw: 1.45, z0: -3.6, z1: -2.3, colX: 1.1, colZ: -2.6 }, // 박공 현관 · 흰 기둥 둘
  windows: [-2.7, 2.7],                                  // 앞면 아치 창 (건물 기준 x)
  board: [-4.35, -2.5], flag: [4.4, -2.6],               // 게시판 · 깃대 (건물 기준 · 현관 양옆 앞)
  turn: Math.PI / 2, ox: 2.1,                            // 건물을 돌리는 각 · 건물 기준 원점의 부지 x (건물 뒤 벽이 부지 서쪽 끝 0.2 안쪽)
  oz: FOUNTAIN_Z,                                        // 건물 기준 원점의 부지 z: 현관 · 시계탑이 광화문광장 분수와 남북 가운데가 같게
  gardens: { x: 3.2, dz: 5.6, r: 1.6 },                  // 둥근 꽃밭 둘 (부지 기준 · 광장 쪽 귀퉁이 · 건물 가운데 z(oz) 에서 남북으로 ±dz · 정원 반지름 r) · 가운데 검은 가로등 (black · 다른 가로등과 같은 높이)
  rail: { clear: 1.25, garden: 0.5 },                    // 남쪽 보도블럭: 선로 가운데에서 이만큼 떼고 (선로 바닥 반폭 1.1 + 턱) · 미니 정원은 보도 끝에서 이만큼 안쪽
  treeStep: 2.2, treeGap: 1.2,                           // 가로수 간격 · 차도 끝에서 거리
});
// 건물 기준 → 부지 기준
export const hallToSite = (bx, bz) => [bz + CITY_HALL.ox, -bx + CITY_HALL.oz];
// 🏛️ 민원실 창구 (현관 계단 바로 앞 · 건물 기준): E 키로 정착 지원금 받기 (engine openCityHallDesk · 여러 개면 종류별 슬롯 창 · 서버 GET /me/mail/city-hall · POST …/claim)
export const FUND_DESK = Object.freeze({ bx: 0, bz: CITY_HALL.porch.z1 + 0.7, r: 1.5 });
export const GARDEN_SPOTS = [-1, 1].map((s) => [CITY_HALL.gardens.x, CITY_HALL.oz + s * CITY_HALL.gardens.dz]);

// 부지 남쪽(+z) 2호선 선로 바닥 앞 끝: 부지 기준 x → 부지 기준 z (선로 가운데 − clear) · 남쪽 가까이에 선로가 없으면 null
export function railEdge(map, l, hw, hd, clear) {
  const S = (map.transport?.railSamples || []).filter((p) => p.x > l.x - hw - 3 && p.x < l.x + hw + 3 && p.z > l.z + hd && p.z < l.z + hd + 10).sort((a, b) => a.x - b.x);
  if (S.length < 2 || S[0].x > l.x - hw || S[S.length - 1].x < l.x + hw) return null;
  return (x) => {
    const wx = l.x + x; let i = 1;
    while (i < S.length - 1 && S[i].x < wx) i++;
    const a = S[i - 1], b = S[i], u = (wx - a.x) / (b.x - a.x || 1);
    return a.z + (b.z - a.z) * u - clear - l.z;
  };
}

// 모임지붕 한 단 (밑면 1×1 · 높이 1 · 윗면은 top 배) — 사각 뿔대 (4각 원기둥을 45° 돌려 굽기)
const hipCache = new Map();
function hipGeo(top) {
  if (!hipCache.has(top)) hipCache.set(top, new THREE.CylinderGeometry(top * Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).toNonIndexed());
  return hipCache.get(top);
}
// 모임지붕 한 단의 가로 기와 줄: 높이 비율 f 에서 띠 두께 ROW_H 만큼 · 지붕 면보다 ROW_OUT 만큼 바깥으로
const ROOF_ROWS = [0.2, 0.42, 0.64], ROW_H = 0.035, ROW_OUT = 0.05, ROW = '#4f4ba6';
function roofRow(H, f, sx, sz, h, top, y, bz) { // y = 그 단 밑면 높이 · bz = 가운데 z
  const k = (t) => 1 - (1 - top) * t, f1 = f + ROW_H / h; // 높이 비율 → 밑면 대비 폭
  const r = Math.round((k(f1) / k(f)) * 1000) / 1000;       // 띠 윗면 / 아랫면 (hipGeo 캐시가 늘지 않게 반올림)
  H.geom(hipGeo(r), ROW, 0, y + h * f + ROW_H / 2, bz, 0, sx * k(f) + ROW_OUT * 2, ROW_H, sz * k(f) + ROW_OUT * 2);
}
// 박공 삼각 벽 (밑변 1 · 높이 1 · 두께 1 · 밑변 가운데가 원점)
let gableG = null;
function gableGeo() {
  if (!gableG) {
    const s = new THREE.Shape(); s.moveTo(-0.5, 0); s.lineTo(0.5, 0); s.lineTo(0, 1); s.closePath();
    gableG = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).toNonIndexed();
  }
  return gableG;
}
// 반원 (아치 창 윗부분 · 앞(+z)을 봄 · 반지름 1 · 두께 1)
let archG = null;
function archGeo() {
  archG ||= new THREE.CylinderGeometry(1, 1, 1, 14, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).toNonIndexed();
  return archG;
}

// 아치 창: 크림 창틀 (네모 + 반원) · 하늘색 유리 · 가운데 창살 · 창턱
function archWindow(M, x, y, z, w = 0.9, h = 0.8) {
  const r = w / 2;
  M.box(w + 0.2, h, 0.08, CREAM_LT, x, y, z, 0, 0, 0, true);
  M.geom(archGeo(), CREAM_LT, x, y + h / 2, z, 0, r + 0.1, r + 0.1, 0.08);
  M.box(w, h - 0.06, 0.1, GLASS, x, y + 0.03, z + 0.01, 0, 0, 0, true);
  M.geom(archGeo(), GLASS, x, y + h / 2, z + 0.01, 0, r, r, 0.1);
  M.box(0.05, h + r - 0.04, 0.12, CREAM_LT, x, y + r / 2, z + 0.02, 0, 0, 0, true);  // 세로 창살
  M.box(w, 0.05, 0.12, CREAM_LT, x, y + h / 2, z + 0.02, 0, 0, 0, true);              // 가로 창살 (반원 밑)
  M.box(w + 0.35, 0.08, 0.2, TRIM, x, y - h / 2 - 0.04, z + 0.06);                    // 창턱
}

export function buildCityHall({ M, col, colC, sign, add, tree, world, map, l, flagTexture }) {
  const P = CITY_HALL, hw = l.hw, hd = l.hd, B = P.body;
  const bw = B.x1 - B.x0, bd = B.z1 - B.z0, bz = (B.z0 + B.z1) / 2;
  // 건물 기준 충돌체 → 부지 기준 (돌린 만큼)
  const colB = (x0, x1, z0, z1) => { const [ax, az] = hallToSite(x0, z0), [cx, cz] = hallToSite(x1, z1); col(Math.min(ax, cx), Math.max(ax, cx), Math.min(az, cz), Math.max(az, cz)); };
  const colCB = (x, z, r) => colC(...hallToSite(x, z), r);

  // 벽돌 앞마당: 부지 전체 (광화문광장과 같은 벽돌 · 같은 높이 · 동쪽 끝은 광장 서쪽 담장에 바로 닿음) · 남 · 서쪽 가장자리 돌 턱 (북쪽은 율곡로 연석까지 벽돌)
  brickFloor(add, -hw, hw, -hd, hd);
  // 북쪽 율곡로와 사이에 남던 잔디 띠: 같은 벽돌로 연석까지 (2026-11-01 · 예전 북쪽 돌 턱은 벽돌 가운데 줄이 되어 뺌)
  const roadZ = (x) => yulgokEdgeZ(l.x + x) - l.z;
  brickNorthStrip(add, -hw, hw, roadZ, -hd);
  for (let x = -hw + 0.5; x <= hw; x += 1) {
    const c = { x: l.x + x, z: l.z - hd - 0.3, r: 0.7 };
    (world.propClear ||= []).push(c); (world.flowerClear ||= []).push(c); (world.viewClear ||= []).push(c);
  }
  M.box(0.12, 0.12, hd * 2, STONE, -hw + 0.06, 0.06, 0);

  // 남쪽 보도블럭 (부지 남쪽 끝 ~ 2호선 선로 바닥 앞 · 비스듬한 선로를 따라) · 선로 쪽 · 서쪽 끝 돌 턱 · 선로와 나란한 미니 정원
  const edgeZ = railEdge(map, l, hw, hd, P.rail.clear);
  if (edgeZ) {
    railSidePaving(add, hw, hd, edgeZ);
    railSideCurb(M, hw, edgeZ);
    M.box(0.12, 0.12, edgeZ(-hw) - hd, STONE, -hw + 0.06, 0.06, (hd + edgeZ(-hw)) / 2);
    const gx = -0.3, th = Math.atan2(edgeZ(hw) - edgeZ(-hw), hw * 2);
    const gz = edgeZ(gx) - P.rail.garden - RAIL_GARDEN.D / 2 / Math.cos(th);
    for (const c of railGarden(M, tree, gx, gz, th)) colC(c.x, c.z, c.r);
    // 보도 · 정원 위에 섬 나무 · 덤불 · 꽃이 흩뿌려지지 않게
    for (let x = -hw + 0.5; x <= hw; x += 1) for (let z = hd + 0.5; z <= edgeZ(x) + 0.3; z += 1) {
      (world.propClear ||= []).push({ x: l.x + x, z: l.z + z, r: 1.0 });
      (world.flowerClear ||= []).push({ x: l.x + x, z: l.z + z, r: 0.9 });
    }
  }

  // 건물 · 현관 · 게시판 · 깃대: 건물 기준으로 따로 묶어 만든 뒤 통째로 돌려 놓음
  const hall = new THREE.Group(); hall.position.set(P.ox, 0, P.oz); hall.rotation.y = P.turn; add(hall);
  const H = new Merger();

  // 몸통: 아래 갈색 벽돌 띠 (줄눈 줄) · 위 크림 벽 · 띠 돌 · 모서리 기둥 · 처마 돌림띠
  H.box(bw, P.brickH, bd, WALL_BRICK, 0, P.brickH / 2, bz);
  for (let y = 0.22; y < P.brickH; y += 0.22) H.box(bw + 0.02, 0.025, bd + 0.02, WALL_BRICK_DK, 0, y, bz, 0, 0, 0, true);
  H.box(bw - 0.06, P.wallH - P.brickH, bd - 0.06, CREAM, 0, (P.wallH + P.brickH) / 2, bz);
  H.box(bw + 0.08, 0.1, bd + 0.08, TRIM, 0, P.brickH + 0.02, bz);
  for (const x of [B.x0, B.x1]) for (const z of [B.z0, B.z1]) H.box(0.32, P.wallH, 0.32, CREAM_LT, x, P.wallH / 2, z);
  H.box(bw + 0.34, 0.16, bd + 0.34, WHITE, 0, P.wallH + 0.06, bz);

  // 보라 기와 모임지붕: 세 단을 겹쳐 쌓아 기와 줄처럼 (아래 단일수록 처마가 넓게)
  //  단마다 가로 기와 줄: 지붕 면을 따라 조금 튀어나온 얇은 띠 (짙은 보라) · 줄 사이가 기와 한 장 높이
  const roofY = P.wallH + 0.14;
  for (const [sx, sz, h, top, c, y] of [[bw + 1.0, bd + 1.0, 0.55, 0.8, ROOF, roofY], [bw - 0.2, bd - 0.1, 0.5, 0.74, ROOF_DK, roofY + 0.45], [bw - 1.9, bd - 1.2, 0.45, 0.6, ROOF_LT, roofY + 0.88]]) {
    H.geom(hipGeo(top), c, 0, y + h / 2, bz, 0, sx, h, sz);
    for (const f of ROOF_ROWS) roofRow(H, f, sx, sz, h, top, y, bz);
  }

  // 시계탑: 지붕 위 크림 탑 · 돌림띠 · 작은 모임지붕 · 꼭대기 장식 · 앞면 시계 (판은 텍스처 · 바늘은 10시 10분)
  const TW = P.tower, ty = TW.y0 + TW.h / 2;
  H.box(TW.w, TW.h, TW.w, CREAM, 0, ty, TW.z);
  H.box(TW.w + 0.16, 0.1, TW.w + 0.16, TRIM, 0, TW.y0 + 0.05, TW.z);
  H.box(TW.w + 0.2, 0.12, TW.w + 0.2, WHITE, 0, TW.y0 + TW.h, TW.z);
  for (const x of [-1, 1]) for (const z of [-1, 1]) H.box(0.16, TW.h, 0.16, CREAM_LT, x * TW.w / 2, ty, TW.z + z * TW.w / 2);
  H.geom(hipGeo(0.16), ROOF, 0, TW.y0 + TW.h + 0.06 + 0.38, TW.z, 0, TW.w + 0.45, 0.76, TW.w + 0.45);
  for (const f of [0.22, 0.48]) roofRow(H, f, TW.w + 0.45, TW.w + 0.45, 0.76, 0.16, TW.y0 + TW.h + 0.06, TW.z);
  H.sphere(0.09, GOLD, 0, TW.y0 + TW.h + 0.9, TW.z);
  const front = TW.z + TW.w / 2, cy = ty + 0.02;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.5, 28), toonMat({ map: clockFaceTexture() }));
  face.position.set(0, cy, front + 0.04); hall.add(face);
  for (const [a, len, w] of [[-Math.PI / 3 * 1, 0.24, 0.06], [Math.PI / 3, 0.36, 0.045]]) {
    H.box(w, len, 0.03, '#3d3027', Math.sin(a) * len / 2, cy + Math.cos(a) * len / 2, front + 0.07, 0, 0, -a, true);
  }
  H.sphere(0.035, GOLD, 0, cy, front + 0.09);

  // 박공 현관: 돌 바닥 · 계단 · 흰 기둥 둘 (받침 · 머리) · 가로 들보 · 크림 삼각 벽 · 보라 박공 지붕
  const PO = P.porch, pz = (PO.z0 + PO.z1) / 2, pd = PO.z1 - PO.z0, beamY = P.wallH + 0.05;
  H.box(PO.hw * 2, 0.12, pd, STONE, 0, 0.06, pz);
  H.box(PO.hw * 2 + 0.3, 0.06, 0.4, STONE_DK, 0, 0.03, PO.z1 + 0.18);
  for (const sx of [-1, 1]) {
    const x = sx * PO.colX;
    H.box(0.38, 0.14, 0.38, WHITE, x, 0.19, PO.colZ);
    H.cyl(0.14, 0.15, beamY - 0.36, WHITE, x, 0.26 + (beamY - 0.36) / 2, PO.colZ, 10);
    H.box(0.4, 0.12, 0.4, WHITE, x, beamY - 0.08, PO.colZ);
  }
  H.box(PO.hw * 2, 0.24, pd + 0.1, CREAM_LT, 0, beamY + 0.1, pz);
  const gh = 0.75, gy = beamY + 0.22;
  H.geom(gableGeo(), CREAM_LT, 0, gy, pz, 0, PO.hw * 2, gh, pd + 0.06);
  H.geom(gableGeo(), TRIM, 0, gy + 0.18, PO.z1 + 0.02, 0, PO.hw * 1.1, gh * 0.55, 0.04); // 삼각 벽 가운데 무늬
  const slope = Math.atan2(gh, PO.hw), len = Math.hypot(PO.hw, gh) + 0.22;
  for (const sx of [-1, 1]) H.box(len, 0.13, pd + 0.4, ROOF_DK, sx * PO.hw / 2, gy + gh / 2 + 0.09, pz, 0, 0, -sx * slope);

  // 갈색 쌍여닫이문 (크림 문틀 · 문짝 안쪽 판 · 가운데 틈 · 금색 손잡이)
  const fz = B.z1 + 0.02;
  H.box(1.5, 1.85, 0.06, CREAM_LT, 0, 0.12 + 0.925, fz);
  H.box(1.26, 1.66, 0.08, DOOR, 0, 0.12 + 0.83, fz + 0.02);
  for (const sx of [-1, 1]) for (const y of [0.62, 1.32]) H.box(0.42, 0.5, 0.04, DOOR_DK, sx * 0.31, y, fz + 0.07, 0, 0, 0, true);
  H.box(0.035, 1.66, 0.1, '#3f2718', 0, 0.12 + 0.83, fz + 0.03, 0, 0, 0, true);
  for (const sx of [-1, 1]) H.box(0.05, 0.24, 0.06, GOLD, sx * 0.1, 0.98, fz + 0.1, 0, 0, 0, true);

  // 양옆 아치 창 · 옆면 창 · 처마 밑 확성기
  for (const x of P.windows) archWindow(H, x, 1.45, fz + 0.01);
  for (const sx of [-1, 1]) for (const z of [bz - 0.9, bz + 0.9]) {
    H.box(0.08, 0.8, 0.75, CREAM_LT, sx * (B.x1 + 0.02), 1.5, z, 0, 0, 0, true);
    H.box(0.1, 0.66, 0.6, GLASS, sx * (B.x1 + 0.03), 1.5, z, 0, 0, 0, true);
  }
  for (const sx of [-1, 1]) {
    H.box(0.3, 0.22, 0.22, '#c9ccd0', sx * 1.85, 1.95, fz + 0.11);
    H.box(0.2, 0.14, 0.04, '#7b8087', sx * 1.85, 1.95, fz + 0.23, 0, 0, 0, true);
  }
  colB(B.x0 - 0.16, B.x1 + 0.16, B.z0 - 0.16, B.z1);
  for (const sx of [-1, 1]) colCB(sx * PO.colX, PO.colZ, 0.2);

  // 게시판 (초록 판 · 나무 다리 · 붙인 쪽지) · 깃대 (초록 깃발)
  const [gx, gz] = P.board;
  for (const sx of [-1, 1]) H.box(0.08, 1.35, 0.08, '#7a5232', gx + sx * 0.48, 0.67, gz);
  H.box(1.08, 0.78, 0.07, BOARD, gx, 1.0, gz);
  H.box(1.16, 0.06, 0.12, '#7a5232', gx, 1.42, gz);
  for (const [x, y, c] of [[-0.28, 1.12, '#fff6dc'], [0.05, 0.95, '#ffe9a8'], [0.3, 1.13, '#fff6dc'], [-0.18, 0.84, '#f6d4d4']]) H.box(0.24, 0.26, 0.02, c, gx + x, y, gz + 0.045, 0, 0, 0, true);
  colB(gx - 0.56, gx + 0.56, gz - 0.08, gz + 0.08);
  const [qx, qz] = P.flag;
  H.cyl(0.05, 0.06, 2.9, '#d9dde0', qx, 1.45, qz, 8);
  H.box(0.2, 0.16, 0.2, STONE_DK, qx, 0.08, qz);
  H.sphere(0.07, GOLD, qx, 2.94, qz);
  if (flagTexture) {
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.52), new THREE.MeshBasicMaterial({ map: flagTexture, side: THREE.DoubleSide }));
    flag.name = 'korean-flag'; flag.position.set(qx - 0.42, 2.5, qz); hall.add(flag);
  } else {
    H.box(0.78, 0.52, 0.03, FLAG, qx - 0.42, 2.5, qz, 0, 0, 0, true);
    H.sphere(0.12, '#fbf9f4', qx - 0.42, 2.5, qz, 1, 1, 0.2);
  }
  colCB(qx, qz, 0.12);
  const hm = H.build(vcMat()); hm.castShadow = true; hm.receiveShadow = true; hall.add(hm);

  // 앞마당 광장 쪽 귀퉁이 둥근 꽃밭 둘 (흙 · 덤불 · 꽃) · 가운데 검은 가로등 (섬 가로등 · 밤에 켜짐) · 꽃밭은 밟지 않게 덤불 둘레만 막음
  world.gardenLamps ||= [];
  GARDEN_SPOTS.forEach(([x, z], i) => {
    sideGarden(M, x, z, i * 3 + 1, P.gardens.r);
    world.gardenLamps.push({ x: l.x + x, z: l.z + z, ry: 0, kind: 'black' });
    colC(x, z, 0.85);
  });

  // 가로수: 서쪽 대각선 큰길 동쪽 길가를 따라 (차도 끝에서 treeGap · 부지 벽돌 밖 · 북쪽 끝은 분홍 꽃나무)
  for (let z = -hd + 0.6, i = 0; z <= hd - 0.4; z += P.treeStep, i++) {
    let x = -hw;
    while (x > -hw - 8 && map.tileAt(l.x + x - 0.5, l.z + z) !== T.ROAD) x -= 0.25;
    const tx = x + P.treeGap;
    if (x <= -hw - 8 || tx > -hw - 0.35) continue; // 차도가 멀거나 벽돌에 너무 붙는 자리는 건너뜀
    tree(tx, z, i === 0 ? 'maple' : 'round', 0.9);
  }

  // 벽돌 위에 섬 나무 · 덤불 · 꽃이 흩뿌려지지 않게
  for (let x = -hw + 0.7; x <= hw; x += 1.4) for (let z = -hd + 0.7; z <= hd; z += 1.4) {
    (world.propClear ||= []).push({ x: l.x + x, z: l.z + z, r: 1.2 });
    (world.flowerClear ||= []).push({ x: l.x + x, z: l.z + z, r: 1.1 });
  }

  // 민원실 창구: 현관 앞에 서면 「정착 지원금 받기」 (받을 것이 없으면 안내만)
  const [deskX, deskZ] = hallToSite(FUND_DESK.bx, FUND_DESK.bz);
  world.interactables.push({ x: l.x + deskX, z: l.z + deskZ, r: FUND_DESK.r, kind: 'cityhallFund', label: '🏛️ 시청 민원실 · 정착 지원금 받기', name: '서울시청 민원실' });

  sign('서울시청', '서울시청 (중구)', ['광화문광장 서쪽, 시계탑이 있는 서울시청이에요.\n섬 주민들의 일을 돌보는 곳이에요.', '앞마당은 광화문광장과 같은 벽돌로 이어 깔았어요.\n앞마당 꽃밭 · 남쪽 선로 옆 작은 정원도 둘러보세요.'], 0.6, P.oz);
}
