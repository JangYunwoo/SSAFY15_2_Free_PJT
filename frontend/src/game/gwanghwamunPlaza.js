// 광화문광장 (경복궁 정문 앞 · 큰길과 청계천 사이 부지 14×17칸 · 바닥은 잔디 칸 · 모델은 칸 단위 그대로 · 가운데 x = 광화문 홍예 가운데)
//  북 → 남: 둥근 나무 줄 + 양 끝 침엽수 (가운데 북쪽 입구 길 2.4칸) → 네모난 덤불 담장 (북쪽 · 양옆)
//   → 담장 안 양옆 잔디 위 튤립 꽃밭 · 가운데 붉은 벽돌 마당: 물이 솟는 돌 원형 분수 · 분수 양옆 마주 보는 벤치 (E로 앉기) · 가로등 넷
//   → 입구마다 꽃 핀 둥근 덤불 한 쌍 → 남쪽 낮은 덤불 담장 (가운데 3.6칸 길) → 부지 밖 남쪽 청계천 물길 (seoulMap STREAMS · 3칸 · 동쪽으로 곧게) 위 넓은 돌다리
//   → 남쪽 둑 벽돌 산책 띠 (청계광장 동쪽 끝까지) · 가로등 넷 · 배너 둘 · 철길 쪽 낮은 생울타리 줄 (다리 · 보행교 앞은 틈)
//  크기 기준: 사람 키 1.35 · 폭 0.79 · 눈높이 0.92 (EYE_HEIGHT 1.155 × PERSON 0.8) — 덤불 담장은 눈높이 아래 0.8 (넘어다 보임) · 카메라 쪽 남쪽 담장은 0.5
import * as THREE from 'three';
import { basic, toonMat, rbox } from './toon.js';
import { vcMat, treeGeometry } from './city.js';
import { brickPaveTexture, signTexture } from './textures.js';
import { benchGeo, benchSpot } from './props.js';
import { flowerGeometries } from './nature.js';

const STONE = '#cfc6b6', STONE_DK = '#a9a091', WATER = '#7fcbec', HEDGE = '#3f8a3a', HEDGE_LT = '#5fae4c', HEDGE_TOP = '#6dbb52';
const TULIPS = ['#e8413a', '#ffd23f', '#ffffff', '#ff8fb8', '#ff9a3c']; // 빨강 · 노랑 · 흰 · 분홍 · 주황 (레퍼런스 꽃밭)
// 자리 (부지 가운데 기준 · hd = 부지 반깊이 · 남쪽 끝 hd 바로 밖이 청계천 물길 3칸)
export const plazaLayout = (hd) => {
  const N = -hd, fz = -1;
  return {
    wallH: 0.8, frontH: 0.5,                              // 덤불 담장 높이 (북쪽 · 양옆 / 카메라 쪽 남쪽)
    northWall: { z0: N + 1.4, z1: N + 1.9 },              // 북쪽 담장 (가운데 북쪽 입구 틈)
    sideX: [6.45, 6.95],                                  // 양옆 담장 (가운데에서 거리)
    northGate: 1.2,                                       // 북쪽 입구 반폭 (경복궁 쪽 · 2.4칸)
    path: 1.8,                                            // 남쪽 입구 반폭 · 돌다리 반폭 (3.6칸)
    yard: { hx: 3.7, z0: N + 1.9, z1: hd },               // 벽돌 마당 (반폭 · 북쪽 담장 밑 ~ 남쪽 끝)
    bed: { x0: 3.9, x1: 6.3, z0: N + 2.2, z1: hd - 0.9 }, // 튤립 꽃밭 (양옆 대칭 · x 는 가운데에서 거리)
    fountain: [0, fz], fountainR: 1.4,
    bench: { x: 3.2, z: fz },
    lamps: [[-2.0, fz - 2.4], [2.0, fz - 2.4], [-2.6, fz + 2.6], [2.6, fz + 2.6]], // 분수 뒤 둘 · 앞 둘 (레퍼런스처럼 분수에 가깝게)
    bushes: [[-1.8, N + 2.4], [1.8, N + 2.4], [-2.6, hd - 1.0], [2.6, hd - 1.0]],  // 꽃 핀 둥근 덤불 (입구 양옆 · 길 밖)
    trees: [[-3.7, N + 0.7], [-2.2, N + 0.7], [2.2, N + 0.7], [3.7, N + 0.7]],      // 둥근 나무 줄 (북쪽 끝 · 침엽수와 안 겹침)
    pines: [[-6.2, N + 0.6], [6.2, N + 0.6]],
    bridge: { hw: 1.8, z0: hd - 0.2, z1: hd + 3.2 },
    bank: { z0: hd + 3, z1: hd + 4, east: 16 },
    bankHedge: { z0: hd + 4, z1: hd + 4.4, gaps: [[-1.8, 1.8], [10.6, 12.4]] },
    bankLamps: [[-5.4, hd + 3.5], [-3.6, hd + 3.5], [3.6, hd + 3.5], [5.4, hd + 3.5]],
  };
};

// 네모난 덤불 담장 (레퍼런스처럼 위가 평평하게 다듬은 생울타리): 짙은 몸통 + 밝은 윗면 + 옆면 잎 뭉치
function hedgeWall(M, col, x0, x1, z0, z1, h) {
  const w = x1 - x0, d = z1 - z0, along = w > d, len = along ? w : d, n = Math.max(1, Math.round(len / 0.45));
  M.box(w, h - 0.06, d, HEDGE, (x0 + x1) / 2, (h - 0.06) / 2, (z0 + z1) / 2);
  M.box(w + 0.04, 0.08, d + 0.04, HEDGE_TOP, (x0 + x1) / 2, h - 0.04, (z0 + z1) / 2);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = along ? x0 + w * t : (x0 + x1) / 2, z = along ? (z0 + z1) / 2 : z0 + d * t;
    for (const s of [-1, 1]) M.sphere(0.2, i % 2 ? HEDGE_LT : HEDGE, along ? x : x + s * w / 2, h * 0.55, along ? z + s * d / 2 : z, along ? 1.1 : 0.35, h * 1.4, along ? 0.35 : 1.1);
  }
  col(x0, x1, z0, z1);
}
// 꽃 핀 둥근 덤불 (지름 약 0.9): 잎 공 + 분홍 꽃송이
function flowerBush(M, colC, x, z) {
  M.sphere(0.45, HEDGE, x, 0.42, z, 1, 0.92, 1);
  for (const [dx, dz, k] of [[-0.2, 0.08, 0.62], [0.18, -0.12, 0.6], [0.04, 0.22, 0.55]]) M.sphere(0.45 * k, HEDGE_LT, x + dx, 0.55, z + dz);
  for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.32 + (i % 3) * 0.05, y = 0.35 + (i % 4) * 0.12; M.sphere(0.07, i % 3 ? '#ff9ec4' : '#ffd1e3', x + Math.cos(a) * r, y + 0.2, z + Math.sin(a) * r); }
  colC(x, z, 0.45);
}
// 낮은 생울타리 (폭 0.4 · 높이 0.5): 둑 띠 · 철길 쪽
function lowHedge(M, col, x0, x1, z0, z1) {
  const w = x1 - x0, d = z1 - z0;
  M.box(w, 0.42, d, HEDGE, (x0 + x1) / 2, 0.21, (z0 + z1) / 2);
  const along = w > d, n = Math.max(1, Math.round((along ? w : d) / 0.4));
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; M.sphere(0.22, i % 2 ? HEDGE_LT : HEDGE, along ? x0 + w * t : (x0 + x1) / 2, 0.42, along ? (z0 + z1) / 2 : z0 + d * t, along ? 1.1 : 0.9, 0.5, along ? 0.9 : 1.1); }
  col(x0, x1, z0, z1);
}
// 벽돌 바닥 판 (x0~x1 · z0~z1 · 한 장 = 1칸)
//  칸마다 꼭짓점 (먼 곳이 가라앉는 휘는 지평선 셰이더를 땅과 같이 따라가게 · 큰 판 하나면 가운데가 땅 밑으로 묻힘)
function brickFloor(add, x0, x1, z0, z1) {
  const tex = brickPaveTexture(); tex.repeat.set(x1 - x0, z1 - z0);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil(x1 - x0), Math.ceil(z1 - z0)), toonMat({ map: tex }));
  m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0.03, (z0 + z1) / 2); m.receiveShadow = true; add(m);
}
// 튤립 꽃밭: 꽃송이 · 줄기 인스턴싱 (꽃 색은 몇 송이씩 무리로 · 레퍼런스처럼 색 덩어리) · 반환: 송이 수
function tulipBed(add, x0, x1, z0, z1, seed) {
  const { tulip, stem } = flowerGeometries(), K = 1.6, STEP = 0.34;
  const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453; return v - Math.floor(v); };
  const cols = Math.floor((x1 - x0) / STEP), rows = Math.floor((z1 - z0) / STEP), n = cols * rows;
  const heads = new THREE.InstancedMesh(tulip, toonMat({ vertexColors: true }), n), stems = new THREE.InstancedMesh(stem, vcMat(), n);
  const o = new THREE.Object3D(), c = new THREE.Color();
  let k = 0;
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++, k++) {
    const j = Math.sin((r * 12.9898 + q * 78.233 + seed) * 43758.5453) % 1, jit = (j < 0 ? j + 1 : j) - 0.5;
    o.position.set(x0 + (q + 0.5) * STEP + jit * 0.08, 0, z0 + (r + 0.5) * STEP - jit * 0.06);
    o.rotation.set(jit * 0.25, jit * 6, -jit * 0.2); o.scale.setScalar(K * (0.92 + Math.abs(jit) * 0.25)); o.updateMatrix();
    heads.setMatrixAt(k, o.matrix); stems.setMatrixAt(k, o.matrix);
    // 색: 2×3 송이 무리마다 무작위 (바둑판처럼 보이지 않게) · 가끔 한 송이씩 다른 색이 섞임
    const pick = hash(Math.floor(q / 2), Math.floor(r / 3)), odd = hash(q, r) < 0.12;
    heads.setColorAt(k, c.set(TULIPS[Math.floor((odd ? hash(r, q) : pick) * TULIPS.length)]));
  }
  heads.castShadow = stems.castShadow = false; heads.receiveShadow = stems.receiveShadow = true;
  add(stems); add(heads);
  return n;
}
// 분수 물: 가운데 솟는 물기둥 · 위 그릇에서 넘치는 물줄기 · 수반 둘레에서 안쪽으로 뿜는 물줄기 여덟 · 물결 (멀면 안 움직임)
function fountainWater(world, l, add, fx, fz, R) {
  const spray = basic({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false }); spray.defines = { NO_GRADE: '' };
  const pool = basic({ color: '#bfe8ff', transparent: true, opacity: 0.55, depthWrite: false }); pool.defines = { NO_GRADE: '' };
  const g = new THREE.Group(); g.position.set(fx, 0, fz); add(g);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 1, 10, 1, true).translate(0, 0.5, 0), spray); column.position.y = 1.3; g.add(column);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), spray); g.add(crown);
  const veil = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.55, 20, 1, true), pool); veil.position.y = 0.66; g.add(veil); // 위 그릇에서 아래 수반으로 넘치는 물 커튼
  const arc = new THREE.TorusGeometry(0.4, 0.035, 5, 10, Math.PI);
  const jets = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, j = new THREE.Mesh(arc, spray);
    j.position.set(Math.cos(a) * (R - 0.55), 0.36, Math.sin(a) * (R - 0.55)); j.rotation.set(0, -a, 0); g.add(j); jets.push(j); // 테두리 안쪽에서 가운데로 휘는 물줄기
  }
  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.82, 32).rotateX(-Math.PI / 2), pool); ripple.position.y = 0.35; g.add(ripple);
  const [wx, wz] = [l.x + fx, l.z + fz];
  (world.landmarkTicks ||= []).push((dt, t, player) => {
    if (player && Math.hypot(player.x - wx, player.z - wz) > 50) return;
    const h = 0.55 + 0.15 * Math.sin(t * 2.1) + 0.05 * Math.sin(t * 7.7);
    column.scale.set(1, h, 1); crown.position.y = 1.3 + h; crown.scale.setScalar(0.85 + 0.25 * Math.sin(t * 3.3));
    for (const [i, j] of jets.entries()) j.scale.setScalar(0.85 + 0.15 * Math.sin(t * 3 + i * 0.8));
    const u = (t * 0.6) % 1; ripple.scale.setScalar(0.7 + u * 0.9); pool.opacity = 0.55; ripple.material.opacity = 0.55 * (1 - u);
  });
  void WATER;
}

export function buildGwanghwamunPlaza(ctx) {
  const { M, col, colC, sign, add, world, l } = ctx;
  const { hw, hd } = l, P = plazaLayout(hd), { bank, yard } = P, N = -hd;
  // 바닥: 부지는 잔디 칸 그대로 · 가운데 벽돌 마당 · 북쪽 입구 길 · 남쪽 둑 산책 띠
  brickFloor(add, -yard.hx, yard.hx, yard.z0, yard.z1);
  brickFloor(add, -P.northGate, P.northGate, N, yard.z0);
  brickFloor(add, -hw, bank.east, bank.z0, bank.z1);

  // 북쪽 끝: 둥근 나무 줄 · 양 끝 침엽수 (섬 나무 treeList 가 아니라 광장 모델: 시작 지점 둘레 10칸 · 차도 옆은 섬 나무를 치움)
  for (const [x, z, kind, s] of [...P.trees.map(([x, z]) => [x, z, 'round', 0.42]), ...P.pines.map(([x, z]) => [x, z, 'pine', 0.45])]) {
    const t = new THREE.Mesh(treeGeometry(kind), vcMat()); t.scale.setScalar(s); t.position.set(x, 0, z); t.rotation.y = x; t.castShadow = true; add(t);
    colC(x, z, 0.3);
  }

  // 덤불 담장: 북쪽 (가운데 입구) · 양옆 (북쪽 담장부터 남쪽 끝까지) · 남쪽 (카메라 쪽이라 낮게 · 가운데 길)
  const { northWall: NW, sideX: [sx0, sx1] } = P;
  for (const s of [-1, 1]) {
    hedgeWall(M, col, Math.min(s * P.northGate, s * sx1), Math.max(s * P.northGate, s * sx1), NW.z0, NW.z1, P.wallH);
    hedgeWall(M, col, Math.min(s * sx0, s * sx1), Math.max(s * sx0, s * sx1), NW.z1, hd - 0.1, P.wallH);
    hedgeWall(M, col, Math.min(s * P.path, s * sx0), Math.max(s * P.path, s * sx0), hd - 0.55, hd - 0.1, P.frontH);
  }

  // 튤립 꽃밭 (담장 안 양옆 잔디 · 걸어 들어갈 수 없음) · 마당 쪽 낮은 돌 경계
  const B = P.bed;
  let flowers = 0;
  for (const s of [-1, 1]) {
    const x0 = Math.min(s * B.x0, s * B.x1), x1 = Math.max(s * B.x0, s * B.x1);
    flowers += tulipBed(add, x0, x1, B.z0, B.z1, s < 0 ? 1 : 4);
    M.box(0.12, 0.1, B.z1 - B.z0 + 0.3, STONE, s * (B.x0 - 0.1), 0.05, (B.z0 + B.z1) / 2);
    col(x0 - 0.15, x1, B.z0, B.z1);
  }
  world.plazaFlowerCount = flowers; // 검증용 (꽃 송이 수)

  // 분수: 돌 수반 (테 높이 0.35) · 물 · 가운데 2단 그릇 · 솟는 물 (fountainWater)
  const [fx, fz] = P.fountain, R = P.fountainR;
  M.cyl(R, R + 0.05, 0.35, STONE, fx, 0.175, fz, 28);
  M.cyl(R - 0.16, R - 0.16, 0.02, WATER, fx, 0.33, fz, 28);
  M.cyl(0.18, 0.26, 0.55, STONE, fx, 0.6, fz, 12); M.cyl(0.6, 0.32, 0.14, STONE, fx, 0.9, fz, 20); M.cyl(0.52, 0.52, 0.02, WATER, fx, 0.97, fz, 20);
  M.cyl(0.08, 0.12, 0.3, STONE, fx, 1.12, fz, 10); M.cyl(0.3, 0.16, 0.08, STONE, fx, 1.3, fz, 14);
  fountainWater(world, l, add, fx, fz, R);
  colC(fx, fz, R + 0.05);

  // 꽃 핀 둥근 덤불 (북쪽 입구 · 남쪽 입구 양옆 · 길은 안 좁힘)
  for (const [x, z] of P.bushes) flowerBush(M, colC, x, z);

  // 벤치 둘 (분수를 사이에 두고 마주 봄 · 비어 있음 → E로 앉기)
  const bg = benchGeo();
  for (const s of [-1, 1]) {
    const x = s * P.bench.x, z = P.bench.z, ry = -s * Math.PI / 2; // 앞(+z)이 분수 쪽
    const bm = new THREE.Mesh(bg, vcMat()); bm.position.set(x, 0, z); bm.rotation.y = ry; add(bm);
    world.interactables.push(benchSpot(l.x + x, l.z + z, ry));
    col(x - 0.25, x + 0.25, z - 0.85, z + 0.85);
  }

  // 물길 둑 돌 턱 (부지 남쪽 끝 · 남쪽 둑 · 서쪽 끝) — 물은 지도 칸 (청계천)
  const W0 = -hw + 0.95, BR = P.bridge;
  for (const [x0, x1] of [[W0, -BR.hw], [BR.hw, hw]]) M.box(x1 - x0, 0.16, 0.16, STONE, (x0 + x1) / 2, 0.08, hd + 0.06);
  for (const [x0, x1] of [[W0, -BR.hw], [BR.hw, bank.east]]) M.box(x1 - x0, 0.16, 0.16, STONE, (x0 + x1) / 2, 0.08, bank.z0 - 0.06);
  M.box(0.16, 0.16, bank.z0 - hd, STONE, W0, 0.08, (hd + bank.z0) / 2);

  // 넓은 돌다리 (가운데 길 그대로 물길 위 · 걷는 판 walkRects · 평평한 판 + 돌 난간 + 기둥 넷)
  const bz = (BR.z0 + BR.z1) / 2, blen = BR.z1 - BR.z0;
  M.box(BR.hw * 2, 0.16, blen, '#e3c9a4', 0, 0.08, bz);
  for (let z = BR.z0 + 0.25; z < BR.z1; z += 0.5) M.box(BR.hw * 2 - 0.3, 0.005, 0.03, '#c9ad86', 0, 0.165, z);
  for (const s of [-1, 1]) {
    const x = s * (BR.hw - 0.08);
    M.box(0.16, 0.32, blen, STONE, x, 0.32, bz); M.box(0.2, 0.06, blen + 0.04, STONE_DK, x, 0.5, bz);
    for (const z of [BR.z0 + 0.1, BR.z1 - 0.1]) { M.box(0.28, 0.6, 0.28, STONE_DK, x, 0.3, z); M.box(0.34, 0.08, 0.34, STONE, x, 0.64, z); }
    col(x - 0.08, x + 0.08, BR.z0, BR.z1);
  }
  world.walkRects.push({ x0: l.x - BR.hw + 0.16, x1: l.x + BR.hw - 0.16, z0: l.z + BR.z0 - 0.3, z1: l.z + BR.z1 + 0.3 });

  // 철길 쪽 낮은 생울타리 줄 (둑 띠 남쪽 끝 · 돌다리 · 청계 보행교 앞은 틈)
  const H = P.bankHedge, cuts = [[-hw, -hw], ...H.gaps, [bank.east, bank.east]];
  for (let i = 0; i < cuts.length - 1; i++) { const x0 = cuts[i][1], x1 = cuts[i + 1][0]; if (x1 - x0 > 0.4) lowHedge(M, col, x0, x1, H.z0, H.z1); }

  // 가로등 (분수 둘레 넷 · 남쪽 둑 넷): 섬 가로등 (world.buildLamps 가 그림 · 밤에 켜짐 · 기둥 부딪힘)
  world.gardenLamps ||= [];
  for (const [x, z] of [...P.lamps, ...P.bankLamps]) world.gardenLamps.push({ x: l.x + x, z: l.z + z, ry: 0, kind: 'garden' });
  // 둑 가로등 사이 배너 (남쪽 = 카메라 쪽을 봄)
  for (const [i, s] of [-1, 1].entries()) {
    const a = P.bankLamps[i * 2], b = P.bankLamps[i * 2 + 1], cx = (a[0] + b[0]) / 2, len = Math.abs(b[0] - a[0]) - 0.36;
    M.box(len + 0.1, 0.04, 0.04, '#3b3f45', cx, 1.95, a[1]);
    const ban = new THREE.Mesh(rbox(len - 0.3, 0.7, 0.04), toonMat({ map: signTexture(s < 0 ? '광화문광장' : '청계천', { w: 96, h: 48, size: 15, bg: '#2f5a8a', fg: '#fff6dc' }) }));
    ban.position.set(cx, 1.55, a[1]); add(ban);
  }
  // 둑 띠 · 부지 둘레 잔디에 섬 나무·덤불·꽃이 흩뿌려지지 않게
  for (let x = -hw; x <= bank.east + 1e-6; x += 1.4) (world.propClear ||= []).push({ x: l.x + x, z: l.z + (bank.z0 + H.z1) / 2, r: 1.0 });

  sign('광화문광장', '광화문광장', ['경복궁 정문 광화문 앞, 분수와 튤립 꽃밭이 있는 광장이에요.\n벤치에 앉아 쉬어 가도 좋아요.', '광장 남쪽 물길은 청계천이 시작되는 곳이에요.\n돌다리를 건너면 시청 정류장이에요.', '동쪽 청계광장엔 길을 알려 주는 광장 안내소가 있어요.'], 0, hd - 0.5);
}
