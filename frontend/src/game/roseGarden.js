// 중랑 장미공원: 위에서 보면 좌우·상하 대칭인 18×18칸 정원 (landmarkSites.js rosepark · size [9, 9] · 배율 1)
//  가운데 둥근 분수 → 사방으로 뻗는 돌길 + 둥근 고리길 + 바깥 둘레길 · 돌길 사이 잔디 화단에 장미 덤불과 낮은 둥근 생울타리
//  벤치는 분수를 바라보게 8개, 가로등은 돌길 교차점에 12개 (world.buildLamps 가 등 하나짜리 가로등으로 그림), 서쪽(중랑천 둑길) 입구에 장미 아치
//  좌표는 부지 가운데 기준 (x 동, z 남) · 배치는 1사분면(x ≥ 0, z ≥ 0)에서 만들어 네 방향으로 뒤집음 → 정확히 대칭 (입구 아치·생울타리 틈만 서쪽)
//  장미·덤불·생울타리·판석은 InstancedMesh 몇 개로 묶음 (gardenStats: 삼각형 수)
import * as THREE from 'three';
import { basic, toonMat, soft } from './toon.js';
import { vcMat } from './city.js';

export const GARDEN = Object.freeze({
  half: 9,            // 부지 반폭 (칸)
  ring: [7.0, 8.0],   // 바깥 둘레길 (가운데에서 안쪽·바깥쪽 끝까지)
  hedge: 8.55,        // 바깥 생울타리 줄
  gate: 1.3,          // 서쪽 입구: 생울타리 틈 반폭
  plaza: 3.0,         // 분수 광장 반지름
  basin: 1.62,        // 분수 수반 바깥 반지름
  loop: [4.55, 5.45], // 둥근 고리길
  cross: 0.7,         // 사방 돌길 반폭
  pad: [5.45, 6.45, 0.75], // 대각선 벤치 자리 (반지름 구간 · 대각선에서 반폭)
});
const G = GARDEN;
const EDGE = 0.22; // 생울타리 줄: 돌길 끝에서 화단 안쪽으로

// 돌을 깐 자리인지 (광장·고리길·사방 돌길·둘레길·벤치 자리·서쪽 입구)
export function paved(x, z) {
  const ax = Math.abs(x), az = Math.abs(z), m = Math.max(ax, az), r = Math.hypot(x, z);
  if (m > G.half) return false;
  if (x <= -G.ring[1] && az < G.cross) return true;              // 서쪽 입구 (둘레길 → 부지 끝)
  if (m > G.ring[1]) return false;
  if (m >= G.ring[0]) return true;                                // 둘레길
  if (r <= G.plaza) return true;
  if (r >= G.loop[0] && r <= G.loop[1]) return true;
  if (ax < G.cross || az < G.cross) return true;
  return r >= G.pad[0] && r <= G.pad[1] && Math.abs(ax - az) < G.pad[2];
}
// 화단 (둘레길 안쪽 잔디 중 돌이 없는 곳)
export const bed = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < G.ring[0] && !paved(x, z);

// 자리마다 고정된 값 0..1 (같은 자리 → 같은 값: 대칭인 네 자리가 같은 색·크기)
const hash = (a, b, c = 0) => { const h = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return h - Math.floor(h); };
// 1사분면 자리를 네 방향으로 (축 위 자리는 겹치지 않게 한 번만)
const mirror4 = (list) => {
  const out = [], seen = new Set();
  for (const p of list) for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const q = { ...p, x: p.x * sx, z: p.z * sz };
    if (p.ry !== undefined) q.ry = Math.atan2(Math.sin(p.ry) * sx, Math.cos(p.ry) * sz); // 앞(+z) 방향도 같이 뒤집음
    const key = `${q.x.toFixed(3)},${q.z.toFixed(3)}`;
    if (!seen.has(key)) { seen.add(key); out.push(q); }
  }
  return out;
};

const ROSE_COLORS = { pink: ['#ff8fb8', '#f772a3', '#ffa9c8'], red: ['#e8415a', '#d92b3a', '#c8263c'], white: ['#fff3f5'] };
const roseColor = (v, w) => (v < 0.13 ? ROSE_COLORS.white[0] : v < 0.58 ? ROSE_COLORS.pink[(w * 3) | 0] : ROSE_COLORS.red[(w * 3) | 0]);

// 정원 배치 (순수 데이터 · 부지 가운데 기준)
let LAYOUT = null;
export function gardenLayout() {
  if (LAYOUT) return LAYOUT;
  // 벤치: 분수 광장 대각선 4개 + 고리길 바깥 대각선 벤치 자리 4개 · 모두 분수를 바라봄 (앞 = 가운데 쪽)
  const d1 = 2.55 / Math.SQRT2, d2 = 5.95 / Math.SQRT2;
  const benches = mirror4([{ x: d1, z: d1 }, { x: d2, z: d2 }].map((p) => ({ ...p, ry: Math.atan2(-p.x, -p.z) })));
  // 가로등: 사방 돌길이 고리길과 만나는 모퉁이 8개 + 둘레길 네 모서리 (팔이 돌길과 나란히)
  const lamps = mirror4([{ x: 1.15, z: 5.95, ry: Math.PI / 2 }, { x: 5.95, z: 1.15, ry: 0 }, { x: 7.5, z: 7.5, ry: Math.PI / 4 }]);
  // 화분 침엽수: 바깥 화단 네 모서리
  const conifers = mirror4([{ x: 6.2, z: 6.2 }]);
  const keepOut = [...lamps.map((p) => [p.x, p.z, 0.42]), ...conifers.map((p) => [p.x, p.z, 0.55])];
  const clear = (x, z, pad = 0) => keepOut.every(([px, pz, r]) => Math.hypot(x - px, z - pz) > r + pad);

  // 화단 테두리 낮은 생울타리: 돌길 가장자리에서 EDGE 만큼 화단 안쪽 줄을 따라 0.3칸마다 (화단 안 · 등·나무 자리 빼고)
  const q1 = [];
  const along = (fn, len) => { const n = Math.max(1, Math.round(len / 0.3)); for (let i = 0; i <= n; i++) q1.push(fn(i / n)); };
  for (const r of [G.plaza + EDGE, G.loop[0] - EDGE, G.loop[1] + EDGE]) along((u) => ({ x: r * Math.cos(u * Math.PI / 2), z: r * Math.sin(u * Math.PI / 2) }), (r * Math.PI) / 2);
  along((u) => ({ x: G.cross + EDGE, z: u * G.ring[0] }), G.ring[0]);
  along((u) => ({ x: u * G.ring[0], z: G.cross + EDGE }), G.ring[0]);
  along((u) => ({ x: G.ring[0] - EDGE, z: u * G.ring[0] }), G.ring[0]);
  along((u) => ({ x: u * G.ring[0], z: G.ring[0] - EDGE }), G.ring[0]);
  // 벤치 자리 둘레 (대각선 양옆 줄 + 바깥 호)
  const padSide = (s) => (u) => { const r = G.pad[0] + u * (G.pad[1] - G.pad[0] + EDGE), o = (G.pad[2] + EDGE) / Math.SQRT2, c = r / Math.SQRT2; return { x: c + s * o, z: c - s * o }; };
  along(padSide(1), 1.2); along(padSide(-1), 1.2);
  along((u) => { const a = Math.PI / 4 + (u - 0.5) * 0.36, r = G.pad[1] + EDGE; return { x: r * Math.cos(a), z: r * Math.sin(a) }; }, 2.4);
  const edging = [];
  for (const p of q1) {
    if (!bed(p.x, p.z) || !clear(p.x, p.z) || edging.some((e) => Math.hypot(e.x - p.x, e.z - p.z) < 0.22)) continue;
    edging.push({ ...p, s: 0.9 + hash(p.x, p.z) * 0.2 });
  }
  const hedges = mirror4(edging);

  // 장미 덤불: 화단 안 0.46칸 간격 (자리마다 조금씩 흔듦) · 생울타리·등·나무에서 떨어진 자리
  const bushes = [];
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
    const x = 0.23 + i * 0.46 + (hash(i, j, 1) - 0.5) * 0.12, z = 0.23 + j * 0.46 + (hash(i, j, 2) - 0.5) * 0.12;
    if (![[0, 0], [0.24, 0], [-0.24, 0], [0, 0.24], [0, -0.24]].every(([dx, dz]) => bed(x + dx, z + dz))) continue;
    if (!clear(x, z, 0.08) || edging.some((e) => Math.hypot(e.x - x, e.z - z) < 0.3)) continue;
    bushes.push({ x, z, s: 0.85 + hash(x, z, 3) * 0.3, color: roseColor(hash(x, z, 4), hash(x, z, 5)) });
  }
  const roses = mirror4(bushes);

  // 판석: 0.36칸 격자에서 돌 자리만 (크기·돌림·색은 자리마다)
  const stones = [];
  for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) {
    const x = 0.18 + i * 0.36, z = 0.18 + j * 0.36;
    if (!paved(x, z) && !paved(-x, z)) continue; // 서쪽 입구는 x < 0 쪽만 돌 → 뒤집은 뒤 거름
    stones.push({ x, z, s: 0.9 + hash(x, z, 6) * 0.25, ry: hash(x, z, 7) * Math.PI, c: hash(x, z, 8) });
  }
  const slabs = mirror4(stones).filter((p) => paved(p.x, p.z));
  return (LAYOUT = { benches, lamps, conifers, hedges, roses, slabs });
}

// ---------- 모양 (인스턴싱용 · 정점색) ----------
const colorize = (g, fn) => {
  g = g.index ? g.toNonIndexed() : g;
  if (g.attributes.uv) g.deleteAttribute('uv');
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { fn(c, p.getX(i), p.getY(i), p.getZ(i)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
};
// 자리로 정한 울퉁불퉁 (같은 꼭짓점은 같은 값 → 면이 갈라지지 않음)
const lumpy = (g, k) => {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = 1 + (hash(Math.round(x * 50), Math.round(y * 50), Math.round(z * 50)) - 0.5) * k;
    p.setXYZ(i, x * f, y * f, z * f);
  }
  g.computeVertexNormals();
  return g;
};
let SHAPES = null;
export function gardenShapes() {
  if (SHAPES) return SHAPES;
  const leaf = soft('#3f8a3c'), leafDk = soft('#2f6e30'), hedgeC = soft('#4f9a44'), hedgeDk = soft('#3a7d36');
  // 장미 덤불 잎 덩어리 (반지름 1, 바닥 y = 0): 아래는 짙고 위는 밝은 둥근 덩어리
  const bush = colorize(lumpy(new THREE.IcosahedronGeometry(1, 1), 0.22).translate(0, 0.85, 0).scale(1, 0.85, 1), (c, x, y) => c.copy(leafDk).lerp(leaf, THREE.MathUtils.smoothstep(y, 0.1, 1.3)));
  // 생울타리 한 덩이: 같은 모양을 좀 더 밝은 초록으로
  const hedge = colorize(lumpy(new THREE.IcosahedronGeometry(1, 1), 0.16).translate(0, 0.8, 0), (c, x, y) => c.copy(hedgeDk).lerp(hedgeC, THREE.MathUtils.smoothstep(y, 0.2, 1.4)));
  // 장미 송이 (반지름 1 · 가운데 y = 0): 겹겹이 말린 꽃잎처럼 소용돌이 홈 · 흰 정점색에 인스턴스 색을 입힘
  const bloom = new THREE.SphereGeometry(1, 10, 6), bp = bloom.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i), a = Math.atan2(z, x), w = 1 + 0.14 * Math.cos(5 * a + 7 * y);
    bp.setXYZ(i, x * w, y * 0.72, z * w);
  }
  bloom.computeVertexNormals();
  const rose = colorize(bloom, (c, x, y, z) => c.setScalar(0.8 + 0.2 * Math.max(0, Math.cos(5 * Math.atan2(z, x) + 7 * y / 0.72)) - (y > 0.55 ? 0.1 : 0)));
  // 판석: 납작한 일곱 모 돌
  const slab = colorize(new THREE.CylinderGeometry(1, 1, 1, 7), (c, x, y) => c.setScalar(y > 0.4 ? 1 : 0.82));
  return (SHAPES = { bush, hedge, rose, slab });
}
const tris = (g) => g.attributes.position.count / 3;
// 삼각형 수 (InstancedMesh 별 · 합계)
export function gardenStats() {
  const L = gardenLayout(), S = gardenShapes();
  const roses = L.roses.length * BLOOMS + ARCH_CLUMPS * ARCH_BLOOMS, bushes = L.roses.length + ARCH_CLUMPS;
  const parts = { roses: roses * tris(S.rose), bushes: bushes * tris(S.bush), hedges: (L.hedges.length + borderHedge().length) * tris(S.hedge), slabs: L.slabs.length * tris(S.slab) };
  return { counts: { roses, bushes, hedges: L.hedges.length + borderHedge().length, slabs: L.slabs.length, benches: L.benches.length, lamps: L.lamps.length }, tris: parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
}
const BLOOMS = 4; // 덤불 하나에 핀 장미
const ARCH_CLUMPS = 2 * (4 + 6) + 4, ARCH_BLOOMS = 5; // 입구 아치 넝쿨 덩어리 (아치 둘 × (기둥 4 + 반원 6) + 발치 4) · 덩어리마다 장미

// 바깥 생울타리 (부지 둘레 · 서쪽 입구 틈)
export function borderHedge() {
  const out = [], seen = new Set(), n = Math.round((2 * G.hedge) / 0.3);
  for (let i = 0; i <= n; i++) {
    const u = -G.hedge + (2 * G.hedge * i) / n;
    for (const [x, z] of [[u, -G.hedge], [u, G.hedge], [G.hedge, u], [-G.hedge, u]]) {
      const key = `${x.toFixed(3)},${z.toFixed(3)}`;
      if ((x === -G.hedge && Math.abs(z) < G.gate) || seen.has(key)) continue; // 서쪽 입구 틈 · 모서리는 한 번만
      seen.add(key); out.push({ x, z, s: 1 + hash(x, z, 9) * 0.15 });
    }
  }
  return out;
}

// ---------- 그리기 ----------
const STONE_COLORS = ['#e9dfca', '#ddd2bb', '#d3cfc6', '#e4ddd0', '#cbc6bc'];
const _o = new THREE.Object3D(), _c = new THREE.Color(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

// ctx: landmarks.js 의 랜드마크 ctx (M · g · col · colC · world · l)
export function buildRoseGarden(ctx) {
  const { M, g, colC, world, l } = ctx;
  const L = gardenLayout(), S = gardenShapes();

  // 돌길 밑판 (판석 사이 줄눈 색) · 같은 높이에서 겹치면 깜빡여서 조금씩 높이를 다르게
  const GROUT = '#c9bda5', flat = (geo, y) => M.geom(geo.rotateX(-Math.PI / 2), GROUT, 0, y, 0);
  flat(new THREE.CircleGeometry(G.plaza, 48), 0.042);
  flat(new THREE.RingGeometry(G.loop[0], G.loop[1], 72), 0.04);
  M.box(2 * G.ring[0], 0.02, 2 * G.cross, GROUT, 0, 0.032, 0); M.box(2 * G.cross, 0.02, 2 * G.ring[0], GROUT, 0, 0.034, 0);
  for (const s of [-1, 1]) {
    M.box(2 * G.ring[1], 0.02, G.ring[1] - G.ring[0], GROUT, 0, 0.036, s * (G.ring[0] + G.ring[1]) / 2);
    M.box(G.ring[1] - G.ring[0], 0.02, 2 * G.ring[0], GROUT, s * (G.ring[0] + G.ring[1]) / 2, 0.038, 0);
  }
  M.box(G.half - G.ring[1], 0.02, 2 * G.cross, GROUT, -(G.half + G.ring[1]) / 2, 0.036, 0); // 서쪽 입구
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const c = (G.pad[0] + G.pad[1]) / 2 / Math.SQRT2; M.box(G.pad[1] - G.pad[0] + 0.2, 0.02, 2 * G.pad[2], GROUT, sx * c, 0.044, sz * c, Math.atan2(-sz, sx)); }

  // 분수: 받침돌 → 둥근 수반(물) → 가운데 기둥과 위 접시 두 단 → 꼭지 · 물은 위로 솟고 접시에서 넘쳐 떨어짐
  const FST = '#efe9dc', FST2 = '#ddd5c4';
  M.cyl(G.basin + 0.24, G.basin + 0.28, 0.08, FST2, 0, 0.04, 0, 40);
  M.geom(new THREE.LatheGeometry([[1.36, 0.06], [1.36, 0.4], [1.42, 0.47], [1.58, 0.47], [1.64, 0.4], [1.64, 0.06]].map(([x, y]) => new THREE.Vector2(x, y)), 40), FST);
  M.geom(new THREE.LatheGeometry([[0.01, 0.3], [0.3, 0.3], [0.22, 0.45], [0.17, 0.8], [0.2, 0.95], [0.3, 1.02], [0.76, 1.12], [0.8, 1.2], [0.7, 1.22], [0.2, 1.2], [0.13, 1.35], [0.12, 1.5], [0.36, 1.56], [0.38, 1.62], [0.3, 1.63], [0.08, 1.62], [0.07, 1.78], [0.01, 1.8]].map(([x, y]) => new THREE.Vector2(x, y)), 32), FST);
  const water = toonMat({ color: '#86d4f2', transparent: true, opacity: 0.88 });
  for (const [r, y] of [[1.37, 0.34], [0.72, 1.19], [0.33, 1.6]]) { const w = new THREE.Mesh(new THREE.CircleGeometry(r, 36).rotateX(-Math.PI / 2), water); w.position.y = y; g.add(w); }
  colC(0, 0, G.basin + 0.2);
  // 물 (흰 반투명): 가운데 물기둥 · 위 접시에서 떨어지는 물막 · 물방울 · 수면 물결
  const spray = basic({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false }); spray.defines = { NO_GRADE: '' };
  const sheet = basic({ color: '#ffffff', transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }); sheet.defines = { NO_GRADE: '' };
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, 1, 10, 1, true).translate(0, 0.5, 0), spray); jet.position.y = 1.78; g.add(jet);
  const curtains = [[0.76, 0.98, 1.2, 0.36], [0.36, 0.7, 1.6, 1.2]].map(([rt, rb, top, bot]) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, top - bot, 32, 1, true), sheet); m.position.y = (top + bot) / 2; g.add(m); return m; });
  const DROPS = 36, drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.045, 0), spray, DROPS); drops.frustumCulled = false; g.add(drops);
  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 40).rotateX(-Math.PI / 2), basic({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false })); ripple.position.y = 0.355; g.add(ripple);
  // 물방울 길: 꼭지에서 솟아 위 접시로 (앞 24개) · 위 접시 끝에서 수반으로 (뒤 12개)
  const dropAt = (i, t) => {
    const top = i < 24, a = (i * 2.399) % (Math.PI * 2), u = (t * (top ? 0.9 : 1.3) + i * 0.137) % 1;
    const [r0, y0, r1, y1, up] = top ? [0.02, 2.25, 0.62, 1.25, 0.35] : [0.8, 1.2, 1.12, 0.36, 0.08];
    return [Math.cos(a) * (r0 + (r1 - r0) * u), y0 + (y1 - y0) * u + up * 4 * u * (1 - u), Math.sin(a) * (r0 + (r1 - r0) * u)];
  };
  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t, player) => {
    if (player && Math.hypot(player.x - l.x, player.z - l.z) > 70) return; // 멀면 안 움직임
    jet.scale.set(1, 0.55 + 0.12 * Math.sin(t * 5.3) + 0.06 * Math.sin(t * 13.1), 1);
    curtains.forEach((m, i) => { m.material.opacity = 0.26 + 0.08 * Math.sin(t * 4 + i); });
    for (let i = 0; i < DROPS; i++) { const [x, y, z] = dropAt(i, t); _o.position.set(x, y, z); _o.scale.setScalar(1); _o.rotation.set(0, 0, 0); _o.updateMatrix(); drops.setMatrixAt(i, _o.matrix); }
    drops.instanceMatrix.needsUpdate = true;
    const u = (t * 0.45) % 1; ripple.scale.setScalar(0.45 + u * 0.85); ripple.material.opacity = 0.42 * (1 - u);
  });
  // 밤: 분수 물빛 (실물 = 분수 자리)
  world.glowSpots?.push([l.x, 1.0, l.z, 2.8, '#bfe6ff', [l.x, l.z]]);

  // 벤치 (흰 철 + 나무 판): 분수를 바라봄
  const IRONW = '#f4f0e6', WOOD = '#c98f5a';
  for (const b of L.benches) {
    const c = Math.cos(b.ry), sn = Math.sin(b.ry), at = (u, v) => [b.x + u * c + v * sn, b.z - u * sn + v * c];
    for (const v of [-0.1, 0, 0.1]) { const [x, z] = at(0, v); M.box(0.9, 0.035, 0.08, WOOD, x, 0.3, z, b.ry); }
    for (const y of [0.45, 0.58]) { const [x, z] = at(0, -0.17); M.box(0.9, 0.08, 0.03, WOOD, x, y, z, b.ry); }
    for (const u of [-0.4, 0.4]) {
      for (const v of [-0.13, 0.13]) { const [x, z] = at(u, v); M.box(0.04, 0.3, 0.04, IRONW, x, 0.15, z, b.ry); }
      const [x, z] = at(u, -0.18); M.box(0.04, 0.42, 0.04, IRONW, x, 0.5, z, b.ry);
      const [ax, az] = at(u, 0); M.box(0.035, 0.035, 0.32, IRONW, ax, 0.42, az, b.ry);
    }
    colC(b.x, b.z, 0.34);
  }
  // 화분 침엽수 (바깥 화단 모서리)
  for (const p of L.conifers) {
    M.geom(new THREE.LatheGeometry([[0.01, 0], [0.18, 0], [0.24, 0.3], [0.27, 0.34], [0.01, 0.34]].map(([x, y]) => new THREE.Vector2(x, y)), 16), '#c9774b', p.x, 0, p.z);
    for (const [r, y, sy] of [[0.27, 0.62, 1.5], [0.22, 1.0, 1.5], [0.15, 1.32, 1.6], [0.08, 1.56, 1.8]]) M.sphere(r, y > 1.2 ? '#56984a' : '#4a8a40', p.x, y, p.z, 1, sy, 1);
    colC(p.x, p.z, 0.3);
  }
  // 가로등: world.buildLamps 가 그리고 밤에 불을 켬 (자리만 넘김) · 등 하나짜리 (등 셋짜리 12개면 밤 돌길이 너무 환함)
  world.gardenLamps ||= [];
  for (const p of L.lamps) world.gardenLamps.push({ x: l.x + p.x, z: l.z + p.z, ry: p.ry, kind: 'basic' });

  // 서쪽 입구 장미 아치 (장미터널 느낌 두 겹): 짙은 녹색 철 아치 + 아치를 덮은 장미 넝쿨
  const arch = [], ARCH = '#2f4a33';
  for (const x of [-8.82, -8.22]) {
    for (const s of [-1, 1]) M.cyl(0.05, 0.06, 1.15, ARCH, x, 0.575, s * 1.0, 8);
    const pts = []; for (let j = 0; j <= 10; j++) { const a = (j / 10) * Math.PI; pts.push(new THREE.Vector3(x, 1.15 + Math.sin(a) * 0.85, Math.cos(a) * 1.0)); }
    for (let j = 0; j < 10; j++) {
      const a = pts[j], b = pts[j + 1], mid = a.clone().add(b).multiplyScalar(0.5), d = b.clone().sub(a);
      _q.setFromUnitVectors(UP, d.clone().normalize());
      M.add(new THREE.CylinderGeometry(0.045, 0.045, d.length() + 0.02, 6), ARCH, new THREE.Matrix4().compose(mid, _q, new THREE.Vector3(1, 1, 1)));
    }
    for (const s of [-1, 1]) for (const y of [0.3, 0.75]) arch.push({ p: new THREE.Vector3(x, y, s * 1.0), n: new THREE.Vector3(0, 0.2, s) });
    for (let j = 0; j <= 10; j += 2) { const a = (j / 10) * Math.PI; arch.push({ p: pts[j], n: new THREE.Vector3(0, Math.sin(a), Math.cos(a)) }); }
    for (const s of [-1, 1]) colC(x, s * 1.0, 0.09);
  }
  for (const s of [-1, 1]) for (const x of [-8.82, -8.22]) arch.push({ p: new THREE.Vector3(x, 0.15, s * 1.28), n: new THREE.Vector3(0, 1, s * 0.4), ground: true }); // 아치 발치 덤불

  // ---------- 인스턴스 ----------
  const mat = vcMat(), meshes = [];
  const inst = (geo, n, fill) => {
    const im = new THREE.InstancedMesh(geo, mat, n);
    let i = 0;
    fill((m, col) => { im.setMatrixAt(i, m); if (col) im.setColorAt(i, col); i++; });
    im.count = i;
    im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    im.userData.c = [l.x, l.z]; im.userData.far = 150; im.userData.shadowSet = true;
    g.add(im); meshes.push(im);
    return im;
  };
  const m4 = new THREE.Matrix4(), sc = new THREE.Vector3();
  const place = (x, y, z, s, sy = s, ry = 0) => m4.compose(_v.set(x, y, z), _q.setFromAxisAngle(UP, ry), sc.set(s, sy, s));
  const border = borderHedge();
  // 덤불: 화단 장미 + 아치 넝쿨 덩어리
  inst(S.bush, L.roses.length + arch.length, (put) => {
    for (const r of L.roses) put(place(r.x, 0, r.z, 0.27 * r.s, 0.3 * r.s, r.x * 3 + r.z), _c.setScalar(0.92 + hash(r.x, r.z, 10) * 0.16));
    for (const a of arch) put(place(a.p.x, a.ground ? 0 : a.p.y - 0.18, a.p.z, a.ground ? 0.24 : 0.2, a.ground ? 0.26 : 0.2, a.p.y * 5), _c.setScalar(0.95));
  });
  // 장미 송이: 덤불 위쪽 둘레에 BLOOMS 송이씩 · 아치 넝쿨엔 바깥을 보게 ARCH_BLOOMS 송이씩
  inst(S.rose, L.roses.length * BLOOMS + arch.length * ARCH_BLOOMS, (put) => {
    for (const r of L.roses) for (let k = 0; k < BLOOMS; k++) {
      const a = k * 1.9 + hash(r.x, r.z, 11) * 6, e = 0.45 + hash(r.x, r.z, k + 12) * 0.75, R = 0.27 * r.s, H = 0.3 * r.s;
      const x = r.x + Math.cos(a) * Math.cos(e) * R * 0.95, y = H * (0.85 + Math.sin(e) * 0.95), z = r.z + Math.sin(a) * Math.cos(e) * R * 0.95;
      _q.setFromUnitVectors(UP, _v.set(Math.cos(a) * Math.cos(e), Math.sin(e) + 0.4, Math.sin(a) * Math.cos(e)).normalize());
      put(m4.compose(_v.set(x, y, z), _q, sc.setScalar(0.085 * (0.9 + hash(r.x, r.z, k + 20) * 0.3))), _c.set(k === 3 && hash(r.x, r.z, 30) < 0.3 ? ROSE_COLORS.white[0] : r.color));
    }
    let n = 0;
    for (const a of arch) for (let k = 0; k < ARCH_BLOOMS; k++) {
      // 넝쿨 덩어리 겉면에 고르게: 바깥 방향(n) 둘레로 돌려 가며
      const dir = a.n.clone().normalize(), side = new THREE.Vector3(1, 0, 0), up2 = new THREE.Vector3().crossVectors(dir, side).normalize(), ang = k * 2.4 + n;
      const off = dir.clone().multiplyScalar(0.12).addScaledVector(side, Math.cos(ang) * 0.13).addScaledVector(up2, Math.sin(ang) * 0.11);
      const p = a.p.clone().add(off); if (a.ground) p.y = 0.3 + k * 0.025;
      _q.setFromUnitVectors(UP, dir.clone().add(UP).normalize());
      put(m4.compose(p, _q, sc.setScalar(0.08)), _c.set(roseColor(hash(n, k, 40), hash(n, k, 41)))); n++;
    }
  });
  // 생울타리: 화단 테두리(낮게) + 부지 둘레(조금 높게)
  inst(S.hedge, L.hedges.length + border.length, (put) => {
    for (const h of L.hedges) put(place(h.x, 0, h.z, 0.17 * h.s, 0.19 * h.s, h.x + h.z), _c.setScalar(0.96 + hash(h.x, h.z, 13) * 0.08));
    for (const h of border) put(place(h.x, 0, h.z, 0.24 * h.s, 0.3 * h.s, h.x - h.z), _c.setScalar(0.9 + hash(h.x, h.z, 14) * 0.1));
  });
  // 판석
  inst(S.slab, L.slabs.length, (put) => {
    for (const p of L.slabs) put(m4.compose(_v.set(p.x, 0.06, p.z), _q.setFromAxisAngle(UP, p.ry), sc.set(0.165 * p.s, 0.03, 0.165 * p.s)), _c.set(STONE_COLORS[(p.c * STONE_COLORS.length) | 0]));
  });
  world.treeMeshes ||= [];
  world.treeMeshes.push(...meshes); // 멀면 안 그림 (world.update)
  return { meshes };
}
