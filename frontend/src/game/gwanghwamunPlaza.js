// 광화문광장 (경복궁 정문 앞 · 큰길과 청계천 사이 부지 14×17칸 · 바닥은 잔디 칸 · 모델은 칸 단위 그대로 · 가운데 x = 광화문 홍예 가운데)
//  북 → 남: 섬 나무 줄 (둥근 나무 · 침엽수 · 길가 나무와 같은 모델 · 같은 크기) → 잎이 촘촘한 덤불 담장 (북쪽 · 양옆)
//   → 담장 안 양옆 잔디 꽃밭 (아네모네 · 장미 · 히아신스 · 튤립 · 백합 · 코스모스 · 마당 쪽 돌기둥 + 검은 철 울타리)
//   → 가운데 붉은 벽돌 마당: 장미정원과 같은 정원 분수 (roseGarden.gardenFountain) · 마주 보는 벤치 (E로 앉기) · 가로등 넷 · 입구마다 꽃 핀 둥근 덤불
//   → 남쪽 낮은 덤불 담장 (가운데 3.6칸 길) → 부지 밖 남쪽 청계천 물길 (seoulMap STREAMS · 3칸 · 동쪽으로 곧게) 위 아치형 붉은 벽돌 다리
//   → 물길 앞 벽돌 바닥 (청계광장 동쪽 끝까지) · 큰 깃발 가로등 넷 (hallBig) · 철길 쪽 덤불 담장 (다리 · 보행교 앞은 틈)
//  크기 기준: 사람 키 1.35 · 폭 0.79 · 눈높이 0.92 (EYE_HEIGHT 1.155 × PERSON 0.8) — 덤불 담장은 눈높이 아래 0.8 (넘어다 보임) · 카메라 쪽 남쪽 담장은 0.5
import * as THREE from 'three';
import { toonMat } from './toon.js';
import { Merger, vcMat } from './city.js';
import { brickPaveTexture, GROUND } from './textures.js';
import { benchGeo, benchSpot } from './props.js';
import { gardenFountain, gardenShapes } from './roseGarden.js';
import ROADS from '../data/roads.json' with { type: 'json' };

const STONE = '#cfc6b6', STONE_DK = '#a9a091', HEDGE = '#3f8a3a', HEDGE_LT = '#5fae4c', LEAF = '#4f9a3a', LEAF_DK = '#3f8530';
const FOUNTAIN_K = 0.85; // 장미정원 분수 (수반 바깥 반지름 1.9) 를 마당 폭에 맞게 줄임 → 1.6
// 자리 (부지 가운데 기준 · hd = 부지 반깊이 · 남쪽 끝 hd 바로 밖이 청계천 물길 3칸)
export const plazaLayout = (hd) => {
  const N = -hd, fz = (N + 3.1 + hd - 0.55) / 2; // 분수: 북쪽 담장과 남쪽 담장 사이 마당 정가운데
  return {
    wallH: 0.8, frontH: 0.5,                              // 덤불 담장 높이 (북쪽 · 양옆 / 카메라 쪽 남쪽)
    northWall: { z0: N + 2.6, z1: N + 3.1 },              // 북쪽 담장 (가운데 북쪽 입구 틈 · 그 북쪽은 나무 줄)
    sideX: [6.45, 6.95],                                  // 양옆 담장 (가운데에서 거리)
    northGate: 1.2,                                       // 북쪽 입구 반폭 (경복궁 쪽 · 2.4칸)
    path: 1.8,                                            // 남쪽 입구 반폭 · 돌다리 반폭 (3.6칸)
    yard: { hx: 3.7, z0: N + 3.1, z1: hd },               // 벽돌 마당 (반폭 · 북쪽 담장 밑 ~ 남쪽 끝)
    bed: { x0: 3.95, x1: 6.35, z0: N + 3.35, z1: hd - 0.8 }, // 꽃밭 (양옆 대칭 · x 는 가운데에서 거리 · x0 쪽에 울타리)
    fountain: [0, fz], fountainR: (1.62 + 0.28) * FOUNTAIN_K,
    benches: { x: 3.25, z: [fz - 2.0, fz + 2.4] },        // 흰 벤치 (양옆 꽃밭 울타리 앞 둘씩 · 가운데를 봄)
    // 가로등: 입구 양옆 꽃 덤불 바로 안쪽 (입구 길은 안 좁힘 · 북쪽 입구 반폭 1.2 · 남쪽 1.8 바깥)
    lamps: [[-1.55, N + 3.6], [1.55, N + 3.6], [-2.05, hd - 1.0], [2.05, hd - 1.0]],
    bushes: [[-2.3, N + 3.75], [2.3, N + 3.75], [-2.75, hd - 1.0], [2.75, hd - 1.0]], // 꽃 핀 둥근 덤불 (입구 양옆 · 가로등 바깥)
    // 섬 나무 (world.treeList · 길가 나무와 같은 모델 · 크기 0.9 = 길가 나무 0.8~1.25 가운데쯤) · 큰길 차도에서 TREE_ROAD_CLEAR 넘게
    trees: [[-5.6, N + 1.3, 'pine'], [-2.75, N + 1.3, 'round'], [2.75, N + 1.3, 'round'], [5.6, N + 1.3, 'pine']],
    treeSize: 0.9,
    pit: 1.2,                                             // 나무 구덩이 (정사각형 한 변 · 잔디 + 사방 낮은 펜스)
    // 아치 돌다리: 가운데가 rise 만큼 높은 완만한 아치 (사람 키 1.35 의 22%) · 양 끝은 땅 높이
    bridge: { hw: 1.8, z0: hd - 0.2, z1: hd + 3.2, rise: 0.3, seg: 8 },
    // 물길 앞(철길 쪽) 벽돌 보도 (덤불 담장 안쪽 전부 · 2.2칸: 가로등 뒤로 두 사람이 나란히 지나감) · 철길 쪽 덤불 담장 (광장 담장과 같은 잎 · 같은 높이 · 다리 · 청계 보행교 앞은 틈)
    //  남쪽 2호선 선로는 이 담장과 나란히 곧게 (data/tramStops.js north 우회 경유점)
    bank: { z0: hd + 3, z1: hd + 5.2, east: 16 },
    bankHedge: { z0: hd + 5.2, z1: hd + 5.65, gaps: [[-1.8, 1.8], [10.6, 12.4]] },
    bankLamps: [[-4.4, hd + 3.45], [4.4, hd + 3.45]],                               // 큰 깃발 가로등 (hallBig) · 다리 양쪽 하나씩 · 물가 쪽
  };
};

const hash = (a, b, s = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };

// 잎이 촘촘한 덤불 담장: 장미정원 생울타리 잎 덩어리(gardenShapes.hedge · 비늘처럼 겹친 잎)를 담장 길이로 촘촘히 이어 붙임 + 사이를 메우는 짙은 속
//  반환: 잎 덩어리 자리 [[x, z, sx, sy, sz, ry], ...] (인스턴싱은 buildGwanghwamunPlaza 끝에서 한 번에)
function hedgeWall(M, col, out, x0, x1, z0, z1, h) {
  const w = x1 - x0, d = z1 - z0, along = w > d, len = along ? w : d, thick = along ? d : w;
  M.box(w - 0.06, h * 0.86, d - 0.06, '#2f6e2c', (x0 + x1) / 2, h * 0.43, (z0 + z1) / 2); // 잎 사이로 비치는 짙은 속
  const n = Math.max(2, Math.round(len / 0.24));
  for (const lane of thick > 0.42 ? [-0.22, 0.22] : [0]) for (let i = 0; i < n; i++) {
    const t = (i + 0.5 + (lane ? 0.5 : 0)) / n, j = hash(x0 + i, z0 + lane, h) - 0.5;
    if (t > 1) continue;
    const cx = along ? x0 + w * t : (x0 + x1) / 2 + lane * thick, cz = along ? (z0 + z1) / 2 + lane * thick : z0 + d * t;
    out.push([cx, cz, thick * 0.5 * (0.9 + j * 0.2), h / 1.75 * (0.94 + j * 0.12), thick * 0.5 * (0.9 - j * 0.2), i * 1.7 + j]);
  }
  col(x0, x1, z0, z1);
}
// 꽃 핀 둥근 덤불 (지름 약 0.9): 잎 덩어리 하나 + 분홍 꽃송이
function flowerBush(M, colC, out, x, z) {
  out.push([x, z, 0.45, 0.5, 0.45, x * 3 + z]);
  for (let i = 0; i < 11; i++) { const a = i * 2.4, r = 0.34 + (i % 3) * 0.05, y = 0.38 + (i % 4) * 0.12; M.sphere(0.065, i % 3 ? '#ff9ec4' : '#ffd1e3', x + Math.cos(a) * r, y + 0.2, z + Math.sin(a) * r); }
  colC(x, z, 0.45);
}
// 벽돌 바닥 판 (x0~x1 · z0~z1 · 한 장 = 1칸)
//  칸마다 꼭짓점 (먼 곳이 가라앉는 휘는 지평선 셰이더를 땅과 같이 따라가게 · 큰 판 하나면 가운데가 땅 밑으로 묻힘)
// 율곡로(광장들 북쪽 동서 큰길) 남쪽 차도 끝(연석 바깥) z — 섬 좌표 x 에서 (roads.json 중심선 + 반폭 · 차도는 roadSurface 가 이 선까지 그림)
//  광장 · 시청 · 청계광장 부지 북쪽 끝(z −19)과 이 선 사이에 남던 잔디 띠를 각 바닥으로 채울 때 씀 (2026-11-01)
const YULGOK = ROADS.roads.find((r) => r.name === '율곡로');
export function yulgokEdgeZ(x) {
  const p = YULGOK.points;
  let i = 1;
  while (i < p.length - 1 && p[i][0] < x) i++;
  const [ax, az] = p[i - 1], [bx, bz] = p[i], u = (x - ax) / (bx - ax || 1);
  return az + (bz - az) * u + YULGOK.halfWidth;
}
// 부지 북쪽 끝(z1) ~ 율곡로 연석(edge(x), 부지 기준) 사이 사다리꼴 바닥 판 (y 0.03 · 땅 판 위 · 차도는 안 덮음)
export function northStripGeo(x0, x1, edge, z1) {
  const g = new THREE.PlaneGeometry(x1 - x0, 1, Math.max(1, Math.ceil(x1 - x0)), 1).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0.03, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) < 0 ? edge(pos.getX(i)) : z1); // 앞(-z) 줄은 연석 · 뒤 줄은 부지 끝
  pos.needsUpdate = true; g.computeVertexNormals();
  return g;
}
// 율곡로 쪽 벽돌 띠 (시청 앞마당 · 광화문광장과 같은 벽돌 · 줄눈이 부지 끝에서 이어지게 uv 1 = 1칸)
//  ux · vz: 벽돌 무늬 기준점 (옆 바닥과 줄눈을 맞출 때 · 기본은 이 띠의 서쪽 끝 · 남쪽 끝)
export function brickNorthStrip(add, x0, x1, edge, z1, ux = x0, vz = z1) {
  const g = northStripGeo(x0, x1, edge, z1), pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) - ux, vz - pos.getZ(i));
  const m = new THREE.Mesh(g, toonMat({ map: brickPaveTexture() })); m.receiveShadow = true; add(m);
}

//  ux · vz: 벽돌 무늬 기준점 (u = x − ux · v = vz − z) — 옆 바닥과 줄눈을 맞출 때 · 기본은 이 판의 서쪽 끝 · 남쪽 끝
export function brickFloor(add, x0, x1, z0, z1, ux = x0, vz = z1) {
  const tex = brickPaveTexture(); tex.repeat.set(x1 - x0, z1 - z0); tex.offset.set(x0 - ux, vz - z1);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil(x1 - x0), Math.ceil(z1 - z0)), toonMat({ map: tex }));
  m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0.03, (z0 + z1) / 2); m.receiveShadow = true; add(m);
}

// ---------- 꽃 (레퍼런스 꽃밭: 아네모네 · 흰 장미 · 히아신스 · 튤립 · 백합 · 코스모스) ----------
//  창포원 꽃(changpowonScene.flower)처럼 꽃잎은 납작한 팔면체 · 꽃마다 줄기 + 바닥 잎 · 크기는 창포원 꽃의 1.5배 (사람 무릎 높이)
const PETAL = new THREE.OctahedronGeometry(1, 0).toNonIndexed();
// 꽃잎은 둥글게: ROUND = 8각 렌즈 (납작하게 눌러 쓰면 둥근 꽃잎 · 팔면체는 마름모라 뾰족했음) · BUD = 둥근 공 (튤립 컵 · 히아신스 송이) · 잎은 PETAL 그대로 (뾰족해도 됨)
export const ROUND = new THREE.SphereGeometry(1, 8, 2).toNonIndexed();
export const BUD = new THREE.SphereGeometry(1, 6, 3).toNonIndexed(); // 6각 · 3단 (송이가 많은 히아신스라 가볍게)
const KINDS = ['anemone', 'rose', 'hyacinth', 'tulip', 'lily', 'cosmos'];
const ANEMONE = [['#ffffff', '#6a3fa0'], ['#e9d8f5', '#5a2f8a'], ['#f7cfe0', '#d6417f']]; // [꽃잎, 가운데]
const ROSE = ['#ffffff', '#fff3d6', '#f6c8d8'];
const HYACINTH = [['#ffffff', '#f1ecf7'], ['#f8c6d8', '#f2a9c4']];
const TULIP = ['#d81b60', '#c2185b', '#fff1c9'];
const COSMOS = ['#e04fb5', '#f07ac8', '#f5a3d6'];
function petals(F, x, y, z, n, off, sx, sz, tilt, color, a0 = 0) {
  for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2; F.geom(ROUND, color, x + Math.cos(a) * off, y, z - Math.sin(a) * off, a, sx, 0.016, sz, 0, tilt); }
}
function bloom(F, kind, x, z, k, r) {
  const h = (0.3 + r() * 0.14) * k, pick = (arr) => arr[(r() * arr.length) | 0];
  const stem = (hh) => F.box(0.025 * k, hh, 0.025 * k, LEAF_DK, x, hh / 2, z);
  const leaves = (n, len) => { for (let i = 0; i < n; i++) { const a = i * 2.4 + r(); F.geom(PETAL, i % 2 ? LEAF : LEAF_DK, x + Math.cos(a) * len * 0.6, 0.06 * k, z - Math.sin(a) * len * 0.6, a, len, 0.015, len * 0.35, 0, 0.25); } };
  if (kind === 'anemone') {
    const [pc, mid] = pick(ANEMONE), y = h + 0.02, a0 = r();
    leaves(3, 0.13 * k); stem(h);
    petals(F, x, y, z, 6, 0.11 * k, 0.12 * k, 0.085 * k, 0.32, pc, a0);
    F.geom(ROUND, mid, x, y + 0.02, z, 0, 0.055 * k, 0.03, 0.055 * k);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; F.box(0.015 * k, 0.015 * k, 0.015 * k, '#2e1f3c', x + Math.cos(a) * 0.065 * k, y + 0.034, z - Math.sin(a) * 0.065 * k); }
  } else if (kind === 'rose') {
    const c = pick(ROSE);
    leaves(4, 0.12 * k); stem(h * 0.9);
    F.sphere(0.075 * k, c, x, h * 0.9 + 0.05 * k, z, 1, 0.8, 1); // 꽃 가운데 봉오리
    petals(F, x, h * 0.9 + 0.05 * k, z, 5, 0.06 * k, 0.07 * k, 0.05 * k, -0.6, c, r());       // 안쪽 꽃잎 (오므림)
    petals(F, x, h * 0.9 + 0.03 * k, z, 6, 0.09 * k, 0.08 * k, 0.06 * k, -0.25, c, r() + 0.4); // 바깥 꽃잎
  } else if (kind === 'hyacinth') {
    const c = pick(HYACINTH);
    leaves(3, 0.11 * k); stem(h * 0.65);
    for (let q = 0; q < 7; q++) { const y = h * 0.6 + q * 0.04 * k, rr = (0.05 - q * 0.004) * k; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + q * 0.6; F.geom(BUD, c[(i + q) % 2], x + Math.cos(a) * rr, y, z - Math.sin(a) * rr, a, 0.026 * k, 0.026 * k, 0.026 * k); } }
  } else if (kind === 'tulip') {
    const c = pick(TULIP);
    leaves(2, 0.14 * k); stem(h);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; F.geom(BUD, c, x + Math.cos(a) * 0.03 * k, h + 0.05 * k, z - Math.sin(a) * 0.03 * k, a, 0.04 * k, 0.07 * k, 0.034 * k, 0, -0.18); }
    F.geom(BUD, c, x, h + 0.04 * k, z, 0, 0.034 * k, 0.055 * k, 0.034 * k);
  } else if (kind === 'lily') {
    leaves(4, 0.12 * k); stem(h);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + r(); F.geom(ROUND, i % 2 ? '#ffffff' : '#fbf6e6', x + Math.cos(a) * 0.07 * k, h + 0.04 * k, z - Math.sin(a) * 0.07 * k, a, 0.1 * k, 0.018, 0.035 * k, 0, 0.45); } // 뒤로 젖힌 별 모양 꽃잎
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; F.box(0.008, 0.06 * k, 0.008, '#e0b23a', x + Math.cos(a) * 0.015 * k, h + 0.07 * k, z - Math.sin(a) * 0.015 * k); } // 수술
  } else {
    const c = pick(COSMOS);
    leaves(3, 0.1 * k); stem(h * 1.05);
    petals(F, x, h * 1.05, z, 8, 0.075 * k, 0.065 * k, 0.034 * k, 0.15, c, r());
    F.sphere(0.03 * k, '#ffc53d', x, h * 1.05 + 0.01, z, 1, 0.5, 1);
  }
}
// 꽃밭: 꽃 종류 몇 송이씩 무리 (레퍼런스처럼 종류마다 덩어리) · 반환: 송이 수
export function flowerBed(F, x0, x1, z0, z1, seed) {
  const STEP = 0.3, K = 1.5, cols = Math.floor((x1 - x0) / STEP), rows = Math.floor((z1 - z0) / STEP);
  let n = 0, s = seed * 9301 + 49297;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  F.box(x1 - x0, 0.04, z1 - z0, '#5f8a34', (x0 + x1) / 2, 0.02, (z0 + z1) / 2); // 꽃밭 흙 위 짙은 풀
  for (let q = 0; q < rows; q++) for (let p = 0; p < cols; p++) {
    const kind = KINDS[Math.floor(hash(Math.floor(p / 2), Math.floor(q / 2), seed) * KINDS.length)];
    bloom(F, kind, x0 + (p + 0.5) * STEP + (r() - 0.5) * 0.08, z0 + (q + 0.5) * STEP + (r() - 0.5) * 0.08, K, r); n++;
  }
  return n;
}
// 꽃밭 앞 (마당 쪽) 돌기둥 + 검은 철 울타리 (레퍼런스 꽃밭 앞 울타리)
export function bedFence(M, x, z0, z1) {
  const posts = Math.max(2, Math.round((z1 - z0) / 1.6) + 1), gap = (z1 - z0) / (posts - 1);
  for (let i = 0; i < posts; i++) { const z = z0 + i * gap; M.box(0.2, 0.42, 0.2, '#e6e1d6', x, 0.21, z); M.box(0.24, 0.05, 0.24, '#d4cec1', x, 0.44, z); }
  for (let z = z0 + 0.15; z < z1 - 0.1; z += 0.14) {
    if ((z - z0) % gap < 0.15) continue; // 기둥 자리
    M.box(0.025, 0.28, 0.025, '#3a2f2c', x, 0.14, z); M.geom(PETAL, '#3a2f2c', x, 0.3, z, 0, 0.025, 0.04, 0.025); // 창살 + 뾰족한 끝
  }
  for (const y of [0.08, 0.22]) M.box(0.02, 0.025, z1 - z0, '#3a2f2c', x, y, (z0 + z1) / 2);
}

// 가로수 구덩이: 벽돌 바닥 위 정사각형 잔디(한 변 a) · 둘레 돌 턱 · 사방 낮은 철 펜스 (모서리 기둥 + 창살 + 위아래 가로대 · 꽃밭 울타리와 같은 색)
function treePit(M, x, z, a) {
  const h = a / 2, IRON = '#3a2f2c';
  M.box(a, 0.02, a, GROUND.grass, x, 0.04, z);
  for (const s of [-1, 1]) { M.box(a + 0.08, 0.06, 0.06, '#cfc6b6', x, 0.05, z + s * h); M.box(0.06, 0.06, a, '#cfc6b6', x + s * h, 0.05, z); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.box(0.05, 0.36, 0.05, IRON, x + sx * h, 0.18, z + sz * h); // 모서리 기둥
  for (const [ax, az, along] of [[0, -h, 'x'], [0, h, 'x'], [-h, 0, 'z'], [h, 0, 'z']]) {
    for (const y of [0.12, 0.3]) M.box(along === 'x' ? a : 0.025, 0.025, along === 'x' ? 0.025 : a, IRON, x + ax, y, z + az); // 가로대
    for (let t = -h + 0.15; t < h - 0.05; t += 0.15) M.box(0.02, 0.26, 0.02, IRON, x + (along === 'x' ? t : ax), 0.17, z + (along === 'x' ? az : t)); // 창살
  }
}

export function buildGwanghwamunPlaza(ctx) {
  const { M, col, colC, sign, tree, add, world, l } = ctx;
  const { hw, hd } = l, P = plazaLayout(hd), { bank, yard } = P, N = -hd;
  const leaves = []; // 잎 덩어리 (덤불 담장 · 꽃 덤불) → 끝에서 인스턴싱 한 번
  // 바닥: 가운데 벽돌 마당 · 북쪽 담장 밖 나무 줄 마당 (율곡로 연석까지 · 나무는 벽돌 위 가로수) · 남쪽 둑 산책 띠
  //  북쪽은 마당과 줄눈이 이어지게 무늬 기준점을 마당에 맞춤 (2026-11-01: 예전엔 입구 길만 벽돌 · 나무 줄은 잔디)
  brickFloor(add, -yard.hx, yard.hx, yard.z0, yard.z1);
  brickFloor(add, -hw, hw, N, yard.z0, -yard.hx, yard.z1);
  brickNorthStrip(add, -hw, hw, (x) => yulgokEdgeZ(l.x + x) - l.z, N, -yard.hx, yard.z1);
  for (let x = -hw + 0.5; x <= hw; x += 1) for (let z = N - 0.3; z < P.northWall.z0; z += 1) {
    const c = { x: l.x + x, z: l.z + z, r: 0.75 }; // 벽돌 위에 덤불 · 꽃이 흩뿌려지지 않게 (나무 줄은 P.trees 그대로)
    (world.propClear ||= []).push(c); (world.flowerClear ||= []).push(c);
  }
  brickFloor(add, -hw, bank.east, bank.z0, bank.z1);

  // 북쪽 끝 나무 줄: 길가 나무와 같은 섬 나무 (world.treeList · 같은 모델 · 같은 크기 · 그림자 · 멀면 줄인 모델)
  //  벽돌 위 가로수처럼: 나무마다 정사각형 잔디 구덩이 + 사방 낮은 철 펜스 (펜스는 막힘)
  for (const [x, z, kind] of P.trees) {
    tree(x, z, kind, P.treeSize);
    treePit(M, x, z, P.pit);
    const h = P.pit / 2 + 0.03; col(x - h, x + h, z - h, z + h);
  }

  // 덤불 담장: 북쪽 (가운데 입구) · 양옆 (북쪽 담장부터 남쪽 끝까지) · 남쪽 (카메라 쪽이라 낮게 · 가운데 길)
  const { northWall: NW, sideX: [sx0, sx1] } = P;
  for (const s of [-1, 1]) {
    hedgeWall(M, col, leaves, Math.min(s * P.northGate, s * sx1), Math.max(s * P.northGate, s * sx1), NW.z0, NW.z1, P.wallH);
    hedgeWall(M, col, leaves, Math.min(s * sx0, s * sx1), Math.max(s * sx0, s * sx1), NW.z1, hd - 0.1, P.wallH);
    hedgeWall(M, col, leaves, Math.min(s * P.path, s * sx0), Math.max(s * P.path, s * sx0), hd - 0.55, hd - 0.1, P.frontH);
  }
  // 물길 앞(철길 쪽) 덤불 담장: 광장 담장과 같은 잎 · 같은 높이 · 다리 앞 · 청계 보행교 앞은 틈
  {
    const H = P.bankHedge, cuts = [[-hw, -hw], ...H.gaps, [bank.east, bank.east]];
    for (let i = 0; i < cuts.length - 1; i++) { const x0 = cuts[i][1], x1 = cuts[i + 1][0]; if (x1 - x0 > 0.4) hedgeWall(M, col, leaves, x0, x1, H.z0, H.z1, P.wallH); }
  }

  // 꽃밭 (담장 안 양옆 · 걸어 들어갈 수 없음) · 마당 쪽 돌기둥 + 철 울타리 · 꽃은 따로 한 덩어리 (멀면 안 그림)
  const B = P.bed, F = new Merger();
  let flowers = 0;
  for (const s of [-1, 1]) {
    const x0 = Math.min(s * B.x0, s * B.x1) + (s < 0 ? 0 : 0.15), x1 = Math.max(s * B.x0, s * B.x1) - (s < 0 ? 0.15 : 0);
    flowers += flowerBed(F, x0, x1, B.z0, B.z1, s < 0 ? 3 : 8);
    bedFence(M, s * B.x0, B.z0 - 0.05, B.z1 + 0.05);
    col(Math.min(s * (B.x0 - 0.15), s * B.x1), Math.max(s * (B.x0 - 0.15), s * B.x1), B.z0 - 0.1, B.z1 + 0.1);
  }
  const fm = F.build(vcMat()); fm.receiveShadow = true; add(fm);
  world.plazaFlowerCount = flowers; // 검증용 (꽃 송이 수)

  // 분수: 장미정원과 같은 정원 분수 (돌 받침 · 둥근 수반 · 접시 두 단 · 솟는 물 · 물막 · 물방울 · 물결 · 밤 물빛) · 마당 폭에 맞게 FOUNTAIN_K 배
  const [fx, fz] = P.fountain, fg = new THREE.Group(), FM = new Merger();
  fg.position.set(fx, 0, fz); fg.scale.setScalar(FOUNTAIN_K); add(fg);
  gardenFountain({ M: FM, g: fg, world, x: l.x + fx, z: l.z + fz, basin: 1.62, colC: (x, z, r) => colC(fx + x * FOUNTAIN_K, fz + z * FOUNTAIN_K, r * FOUNTAIN_K) });
  fg.add(FM.build(vcMat()));

  // 꽃 핀 둥근 덤불 (북쪽 입구 · 남쪽 입구 양옆 · 길은 안 좁힘)
  for (const [x, z] of P.bushes) flowerBush(M, colC, leaves, x, z);

  // 잎 덩어리 인스턴싱 (장미정원 생울타리와 같은 모양 · 덩어리마다 밝기 조금씩)
  {
    const { hedge } = gardenShapes(), im = new THREE.InstancedMesh(hedge, vcMat(), leaves.length), o = new THREE.Object3D(), c = new THREE.Color();
    leaves.forEach(([x, z, sx, sy, sz, ry], i) => {
      o.position.set(x, 0, z); o.rotation.set(0, ry, 0); o.scale.set(sx, sy, sz); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      im.setColorAt(i, c.setScalar(0.9 + hash(x, z, 5) * 0.16));
    });
    im.castShadow = true; im.receiveShadow = true; add(im);
  }

  // 흰 벤치 넷 (양옆 둘씩 마주 봄 · 비어 있음 → E로 앉기)
  const bg = benchGeo({ wood: '#fbf8f1', woodDk: '#ece6da', iron: '#ffffff' });
  for (const s of [-1, 1]) for (const z of P.benches.z) {
    const x = s * P.benches.x, ry = -s * Math.PI / 2; // 앞(+z)이 가운데 쪽
    const bm = new THREE.Mesh(bg, vcMat()); bm.position.set(x, 0, z); bm.rotation.y = ry; add(bm);
    world.interactables.push(benchSpot(l.x + x, l.z + z, ry));
    col(x - 0.25, x + 0.25, z - 0.85, z + 0.85);
  }

  // 물길 둑 돌 턱 (부지 남쪽 끝 · 남쪽 둑 · 서쪽 끝) — 물은 지도 칸 (청계천)
  const W0 = -hw + 0.95, BR = P.bridge;
  for (const [x0, x1] of [[W0, -BR.hw], [BR.hw, hw]]) M.box(x1 - x0, 0.16, 0.16, STONE, (x0 + x1) / 2, 0.08, hd + 0.06);
  for (const [x0, x1] of [[W0, -BR.hw], [BR.hw, bank.east]]) M.box(x1 - x0, 0.16, 0.16, STONE, (x0 + x1) / 2, 0.08, bank.z0 - 0.06);
  M.box(0.16, 0.16, bank.z0 - hd, STONE, W0, 0.08, (hd + bank.z0) / 2);

  // 아치형 붉은 벽돌 다리 (가운데 길 그대로 물길 위): 상판 · 난간 덮개 · 기둥 머리는 밝은 베이지 돌 · 양옆 벽 · 기둥 몸통은 붉은 벽돌
  //  상판은 seg 칸 비스듬한 판 (완만한 아치 · 로우폴리) · 걷는 판 walkRects + 땅 높이 bridgeY (사람 발이 아치를 따라 오르내림)
  const archAt = (z) => { const t = (z - BR.z0) / (BR.z1 - BR.z0); return BR.rise * (1 - (2 * t - 1) ** 2); };
  const BRICK = '#b04e38', BRICK_DK = '#9a4230', CAP = '#eadbb8', DECK = '#e6d3ac', DECK_DK = '#d8c296';
  for (let i = 0; i < BR.seg; i++) {
    const za = BR.z0 + ((BR.z1 - BR.z0) * i) / BR.seg, zb = BR.z0 + ((BR.z1 - BR.z0) * (i + 1)) / BR.seg, zm = (za + zb) / 2;
    const ya = archAt(za), yb = archAt(zb), ym = (ya + yb) / 2, len = Math.hypot(zb - za, yb - ya) + 0.01, rx = -Math.atan2(yb - ya, zb - za);
    M.box(BR.hw * 2 - 0.36, 0.14, len, i % 2 ? DECK : DECK_DK, 0, ym - 0.07, zm, 0, rx);                       // 상판 (밝은 돌)
    for (const sd of [-1, 1]) {
      const x = sd * (BR.hw - 0.1);
      M.box(0.2, 0.42, len, i % 2 ? BRICK : BRICK_DK, x, ym + 0.13, zm, 0, rx);                                // 난간 벽 (붉은 벽돌)
      M.box(0.23, 0.06, len, CAP, x, ym + 0.37, zm, 0, rx);                                                    // 난간 덮개 (밝은 돌)
      M.box(0.2, Math.min(ya, yb) + 0.3, zb - za, BRICK_DK, x, (Math.min(ya, yb) - 0.3) / 2, zm);              // 물 위 벽 몸통
      M.box(0.21, 0.025, len, '#d9c9a6', x, ym + 0.02, zm, 0, rx);                                              // 벽돌 줄눈 한 줄
    }
  }
  for (const sd of [-1, 1]) for (const z of [BR.z0 + 0.1, BR.z1 - 0.1]) {
    const x = sd * (BR.hw - 0.1);
    M.box(0.32, 0.7, 0.32, BRICK, x, 0.35, z); M.box(0.38, 0.08, 0.38, CAP, x, 0.74, z); M.box(0.26, 0.05, 0.26, CAP, x, 0.8, z); // 끝 기둥 (벽돌 몸통 + 돌 머리)
  }
  for (const sd of [-1, 1]) col(sd * (BR.hw - 0.1) - 0.13, sd * (BR.hw - 0.1) + 0.13, BR.z0 - 0.06, BR.z1 + 0.06); // 난간 · 끝 기둥 (물로 못 떨어지게)
  world.walkRects.push({ x0: l.x - BR.hw + 0.25, x1: l.x + BR.hw - 0.25, z0: l.z + BR.z0 - 0.3, z1: l.z + BR.z1 + 0.3 });
  // 다리 위 땅 높이 = 아치 (사람 · 주민 · 카메라 · 그림자) — 창포원 아치 다리와 같은 방식
  const bridgeY = (x, z) => (Math.abs(x - l.x) <= BR.hw - 0.2 && z >= l.z + BR.z0 && z <= l.z + BR.z1 ? archAt(z - l.z) : null);
  const g0 = world.groundY;
  if (g0) world.groundY = (x, z) => { const a = bridgeY(x, z); return a === null ? g0(x, z) : a; };
  const lv0 = world.levelY;
  if (lv0) world.levelY = (x, z, y) => { const a = bridgeY(x, z); return a === null ? lv0(x, z, y) : a; };

  // 가로등: 광장 안 넷은 하얀 정원 가로등 · 물길 앞 넷은 시청 가로등(등 셋)과 같은 모양에 깃발만 큰 변형 (nature.js hallBig · 깃발 천은 lampBannerMaterial)
  //  섬 가로등 (world.buildLamps 가 그림 · 밤에 켜짐 · 기둥 부딪힘) · 팔이 동서로 → 깃발이 남쪽(카메라)을 봄
  world.gardenLamps ||= [];
  for (const [x, z] of P.lamps) world.gardenLamps.push({ x: l.x + x, z: l.z + z, ry: 0, kind: 'garden' });
  for (const [x, z] of P.bankLamps) world.gardenLamps.push({ x: l.x + x, z: l.z + z, ry: 0, kind: 'hallBig' });
  // 둑 띠에 섬 나무·덤불·꽃이 흩뿌려지지 않게
  for (let x = -hw; x <= bank.east + 1e-6; x += 1.4) (world.propClear ||= []).push({ x: l.x + x, z: l.z + (bank.z0 + P.bankHedge.z1) / 2, r: 1.2 });
  // 벽돌 보도 위에 섬 꽃이 피지 않게 (보도 전체 · 꽃 세 송이가 ±0.35 퍼짐)
  for (let x = -hw - 0.5; x <= bank.east + 0.5; x += 0.9) (world.flowerClear ||= []).push({ x: l.x + x, z: l.z + (bank.z0 + bank.z1) / 2, r: (bank.z1 - bank.z0) / 2 + 0.5 });

  sign('광화문광장', '광화문광장', ['경복궁 정문 광화문 앞, 분수와 꽃밭이 있는 정원 광장이에요.\n벤치에 앉아 쉬어 가도 좋아요.', '광장 남쪽 물길은 청계천이 시작되는 곳이에요.\n돌다리를 건너면 시청 정류장이에요.', '동쪽 청계광장엔 길을 알려 주는 광장 안내소가 있어요.'], 0, hd - 0.5);
}
