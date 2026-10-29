// 도봉운전면허시험장 부지 모양 (배치는 licenseHill.js · 월드 좌표 그대로 — 랜드마크 그룹 배율을 안 탐)
//  아래층: 아늑한 오두막 시험장 (붉은 벽돌색 판자 벽 · 크림 기둥 · 층층이 겹친 초록 기와 모임지붕 · 굴뚝 · 퇴창 · 아치 창 문 · 연두 줄무늬 차양 · 벽등 · 반원 돌계단 · 남색 간판)
//          주차장 (흰 주차선 · 바퀴 멈춤턱 · 색색 기본 차 · 크림 철제 울타리 · 생울타리 화분 · 자전거 거치대 · 스쿠터 · 고깔)
//          앞마당 (바닥 보도블록은 world.js 땅 그림 · 여기는 둘레 낮은 경계석 · 계단 앞 점자블록)
//  언덕 위 (창포원 고지대 · 높이 HILL_H): 습지 연못 + 갈대 · 붓꽃 + 가로지르는 데크와 난간 다리 · 벤치(앉기) · 가로등 · "창포원" 나무 표지판 · 붓꽃 무리
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { toonMat } from './toon.js';
import { canvasTexture, FONT } from './textures.js';
import { makeBody, makeWheel, DEFAULT_TEMPLATE } from './car.js';
import { ACTOR } from './seoulMap.js';
import { bench } from './hanParkScene.js';
import { flower } from './changpowonScene.js';
import { HILL_H, HILL, STAIRS, HOUSE, PARK, WALK, FRONT, FRONT_RECTS, MARSH, inMarsh, onPaved, onPlateau } from './licenseHill.js';
import { onCourse } from './licenseYard.js';

const BRICK = '#b8553e', BRICK_DK = '#9e4433', CREAM = '#f3e6c8', CREAM_DK = '#e2d2ae', ROOF = ['#4f9a5f', '#6cbf72'], ROOF_DK = '#36744a';
const ASPHALT = '#5b5f66', LINE = '#f4f2ea', CONCRETE = '#d9d4ca', WOOD = '#c08a4e', WOOD_LT = '#cf9a5c', WOOD_DK = '#8a5a32';
const GLASS = '#cfe8f4', NAVY = '#24366b', LIME = ['#a8d86a', '#eef7d4'], CURB = '#cfc5b0';

// landmarks.js license() 가 부름 (레이싱 센터 입구 · 안내판 · 명예의 전당은 거기서)
export function buildLicenseSite(world) {
  const M = new Merger(), F = new Merger({ round: false });        // 아래층 (땅 높이)
  const MH = new Merger(), FH = new Merger({ round: false });      // 언덕 위 (메시째 HILL_H 올림)
  const col = (x0, x1, z0, z1, extra = {}) => world.addCollider({ type: 'r', x0, x1, z0, z1, ...extra });
  const colC = (x, z, r) => world.addCollider({ type: 'c', x, z, r });
  let seed = 4021; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const extra = [];

  buildHouse(M, F, extra, col, world);
  buildParking(M, F, extra, col, colC, rnd, world);
  buildHillGarden(MH, FH, extra, col, colC, rnd, world);

  // 주차장 · 울타리 틈에서 코스 입구 도로까지 차로는 차도 속도
  const map = world.map, surf0 = map.surfaceAt.bind(map);
  map.surfaceAt = (x, z) => (onParking(x, z) ? 'road' : surf0(x, z));

  for (const [mesh, sh, y] of [[M.build(vcMat()), true, 0], [F.build(vcMat()), false, 0], [MH.build(vcMat()), true, HILL_H], [FH.build(vcMat()), false, HILL_H]]) {
    mesh.castShadow = sh; mesh.receiveShadow = true; mesh.position.y = y; world.scene.add(mesh);
  }
  for (const o of extra) world.scene.add(o);
}
export const onParking = (x, z) => (x >= PARK.x0 && x <= PARK.x1 && z >= PARK.z0 && z <= PARK.z1) || (x >= PARK.laneX0 && x <= PARK.x1 && z >= PARK.z1 && z <= PARK.apronZ);

// ---------- 오두막 시험장 ----------
function buildHouse(M, F, extra, col, world) {
  const H = HOUSE, W = H.x1 - H.x0, D = H.z1 - H.z0, cx = (H.x0 + H.x1) / 2, cz = (H.z0 + H.z1) / 2, base = 0.12, wall = H.wall, front = H.z1;
  M.box(W + 0.14, base, D + 0.14, '#d8d0c0', cx, base / 2, cz);                // 돌 기초
  M.box(W, wall, D, BRICK, cx, base + wall / 2, cz);                              // 벽
  // 판자 이음 (네 면 · 가로 줄)
  for (let y = base + 0.2; y < base + wall - 0.05; y += 0.2) {
    F.box(W - 0.1, 0.025, 0.02, BRICK_DK, cx, y, front + 0.005);
    F.box(W - 0.1, 0.025, 0.02, BRICK_DK, cx, y, H.z0 - 0.005);
    F.box(0.02, 0.025, D - 0.1, BRICK_DK, H.x0 - 0.005, y, cz);
    F.box(0.02, 0.025, D - 0.1, BRICK_DK, H.x1 + 0.005, y, cz);
  }
  for (const x of [H.x0, H.x1]) for (const z of [H.z0, H.z1]) M.box(0.2, wall + 0.04, 0.2, CREAM, x, base + wall / 2, z); // 모서리 크림 기둥
  M.box(W + 0.12, 0.1, D + 0.12, CREAM, cx, base + wall + 0.02, cz);               // 처마 밑 띠

  // 지붕: 층층이 겹친 초록 기와 모임지붕 (네 면 피라미드 단을 겹쳐 쌓음) + 굴뚝
  const hip = new THREE.CylinderGeometry(0.62 * Math.SQRT2, Math.SQRT2, 1, 4, 1).rotateY(Math.PI / 4);
  let y = base + wall + 0.06, hx = W / 2 + 0.36, hz = D / 2 + 0.36;
  for (let i = 0; i < 4; i++) {
    const h = 0.42 - i * 0.04;
    M.box(hx * 2 + 0.04, 0.09, hz * 2 + 0.04, ROOF_DK, cx, y + 0.045, cz);        // 단 끝 기와 테 (아래로 살짝 처짐)
    M.geom(hip, ROOF[i % 2], cx, y + 0.09 + h / 2, cz, 0, hx, h, hz);
    y += 0.09 + h * 0.8; hx = hx * 0.62 + 0.16; hz = hz * 0.62 + 0.16;
  }
  M.sphere(0.12, ROOF_DK, cx, y + 0.06, cz, 1.4, 0.7, 1.2);
  M.box(0.34, 1.2, 0.34, '#a0523e', H.x1 - 1.0, base + wall + 0.9, H.z0 + 0.9);   // 굴뚝
  M.box(0.42, 0.08, 0.42, '#7d3f30', H.x1 - 1.0, base + wall + 1.52, H.z0 + 0.9);

  // 퇴창: 정면 서쪽 · 밖으로 볼록 (가운데 판 + 양옆 45° 판) · 안에 접수 카운터가 살짝 보임
  const bx = H.bayX, p = 0.42, fw = 1.0, sl = p * Math.SQRT2, knee = 0.55, top = 1.38;
  const glassMat = toonMat({ color: GLASS, transparent: true, opacity: 0.38, depthWrite: false });
  M.box(fw + 2 * p + 0.1, 0.04, p + 0.05, CREAM_DK, bx, base + 0.02, front + p / 2);            // 바닥판
  M.box(fw + 2 * p - 0.1, 1.3, 0.02, '#f6efe0', bx, base + 0.7, front + 0.02);                  // 안쪽 벽 (크림 실내)
  const panes = [[bx, front + p, 0, fw], [bx - fw / 2 - p / 2, front + p / 2, -Math.PI / 4, sl], [bx + fw / 2 + p / 2, front + p / 2, Math.PI / 4, sl]];
  for (const [x, z, ry, w] of panes) {
    M.box(w + 0.04, knee, 0.08, BRICK, x, base + knee / 2, z, ry);                              // 아랫벽
    M.box(w + 0.06, 0.06, 0.1, CREAM, x, base + knee + 0.03, z, ry);                             // 창턱
    M.box(w + 0.06, 0.07, 0.1, CREAM, x, base + top, z, ry);                                     // 윗틀
    const g = new THREE.Mesh(new THREE.BoxGeometry(w - 0.02, top - knee - 0.06, 0.02), glassMat);
    g.position.set(x, base + (knee + top) / 2 + 0.01, z); g.rotation.y = ry; extra.push(g);
  }
  for (const s of [-1, 1]) M.box(0.07, top - knee, 0.08, CREAM, bx + s * fw / 2, base + (knee + top) / 2, front + p); // 가운데 판 양옆 기둥
  M.box(fw + 2 * p + 0.2, 0.08, p + 0.3, ROOF[0], bx, base + top + 0.14, front + p / 2 + 0.05, 0, 0.28); // 퇴창 위 작은 지붕
  // 창 안: 접수 카운터 · 서류 · 작은 종 · 화분
  M.box(0.9, 0.36, 0.2, '#c89462', bx, base + 0.62, front + 0.16);
  M.box(0.95, 0.04, 0.26, '#e8d6b4', bx, base + 0.81, front + 0.16);
  F.box(0.18, 0.012, 0.13, '#ffffff', bx - 0.2, base + 0.835, front + 0.17);
  M.sphere(0.04, '#f2c14e', bx + 0.12, base + 0.86, front + 0.16, 1, 0.7, 1);
  M.cyl(0.05, 0.04, 0.08, '#c0704a', bx + 0.33, base + 0.87, front + 0.16, 8); M.sphere(0.07, '#5a9a4e', bx + 0.33, base + 0.96, front + 0.16);

  // 출입문: 크림 문 + 위 둥근 아치 창 · 문고리 · 문틀
  const dx = H.doorX, dw = 0.62, dh = 1.05, fz = front + 0.02;
  M.box(dw + 0.14, dh + 0.06, 0.06, CREAM_DK, dx, base + (dh + 0.06) / 2, fz);
  M.box(dw, dh, 0.05, '#f6ecd2', dx, base + dh / 2, fz + 0.02);
  for (const s of [-1, 1]) F.box(0.2, 0.6, 0.012, '#eadcbc', dx + s * 0.14, base + 0.42, fz + 0.05); // 문 판 무늬
  M.sphere(0.035, '#d9a83a', dx + dw / 2 - 0.09, base + 0.55, fz + 0.06);
  const arch = new THREE.CylinderGeometry(dw / 2 + 0.07, dw / 2 + 0.07, 0.06, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
  M.geom(arch, CREAM_DK, dx, base + dh, fz);
  const archGlass = new THREE.Mesh(new THREE.CircleGeometry(dw / 2 - 0.04, 16, 0, Math.PI), toonMat(GLASS));
  archGlass.position.set(dx, base + dh + 0.01, fz + 0.04); extra.push(archGlass);
  // 연두 줄무늬 작은 차양 (앞으로 기울어짐)
  for (let i = 0, n = 6; i < n; i++) M.box((dw + 0.4) / n + 0.005, 0.04, 0.42, LIME[i % 2], dx - (dw + 0.4) / 2 + ((i + 0.5) * (dw + 0.4)) / n, base + dh + 0.52, fz + 0.2, 0, 0.42);
  M.box(dw + 0.42, 0.06, 0.04, LIME[0], dx, base + dh + 0.43, fz + 0.39);
  // 벽등 (문 동쪽) · 노을에 켜짐
  const lx = dx + dw / 2 + 0.24;
  M.box(0.05, 0.05, 0.12, '#3a3f46', lx, base + 1.12, fz + 0.06);
  M.box(0.14, 0.2, 0.14, '#3a3f46', lx, base + 1.08, fz + 0.14);
  M.sphere(0.06, '#ffe08a', lx, base + 1.07, fz + 0.14);
  world.glowSpots.push([lx, base + 1.07, fz + 0.16, 1.2, '#ffb867', [lx, fz + 0.16]]);
  // 반원 돌계단 한 칸
  M.geom(new THREE.CylinderGeometry(0.52, 0.55, base, 18, 1, false, -Math.PI / 2, Math.PI), '#cfc8bb', dx, base / 2, front + 0.04);

  // 간판: 지붕 앞쪽 · 크림 테두리 남색 판 · 굵고 둥근 글씨
  const sign = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 0.06), [toonMat(CREAM), toonMat(CREAM), toonMat(CREAM), toonMat(CREAM), toonMat({ map: signCanvas() }), toonMat(CREAM)]);
  sign.position.set(cx, base + wall + 0.42, front + 0.42); sign.rotation.x = -0.32; extra.push(sign);
  for (const s of [-1, 1]) M.box(0.05, 0.36, 0.05, CREAM_DK, cx + s * 0.8, base + wall + 0.2, front + 0.36);

  col(H.x0 - 0.08, H.x1 + 0.08, H.z0 - 0.08, front + 0.08);
  col(bx - fw / 2 - p, bx + fw / 2 + p, front, front + p + 0.04);
}

function signCanvas() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 420; c.height = 100; const g = c.getContext('2d');
  g.fillStyle = CREAM; g.fillRect(0, 0, 420, 100);
  g.fillStyle = NAVY; g.beginPath(); g.roundRect(8, 8, 404, 84, 18); g.fill();
  g.strokeStyle = '#f7eedb'; g.lineWidth = 3; g.beginPath(); g.roundRect(15, 15, 390, 70, 13); g.stroke();
  g.fillStyle = '#fff6e0'; g.font = `56px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('운전면허시험장', 210, 54);
  return canvasTexture(c);
}

// ---------- 주차장 ----------
function buildParking(M, F, extra, col, colC, rnd, world) {
  const P = PARK, y = 0.03;
  F.box(P.x1 - P.x0, 0.02, P.z1 - P.z0, ASPHALT, (P.x0 + P.x1) / 2, y, (P.z0 + P.z1) / 2);
  // 주차칸: 흰 선 · 바퀴 멈춤턱 · 세워 둔 차 (앞이 칸 안쪽)
  const rows = [{ ...P.north, z0: P.z0, front: -1 }, { ...P.south, z0: P.z1 - P.depth, front: 1 }];
  const CARS = { 0: [['#f2c94c', 0], ['#5b8fd8', 2], ['#f4f1ea', 3], ['#e8735a', 5]], 1: [['#f4b6c2', 1], ['#8fd3b6', 3]] };
  rows.forEach((r, ri) => {
    for (let i = 0; i <= r.n; i++) F.box(0.06, 0.012, P.depth, LINE, r.x0 + i * P.w, y + 0.012, r.z0 + P.depth / 2);
    F.box(r.n * P.w, 0.012, 0.06, LINE, r.x0 + (r.n * P.w) / 2, y + 0.012, r.front < 0 ? r.z0 + P.depth : r.z0);
    for (let i = 0; i < r.n; i++) {
      const sx = r.x0 + (i + 0.5) * P.w, sz = r.front < 0 ? r.z0 + 0.13 : r.z0 + P.depth - 0.13;
      M.box(0.55, 0.07, 0.1, CONCRETE, sx, y + 0.035, sz);
    }
    for (const [c, i] of CARS[ri]) extra.push(parkedCar(c, r.x0 + (i + 0.5) * P.w, r.z0 + P.depth / 2 + (r.front < 0 ? 0.12 : -0.12), r.front < 0 ? Math.PI : 0));
  });
  // 낮은 크림 철제 울타리: 서쪽 · 남쪽 (동쪽 끝 차로 자리는 비움) + 생울타리 화분 · 가로등
  const fence = (ax, az, bx, bz) => {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 0.42)), ry = Math.atan2(bx - ax, bz - az);
    for (let i = 0; i <= n; i++) M.box(0.05, 0.36, 0.05, CREAM, ax + ((bx - ax) * i) / n, 0.18, az + ((bz - az) * i) / n);
    for (const h of [0.14, 0.32]) M.box(0.03, 0.035, L, CREAM, (ax + bx) / 2, h, (az + bz) / 2, ry);
    col(Math.min(ax, bx) - 0.04, Math.max(ax, bx) + 0.04, Math.min(az, bz) - 0.04, Math.max(az, bz) + 0.04);
  };
  fence(P.x0 - 0.08, P.z0 + 0.1, P.x0 - 0.08, P.z1 + 0.1);
  fence(P.x0 - 0.08, P.z1 + 0.1, P.laneX0 - 0.05, P.z1 + 0.1);
  const leaf = new THREE.IcosahedronGeometry(1, 1);
  for (const x of [48.4, 50.4, 52.4]) {
    const z = P.z1 + 0.42;
    M.box(0.8, 0.24, 0.3, '#e9dcc0', x, 0.12, z); M.box(0.84, 0.04, 0.34, CREAM_DK, x, 0.25, z);
    for (let k = 0; k < 4; k++) M.geom(leaf, k % 2 ? '#4c8a45' : '#5a9a4e', x - 0.28 + k * 0.19, 0.36, z, k, 0.15, 0.14, 0.14);
    col(x - 0.42, x + 0.42, z - 0.17, z + 0.17);
  }
  for (const [x, z] of [[P.x0 + 0.18, -118.1], [49.45, P.z1 - 0.25], [WALK.x1 + 0.25, P.z1 + 0.1]]) world.gardenLamps.push({ x, z, ry: 0, kind: 'garden' });

  // 구석: 자전거 거치대 + 자전거 둘 · 스쿠터 · 고깔
  const bxs = [47.75, 48.25];
  for (const x of bxs) {
    const hoop = new THREE.TorusGeometry(0.17, 0.02, 6, 12, Math.PI);
    M.geom(hoop, '#9aa3ab', x, 0.04, -116.3, Math.PI / 2);
    bike(M, x + 0.04, -116.3, rnd() < 0.5 ? '#e8735a' : '#5b8fd8');
  }
  colC(48, -116.3, 0.45);
  scooter(M, 49.0, -115.85);
  colC(49.0, -115.85, 0.3);
  for (const [x, z] of [[47.6, -115.6], [47.95, -115.55], [53.3, -119.1]]) cone(M, x, z);

  // 계단 발치 노란 점자블록
  for (const x of [STAIRS.x0 + 0.3, (STAIRS.x0 + STAIRS.x1) / 2, STAIRS.x1 - 0.3]) {
    const z0 = STAIRS.z1 + 0.08, z1 = STAIRS.z1 + 0.38;
    F.box(0.5, 0.022, z1 - z0, '#ffd23f', x, 0.04, (z0 + z1) / 2);
    for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) F.sphere(0.018, '#f0b81a', x - 0.15 + a * 0.1, 0.052, z0 + 0.05 + b * 0.1, 1, 0.5, 1);
  }
  // 앞마당 · 차로 둘레 낮은 경계석: 바닥 테두리를 따라가다 바깥이 잔디인 곳만 (절벽 · 오두막 벽 · 주차장 · 코스 도로 · 큰 도로와 맞닿는 곳은 비움)
  const map = world.map, H = HOUSE;
  const skip = (x, z) => onPlateau(map, x, z) || (x > H.x0 - 0.1 && x < H.x1 + 0.1 && z > H.z0 - 0.1 && z < H.z1 + 0.1) || onParking(x, z) || onCourse(x, z) || (world.roadEdge?.(x, z) ?? 1) < 0.05;
  const edges = [];
  for (const r of [...FRONT_RECTS, { x0: P.laneX0, x1: P.x1, z0: P.z1, z1: P.apronZ }]) {
    edges.push([r.x0, r.z0, r.x0, r.z1, -1, 0], [r.x1, r.z0, r.x1, r.z1, 1, 0], [r.x0, r.z0, r.x1, r.z0, 0, -1], [r.x0, r.z1, r.x1, r.z1, 0, 1]);
  }
  for (const [ax, az, bx, bz, nx, nz] of edges) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 0.05);
    let run = null;
    const flush = () => { if (run && run[1] - run[0] > 0.1) { const [p, q] = run; M.box(Math.max(0.14, nz ? q - p : 0), 0.08, Math.max(0.14, nx ? q - p : 0), CURB, nz ? ax + ((p + q) / 2) * Math.sign(bx - ax) : ax, 0.04, nx ? az + (p + q) / 2 : az); } run = null; };
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * L, x = ax + (bx - ax) * (t / L), z = az + (bz - az) * (t / L);
      const keep = onPaved(x - nx * 0.04, z - nz * 0.04) && !onPaved(x + nx * 0.04, z + nz * 0.04) && !skip(x + nx * 0.25, z + nz * 0.25);
      if (keep) run = run ? [run[0], t] : [t, t]; else flush();
    }
    flush();
  }
  // 부지 칸 밖 앞마당 · 차로 위는 나무 · 길가 덤불 · 화분 · 꽃을 비움 (칸은 그대로라 난수 순서가 안 바뀜)
  for (let x = FRONT.x0 + 0.4; x <= FRONT.x1; x += 0.8) for (let z = -116; z <= P.apronZ + 0.6; z += 0.8) {
    if (!onPaved(x, Math.min(z, P.apronZ - 0.05)) && !onPaved(x, z - 0.6)) continue;
    const c = { x, z, r: 0.9 };
    (world.viewClear ||= []).push(c); (world.propClear ||= []).push(c); (world.flowerClear ||= []).push(c);
  }
}
function parkedCar(color, x, z, ry) {
  const g = new THREE.Group(), r = DEFAULT_TEMPLATE.attachment.wheelRadius;
  g.add(makeBody(color));
  for (const [wx, wz] of DEFAULT_TEMPLATE.attachment.wheels) { const w = makeWheel(r); w.position.set(wx, r, wz); g.add(w); }
  g.scale.setScalar(ACTOR); g.position.set(x, 0.03, z); g.rotation.y = ry;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
function bike(M, x, z, c) {
  for (const dz of [-0.17, 0.17]) M.geom(new THREE.TorusGeometry(0.11, 0.015, 6, 14), '#3a3f46', x + 0.08, 0.12, z + dz, Math.PI / 2);
  M.box(0.025, 0.025, 0.3, c, x + 0.08, 0.2, z, 0, 0.25);
  M.box(0.025, 0.14, 0.025, c, x + 0.08, 0.2, z - 0.06);
  M.box(0.06, 0.02, 0.1, '#3a3f46', x + 0.08, 0.28, z - 0.07);
  M.box(0.16, 0.02, 0.02, '#3a3f46', x + 0.08, 0.3, z + 0.13);
}
function scooter(M, x, z) {
  for (const dz of [-0.2, 0.2]) M.cyl(0.08, 0.08, 0.05, '#3a3f46', x, 0.08, z + dz, 10);
  M.box(0.2, 0.16, 0.42, '#8fd3b6', x, 0.2, z + 0.02);
  M.sphere(0.13, '#8fd3b6', x, 0.27, z - 0.12, 0.9, 0.9, 1.1);
  M.box(0.14, 0.05, 0.22, '#5a4a3a', x, 0.31, z + 0.06);
  M.box(0.04, 0.3, 0.04, '#9aa3ab', x, 0.4, z + 0.2);
  M.box(0.26, 0.03, 0.03, '#3a3f46', x, 0.55, z + 0.2);
}
function cone(M, x, z) {
  M.cyl(0.02, 0.12, 0.28, '#f28c28', x, 0.16, z, 8); M.box(0.22, 0.03, 0.22, '#f28c28', x, 0.03, z); M.cyl(0.07, 0.09, 0.05, '#ffffff', x, 0.17, z, 8);
}

// ---------- 언덕 위 창포원 (메시는 HILL_H 만큼 올라감 · 여기 y 는 대지 위 높이) ----------
function buildHillGarden(M, F, extra, col, colC, rnd, world) {
  const K = MARSH, deck = 1.0, top = 0.05;
  // 습지 연못: 섬 물과 같은 재질 (같은 uv 자리) · 흙 둔덕 테두리 · 갈대 · 붓꽃
  extra.push(marshWater(world));
  for (let a = 0; a < Math.PI * 2; a += 0.1) {
    const x = K.x + Math.cos(a) * K.rx * 1.02, z = K.z + Math.sin(a) * K.rz * 1.02;
    if (Math.abs(z - K.deckZ) < deck / 2 + 0.05) continue;
    F.box(0.32, 0.05, 0.16, a % 0.3 < 0.1 ? '#8a6a45' : '#7a5c3c', x, 0.02, z, -a + Math.PI / 2);
  }
  for (let i = 0; i < 26; i++) { // 갈대: 물가 안팎에 무리
    const a = rnd() * Math.PI * 2, k = 0.82 + rnd() * 0.3, x = K.x + Math.cos(a) * K.rx * k, z = K.z + Math.sin(a) * K.rz * k;
    if (Math.abs(z - K.deckZ) < deck / 2 + 0.25) continue;
    for (let j = 0; j < 4; j++) {
      const h = 0.38 + rnd() * 0.22, ox = (rnd() - 0.5) * 0.14, oz = (rnd() - 0.5) * 0.14;
      M.box(0.022, h, 0.022, j % 2 ? '#c8b47a' : '#7aa54a', x + ox, h / 2 - 0.02, z + oz, 0, (rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.25);
      if (j === 0) M.cyl(0.03, 0.03, 0.1, '#7a4f2c', x + ox, h - 0.02, z + oz, 6);
    }
  }
  // 연못 막기 (데크 길만 지나감)
  for (let gx = K.x - K.rx; gx <= K.x + K.rx; gx += 0.45) for (let gz = K.z - K.rz; gz <= K.z + K.rz; gz += 0.45) {
    if (!inMarsh(gx, gz, 0.95) || Math.abs(gz - K.deckZ) < 0.75) continue;
    colC(gx, gz, 0.26);
  }
  // 데크 산책로: 계단 꼭대기 → 북쪽 갈림길 → (서쪽: 연못을 가로지르는 난간 다리) · (북쪽: 창포원 정원으로)
  const sx = (STAIRS.x0 + STAIRS.x1) / 2, fork = K.deckZ;
  const planks = (ax, az, bx, bz) => {
    const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 0.2), ux = (bx - ax) / L, uz = (bz - az) / L, ry = Math.atan2(ux, uz);
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; F.box(deck, 0.05, 0.18, i % 2 ? WOOD : WOOD_LT, ax + (bx - ax) * t, top, az + (bz - az) * t, ry); }
    for (const s of [-1, 1]) F.box(0.06, 0.07, L, WOOD_DK, (ax + bx) / 2 + uz * s * (deck / 2), top - 0.02, (az + bz) / 2 - ux * s * (deck / 2), ry);
  };
  planks(sx, STAIRS.z0 - 0.05, sx, fork - deck / 2);
  planks(sx + deck / 2, fork, HILL.x0 + 0.9, fork);
  planks(sx, fork + deck / 2, sx, HILL.z0 - 0.4);
  // 다리: 연못 위 구간 · 난간 기둥 + 손잡이 · 물속 기둥
  const bx0 = K.x - K.rx - 0.15, bx1 = K.x + K.rx + 0.15;
  for (const s of [-1, 1]) {
    const z = fork + s * (deck / 2 - 0.04);
    for (let x = bx0; x <= bx1 + 0.01; x += (bx1 - bx0) / 7) { M.box(0.07, 0.42, 0.07, WOOD_DK, x, top + 0.21, z); M.box(0.07, 0.3, 0.07, WOOD_DK, x, top - 0.18, z); }
    M.box(bx1 - bx0, 0.06, 0.07, WOOD, (bx0 + bx1) / 2, top + 0.43, z);
    col(bx0, bx1, z - 0.03, z + 0.03);
  }
  // 벤치 (연못을 바라봄 · 앉기) · 가로등 · "창포원" 나무 표지판
  const seats = [[58.7, -122.7], [48.2, -122.1], [53.4, -126.2]];
  for (const [x, z] of seats) { bench(M, x, z, Math.atan2(K.x - x, K.z - z), world); colC(x, z, 0.5); }
  for (const [x, z] of [[54.6, -121.8], [57.4, -125.5], [48.9, -125.8], [52.9, -122.4]]) world.gardenLamps.push({ x, z, ry: 0, kind: 'garden' });
  const sgx = STAIRS.x1 + 0.9, sgz = STAIRS.z0 - 0.75;
  for (const s of [-1, 1]) M.cyl(0.05, 0.06, 0.95, WOOD_DK, sgx + s * 0.48, 0.47, sgz, 6);
  colC(sgx, sgz, 0.55);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas'); c.width = 240; c.height = 90; const g = c.getContext('2d');
    g.fillStyle = '#d9a565'; g.fillRect(0, 0, 240, 90); g.fillStyle = '#c58f50'; for (let yy = 22; yy < 90; yy += 22) g.fillRect(0, yy, 240, 3);
    g.fillStyle = '#5a3a22'; g.font = `52px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('창포원', 120, 50);
    const t = canvasTexture(c), wood = toonMat(WOOD);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.4, 0.06), [wood, wood, wood, wood, toonMat({ map: t }), toonMat({ map: t })]);
    board.position.set(sgx, HILL_H + 0.78, sgz); extra.push(board);
  }
  // 붓꽃 무리: 연못가 · 길가 · 벤치 둘레 (보라 · 파랑 · 노랑)
  const keep = (x, z) => x > HILL.x0 + 0.5 && x < HILL.x1 - 0.5 && z > HILL.z0 + 0.3 && z < HILL.z1 - 0.5
    && !inMarsh(x, z, 0.92) && Math.abs(z - fork) > deck / 2 + 0.12 && Math.abs(x - sx) > deck / 2 + 0.12
    && !seats.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 0.75) && Math.hypot(sgx - x, sgz - z) > 0.8;
  const clusters = [[49, -123.2], [53.6, -123.4], [50.4, -125.6], [52.6, -125.4], [57.6, -123.4], [59.8, -124.6], [58.4, -126.2], [47.9, -124.1], [54.3, -125.9], [60.1, -122.0], [49.6, -126.4], [57.2, -121.9]];
  for (const [cx, cz] of clusters) for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 0.55, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (keep(x, z)) flower(F, 'iris', x, z, rnd);
  }
}
function marshWater(world) {
  const pos = [], uv = [], nor = [], y = HILL_H + 0.018;
  const put = (x, z) => { pos.push(x, y, z); uv.push((x + 450) / 900, (450 - z) / 900); nor.push(0, 1, 0); };
  for (let i = 0, N = 48; i < N; i++) {
    const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2, w = (t) => 1 + 0.06 * Math.sin(3 * t + 1);
    put(MARSH.x, MARSH.z); put(MARSH.x + Math.cos(b) * MARSH.rx * w(b), MARSH.z + Math.sin(b) * MARSH.rz * w(b)); put(MARSH.x + Math.cos(a) * MARSH.rx * w(a), MARSH.z + Math.sin(a) * MARSH.rz * w(a));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return new THREE.Mesh(g, world.water.material);
}
