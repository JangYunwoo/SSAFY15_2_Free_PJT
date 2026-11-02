// ============================================================
//  반포한강공원 도시 공원 쉼터 코너 (hanParkScene amphi · 2026-11-01)
//   밝은 회색 벽돌 바닥 위: 음료 · 과자 자판기(장식 · 밤에 진열창이 켜짐) · 기둥 시계 · 쓰레기통 · 철제 벤치 둘(앉기)
//   · 낮은 철 펜스(가운데 덤불) · 바닥 배수구 · 세워 둔 빨간 스쿠터 · 검은 철제 가로등 · 네모 잔디 칸 나무
//  자리: 반원 계단 끝에서 강둑 방향(공원이 더 넓은 쪽)으로 · 무대보다 강변도로 쪽 · 칸이 공원 바닥이 아니면 그 소품은 건너뜀
//  크기 기준: 사람 키 1.35 · 자판기 1.5 · 시계 2.4
// ============================================================
import * as THREE from 'three';
import { T } from './mapConst.js';
import { benchSpot, BENCH_W } from './props.js';

const IRON = '#3b3d43', MACHINE = '#3e4248', MACHINE_LT = '#5a6068'; // 밝기 0.2 아래 어두운 색은 toon soft() 가 갈색으로 바꿔서 조금 밝은 회흑색
const CYL_Z = new THREE.CylinderGeometry(1, 1, 1, 20).rotateX(Math.PI / 2).toNonIndexed(); // 축이 z (앞을 보는 둥근 판 · 바퀴)
const DISC = new THREE.CircleGeometry(1, 24).toNonIndexed();                                // +z 를 보는 원
const ARCH = new THREE.TorusGeometry(1, 0.08, 4, 12, Math.PI).toNonIndexed();              // xy 평면 위 반원 고리

export function cityCorner({ world, m, M, tiles, deco, cx, cz, nx, nz, R }) {
  let ux = nz, uz = -nx; // 강둑 방향 (강 쪽 n 을 90° 돌림)
  const along = (t) => (t.x - cx) * ux + (t.z - cz) * uz;
  if (tiles.filter((t) => along(t) > R + 3).length < tiles.filter((t) => along(t) < -R - 3).length) { ux = -ux; uz = -uz; } // 공원이 더 넓은 쪽
  const a0 = R + 4.6, b0 = -3.2; // 코너 가운데 (계단 끝에서 강둑 방향 · 무대에서 강변도로 쪽)
  const L = (a, b) => [cx + ux * (a0 + a) + nx * (b0 + b), cz + uz * (a0 + a) + nz * (b0 + b)];
  const face = Math.atan2(nx, nz), back = face + Math.PI, side = Math.atan2(ux, uz); // 강을 봄 · 강변도로를 봄 · 강둑 방향
  const onPark = (x, z) => { const [tx, tz] = m.t(x, z); if (!m.inb(tx, tz)) return false; const k = m.i(tx, tz); return m.tile[k] === T.PLAZA && !m.viaduct?.[k] && m.dHan[k] >= 1; };
  const put = (a, b, fn) => { const [x, z] = L(a, b); if (onPark(x, z)) fn(x, z); };

  // 뒷줄 (강변도로 쪽 · 강을 봄): 기둥 시계 · 쓰레기통 · 음료 자판기 · 과자 자판기
  put(-2.7, 0, (x, z) => { standClock(M, x, z, face); deco(x, z, 0.5); }); // 둘레를 넉넉히 비워 길가 가로등이 시계 뒤에 겹치지 않게
  put(-1.75, 0.05, (x, z) => { trashBin(M, x, z, face); deco(x, z, 0.25); });
  put(-0.7, 0, (x, z) => { vendingMachine(M, x, z, face, 'drink'); deco(x, z, 0.42); });
  put(0.65, 0, (x, z) => { vendingMachine(M, x, z, face, 'snack'); deco(x, z, 0.5); });
  // 앞마당: 배수구 · 빨간 스쿠터 · 철제 벤치 둘 · 낮은 철 펜스(가운데 덤불) · 덤불 · 검은 가로등
  put(0.1, 1.7, (x, z) => drainGrate(M, x, z, face));
  put(-1.1, 1.9, (x, z) => { scooter(M, x, z, side + 0.35); deco(x, z, 0.35); });
  put(0.2, 3.1, (x, z) => ironBench(M, x, z, back, world));
  put(2.5, 1.5, (x, z) => ironBench(M, x, z, side + Math.PI, world));
  for (const [a1, a2] of [[-2.2, -0.75], [1.05, 2.3]]) {
    const [x1, z1] = L(a1, 3.75), [x2, z2] = L(a2, 3.75);
    if (onPark(x1, z1) && onPark(x2, z2)) lowFence(M, x1, z1, x2, z2);
  }
  put(0.15, 3.85, (x, z) => bush(M, x, z, 0.38));
  put(-3.5, 0.1, (x, z) => bush(M, x, z, 0.42));
  put(1.85, 0.05, (x, z) => bush(M, x, z, 0.36));
  for (const [a, b] of [[3.3, 3.0], [-3.2, 2.9]]) put(a, b, (x, z) => { ironLamp(M, x, z, world); deco(x, z, 0.12); });
  // 나무: 네모 잔디 칸 + 낮은 철 펜스 (벽돌 위 가로수)
  for (const [a, b, kind] of [[-3.9, 1.0, 'pine'], [3.6, 0.4, 'round']]) put(a, b, (x, z) => {
    treePit(M, x, z, 1.1);
    world.treeList.push({ x, z, kind, s: 0.85, ry: a, garden: true }); deco(x, z, 0.6);
  });
}

// 로컬 (lx 옆 · lz 앞) → 세계 좌표 (ry 를 보는 소품)
const frame = (x, z, ry) => { const c = Math.cos(ry), s = Math.sin(ry); return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c]; };

// 자판기: 검은 몸통 · 위쪽 진열창 (밤에 켜짐 · M.glow) · 진열 칸 (음료 캔 / 과자 봉지) · 오른쪽 버튼 판 · 아래 꺼내는 칸
function vendingMachine(M, x, z, ry, kind) {
  const snack = kind === 'snack', W = snack ? 0.86 : 0.7, H = 1.5, D = 0.55, at = frame(x, z, ry), fz = D / 2;
  M.box(W, H, D, MACHINE, x, H / 2, z, ry);
  M.box(W + 0.04, 0.06, D + 0.04, MACHINE_LT, x, H + 0.03, z, ry);
  const gw = snack ? 0.56 : 0.48, gh = snack ? 0.82 : 0.68, gy = snack ? 0.98 : 1.07, gx = -W / 2 + 0.06 + gw / 2;
  { const [px, pz] = at(gx, fz + 0.005); M.glow(gw, gh, 0.02, '#eef6ff', px, gy, pz, ry); }
  const cols = snack ? ['#f2c14e', '#e86a5a', '#7cc0e8', '#f29bb8', '#9bd27a', '#f39a4c'] : ['#e84a4a', '#3d8fe0', '#f2c14e', '#5cc16a', '#f08bb0', '#ffffff'];
  const rows = snack ? 3 : 4, per = snack ? 3 : 5, cw = gw / per, ch = gh / rows;
  for (let i = 0; i < rows; i++) for (let j = 0; j < per; j++) {
    const lx = gx - gw / 2 + cw * (j + 0.5), y = gy + gh / 2 - ch * (i + 0.5), col = cols[(i * per + j + i) % cols.length];
    const [px, pz] = at(lx, fz + 0.03);
    if (snack) M.box(cw * 0.72, ch * 0.62, 0.04, col, px, y, pz, ry);
    else M.box(cw * 0.5, ch * 0.6, 0.05, col, px, y - ch * 0.05, pz, ry);
    const [qx, qz] = at(lx, fz + 0.02); M.box(cw * 0.9, 0.012, 0.03, '#9aa3ad', qx, y - ch * 0.42, qz, ry); // 칸 선반
  }
  const bx = W / 2 - 0.08; // 버튼 판
  { const [px, pz] = at(bx, fz + 0.01); M.box(0.1, 0.5, 0.02, MACHINE_LT, px, 1.05, pz, ry); }
  for (let i = 0; i < 4; i++) { const [px, pz] = at(bx, fz + 0.025); M.box(0.04, 0.03, 0.02, i % 2 ? '#f2c14e' : '#7cc0e8', px, 1.22 - i * 0.08, pz, ry); }
  { const [px, pz] = at(gx, fz + 0.01); M.box(gw * 0.8, 0.16, 0.03, '#33363c', px, 0.3, pz, ry); } // 꺼내는 칸
}

// 기둥 시계: 받침 · 검은 기둥 · 둥근 시계 (앞뒤 흰 판 · 바늘 10시 10분)
function standClock(M, x, z, ry) {
  M.cyl(0.13, 0.16, 0.12, IRON, x, 0.06, z, 12); M.cyl(0.045, 0.06, 1.9, IRON, x, 1.0, z, 10);
  const y = 2.15;
  M.geom(CYL_Z, IRON, x, y, z, ry, 0.32, 0.32, 0.12);
  for (const back of [false, true]) {
    const r2 = ry + (back ? Math.PI : 0), at = frame(x, z, r2);
    const [fx, fz] = at(0, 0.065); M.geom(DISC, '#fbf8ef', fx, y, fz, r2, 0.27, 0.27, 1);
    for (const [a, len, w] of [[-Math.PI / 3, 0.13, 0.025], [Math.PI / 3, 0.19, 0.018]]) {
      const [hx, hz] = at(Math.sin(a) * len / 2, 0.075);
      M.box(w, len, 0.01, IRON, hx, y + Math.cos(a) * len / 2, hz, r2, 0, -a);
    }
  }
  M.sphere(0.05, '#c9a24a', x, y + 0.36, z);
}

function trashBin(M, x, z, ry) {
  const at = frame(x, z, ry);
  M.box(0.38, 0.62, 0.32, IRON, x, 0.31, z, ry);
  M.box(0.42, 0.06, 0.36, MACHINE_LT, x, 0.65, z, ry);
  const [px, pz] = at(0, 0.165); M.box(0.24, 0.05, 0.02, '#33363c', px, 0.52, pz, ry); // 넣는 구멍
}

// 바닥 배수구: 짙은 회색 판 + 창살
function drainGrate(M, x, z, ry) {
  const at = frame(x, z, ry);
  M.box(0.72, 0.02, 0.5, '#5a5c60', x, 0.035, z, ry);
  for (let i = -3; i <= 3; i++) { const [px, pz] = at(i * 0.09, 0); M.box(0.025, 0.025, 0.42, '#3a3c40', px, 0.05, pz, ry); }
}

// 빨간 스쿠터 (장식): 앞이 ry 쪽 · 바퀴 둘 · 발판 · 뒤 몸통 · 안장 · 앞 가림판 · 핸들 · 앞등
function scooter(M, x, z, ry) {
  const at = frame(x, z, ry), RED = '#d8423a';
  for (const lz of [-0.33, 0.33]) {
    const [wx, wz] = at(0, lz);
    M.geom(CYL_Z, '#34363b', wx, 0.15, wz, ry + Math.PI / 2, 0.15, 0.15, 0.08);
    M.geom(CYL_Z, '#9aa0a6', wx, 0.15, wz, ry + Math.PI / 2, 0.06, 0.06, 0.09);
  }
  { const [px, pz] = at(0, -0.02); M.box(0.2, 0.06, 0.5, '#3a3c40', px, 0.24, pz, ry); }
  { const [px, pz] = at(0, -0.24); M.box(0.26, 0.22, 0.36, RED, px, 0.4, pz, ry); M.box(0.22, 0.07, 0.32, '#4a3a33', px, 0.54, pz, ry); }
  { const [px, pz] = at(0, 0.26); M.box(0.24, 0.42, 0.06, RED, px, 0.46, pz, ry, -0.25); }
  { const [px, pz] = at(0, 0.32); M.box(0.05, 0.4, 0.05, '#9aa0a6', px, 0.74, pz, ry, -0.25); M.box(0.42, 0.04, 0.04, '#34363b', px, 0.93, pz, ry); M.sphere(0.055, '#fff3cf', px, 0.8, pz); }
}

// 철제 벤치: 검은 철 판 · 등받이 · 팔걸이 · 옆 장식 고리 (앉기는 공원 벤치와 같은 판정)
function ironBench(M, x, z, ry, world) {
  const at = frame(x, z, ry), W = BENCH_W, E = W / 2 - 0.06;
  for (const lz of [-0.12, 0, 0.12, 0.24]) { const [bx, bz] = at(0, lz); M.box(W, 0.04, 0.09, IRON, bx, 0.45, bz, ry); }
  for (const y of [0.62, 0.74, 0.86]) { const [bx, bz] = at(0, -0.24); M.box(W, 0.05, 0.04, IRON, bx, y, bz, ry); }
  for (const lx of [-E, E]) {
    const [fx, fz] = at(lx, 0.2); M.box(0.06, 0.45, 0.06, IRON, fx, 0.225, fz, ry);
    const [bx, bz] = at(lx, -0.24); M.box(0.06, 0.92, 0.06, IRON, bx, 0.46, bz, ry);
    const [ax, az] = at(lx, -0.02); M.box(0.05, 0.05, 0.48, IRON, ax, 0.64, az, ry);
    const [cx, cz] = at(lx, 0); M.geom(ARCH, IRON, cx, 0.12, cz, ry + Math.PI / 2, 0.18, 0.2, 1);
  }
  world?.interactables?.push(benchSpot(x, z, ry, 0.45, [-0.42, 0.42]));
}

// 낮은 철 펜스: (x1, z1) ~ (x2, z2) · 기둥(동그란 머리) · 위아래 가로대 · 기둥 사이 아치 고리
function lowFence(M, x1, z1, x2, z2) {
  const len = Math.hypot(x2 - x1, z2 - z1), ry = Math.atan2(x2 - x1, z2 - z1) - Math.PI / 2, n = Math.max(1, Math.round(len / 0.5));
  for (const y of [0.1, 0.42]) M.box(len, 0.03, 0.03, IRON, (x1 + x2) / 2, y, (z1 + z2) / 2, ry);
  for (let i = 0; i <= n; i++) {
    const t = i / n, px = x1 + (x2 - x1) * t, pz = z1 + (z2 - z1) * t;
    M.box(0.05, 0.5, 0.05, IRON, px, 0.25, pz); M.sphere(0.04, IRON, px, 0.52, pz);
    if (i < n) { const h = 0.5 / n; M.geom(ARCH, IRON, x1 + (x2 - x1) * (t + h), 0.14, z1 + (z2 - z1) * (t + h), ry, len / n / 2 - 0.03, 0.22, 1); }
  }
}

// 검은 철제 가로등 (네모 랜턴 · 밤에 불빛)
function ironLamp(M, x, z, world) {
  M.cyl(0.09, 0.12, 0.14, IRON, x, 0.07, z, 10); M.cyl(0.04, 0.05, 2.0, IRON, x, 1.05, z, 8);
  M.box(0.22, 0.04, 0.22, IRON, x, 2.07, z); M.box(0.16, 0.24, 0.16, '#fff1c4', x, 2.21, z); M.box(0.26, 0.05, 0.26, IRON, x, 2.35, z); M.sphere(0.05, IRON, x, 2.42, z);
  world.glowSpots?.push([x, 2.2, z, 2.4, '#ffb867', [x, z]]);
}

// 둥근 덤불 (잎 덩어리 셋)
function bush(M, x, z, r) {
  M.sphere(r, '#6fae45', x, r * 0.75, z, 1, 0.85, 1);
  M.sphere(r * 0.7, '#86c45a', x + r * 0.45, r * 0.6, z - r * 0.2, 1, 0.85, 1);
  M.sphere(r * 0.65, '#5d9c3a', x - r * 0.4, r * 0.55, z + r * 0.3, 1, 0.85, 1);
}

// 나무 구덩이: 벽돌 위 정사각형 잔디 · 둘레 돌 턱 · 사방 낮은 철 펜스
function treePit(M, x, z, a) {
  const h = a / 2;
  M.box(a, 0.03, a, '#68b947', x, 0.05, z);
  for (const sd of [-1, 1]) { M.box(a + 0.08, 0.06, 0.06, '#bdbcb7', x, 0.05, z + sd * h); M.box(0.06, 0.06, a, '#bdbcb7', x + sd * h, 0.05, z); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.box(0.05, 0.34, 0.05, IRON, x + sx * h, 0.17, z + sz * h);
  for (const [ax, az, horiz] of [[0, -h, true], [0, h, true], [-h, 0, false], [h, 0, false]]) {
    for (const y of [0.12, 0.28]) M.box(horiz ? a : 0.025, 0.025, horiz ? 0.025 : a, IRON, x + ax, y, z + az);
    for (let t = -h + 0.14; t < h - 0.05; t += 0.14) M.box(0.02, 0.24, 0.02, IRON, x + (horiz ? t : ax), 0.16, z + (horiz ? az : t));
  }
}
