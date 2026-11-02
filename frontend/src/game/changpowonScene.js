// 서울창포원 정원 모양 (자리는 changpowonGarden.js · 정원 칸 map.changpo · 연못 POND · 아치 다리 ARCH)
//  큰 연못 + 돌 테두리 · 연잎 · 남북으로 가로지르는 나무 아치 다리 (걸어서 건넘: walkRects + 높이 archY)
//  징검돌 길 · 바위 · 벤치 · 꽃: 보라·분홍 아네모네가 주인공 + 보라 히아신스 꽃대 · 짙은 보라 튤립 · 연보라 버베나 · 파란 수국 · 붓꽃 (바깥 울타리 없음)
//  정원 전체가 한 층 높은 대지 위 (licenseHill.js · 바깥 물가 한 칸은 낮은 둑) → 모양은 대지 칸에만 · 메시째 HILL_H 만큼 올림 · 연못 물도 대지 높이에
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { POND, ARCH, GARDEN_CORE, pondD, pondEdge, archY } from './changpowonGarden.js';
import { bench } from './hanParkScene.js';
import { HILL_H, SIDE_STAIRS, onPlateau } from './licenseHill.js';

const STONE = ['#dcd8d0', '#c9c4ba', '#e6e2da'], ROCK = ['#9c978f', '#8a867f', '#a9a49b'];
const WOOD = '#b9834e', WOOD_DK = '#8a5a32', LEAF = '#4f9a3a', LEAF_DK = '#3f8530';

const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
// 칸 단위로 고정된 잡음 (꽃 무리 종류를 덩어리로)
const cellNoise = (x, z) => { const s = Math.sin(Math.floor(x / 2.2) * 12.9898 + Math.floor(z / 2.2) * 78.233) * 43758.5453; return s - Math.floor(s); };

export function buildChangpowonGarden(ctx) {
  const { world, map, l, tree } = ctx;
  const garden = map.changpo;
  if (!garden) return;
  const M = new Merger(), F = new Merger({ round: false }), r = rnd(37689);
  const inGarden = (x, z) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) && garden[map.i(tx, tz)] === 1 && onPlateau(map, x, z); };
  const door = [l.x + (l.door?.[0] || 0), l.z + (l.door?.[1] || 0)];
  const clear = [{ x: door[0], z: door[1], r: 1.3 }]; // 꽃·바위를 안 놓을 자리
  const stairTops = SIDE_STAIRS.map((S) => ({ x: S.dir === 'e' ? S.x0 - 0.8 : S.x1 + 0.8, z: (S.z0 + S.z1) / 2, r: 1.6 })); // 동·서 계단 꼭대기 앞 (licenseHill.js · 나무도 비움)
  clear.push(...stairTops);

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
  if (g0) world.groundY = (x, z) => { const a = archY(x, z); return a === null ? g0(x, z) : a + HILL_H; }; // 다리 위는 아치 높이 (사람·카메라 · 대지 위)
  const l0 = world.levelY;
  if (l0) world.levelY = (x, z, y) => { const a = archY(x, z); return a === null ? l0(x, z, y) : a + HILL_H; };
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

  // ── 꽃: 0.5칸 격자 · 연못가 띠와 부지 안은 보라·분홍 아네모네(창포원 꽃밭 주인공)가 가득 · 덩어리마다 히아신스·튤립·버베나·수국 ──
  for (let z = -150; z < -125; z += 0.5) for (let x = 34; x < 72; x += 0.5) {
    const jx = x + (r() - 0.5) * 0.3, jz = z + (r() - 0.5) * 0.3;
    if (!inGarden(jx, jz) || !inGarden(jx + 0.3, jz) || !inGarden(jx - 0.3, jz) || !inGarden(jx, jz + 0.3) || !inGarden(jx, jz - 0.3)) continue;
    const pd = pondD(jx, jz);
    if (pd < 1.16 || onPath(jx, jz, 0.42) || clear.some((c) => Math.hypot(c.x - jx, c.z - jz) < c.r) || archY(jx, jz) !== null) continue;
    const outer = jx < GARDEN_CORE.x0 || jz > GARDEN_CORE.z1; // 넓힌 들판: 꽃 듬성 · 창포 덩어리 사이 풀밭
    if (r() > (pd < 1.9 ? 0.85 : outer ? 0.32 : 0.6)) continue;
    const n0 = cellNoise(jx, jz), kind = pd < 1.4 && n0 > 0.3 ? 'iris' : pd < 1.75 || n0 < 0.42 ? 'anemone' : n0 < 0.58 ? 'hyacinth' : n0 < 0.7 ? 'tulip' : n0 < 0.84 ? 'pom' : 'hydrangea';
    flower(F, kind, jx, jz, r);
  }

  // ── 나무: 정원 네 귀퉁이 쪽 둥근 나무 · 소나무 ──
  // 넓힌 서쪽·남쪽 들판에도 나무 무리 (소나무 · 둥근 나무 · 단풍)
  const outerTrees = [[38.5, -142.5, 'pine'], [41.5, -139, 'round'], [39, -134.5, 'maple'], [44.5, -143.5, 'round'], [46.5, -136.5, 'pine'], [42.5, -130, 'round'], [37.5, -128.5, 'pine'], [47.5, -128, 'maple'], [55, -128, 'round'], [61.5, -128.2, 'pine']];
  for (const [x, z, kind] of [[51.5, -143.5, 'pine'], [51.6, -131.6, 'round'], [66.8, -132.2, 'round'], [53.6, -140.2, 'round'], [64.6, -131.4, 'pine'], ...outerTrees]) {
    if (!inGarden(x, z) || onPath(x, z, 0.8) || pondD(x, z) < 1.3 || stairTops.some((c) => Math.hypot(c.x - x, c.z - z) < c.r)) continue;
    tree(x - l.x, z - l.z, kind, 0.85);
  }

  // ── 대지 위 연못: 물가 안쪽 흙벽 (땅 그림이 물 칸에서 뚫린 자리 둘레 · 위는 잔디 턱) + 아래 땅 물과 같은 깊이의 물 ──
  for (let a = 0; a < Math.PI * 2; a += 0.06) {
    const [x, z] = edgeAt(a + 0.03, 1.02), [x0, z0] = edgeAt(a, 1.02), [x1, z1] = edgeAt(a + 0.06, 1.02);
    const len = Math.hypot(x1 - x0, z1 - z0) + 0.02, ry = -Math.atan2(z1 - z0, x1 - x0);
    F.box(len, 0.08, 0.12, '#5aa83c', x, -0.04, z, ry);
    F.box(len, 0.62, 0.1, '#c48c56', x, -0.39, z, ry);
  }
  world.scene.add(raisedPond(world, edgeAt));

  for (const [mesh, shadow] of [[M.build(vcMat()), true], [F.build(vcMat()), false]]) { mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.position.y = HILL_H; world.scene.add(mesh); }
}

// 대지 위 연못 물: 섬 물판(world.water)과 같은 재질 · 같은 uv 자리 (물결이 같이 흐름) · 아래 땅 물과 같은 깊이 (물판 -0.55)
function raisedPond(world, edgeAt) {
  const pos = [], uv = [], nor = [], y = HILL_H - 0.55;
  const put = (x, z) => { pos.push(x, y, z); uv.push((x + 450) / 900, (450 - z) / 900); nor.push(0, 1, 0); };
  for (let i = 0, N = 96; i < N; i++) {
    const [ax, az] = edgeAt((i / N) * Math.PI * 2, 1.06), [bx, bz] = edgeAt(((i + 1) / N) * Math.PI * 2, 1.06);
    put(POND.x, POND.z); put(bx, bz); put(ax, az);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return new THREE.Mesh(g, world.water.material);
}

// 꽃 하나 (F: 판판한 Merger) · 꽃잎은 납작한 팔면체 (낮은 다각형 · 꽃잎 모양 마름모)
//  anemone: 꽃잎 여섯 장이 위로 살짝 벌어진 큰 꽃 — 보라(짙은 가운데) 또는 연분홍 + 진분홍 안쪽 고리 + 검은 가운데 (참고 그림)
//  hyacinth: 작은 꽃송이가 층층이 쌓인 보라 꽃대 · tulip: 짙은 보라 컵 꽃 · pom: 연보라 동글동글 버베나 · hydrangea: 파란 수국
const PETAL = new THREE.OctahedronGeometry(1, 0).toNonIndexed();
const ANEMONE = [['#5a3db6', '#3d2a86'], ['#6a4bc8', '#43308f'], ['#f7cfe0', '#d6417f'], ['#f9dbe8', '#e0538d']]; // [꽃잎, 안쪽 고리]
function petals(F, x, y, z, n, off, sx, sz, tilt, color, a0 = 0) {
  for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2; F.geom(PETAL, color, x + Math.cos(a) * off, y, z - Math.sin(a) * off, a, sx, 0.016, sz, 0, tilt); }
}
// 붓꽃(창포): [위로 선 꽃잎, 아래로 처진 꽃잎] — 보라 · 파랑 · 노랑
const IRIS = [['#8a6ae0', '#5a3db6'], ['#6f8ff0', '#3f5fc8'], ['#ffe066', '#f2b81f'], ['#a58ae8', '#6a4bc8']];
export function flower(F, kind, x, z, r, colors = ANEMONE) { // colors: anemone 꽃잎 색 [꽃잎, 안쪽 고리] 목록 (뚝섬 꽃밭은 주황 · 빨강)
  const h = 0.3 + r() * 0.16;
  const stem = (hh, ox = 0, oz = 0) => F.box(0.022, hh, 0.022, LEAF_DK, x + ox, hh / 2, z + oz);
  const leaves = (n, len) => { for (let i = 0; i < n; i++) { const a = i * 2.4 + r(); F.geom(PETAL, i % 2 ? LEAF : LEAF_DK, x + Math.cos(a) * len * 0.6, 0.06, z - Math.sin(a) * len * 0.6, a, len, 0.015, len * 0.35, 0, 0.25); } };
  if (kind === 'anemone') {
    const [pc, ring] = colors[(r() * colors.length) | 0], y = h + 0.02, a0 = r();
    leaves(3, 0.12); stem(h);
    petals(F, x, y, z, 6, 0.115, 0.13, 0.09, 0.32, pc, a0);             // 큰 꽃잎 여섯
    petals(F, x, y + 0.014, z, 6, 0.06, 0.075, 0.05, 0.3, ring, a0 + 0.5); // 안쪽 고리
    F.geom(PETAL, '#241730', x, y + 0.03, z, 0, 0.05, 0.028, 0.05);       // 검은 가운데
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; F.box(0.016, 0.016, 0.016, '#2e1f3c', x + Math.cos(a) * 0.068, y + 0.034, z - Math.sin(a) * 0.068); } // 가운데 둘레 점
  } else if (kind === 'iris') {
    // 칼처럼 곧게 선 긴 잎 + 꽃대 끝에 위로 선 꽃잎 셋 · 아래로 처진 꽃잎 셋 (안쪽에 노란 무늬)
    const [up, fall] = IRIS[(r() * IRIS.length) | 0];
    for (let i = 0; i < 4; i++) { const a = i * 1.6 + r(); F.geom(PETAL, i % 2 ? LEAF : LEAF_DK, x + Math.cos(a) * 0.03, 0.17, z - Math.sin(a) * 0.03, a, 0.012, 0.17, 0.028, 0, i % 2 ? 0.16 : -0.16); }
    stem(h);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + r(), b = a + Math.PI / 3;
      F.geom(PETAL, fall, x + Math.cos(a) * 0.065, h - 0.012, z - Math.sin(a) * 0.065, a, 0.07, 0.014, 0.036, 0, -0.45);
      F.geom(PETAL, '#ffd23f', x + Math.cos(a) * 0.045, h + 0.002, z - Math.sin(a) * 0.045, a, 0.026, 0.01, 0.012, 0, -0.45);
      F.geom(PETAL, up, x + Math.cos(b) * 0.02, h + 0.055, z - Math.sin(b) * 0.02, b, 0.022, 0.06, 0.018, 0, -0.2);
    }
  } else if (kind === 'hyacinth') {
    leaves(3, 0.1); stem(h * 0.7);
    const c = r() < 0.6 ? ['#8a6fe0', '#7558d0'] : ['#a58ae8', '#8f72d6'];
    for (let k = 0; k < 6; k++) { const y = h * 0.62 + k * 0.045, rr = 0.045 - k * 0.004; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + k * 0.6; F.geom(PETAL, c[(i + k) % 2], x + Math.cos(a) * rr, y, z - Math.sin(a) * rr, a, 0.024, 0.024, 0.024); } }
  } else if (kind === 'tulip') {
    leaves(2, 0.13); stem(h);
    const c = r() < 0.7 ? '#5b2fa0' : '#7a3fc0';
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; F.geom(PETAL, c, x + Math.cos(a) * 0.028, h + 0.05, z - Math.sin(a) * 0.028, a, 0.035, 0.065, 0.03, 0, -0.18); }
    F.geom(PETAL, '#4a2585', x, h + 0.04, z, 0, 0.03, 0.05, 0.03);
  } else if (kind === 'pom') {
    leaves(3, 0.1); stem(h * 0.8);
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; F.geom(PETAL, i % 2 ? '#b07ae0' : '#c79aee', x + Math.cos(a) * 0.045, h * 0.8 + 0.02 + (i % 3) * 0.012, z - Math.sin(a) * 0.045, a, 0.035, 0.03, 0.035); }
    F.geom(PETAL, '#9a62d6', x, h * 0.8 + 0.05, z, 0, 0.04, 0.035, 0.04);
  } else {
    F.sphere(0.2, LEAF, x, 0.16, z, 1.2, 0.8, 1.2);
    const c = r() < 0.75 ? '#6f8fe8' : '#8fa8f0';
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + r(); F.sphere(0.12, i ? c : '#5a78d8', x + Math.cos(a) * 0.1, 0.32 + r() * 0.06, z + Math.sin(a) * 0.1); }
  }
}
