// 서울식물원 정원 모양 (칸은 botanicPark.js · map.botanic) — 조감도처럼 구역마다 다른 풍경
//  호수원: 물결 진 연못 · 수련잎·분홍 수련 · 물가 바위 · 버드나무   습지원: 구불구불한 물길 · 갈대 · 물길을 따라 휘는 나무 데크
//  주제정원: 마름모·동그라미 꽃밭(빨강·노랑) · 테라코타 화분 · 흰 계단   튤립 개울: 흰·노랑·분홍 튤립 줄 · 판석 다리 · 개울 바위
//  정자 · 숲(단풍 빨강 · 은행 노랑 · 초록 · 소나무) · 구역을 잇는 베이지 산책로 · 벤치 · 가로등
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { NX, HX, HZ } from './mapConst.js';
import { LAKE, WETLAND, BROOK, lakeD, lineD, isBotanicWater } from './botanicPark.js';

const PATH = '#eadcb8', PATH_DK = '#d8c69c', ROCK = ['#a8a39a', '#9a958c', '#b8b2a6'], WOOD = '#b98a5a', WOOD_DK = '#8a5f38';
const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

export function buildBotanicPark(world) {
  const map = world.map, bot = map.botanic;
  if (!bot) return;
  const M = new Merger(), F = new Merger({ round: false }), r = rnd(126834);
  const on = (x, z) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) && bot[map.i(tx, tz)] === 1; };
  const dry = (x, z, pad = 0.3) => on(x, z) && !isBotanicWater(x, z) && lakeD(x, z) > 1 + pad / 3 && lineD(WETLAND, x, z) > 1.1 + pad && lineD(BROOK, x, z) > 0.6 + pad;
  const deco = (x, z, rr) => world.addCollider({ type: 'c', x, z, r: rr, decor: true });
  const rock = new THREE.DodecahedronGeometry(1, 0);
  const used = []; // 나무·화단·정자 자리 (서로 겹치지 않게)
  const free = (x, z, d) => !used.some(([ux, uz, ud]) => Math.hypot(ux - x, uz - z) < d + ud);

  // ── 산책로: 온실 서쪽 문 → 정자 → 습지원 · 호수원 · 주제정원 · 튤립 개울 · 남쪽 카페 (부드러운 곡선 · 폭 0.8) ──
  const routes = [
    [[-132.2, 15.5], [-136, 15], [-139.5, 13.2], [-140.6, 9.6], [-139.6, 6.2], [-136.5, 5.6], [-131, 6.8], [-126.5, 8.6], [-123.5, 11.5]],
    [[-139.5, 13.2], [-144, 13.6], [-148.5, 11.6], [-150, 7.5], [-148.6, 4.6]],
    [[-136, 15], [-138.5, 19.5], [-143.5, 21.5], [-148.5, 20.6]],
    [[-138.5, 19.5], [-136.5, 24.2], [-133, 24.6], [-129.5, 22.5], [-127.5, 20]],
    [[-133, 24.6], [-131.5, 28.5], [-128.5, 31]],
  ];
  const smooth = (pts) => { const out = []; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]; for (let s = 0; s < 6; s++) { const t = s / 6, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3))); } } out.push(pts.at(-1)); return out; };
  const paths = routes.map(smooth), pathPts = paths.flat();
  for (const p of paths) for (let i = 0; i < p.length - 1; i++) {
    const [ax, az] = p[i], [bx, bz] = p[i + 1], len = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (!on(mx, mz) || isBotanicWater(mx, mz)) continue;
    F.box(0.8, 0.025, len + 0.1, PATH, mx, 0.014, mz, Math.atan2(bx - ax, bz - az));
    F.box(0.9, 0.02, len + 0.1, PATH_DK, mx, 0.008, mz, Math.atan2(bx - ax, bz - az));
  }
  const nearPath = (x, z, d) => pathPts.some(([px, pz]) => Math.hypot(px - x, pz - z) < d);

  // ── 호수원: 물가 바위 · 수련잎 · 분홍 수련 · 버드나무 ──
  for (let a = 0, i = 0; a < Math.PI * 2; a += 0.33, i++) {
    const e = 1.08 + (i % 3) * 0.04, x = LAKE.x + Math.cos(a) * LAKE.rx * e, z = LAKE.z + Math.sin(a) * LAKE.rz * e, s = 0.18 + (i % 4) * 0.07;
    if (i % 2 && on(x, z)) M.geom(rock, ROCK[i % 3], x, s * 0.35, z, a, s * 1.4, s * 0.7, s);
  }
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2, k = 0.2 + r() * 0.7, x = LAKE.x + Math.cos(a) * LAKE.rx * k, z = LAKE.z + Math.sin(a) * LAKE.rz * k;
    F.cyl(0.24 + r() * 0.1, 0.24, 0.02, r() < 0.5 ? '#5f9e4a' : '#6fae55', x, -0.52, z, 10);
    if (i % 3 === 0) { for (let p = 0; p < 6; p++) { const pa = (p / 6) * Math.PI * 2; F.box(0.1, 0.03, 0.05, '#f59bb8', x + Math.cos(pa) * 0.08, -0.46, z + Math.sin(pa) * 0.08, -pa, 0, 0.5); } F.sphere(0.04, '#ffcf4a', x, -0.44, z); }
  }
  for (const [x, z] of [[-150.5, 8.5], [-147.2, 13.4], [-140.6, 12.8]]) if (dry(x, z) && free(x, z, 1.2)) { willow(M, x, z, 1.05, r); deco(x, z, 0.3); used.push([x, z, 1.2]); }

  // ── 습지원: 갈대 · 물길을 따라 휘는 나무 데크 (물길 위를 지그재그로 건넘) ──
  const reed = new THREE.ConeGeometry(0.04, 1, 4).toNonIndexed();
  for (let i = 0; i < 220; i++) {
    const t = r(), seg = Math.min(WETLAND.length - 2, Math.floor(t * (WETLAND.length - 1))), u = t * (WETLAND.length - 1) - seg, [ax, az] = WETLAND[seg], [bx, bz] = WETLAND[seg + 1];
    const side = (r() < 0.5 ? -1 : 1) * (0.9 + r() * 1.3), len = Math.hypot(bx - ax, bz - az), x = ax + (bx - ax) * u - ((bz - az) / len) * side, z = az + (bz - az) * u + ((bx - ax) / len) * side, h = 0.4 + r() * 0.5;
    if (!on(x, z) || nearPath(x, z, 0.6)) continue;
    F.geom(reed, r() < 0.5 ? '#8fb85a' : '#b7c46a', x, h / 2, z, 0, 1, h, 1, (r() - 0.5) * 0.3, (r() - 0.5) * 0.3);
  }
  const deck = smooth([[-147, 4.6], [-144, 1.4], [-141, 3.8], [-137.5, 1.6], [-134, 4.6], [-130.5, 3.4]]);
  const walk = [];
  for (let i = 0; i < deck.length - 1; i++) {
    const [ax, az] = deck[i], [bx, bz] = deck[i + 1], len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (!on(mx, mz)) continue;
    F.box(0.9, 0.07, len + 0.04, i % 2 ? WOOD : '#c89462', mx, 0.12, mz, ry);
    for (const s of [-1, 1]) { const ox = Math.cos(ry) * s * 0.45, oz = -Math.sin(ry) * s * 0.45; F.box(0.05, 0.05, len + 0.04, WOOD_DK, mx + ox, 0.52, mz + oz, ry); if (i % 2 === 0) F.box(0.06, 0.42, 0.06, WOOD_DK, ax + ox, 0.33, az + oz); }
    walk.push({ x0: Math.min(ax, bx) - 0.45, x1: Math.max(ax, bx) + 0.45, z0: Math.min(az, bz) - 0.45, z1: Math.max(az, bz) + 0.45 });
  }
  world.walkRects.push(...walk); // 물길 위 데크로 걸어서 건넘

  // ── 주제정원: 마름모·동그라미 꽃밭 (흙 테두리 · 빨강 포인세티아 · 노랑) · 테라코타 화분 · 흰 계단 ──
  const [gx, gz] = [-145.5, 25];
  if (on(gx, gz)) {
    M.box(5.2, 0.1, 4.2, '#c9a27a', gx, 0.05, gz); M.box(5.0, 0.12, 4.0, '#8a5a3a', gx, 0.06, gz);
    M.box(2.6, 0.14, 2.6, '#d9c3a0', gx, 0.07, gz, Math.PI / 4); M.box(2.3, 0.15, 2.3, '#6b4630', gx, 0.08, gz, Math.PI / 4); // 마름모
    M.cyl(0.85, 0.85, 0.16, '#d9c3a0', gx, 0.08, gz, 20); M.cyl(0.72, 0.72, 0.17, '#7a5a3a', gx, 0.09, gz, 20);       // 가운데 동그라미
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, k = 1.15 + (i % 2) * 0.25; F.sphere(0.11, i % 3 ? '#d9283a' : '#f0c43a', gx + Math.cos(a) * k, 0.24, gz + Math.sin(a) * k); }
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; F.sphere(0.09, '#9ccf5a', gx + Math.cos(a) * 0.45, 0.24, gz + Math.sin(a) * 0.45); }
    for (const [dx, dz] of [[-2.2, -1.7], [2.2, -1.7], [-2.2, 1.7], [2.2, 1.7]]) { M.cyl(0.28, 0.2, 0.42, '#c8693c', gx + dx, 0.21, gz + dz, 10); for (let k = 0; k < 4; k++) F.sphere(0.12, k % 2 ? '#d9283a' : '#4f9a3a', gx + dx + (k - 1.5) * 0.08, 0.5, gz + dz); world.addCollider({ type: 'c', x: gx + dx, z: gz + dz, r: 0.3 }); }
    for (let s = 0; s < 3; s++) M.box(2.2, 0.12, 0.35, '#f4f2ec', gx, 0.06 + s * 0.12, gz - 2.4 - s * 0.3); // 흰 계단
    used.push([gx, gz, 3.2]);
  }

  // ── 튤립 개울: 개울 양옆 튤립 줄 · 판석 다리 · 개울 바위 ──
  for (let i = 0; i < 260; i++) {
    const t = r() * 0.999, seg = Math.floor(t * (BROOK.length - 1)), u = t * (BROOK.length - 1) - seg, [ax, az] = BROOK[seg], [bx, bz] = BROOK[seg + 1], len = Math.hypot(bx - ax, bz - az);
    const side = (r() < 0.5 ? -1 : 1) * (0.7 + r() * 1.8), x = ax + (bx - ax) * u - ((bz - az) / len) * side, z = az + (bz - az) * u + ((bx - ax) / len) * side;
    if (!dry(x, z, 0.05) || nearPath(x, z, 0.55)) continue;
    const c = ['#ffffff', '#ffd84a', '#f6a7c5', '#ffe9a0', '#e8417a'][(r() * 5) | 0], h = 0.22 + r() * 0.1;
    F.box(0.02, h, 0.02, '#5a9a3a', x, h / 2, z); F.box(0.05, 0.12, 0.08, '#6aa84a', x + 0.03, 0.06, z, 0.4);
    F.cyl(0.055, 0.04, 0.1, c, x, h + 0.04, z, 6);
  }
  { const [ax, az] = BROOK[1], [bx, bz] = BROOK[2], mx = (ax + bx) / 2, mz = (az + bz) / 2; M.box(0.9, 0.1, 1.4, '#c8c2b4', mx, 0.1, mz, Math.atan2(bx - ax, bz - az) + Math.PI / 2); world.walkRects.push({ x0: mx - 0.6, x1: mx + 0.6, z0: mz - 0.6, z1: mz + 0.6 }); }
  for (const [i, s] of [[0.2, 0.3], [0.55, 0.24], [0.85, 0.28]]) { const seg = Math.floor(i * (BROOK.length - 1)), u = i * (BROOK.length - 1) - seg, [ax, az] = BROOK[seg], [bx, bz] = BROOK[seg + 1]; M.geom(rock, ROCK[seg % 3], ax + (bx - ax) * u, -0.2, az + (bz - az) * u, i * 5, s * 1.6, s, s * 1.1); }

  // ── 정자 (한옥 지붕 · 붉은 기둥) ──
  const [px, pz] = [-143.5, 17.2];
  if (dry(px, pz) && free(px, pz, 1.6)) {
    M.box(2.0, 0.25, 2.0, '#cfc6b4', px, 0.12, pz);
    for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) { M.box(0.12, 1.2, 0.12, '#a83a2a', px + dx, 0.85, pz + dz); world.addCollider({ type: 'c', x: px + dx, z: pz + dz, r: 0.1 }); }
    M.hanokRoof ? M.hanokRoof(2.6, 2.6, 0.7, '#4a4f58', px, 1.5, pz) : M.box(2.6, 0.4, 2.6, '#4a4f58', px, 1.65, pz);
    used.push([px, pz, 1.6]);
  }

  // ── 숲: 단풍(빨강) · 은행(노랑) · 초록 · 소나무 무리 (산책로·물·화단을 비켜) ──
  for (let i = 0; i < 400 && used.length < 120; i++) {
    const x = -152 + r() * 32, z = -2 + r() * 33;
    if (!dry(x, z, 0.4) || nearPath(x, z, 1.0) || !free(x, z, 1.05)) continue;
    const zoneN = Math.sin(x * 0.21) + Math.cos(z * 0.17), p = r();
    if (p < 0.55) continue; // 빈 풀밭도 남김
    used.push([x, z, 1.0]);
    if (zoneN > 0.9) redTree(M, x, z, 0.8 + r() * 0.3, r);
    else world.treeList.push({ x, z, kind: zoneN < -0.8 ? 'ginkgo' : zoneN < -0.2 ? 'pine' : 'round', s: 0.7 + r() * 0.35, ry: r() * 3 });
    deco(x, z, 0.3);
  }
  // ── 들꽃 무리 (풀밭 군데군데) · 벤치 · 가로등 ──
  for (let i = 0; i < 520; i++) {
    const x = -152 + r() * 32, z = -2 + r() * 33;
    if (!dry(x, z, 0.1) || nearPath(x, z, 0.5) || !free(x, z, 0.3)) continue;
    const c = ['#ff8fb8', '#ffd23f', '#b58cff', '#ffffff', '#ff7043'][(Math.sin(x * 0.3) * 2 + Math.cos(z * 0.4) * 2 + 5 | 0) % 5];
    F.box(0.02, 0.16, 0.02, '#5a9a3a', x, 0.08, z); F.sphere(0.05, c, x, 0.18, z);
  }
  for (const [x, z, ry] of [[-137.6, 14], [-141.6, 8.2], [-134, 25.8], [-146.4, 21.8]]) if (dry(x, z, 0.1)) { M.box(0.9, 0.07, 0.3, WOOD, x, 0.42, z, ry); M.box(0.9, 0.24, 0.05, WOOD, x, 0.62, z - 0.14, ry); for (const s of [-0.38, 0.38]) M.box(0.06, 0.42, 0.28, WOOD_DK, x + s, 0.21, z, ry); world.addCollider({ type: 'c', x, z, r: 0.45 }); }
  for (let i = 0; i < paths.length; i++) for (let j = 4; j < paths[i].length; j += 9) {
    const [x, z] = paths[i][j]; const lx = x + 0.7, lz = z;
    if (!dry(lx, lz, 0.05)) continue;
    M.cyl(0.04, 0.05, 1.5, '#3f4a52', lx, 0.75, lz, 6); M.sphere(0.11, '#fff3cf', lx, 1.56, lz);
    world.glowSpots?.push([lx, 1.56, lz, 1.8, '#ffb867', [lx, lz]]); world.addCollider({ type: 'c', x: lx, z: lz, r: 0.1 });
  }
  for (const [mesh, sh] of [[M.build(vcMat()), true], [F.build(vcMat()), false]]) { mesh.castShadow = sh; mesh.receiveShadow = true; world.scene.add(mesh); }
  void NX; void HX; void HZ;
}

function willow(M, x, z, s, r) {
  M.cyl(0.08 * s, 0.12 * s, 1.5 * s, '#7a5a3a', x, 0.75 * s, z, 6);
  M.sphere(0.7 * s, '#8fbf5a', x, 1.75 * s, z, 1, 0.7, 1);
  const twig = new THREE.ConeGeometry(0.09 * s, 1, 4).toNonIndexed();
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + r() * 0.3, R = 0.55 * s, L = (0.9 + r() * 0.4) * s; M.geom(twig, i % 2 ? '#9ccc65' : '#b5d97a', x + Math.cos(a) * R, 1.75 * s - L / 2, z + Math.sin(a) * R, 0, 1, L, 1, Math.PI, 0); }
}
// 단풍나무: 줄기 + 붉은·주황 잎 덩어리
function redTree(M, x, z, s, r) {
  M.cyl(0.08 * s, 0.12 * s, 1.2 * s, '#6e4a2e', x, 0.6 * s, z, 6);
  for (let i = 0; i < 4; i++) { const a = i * 1.7 + r(), R = i ? 0.35 * s : 0; M.sphere((0.55 - i * 0.06) * s, ['#d9532c', '#e8743a', '#c8402a', '#f08a3c'][i], x + Math.cos(a) * R, (1.45 + (i ? 0.1 : 0.25)) * s, z + Math.sin(a) * R, 1, 0.85, 1); }
}
