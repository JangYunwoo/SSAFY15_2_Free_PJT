// ============================================================
//  한강공원 모양 (hanParks.js · seoulMap.paintHanParks 의 틀 hanParkFrames 대로)
//  - 틀: 가운데 (cx, cz) · 강둑을 따라 u · 강 쪽 n · 깊이 D (dHan: 물가 1칸 → 강변도로 앞 D칸)
//  - 공통: 자전거길 벤치(앉을 만한 크기)·가로등 · 지도·검색 핀 (이름 팻말은 세우지 않음)
//  - style: terrace 물가 나무 데크 광장(여의도) · amphi 반원 계단 광장(반포) · pool 야외 수영장(잠실)
//           willow 버드나무·돌 강둑(양화) · meadow 억새 들판·나무 데크(강서) · poplar 탁 트인 잔디밭·미루나무 줄(광나루)
//           nanji 잔디·캠핑장·습지 연못(난지) · ttukseom 생울타리 은행나무·벤치·가로등·꽃밭·말뚝 펜스 정원(뚝섬 · 좌우 대칭)
//  - 계단·데크는 발목 높이(0.25 아래)라 걷는 높이는 땅 그대로 · 파라솔 기둥 등은 장식 충돌체(나무·소품이 비킴)
// ============================================================
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { NX, HX, HZ, T } from './mapConst.js';
import { benchSpot, benchGeo, BENCH_W } from './props.js';
import { gardenShapes } from './roseGarden.js';
import { HAN_PARKS } from './hanParks.js';
import { flower } from './changpowonScene.js';
import { visibleTerrain } from './terrainSurface.js';
import { cityCorner } from './hanParkCityCorner.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMat } from './toon.js';
import { plankTexture } from './textures.js';
import { SWIM_MARGIN } from './swim.js';

const STONE = '#e3ddd1', STONE_DK = '#cfc7b8', CONC = '#d8d6d0', WOOD = '#b98a5a', WOOD_DK = '#8a5f38', POLE = '#4c5560';
const BED = [['#f39a4c', '#d4572a'], ['#f6ad62', '#e06a30'], ['#a8232c', '#6e1018'], ['#b8312f', '#7a1a1c']]; // 뚝섬 꽃밭 아네모네 [꽃잎, 안쪽 고리] (주황 · 짙은 빨강)
const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

export function buildHanParks(world) {
  const m = world.map, frames = (m.hanParkFrames || []).filter(Boolean);
  if (!frames.length) return;
  const M = new Merger();
  for (const f of frames) buildPark(world, m, f, M);
  if (!M.empty) world.scene.add(M.build(vcMat()));
}

// 나무 데크 물가 난간 (terrace 가 모은 물에 닿은 칸 가장자리) · 선착장(watertaxi.buildPiers)을 놓은 뒤 불러 선착장이 붙는 가장자리는 비움
export function buildDeckRails(world) {
  const edges = world.deckRailEdges; if (!edges?.length) return;
  const m = world.map, M = new Merger();
  const open = new Set((world.piers || []).map((p) => `${m.i(...m.t(p.land[0], p.land[1]))}:${p.dir[0]},${p.dir[1]}`));
  for (const { k, x, z, dx, dz } of edges) {
    if (open.has(`${k}:${dx},${dz}`)) continue;
    const ex = x + dx * 0.46, ez = z + dz * 0.46;
    M.box(dz ? 1.0 : 0.07, 0.06, dx ? 1.0 : 0.07, WOOD_DK, ex, 0.52, ez); // 손잡이
    M.box(dz ? 1.0 : 0.05, 0.04, dx ? 1.0 : 0.05, WOOD_DK, ex, 0.3, ez);  // 가운데 살
    for (const s of [-0.46, 0.46]) M.box(0.08, 0.5, 0.08, WOOD_DK, ex + (dz ? s : 0), 0.3, ez + (dx ? s : 0)); // 기둥
  }
  if (!M.empty) world.scene.add(M.build(vcMat()));
}

function buildPark(world, m, f, M) {
  const r = rnd(f.tiles.length * 131 + f.id.length * 17);
  const P = (k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ];
  const U = (x, z) => (x - f.cx) * f.ux + (z - f.cz) * f.uz;
  const at = (u, n) => [f.cx + f.ux * u + f.nx * n, f.cz + f.uz * u + f.nz * n]; // 틀 좌표 → 섬 좌표 (n: 강 쪽 +)
  const ry = Math.atan2(f.ux, f.uz);   // 상자 길이 방향을 강둑(u)에 맞추는 회전 (box 의 z 축 → u)
  const face = Math.atan2(f.nx, f.nz); // 강을 바라봄
  const tiles = f.tiles.filter((k) => !m.viaduct?.[k]).map((k) => ({ k, x: P(k)[0], z: P(k)[1], d: m.dHan[k], t: m.tile[k], u: U(...P(k)) }));
 // 고가 밑은 비움 (상판 밑 기둥만)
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

// 한강공원 물놀이장 (잠실 · 난지) 을 강원 수영장처럼 들어가는 물로: 수영복을 입고 물가에서 E → 물속 자리에 몸을 담금 · WASD 로 헤엄 (swim.js · engine kind 'pool')
//  water: 수면 높이 surfaceY · 물 모양 inside(x, z, margin) · 물속 자리 seats · 바라보는 쪽 ry · 들어가는 곳 후보 entries [[x, z]] (걸을 수 있는 곳만 · 강변도로 쪽은 뺌)
//  물 위엔 흩어 심는 나무 · 덤불 · 벤치 · 꽃을 두지 않음 (viewClear · propClear · flowerClear) — 원래 물 위에 소품이 놓였음
export const HAN_POOL_MESSAGE = '수영복을 입어야 들어갈 수 있어요 · 강원 아일랜드 수영장 옆 수영복 상점에서 팔아요';
export function hanPool(world, { surfaceY, inside, seats, ry, entries, box }) {
  const water = { seats, seatH: surfaceY - 0.28, ry, surfaceY, inside: (x, z) => inside(x, z, SWIM_MARGIN) };
  const walk = entries.filter(([x, z]) => !world.canWalk || world.canWalk(x, z));
  for (const [x, z] of walk.length ? walk : entries) world.interactables?.push({ x, z, r: 1.6, label: '🏊 수영장 들어가기', kind: 'pool', water, message: HAN_POOL_MESSAGE });
  // 물 위 (테두리 바깥 0.5 까지) 를 0.5 간격으로 덮는 원: 그 안엔 소품 · 꽃 · 나무를 두지 않음
  const clear = [];
  for (let x = box[0] - 1; x <= box[1] + 1; x += 0.5) for (let z = box[2] - 1; z <= box[3] + 1; z += 0.5) if (inside(x, z, -0.5)) clear.push({ x, z, r: 0.8 });
  (world.viewClear ||= []).push(...clear); (world.propClear ||= []).push(...clear); (world.flowerClear ||= []).push(...clear);
  (world.hanPools ||= []).push({ water, inside });
  return water;
}
const boxOf = (pts) => [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];

const STYLES = {
  // 여의도: 물가 광장(보도블록 칸) 전체를 국회의사당 뒤 강변 데크와 같은 나무 데크로 (칸 그대로 · 물 쪽으로 튀어나오는 계단 없음)
  //  물에 닿은 칸 가장자리엔 낮은 나무 난간 (buildDeckRails · 선착장이 붙는 자리는 비움) · 광장 위 물결 모양 앉음벽 (나무 상판)
  terrace({ world, m, f, M, tiles, ry }) {
    // 고가(마포대교 남단) 밑 보도블록 칸도 덮음 (tiles 는 고가 밑을 뺀 목록이라 f.tiles 에서 다시)
    const deck = f.tiles.filter((k) => m.tile[k] === T.PLAZA).map((k) => ({ k, x: (k % NX) + 0.5 - HX, z: ((k / NX) | 0) + 0.5 - HZ }));
    const key = new Set(deck.map((t) => t.k));
    const parts = [];
    for (const t of deck) {
      const g = new THREE.BoxGeometry(1, 0.1, 1); g.translate(t.x, 0.01, t.z); parts.push(g);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (m.tile[t.k + dx + dz * NX] === T.WATER) (world.deckRailEdges ||= []).push({ k: t.k, x: t.x, z: t.z, dx, dz });
    }
    if (parts.length) {
      const mesh = new THREE.Mesh(mergeGeometries(parts), toonMat({ map: plankTexture() })); // 국회의사당 뒤 강변 데크(world.buildRiverSpots)와 같은 나무색
      mesh.receiveShadow = true; world.scene.add(mesh);
      for (const g of parts) g.dispose();
    }
    const us = tiles.map((t) => t.u), u0 = Math.min(...us) + 1, u1 = Math.max(...us) - 1;
    for (let u = u0; u < u1; u += 0.3) {
      const n = -2.2 + 0.7 * Math.sin(u * 0.6), [x, z] = [f.cx + f.ux * u + f.nx * (n + f.D / 2), f.cz + f.uz * u + f.nz * (n + f.D / 2)];
      if (!key.has(m.i(...m.t(x, z)))) continue;
      M.box(0.42, 0.2, 0.34, CONC, x, 0.16, z, ry); M.box(0.44, 0.04, 0.34, WOOD, x, 0.28, z, ry);
    }
  },
  // 반포: 강가 가운데 둥근 무대 광장 + 안쪽으로 올라가는 반원 계단 여섯 단 (강을 바라봄)
  //  반원의 평평한 쪽은 무대 근처 물가(가운데 ±6칸 물가 칸이 늘어선 방향)와 나란히 (공원 전체 틀 n 은 물가와 10° 쯤 비스듬했음)
  //  바닥은 밝은 회색 벽돌 (hanParks paveKind) · 계단 · 무대도 회색 돌 · 계단 옆 강변도로 쪽에 도시 공원 쉼터 코너 (hanParkCityCorner.js)
  amphi({ world, m, f, M, tiles, at, face: face0, deco }) {
    const edge = tiles.filter((t) => t.d === 1 && Math.abs(t.u) < 2);
    const [ax, az] = edge.length ? [edge.reduce((s, t) => s + t.x, 0) / edge.length, edge.reduce((s, t) => s + t.z, 0) / edge.length] : at(0, f.D / 2);
    const shore = tiles.filter((t) => t.d === 1 && Math.abs(t.u) < 6);
    let nx = f.nx, nz = f.nz;
    if (shore.length >= 3) {
      const mx = shore.reduce((a, t) => a + t.x, 0) / shore.length, mz = shore.reduce((a, t) => a + t.z, 0) / shore.length;
      let sxx = 0, sxz = 0, szz = 0; for (const t of shore) { sxx += (t.x - mx) ** 2; sxz += (t.x - mx) * (t.z - mz); szz += (t.z - mz) ** 2; }
      const th = 0.5 * Math.atan2(2 * sxz, sxx - szz); nx = -Math.sin(th); nz = Math.cos(th);
      if (nx * f.nx + nz * f.nz < 0) { nx = -nx; nz = -nz; }
    }
    const face = shore.length >= 3 ? Math.atan2(nx, nz) : face0;
    const [cx, cz] = [ax - nx * 1.8, az - nz * 1.8];
    M.cyl(1.5, 1.5, 0.03, '#b7b6b1', cx, 0.015, cz, 28); M.cyl(1.0, 1.0, 0.035, '#a3a29d', cx, 0.02, cz, 28);
    for (let i = 0; i < 6; i++) {
      const R = 2.0 + i * 0.55, h = 0.04 + i * 0.035, n = Math.ceil(R * 5);
      for (let j = 0; j <= n; j++) {
        const a = -Math.PI / 2 + (Math.PI * j) / n, dir = face + Math.PI + a; // 강 반대쪽 반원
        const x = cx + Math.sin(dir) * R, z = cz + Math.cos(dir) * R;
        M.box((Math.PI * R) / n + 0.04, h, 0.5, i % 2 ? '#d9d8d4' : '#c4c3bf', x, h / 2, z, dir);
      }
    }
    cityCorner({ world, m, M, tiles, deco, cx, cz, nx, nz, R: 2.0 + 5 * 0.55 });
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
    // 두 풀 다 들어가서 헤엄침 (수면 = 파란 바닥 윗면 0.115) · 강 쪽을 봄
    const SURF = 0.115, face = Math.atan2(nx, nz);
    const local = (x, z, u0, n0) => { const dx = x - f.cx, dz = z - f.cz; return [dx * ux + dz * uz - u0, dx * nx + dz * nz - n0]; };
    { const RU = 3.5, RN = 1.2, u0 = -1.2, n0 = nC + 0.3;
      const inside = (x, z, mg = 0) => { const [lu, ln] = local(x, z, u0, n0); return Math.abs(lu) < RU - mg && Math.abs(ln) < RN - mg; };
      const corners = [[-RU, -RN], [RU, -RN], [RU, RN], [-RU, RN]].map(([du, dn]) => at(u0 + du, n0 + dn));
      hanPool(world, { surfaceY: SURF, inside, ry: face, box: boxOf(corners),
        seats: [-2.4, -0.8, 0.8, 2.4].flatMap((du) => [-0.4, 0.4].map((dn) => at(u0 + du, n0 + dn))),
        entries: [at(u0 - RU - 0.8, n0), at(u0 + RU + 0.8, n0), ...[-3, -1.5, 0, 1.5, 3].flatMap((du) => [at(u0 + du, n0 - RN - 0.8), at(u0 + du, n0 + RN + 0.8)])] }); }
    { const R = 0.9, [cx, cz] = at(3.9, nC - 0.6);
      const inside = (x, z, mg = 0) => Math.hypot(x - cx, z - cz) < R - Math.min(mg, R - 0.05);
      hanPool(world, { surfaceY: SURF, inside, ry: face, box: [cx - R, cx + R, cz - R, cz + R], seats: [[cx, cz]],
        entries: Array.from({ length: 12 }, (_, i) => [cx + Math.sin((i * Math.PI) / 6) * (R + 0.7), cz + Math.cos((i * Math.PI) / 6) * (R + 0.7)]) }); }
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
  },
  // 양화: 물가 돌 강둑 (납작한 회색 돌) + 강둑 따라 버드나무 (늘어진 가지)
  // 양화: 바닥은 잔디 · 물가를 따라 크고 작은 돌을 쌓은 돌 강둑 · 바로 안쪽에 강을 따라 이어지는 연회색 산책로 (매끈한 띠)
  //  크고 작은 나무(버드나무 · 둥근 나무)를 자연스럽게 섞어 심음 · 벤치·보도블록 없음 (seoulMap 이 길 칸을 잔디로)
  willow({ world, m, f, M, tiles, r, deco }) {
    // 돌 강둑: 물가 흙 절벽 앞에 땅 끝 → 물 속으로 완만하게 내려가는 비탈(자갈색 판)을 깔고 그 위에 크고 작은 돌을 쌓음
    //  비탈 윗변 = 땅 그림이 끝나는 물가 (공원 칸 가운데에서 강 쪽으로 땅 판정을 따라가 찾음) · 아랫변은 물 밑 · 돌은 비탈 높이에 붙음 (떠 보이지 않게)
    const rock = new THREE.DodecahedronGeometry(1, 0), ROCK = ['#a7a39b', '#8f8b84', '#bcb7ae', '#9b978f'];
    const land = (x, z) => visibleTerrain(m, world.landField, world.streamField, x, z);
    const SLOPE = 1.25, DROP = 0.62; // 비탈 길이 (물 쪽) · 내려가는 높이 (물 높이 -0.55 밑까지)
    const shore = [];
    for (let u = f.u0; u <= f.u1; u += 0.4) {
      const near = tiles.filter((q) => q.d === 1 && Math.abs(q.u - u) < 0.6);
      if (!near.length) { shore.push(null); continue; }
      let x = near.reduce((acc, q) => acc + q.x, 0) / near.length, z = near.reduce((acc, q) => acc + q.z, 0) / near.length, k = 0;
      x += f.ux * (u - near.reduce((acc, q) => acc + q.u, 0) / near.length); z += f.uz * (u - near.reduce((acc, q) => acc + q.u, 0) / near.length);
      while (k < 40 && land(x + f.nx * 0.05, z + f.nz * 0.05)) { x += f.nx * 0.05; z += f.nz * 0.05; k++; }
      shore.push(k < 40 && !land(x + f.nx * 0.05, z + f.nz * 0.05) ? [x, z] : null);
    }
    const pos = [], P = (x, y, z) => pos.push(x, y, z);
    for (let i = 0; i < shore.length - 1; i++) {
      const a0 = shore[i], a1 = shore[i + 1];
      if (!a0 || !a1 || Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) > 1.2) continue;
      const b0 = [a0[0] + f.nx * SLOPE, a0[1] + f.nz * SLOPE], b1 = [a1[0] + f.nx * SLOPE, a1[1] + f.nz * SLOPE];
      P(a0[0] - f.nx * 0.08, 0.005, a0[1] - f.nz * 0.08); P(b0[0], -DROP, b0[1]); P(a1[0] - f.nx * 0.08, 0.005, a1[1] - f.nz * 0.08);
      P(a1[0] - f.nx * 0.08, 0.005, a1[1] - f.nz * 0.08); P(b0[0], -DROP, b0[1]); P(b1[0], -DROP, b1[1]);
      // 비탈 위 돌: 위쪽 작은 돌 · 가운데 · 물가 큰 돌 (비탈 높이에 반쯤 묻힘)
      for (let j = 0; j < 4; j++) {
        const t = 0.12 + j * 0.27 + (r() - 0.5) * 0.08, w = r(), x = a0[0] + (a1[0] - a0[0]) * w + f.nx * SLOPE * t, z = a0[1] + (a1[1] - a0[1]) * w + f.nz * SLOPE * t;
        const s = 0.13 + j * 0.05 + r() * 0.08, y = -DROP * t;
        M.geom(rock, ROCK[(i + j) % 4], x, y + s * 0.25, z, r() * 6, s * 1.3, s * 0.75, s, r() * 0.4, r() * 0.4);
      }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2)); g.computeVertexNormals();
      if (g.attributes.normal.getY(0) < 0) { for (let i = 0; i < pos.length; i += 9) for (let j = 0; j < 3; j++) [pos[i + 3 + j], pos[i + 6 + j]] = [pos[i + 6 + j], pos[i + 3 + j]]; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); }
      M.add(g, '#8f877a', new THREE.Matrix4());
    }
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
  // 강서: 키 큰 풀이 길게 자란 들판 사이로 크고 작은 나무 (버드나무 · 둥근 나무) · 나무 데크·보도블록 없음 (seoulMap 이 길 칸을 잔디로)
  meadow({ world, f, M, tiles, r, deco }) {
    const reed = new THREE.ConeGeometry(0.045, 1, 4).toNonIndexed();
    for (const t of tiles) {
      if (t.t !== T.GRASS || t.d < 2) continue;
      for (let i = 0; i < 7; i++) {
        const x = t.x + (r() - 0.5) * 0.95, z = t.z + (r() - 0.5) * 0.95, h = 0.45 + r() * 0.55;
        M.geom(reed, r() < 0.55 ? '#8fb85a' : r() < 0.5 ? '#a7c46a' : '#c9c37a', x, h / 2, z, r() * 3, 1, h, 1, (r() - 0.5) * 0.3, (r() - 0.5) * 0.3);
        if (r() < 0.2) M.sphere(0.06, '#efe6c8', x, h + 0.02, z, 1, 1.8, 1); // 이삭
      }
    }
    const placed = [];
    for (const t of tiles.filter((q) => q.t === T.GRASS && q.d >= 2).sort((a, b) => a.u - b.u)) {
      const x = t.x + (r() - 0.5) * 0.7, z = t.z + (r() - 0.5) * 0.7;
      if (r() < 0.45 || placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.2 + r() * 0.8)) continue;
      placed.push([x, z]);
      if (r() < 0.45) willowTree(M, x, z, 0.85 + r() * 0.45, r);
      else world.treeList.push({ x, z, kind: 'round', s: 0.75 + r() * 0.5, ry: r() * 3 });
      deco(x, z, 0.3);
    }
    void f;
  },
  // 난지: 넓은 잔디 + 캠핑장(돔 텐트·바비큐 그릴·나무 탁자) + 습지 연못(갈대·나무 데크)
  // 난지: 강가에 반원 물놀이장 (강둑 쪽이 곧은 변 · 안쪽으로 둥근 호) + 호를 따라 파라솔·선베드 · 나머지는 풀밭과 키 큰 나무 · 한 사람 폭 흙길
  //  바닥은 다 잔디 (seoulMap 이 길·모래 칸을 잔디로 · 공원 벤치·가로등은 그 길을 따라 놓이던 것이라 없음)
  nanji({ world, f, M, tiles, at, r, deco }) {
    const N = (x, z) => (x - f.cx) * f.nx + (z - f.cz) * f.nz, span = f.u1 - f.u0;
    const nOut = Math.max(...tiles.filter((t) => t.d === 1).map((t) => N(t.x, t.z))), nIn = Math.min(...tiles.map((t) => N(t.x, t.z)));
    // 물놀이장 자리: 물가 칸이 가장 많이 이어진 곳 (고가 밑은 tiles 에서 빠져 있음)
    // 곧은 변(n0)은 그 구간 물가 칸 중 가장 안쪽 (물가가 들쭉날쭉해도 물 위로 안 나감) · 땅 칸이 가장 많이 덮이는 자리
    const RU = Math.min(5.2, span * 0.24), RN = Math.min(3.4, (nOut - nIn) * 0.5);
    const shoreAt = (u) => { const w = tiles.filter((t) => t.d === 1 && Math.abs(t.u - u) < RU * 1.1); return w.length ? Math.min(...w.map((t) => N(t.x, t.z))) - 0.7 : -Infinity; };
    let uc = f.u0 + span / 2, n0 = shoreAt(uc), best = -1;
    for (let u = f.u0 + RU + 0.5; u <= f.u1 - RU - 0.5; u += 0.5) { const nn = shoreAt(u); const c = tiles.filter((t) => Math.abs(t.u - u) < RU && N(t.x, t.z) > nn - RN && N(t.x, t.z) < nn).length; if (c > best) { best = c; uc = u; n0 = nn; } }
    const inPool = (u, n, k = 1) => n <= n0 + 0.01 && ((u - uc) / (RU * k)) ** 2 + ((n0 - n) / (RN * k)) ** 2 <= 1;
    // 물놀이장에서 강을 바라보는 앞쪽(물놀이장 폭 · 강 쪽 물가까지)은 나무를 비움 → 시야가 트임 (흩어 심는 나무도 world.viewClear 로 비움)
    const VIEW_U = RU * 1.35, inView = (u, n) => Math.abs(u - uc) < VIEW_U && n > n0 - RN * 0.35;
    world.viewClear ||= [];
    for (let u = uc - VIEW_U; u <= uc + VIEW_U; u += 0.8) for (let n = n0 - RN * 0.35; n <= nOut + 1.5; n += 0.8) { const [x, z] = at(u, n); world.viewClear.push({ x, z, r: 0.9 }); }
    // 물: 반타원 부채꼴 (곧은 변 = 강둑 쪽) · 가운데로 갈수록 짙은 물색 두 겹 · 흰 테두리
    const fan = (k, y, color) => {
      const pos = [], seg = 28, P = (u, n) => { const [x, z] = at(u, n); return [x, y, z]; };
      for (let i = 0; i < seg; i++) {
        const a0 = Math.PI * (i / seg), a1 = Math.PI * ((i + 1) / seg);
        pos.push(...P(uc, n0), ...P(uc + Math.cos(a1) * RU * k, n0 - Math.sin(a1) * RN * k), ...P(uc + Math.cos(a0) * RU * k, n0 - Math.sin(a0) * RN * k));
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
      if (g.attributes.normal.getY(0) < 0) { g.index = null; for (let i = 0; i < pos.length; i += 9) for (let j = 0; j < 3; j++) [pos[i + 3 + j], pos[i + 6 + j]] = [pos[i + 6 + j], pos[i + 3 + j]]; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
      M.add(g, color, new THREE.Matrix4());
    };
    fan(1.06, 0.05, '#f1ede3'); fan(1, 0.07, '#9fe3ec'); fan(0.7, 0.075, '#7fd3e6'); fan(0.38, 0.08, '#63c4dd');
    // 물놀이장에 들어가서 헤엄침 (수면 = 가운데 짙은 물 0.08) · 강을 봄 · 들어가는 곳은 둥근 호 둘레
    { const U = (x, z) => (x - f.cx) * f.ux + (z - f.cz) * f.uz;
      const arc = Array.from({ length: 33 }, (_, i) => at(uc + Math.cos((Math.PI * i) / 32) * RU, n0 - Math.sin((Math.PI * i) / 32) * RN));
      const inside = (x, z, mg = 0) => { const u = U(x, z), n = N(x, z); return n <= n0 - mg && ((u - uc) / Math.max(0.1, RU - mg)) ** 2 + ((n0 - n) / Math.max(0.1, RN - mg)) ** 2 <= 1; };
      hanPool(world, { surfaceY: 0.08, inside, ry: Math.atan2(f.nx, f.nz), box: boxOf([...arc, at(uc - RU, n0), at(uc + RU, n0)]),
        seats: [[-0.5, 0.35], [0, 0.35], [0.5, 0.35], [-0.25, 0.65], [0.25, 0.65]].map(([a, b]) => at(uc + a * RU, n0 - b * RN)),
        entries: [0.15, 0.3, 0.5, 0.7, 0.85].map((a) => at(uc + Math.cos(Math.PI * a) * RU * 1.2, n0 - Math.sin(Math.PI * a) * RN * 1.2)) }); }
    for (let i = 0; i <= 30; i++) { // 둥근 호 테두리 돌 (흰 콘크리트 턱)
      const a = Math.PI * (i / 30), [x, z] = at(uc + Math.cos(a) * RU * 1.06, n0 - Math.sin(a) * RN * 1.06);
      M.box(0.36, 0.12, 0.2, '#f6f3ec', x, 0.06, z, Math.atan2(-Math.sin(a) * RU, -Math.cos(a) * RN) + Math.atan2(f.ux, f.uz));
    }
    { const [x, z] = at(uc, n0 + 0.1); M.box(RU * 2.12, 0.14, 0.22, '#f6f3ec', x, 0.07, z, Math.atan2(f.ux, f.uz) + Math.PI / 2); } // 강둑 쪽 곧은 턱
    // 파라솔 + 선베드: 호 바깥을 따라 0.95칸마다 (알록달록 우산 · 흰 기둥)
    const UMB = ['#e8413a', '#2f7fd8', '#ffd23f', '#3fb27f', '#ff8fb8', '#ff8a3d'], cone = new THREE.ConeGeometry(0.55, 0.28, 8);
    const L = Math.PI * Math.hypot(RU, RN) * 0.75 * 1.35;
    for (let s = 0.4, i = 0; s < L - 0.3; s += 0.95, i++) {
      const a = Math.PI * (s / L), [x, z] = at(uc + Math.cos(a) * RU * 1.32, n0 - Math.sin(a) * RN * 1.32);
      M.cyl(0.025, 0.025, 1.25, '#f4f4f4', x, 0.62, z, 6); M.geom(cone, UMB[i % UMB.length], x, 1.3, z, i * 0.4); M.sphere(0.04, '#ffffff', x, 1.45, z);
      const [lx, lz] = at(uc + Math.cos(a) * RU * 1.2, n0 - Math.sin(a) * RN * 1.2);
      M.box(0.32, 0.06, 0.7, i % 2 ? '#ffffff' : '#bfe6f5', lx, 0.2, lz, Math.atan2(-Math.cos(a) * RU, Math.sin(a) * RN) + Math.atan2(f.ux, f.uz)); // 선베드
      deco(x, z, 0.12);
    }
    // 한 사람 폭 흙길: 공원 안쪽을 따라 구불구불 (물놀이장 호 안쪽은 비켜감)
    const path = [];
    for (let u = f.u0 + 0.6; u <= f.u1 - 0.6; u += 0.5) {
      let n = nIn + (nOut - nIn) * 0.32 + Math.sin(u * 0.35) * 0.9;
      if (Math.abs(u - uc) < RU * 1.6) n = Math.min(n, n0 - RN * 1.55);
      if (tiles.some((t) => Math.hypot(t.u - u, N(t.x, t.z) - n) < 0.8)) path.push(at(u, n));
    }
    const sm = path.map((_, i) => { const w = path.slice(Math.max(0, i - 2), i + 3); return [w.reduce((a, p) => a + p[0], 0) / w.length, w.reduce((a, p) => a + p[1], 0) / w.length]; });
    for (let i = 0; i < sm.length - 1; i++) { const [ax, az] = sm[i], [bx, bz] = sm[i + 1], len = Math.hypot(bx - ax, bz - az); if (len > 1.2) continue; M.box(0.62, 0.025, len + 0.08, '#b88f5f', (ax + bx) / 2, 0.013, (az + bz) / 2, Math.atan2(bx - ax, bz - az)); }
    const onPath = (x, z, d) => sm.some(([px, pz]) => Math.hypot(px - x, pz - z) < d);
    // 키 큰 나무: 풀밭 칸에 엇갈려 (미루나무 · 큰 둥근 나무 · 버드나무) · 물놀이장·흙길은 비움
    const placed = [];
    for (const t of tiles.filter((q) => q.t === T.GRASS && q.d >= 2).sort((a, b) => a.u - b.u)) {
      const x = t.x + (r() - 0.5) * 0.6, z = t.z + (r() - 0.5) * 0.6, u = (x - f.cx) * f.ux + (z - f.cz) * f.uz;
      if (r() < 0.5 || inPool(u, N(x, z), 1.6) || inView(u, N(x, z)) || onPath(x, z, 0.9) || placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.8 + r() * 0.8)) continue;
      placed.push([x, z]);
      const p = r();
      if (p < 0.4) world.treeList.push({ x, z, kind: 'poplar', s: 1.0 + r() * 0.3, ry: r() * 3 });
      else if (p < 0.8) world.treeList.push({ x, z, kind: 'round', s: 1.05 + r() * 0.35, ry: r() * 3 });
      else willowTree(M, x, z, 1.1 + r() * 0.3, r);
      deco(x, z, 0.3);
    }
  },
  // 뚝섬: 강변북로와 강 사이 잔디 띠에 꾸민 작은 정원 · 가운데 산책길(u 0)을 두고 좌우 대칭
  //  정원 칸마다 생울타리로 네모나게 둘러싼 은행나무 + 앞 바깥 모서리 구리 가로등 + 강을 보는 나무·철 벤치(양옆 둥근 덤불) + 그 앞 주황·빨강 아네모네 꽃밭
  //  강 쪽 가장자리는 나무 말뚝 펜스 (가운데 길 자리만 비움) · 흩어 심는 나무·꽃·벤치는 없음 (hanParks bare)
  ttukseom({ world, m, f, M, at, r, deco, face }) {
    const me = HAN_PARKS.findIndex((p) => p.id === f.id), land = (x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) && m.hanParkOf[m.i(tx, tz)] === me; }; // 공원 잔디 칸만 (차도 · 강변도로 옆 물 웅덩이 빼고)
    const N0 = f.nIn + 2.1, F = new Merger({ round: false }), leaves = [];
    const yaw = (ax, az, bx, bz) => Math.atan2(bx - ax, bz - az);
    // 생울타리 한 줄 (두 점 사이 · 짙은 속 + 잎 덩어리 · 걸어서 못 지나감)
    const hedge = ([ax, az], [bx, bz], h = 0.6, thick = 0.38) => {
      const len = Math.hypot(bx - ax, bz - az), ry = yaw(ax, az, bx, bz), n = Math.max(2, Math.round(len / 0.24));
      M.box(thick - 0.06, h * 0.86, len - 0.06, '#2f6e2c', (ax + bx) / 2, h * 0.43, (az + bz) / 2, ry);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, j = r() - 0.5;
        leaves.push([ax + (bx - ax) * t, az + (bz - az) * t, thick * 0.5 * (0.9 + j * 0.2), h / 1.75 * (0.94 + j * 0.12), thick * 0.5 * (0.9 - j * 0.2), ry + i * 1.7]);
      }
      for (let s = 0; s <= len; s += 0.4) world.addCollider({ type: 'c', x: ax + ((bx - ax) * s) / len, z: az + ((bz - az) * s) / len, r: thick / 2 });
    };
    const benchMesh = benchGeo({ wood: '#c58c58', woodDk: '#a8733f', iron: '#2c332e' });
    const POST = '#a8743f', RAIL = '#c08a56';
    const NOOKS = [2.4, 7.5]; // 정원 칸 가운데 u (가운데 길 양쪽 · 공원 끝 쪽) · n 은 강변도로가 굽어 들어오는 안쪽 줄을 비우고 N0 부터
    for (const s of [-1, 1]) for (const c of NOOKS.map((u) => u * s)) {
      // 생울타리로 둘러싼 은행나무 (1.8×2 네모 · 강 쪽 면 가운데만 열어 둠 · 동쪽 안 칸 뒤 모서리가 강변도로 밑 지천 하구 웅덩이에 닿지 않는 폭)
      const [u0, u1, n0, n1] = [c - 0.9, c + 0.9, N0, N0 + 2];
      if (![[u0, n0], [u1, n0], [u0, n1], [u1, n1]].every(([u, n]) => land(...at(u + (u < c ? 0.2 : -0.2), n + 0.2)))) continue;
      hedge(at(u0, n0), at(u1, n0)); hedge(at(u0, n0), at(u0, n1)); hedge(at(u1, n0), at(u1, n1));
      hedge(at(u0, n1), at(c - 0.35, n1)); hedge(at(c + 0.35, n1), at(u1, n1));
      const [tx, tz] = at(c, (n0 + n1) / 2);
      world.treeList.push({ x: tx, z: tz, kind: 'ginkgo', s: 1.0, ry: r() * 3, garden: true }); deco(tx, tz, 0.4); // garden: 차도 판정 칸 · 표지판 둘레 비움 대신 그린 차도 경계로만 비킴 (world.finishTrees)
      // 가로등: 울타리 앞 바깥 모서리 (공원 끝 쪽)
      const [lx, lz] = at(c + s * 1.25, n1 + 0.35);
      if (land(lx, lz)) (world.gardenLamps ||= []).push({ x: lx, z: lz, ry: 0, kind: 'basic' });
      // 벤치: 울타리 앞에서 강을 바라봄 (E 로 앉기) · 양옆 둥근 덤불
      const [bx, bz] = at(c, n1 + 0.7);
      if (land(bx, bz)) {
        const bm = new THREE.Mesh(benchMesh, vcMat()); bm.position.set(bx, 0, bz); bm.rotation.y = face; bm.castShadow = true; world.scene.add(bm);
        world.interactables?.push(benchSpot(bx, bz, face));
        for (const e of [-0.7, 0.7]) { const [ex, ez] = at(c + e, n1 + 0.7); deco(ex, ez, 0.35); }
      }
      for (const e of [-1.3, 1.3]) {
        if (e * s > 0) continue; // 바깥 모서리는 가로등 자리
        const [hx, hz] = at(c + e, n1 + 0.7);
        if (land(hx, hz)) { M.sphere(0.42, '#4f9a48', hx, 0.32, hz, 1.1, 0.85, 1.1); M.sphere(0.3, '#5aa853', hx + 0.12, 0.55, hz - 0.05); deco(hx, hz, 0.42); }
      }
      // 꽃밭: 벤치 앞 (주황 · 짙은 빨강 아네모네)
      for (let i = 0; i < 26; i++) {
        const [x, z] = at(c + (r() - 0.5) * 2.4, n1 + 1.5 + r() * 1.1);
        if (land(x, z)) flower(F, 'anemone', x, z, r, BED);
      }
    }
    // 강 쪽 나무 말뚝 펜스: 공원 끝에서 끝까지 (가운데 길 u -1..1 은 비움 · 물 위로는 안 나감)
    const NF = N0 + 5.1;
    for (const s of [-1, 1]) {
      let prev = null;
      for (let u = 1.1; u <= 9; u += 1.1) { // 양쪽 같은 수 (동쪽 끝은 땅이 짧음)
        const p = at(u * s, NF);
        if (!land(...p)) { prev = null; continue; }
        M.box(0.13, 0.62, 0.13, POST, p[0], 0.31, p[1], face); M.box(0.17, 0.05, 0.17, RAIL, p[0], 0.64, p[1], face);
        deco(p[0], p[1], 0.12);
        if (prev) for (const y of [0.22, 0.46]) M.box(0.06, 0.07, 1.1, RAIL, (prev[0] + p[0]) / 2, y, (prev[1] + p[1]) / 2, yaw(...prev, ...p));
        prev = p;
      }
    }
    if (!F.empty) world.scene.add(F.build(vcMat()));
    // 잎 덩어리 인스턴싱 (장미정원 생울타리와 같은 모양)
    const { hedge: leafGeo } = gardenShapes(), im = new THREE.InstancedMesh(leafGeo, vcMat(), leaves.length), o = new THREE.Object3D(), col = new THREE.Color();
    leaves.forEach(([x, z, sx, sy, sz, ry], i) => {
      o.position.set(x, 0, z); o.rotation.set(0, ry, 0); o.scale.set(sx, sy, sz); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      im.setColorAt(i, col.setScalar(0.9 + r() * 0.16));
    });
    im.castShadow = true; im.receiveShadow = true; world.scene.add(im);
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
