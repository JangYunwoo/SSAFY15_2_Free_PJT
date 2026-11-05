// ============================================================
//  여의도 광장 쉼터 (2026-11-05): 국회의사당과 63빌딩 사이 가운데 회색 벽돌 광장
//   벽돌 화단 + 나무 한 그루 · 화단을 보는 나무 벤치 둘(앉기) · 구리 가로등 둘(밤에 불빛 · world.buildLamps)
//   · 화단 뒤 나무 말뚝 줄(밧줄)
//  자리: 반경 2칸이 모두 여의도 보도블록 칸이고 그린 차도 · 선로에서 떨어진 곳 (tests/yeouidoFloor.test.js)
//  소품마다 그린 차도 경계(world.roadEdge)에 걸리면 그 소품만 건너뜀
// ============================================================
import { Merger, vcMat } from './city.js';
import { benchSpot, BENCH_W, PROP_ROAD_EDGE } from './props.js';

export const YEOUIDO_REST_SPOTS = Object.freeze([Object.freeze({ x: -44, z: 71.5 })]);
export const PLANTER = 1.7; // 화단 한 변 (칸)
export const VIEW_CLEAR = 4.8; // 이 반경 안 흩뿌린 나무는 치움 (화단 나무는 garden 이라 남음)

const BRICK = '#c97a5f', BRICK_DK = '#ad634d', SOIL = '#77573f', LEAF = '#5f9f45';
const WOOD = '#c08a56', WOOD_DK = '#a8733f', IRON = '#46664c'; // 나무 판 벤치 · 짙은 초록 철 다리
const POST = '#d9b48a', POST_TOP = '#efd7b4', ROPE = '#8a7058';

// 로컬 (lx 옆 · lz 앞) → 세계 좌표 (ry 를 보는 소품)
const frame = (x, z, ry) => { const c = Math.cos(ry), s = Math.sin(ry); return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c]; };

export function buildYeouidoRestSpots(world, spots = YEOUIDO_REST_SPOTS) {
  const M = new Merger();
  for (const s of spots) restSpot(world, M, s.x, s.z);
  if (!M.empty) world.scene.add(M.build(vcMat()));
}

function restSpot(world, M, cx, cz) {
  // 그린 차도 경계까지 거리 (world.roadEdge 는 0.6 에서 잘림): 소품 가운데와 그 둘레 r 네 곳이 모두 PROP_ROAD_EDGE 밖
  const clear = (x, z, r) => !world.roadEdge || [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => world.roadEdge(x + dx, z + dz) >= PROP_ROAD_EDGE);
  (world.viewClear ||= []).push({ x: cx, z: cz, r: VIEW_CLEAR }); // 흩뿌린 나무가 쉼터를 덮지 않게 (world 나무 정리의 비움 목록)
  // 벽돌 화단 (낮은 네모 벽 · 윗단은 조금 짙은 벽돌) + 흙 + 나무 · 흙 가장자리 작은 잎 덩이
  const a = PLANTER, h = 0.26, t = 0.17, half = a / 2;
  for (const sd of [-1, 1]) {
    M.box(a, h, t, BRICK, cx, h / 2, cz + sd * (half - t / 2));
    M.box(t, h, a - 2 * t, BRICK, cx + sd * (half - t / 2), h / 2, cz);
    M.box(a + 0.04, 0.05, t + 0.04, BRICK_DK, cx, h + 0.025, cz + sd * (half - t / 2));
    M.box(t + 0.04, 0.05, a - 2 * t, BRICK_DK, cx + sd * (half - t / 2), h + 0.025, cz);
  }
  for (let i = 0; i < 3; i++) M.box(a - 0.02, 0.012, 0.012, BRICK_DK, cx, 0.07 + i * 0.07, cz + half + 0.001); // 앞면 벽돌 줄눈
  M.box(a - 2 * t, 0.05, a - 2 * t, SOIL, cx, h - 0.06, cz);
  for (const [dx, dz, r] of [[-0.42, 0.38, 0.17], [0.4, -0.4, 0.15], [0.42, 0.4, 0.13]]) M.sphere(r, LEAF, cx + dx, h, cz + dz, 1, 0.75, 1);
  world.treeList.push({ x: cx, z: cz, kind: 'round', s: 0.8, ry: 1.3, garden: true });
  world.addCollider({ type: 'r', x0: cx - half, x1: cx + half, z0: cz - half, z1: cz + half });

  // 나무 벤치 둘: 화단 서쪽(동쪽을 봄) · 남쪽(북쪽을 봄)
  for (const [bx, bz, ry] of [[cx - half - 0.95, cz, Math.PI / 2], [cx, cz + half + 0.95, Math.PI]]) {
    if (clear(bx, bz, 0.9)) woodBench(world, M, bx, bz, ry);
  }
  // 구리 가로등 둘 (대각선 모서리 · world.buildLamps 가 그림 · 밤에 불빛)
  for (const [lx, lz] of [[cx + half + 0.75, cz + half + 0.75], [cx - half - 0.75, cz - half - 0.75]]) {
    if (clear(lx, lz, 0.2)) (world.gardenLamps ||= []).push({ x: lx, z: lz, ry: 0, kind: 'basic' });
  }
  // 화단 뒤(북쪽) 나무 말뚝 줄 + 밧줄
  const pz = cz - half - 1.05, posts = [];
  for (let i = -2; i <= 2; i++) { const px = cx + i * 0.75; if (clear(px, pz, 0.1)) posts.push(px); }
  for (const px of posts) {
    M.cyl(0.085, 0.095, 0.44, POST, px, 0.22, pz, 10);
    M.cyl(0.088, 0.088, 0.03, POST_TOP, px, 0.455, pz, 10);
    world.addCollider({ type: 'c', x: px, z: pz, r: 0.12, decor: true });
  }
  for (let i = 0; i + 1 < posts.length; i++) {
    if (posts[i + 1] - posts[i] > 0.8) continue; // 사이 말뚝이 빠졌으면 밧줄도 끊음
    M.box(posts[i + 1] - posts[i], 0.025, 0.025, ROPE, (posts[i] + posts[i + 1]) / 2, 0.33, pz);
  }
}

// 나무 판 벤치 (짙은 초록 철 다리 · 팔걸이) · 앉기는 공원 벤치와 같은 판정 (props.benchSpot)
function woodBench(world, M, x, z, ry) {
  const at = frame(x, z, ry), W = BENCH_W, E = W / 2 - 0.08, H = 0.4;
  for (const [lz, c] of [[-0.12, WOOD], [0, WOOD_DK], [0.12, WOOD]]) { const [px, pz] = at(0, lz); M.box(W, 0.05, 0.11, c, px, H, pz, ry); }
  for (const [y, c] of [[H + 0.2, WOOD_DK], [H + 0.33, WOOD]]) { const [px, pz] = at(0, -0.21); M.box(W, 0.1, 0.045, c, px, y, pz, ry); }
  for (const lx of [-E, E]) {
    const [fx, fz] = at(lx, 0.12); M.box(0.06, H, 0.06, IRON, fx, H / 2, fz, ry);
    const [bx, bz] = at(lx, -0.21); M.box(0.06, H + 0.42, 0.06, IRON, bx, (H + 0.42) / 2, bz, ry);
    const [ax, az] = at(lx, -0.04); M.box(0.06, 0.05, 0.4, IRON, ax, H + 0.18, az, ry);
  }
  world.addCollider({ type: 'c', x, z, r: 0.4, decor: true });
  for (const sx of [-0.62, 0.62]) { const [ex, ez] = at(sx, 0); world.addCollider({ type: 'c', x: ex, z: ez, r: 0.35, decor: true }); }
  world.interactables?.push(benchSpot(x, z, ry, H, [-0.42, 0.42]));
}
