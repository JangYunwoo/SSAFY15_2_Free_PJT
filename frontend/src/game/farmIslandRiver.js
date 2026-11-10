// ============================================================
//  농장섬 하천 · 다리 · 돌길 (2026-11-06 농장 구조 개편)
//   물 칸은 farmIsland.js (FARM_RIVER_LINE · 지천 물 WK.STREAM) — 여기는 그 위 모양
//   아치 돌다리: 광장 서쪽 → 하천 건너 벌통 · 꽃밭 · 과수원 (동서 · 걷는 판 + 아치 높이)
//   나무다리: 빌딩 마당 서쪽 → 하천 건너 풍차 (낮은 판자 다리 · 물속 말뚝)
//   둑: 갈대 · 부들 · 꽃 (그려진 물가 밖 땅 위) · 연잎 (수면) / 돌길: 땅 위 동글한 회색 징검돌 (아치 → 광장 → 두 다리 · 연못 · 밭 · 닭장 · 양 목장 · 상점 문)
//  걸어서 건넘: world.walkRects + world.groundY (다리 위는 다리 높이 — changpowonScene 아치 다리와 같은 방식)
// ============================================================
import { Merger, vcMat } from './city.js';
import { FARM_ISLAND, FARM_PLAZA, FARM_TOWER_YARD, FARM_TOWER_DOOR, FARM_SHOP_DOOR, FARM_RIVER_LINE, FARM_RIVER_HALF, onFarmIsland, farmRiverDist } from './farmIsland.js';
import { bloom, leafTuft, rng } from './flowerKit.js';

const CX = FARM_ISLAND.x;
export const RIVER_WATER_Y = -0.48; // 지천 수면 (worldSeaFishing.WATER_Y 와 같음)

// 다리 (동서로 놓임): x0 ~ x1 · 가운데 z · 반폭 hw · 가운데 높이 h
export const FARM_ARCH_BRIDGE = Object.freeze({ x0: 241, x1: FARM_PLAZA.x0 - 0.1, z: 50, hw: 0.8, h: 0.75 });
export const FARM_WOOD_BRIDGE = Object.freeze({ x0: 242.6, x1: 248.3, z: 73.5, hw: 0.7, h: 0.28 });
export const FARM_BRIDGES = Object.freeze([FARM_ARCH_BRIDGE, FARM_WOOD_BRIDGE]);

// 다리 위 높이 (밖이면 null): 가운데가 h 인 포물선 · 끝은 땅 높이 0
export function farmBridgeY(x, z) {
  for (const b of FARM_BRIDGES) {
    if (Math.abs(z - b.z) > b.hw + 0.05 || x < b.x0 - 0.3 || x > b.x1 + 0.3) continue;
    const c = (b.x0 + b.x1) / 2, u = (x - c) / ((b.x1 - b.x0) / 2);
    return Math.max(0, b.h * (1 - u * u));
  }
  return null;
}
export const bridgeWalkRects = () => FARM_BRIDGES.map((b) => ({ x0: b.x0 - 0.3, x1: b.x1 + 0.3, z0: b.z - b.hw + 0.12, z1: b.z + b.hw - 0.12 }));
// 난간 충돌 (양옆 얇은 판 · 끝은 열어 둠)
export const bridgeColliders = () => FARM_BRIDGES.flatMap((b) => [-1, 1].map((s) => ({ type: 'r', x0: b.x0 + 0.4, x1: b.x1 - 0.4, z0: b.z + s * b.hw - 0.06, z1: b.z + s * b.hw + 0.06, decor: true })));

// 돌길 (땅 위 징검돌 · 꺾은선)
const W = FARM_ARCH_BRIDGE, WB = FARM_WOOD_BRIDGE;
export const FARM_STONE_PATHS = Object.freeze([
  ['아치 → 광장', [[CX, FARM_PLAZA.z0 + 0.6], [CX, W.z]]],
  ['광장 → 아치 돌다리', [[CX - 1.4, W.z], [W.x1 + 0.4, W.z]]],
  ['아치 돌다리 → 벌통 · 과수원', [[W.x0 - 0.5, W.z + 0.4], [239.2, 52.6], [237.6, 54.8], [236.8, 57]]],
  ['광장 → 빌딩 문', [[CX, FARM_PLAZA.z1 + 0.4], [CX, FARM_TOWER_DOOR.retZ - 0.5]]],
  ['빌딩 마당 서쪽 → 나무다리', [[FARM_TOWER_YARD.x0 + 1.3, FARM_TOWER_YARD.z0 + 0.8], [248.2, 66], [248.5, 71], [WB.x1 + 0.4, WB.z]]],
  ['나무다리 → 풍차', [[WB.x0 - 0.4, WB.z], [241, 73.6], [239.6, 73.8]]],
  ['빌딩 남쪽 → 연못', [[CX, FARM_TOWER_YARD.z1 + 0.4], [CX + 0.6, 75.2], [CX + 1.4, 77]]],
  ['광장 → 장식 밭', [[FARM_PLAZA.x1 + 0.3, 49.2], [265.4, 47.8], [269.1, 48.4]]],
  ['빌딩 동쪽 → 닭장 문', [[FARM_TOWER_YARD.x1 + 0.6, 62.5], [265.6, 63.2], [267, 63.25]]],
  ['빌딩 동쪽 → 양 목장 문', [[FARM_TOWER_YARD.x1 + 0.6, 68], [265, 70.6], [266, 72.25]]],
  ['상점 문 → 흙길', [[FARM_SHOP_DOOR.retX, FARM_SHOP_DOOR.z], [CX + 1.3, FARM_SHOP_DOOR.z]]],
].map(([name, pts]) => Object.freeze({ name, pts: Object.freeze(pts.map((p) => Object.freeze(p))) })));

// 꺾은선을 따라 놓을 돌 자리 (테스트도 같은 자리로 물 · 다리를 봄)
export function stonesAlong(pts, step = 0.62) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / step));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n, j = (((i * 7 + k * 3) % 5) - 2) * 0.05;
      out.push([ax + (bx - ax) * t + j, az + (bz - az) * t - j, (i * 5 + k) % 7]);
    }
  }
  return out;
}

const STONE = ['#d9d4c9', '#c9c3b6', '#e3ded4'], PEBBLE = ['#8e959c', '#a3aab0', '#7f868d']; // 다리 돌 · 징검돌 (회색)
const WOOD = '#b9834e', WOOD_DK = '#8a5a32', WOOD_LT = '#c99462', LEAF = '#4f9a3a', LEAF_DK = '#3f8530';

export function buildFarmRiver(world) {
  const M = new Merger(), r = rng(53);
  archBridge(M, world);
  woodBridge(M);
  banks(M, r);
  for (const p of FARM_STONE_PATHS) for (const [x, z, k] of stonesAlong(p.pts)) {
    steppingStone(M, x, z, k);
    if (k % 3 === 0) leafTuft(M, x + 0.3, 0.01, z + 0.14, 0.9, r, 3); // 돌 사이 풀
  }
  const mesh = M.build(vcMat()); mesh.name = 'farm-island-river'; mesh.castShadow = true; mesh.receiveShadow = true;
  world.scene.add(mesh);

  for (const c of bridgeColliders()) world.addCollider(c);
  (world.walkRects ||= []).push(...bridgeWalkRects());
  const g0 = world.groundY;
  if (g0) world.groundY = (x, z) => { const y = farmBridgeY(x, z); return y === null ? g0(x, z) : y; }; // 다리 위는 다리 높이 (사람 · 카메라)
  const l0 = world.levelY;
  if (l0) world.levelY = (x, z, y) => { const b = farmBridgeY(x, z); return b === null ? l0(x, z, y) : b; };
  // 흩뿌린 나무 · 덤불 · 꽃이 다리 · 돌길에 나지 않게
  const clear = [...FARM_BRIDGES.flatMap((b) => [{ x: b.x0, z: b.z, r: 1.4 }, { x: b.x1, z: b.z, r: 1.4 }]),
    ...FARM_STONE_PATHS.flatMap((p) => stonesAlong(p.pts, 1.6).map(([x, z]) => ({ x, z, r: 0.9 })))];
  (world.viewClear ||= []).push(...clear);
  (world.propClear ||= []).push(...clear);
  (world.flowerClear ||= []).push(...clear);
  return mesh;
}

// 아치 돌다리: 포물선 판석 상판 · 양옆 돌 난간(기둥 + 갓돌) · 물 위로 둥근 아치 구멍 · 아치 테 돌 · 끝 기둥 위 꽃 화분
function archBridge(M, world) {
  const b = FARM_ARCH_BRIDGE, L = b.x1 - b.x0, n = 22, c = (b.x0 + b.x1) / 2, R = 1.55;
  for (let i = 0; i < n; i++) {
    const xa = b.x0 + (L * i) / n, xb = b.x0 + (L * (i + 1)) / n, xm = (xa + xb) / 2;
    const ya = farmBridgeY(xa, b.z), yb = farmBridgeY(Math.min(xb, b.x1), b.z), ym = farmBridgeY(xm, b.z), rz = Math.atan2(yb - ya, xb - xa);
    M.box(xb - xa + 0.02, 0.1, b.hw * 2, STONE[i % 3], xm, ym - 0.05, b.z, 0, 0, rz);                 // 판석 상판
    // 상판 밑 벽 (물 위 아치 구멍만 비움)
    const open = Math.abs(xm - c) < R ? RIVER_WATER_Y + 0.05 + 0.85 * Math.sqrt(1 - ((xm - c) / R) ** 2) : RIVER_WATER_Y - 0.1;
    const bottom = Math.min(open, ym - 0.12), hgt = ym - 0.1 - bottom;
    if (hgt > 0.02) M.box(xb - xa + 0.02, hgt, b.hw * 2 - 0.06, i % 2 ? '#cfc9bd' : '#c4bdb0', xm, bottom + hgt / 2, b.z);
    for (const s of [-1, 1]) { // 난간 (낮은 돌담 + 갓돌)
      M.box(xb - xa + 0.02, 0.34, 0.12, i % 2 ? '#d2ccc0' : '#c7c0b3', xm, ym + 0.17, b.z + s * (b.hw - 0.06), 0, 0, rz);
      M.box(xb - xa + 0.03, 0.05, 0.18, '#ece7dc', xm, ym + 0.36, b.z + s * (b.hw - 0.06), 0, 0, rz);
    }
  }
  const r = rng(71);
  for (const x of [b.x0 + 0.15, b.x1 - 0.15]) for (const s of [-1, 1]) { // 끝 기둥 + 꽃 화분
    const z = b.z + s * (b.hw - 0.06);
    M.box(0.26, 0.6, 0.26, '#d2ccc0', x, 0.3, z); M.box(0.32, 0.06, 0.32, '#ece7dc', x, 0.63, z);
    M.cyl(0.11, 0.08, 0.14, '#d0784a', x, 0.73, z, 10);
    bloom(M, s > 0 ? 'cosmos' : 'tulip', x, z, 0.6, r, 0.8, 0.4);
    leafTuft(M, x, 0.8, z, 0.9, r, 4);
  }
}

// 나무다리: 낮게 휜 판자 + 가로대 · 물속 말뚝 · 양옆 통나무 난간 · 끝에 밧줄 감은 기둥
function woodBridge(M) {
  const b = FARM_WOOD_BRIDGE, L = b.x1 - b.x0, n = Math.round(L / 0.26);
  for (let i = 0; i < n; i++) {
    const xa = b.x0 + (L * i) / n, xb = b.x0 + (L * (i + 1)) / n, xm = (xa + xb) / 2, ym = farmBridgeY(xm, b.z);
    const rz = Math.atan2(farmBridgeY(Math.min(xb, b.x1), b.z) - farmBridgeY(xa, b.z), xb - xa);
    M.box(xb - xa - 0.02, 0.07, b.hw * 2 - (i % 3 ? 0 : 0.08), i % 2 ? WOOD : WOOD_LT, xm, ym - 0.035, b.z, 0, 0, rz);
  }
  for (const s of [-1, 1]) M.box(L, 0.09, 0.1, WOOD_DK, (b.x0 + b.x1) / 2, farmBridgeY((b.x0 + b.x1) / 2, b.z) - 0.11, b.z + s * (b.hw - 0.12));
  for (let x = b.x0 + 0.9; x < b.x1 - 0.5; x += 1.15) for (const s of [-1, 1]) M.cyl(0.07, 0.08, 0.9, WOOD_DK, x, farmBridgeY(x, b.z) - 0.5, b.z + s * (b.hw - 0.15), 8); // 물속 말뚝
  for (const s of [-1, 1]) {
    const z = b.z + s * b.hw, posts = 6; let prev = null;
    for (let i = 0; i <= posts; i++) {
      const x = b.x0 + 0.2 + ((L - 0.4) * i) / posts, y = farmBridgeY(x, b.z), end = i === 0 || i === posts;
      M.cyl(end ? 0.08 : 0.055, end ? 0.09 : 0.06, 0.62, WOOD_DK, x, y + 0.31, z, 8);
      if (end) { M.sphere(0.085, '#5a3a22', x, y + 0.65, z); for (const dy of [0.42, 0.48]) M.cyl(0.095, 0.095, 0.03, '#d9c39a', x, y + dy, z, 8); } // 밧줄
      if (prev) {
        const len = Math.hypot(x - prev.x, y - prev.y), rz = Math.atan2(y - prev.y, x - prev.x);
        M.box(len, 0.06, 0.07, WOOD, (x + prev.x) / 2, (y + prev.y) / 2 + 0.55, z, 0, 0, rz);
        M.box(len, 0.045, 0.05, WOOD_LT, (x + prev.x) / 2, (y + prev.y) / 2 + 0.3, z, 0, 0, rz);
      }
      prev = { x, y };
    }
  }
}

// 동글한 회색 징검돌: 납작한 둥근 돌 (조금씩 다른 크기 · 타원) + 윗면 밝은 테
function steppingStone(M, x, z, k) {
  const r = 0.2 + (k % 3) * 0.03, sx = 1 + (k % 2) * 0.18, sz = 1.12 - (k % 3) * 0.07;
  M.cyl(r, r + 0.03, 0.07, PEBBLE[k % 3], x, 0.035, z, 14, sx, sz);
  M.sphere(r * 0.94, PEBBLE[(k + 1) % 3], x, 0.06, z, sx, 0.3, sz); // 볼록한 윗면
}

// 둑 꾸밈 자리: 갈대 · 부들 무리 · 둑 꽃 (그려지는 물가 밖 땅 위) · 연잎 (물 한가운데 수면 위)
//  물가 그림은 지천 부드러운 테두리라 가운데 줄에서 1.1 ~ 1.85칸 사이 → 둑 꾸밈은 BANK_D 칸 밖 (tests/farmIslandRiver.test.js 가 그려진 땅 위인지 봄)
export const BANK_D = 2.25;
export function bankDecor() {
  const L = FARM_RIVER_LINE, out = [], r = rng(97), nearBridge = (x, z) => FARM_BRIDGES.some((b) => Math.abs(z - b.z) < b.hw + 1.2 && x > b.x0 - 0.8 && x < b.x1 + 0.8);
  const inside = (x, z, k) => Math.hypot((x - CX) / FARM_ISLAND.rx, (z - FARM_ISLAND.z) / FARM_ISLAND.rz) < k;
  for (const s of [-1, 1]) { // 양쪽 둑을 따로: 간격 · 거리 · 종류를 들쭉날쭉하게 (줄지어 보이지 않게)
    for (let i = 4 + Math.floor(r() * 6); i + 1 < L.length; i += 7 + Math.floor(r() * 9)) {
      const [x, z] = L[i], [nx, nz] = L[i + 1], len = Math.hypot(nx - x, nz - z) || 1, px = -(nz - z) / len, pz = (nx - x) / len, tx = -pz * s, tz = px * s; // 둑 쪽 · 물 흐르는 쪽
      const roll = r();
      if (roll < 0.28) { // 연잎: 물 위 (가운데에서 조금 비켜)
        const d = 0.2 + r() * 0.5, lx = x + px * s * d, lz = z + pz * s * d;
        if (onFarmIsland(lx, lz) && !nearBridge(lx, lz) && inside(lx, lz, 0.9)) out.push({ kind: 'lily', x: lx, z: lz, i, a: r() * 6.28, s: 0.7 + r() * 0.5 });
        continue;
      }
      if (roll < 0.4) continue; // 빈 둑 (잔디만)
      const d = BANK_D + r() * 1.3, along = (r() - 0.5) * 1.2, bx = x + px * s * d + tx * along, bz = z + pz * s * d + tz * along;
      if (!onFarmIsland(bx, bz) || nearBridge(bx, bz) || farmRiverDist(bx, bz) < BANK_D - 0.05 || !inside(bx, bz, 0.88)) continue;
      out.push({ kind: roll < 0.72 ? 'reeds' : 'flower', x: bx, z: bz, i, a: r() * 6.28, s: 0.75 + r() * 0.5, n: 3 + Math.floor(r() * 4) });
    }
  }
  return out;
}

function banks(M, r) {
  for (const d of bankDecor()) {
    const c = Math.cos(d.a), sn = Math.sin(d.a), at = (lx, lz) => [d.x + lx * c + lz * sn, d.z - lx * sn + lz * c]; // 무리마다 방향이 다름
    if (d.kind === 'lily') {
      M.cyl(0.24 * d.s, 0.24 * d.s, 0.015, '#6fbf4a', d.x, RIVER_WATER_Y + 0.01, d.z, 12);
      const [hx, hz] = at(0.1 * d.s, 0); M.box(0.24 * d.s, 0.016, 0.05, '#5aa6d6', hx, RIVER_WATER_Y + 0.012, hz, d.a); // 연잎 홈
      if (d.i % 3 === 1) for (let k = 0; k < 5; k++) { const a = k * 1.26; M.sphere(0.04, '#ff8fb1', d.x + Math.cos(a) * 0.05, RIVER_WATER_Y + 0.05, d.z + Math.sin(a) * 0.05, 1, 0.6, 1.3); }
    } else if (d.kind === 'reeds') {
      for (let j = 0; j < d.n; j++) { // 갈대 · 부들 무리: 줄기마다 자리 · 키 · 기울기가 다름
        const [ex, ez] = at((r() - 0.5) * 0.4, (r() - 0.5) * 0.3), hh = (0.45 + r() * 0.4) * d.s, lean = (r() - 0.5) * 0.25;
        M.box(0.03, hh, 0.03, LEAF_DK, ex + lean * hh * 0.5, hh / 2, ez, 0, 0, -lean);
        if (r() < 0.55) M.sphere(0.045, '#8a5a32', ex + lean * hh, hh + 0.02, ez, 1, 2.2, 1);
        else M.box(0.02, hh * 0.7, 0.05, LEAF, ex + 0.04, hh * 0.35, ez, r() * 3, 0, 0.2 + r() * 0.2);
      }
      leafTuft(M, d.x, 0.01, d.z, 1.1 * d.s, r, 4);
    } else { // 꽃 2 ~ 3송이를 조금씩 떨어뜨려 (크기 · 종류 섞어)
      const kinds = ['cosmos', 'anemone', 'hyacinth', 'lily'], m = 2 + (d.n % 2);
      for (let j = 0; j < m; j++) { const [fx, fz] = at((j - (m - 1) / 2) * 0.28, (r() - 0.5) * 0.25); bloom(M, kinds[(d.i + j) % 4], fx, fz, (0.85 + r() * 0.35) * d.s, r); }
    }
  }
}
