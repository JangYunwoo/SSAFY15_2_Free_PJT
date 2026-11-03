// ============================================================
//  🐟 노량진 수산시장 안 소품 디테일 (noryangjinInterior.js 가 부름)
//   얼음 진열대: 잘게 부순 얼음 둔덕 · 생선 밑 잎 장식 · 꽂아 둔 가격 팻말 · 얼음 삽
//   활어 수조: 바닥 자갈 · 바위 · 해초 · 공기돌 거품줄 · 뜰채
//   매입 카운터(캐셔): 금전등록기 · 카드 단말기 · 저울 숫자판 · 영수증 · 비닐봉지 걸이 · 동전 접시
//   매입상 뒤: 얼음통 얼음 둔덕 · 어상자 위 얼음과 생선
//   회 뜨는 곳: 도마 위 생선 · 칼 · 무채 깐 회 접시(부채꼴 회 · 깻잎 · 고추냉이 · 레몬) · 간장 종지 · 개수대 · 수건 · 포장 용기
//  섬 꽃밭 · 나무처럼 작은 조각을 Merger 로 정점색 한 덩어리로 합쳐 그림 한 번에 그린다 (조각마다 메시를 만들지 않음).
//  걷기 판정(marketNavigation.js 충돌 상자)은 바꾸지 않는다 — 모든 소품은 진열대 · 수조 · 카운터 · 손질대 위에만 놓인다.
// ============================================================
import * as THREE from 'three';

// 늘 같은 배치가 나오게 자리마다 정한 난수
export function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const ICE = new THREE.OctahedronGeometry(1, 0);            // 부순 얼음 한 조각 (각진 덩어리 · 면 8개라 수천 개를 깔아도 가벼움)
const PEBBLE = new THREE.IcosahedronGeometry(1, 1);        // 자갈 · 바위 (조금 둥글게)
const LEAF = new THREE.OctahedronGeometry(1, 0);           // 잎 (납작하게 눌러 씀 · 꽃 키트 잎과 같은 결)
const ICE_COLORS = ['#f4fbfd', '#e3f3f8', '#ffffff', '#d4ecf3', '#eaf6f9'];
const P = true; // Merger.box plain: 하늘색 얇은 판을 창문으로 바꾸지 않음

// 얼음 둔덕: (x0..x1, z0..z1) 직사각형 위를 부순 얼음으로 덮음. y = 바닥 높이, hump = 가운데가 솟는 높이
export function iceBed(M, r, { x0, x1, z0, z1, y, size = 0.075, hump = 0.05, density = 0.7 }) {
  const w = x1 - x0, d = z1 - z0, n = Math.round((w * d) / (size * size) * density);
  for (let i = 0; i < n; i++) {
    const u = r(), v = r(), x = x0 + u * w, z = z0 + v * d;
    const k = Math.sin(Math.PI * u) * Math.sin(Math.PI * v); // 가운데가 높게
    const s = size * (0.55 + r() * 0.6);
    M.geom(ICE, ICE_COLORS[(r() * ICE_COLORS.length) | 0], x, y + k * hump + s * 0.35, z, r() * 6, s, s * (0.6 + r() * 0.4), s, r() * 6, r() * 6);
  }
}

// ---------- 얼음 진열대 ----------
//  생선 자리(fishSpots: [{ x, z, yaw }])마다 밑에 잎 두 장, 옆에 가격 팻말
export function iceDisplayDetails(M, { x, z, w, h, d, fishSpots, seed = 1 }) {
  const r = seeded(seed);
  // 얼음판 위 전체를 부순 얼음으로 (가운데 흰 둔덕 줄은 더 높게)
  // 생선(높이 h + 0.13)이 얼음 위에 얹혀 보이게 낮고 잘게
  iceBed(M, r, { x0: x - w / 2 + 0.2, x1: x + w / 2 - 0.2, z0: z - d / 2 + 0.2, z1: z + d / 2 - 0.2, y: h + 0.04, size: 0.075, hump: 0.02, density: 0.6 });
  iceBed(M, r, { x0: x - w * 0.16, x1: x + w * 0.16, z0: z - d / 2 + 0.3, z1: z + d / 2 - 0.3, y: h + 0.16, size: 0.075, hump: 0.04, density: 0.65 });
  for (const { x: fx, z: fz, yaw } of fishSpots) {
    // 생선 밑 잎 장식 (머리 쪽으로 두 장 · 조릿대 잎처럼)
    for (const k of [-1, 1]) M.geom(LEAF, k > 0 ? '#5f9f45' : '#4f8d3a', fx + Math.cos(yaw) * 0.12, h + 0.105, fz - Math.sin(yaw) * 0.12, yaw + k * 0.35, 0.2, 0.012, 0.06);
    // 가격 팻말: 얼음에 꽂은 막대 + 흰 판 (빨간 띠)
    const px = fx - Math.sin(yaw) * 0.22, pz = fz - Math.cos(yaw) * 0.22;
    M.box(0.012, 0.16, 0.012, '#d8c7a3', px, h + 0.16, pz, 0, 0, 0, P);
    M.box(0.17, 0.1, 0.012, '#ffffff', px, h + 0.27, pz, yaw, 0, 0, P);
    M.box(0.17, 0.022, 0.014, '#e0523f', px, h + 0.31, pz, yaw, 0, 0, P);
  }
  // 얼음 삽 (한쪽 끝에 꽂혀 있음)
  const sx = x + w * 0.3, sz = z + d / 2 - 0.35;
  M.box(0.16, 0.02, 0.2, '#c9d4d8', sx, h + 0.17, sz, 0.3, 0.5, 0, P);
  M.cyl(0.014, 0.014, 0.34, '#3f8cb5', sx + 0.02, h + 0.33, sz + 0.12, 8);
}

// ---------- 활어 수조 ----------
//  x · z 수조 가운데, w · d 수조 크기, bottom 물 바닥 높이, top 물 위 높이, side 수조가 붙은 벽 쪽 (-1 왼벽 · 1 오른벽 · 통로는 -side 쪽)
export function tankDetails(M, { x, z, w, d, bottom, top, side, seed = 1 }) {
  const r = seeded(seed), iw = w - 0.2, id = d - 0.2;
  // 바닥 자갈 (작고 둥근 돌 여러 색)
  const gravel = ['#d9cbb0', '#c8b996', '#b8ab90', '#e6dcc6', '#a99d86'];
  const n = Math.round(iw * id * 80); // 잔자갈 (각진 조각을 납작하게 · 가볍게)
  for (let i = 0; i < n; i++) {
    const s = 0.014 + r() * 0.016;
    M.geom(ICE, gravel[(r() * gravel.length) | 0], x - iw / 2 + r() * iw, bottom + s * 0.4, z - id / 2 + r() * id, r() * 6, s, s * 0.55, s, r() * 6, r() * 6);
  }
  // 바위 두세 개 (벽 쪽에 기대어)
  for (let i = 0; i < 3; i++) {
    const s = 0.13 + r() * 0.1, bz = z - id / 2 + 0.3 + i * (id - 0.6) / 2 + (r() - 0.5) * 0.3;
    M.geom(PEBBLE, i % 2 ? '#7f8a8c' : '#6c7779', x + side * (iw / 2 - s * 0.9), bottom + s * 0.55, bz, r() * 6, s * 1.2, s, s);
  }
  // 해초: 바위 옆에서 위로 흔들리듯 휘어 오르는 잎 몇 줄기
  for (let i = 0; i < 4; i++) {
    const bx = x + side * (iw / 2 - 0.22 - r() * 0.15), bz = z - id / 2 + 0.25 + r() * (id - 0.5);
    let yy = bottom + 0.02;
    for (let k = 0; k < 5; k++) {
      const len = 0.12, sway = Math.sin(k * 1.3 + i) * 0.04;
      M.geom(LEAF, k % 2 ? '#3f8f4a' : '#4ea257', bx + sway, yy + len / 2, bz, i, 0.035, len * 0.6, 0.012, 0, sway * 4);
      yy += len * 0.9;
      if (yy > top - 0.2) break;
    }
  }
  // 공기돌 + 거품 줄 (뒤쪽 모서리에서 위로)
  const ax = x + side * (iw / 2 - 0.12), az = z + id / 2 - 0.15;
  M.cyl(0.03, 0.035, 0.05, '#8a8f93', ax, bottom + 0.03, az, 8);
  for (let y = bottom + 0.1, i = 0; y < top - 0.05; y += 0.07 + r() * 0.05, i++) M.sphere(0.012 + r() * 0.012, '#ffffff', ax + Math.sin(i * 1.7) * 0.02, y, az + Math.cos(i * 1.3) * 0.02);
  M.cyl(0.006, 0.006, top - bottom, '#cfd8da', ax + 0.03, (top + bottom) / 2, az + 0.03, 6);
  // 뜰채: 수조 테두리에 걸쳐 둔 자루 + 둥근 그물 테
  const nx = x + side * (w / 2 - 0.2), nz = z - d / 2 + 0.45;
  M.box(0.025, 0.025, 0.7, '#e8b84a', nx, top + 0.14, nz + 0.2, 0, -0.35, 0, P);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; M.box(0.02, 0.02, 0.06, '#2f5d7a', nx + Math.cos(a) * 0.1, top + 0.03, nz - 0.2 + Math.sin(a) * 0.1, -a, 0, 0, P); }
}

// ---------- 매입 카운터 (캐셔) ----------
//  x · z 카운터 가운데, w · d 크기, h 윗면 높이. 손님 쪽 = +z
export function cashierDetails(M, { x, z, w, d, h }) {
  // 금전등록기: 몸통 · 비스듬한 화면 · 숫자 단추 · 돈 서랍 줄
  const rx = x - 0.25, rz = z + 0.05;
  M.box(0.5, 0.16, 0.42, '#e9ecef', rx, h + 0.13, rz);
  M.box(0.5, 0.025, 0.02, '#9aa5ab', rx, h + 0.11, rz + 0.21, 0, 0, 0, P);
  M.box(0.34, 0.2, 0.04, '#2f5d7a', rx, h + 0.32, rz - 0.12, 0, -0.35, 0, P);
  M.box(0.28, 0.13, 0.01, '#9fe3c8', rx, h + 0.33, rz - 0.095, 0, -0.35, 0, P);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) M.box(0.05, 0.015, 0.04, j === 3 ? '#ffd34d' : '#ffffff', rx - 0.12 + j * 0.075, h + 0.215, rz + 0.02 + i * 0.045, 0, 0, 0, P);
  // 카드 단말기
  M.box(0.1, 0.035, 0.17, '#33393d', rx + 0.4, h + 0.07, rz + 0.18);
  M.box(0.07, 0.006, 0.06, '#7fc4e8', rx + 0.4, h + 0.09, rz + 0.13, 0, 0, 0, P);
  // 영수증 말이 (등록기 옆)
  M.cyl(0.04, 0.04, 0.09, '#fffdf5', rx - 0.33, h + 0.1, rz - 0.08, 10);
  M.box(0.07, 0.003, 0.12, '#fffdf5', rx - 0.33, h + 0.06, rz + 0.02, 0, 0, 0, P);
  // 동전 접시 (손님 쪽)
  M.cyl(0.1, 0.08, 0.025, '#3f8cb5', x + 0.35, h + 0.065, z + d / 2 - 0.2, 14);
  for (const [dx, dz] of [[-0.03, 0], [0.03, 0.02], [0, -0.03]]) M.cyl(0.02, 0.02, 0.006, '#e5c26a', x + 0.35 + dx, h + 0.082, z + d / 2 - 0.2 + dz, 10);
  // 저울 숫자판 (기존 저울 앞에 빨간 숫자)
  M.box(0.22, 0.06, 0.012, '#1d2327', x + 1.25, h + 0.12, z + 0.3, 0, 0, 0, P);
  for (let i = 0; i < 4; i++) M.box(0.03, 0.035, 0.004, '#ff5a4a', x + 1.17 + i * 0.05, h + 0.12, z + 0.307, 0, 0, 0, P);
  // 비닐봉지 걸이 (카운터 끝)
  const bx = x - w / 2 + 0.25;
  M.cyl(0.012, 0.012, 0.45, '#9aa5ab', bx, h + 0.27, z - 0.1, 8);
  M.box(0.28, 0.02, 0.02, '#9aa5ab', bx + 0.1, h + 0.49, z - 0.1, 0, 0, 0, P);
  for (let i = 0; i < 5; i++) M.box(0.2, 0.26, 0.005, i % 2 ? '#f3f7f8' : '#e9f3f6', bx + 0.12, h + 0.35, z - 0.1 + 0.006 * i, 0, 0, 0.02 * i, P);
}

// 매입상 뒤 얼음통 위 얼음 둔덕 · 어상자 맨 위 칸 얼음 (생선 자리는 interior 가 makeSeaFishModel 로 올림)
export function buyerBackDetails(M, { bin, crates, topY }) {
  const r = seeded(77);
  iceBed(M, r, { x0: bin.x - bin.w / 2 + 0.1, x1: bin.x + bin.w / 2 - 0.1, z0: bin.z - bin.d / 2 + 0.1, z1: bin.z + bin.d / 2 - 0.1, y: bin.h + 0.02, size: 0.09, hump: 0.12, density: 0.65 });
  for (const zz of crates.rowsZ) iceBed(M, r, { x0: crates.x - crates.w / 2 + 0.12, x1: crates.x + crates.w / 2 - 0.12, z0: zz - 0.38, z1: zz + 0.38, y: topY(zz), size: 0.06, hump: 0.02, density: 0.75 });
}

// ---------- 회 뜨는 곳 ----------
//  x · z 손질대 가운데, w · d 크기, h 윗면 높이. 손님 쪽 = +z, 손질하는 사람은 -z 쪽에 섬
export function filletDetails(M, { x, z, w, d, h, seed = 1 }) {
  const r = seeded(seed);
  // 칼: 도마 위 비스듬히 (스테인리스 날 + 나무 손잡이)
  M.box(0.34, 0.008, 0.05, '#dfe6e8', x - 0.12, h + 0.075, z + 0.2, 0.25, 0, 0, P);
  M.box(0.14, 0.022, 0.03, '#5a3b26', x + 0.11, h + 0.08, z + 0.14, 0.25, 0, 0, P);
  // 회 접시: 기존 흰 접시 위를 다시 꾸밈 — 무채 둔덕 · 깻잎 · 부채꼴로 겹친 회 · 고추냉이 · 레몬
  const px = x + 0.75, pz = z, py = h + 0.05;
  for (let i = 0; i < 60; i++) M.box(0.006, 0.006, 0.08, '#fbfbf4', px - 0.18 + r() * 0.16, py + 0.012 + r() * 0.025, pz - 0.12 + r() * 0.24, r() * 3, 0, r() * 0.4, P); // 무채
  for (const k of [-1, 1]) M.geom(LEAF, '#3f8f4a', px - 0.1, py + 0.04, pz + k * 0.06, k * 0.6, 0.08, 0.006, 0.05);
  const slices = [['#f2a08e', 7], ['#fbe9dd', 6]]; // 연어색 · 흰살
  slices.forEach(([color, n], row) => {
    for (let i = 0; i < n; i++) {
      const a = -0.9 + (i / (n - 1)) * 1.8, rr = 0.16 - row * 0.07;
      M.box(0.075, 0.012, 0.035, color, px + 0.02 + Math.cos(a) * rr * 0.6, py + 0.025 + i * 0.003 + row * 0.01, pz + Math.sin(a) * rr, -a, 0, 0.25, P);
    }
  });
  M.sphere(0.022, '#9ccc5a', px + 0.2, py + 0.03, pz + 0.18, 1.2, 0.6, 1.2); // 고추냉이
  M.cyl(0.03, 0.03, 0.006, '#ffe066', px + 0.22, py + 0.03, pz - 0.18, 12); // 레몬 한 조각
  // 간장 종지
  M.cyl(0.05, 0.04, 0.025, '#ffffff', px - 0.3, h + 0.065, pz + 0.32, 14);
  M.cyl(0.04, 0.04, 0.004, '#4a2a18', px - 0.3, h + 0.078, pz + 0.32, 14);
  // 포장 용기 더미 (투명 뚜껑 회 용기)
  for (let i = 0; i < 4; i++) M.box(0.28, 0.035, 0.2, i % 2 ? '#2b2b2b' : '#333333', x + w / 2 - 0.2, h + 0.04 + i * 0.038, z - 0.3, 0, 0, 0, P);
  // 개수대 + 수도꼭지 (왼쪽 끝)
  const sx = x - w / 2 + 0.25;
  M.box(0.36, 0.03, 0.5, '#b9c6ca', sx, h + 0.02, z, 0, 0, 0, P);
  M.box(0.3, 0.012, 0.42, '#8fb7c4', sx, h + 0.04, z, 0, 0, 0, P);
  M.cyl(0.018, 0.018, 0.3, '#cfd8da', sx, h + 0.17, z - 0.3, 8);
  M.box(0.03, 0.03, 0.16, '#cfd8da', sx, h + 0.31, z - 0.23, 0, 0, 0, P);
  // 앞쪽 모서리에 걸쳐 둔 수건 (손님 쪽으로 늘어짐)
  M.box(0.3, 0.012, 0.16, '#f6f1e3', x - 0.55, h + 0.02, z + d / 2 - 0.06, 0, 0, 0, P);
  M.box(0.3, 0.2, 0.012, '#f6f1e3', x - 0.55, h - 0.08, z + d / 2 + 0.01, 0, 0, 0, P);
  for (let i = 0; i < 3; i++) M.box(0.3, 0.012, 0.014, '#7fb4cc', x - 0.55, h - 0.04 - i * 0.05, z + d / 2 + 0.018, 0, 0, 0, P);
}
