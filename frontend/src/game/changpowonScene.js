// 서울창포원 정원 모양 (자리는 changpowonGarden.js · 정원 칸 map.changpo · 연못 POND · 아치 다리 ARCH)
//  큰 연못 + 돌 테두리 · 연잎 · 남북으로 가로지르는 나무 아치 다리 (걸어서 건넘: walkRects + 높이 archY)
//  징검돌 길 · 바위 · 나무 울타리 · 벤치 · 꽃: 보라 창포(붓꽃)가 주인공 + 파란 수국 · 분홍·보라 코스모스 · 주황·빨간 꽃 · 라벤더 꽃대
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { NX, HX, HZ, T } from './mapConst.js';
import { POND, ARCH, GARDEN_CORE, pondD, pondEdge, archY } from './changpowonGarden.js';
import { bench } from './hanParkScene.js';

const STONE = ['#dcd8d0', '#c9c4ba', '#e6e2da'], ROCK = ['#9c978f', '#8a867f', '#a9a49b'];
const WOOD = '#b9834e', WOOD_DK = '#8a5a32', LEAF = '#4f9a3a', LEAF_DK = '#3f8530';
const IRIS = ['#7a54c8', '#8e6be0', '#6a48bd', '#9a78e8'];

const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
// 칸 단위로 고정된 잡음 (꽃 무리 종류를 덩어리로)
const cellNoise = (x, z) => { const s = Math.sin(Math.floor(x / 2.2) * 12.9898 + Math.floor(z / 2.2) * 78.233) * 43758.5453; return s - Math.floor(s); };

export function buildChangpowonGarden(ctx) {
  const { world, map, l, tree } = ctx;
  const garden = map.changpo;
  if (!garden) return;
  const M = new Merger(), F = new Merger({ round: false }), r = rnd(37689);
  const inGarden = (x, z) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) && garden[map.i(tx, tz)] === 1; };
  const door = [l.x + (l.door?.[0] || 0), l.z + (l.door?.[1] || 0)];
  const clear = [{ x: door[0], z: door[1], r: 1.3 }]; // 꽃·바위를 안 놓을 자리

  // ── 연못 돌 테두리 (물가를 따라 낮은 판석 · 아치 다리 양 끝은 비움) + 연잎·연꽃 ──
  const edgeAt = (a, k = 1) => { const e = pondEdge(a) * k; return [POND.x + Math.cos(a) * POND.rx * e, POND.z + Math.sin(a) * POND.rz * e]; };
  for (let a = 0, i = 0; a < Math.PI * 2; i++) {
    const [x, z] = edgeAt(a, 1.02), [x2, z2] = edgeAt(a + 0.02, 1.02), ry = Math.atan2(x2 - x, z2 - z);
    const step = 0.44 / Math.hypot(POND.rx * Math.sin(a), POND.rz * Math.cos(a)) * 1.0;
    if (!(Math.abs(x - ARCH.x) < ARCH.hw + 0.25 && (z < ARCH.z0 + 1.2 || z > ARCH.z1 - 1.2))) {
      M.box(0.5, 0.2, 0.34, STONE[i % 3], x, 0.06, z, ry);
      if (i % 3 === 0) M.box(0.26, 0.14, 0.22, STONE[(i + 1) % 3], x + Math.cos(a) * 0.22, 0.04, z + Math.sin(a) * 0.22, ry + 0.4);
    }
    a += step;
  }
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, k = 0.35 + r() * 0.45, [x, z] = edgeAt(a, k);
    if (Math.abs(x - ARCH.x) < 1) continue;
    F.cyl(0.26 + r() * 0.08, 0.26, 0.03, i % 3 ? '#5f9e4a' : '#6fae55', x, -0.52, z, 10);
    if (i % 3 === 0) { F.sphere(0.1, '#f4a6c8', x + 0.08, -0.45, z, 1, 0.7, 1); F.sphere(0.05, '#ffe27a', x + 0.08, -0.4, z); }
  }

  // ── 나무 아치 다리 (남북 · 판자 · 양옆 난간 기둥과 손잡이 · 끝기둥 머리는 짙은 둥근 갓) ──
  const L = ARCH.z1 - ARCH.z0, n = Math.round(L / 0.24);
  for (let i = 0; i < n; i++) {
    const z0 = ARCH.z0 + (L * i) / n, z1 = ARCH.z0 + (L * (i + 1)) / n, zm = (z0 + z1) / 2;
    const y0 = archY(ARCH.x, z0), y1 = archY(ARCH.x, Math.min(z1, ARCH.z1 - 1e-6)), rx = -Math.atan2(y1 - y0, z1 - z0);
    F.box(ARCH.hw * 2, 0.08, (z1 - z0) + 0.01, i % 2 ? WOOD : '#c89462', ARCH.x, archY(ARCH.x, zm) - 0.04, zm, 0, rx);
    F.box(0.12, 0.12, (z1 - z0) + 0.02, WOOD_DK, ARCH.x - ARCH.hw + 0.06, archY(ARCH.x, zm) - 0.12, zm, 0, rx);
    F.box(0.12, 0.12, (z1 - z0) + 0.02, WOOD_DK, ARCH.x + ARCH.hw - 0.06, archY(ARCH.x, zm) - 0.12, zm, 0, rx);
  }
  for (const sg of [-1, 1]) {
    const x = ARCH.x + sg * (ARCH.hw - 0.05), posts = 7;
    let prev = null;
    for (let i = 0; i <= posts; i++) {
      const z = ARCH.z0 + 0.15 + ((L - 0.3) * i) / posts, y = archY(ARCH.x, z), end = i === 0 || i === posts;
      M.box(end ? 0.16 : 0.1, 0.6, end ? 0.16 : 0.1, WOOD_DK, x, y + 0.3, z);
      if (end) M.sphere(0.11, '#5a3a22', x, y + 0.64, z);
      if (prev) {
        const mz = (prev.z + z) / 2, my = (prev.y + y) / 2, len = Math.hypot(z - prev.z, y - prev.y), rx = -Math.atan2(y - prev.y, z - prev.z);
        F.box(0.07, 0.06, len, WOOD, x, my + 0.56, mz, 0, rx);
        F.box(0.05, 0.05, len, WOOD, x, my + 0.3, mz, 0, rx);
      }
      prev = { z, y };
    }
    world.addCollider({ type: 'r', x0: x - 0.05, x1: x + 0.05, z0: ARCH.z0 + 0.4, z1: ARCH.z1 - 0.4 });
  }
  world.walkRects.push({ x0: ARCH.x - ARCH.hw + 0.08, x1: ARCH.x + ARCH.hw - 0.08, z0: ARCH.z0 - 0.3, z1: ARCH.z1 + 0.3 });
  const g0 = world.groundY;
  if (g0) world.groundY = (x, z) => archY(x, z) ?? g0(x, z); // 다리 위는 아치 높이 (사람·카메라)
  clear.push({ x: ARCH.x, z: ARCH.z0 - 0.4, r: 1.1 }, { x: ARCH.x, z: ARCH.z1 + 0.4, r: 1.1 });

  // ── 징검돌 길: 출입구 → 다리 북쪽 끝 · 다리 남쪽 끝 → 연못 서쪽을 돌아 정원 서남쪽 ──
  const stonePath = [[door[0], door[1] - 0.2], [door[0] - 1.2, door[1] + 0.2], [ARCH.x + 0.4, ARCH.z0 - 0.9], [ARCH.x, ARCH.z0 - 0.3]];
  const southPath = [[ARCH.x, ARCH.z1 + 0.35], [ARCH.x - 1.2, ARCH.z1 + 0.9], [POND.x - POND.rx * 0.7, POND.z + POND.rz + 1.3], [POND.x - POND.rx - 1.4, POND.z + 0.6], [POND.x - POND.rx - 1.6, POND.z - 1.6], [POND.x - POND.rx - 0.6, POND.z - POND.rz - 1.0], [ARCH.x - 1.3, ARCH.z0 - 0.7]];
  const stones = [];
  for (const path of [stonePath, southPath]) for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1], len = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(len / 0.55));
    for (let j = 0; j < m; j++) {
      const t = (j + 0.5) / m, x = ax + (bx - ax) * t + (r() - 0.5) * 0.12, z = az + (bz - az) * t + (r() - 0.5) * 0.12;
      if (!inGarden(x, z) || pondD(x, z) < 1.12) continue;
      F.cyl(0.2 + r() * 0.07, 0.24 + r() * 0.06, 0.06, STONE[j % 3], x, 0.03, z, 9, 1.15, 0.9);
      stones.push([x, z]);
    }
  }
  const onPath = (x, z, d) => stones.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < d);

  // ── 바위 (둥근 다면체 · 연못가와 정원 가장자리) ──
  const rockG = new THREE.DodecahedronGeometry(1, 0);
  for (const [a, k, s] of [[0.4, 1.35, 0.42], [1.9, 1.3, 0.34], [2.7, 1.45, 0.5], [3.9, 1.3, 0.3], [5.2, 1.4, 0.44], [5.9, 1.28, 0.28]]) {
    const [x, z] = edgeAt(a, k);
    if (!inGarden(x, z) || onPath(x, z, 0.6) || clear.some((c) => Math.hypot(c.x - x, c.z - z) < c.r)) continue;
    M.geom(rockG, ROCK[(a * 3 | 0) % 3], x, s * 0.45, z, a, s * 1.2, s * 0.8, s);
    M.geom(rockG, ROCK[(a * 5 | 0) % 3], x + s * 0.9, s * 0.25, z + s * 0.4, a + 1, s * 0.6, s * 0.45, s * 0.55);
    world.addCollider({ type: 'c', x, z, r: s * 1.1 });
    clear.push({ x, z, r: s * 1.6 + 0.3 });
  }

  // ── 벤치 (연못을 바라봄) ──
  for (const a of [0.9, 2.3, 3.6, 5.5]) {
    const [x, z] = edgeAt(a, 1.62);
    if (!inGarden(x, z) || onPath(x, z, 0.9) || clear.some((c) => Math.hypot(c.x - x, c.z - z) < c.r)) continue;
    bench(M, x, z, Math.atan2(POND.x - x, POND.z - z), world);
    world.addCollider({ type: 'c', x, z, r: 0.5 });
    clear.push({ x, z, r: 1.2 });
  }

  // ── 나무 울타리: 정원 칸 바깥 가장자리 (물·모래 쪽은 빼고 · 출입구 앞은 비움) ──
  buildFence(world, map, garden, M, clear, door);

  // ── 꽃: 0.5칸 격자 · 연못가 띠와 부지 안은 보라 창포가 가득 · 덩어리마다 다른 꽃 섞음 ──
  for (let z = -150; z < -125; z += 0.5) for (let x = 34; x < 72; x += 0.5) {
    const jx = x + (r() - 0.5) * 0.3, jz = z + (r() - 0.5) * 0.3;
    if (!inGarden(jx, jz) || !inGarden(jx + 0.3, jz) || !inGarden(jx - 0.3, jz) || !inGarden(jx, jz + 0.3) || !inGarden(jx, jz - 0.3)) continue;
    const pd = pondD(jx, jz);
    if (pd < 1.16 || onPath(jx, jz, 0.42) || clear.some((c) => Math.hypot(c.x - jx, c.z - jz) < c.r) || archY(jx, jz) !== null) continue;
    const outer = jx < GARDEN_CORE.x0 || jz > GARDEN_CORE.z1; // 넓힌 들판: 꽃 듬성 · 창포 덩어리 사이 풀밭
    if (r() > (pd < 1.9 ? 0.85 : outer ? 0.32 : 0.6)) continue;
    const n0 = cellNoise(jx, jz), kind = pd < 1.75 || n0 < 0.45 ? 'iris' : n0 < 0.58 ? 'hydrangea' : n0 < 0.72 ? 'cosmos' : n0 < 0.86 ? 'lavender' : 'orange';
    flower(F, kind, jx, jz, r);
  }

  // ── 나무: 정원 네 귀퉁이 쪽 둥근 나무 · 소나무 (울타리 안쪽) ──
  // 넓힌 서쪽·남쪽 들판에도 나무 무리 (소나무 · 둥근 나무 · 단풍)
  const outerTrees = [[38.5, -142.5, 'pine'], [41.5, -139, 'round'], [39, -134.5, 'maple'], [44.5, -143.5, 'round'], [46.5, -136.5, 'pine'], [42.5, -130, 'round'], [37.5, -128.5, 'pine'], [47.5, -128, 'maple'], [55, -128, 'round'], [61.5, -128.2, 'pine']];
  for (const [x, z, kind] of [[51.5, -143.5, 'pine'], [51.6, -131.6, 'round'], [66.8, -132.2, 'round'], [53.6, -140.2, 'round'], [64.6, -131.4, 'pine'], ...outerTrees]) {
    if (!inGarden(x, z) || onPath(x, z, 0.8) || pondD(x, z) < 1.3) continue;
    tree(x - l.x, z - l.z, kind, 0.85);
  }

  for (const [mesh, shadow] of [[M.build(vcMat()), true], [F.build(vcMat()), false]]) { mesh.castShadow = shadow; mesh.receiveShadow = true; world.scene.add(mesh); }
}

// 울타리: 정원 칸 중 이웃(4방향)이 정원 밖 땅인 변을 따라 낮은 나무 울타리 (물·모래 쪽 변은 없음 · 북쪽 출입구 앞 · 아치 다리 남쪽 끝은 비움)
function buildFence(world, map, garden, M, clear, door) {
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let k = 0; k < garden.length; k++) {
    if (garden[k] !== 1) continue;
    const tx = k % NX, tz = (k / NX) | 0, cx = tx + 0.5 - HX, cz = tz + 0.5 - HZ;
    for (const [dx, dz] of N4) {
      if (!map.inb(tx + dx, tz + dz)) continue;
      const j = map.i(tx + dx, tz + dz);
      if (garden[j] === 1) continue;
      const t = map.tile[j];
      if (t === T.WATER || t === T.SAND || t === T.BRIDGE) continue; // 물·모래 쪽은 울타리 없음
      const ex = cx + dx * 0.42, ez = cz + dz * 0.42;
      if (Math.hypot(ex - door[0], ez - door[1]) < 2.2 || Math.hypot(ex - ARCH.x, ez - ARCH.z1) < 1.6) continue; // 북쪽 출입구 · 아치 다리 남쪽 끝(남쪽 출입구)
      const along = dx ? 'z' : 'x', ry = along === 'z' ? 0 : Math.PI / 2;
      for (const o of [-0.5, 0]) { const px = ex + (along === 'x' ? o : 0), pz = ez + (along === 'z' ? o : 0); M.cyl(0.07, 0.08, 0.5, WOOD_DK, px, 0.25, pz, 6); M.sphere(0.075, WOOD, px, 0.5, pz); }
      for (const y of [0.18, 0.36]) M.box(0.06, 0.07, 1.0, WOOD, ex, y, ez, ry);
      world.addCollider(along === 'z' ? { type: 'r', x0: ex - 0.06, x1: ex + 0.06, z0: ez - 0.5, z1: ez + 0.5 } : { type: 'r', x0: ex - 0.5, x1: ex + 0.5, z0: ez - 0.06, z1: ez + 0.06 });
      clear.push({ x: ex, z: ez, r: 0.35 });
    }
  }
}

// 꽃 하나 (F: 판판한 상자 Merger)
function flower(F, kind, x, z, r) {
  const h = 0.3 + r() * 0.16;
  if (kind === 'iris') {
    // 칼처럼 곧은 잎 셋 + 꽃대 + 보라 꽃잎 셋(아래로 늘어진 둘 · 위로 선 하나) + 노란 무늬
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + r(); F.box(0.035, h * 0.9, 0.09, i % 2 ? LEAF : LEAF_DK, x + Math.cos(a) * 0.05, h * 0.45, z + Math.sin(a) * 0.05, a, 0.12 * (i - 1), 0); }
    F.box(0.025, h, 0.025, LEAF_DK, x, h / 2, z);
    const c = IRIS[(r() * IRIS.length) | 0];
    for (let i = 0; i < 3; i++) { const a = i * 2.09 + r() * 0.3; F.box(0.13, 0.03, 0.07, c, x + Math.cos(a) * 0.06, h + 0.02, z + Math.sin(a) * 0.06, -a, 0, -0.5); }
    F.box(0.05, 0.1, 0.05, c, x, h + 0.08, z);
    F.box(0.035, 0.012, 0.035, '#ffd84a', x, h + 0.045, z);
  } else if (kind === 'hydrangea') {
    F.sphere(0.2, LEAF, x, 0.16, z, 1.2, 0.8, 1.2);
    const c = r() < 0.75 ? '#6f8fe8' : '#8fa8f0';
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + r(); F.sphere(0.12, i ? c : '#5a78d8', x + Math.cos(a) * 0.1, 0.32 + r() * 0.06, z + Math.sin(a) * 0.1); }
  } else if (kind === 'cosmos') {
    for (let i = 0; i < 2; i++) {
      const ox = (r() - 0.5) * 0.18, oz = (r() - 0.5) * 0.18, hh = h + 0.12 + r() * 0.1, c = r() < 0.55 ? '#f28dc2' : r() < 0.5 ? '#c27ae6' : '#ffb3d6';
      F.box(0.02, hh, 0.02, LEAF, x + ox, hh / 2, z + oz);
      F.cyl(0.11, 0.11, 0.02, c, x + ox, hh, z + oz, 8);
      F.cyl(0.035, 0.035, 0.03, '#ffd23f', x + ox, hh + 0.01, z + oz, 6);
    }
  } else if (kind === 'lavender') {
    for (let i = 0; i < 3; i++) { const ox = (i - 1) * 0.06, hh = h + 0.1 + r() * 0.1; F.box(0.02, hh, 0.02, LEAF_DK, x + ox, hh / 2, z + (r() - 0.5) * 0.06); F.box(0.05, 0.18, 0.05, i % 2 ? '#a58ae0' : '#8f72d6', x + ox, hh - 0.02, z); }
  } else {
    // 주황·빨간 꽃 (메리골드·양귀비 느낌): 둥근 덤불 잎 + 꽃송이 둘
    F.sphere(0.13, LEAF, x, 0.1, z, 1.2, 0.7, 1.2);
    for (let i = 0; i < 2; i++) { const c = r() < 0.5 ? '#f08a3c' : '#e5483a', ox = (r() - 0.5) * 0.16, oz = (r() - 0.5) * 0.16; F.box(0.02, h * 0.7, 0.02, LEAF, x + ox, h * 0.35, z + oz); F.sphere(0.075, c, x + ox, h * 0.72, z + oz, 1, 0.75, 1); F.sphere(0.03, '#5a3a1a', x + ox, h * 0.76, z + oz); }
  }
}
