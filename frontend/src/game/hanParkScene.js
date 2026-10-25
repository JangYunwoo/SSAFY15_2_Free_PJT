// ============================================================
//  한강공원 모양 (hanParks.js · seoulMap.paintHanParks 의 틀 hanParkFrames 대로)
//  - 틀: 가운데 (cx, cz) · 강둑을 따라 u · 강 쪽 n · 깊이 D (dHan: 물가 1칸 → 강변도로 앞 D칸)
//  - 공통: 자전거길 벤치(앉을 만한 크기)·가로등 · 지도·검색 핀 (이름 팻말은 세우지 않음)
//  - style: terrace 물가 곡선 계단(여의도) · amphi 반원 계단 광장(반포) · pool 야외 수영장(잠실)
//           willow 버드나무·돌 강둑(양화) · meadow 억새 들판·나무 데크(강서) · poplar 탁 트인 잔디밭·미루나무 줄(광나루)
//           nanji 잔디·캠핑장·습지 연못(난지) · ttukseom 음악분수·자벌레 전망대(뚝섬)
//  - 계단·데크는 발목 높이(0.25 아래)라 걷는 높이는 땅 그대로 · 파라솔 기둥 등은 장식 충돌체(나무·소품이 비킴)
// ============================================================
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { NX, HX, HZ, T } from './mapConst.js';
import { benchSpot, BENCH_W } from './props.js';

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
      bench(M, t.x - f.nx * 0.55, t.z - f.nz * 0.55, face, world);
    }
  }

  const style = STYLES[f.style];
  if (style) style({ world, m, f, M, r, tiles, at, ry, face, deco });

  // 이름 팻말은 세우지 않음 · 지도·검색 핀만 (공원 가운데, 마른 땅)
  const dry = (x, z) => { const k = m.i(...m.t(x, z)); return m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE; };
  const [sx, sz] = [0, 0.5, -0.5, 1, -1].map((dn) => at(0, -(f.D / 2) + dn)).find(([x, z]) => dry(x, z)) || at(0, -(f.D / 2));
  const a = { x: f.cx, z: f.cz, y: 1.2, hw: (f.u1 - f.u0) / 4, hd: f.D / 2 };
  world.landmarkPins?.push({ id: `park:${f.id}`, name: f.name, x: sx, z: sz, a });
}

// 벤치: 두 사람이 나란히 앉는 크기 (앉는 판 높이 0.45 · 폭 BENCH_W · 등받이 · 팔걸이) · 가까이 가서 E 로 앉음 (props.benchSpot)
export function bench(M, x, z, ry, world) {
  const c = Math.cos(ry), s = Math.sin(ry), off = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c], W = BENCH_W, E = W / 2 - 0.07;
  for (const lz of [-0.12, 0.06, 0.24]) { const [bx, bz] = off(0, lz); M.box(W, 0.07, 0.16, WOOD, bx, 0.45, bz, ry); } // 앉는 판 세 줄
  for (const y of [0.68, 0.88]) { const [bx, bz] = off(0, -0.26); M.box(W, 0.14, 0.06, WOOD, bx, y, bz, ry); } // 등받이 두 줄
  world?.interactables?.push(benchSpot(x, z, ry, 0.45, [-0.42, 0.42]));
  for (const lx of [-E, E]) {
    const [fx, fz] = off(lx, 0.05); M.box(0.08, 0.45, 0.5, WOOD_DK, fx, 0.225, fz, ry); // 다리
    const [ax, az] = off(lx, 0.02); M.box(0.08, 0.06, 0.5, WOOD_DK, ax, 0.62, az, ry);  // 팔걸이
    const [px, pz] = off(lx, -0.26); M.box(0.08, 0.95, 0.07, WOOD_DK, px, 0.475, pz, ry); // 등받이 기둥
  }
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
  pool({ world, f, M, deco, r, tiles }) {
    // 강둑 방향 틀: 물가 칸(d = 1)들이 늘어선 방향 (공원 틀 u 가 강둑과 비스듬해 파라솔 줄이 탄천 위로 나가던 것) · n 은 강 쪽
    const wet = tiles.filter((t) => t.d === 1), mx = wet.reduce((a, t) => a + t.x, 0) / wet.length, mz = wet.reduce((a, t) => a + t.z, 0) / wet.length;
    let sxx = 0, sxz = 0, szz = 0; for (const t of wet) { sxx += (t.x - mx) ** 2; sxz += (t.x - mx) * (t.z - mz); szz += (t.z - mz) ** 2; }
    const th = 0.5 * Math.atan2(2 * sxz, sxx - szz); let ux = Math.cos(th), uz = Math.sin(th), nx = -uz, nz = ux;
    if (nx * f.nx + nz * f.nz < 0) { nx = -nx; nz = -nz; }
    const at = (u, n) => [f.cx + ux * u + nx * n, f.cz + uz * u + nz * n], ry = Math.atan2(ux, uz);
    const onPark = (x, z) => tiles.some((t) => Math.abs(t.x - x) < 0.5 && Math.abs(t.z - z) < 0.5); // 공원 땅 위만 (탄천·강 위엔 안 놓음)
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
      if (!onPark(x, z) || !onPark(...at(u + 0.45, n))) continue;
      M.cyl(0.03, 0.03, 1.3, '#f4f1ea', x, 0.65, z, 6); M.geom(new THREE.ConeGeometry(0.75, 0.32, 10).toNonIndexed(), c, x, 1.4, z);
      const [bx, bz] = at(u + 0.45, n); M.box(0.8, 0.08, 0.32, i % 3 ? '#ffffff' : '#9fd8f5', bx, 0.18, bz, ry);
      deco(x, z, 0.08);
    }
    void world;
  },
  // 양화: 물가 돌 강둑 (납작한 회색 돌) + 강둑 따라 버드나무 (늘어진 가지)
  // 양화: 바닥은 잔디 · 물가를 따라 크고 작은 돌을 쌓은 돌 강둑 · 바로 안쪽에 강을 따라 이어지는 연회색 산책로 (매끈한 띠)
  //  크고 작은 나무(버드나무 · 둥근 나무)를 자연스럽게 섞어 심음 · 벤치·보도블록 없음 (seoulMap 이 길 칸을 잔디로)
  willow({ world, m, f, M, tiles, r, deco }) {
    // 돌 강둑: 물가 칸마다 물 쪽 가장자리에 둥근 다면체 돌 여럿 (물에 반쯤 잠긴 큰 돌 + 위에 작은 돌)
    const rock = new THREE.DodecahedronGeometry(1, 0), ROCK = ['#a7a39b', '#8f8b84', '#bcb7ae', '#9b978f'];
    const wet = (x, z) => { const k = m.i(...m.t(x, z)); return m.tile[k] === T.WATER; };
    for (const t of tiles.filter((q) => q.d === 1)) for (let i = 0; i < 6; i++) {
      const a = (r() - 0.5) * 0.95, x = t.x + f.ux * a + f.nx * (0.25 + r() * 0.35), z = t.z + f.uz * a + f.nz * (0.25 + r() * 0.35), s = i < 3 ? 0.24 + r() * 0.14 : 0.12 + r() * 0.08;
      M.geom(rock, ROCK[(i + (t.k & 3)) % 4], x, i < 3 ? s * 0.1 - 0.12 : s * 0.55, z, r() * 6, s * 1.25, s * 0.8, s, r() * 0.5, r() * 0.5);
    }
    // 돌 강둑이 물 쪽 끝까지 이어지게 물가 바로 밖 물 위에도 반쯤 잠긴 돌 한 줄
    for (const t of tiles.filter((q) => q.d === 1)) { const x = t.x + f.nx * 0.85, z = t.z + f.nz * 0.85; if (wet(x, z)) { const s = 0.26 + r() * 0.1; M.geom(rock, ROCK[t.k % 4], x, -0.3, z, r() * 6, s * 1.3, s * 0.8, s); } }
    // 연회색 산책로: 물가 둘째 칸(d=2) 가운데를 u 순서로 이은 선을 부드럽게 · 폭 1칸 띠 (가장자리 연석 살짝 진하게)
    const band = tiles.filter((q) => q.d === 2), line = [];
    for (let u = f.u0; u <= f.u1; u += 0.5) {
      const near = band.filter((q) => Math.abs(q.u - u) < 0.75);
      if (!near.length) continue;
      line.push([near.reduce((a, q) => a + q.x, 0) / near.length, near.reduce((a, q) => a + q.z, 0) / near.length]);
    }
    const sm = line.map((_, i) => { const w = line.slice(Math.max(0, i - 2), i + 3); return [w.reduce((a, p) => a + p[0], 0) / w.length, w.reduce((a, p) => a + p[1], 0) / w.length]; });
    for (let i = 0; i < sm.length - 1; i++) {
      const [ax, az] = sm[i], [bx, bz] = sm[i + 1], len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(bx - ax, bz - az);
      if (len < 0.05 || len > 2) continue;
      M.box(1.0, 0.035, len + 0.06, '#d9dbd8', (ax + bx) / 2, 0.018, (az + bz) / 2, ry);
      for (const sg of [-1, 1]) M.box(0.07, 0.045, len + 0.06, '#bfc3c0', (ax + bx) / 2 + Math.cos(ry) * sg * 0.52, 0.022, (az + bz) / 2 - Math.sin(ry) * sg * 0.52, ry);
    }
    const onWalk = (x, z, d) => sm.some(([px, pz]) => Math.hypot(px - x, pz - z) < d);
    // 나무: 산책로 안쪽 잔디에 크고 작은 버드나무·둥근 나무를 엇갈려 (간격 1.8칸 안팎 · 강변도로 쪽 끝 칸은 비움)
    const spots = tiles.filter((q) => q.d >= 3 && q.d <= f.D - 1 && q.t === T.GRASS).sort((a, b) => a.u - b.u || a.d - b.d), placed = [];
    for (const t of spots) {
      const x = t.x + (r() - 0.5) * 0.6, z = t.z + (r() - 0.5) * 0.6;
      if (r() < 0.35 || onWalk(x, z, 1.1) || placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1.8 + r() * 0.6)) continue;
      placed.push([x, z]);
      if (r() < 0.5) willowTree(M, x, z, 0.75 + r() * 0.5, r);
      else world.treeList.push({ x, z, kind: 'round', s: 0.6 + r() * 0.45, ry: r() * 3 });
      deco(x, z, 0.3);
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
  // 난지: 넓은 잔디 + 캠핑장(돔 텐트·바비큐 그릴·나무 탁자) + 습지 연못(갈대·나무 데크)
  nanji({ world, f, M, tiles, at, ry, r, deco }) {
    const lawn = tiles.filter((t) => t.t === T.GRASS && t.d >= 3);
    const span = f.u1 - f.u0, camp = (t) => t.u > f.u0 + span * 0.55 && t.u < f.u1 - 2, pondU = f.u0 + span * 0.25, pondN = -(f.D * 0.5);
    let n = 0;
    for (const t of lawn.filter(camp)) {
      if (r() > 0.22 || n > 16) continue;
      const c = ['#ff8a3d', '#ffd23f', '#5bc0eb', '#7cc35c', '#ff6b6b'][n % 5];
      if (n % 3 === 2) { M.cyl(0.18, 0.14, 0.32, '#3f3f46', t.x, 0.16, t.z, 10); M.box(0.42, 0.03, 0.42, '#6b6b72', t.x, 0.34, t.z); deco(t.x, t.z, 0.2); } // 바비큐 그릴
      else { M.sphere(0.7, c, t.x, 0, t.z, 1.15, 0.8, 0.95); M.box(0.22, 0.3, 0.04, '#3a3a3a', t.x + f.nx * 0.5, 0.15, t.z + f.nz * 0.5, ry); deco(t.x, t.z, 0.45); } // 돔 텐트
      n++;
    }
    for (const t of lawn.filter(camp).filter((_, i) => i % 9 === 4)) { M.box(0.9, 0.06, 0.5, '#b98a5a', t.x, 0.42, t.z, ry); for (const s of [-1, 1]) M.box(0.9, 0.05, 0.18, '#a0703a', t.x + f.nx * s * 0.42, 0.24, t.z + f.nz * s * 0.42, ry); deco(t.x, t.z, 0.35); } // 나무 탁자
    // 습지 연못
    const [px, pz] = at(pondU, pondN);
    M.cyl(2.4, 2.4, 0.06, '#7fb8a8', px, 0.03, pz, 28, 1.4, 0.8); M.cyl(2.1, 2.1, 0.07, '#5aa7c9', px, 0.04, pz, 28, 1.4, 0.75);
    const reed = new THREE.ConeGeometry(0.04, 1, 4).toNonIndexed();
    for (let i = 0; i < 40; i++) { const a = r() * Math.PI * 2, R = 2.2 + r() * 0.6, x = px + Math.cos(a) * R * 1.4, z = pz + Math.sin(a) * R * 0.8, h = 0.5 + r() * 0.5; M.geom(reed, r() < 0.5 ? '#9fb86a' : '#c9c37a', x, h / 2, z, 0, 1, h, 1, (r() - 0.5) * 0.3, (r() - 0.5) * 0.3); }
    for (let i = -3; i <= 3; i++) { const [x, z] = at(pondU + i * 0.5, pondN + 0.2); M.box(0.5, 0.06, 0.9, '#b98a5a', x, 0.14, z, ry + Math.PI / 2); } // 연못을 가로지르는 나무 데크
    void world;
  },
  // 뚝섬: 음악분수 광장 (둥근 물받이 · 물줄기 · 노을이면 빛남) + 자벌레 전망대 (기둥 위 긴 은빛 관 · 창 띠)
  ttukseom({ world, f, M, at, ry, deco, tiles }) {
    const nIn = Math.min(...tiles.map((t) => (t.x - f.cx) * f.nx + (t.z - f.cz) * f.nz)); // 가장 안쪽 (강변도로 쪽)
    const [fx, fz] = at(0, nIn * 0.45);
    M.cyl(2.2, 2.2, 0.16, '#e9e4d8', fx, 0.08, fz, 32); M.cyl(1.95, 1.95, 0.17, '#5fc8e8', fx, 0.09, fz, 32);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, h = 0.6 + (i % 3) * 0.35; M.cyl(0.04, 0.09, h, '#e3f6ff', fx + Math.cos(a) * 1.3, 0.17 + h / 2, fz + Math.sin(a) * 1.3, 6); }
    M.cyl(0.06, 0.14, 1.8, '#e3f6ff', fx, 1.07, fz, 8);
    world.glowSpots?.push([fx, 1.2, fz, 3.0, '#7fd8ff', [fx, fz]]);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; deco(fx + Math.cos(a) * 1.6, fz + Math.sin(a) * 1.6, 0.5); }
    // 자벌레: 분수 광장 강 쪽에 강둑을 따라 긴 관 (기둥 위)
    const n0 = nIn * 0.45 + 5.2, L = Math.min(7, f.u1 - f.u0 - 3), seg = 0.5, tube = new THREE.CylinderGeometry(0.42, 0.42, seg + 0.04, 16).toNonIndexed();
    for (let u = -L / 2; u <= L / 2; u += seg) {
      const [x, z] = at(u, n0), y = 1.9 + 0.25 * Math.sin((u / L) * Math.PI);
      M.geom(tube, '#e8edf1', x, y, z, ry + Math.PI / 2, 1, 1, 1, 0, Math.PI / 2); deco(x, z, 0.9); // 눕힌 원기둥 마디 (밑엔 나무를 심지 않음) (축을 z 로 눕혀 강둑 u 방향으로)
      M.box(0.05, 0.16, seg, '#7fb6d8', x + f.nx * 0.42, y + 0.05, z + f.nz * 0.42, ry); M.box(0.05, 0.16, seg, '#7fb6d8', x - f.nx * 0.42, y + 0.05, z - f.nz * 0.42, ry); // 양옆 창 띠
    }
    // 기둥
    for (let u = -L / 2 + 1; u <= L / 2 - 1; u += 2.5) { const [x, z] = at(u, n0); M.box(0.2, 1.7, 0.2, '#b9c2ca', x, 0.85, z); deco(x, z, 0.15); }
    const [ex, ez] = at(L / 2 + 0.6, n0); M.box(0.9, 1.9, 0.9, '#d6dde3', ex, 0.95, ez, ry); // 끝 계단탑
  },
  // 광나루: 보도블록 없이 탁 트인 잔디밭 + 강변도로 쪽 가장자리를 따라 키 큰 미루나무 한 줄 (끝 쪽엔 둥근 덤불 무더기) · 돗자리 몇 장
  poplar({ world, f, M, tiles, at, r, deco, face }) {
    const onPark = (x, z) => tiles.some((t) => Math.abs(t.x - x) < 0.5 && Math.abs(t.z - z) < 0.5 && t.t === T.GRASS);
    const N = (x, z) => (x - f.cx) * f.nx + (z - f.cz) * f.nz, nIn = Math.min(...tiles.map((t) => N(t.x, t.z))), nOut = Math.max(...tiles.map((t) => N(t.x, t.z))); // 가장 안쪽(강변도로 쪽) · 물가
    for (let u = f.u0 + 0.8; u <= f.u1 - 0.8; u += 1.15) {
      const [x, z] = at(u, nIn + 1.4 + (r() - 0.5) * 0.15);
      if (!onPark(x, z)) continue;
      world.treeList.push({ x, z, kind: 'poplar', s: 0.85 + r() * 0.15, ry: r() * 3 });
      deco(x, z, 0.35);
    }
    for (let u = f.u0 + 3; u <= f.u1 - 3; u += 5) { const [x, z] = at(u, nOut - 1.6); if (onPark(x, z)) bench(M, x, z, face, world); } // 물가 벤치 (강을 바라봄)
    for (const u of [f.u0 + 2, f.u1 - 2.5]) for (let i = 0; i < 4; i++) { // 끝 쪽 둥근 덤불
      const [x, z] = at(u + (r() - 0.5) * 2.4, nIn + 3 + (r() - 0.5) * 1.6);
      if (!onPark(x, z)) continue;
      const s = 0.4 + r() * 0.2; M.sphere(s, ['#4f9a48', '#5aa853', '#468c42'][i % 3], x, s * 0.7, z, 1.1, 0.85, 1.1); deco(x, z, s);
    }
    for (let i = 0; i < 4; i++) { // 돗자리
      const [x, z] = at(f.u0 + ((i + 0.5) / 4) * (f.u1 - f.u0) + (r() - 0.5), (nIn + nOut) / 2 + (r() - 0.5) * 1.5);
      if (onPark(x, z)) M.box(1.0, 0.02, 0.8, ['#ffd23f', '#5bc0eb', '#ff8fb1', '#7cc35c'][i], x, 0.012, z, r() * 3);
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
