// ============================================================
//  남산 숲속 카페 (용산구 · 옛 국립중앙박물관 자리) — landmarks.js namsan_cafe
//  좌표: 부지 가운데 기준 칸 (배율 1.0) · 남쪽(+z)이 입구 · 부지 12×7칸 (x −6..6, z −3.5..3.5)
//  뒤쪽(북, 남산 쪽)·양옆은 키 큰 소나무 숲 (부지 밖 빈 잔디까지) · 앞(남, 카메라 쪽)은 비워 입구 · 디딤돌 길이 보이게
// ============================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANDMARKS } from './seoulMap.js';
import { awning, archSign, lantern, easel, vines } from './shopFront.js';
import { leafBushGeometry, vcMat } from './city.js';
import { basic } from './toon.js';
import { benchSpot } from './props.js';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';

// 흰 벽 · 베이지 기둥 · 짙은 회색 지붕 · 흰 줄무늬 차양 (참고: 숲속 북카페)
const C = { white: '#f6f2ea', beige: '#e3d6bd', beigeDk: '#cbbd9f', plinth: '#d9d2c4', roof: '#5a5f68', roofDk: '#474b53', glassBlock: '#dcefee', window: '#ffe9b8' };
// 건물: 가운데 주문 창구 (조금 들어감) + 양쪽 날개 · 정면이 남쪽(+z)
export const CAFE = { front: -1.3, back: -3.4, wingW: 1.5, midW: 1.4, wallH: 1.75, base: 0.15 };
CAFE.w = CAFE.midW + CAFE.wingW * 2; CAFE.zc = (CAFE.front + CAFE.back) / 2; CAFE.d = CAFE.front - CAFE.back;
// 테라스: 돌바닥 x ±TX · z back..front · 앞 울타리 z = front (가운데 ±GATE 는 디딤돌 길 입구) · 디딤돌 길 반폭 PATH_W
export const TERRACE = { x: 4.7, back: -3.4, front: 3.0, gate: 0.75, path: 0.55, stoneEnd: 4.1 };
// 테이블 [x, z, 'round' | 'square', 소품] · 의자는 동서 양쪽 (CHAIR_DX) · 사람 몸(지름 0.6)이 지나갈 통로를 둠
export const TABLES = [[-2.9, 0.05, 'round', 'muffins'], [-2.75, 1.95, 'square', 'drinks'], [2.75, 0.05, 'square', 'tea'], [2.9, 1.95, 'round', 'coffee']]; // 건물 앞 통로 0.8칸 · 줄 사이 1.0칸
export const CHAIR_DX = 0.68, SEAT_H = 0.47;
const WOOD = '#d9b98c', WOOD_DK = '#b98d5e', IRON = '#3b3632', STONE = ['#f4f1ea', '#ebe6dc', '#f8f6f0', '#e4ded2'];

// 0..1 고른 난수 (자리마다 같은 값 → 늘 같은 숲)
const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

// ---------- 숲 ----------
//  띠마다 엇갈린 격자(간격 step) + 자리 흔들기 · 크기 섞기 (뒤쪽 줄일수록 크게) · 일부는 비움 (빈터 느낌)
//  나무는 world.treeList (city.js buildTrees 가 'pine' 을 24칸 구역마다 인스턴싱) · 차도 · 다리 옆 나무는 world.finishTrees 가 치움
const FOREST = [
  { x0: -10.5, x1: 10.5, z0: -10.2, z1: -4.0, step: 1.75, s0: 0.95, s1: 1.45, gap: 0.1 }, // 뒤 (남산 비탈 쪽) · 기본 시점에서 앞 서너 줄 뒤는 가려져 보이지 않아 6칸 깊이까지만
  { x0: -12.0, x1: -6.6, z0: -3.6, z1: 2.4, step: 1.7, s0: 0.85, s1: 1.2, gap: 0.1 },     // 서쪽
  { x0: 6.6, x1: 10.8, z0: -3.6, z1: 2.4, step: 1.7, s0: 0.85, s1: 1.2, gap: 0.1 },       // 동쪽
];
// 부지 안 울타리 밖 띠 (x ±4.9..6 · 건물 옆 뒤쪽만): 작은 소나무가 울타리 너머로 숲을 이어 줌
const INNER_PINES = [[-5.45, -3.0, 0.72], [-5.55, -1.45, 0.62], [5.5, -3.05, 0.7], [5.45, -1.5, 0.64]];

function plantForest({ l, tree }) {
  // 다른 랜드마크 부지(남산 등) 안은 비움 (그 부지가 옮겨 와도 겹치지 않게)
  const others = LANDMARKS.filter((o) => o.id !== l.id);
  const free = (x, z) => others.every((o) => Math.abs(l.x + x - o.x) > o.hw + 0.6 || Math.abs(l.z + z - o.z) > o.hd + 0.6);
  let n = 0;
  for (const [bi, b] of FOREST.entries()) {
    for (let row = 0, z = b.z0; z <= b.z1; row++, z += b.step * 0.87) {
      for (let x = b.x0 + (row % 2 ? b.step / 2 : 0); x <= b.x1; x += b.step) {
        const r1 = hash(x + bi * 31, z), r2 = hash(z - bi * 17, x);
        if (r1 < b.gap) continue;
        const px = x + (r1 - 0.5) * b.step * 0.55, pz = z + (r2 - 0.5) * b.step * 0.5;
        if (!free(px, pz)) continue;
        const back = (b.z1 - pz) / Math.max(1, b.z1 - b.z0); // 0 = 빈터 쪽 · 1 = 숲 안쪽
        tree(px, pz, 'pine', b.s0 + (b.s1 - b.s0) * (0.45 * back + 0.55 * hash(px, pz + 3)));
        n++;
      }
    }
  }
  for (const [x, z, ts] of INNER_PINES) { tree(x, z, 'pine', ts); n++; }
  return n;
}

// ---------- 카페 건물 ----------
// 모임지붕 (밑면 1×1 · 높이 1 → geom 배율로 w·h·d)
let HIP;
const hipRoof = (M, w, h, d, col, x, y, z) => M.geom(HIP ||= new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).toNonIndexed(), col, x, y + h / 2, z, 0, w, h, d);

function buildCafeHouse({ M, add, col }) {
  const { front: F, back: Bk, wingW, midW, wallH, base, w, zc, d } = CAFE, top = base + wallH, mid = F - 0.15; // 가운데 칸 정면 (날개보다 들어감)
  M.box(w + 0.3, base, d + 0.3, C.plinth, 0, base / 2, zc); // 기단
  // 양쪽 날개: 흰 벽 · 베이지 기둥 · 유리 블록 창 (3×3, 밤에 불) · 아래 벽판
  for (const sx of [-1, 1]) {
    const cx = sx * (midW + wingW) / 2;
    M.box(wingW, wallH, d, C.white, cx, base + wallH / 2, zc);
    M.box(wingW + 0.04, 0.45, d + 0.04, C.beige, cx, base + 0.225, zc); // 아래 벽판
    for (const ex of [-1, 1]) M.box(0.14, wallH, 0.14, C.beige, cx + ex * (wingW / 2 - 0.05), base + wallH / 2, F + 0.02); // 정면 모서리 기둥
    M.box(wingW + 0.1, 0.12, 0.14, C.beige, cx, top - 0.06, F + 0.03); // 위 테
    M.box(1.0, 0.86, 0.06, C.beige, cx, base + 1.08, F + 0.02); // 창틀
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M.pane(0.26, 0.22, 0.04, C.glassBlock, cx + (i - 1) * 0.3, base + 0.82 + j * 0.26, F + 0.05);
    M.box(1.08, 0.06, 0.16, C.beige, cx, base + 0.62, F + 0.08); // 창턱
    for (let j = 0; j < 2; j++) M.pane(0.5, 0.5, 0.04, C.glassBlock, sx * (w / 2 + 0.01), base + 1.05, zc + (j - 0.5) * 0.9, Math.PI / 2); // 옆 창
    hipRoof(M, wingW + 0.3, 0.75, d + 0.3, C.roof, cx, top, zc);
    M.box(wingW + 0.34, 0.08, d + 0.34, C.roofDk, cx, top + 0.02, zc); // 처마 테
    lantern(M, { x: cx - sx * (wingW / 2 - 0.05), y: base + 1.35, z: F + 0.2 }); // 창구 양옆 벽등 (밤에 불)
  }
  // 가운데 주문 창구: 베이지 벽 · 큰 창(밤에 불) · 창턱 선반 · 흰 줄무늬 차양 · 위에 '카페' 간판
  M.box(midW, wallH, d - 0.15, C.beige, 0, base + wallH / 2, zc - 0.075);
  M.box(midW - 0.1, 0.5, 0.05, C.beigeDk, 0, base + 0.3, mid + 0.01); // 아래 벽판
  M.box(1.18, 0.78, 0.06, C.white, 0, base + 1.12, mid + 0.02); // 창틀
  M.pane(1.04, 0.64, 0.04, C.window, 0, base + 1.12, mid + 0.05);
  M.box(1.3, 0.06, 0.34, C.white, 0, base + 0.74, mid + 0.17); // 창턱 선반 (주문 받는 곳)
  for (const ex of [-0.35, 0.35]) M.box(0.06, 0.2, 0.06, C.beigeDk, ex, base + 0.62, mid + 0.28); // 선반 받침
  M.cyl(0.05, 0.04, 0.08, '#ffffff', -0.3, base + 0.81, mid + 0.2, 10); M.cyl(0.05, 0.04, 0.08, '#ffffff', -0.16, base + 0.81, mid + 0.2, 10); // 컵 둘
  M.box(0.16, 0.12, 0.12, '#55504a', 0.32, base + 0.83, mid + 0.18); // 계산대 단말기
  awning(M, add, { x: 0, top: top - 0.05, zWall: mid + 0.03, w: midW + 0.1, depth: 0.62, colors: ['#ffffff', '#e2dacb'] });
  hipRoof(M, midW + 0.4, 1.05, d + 0.1, C.roof, 0, top, zc - 0.2);
  M.box(midW + 0.2, 0.08, 0.2, C.roofDk, 0, top + 0.02, mid + 0.05);
  archSign(add, '카페', { w: 0.95, h: 0.46, x: 0, y: top + 0.08, z: mid + 0.22, bg: '#fbf8f1', fg: '#4a4f58', rim: '#8a8f96' });
  col(-w / 2 - 0.15, w / 2 + 0.15, Bk - 0.15, F + 0.12);
}

// ---------- 테라스 ----------
// 흰 돌바닥: 줄눈 판 위에 0.5칸 칸마다 가로 두 장 · 세로 두 장을 번갈아 (바구니 짜임) · 돌마다 색을 살짝 다르게
function stoneFloor({ M }) {
  const { x: TX, back, front, path } = TERRACE, bx = CAFE.w / 2 + 0.15, bz = CAFE.front + 0.15, cell = 0.5;
  const inHouse = (x, z) => Math.abs(x) < bx && z < bz;
  // 줄눈 판: 왼쪽 · 오른쪽 (가운데 디딤돌 길은 잔디) + 건물 옆 뒤쪽
  for (const sx of [-1, 1]) {
    M.box(TX - path, 0.03, front - bz, '#cfc8bb', sx * (TX + path) / 2, 0.015, (front + bz) / 2);
    M.box(TX - bx, 0.03, bz - back, '#cfc8bb', sx * (TX + bx) / 2, 0.015, (bz + back) / 2);
  }
  for (let z = back; z < front - 1e-6; z += cell) for (let x = -TX; x < TX - 1e-6; x += cell) {
    const cx = x + cell / 2, cz = z + cell / 2;
    if (inHouse(cx, cz) || (Math.abs(cx) < path && cz > bz - 0.3)) continue;
    const i = Math.round(x / cell), j = Math.round(z / cell), vert = (i + j) % 2;
    for (const k of [-1, 1]) {
      const col = STONE[Math.floor(hash(cx * 3 + k, cz * 5) * STONE.length)], h = 0.02 + hash(cz, cx + k) * 0.012;
      if (vert) M.box(cell / 2 - 0.04, h, cell - 0.04, col, cx + k * cell / 4, 0.03 + h / 2, cz);
      else M.box(cell - 0.04, h, cell / 2 - 0.04, col, cx, 0.03 + h / 2, cz + k * cell / 4);
    }
  }
}

// 디딤돌 길: 입구(부지 앞 잔디)에서 주문 창구까지 · 돌 사이로 잔디가 보임 · 막힘 없이 걸어 들어감
function steppingStones({ M }) {
  const { stoneEnd } = TERRACE, D = 0.36, PITCH = 0.52;
  for (let z = stoneEnd, i = 0; z > CAFE.front + 0.25; z -= PITCH, i++) {
    const jx = (hash(i, 7) - 0.5) * 0.08, ry = (hash(7, i) - 0.5) * 0.06;
    M.box(1.0, 0.05, D, STONE[i % 2 ? 0 : 2], jx, 0.03, z - D / 2, ry);
    M.box(1.04, 0.02, D + 0.04, '#d6d0c4', jx, 0.012, z - D / 2, ry); // 돌 테두리 그림자
  }
}

// 흰 격자 울타리 (a → b 직선 · 기둥 간격 ~0.8 · 위아래 가로대 · 칸마다 X 살) + 충돌체
function latticeFence({ M, col }, ax, az, bx, bz) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 0.8)), ry = Math.atan2(-(bz - az), bx - ax), H = 0.62, W = '#fbfaf6';
  const at = (u) => [ax + (bx - ax) * u, az + (bz - az) * u];
  for (let i = 0; i <= n; i++) { const [x, z] = at(i / n); M.box(0.08, H + 0.08, 0.08, W, x, (H + 0.08) / 2, z); M.box(0.11, 0.04, 0.11, W, x, H + 0.1, z); }
  const [cx, cz] = at(0.5);
  for (const y of [0.12, H]) M.box(L, 0.05, 0.05, W, cx, y, cz, ry);
  const seg = L / n, diag = Math.hypot(seg, H - 0.14), a = Math.atan2(H - 0.14, seg);
  for (let i = 0; i < n; i++) { const [x, z] = at((i + 0.5) / n); for (const s of [-1, 1]) M.box(diag, 0.025, 0.025, W, x, (0.12 + H) / 2, z, ry, 0, s * a); }
  col(Math.min(ax, bx) - 0.08, Math.max(ax, bx) + 0.08, Math.min(az, bz) - 0.08, Math.max(az, bz) + 0.08);
}

// 담쟁이가 자란 흰 화분 상자 (길이 w · 방향: 앞면이 +z 면 ry 0, 옆이면 ±π/2)
function ivyPlanter({ M, col }, x, z, w, alongX = true) {
  const [bw, bd] = alongX ? [w, 0.38] : [0.38, w];
  M.box(bw, 0.4, bd, '#f4f1ea', x, 0.2, z); M.box(bw + 0.05, 0.05, bd + 0.05, '#e4ded2', x, 0.41, z);
  const n = Math.max(3, Math.round(w / 0.22));
  for (let i = 0; i < n; i++) {
    const u = -w / 2 + (i + 0.5) * (w / n), [px, pz] = alongX ? [x + u, z] : [x, z + u];
    M.sphere(0.13, i % 3 ? '#6fb04f' : '#5a9e48', px, 0.46, pz, 1, 0.75, 1);
  }
  // 앞면(바깥)으로 늘어진 담쟁이 (shopFront vines)
  if (alongX) vines(M, { x0: x - w / 2 + 0.06, x1: x + w / 2 - 0.06, y: 0.42, z: z + bd / 2 + 0.03, drop: 0.22 });
  else for (let u = -w / 2 + 0.1; u <= w / 2 - 0.1; u += 0.22) { const len = 0.1 + Math.abs(Math.sin(u * 4.1)) * 0.22; for (let t = 0; t <= len; t += 0.1) M.sphere(0.065, t % 0.2 < 0.1 ? '#5a9e48' : '#6fb04f', x + Math.sign(x) * (bd / 2 + 0.03), 0.42 - t, z + u, 0.6, 0.8, 1); }
  col(x - bw / 2, x + bw / 2, z - bd / 2, z + bd / 2);
}

// 땅에 놓는 작은 랜턴 (유리 M.pane → 밤에 불)
function groundLantern(M, x, z) {
  M.box(0.2, 0.05, 0.2, IRON, x, 0.025, z);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box(0.025, 0.24, 0.025, IRON, x + dx * 0.075, 0.17, z + dz * 0.075);
  M.pane(0.13, 0.2, 0.13, '#fff1c8', x, 0.17, z);
  hipRoof(M, 0.24, 0.1, 0.24, IRON, x, 0.3, z); M.sphere(0.025, IRON, x, 0.42, z);
}

// 입구: 디딤돌 길 양옆 나무 기둥 둘 + 기둥 사이 · 기둥에서 건물 처마로 걸친 전구 줄 + 기둥 밑 랜턴 + 양옆 둥근 덤불
const POST = { x: 0.85, z: 2.75, h: 2.3 };
function entrance({ M, add, colC, world, l }) {
  const { x: px, z: pz, h } = POST;
  for (const sx of [-1, 1]) {
    M.box(0.14, h, 0.14, WOOD_DK, sx * px, h / 2, pz);
    M.box(0.2, 0.06, 0.2, WOOD, sx * px, h + 0.03, pz);
    for (let i = 0; i < 3; i++) M.cyl(0.07, 0.07, 0.16, WOOD, sx * px + Math.cos(i * 2.1) * 0.14, 0.08, pz + Math.sin(i * 2.1) * 0.14, 8); // 기둥 밑 통나무
    colC(sx * px, pz, 0.12);
    groundLantern(M, sx * (px - 0.05), pz + 0.42);
  }
  // 전구 줄: 처진 전선 (관) + 전구 (낮엔 흐린 유리, 밤엔 켜짐 · world.marketBulbMats)
  const bulbMat = basic({ color: '#766d58' }); (world.marketBulbMats ||= []).push(bulbMat);
  const eaveY = CAFE.base + CAFE.wallH + 0.05, eaveZ = CAFE.front + 0.12, wx = CAFE.w / 2 - 0.1;
  // [끝 a, 끝 b, 처짐, 밤 빛 자리(줄 위 비율)] · 빛 고임은 하나가 반경 1.2칸 넘게 더해지므로 줄마다 한두 곳만 (입구 바닥이 하얗게 뜨지 않게)
  const spans = [[[-px, h - 0.08, pz], [px, h - 0.08, pz], 0.3, [0.5]], [[-px, h - 0.1, pz], [-wx, eaveY, eaveZ], 0.32, [0.35, 0.75]], [[px, h - 0.1, pz], [wx, eaveY, eaveZ], 0.32, [0.35, 0.75]]];
  const wires = [], points = [], glows = [];
  for (const [a, b, sag, at] of spans) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), mid = A.clone().add(B).multiplyScalar(0.5); mid.y -= sag;
    const curve = new THREE.CatmullRomCurve3([A, mid, B]), n = Math.max(4, Math.round(A.distanceTo(B) / 0.3));
    wires.push(new THREE.TubeGeometry(curve, 16, 0.012, 3, false));
    for (let k = 1; k < n; k++) points.push(curve.getPoint(k / n));
    for (const u of at) glows.push(curve.getPoint(u));
  }
  add(new THREE.Mesh(mergeGeometries(wires), basic({ color: '#4a3a2c' }))); wires.forEach((g) => g.dispose());
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 7, 5), bulbMat, points.length), m4 = new THREE.Matrix4();
  points.forEach((p, i) => { m4.makeTranslation(p.x, p.y - 0.05, p.z); bulbs.setMatrixAt(i, m4); }); bulbs.instanceMatrix.needsUpdate = true; add(bulbs);
  const gy = (x, z) => world.groundY?.(x, z) || 0;
  for (const p of glows) { const x = l.x + p.x, z = l.z + p.z; world.glowSpots.push([x, p.y - 0.05 + gy(x, z), z, 0.42, '#ffd36a', [x, z]]); }
  for (const sx of [-1, 1]) { const x = l.x + sx * (px - 0.05), z = l.z + pz + 0.42; world.glowSpots.push([x, 0.2 + gy(x, z), z, 0.3, '#ffc46a', [x, z]]); }
  // 주문 창구 불빛 (양옆 벽등은 창구 빛에 묻힘 · 유리는 밤에 저절로 켜짐)
  const wxz = [l.x, l.z + CAFE.front + 0.1]; world.glowSpots.push([wxz[0], CAFE.base + 1.12 + gy(...wxz), wxz[1] + 0.1, 0.45, '#ffd08a', wxz]);
  // 길 양옆 둥근 덤불 (city.js 잎 덤불 · 대칭)
  const bush = new THREE.Mesh(mergeGeometries([0, 1].map((k) => leafBushGeometry(11).clone().translate((k ? 1 : -1) * 1.38, 0, TERRACE.front + 0.32))), vcMat());
  add(bush);
  for (const sx of [-1, 1]) colC(sx * 1.38, TERRACE.front + 0.32, 0.36);
}

// 테두리: 앞 · 양옆 흰 격자 울타리 (입구는 열어 둠) + 바깥에 담쟁이 화분 상자
function border(ctx) {
  const { x: TX, back, front, gate } = TERRACE;
  latticeFence(ctx, -TX, front, -gate, front); latticeFence(ctx, gate, front, TX, front);
  for (const sx of [-1, 1]) {
    latticeFence(ctx, sx * TX, back, sx * TX, front);
    ivyPlanter(ctx, sx * 3.15, front + 0.26, 2.7); // 앞 (덤불 바깥쪽)
    ivyPlanter(ctx, sx * (TX + 0.26), 1.15, 2.6, false); // 옆
  }
}

// 카페 의자 (나무 앉는 판 · 철 다리 · 등받이) · face: 앉은 사람이 보는 쪽 (테이블 쪽)
function chair(M, x, z, face) {
  const c = Math.cos(face), s = Math.sin(face), at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  M.box(0.4, 0.05, 0.4, WOOD, x, SEAT_H - 0.025, z, face);
  for (const [lx, lz] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]]) { const [a, b] = at(lx, lz); M.box(0.035, SEAT_H - 0.05, 0.035, IRON, a, (SEAT_H - 0.05) / 2, b, face); }
  for (const lx of [-0.16, 0.16]) { const [a, b] = at(lx, -0.18); M.box(0.035, 0.42, 0.035, IRON, a, SEAT_H + 0.2, b, face); }
  const [bx, bz] = at(0, -0.19); M.box(0.38, 0.13, 0.04, WOOD, bx, SEAT_H + 0.3, bz, face, -0.1);
}

// 테이블 위 소품
const cup = (M, x, z, y, c = '#ffffff') => { M.cyl(0.075, 0.075, 0.012, '#ffffff', x, y + 0.006, z, 12); M.cyl(0.045, 0.035, 0.07, c, x, y + 0.045, z, 10); M.cyl(0.036, 0.036, 0.004, '#6b4a33', x, y + 0.081, z, 10); };
const muffin = (M, x, z, y) => { M.cyl(0.05, 0.04, 0.05, '#c98a50', x, y + 0.025, z, 8); M.sphere(0.055, '#8a5a32', x, y + 0.06, z, 1, 0.7, 1); };
const drink = (M, x, z, y, c) => { M.cyl(0.04, 0.034, 0.16, '#e9f3f5', x, y + 0.08, z, 8); M.cyl(0.035, 0.03, 0.11, c, x, y + 0.06, z, 8); M.box(0.01, 0.12, 0.01, '#ff8fa3', x + 0.015, y + 0.18, z, 0, 0, 0.2); };
function tableProps(M, kind, x, z, y) {
  if (kind === 'muffins') { cup(M, x - 0.18, z - 0.1, y); cup(M, x + 0.18, z + 0.1, y); M.cyl(0.13, 0.13, 0.015, '#ffffff', x, y + 0.008, z - 0.05, 14); muffin(M, x - 0.04, z - 0.05, y + 0.015); muffin(M, x + 0.05, z - 0.02, y + 0.015); }
  if (kind === 'drinks') { drink(M, x - 0.16, z, y, '#c78b5a'); drink(M, x + 0.16, z + 0.05, y, '#f2c7d3'); }
  if (kind === 'tea') { M.sphere(0.09, '#ffffff', x, y + 0.08, z, 1, 0.85, 1); M.box(0.1, 0.02, 0.02, '#ffffff', x + 0.11, y + 0.1, z, 0, 0, 0.5); M.sphere(0.02, '#e8b4c0', x, y + 0.16, z); cup(M, x - 0.2, z + 0.08, y, '#fdf0f3'); cup(M, x + 0.22, z - 0.06, y, '#fdf0f3'); }
  if (kind === 'coffee') { cup(M, x + 0.16, z, y); muffin(M, x - 0.08, z + 0.08, y); }
}

// 테이블 3~5개 · 의자 (가까이 가서 E → 앉기: props.benchSpot · engine.sitOnBench) · 손님 자리는 앉기 빼고 NPC
function tablesAndChairs({ M, colC, col, world, l }, taken) {
  for (const [x, z, shape, props] of TABLES) {
    const y = 0.72;
    if (shape === 'round') {
      M.cyl(0.42, 0.42, 0.045, WOOD, x, y - 0.022, z, 18); M.cyl(0.43, 0.43, 0.015, WOOD_DK, x, y - 0.05, z, 18);
      M.cyl(0.035, 0.045, y - 0.05, IRON, x, (y - 0.05) / 2, z, 8); M.cyl(0.2, 0.22, 0.03, IRON, x, 0.015, z, 12);
      colC(x, z, 0.44);
    } else {
      M.box(0.78, 0.045, 0.78, WOOD, x, y - 0.022, z);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box(0.04, y - 0.045, 0.04, IRON, x + dx * 0.33, (y - 0.045) / 2, z + dz * 0.33);
      col(x - 0.4, x + 0.4, z - 0.4, z + 0.4);
    }
    tableProps(M, props, x, z, y);
    for (const sx of [-1, 1]) {
      const cx = x + sx * CHAIR_DX, face = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      chair(M, cx, z, face);
      if (!taken.some(([tx, tz]) => Math.hypot(tx - cx, tz - z) < 0.1)) world.interactables.push(benchSpot(l.x + cx, l.z + z, face, SEAT_H, [0], { label: '의자에 앉기', table: [l.x + x, l.z + z] }));
    }
  }
}

// 안쪽 소품: 건물 왼쪽 흰 카운터 + 커피 머신 · 찻잔 진열장 · 오른쪽 화분 나무 · 입구 옆 메뉴 입간판
function backCorner({ M, add, col, colC }) {
  const z0 = CAFE.back + 0.55;
  // 카운터 (흰 판 · 나무 상판) + 커피 머신 (은색 몸통 · 검은 손잡이 · 컵) + 그라인더
  const cx = -3.3, cw = 1.3, cd = 0.55, ch = 0.84, cz = z0 + 0.1;
  M.box(cw, ch, cd, '#f6f2ea', cx, ch / 2, cz); M.box(cw + 0.06, 0.04, cd + 0.06, WOOD, cx, ch + 0.02, cz);
  for (let i = 0; i < 3; i++) M.box(0.36, 0.5, 0.02, '#ebe6dc', cx - 0.42 + i * 0.42, 0.36, cz + cd / 2 + 0.005); // 앞 판
  const my = ch + 0.04;
  M.box(0.38, 0.34, 0.3, '#c9ccd1', cx - 0.25, my + 0.17, cz - 0.04); M.box(0.4, 0.04, 0.32, '#3b3632', cx - 0.25, my + 0.36, cz - 0.04);
  M.box(0.22, 0.04, 0.1, '#3b3632', cx - 0.25, my + 0.2, cz + 0.13); M.box(0.04, 0.03, 0.14, '#3b3632', cx - 0.18, my + 0.17, cz + 0.2);
  M.cyl(0.04, 0.035, 0.06, '#ffffff', cx - 0.25, my + 0.03, cz + 0.12, 10);
  M.cyl(0.06, 0.07, 0.24, '#3b3632', cx + 0.28, my + 0.12, cz - 0.05, 10); M.cyl(0.07, 0.04, 0.12, '#e6e8ea', cx + 0.28, my + 0.3, cz - 0.05, 10);
  for (let i = 0; i < 3; i++) M.cyl(0.04, 0.035, 0.06, '#f4e9e2', cx + 0.02 + i * 0.09, my + 0.03, cz + 0.16, 10);
  col(cx - cw / 2, cx + cw / 2, cz - cd / 2, cz + cd / 2);
  // 찻잔 진열장 (흰 찬장: 아래 문 · 위 선반 셋에 찻잔 · 접시)
  const hx = -4.33, hz = CAFE.back + 0.35, hw = 0.6, hd = 0.36, hh = 1.45;
  M.box(hw, 0.6, hd, '#f6f2ea', hx, 0.3, hz); M.box(hw + 0.04, 0.04, hd + 0.04, WOOD, hx, 0.62, hz);
  for (const s of [-1, 1]) M.box(0.03, 0.5, 0.02, '#d9d2c4', hx + s * 0.02, 0.32, hz + hd / 2 + 0.005);
  M.box(hw, hh - 0.62, 0.06, '#f6f2ea', hx, (hh + 0.62) / 2, hz - hd / 2 + 0.03); // 뒤판
  for (const s of [-1, 1]) M.box(0.05, hh - 0.62, hd * 0.7, '#f6f2ea', hx + s * (hw / 2 - 0.025), (hh + 0.62) / 2, hz - hd * 0.15);
  M.box(hw + 0.06, 0.06, hd * 0.8, '#f6f2ea', hx, hh, hz - hd * 0.1);
  for (const [k, y] of [0.9, 1.18].entries()) {
    M.box(hw - 0.08, 0.03, hd * 0.6, WOOD, hx, y - 0.02, hz - hd * 0.15);
    for (let i = 0; i < 3; i++) {
      const c = i === 1 ? '#e8b4c0' : '#ffffff', x = hx - 0.17 + i * 0.17;
      if (k) for (let p = 0; p < 3; p++) M.cyl(0.07, 0.065, 0.012, c, x, y + 0.006 + p * 0.014, hz - 0.1, 12); // 접시 더미
      else M.cyl(0.04, 0.035, 0.06, c, x, y + 0.03, hz - 0.08, 10); // 찻잔
    }
  }
  col(hx - hw / 2, hx + hw / 2, hz - hd / 2, hz + hd / 2);
  // 화분에 심은 작은 나무 (흰 화분 · 하얀 줄기 · 연두 잎 덩어리)
  const tx = 3.6, tz = CAFE.back + 0.75;
  M.cyl(0.28, 0.22, 0.42, '#f4f1ea', tx, 0.21, tz, 12); M.cyl(0.26, 0.26, 0.02, '#6b4a33', tx, 0.41, tz, 12);
  M.cyl(0.035, 0.05, 1.1, '#e9e4da', tx, 0.95, tz, 6); M.box(0.03, 0.4, 0.03, '#e9e4da', tx + 0.1, 1.15, tz, 0, 0, -0.5);
  for (const [dx, dy, dz, r] of [[0, 1.65, 0, 0.36], [0.24, 1.45, 0.08, 0.26], [-0.2, 1.5, -0.06, 0.27], [0.06, 1.4, -0.2, 0.22], [-0.05, 1.9, 0.05, 0.22]]) M.sphere(r, r > 0.3 ? '#8cc65a' : '#7ab84c', tx + dx, dy, tz + dz, 1, 0.85, 1);
  colC(tx, tz, 0.32);
  // 메뉴 입간판 (shopFront 칠판 입간판) · 입구 안쪽 왼쪽
  easel(M, add, { x: -1.35, z: 2.3, text: '오늘의\n커피' });
  colC(-1.35, 2.3, 0.28);
}

// 손님 한 명: 오른쪽 앞 둥근 테이블 동쪽 의자에 앉아 있음 (Villager · dance 갈고리로 앉은 자세 = 플레이어 벤치 앉기와 같은 Avatar.seatPose)
const GUEST = { table: 3, side: 1, look: npcLook({ shirt: '#9fc9a8', pants: '#5b4a3a', hair: '#4a3020', skin: '#f6cba6' }) };
function seatedGuest({ world, l }) {
  const [tx, tz] = TABLES[GUEST.table], x = tx + GUEST.side * CHAIR_DX, z = tz, face = GUEST.side > 0 ? -Math.PI / 2 : Math.PI / 2;
  const v = new Villager(world, { name: '손님', look: GUEST.look }, l.x + x, l.z + z, face, {
    dance: (av, dt, t, me) => {
      av.animate(dt, t, { yaw: me.face, fidget: false });
      const w = av.seatPose(dt, true);
      av.root.position.y = me.y + (SEAT_H + 0.03 - me.hip) * w; // 엉덩이가 의자 판 위 (engine 벤치 앉기와 같은 식)
      if (av.joints?.armR) av.joints.armR.rotation.x += (-0.9 - Math.max(0, Math.sin(t * 0.5)) * 0.6 - av.joints.armR.rotation.x) * w; // 가끔 잔을 듦
    },
  });
  v.hip = v.av.hipHeight();
  world.villagers.push(v);
  return [x, z];
}

export function buildNamsanCafe(ctx) {
  const { sign, world, l } = ctx;
  // 입구 앞 잔디 띠 (부지 남쪽 끝 ~ 차도): 흩어 심는 나무 · 길가 벤치 · 덤불을 비워 테라스 입구가 보이게
  for (let x = -5; x <= 5; x += 1.25) { const c = { x: l.x + x, z: l.z + 4.0, r: 1.0 }; (world.viewClear ||= []).push(c); (world.propClear ||= []).push(c); }
  plantForest(ctx);
  buildCafeHouse(ctx);
  stoneFloor(ctx);
  steppingStones(ctx);
  entrance(ctx);
  border(ctx);
  tablesAndChairs(ctx, [seatedGuest(ctx)]);
  backCorner(ctx);
  sign('남산 카페', '남산 카페 (용산구)', ['남산 아래 소나무 숲속의 작은 카페예요.\n테라스에 앉아 쉬어 가요.'], 0, 3.4);
}
