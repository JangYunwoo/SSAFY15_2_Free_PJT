// ============================================================
//  한강공원 모양 (hanParks.js · seoulMap.paintHanParks 의 틀 hanParkFrames 대로)
//  - 틀: 가운데 (cx, cz) · 강둑을 따라 u · 강 쪽 n · 깊이 D (dHan: 물가 1칸 → 강변도로 앞 D칸)
//  - 공통: 이름 안내판 · 자전거길 벤치·가로등 · 지도·검색 핀
//  - style: terrace 물가 곡선 계단(여의도) · amphi 반원 계단 광장(반포) · pool 야외 수영장(잠실)
//           willow 버드나무·돌 강둑(양화) · meadow 억새 들판·나무 데크(강서) · lawn 잔디밭 피크닉(광나루)
//  - 계단·데크는 발목 높이(0.25 아래)라 걷는 높이는 땅 그대로 · 파라솔·안내판 기둥만 장식 충돌체(나무·소품이 비킴)
// ============================================================
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { toonMat, rbox } from './toon.js';
import { signTexture } from './textures.js';
import { NX, HX, HZ, T } from './mapConst.js';

const STONE = '#e3ddd1', STONE_DK = '#cfc7b8', CONC = '#d8d6d0', WOOD = '#b98a5a', WOOD_DK = '#8a5f38', POLE = '#4c5560';
const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

export function buildHanParks(world) {
  const m = world.map, frames = (m.hanParkFrames || []).filter(Boolean);
  if (!frames.length) return;
  const M = new Merger();
  for (const f of frames) buildPark(world, m, f, M);
  if (!M.empty) world.scene.add(M.build(vcMat()));
}

function buildPark(world, m, f, M) {
  const r = rnd(f.tiles.length * 131 + f.id.length * 17);
  const P = (k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ];
  const U = (x, z) => (x - f.cx) * f.ux + (z - f.cz) * f.uz;
  const at = (u, n) => [f.cx + f.ux * u + f.nx * n, f.cz + f.uz * u + f.nz * n]; // 틀 좌표 → 섬 좌표 (n: 강 쪽 +)
  const ry = Math.atan2(f.ux, f.uz);   // 상자 길이 방향을 강둑(u)에 맞추는 회전 (box 의 z 축 → u)
  const face = Math.atan2(f.nx, f.nz); // 강을 바라봄
  const tiles = f.tiles.filter((k) => !m.viaduct?.[k]).map((k) => ({ k, x: P(k)[0], z: P(k)[1], d: m.dHan[k], t: m.tile[k], u: U(...P(k)) })); // 고가 밑은 비움 (상판 밑 기둥만)
  const deco = (x, z, rr) => world.addCollider({ type: 'c', x, z, r: rr, decor: true });

  // 공통: 자전거길(물가 2칸째) 따라 벤치·가로등 (6칸마다 · 모양마다 광장이 덮은 곳은 건너뜀)
  const path = tiles.filter((t) => t.d === 2 && t.t === T.PATH).sort((a, b) => a.u - b.u);
  let lastBench = -99, lastLamp = -99;
  for (const t of path) {
    if (t.u - lastLamp >= 7) {
      lastLamp = t.u;
      const [x, z] = [t.x - f.nx * 0.55, t.z - f.nz * 0.55];
      M.cyl(0.05, 0.07, 1.8, POLE, x, 0.9, z, 6); M.box(0.26, 0.06, 0.26, POLE, x, 1.82, z); M.sphere(0.12, '#fff3cf', x, 1.94, z);
      world.glowSpots?.push([x, 1.94, z, 2.2, '#ffb867', [x, z]]);
      deco(x, z, 0.12);
    } else if (t.u - lastBench >= 6) {
      lastBench = t.u;
      bench(M, t.x - f.nx * 0.55, t.z - f.nz * 0.55, face);
    }
  }

  const style = STYLES[f.style];
  if (style) style({ world, m, f, M, r, tiles, at, ry, face, deco });

  // 이름 안내판: 공원 안쪽 가장자리 가운데 (강변도로에서 보이게 안쪽을 봄 · 수영장은 파라솔 줄 옆으로 비켜)
  const [sx, sz] = at(f.style === 'pool' ? -7.5 : 0, -(f.D - 1.6)), board = new THREE.Mesh(rbox(2.4, 0.5, 0.08), toonMat({ map: signTexture(f.name, { w: 120, h: 24, size: 13, bg: '#2f7d4f', fg: '#ffffff' }) }));
  board.position.set(sx, 1.05, sz); board.rotation.y = face + Math.PI; world.scene.add(board);
  for (const s of [-1, 1]) { const [px, pz] = [sx + f.ux * s * 1.0, sz + f.uz * s * 1.0]; M.box(0.1, 1.2, 0.1, WOOD_DK, px, 0.6, pz); deco(px, pz, 0.1); }
  const a = { x: f.cx, z: f.cz, y: 1.2, hw: (f.u1 - f.u0) / 4, hd: f.D / 2 };
  world.landmarkPins?.push({ id: `park:${f.id}`, name: f.name, x: sx - f.nx * 0.8, z: sz - f.nz * 0.8, a });
}

function bench(M, x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry), off = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  M.box(0.9, 0.07, 0.32, WOOD, x, 0.36, z, ry);
  { const [bx, bz] = off(0, -0.15); M.box(0.9, 0.28, 0.06, WOOD, bx, 0.55, bz, ry); }
  for (const lx of [-0.38, 0.38]) { const [lx2, lz2] = off(lx, 0); M.box(0.07, 0.36, 0.3, WOOD_DK, lx2, 0.18, lz2, ry); }
}

const STYLES = {
  // 여의도: 물가 칸마다 강 쪽으로 내려가는 세 단 계단 + 광장 위 물결 모양 앉음벽 (나무 상판)
  terrace({ f, M, tiles, ry }) {
    for (const t of tiles.filter((q) => q.d === 1)) for (let i = 0; i < 3; i++) {
      const o = 0.33 - i * 0.33, h = 0.05 + i * 0.06;
      M.box(0.34, h, 1.02, i % 2 ? STONE_DK : CONC, t.x + f.nx * o, h / 2, t.z + f.nz * o, ry); // 상자 x 축 = 강 쪽 n · z 축 = 강둑 u
    }
    const us = tiles.map((t) => t.u), u0 = Math.min(...us) + 1, u1 = Math.max(...us) - 1;
    for (let u = u0; u < u1; u += 0.3) {
      const n = -2.2 + 0.7 * Math.sin(u * 0.6), [x, z] = [f.cx + f.ux * u + f.nx * (n + f.D / 2), f.cz + f.uz * u + f.nz * (n + f.D / 2)];
      if (!tiles.some((t) => Math.abs(t.x - x) < 0.5 && Math.abs(t.z - z) < 0.5 && t.d <= 3)) continue;
      M.box(0.42, 0.2, 0.34, CONC, x, 0.1, z, ry); M.box(0.44, 0.04, 0.34, WOOD, x, 0.22, z, ry);
    }
  },
  // 반포: 강가 가운데 둥근 무대 광장 + 안쪽으로 올라가는 반원 계단 여섯 단 (강을 바라봄)
  amphi({ f, M, tiles, at, face }) {
    const edge = tiles.filter((t) => t.d === 1 && Math.abs(t.u) < 2);
    const [ax, az] = edge.length ? [edge.reduce((s, t) => s + t.x, 0) / edge.length, edge.reduce((s, t) => s + t.z, 0) / edge.length] : at(0, f.D / 2);
    const [cx, cz] = [ax - f.nx * 1.8, az - f.nz * 1.8];
    M.cyl(1.5, 1.5, 0.03, '#b9b2a6', cx, 0.015, cz, 28); M.cyl(1.0, 1.0, 0.035, '#a59e92', cx, 0.02, cz, 28);
    for (let i = 0; i < 6; i++) {
      const R = 2.0 + i * 0.55, h = 0.04 + i * 0.035, n = Math.ceil(R * 5);
      for (let j = 0; j <= n; j++) {
        const a = -Math.PI / 2 + (Math.PI * j) / n, dir = face + Math.PI + a; // 강 반대쪽 반원
        const x = cx + Math.sin(dir) * R, z = cz + Math.cos(dir) * R;
        M.box((Math.PI * R) / n + 0.04, h, 0.5, i % 2 ? STONE : STONE_DK, x, h / 2, z, dir);
      }
    }
  },
  // 잠실: 물놀이장 (넓은 얕은 물 + 둥근 아기 풀 · 하얀 테두리 · 파란 바닥) + 파라솔 줄 · 선베드
  pool({ world, f, M, at, ry, deco, r }) {
    const nC = -(f.D / 2 + 0.3);
    const basin = (u, n, w, d, round) => {
      const [x, z] = at(u, n);
      if (round) { M.cyl(w / 2 + 0.15, w / 2 + 0.15, 0.1, '#ffffff', x, 0.05, z, 24); M.cyl(w / 2, w / 2, 0.11, '#5fc8e8', x, 0.06, z, 24); return; }
      M.box(d + 0.3, 0.1, w + 0.3, '#ffffff', x, 0.05, z, ry); // 길이 w 는 강둑(u) 따라 · 폭 d 는 강 쪽(n)
      M.box(d, 0.11, w, '#5fc8e8', x, 0.06, z, ry);
      for (let i = 1; i < 4; i++) { const [lx, lz] = at(u, n - d / 2 + (d * i) / 4); M.box(0.04, 0.115, w - 0.2, '#e8f8ff', lx, 0.061, lz, ry); } // 레인 줄
    };
    basin(-1.2, nC + 0.3, 7, 2.4, false);
    basin(3.9, nC - 0.6, 1.8, 0, true);
    // 미끄럼틀 (아기 풀 옆)
    { const [x, z] = at(5.3, nC - 1.5); M.box(0.5, 1.0, 0.5, '#ffd23f', x, 0.5, z); M.box(0.4, 0.06, 1.4, '#ff6b6b', x, 0.55, z + 0.6, 0, 0.6); deco(x, z, 0.3); }
    // 파라솔 + 선베드 (풀 둘레 광장)
    let i = 0;
    for (let u = -5.5; u <= 5.5; u += 1.6) for (const n of [nC + 2.0, nC - 1.7]) {
      if (u > 2.6 && n < nC) continue;
      const [x, z] = at(u + (r() - 0.5) * 0.3, n), c = i++ % 2 ? '#2f6fd8' : '#ffd23f';
      M.cyl(0.03, 0.03, 1.3, '#f4f1ea', x, 0.65, z, 6); M.geom(new THREE.ConeGeometry(0.75, 0.32, 10).toNonIndexed(), c, x, 1.4, z);
      const [bx, bz] = at(u + 0.45, n); M.box(0.8, 0.08, 0.32, i % 3 ? '#ffffff' : '#9fd8f5', bx, 0.18, bz, ry);
      deco(x, z, 0.08);
    }
    void world;
  },
  // 양화: 물가 돌 강둑 (납작한 회색 돌) + 강둑 따라 버드나무 (늘어진 가지)
  willow({ f, M, tiles, r, deco }) {
    for (const t of tiles.filter((q) => q.d === 1)) for (let i = 0; i < 3; i++) {
      const x = t.x + (r() - 0.5) * 0.8 + f.nx * 0.2, z = t.z + (r() - 0.5) * 0.8 + f.nz * 0.2, s = 0.18 + r() * 0.16;
      M.sphere(s, ['#a7a39b', '#8f8b84', '#bcb7ae'][i], x, s * 0.35, z, 1.2, 0.6, 1);
    }
    const spots = tiles.filter((q) => q.d === 3 && q.t === T.GRASS).sort((a, b) => a.u - b.u);
    let last = -99;
    for (const t of spots) {
      if (t.u - last < 3.2) continue;
      last = t.u;
      willowTree(M, t.x, t.z, 0.9 + r() * 0.3, r);
      deco(t.x, t.z, 0.3);
    }
  },
  // 강서: 억새·갈대 들판 (잔디 칸마다 키 큰 풀 무더기) + 굽은 산책로 위 나무 데크
  meadow({ f, M, tiles, r, ry }) {
    const reed = new THREE.ConeGeometry(0.045, 1, 4).toNonIndexed();
    for (const t of tiles) {
      if (t.t === T.PATH && t.d >= 3) { // 나무 데크 + 판자 이음선 (강둑 따라)
        M.box(1.0, 0.06, 1.0, WOOD, t.x, 0.03, t.z, ry);
        for (let i = -1; i <= 1; i++) M.box(0.04, 0.065, 1.0, WOOD_DK, t.x + f.nx * i * 0.33, 0.035, t.z + f.nz * i * 0.33, ry);
        continue;
      }
      if (t.t !== T.GRASS || t.d < 2) continue;
      for (let i = 0; i < 6; i++) {
        const x = t.x + (r() - 0.5) * 0.9, z = t.z + (r() - 0.5) * 0.9, h = 0.45 + r() * 0.5;
        M.geom(reed, r() < 0.5 ? '#c9c37a' : '#a7b864', x, h / 2, z, r() * 3, 1, h, 1, (r() - 0.5) * 0.3, (r() - 0.5) * 0.3);
        if (r() < 0.35) M.sphere(0.07, '#efe6c8', x, h + 0.02, z, 1, 1.8, 1); // 억새 이삭
      }
    }
  },
  // 광나루: 잔디밭 피크닉 (작은 돔 텐트 · 돗자리)
  lawn({ M, tiles, r, deco }) {
    const lawn = tiles.filter((t) => t.t === T.GRASS && t.d >= 3);
    for (let i = 0; i < Math.min(8, Math.floor(lawn.length / 14)); i++) {
      const t = lawn[Math.floor(r() * lawn.length)], c = ['#ffd23f', '#5bc0eb', '#ff8fb1', '#7cc35c'][i % 4];
      if (i % 2) { M.sphere(0.45, c, t.x, 0, t.z, 1.1, 0.75, 0.9); deco(t.x, t.z, 0.4); }
      else M.box(1.0, 0.02, 0.8, c, t.x, 0.012, t.z, r() * 3);
    }
  },
};

function willowTree(M, x, z, s, r) {
  M.cyl(0.08 * s, 0.12 * s, 1.5 * s, '#7a5a3a', x, 0.75 * s, z, 6);
  M.sphere(0.7 * s, '#8fbf5a', x, 1.75 * s, z, 1, 0.7, 1);
  const twig = new THREE.ConeGeometry(0.09 * s, 1, 4).toNonIndexed();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + r() * 0.3, R = 0.55 * s + r() * 0.15, L = (0.9 + r() * 0.5) * s;
    M.geom(twig, i % 2 ? '#9ccc65' : '#b5d97a', x + Math.cos(a) * R, 1.75 * s - L / 2, z + Math.sin(a) * R, 0, 1, L, 1, Math.PI, 0); // 아래로 늘어진 가지
  }
}
