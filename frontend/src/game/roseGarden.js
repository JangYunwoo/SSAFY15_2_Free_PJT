// 중랑 장미공원: 위에서 보면 좌우·상하 대칭인 18×18칸 정원 (landmarkSites.js rosepark · size [9, 9] · 배율 1)
//  가운데 둥근 분수 → 사방으로 뻗는 돌길 + 둥근 고리길 + 바깥 둘레길 · 돌길 사이 잔디 화단에 장미 덤불과 낮은 둥근 생울타리
//  벤치는 분수를 바라보게 8개, 가로등은 돌길 교차점에 12개 (world.buildLamps 가 하얀 정원 가로등으로 그림)
//  출입구는 네 변 가운데 (사방 돌길과 일직선 · 문 없이 생울타리가 끊김) · 서쪽(장미터널 T자 가지가 들어오는 쪽)만 장미 아치
//  바깥 생울타리는 막힘 (걷기·점프 모두 · 충돌체) · 공원 밖 둘레 돌길이 네 출입구를 잇고 장미터널로 이어짐 (roseTunnelPlan.js walks)
//  좌표는 부지 가운데 기준 (x 동, z 남) · 배치는 1사분면(x ≥ 0, z ≥ 0)에서 만들어 네 방향으로 뒤집음 → 정확히 대칭 (서쪽 장미 아치만 하나)
//  장미·덤불·생울타리는 InstancedMesh 세 개로 묶음 (gardenStats: 삼각형 수) · 돌길은 평평한 판석 그림 한 장 (pathTexture)
import * as THREE from 'three';
import { basic, toonMat, soft } from './toon.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture } from './textures.js';
import { Merger, vcMat } from './city.js';
import { ROSE_TUNNEL } from '../data/roseTunnel.js';
import { benchSpot, BENCH_W, BENCH_SEAT_H, BENCH_SEATS } from './props.js';
import { fetchBaked } from './bakedAsset.js';

export const GARDEN = Object.freeze({
  half: 9,            // 부지 반폭 (칸)
  ring: [7.0, 8.0],   // 바깥 둘레길 (가운데에서 안쪽·바깥쪽 끝까지)
  hedge: 8.55,        // 바깥 생울타리 줄
  gate: 1.3,          // 출입구 (네 변 가운데): 생울타리 틈 반폭
  plaza: 4.2,         // 분수 광장 반지름 (분수와 광장 벤치 사이로 두 사람이 나란히 지나가게 넓힘 · 벤치 등받이 끝 4.0)
  basin: 1.62,        // 분수 수반 바깥 반지름
  loop: [4.55, 5.45], // 둥근 고리길
  cross: 0.7,         // 사방 돌길 반폭
  pad: [5.45, 6.45, 1.25], // 대각선 벤치 자리 (반지름 구간 · |x| − |z| 한계 = 대각선에서 반폭 × √2 · 길가 벤치 반폭 0.85 + 여유)
});
const G = GARDEN;
const EDGE = 0.22; // 생울타리 줄: 돌길 끝에서 화단 안쪽으로

// 돌을 깐 자리인지 (광장·고리길·사방 돌길·둘레길·벤치 자리·네 출입구)
export function paved(x, z) {
  const ax = Math.abs(x), az = Math.abs(z), m = Math.max(ax, az), r = Math.hypot(x, z);
  if (m > G.half) return false;
  if (m > G.ring[1] && Math.min(ax, az) < G.cross) return true;  // 네 출입구 (둘레길 → 부지 끝 · 사방 돌길과 일직선)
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
  // 벤치: 분수 광장 대각선 4개 + 고리길 바깥 대각선 벤치 자리 4개 · 모두 분수를 바라봄 (앞 = 가운데 쪽) · 광장 벤치는 분수 앞으로 두 사람이 나란히 지나갈 만큼 띄움 (틈 1.5)
  const d1 = 3.75 / Math.SQRT2, d2 = 5.95 / Math.SQRT2;
  const benches = mirror4([{ x: d1, z: d1 }, { x: d2, z: d2 }].map((p) => ({ ...p, ry: Math.atan2(-p.x, -p.z) })));
  // 가로등: 사방 돌길이 고리길과 만나는 모퉁이 8개 + 둘레길 네 모서리 (팔이 돌길과 나란히)
  const lamps = mirror4([{ x: 1.15, z: 5.95, ry: Math.PI / 2 }, { x: 5.95, z: 1.15, ry: 0 }, { x: 7.25, z: 7.25, ry: Math.PI / 4 }]);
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

  // 장미 덤불: 화단을 빽빽하게 (BUSH_GAP 칸 엇갈린 격자 · 자리마다 조금씩 흔듦) · 생울타리·등·나무에서 떨어진 자리
  const bushes = [];
  for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) {
    const x = 0.17 + i * BUSH_GAP + (j % 2) * BUSH_GAP * 0.5 + (hash(i, j, 1) - 0.5) * 0.06, z = 0.17 + j * BUSH_GAP * 0.87 + (hash(i, j, 2) - 0.5) * 0.06;
    if (![[0, 0], [0.16, 0], [-0.16, 0], [0, 0.16], [0, -0.16]].every(([dx, dz]) => bed(x + dx, z + dz))) continue;
    if (!clear(x, z, 0.02) || edging.some((e) => Math.hypot(e.x - x, e.z - z) < 0.24)) continue;
    bushes.push({ x, z, s: 0.85 + hash(x, z, 3) * 0.3, color: roseColor(hash(x, z, 4), hash(x, z, 5)) });
  }
  const roses = mirror4(bushes);

  return (LAYOUT = { benches, lamps, conifers, hedges, roses });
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
// 잎 한 장 (꼭지 (0, 0) → 끝 (0, -1)): 끝이 뾰족하고 양옆이 살짝 갈라진 담쟁이 잎 · 잎맥을 따라 살짝 접힘 · 꼭지는 짙고 끝은 밝게
function leafShape() {
  const pts = [[0.22, -0.05], [0.46, -0.25], [0.34, -0.4], [0.42, -0.6], [0, -1]];
  const sh = new THREE.Shape(); sh.moveTo(0, 0);
  for (const [x, y] of pts) sh.lineTo(x, y);
  for (let i = pts.length - 2; i >= 0; i--) sh.lineTo(-pts[i][0], pts[i][1]);
  sh.lineTo(0, 0);
  const g = new THREE.ShapeGeometry(sh).toNonIndexed(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, -0.14 * Math.abs(p.getX(i)));
  g.computeVertexNormals();
  return colorize(g, (c, x, y) => c.setScalar(0.78 + 0.3 * Math.min(1, -y)));
}
// 잎 덩어리 (반지름 1 공 · 가운데 y = 0.85): 짙은 속 + 겉을 비늘처럼 덮은 잎 n 장 (끝이 겉면을 따라 아래로 · 위 잎이 아래 잎을 덮음)
function leafBall(n, size, dark, light, seed) {
  const V = THREE.Vector3, leaf = leafShape(), m = new THREE.Matrix4(), mid = new V(0, 0.85, 0);
  const parts = [colorize(new THREE.IcosahedronGeometry(0.84, 1).translate(0, 0.85, 0), (c) => c.copy(dark).multiplyScalar(0.8))];
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 1.8, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996 + seed;
    const nrm = new V(r * Math.cos(a), y, r * Math.sin(a));
    let t = new V(0, -1, 0).addScaledVector(nrm, y);
    if (t.lengthSq() < 0.05) t = new V(-Math.sin(a), 0, Math.cos(a)); // 꼭대기: 아무 쪽이나
    const tip = t.normalize().addScaledVector(nrm, 0.3).normalize();
    const zA = nrm.clone().addScaledVector(tip, -nrm.dot(tip)).normalize(), yA = tip.clone().negate(), xA = new V().crossVectors(yA, zA);
    const s = size * (0.85 + hash(i, seed, 1) * 0.3), lc = dark.clone().lerp(light, 0.35 + hash(i, seed, 2) * 0.65);
    m.makeBasis(xA.multiplyScalar(s), yA.multiplyScalar(s), zA.multiplyScalar(s)).setPosition(nrm.multiplyScalar(0.86).add(mid));
    const g = leaf.clone().applyMatrix4(m), col = g.attributes.color;
    for (let k = 0; k < col.count; k++) col.setXYZ(k, col.getX(k) * lc.r, col.getY(k) * lc.g, col.getZ(k) * lc.b);
    parts.push(g);
  }
  return mergeGeometries(parts);
}
// 겹장미 한 송이 (바닥 가운데 (0, 0) · 위로 핌 · 반지름 약 1): 둥근 컵처럼 오므린 꽃잎 겹 네 개 · 바깥 겹만 끝이 살짝 젖혀지고 안쪽 겹일수록 작고 높고 안으로 말림 · 가운데는 봉오리
//  흰 정점색에 인스턴스 색을 입힘 (꽃잎 끝은 밝고 속은 짙어 겹이 보임)
function roseBloom(outer = 20, inner = 8) {
  const parts = [];
  [[1.0, 0.72, 0, outer, 0.06, 1], [0.8, 0.84, 0.63, outer, -0.06, 0.9], [0.58, 0.92, 0.31, inner, -0.14, 0.8], [0.34, 0.96, 0.94, inner, -0.4, 0.68]].forEach(([r, h, rot, seg, flare, tone], layer) => {
    const prof = [[0.25 * r, 0], [0.76 * r, 0.18 * h], [0.98 * r, 0.45 * h], [r, 0.76 * h], [r * (1 + flare), h]];
    const cup = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), seg), p = cup.attributes.position; // 꼭짓점을 나눠 쓰는 채로 휘고 법선을 구해 매끈하게
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = y / h, a0 = Math.atan2(z, x), a = a0 + rot + (layer > 1 ? k * 1.1 : 0); // 안쪽 두 겹은 소용돌이
      const petal = Math.cos(5 * a), rr = Math.hypot(x, z) * (1 + 0.07 * k * petal); // 꽃잎 다섯 장: 가운데가 살짝 부풀고 높음
      p.setXYZ(i, rr * Math.cos(a - rot), y + 0.1 * h * k * k * petal, rr * Math.sin(a - rot));
    }
    cup.computeVertexNormals();
    parts.push(colorize(cup.toNonIndexed(), (c, x, y) => c.setScalar(tone * (0.62 + 0.42 * THREE.MathUtils.smoothstep(y / h, 0.1, 1)))));
  });
  return mergeGeometries(parts);
}
let SHAPES = null;
export function gardenShapes() {
  if (SHAPES) return SHAPES;
  const bush = leafBall(26, 0.7, soft('#2f6e30'), soft('#5aa84a'), 1.3).scale(1, 0.85, 1); // 장미 덤불 (빽빽해서 서로 가려 잎을 줄임)
  const hedge = leafBall(20, 0.72, soft('#3a7d36'), soft('#7cc35e'), 4.1);                  // 생울타리 한 덩이 (밝은 초록)
  // 장미터널용 (50칸 넘게 이어져 수가 많음): 잎·꽃잎을 조금 덜 나눈 가벼운 모양
  const vine = leafBall(22, 0.72, soft('#2f6e30'), soft('#5aa84a'), 2.7), roseLite = roseBloom(12, 6);
  return (SHAPES = { bush, hedge, rose: roseBloom(16, 8), vine, roseLite });
}
const tris = (g) => g.attributes.position.count / 3;
// 삼각형 수 (InstancedMesh 별 · 합계 · 돌길은 판 하나)
export function gardenStats() {
  const L = gardenLayout(), S = gardenShapes();
  const roses = L.roses.length * BLOOMS + ARCH_CLUMPS * ARCH_BLOOMS, bushes = L.roses.length + ARCH_CLUMPS, hedges = L.hedges.length + borderHedge().length;
  const parts = { roses: roses * tris(S.rose), bushes: bushes * tris(S.bush), hedges: hedges * tris(S.hedge), path: 2 * (4 * G.half) ** 2 };
  return { counts: { roses, bushes, hedges, benches: L.benches.length, lamps: L.lamps.length }, tris: parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
}
const BLOOMS = 2; // 덤불 하나에 핀 장미 (덤불이 빽빽해서 두 송이면 화단이 꽃으로 덮임)
const BUSH_GAP = 0.34; // 화단 장미 덤불 간격 (칸) · 덤불 반지름(약 0.27)보다 좁아 서로 겹쳐 빽빽함
const ARCH_CLUMPS = 2 * (4 + 6) + 4, ARCH_BLOOMS = 4; // 입구 아치 넝쿨 덩어리 (아치 둘 × (기둥 4 + 반원 6) + 발치 4) · 덩어리마다 장미

// 바깥 생울타리 (부지 둘레 · 네 변 가운데 출입구 틈)
export function borderHedge() {
  const out = [], seen = new Set(), n = Math.round((2 * G.hedge) / 0.3);
  for (let i = 0; i <= n; i++) {
    const u = -G.hedge + (2 * G.hedge * i) / n;
    for (const [x, z] of [[u, -G.hedge], [u, G.hedge], [G.hedge, u], [-G.hedge, u]]) {
      const key = `${x.toFixed(3)},${z.toFixed(3)}`;
      if (Math.min(Math.abs(x), Math.abs(z)) < G.gate || seen.has(key)) continue; // 출입구 틈 · 모서리는 한 번만
      seen.add(key); out.push({ x, z, s: 1 + hash(x, z, 9) * 0.15 });
    }
  }
  return out;
}

// ---------- 돌길 그림 ----------
//  평평한 판석 길 (입체감 없이 그림만): 크기가 다른 네모 판석을 줄마다 엇갈려 깔고 줄눈을 긋고, 길 가장자리는 밝은 경계석 띠 + 짙은 끝선
//  부지 전체를 덮는 판 한 장 (캔버스 위 = 북쪽) · 돌이 없는 자리는 투명 (alphaTest)
const STONE_COLORS = ['#d7d0c3', '#cbc4b8', '#ddd6c9', '#c2bcb2', '#d2c9b8', '#bfb8ad', '#e2dbcd'];
const PATH_PX = 2048;
const PATH_CURB = 0.12; // 경계석 띠 폭 (칸)

// 돌길 픽셀 종류 (N×N · 캔버스 위 = 북쪽): 0 돌 없음 · 1 끝선 · 2 경계석 · 3 줄눈 띠 · 4 판석 그대로
//  돌 자리(paved) → 가장자리에서 안쪽으로 깎아(erode) 끝선·경계석·줄눈 띠를 정함
//  픽셀 400만 개라 섬 짓기에서 무거운 편 → 배포 빌드 때 구워 둠 (scripts/bake-rose-path.mjs · 못 받으면 그 자리에서 계산)
export function rosePathKinds(N = PATH_PX) {
  const S = (2 * G.half) / N, mask = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) mask[j * N + i] = paved(-G.half + (i + 0.5) * S, -G.half + (j + 0.5) * S) ? 1 : 0;
  const erode = (src, r) => {
    const tmp = new Uint8Array(N * N), out = new Uint8Array(N * N), run = new Int32Array(N + 1);
    for (let pass = 0; pass < 2; pass++) {
      const a = pass ? tmp : src, b = pass ? out : tmp;
      for (let l = 0; l < N; l++) {
        const at = (q) => (pass ? q * N + l : l * N + q);
        for (let q = 0; q < N; q++) run[q + 1] = run[q] + a[at(q)];
        for (let q = 0; q < N; q++) { const lo = q - r, hi = q + r; b[at(q)] = lo >= 0 && hi < N && run[hi + 1] - run[lo] === 2 * r + 1 ? 1 : 0; }
      }
    }
    return out;
  };
  const CURB = Math.round(PATH_CURB / S), edge = erode(mask, 1), curb = erode(mask, CURB), gap = erode(mask, CURB + 2), out = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) out[k] = !mask[k] ? 0 : !edge[k] ? 1 : !curb[k] ? 2 : !gap[k] ? 3 : 4;
  return out;
}

// 구운 돌길 종류: 머리(16바이트: RSP1 · 한 변 픽셀 · 정원 치수 지문 · 0) + 픽셀 값
const PATH_MAGIC = 0x31505352; // 'RSP1'
const PATH_HEAD = 16;
export function rosePathFingerprint(N = PATH_PX) {
  let h = 0x811c9dc5;
  for (const v of [N, PATH_CURB, G.half, ...G.ring, G.plaza, ...G.loop, G.cross, ...G.pad]) for (const c of String(v)) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function packRosePath(kinds, N = PATH_PX) {
  const out = new Uint8Array(PATH_HEAD + kinds.length), v = new DataView(out.buffer);
  v.setUint32(0, PATH_MAGIC, true); v.setUint32(4, N, true); v.setUint32(8, rosePathFingerprint(N), true);
  out.set(kinds, PATH_HEAD);
  return out;
}
// 머리가 다르거나 · 돌 자리 판정(paved)이 바뀌어 띄엄띄엄 다시 잰 값과 어긋나면 null → 그 자리에서 계산
export function unpackRosePath(bytes, N = PATH_PX) {
  if (!bytes || bytes.length !== PATH_HEAD + N * N) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== PATH_MAGIC || v.getUint32(4, true) !== N || v.getUint32(8, true) !== rosePathFingerprint(N)) return null;
  const kinds = bytes.subarray(PATH_HEAD), S = (2 * G.half) / N;
  for (let k = 0; k < N * N; k += 61) {
    if (kinds[k] > 4 || (kinds[k] !== 0) !== paved(-G.half + ((k % N) + 0.5) * S, -G.half + (Math.floor(k / N) + 0.5) * S)) return null;
  }
  return kinds;
}
let pathBake = null;
export async function preloadRosePathBake(url) {
  pathBake = await fetchBaked(url);
  return !!pathBake;
}
// 한 번만 씀 (4MB · 장미공원은 한 번만 지음)
export function takeRosePathBake(N = PATH_PX) {
  const b = pathBake; pathBake = null;
  return b ? unpackRosePath(b, N) : null;
}

function pathTexture() {
  const N = PATH_PX, S = (2 * G.half) / N, c = document.createElement('canvas'); c.width = c.height = N;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#a59d90'; ctx.fillRect(0, 0, N, N); // 줄눈
  const H = 0.34 / S, WID = [0.34, 0.5, 0.66, 0.82].map((w) => w / S);
  for (let row = 0, y = 0; y < N; row++, y += H) for (let x = -hash(row, 0, 1) * WID[3], i = 0; x < N; i++) {
    const w = WID[(hash(row, i, 2) * WID.length) | 0], col = new THREE.Color(STONE_COLORS[(hash(row, i, 3) * STONE_COLORS.length) | 0]).multiplyScalar(0.96 + hash(row, i, 4) * 0.08);
    ctx.fillStyle = '#' + col.getHexString(); ctx.fillRect(x + 1.5, y + 1.5, w - 3, H - 3);
    x += w;
  }
  // 픽셀 종류 (rosePathKinds): 배포 빌드가 구워 둔 값 · 없으면(개발 서버 · 정원이 바뀜) 그 자리에서 계산
  const t0 = performance.now(), baked = takeRosePathBake(N), kinds = baked || rosePathKinds(N);
  try { performance.measure(baked ? 'boot:rose-path:baked' : 'boot:rose-path', { start: t0, end: performance.now() }); } catch { /* measure 를 못 쓰는 브라우저 */ }
  const img = ctx.getImageData(0, 0, N, N), d = img.data, curbC = [228, 221, 208], edgeC = [150, 142, 130], gapC = [165, 157, 144];
  for (let k = 0; k < N * N; k++) {
    const o = k * 4, kind = kinds[k];
    if (!kind) { d[o + 3] = 0; continue; }
    const set = (cc, f = 1) => { d[o] = d[o] * (1 - f) + cc[0] * f; d[o + 1] = d[o + 1] * (1 - f) + cc[1] * f; d[o + 2] = d[o + 2] * (1 - f) + cc[2] * f; };
    if (kind === 1) set(edgeC);
    else if (kind === 2) set(curbC, 0.7); // 경계석: 밑의 판석 줄눈이 비쳐 마디가 생김
    else if (kind === 3) set(gapC);
  }
  ctx.putImageData(img, 0, 0);
  const tex = canvasTexture(c); tex.anisotropy = 8;
  return tex;
}

// ---------- 그리기 ----------
const _o = new THREE.Object3D(), _c = new THREE.Color(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

// 정원 분수 (장미정원 · 광화문광장이 같이 씀): 받침돌 → 둥근 수반(물) → 가운데 기둥과 위 접시 두 단 → 꼭지 · 물은 위로 솟고 접시에서 넘쳐 떨어짐
//  M · g: 분수 가운데가 원점인 Merger · 그룹 · colC: 같은 원점 기준 충돌 원 · (x, z): 섬 좌표 분수 가운데 (멀면 안 움직임 · 밤 물빛) · basin: 수반 바깥 반지름
export function gardenFountain({ M, g, colC, world, x, z, basin }) {
  // 분수: 받침돌 → 둥근 수반(물) → 가운데 기둥과 위 접시 두 단 → 꼭지 · 물은 위로 솟고 접시에서 넘쳐 떨어짐
  const FST = '#efe9dc', FST2 = '#ddd5c4';
  M.cyl(basin + 0.24, basin + 0.28, 0.08, FST2, 0, 0.04, 0, 40);
  M.geom(new THREE.LatheGeometry([[1.36, 0.06], [1.36, 0.4], [1.42, 0.47], [1.58, 0.47], [1.64, 0.4], [1.64, 0.06]].map(([x, y]) => new THREE.Vector2(x, y)), 40), FST);
  M.geom(new THREE.LatheGeometry([[0.01, 0.3], [0.3, 0.3], [0.22, 0.45], [0.17, 0.8], [0.2, 0.95], [0.3, 1.02], [0.76, 1.12], [0.8, 1.2], [0.7, 1.22], [0.2, 1.2], [0.13, 1.35], [0.12, 1.5], [0.36, 1.56], [0.38, 1.62], [0.3, 1.63], [0.08, 1.62], [0.07, 1.78], [0.01, 1.8]].map(([x, y]) => new THREE.Vector2(x, y)), 32), FST);
  const water = toonMat({ color: '#86d4f2', transparent: true, opacity: 0.88 });
  for (const [r, y] of [[1.37, 0.34], [0.72, 1.19], [0.33, 1.6]]) { const w = new THREE.Mesh(new THREE.CircleGeometry(r, 36).rotateX(-Math.PI / 2), water); w.position.y = y; g.add(w); }
  colC(0, 0, basin + 0.2);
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
    if (player && Math.hypot(player.x - x, player.z - z) > 70) return; // 멀면 안 움직임
    jet.scale.set(1, 0.55 + 0.12 * Math.sin(t * 5.3) + 0.06 * Math.sin(t * 13.1), 1);
    curtains.forEach((m, i) => { m.material.opacity = 0.26 + 0.08 * Math.sin(t * 4 + i); });
    for (let i = 0; i < DROPS; i++) { const [x, y, z] = dropAt(i, t); _o.position.set(x, y, z); _o.scale.setScalar(1); _o.rotation.set(0, 0, 0); _o.updateMatrix(); drops.setMatrixAt(i, _o.matrix); }
    drops.instanceMatrix.needsUpdate = true;
    const u = (t * 0.45) % 1; ripple.scale.setScalar(0.45 + u * 0.85); ripple.material.opacity = 0.42 * (1 - u);
  });
  // 밤: 분수 물빛 (실물 = 분수 자리)
  world.glowSpots?.push([x, 1.0, z, 2.8, '#bfe6ff', [x, z]]);
}

// ctx: landmarks.js 의 랜드마크 ctx (M · g · col · colC · world · l)
export function buildRoseGarden(ctx) {
  const { M, g, colC, world, l } = ctx;
  const L = gardenLayout(), S = gardenShapes();

  // 돌길: 평평한 판석 그림 한 장 (부지 전체 · 브라우저에서만)
  if (typeof document !== 'undefined') {
    // 땅처럼 잘게 나눔 (휘는 지평선이 꼭짓점마다 걸려서, 큰 판 한 장이면 가운데가 땅 밑으로 처짐)
    const path = new THREE.Mesh(new THREE.PlaneGeometry(2 * G.half, 2 * G.half, 4 * G.half, 4 * G.half).rotateX(-Math.PI / 2), toonMat({ map: pathTexture(), alphaTest: 0.5 }));
    path.position.y = 0.03; path.receiveShadow = true; g.add(path);
  }

  gardenFountain({ M, g, colC, world, x: l.x, z: l.z, basin: G.basin });

  // 벤치 (흰 철 + 나무 판): 분수를 바라봄 · 길가 벤치(props.js)와 같은 규격 — 폭 BENCH_W · 판 높이 BENCH_SEAT_H · 두 사람 (BENCH_SEATS)
  const IRONW = '#f4f0e6', WOOD = '#c98f5a', W = BENCH_W, H = BENCH_SEAT_H;
  for (const b of L.benches) {
    const c = Math.cos(b.ry), sn = Math.sin(b.ry), at = (u, v) => [b.x + u * c + v * sn, b.z - u * sn + v * c];
    for (const v of [-0.12, 0, 0.12]) { const [x, z] = at(0, v); M.box(W, 0.05, 0.11, WOOD, x, H, z, b.ry); } // 앉는 판
    for (const y of [H + 0.17, H + 0.3]) { const [x, z] = at(0, -0.2); M.box(W, 0.1, 0.045, WOOD, x, y, z, b.ry); } // 등받이
    for (const u of [-(W / 2 - 0.08), 0, W / 2 - 0.08]) {
      { const [x, z] = at(u, 0.1); M.box(0.05, H, 0.05, IRONW, x, H / 2, z, b.ry); } // 앞다리
      { const [x, z] = at(u, -0.2); M.box(0.05, H + 0.32, 0.05, IRONW, x, (H + 0.32) / 2, z, b.ry); } // 뒷다리 (등받이까지)
      if (u) { const [x, z] = at(u, -0.04); M.box(0.05, 0.05, 0.36, IRONW, x, H + 0.15, z, b.ry); } // 양 끝 팔걸이
    }
    colC(b.x, b.z, 0.4); // 길가 벤치와 같은 가운데 충돌체
    // 가까이 가서 E → 앉기 (길가 벤치와 같음) · 분수 광장 벤치는 앞이 분수라 자리마다 그쪽 벤치 끝 옆으로 일어남
    const spot = benchSpot(l.x + b.x, l.z + b.z, b.ry, H, BENCH_SEATS);
    if (Math.hypot(spot.front[0] - l.x, spot.front[1] - l.z) < G.basin + 0.2 + 0.4) {
      spot.fronts = BENCH_SEATS.map((lx) => { const [x, z] = at(Math.sign(lx) * (W / 2 + 0.25), 0.1); return [l.x + x, l.z + z]; });
      spot.front = spot.fronts[0];
    }
    world.interactables?.push(spot);
  }
  // 바깥 생울타리는 막힘 (걷기·점프 모두 같은 판정 · 출입구 틈만 열림): 변마다 틈 양쪽 두 토막
  const HH = 0.3; // 생울타리 두께 반
  for (const s of [-1, 1]) for (const [a, b] of [[-G.hedge - HH, -G.gate], [G.gate, G.hedge + HH]]) {
    ctx.col(a, b, s * G.hedge - HH, s * G.hedge + HH);
    ctx.col(s * G.hedge - HH, s * G.hedge + HH, a, b);
  }
  // 화분 침엽수 (바깥 화단 모서리)
  for (const p of L.conifers) {
    M.geom(new THREE.LatheGeometry([[0.01, 0], [0.18, 0], [0.24, 0.3], [0.27, 0.34], [0.01, 0.34]].map(([x, y]) => new THREE.Vector2(x, y)), 16), '#c9774b', p.x, 0, p.z);
    for (const [r, y, sy] of [[0.27, 0.62, 1.5], [0.22, 1.0, 1.5], [0.15, 1.32, 1.6], [0.08, 1.56, 1.8]]) M.sphere(r, y > 1.2 ? '#56984a' : '#4a8a40', p.x, y, p.z, 1, sy, 1);
    colC(p.x, p.z, 0.3);
  }
  // 가로등: world.buildLamps 가 하얀 정원 가로등(nature.js lampGeometries garden)으로 그리고 밤에 불을 켬 (자리만 넘김) · 등 하나짜리 (등 셋짜리 12개면 밤 돌길이 너무 환함)
  world.gardenLamps ||= [];
  for (const p of L.lamps) world.gardenLamps.push({ x: l.x + p.x, z: l.z + p.z, ry: p.ry, kind: 'garden' });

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
  const mat = toonMat({ vertexColors: true, side: THREE.DoubleSide }), meshes = []; // 잎·꽃잎은 한 겹이라 양면
  const inst = (geo, n, fill) => {
    const im = new THREE.InstancedMesh(geo, mat, n);
    let i = 0;
    fill((m, col) => { im.setMatrixAt(i, m); if (col) im.setColorAt(i, col); i++; });
    im.count = i;
    im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    im.userData.c = [l.x, l.z]; im.userData.far = 110; im.userData.shadowSet = true;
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
      const a = k * Math.PI + hash(r.x, r.z, 11) * 6, e = 0.6 + hash(r.x, r.z, k + 12) * 0.7, R = 0.27 * r.s, H = 0.3 * r.s;
      const x = r.x + Math.cos(a) * Math.cos(e) * R * 0.8, y = H * (0.95 + Math.sin(e) * 0.8), z = r.z + Math.sin(a) * Math.cos(e) * R * 0.8;
      _q.setFromUnitVectors(UP, _v.set(Math.cos(a) * Math.cos(e), Math.sin(e) + 1.3, Math.sin(a) * Math.cos(e)).normalize()); // 거의 위를 보고 살짝 바깥으로
      put(m4.compose(_v.set(x, y, z), _q, sc.setScalar(0.115 * (0.9 + hash(r.x, r.z, k + 20) * 0.25))), _c.set(k === 1 && hash(r.x, r.z, 30) < 0.12 ? ROSE_COLORS.white[0] : r.color));
    }
    let n = 0;
    for (const a of arch) for (let k = 0; k < ARCH_BLOOMS; k++) {
      // 넝쿨 덩어리 겉면에 고르게: 바깥 방향(n) 둘레로 돌려 가며
      const dir = a.n.clone().normalize(), side = new THREE.Vector3(1, 0, 0), up2 = new THREE.Vector3().crossVectors(dir, side).normalize(), ang = k * 2.4 + n;
      const off = dir.clone().multiplyScalar(0.12).addScaledVector(side, Math.cos(ang) * 0.13).addScaledVector(up2, Math.sin(ang) * 0.11);
      const p = a.p.clone().add(off); if (a.ground) p.y = 0.3 + k * 0.025;
      _q.setFromUnitVectors(UP, dir.clone().add(UP).normalize());
      put(m4.compose(p, _q, sc.setScalar(0.09)), _c.set(roseColor(hash(n, k, 40), hash(n, k, 41)))); n++;
    }
  });
  // 생울타리: 화단 테두리(낮게) + 부지 둘레(조금 높게)
  inst(S.hedge, L.hedges.length + border.length, (put) => {
    for (const h of L.hedges) put(place(h.x, 0, h.z, 0.17 * h.s, 0.19 * h.s, h.x + h.z), _c.setScalar(0.96 + hash(h.x, h.z, 13) * 0.08));
    for (const h of border) put(place(h.x, 0, h.z, 0.24 * h.s, 0.3 * h.s, h.x - h.z), _c.setScalar(0.9 + hash(h.x, h.z, 14) * 0.1));
  });
  world.treeMeshes ||= [];
  world.treeMeshes.push(...meshes); // 멀면 안 그림 (world.update)
  return { meshes };
}

// ---------- 중랑 장미터널 (roseTunnelPlan.js 자리 · 중랑천 동쪽 동부간선도로를 따라 + 공원 서쪽 출입구로 T자) ----------
//  실제 장미 덩굴 터널처럼: 가는 철 아치 틀(짙은 초록) 위로 잎·장미 덩어리가 울퉁불퉁 뭉쳐 붙고
//   · 아치 꼭대기끼리 덩굴이 이어져 지붕 (군데군데 빈틈) · 옆면은 아치 사이로 덩굴이 대각선으로 걸치고 늘어진 끝에 장미가 매달림
//   · 장미는 크기가 조금씩 다르고 위쪽에 많음 (아래쪽은 잎 위주) · 바닥엔 떨어진 꽃잎
//   · 터널 안 걸을 길(폭·머리 높이 TUNNEL_CLEAR)은 비움
//  모양(아치 틀 · 덩굴 덩어리 세 가지 · 늘어진 줄기 · 장미 · 꽃잎)은 한 번만 만들어 InstancedMesh 로 돌려 씀 · 터널을 토막(TUNNEL_CHUNK 아치)으로 나눠 멀면 안 그림
const TUNNEL_CHUNK = 12;
export const TUNNEL_CLEAR = Object.freeze({ side: 0.72, head: 1.62 }); // 터널 안 비울 자리: 가운데에서 옆으로 · 바닥에서 위로 (칸)
export function tunnelArches(plan) { return plan ? [...plan.spine.filter((p) => p.open), ...plan.spur] : []; }

// 아치 단면 위 자리 u (0 = 왼쪽 기둥 밑 · 0.5 = 꼭대기 · 1 = 오른쪽 기둥 밑) → 옆(side) · 높이(y) · 바깥 방향 (ns, ny)
const POST = 1.15, RISE = 0.85;
function archPoint(u) {
  const H = ROSE_TUNNEL.half, postLen = POST, arcLen = (Math.PI * (H + RISE)) / 2, total = 2 * postLen + arcLen, d = u * total;
  if (d <= postLen) return { side: -H, y: d, ns: -1, ny: 0 };
  if (d >= postLen + arcLen) return { side: H, y: total - d, ns: 1, ny: 0 };
  const t = Math.PI - ((d - postLen) / arcLen) * Math.PI, c = Math.cos(t), s = Math.sin(t), n = Math.hypot(c * RISE, s * H);
  return { side: c * H, y: POST + s * RISE, ns: (c * RISE) / n, ny: (s * H) / n };
}
// 배치 (순수 데이터 · 월드 좌표): 아치 틀 · 덩굴 덩어리(v = 모양 0~2) · 장미 · 늘어진 줄기 · 꽃잎
export function tunnelDressing(plan) {
  const arches = tunnelArches(plan), frames = [], clumps = [], roses = [], florets = [], strands = [], petals = [];
  const W = (a, side, y) => [a.x - a.tz * side, y, a.z + a.tx * side]; // 아치 a 의 옆(side) · 높이(y) → 월드
  let c = 0; // 지금 아치의 토막 번호 (멀면 토막째 안 그림)
  // 꽃: 그 자리에 작은 덩굴장미 다발(florets · 가볍게 여러 송이)을 늘 달고, 셋 중 하나쯤은 큰 입체 장미도 (크기가 다르게 섞임)
  const rose = (p, n, h, s) => {
    const color = roseColor(hash(p[0], p[2], h), hash(p[2], p[0], h + 1)), q = { c, x: p[0] + n[0] * 0.09, y: p[1] + n[1] * 0.09, z: p[2] + n[2] * 0.09, nx: n[0], ny: n[1], nz: n[2], s, color };
    florets.push({ ...q, s: s * (1.45 + hash(h, p[1], 3) * 0.6), spin: hash(p[0], h, 4) * 6.3 });
    if (hash(h, p[0], 5) < 0.27) roses.push({ ...q, s: s * 1.15 });
  };
  arches.forEach((a, ai) => {
    c = Math.floor(ai / TUNNEL_CHUNK);
    frames.push({ c, x: a.x, z: a.z, ry: Math.atan2(-a.tx, -a.tz) });
    // 아치를 감싼 덩굴: 위로 갈수록 빽빽하고 크게 · 아래는 드문드문 (기둥 밑은 잎 몇 장)
    for (let i = 0; i < 11; i++) {
      const u = (i + 0.5 + (hash(a.x, a.z, i) - 0.5) * 0.7) / 11, P = archPoint(u), h = P.y / (POST + RISE);
      if (hash(a.z, a.x, i + 3) > 0.5 + h * 0.7) continue; // 아래쪽일수록 건너뜀
      const r = 0.16 + h * 0.1 + hash(a.x, i, 7) * 0.06, out = r * 0.55, along = (hash(i, a.z, 9) - 0.5) * 0.22;
      const n = [-a.tz * P.ns, P.ny, a.tx * P.ns], p = W(a, P.side + P.ns * out, P.y + P.ny * out);
      clumps.push({ c, x: p[0] + a.tx * along, y: p[1], z: p[2] + a.tz * along, s: r, ry: hash(a.x, a.z, i + 20) * 6.3, v: (ai + i) % 3 });
      if (hash(a.x, a.z, i + 40) < 0.25 + h * 0.75) rose([p[0] + a.tx * along, p[1], p[2] + a.tz * along], n, ai * 31 + i, 0.065 + hash(i, a.x, 41) * 0.05 + h * 0.02);
      if (h > 0.5 && hash(i, a.x, 44) < 0.7) { // 터널 안쪽(천장)을 보는 꽃다발: 안에서 올려다봐도 장미가 보이게
        const q = [p[0] - n[0] * out * 1.6, p[1] - n[1] * out * 1.6, p[2] - n[2] * out * 1.6];
        florets.push({ c, x: q[0], y: q[1], z: q[2], nx: -n[0], ny: -n[1], nz: -n[2], s: 0.11 + hash(a.z, i, 45) * 0.06, spin: hash(i, a.z, 46) * 6.3, color: roseColor(hash(q[0], i, 47), hash(i, q[2], 48)) });
      }
      if (h > 0.45 && hash(a.z, i, 42) < 0.8) rose([p[0] - a.tx * along, p[1], p[2] - a.tz * along], n, ai * 37 + i, 0.06 + hash(a.z, i, 43) * 0.045);
    }
    // 다음 아치와 잇기 (같은 줄에서 바로 옆 아치일 때만)
    const b = arches[ai + 1];
    if (!b || Math.hypot(b.x - a.x, b.z - a.z) > ROSE_TUNNEL.step * 1.5) return;
    const mid = (fa, fb, t) => fa.map((v, k) => v + (fb[k] - v) * t);
    // 지붕: 꼭대기 근처 네 줄을 이어 덮음 · 군데군데 빈틈 (하늘이 보임)
    for (let j = 0; j < 4; j++) {
      const u = 0.32 + j * 0.12, P = archPoint(u), out = 0.12;
      if (hash(a.x, a.z, j + 60) < 0.14) continue;
      const pa = W(a, P.side + P.ns * out, P.y + P.ny * out), pb = W(b, P.side + P.ns * out, P.y + P.ny * out), p = mid(pa, pb, 0.35 + hash(a.z, j, 61) * 0.3);
      clumps.push({ c, x: p[0], y: p[1] + 0.03, z: p[2], s: 0.2 + hash(j, a.x, 62) * 0.08, ry: hash(a.z, a.x, j + 63) * 6.3, v: (ai + j + 1) % 3 });
      if (hash(a.x, j, 64) < 0.92) rose(p, [-a.tz * P.ns, P.ny, a.tx * P.ns], ai * 41 + j, 0.07 + hash(j, a.z, 65) * 0.05);
      if (hash(j, a.x, 66) < 0.3) { strands.push({ c, x: p[0], y: p[1] - 0.05, z: p[2], len: 0.18 + hash(a.z, j, 67) * 0.12, ry: hash(j, a.z, 68) * 6.3 }); } // 지붕 밑으로 살짝 늘어짐 (머리 위)
    }
    // 옆면: 아치 사이로 대각선으로 걸친 덩굴 (한쪽 높은 곳 → 다음 아치 낮은 곳 · 밖으로) + 늘어진 줄기 끝 장미
    for (const sgn of [-1, 1]) {
      if (hash(a.x, a.z, sgn + 80) < 0.18) continue;
      const hi = 1.05 + hash(a.z, sgn, 81) * 0.35, lo = 0.45 + hash(sgn, a.x, 82) * 0.3, flip = hash(a.x, sgn, 83) < 0.5;
      for (const t of [0.3, 0.62]) {
        const y = flip ? hi + (lo - hi) * t : lo + (hi - lo) * t, pa = W(a, sgn * (ROSE_TUNNEL.half + 0.1), y), pb = W(b, sgn * (ROSE_TUNNEL.half + 0.1), y), p = mid(pa, pb, t);
        clumps.push({ c, x: p[0], y, z: p[2], s: 0.15 + hash(t, a.z, sgn + 84) * 0.06, ry: hash(a.x, t, sgn + 85) * 6.3, v: (ai + 2) % 3 });
        if (hash(a.z, t, sgn + 86) < 0.5) {
          const len = 0.22 + hash(t, a.x, sgn + 87) * 0.3, o = 0.05;
          strands.push({ c, x: p[0] - a.tz * sgn * o, y: y - 0.05, z: p[2] + a.tx * sgn * o, len, ry: hash(a.x, sgn, t + 88) * 6.3 });
          rose([p[0] - a.tz * sgn * o, y - 0.05 - len, p[2] + a.tx * sgn * o], [-a.tz * sgn * 0.6, -0.4, a.tx * sgn * 0.6], ai * 43 + t * 10 + sgn, 0.06 + hash(sgn, t, a.z) * 0.03);
        }
      }
    }
  });
  // 바닥에 떨어진 꽃잎 (터널 길 위)
  arches.forEach((a, ai) => { for (let k = 0; k < 3; k++) {
    const side = (hash(a.x, k, 90) - 0.5) * 1.6, along = (hash(k, a.z, 91) - 0.5) * ROSE_TUNNEL.step, [x, , z] = W(a, side, 0);
    petals.push({ c: Math.floor(ai / TUNNEL_CHUNK), x: x + a.tx * along, z: z + a.tz * along, ry: hash(a.z, k, 92) * 6.3, s: 0.035 + hash(a.x, k, 93) * 0.02, color: roseColor(hash(k, a.x, 94), hash(a.z, k, 95)) });
  } });
  // 걷는 길 비우기: 터널 안(가운데에서 옆으로 TUNNEL_CLEAR.side · 바닥에서 TUNNEL_CLEAR.head)에 들어온 덩굴·꽃은 옆으로 밀어냄 · 늘어진 줄기는 끝이 머리 위에 오게 줄임
  const near = (x, z) => { let b = arches[0], d = Infinity; for (const a of arches) { const e = (x - a.x) ** 2 + (z - a.z) ** 2; if (e < d) { d = e; b = a; } } return b; };
  const clearOut = (it, r) => {
    const a = near(it.x, it.z), side = -(it.x - a.x) * a.tz + (it.z - a.z) * a.tx;
    if (it.y - r >= TUNNEL_CLEAR.head || Math.abs(side) - r >= TUNNEL_CLEAR.side) return;
    const push = Math.sign(side || 1) * (TUNNEL_CLEAR.side + r) - side; it.x += -a.tz * push; it.z += a.tx * push;
  };
  for (let pass = 0; pass < 4; pass++) { // 갈림목 근처는 밀고 나면 가장 가까운 아치가 바뀔 수 있어 몇 번 더
    for (const k of clumps) clearOut(k, k.s * 0.9);
    for (const k of [...roses, ...florets]) clearOut(k, k.s * 0.8);
  }
  for (const t of strands) {
    const a = near(t.x, t.z), side = -(t.x - a.x) * a.tz + (t.z - a.z) * a.tx;
    if (Math.abs(side) < TUNNEL_CLEAR.side) t.len = Math.max(0.06, Math.min(t.len, t.y - TUNNEL_CLEAR.head - 0.02));
  }
  return { frames, clumps, roses, florets, strands, petals };
}

// 모양 (한 번만 만들어 공유)
let TUNNEL_SHAPES = null;
function tunnelShapes() {
  if (TUNNEL_SHAPES) return TUNNEL_SHAPES;
  // 아치 틀 (부지 x 축이 옆 · 원점 = 아치 가운데 바닥): 가는 철 기둥 둘 + 반원 · 짙은 초록·검정
  const IRON = soft('#25332b'), H = ROSE_TUNNEL.half, parts = [];
  for (const s of [-1, 1]) parts.push(colorize(new THREE.CylinderGeometry(0.028, 0.034, POST, 6).translate(s * H, POST / 2, 0), (c) => c.copy(IRON)));
  const arc = new THREE.CatmullRomCurve3([...Array(13)].map((_, j) => { const t = (j / 12) * Math.PI; return new THREE.Vector3(Math.cos(t) * H, POST + Math.sin(t) * RISE, 0); }));
  parts.push(colorize(new THREE.TubeGeometry(arc, 16, 0.026, 5, false), (c) => c.copy(IRON)));
  const frame = mergeGeometries(parts.map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; }));
  // 덩굴 덩어리 세 가지 (반지름 1 · 가운데 0): 작은 속 + 작은 잎 열두 장을 반지름·크기를 들쭉날쭉하게 → 울퉁불퉁한 실루엣
  const dark = soft('#2f6e30'), light = soft('#5fae4c');
  const clump = (seed) => {
    const V = THREE.Vector3, leaf = leafShape(), m = new THREE.Matrix4(), out = [colorize(new THREE.IcosahedronGeometry(0.7, 0), (c) => c.copy(dark).multiplyScalar(0.75))];
    for (let i = 0; i < 12; i++) {
      const y = 1 - ((i + 0.5) / 12) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996 + seed, R = 0.7 + hash(i, seed, 1) * 0.45;
      const nrm = new V(r * Math.cos(a), y, r * Math.sin(a));
      let t = new V(0, -1, 0).addScaledVector(nrm, y); if (t.lengthSq() < 0.05) t = new V(-Math.sin(a), 0, Math.cos(a));
      const tip = t.normalize().addScaledVector(nrm, 0.45).normalize(), zA = nrm.clone().addScaledVector(tip, -nrm.dot(tip)).normalize(), yA = tip.clone().negate(), xA = new V().crossVectors(yA, zA);
      const s = 0.42 + hash(i, seed, 2) * 0.22, lc = dark.clone().lerp(light, 0.3 + hash(i, seed, 3) * 0.7);
      m.makeBasis(xA.multiplyScalar(s), yA.multiplyScalar(s), zA.multiplyScalar(s)).setPosition(nrm.multiplyScalar(R * 0.85));
      const g = leaf.clone().applyMatrix4(m), col = g.attributes.color;
      for (let k = 0; k < col.count; k++) col.setXYZ(k, col.getX(k) * lc.r, col.getY(k) * lc.g, col.getZ(k) * lc.b);
      out.push(g);
    }
    return mergeGeometries(out);
  };
  // 늘어진 줄기 (꼭대기 0 → 아래 -1): 가는 줄기 + 잎 두 장
  const stem = colorize(new THREE.CylinderGeometry(0.01, 0.016, 1, 4).translate(0, -0.5, 0), (c) => c.copy(dark));
  const lf = leafShape(), leaves = [0.35, 0.7].map((y, i) => lf.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.4, i * 2.4, 0.9)).scale(new THREE.Vector3(0.09, 0.09, 0.09)).setPosition(0, -y, 0)));
  const strand = mergeGeometries([stem, ...leaves]);
  // 떨어진 꽃잎 (납작한 타원 · 흰 정점색에 인스턴스 색)
  const petal = colorize(new THREE.CircleGeometry(1, 6).scale(1, 0.65, 1).rotateX(-Math.PI / 2), (c) => c.setScalar(0.95));
  // 덩굴장미 다발 (반지름 약 1 · 위(+y)로 핌): 작은 꽃 일곱 송이 (오각 꽃잎 판 + 안쪽 짙은 판) · 흰 정점색에 인스턴스 색
  const bloom = (r) => [colorize(new THREE.CircleGeometry(r, 5).rotateX(-Math.PI / 2), (cc, x, y, z) => cc.setScalar(0.78 + 0.3 * Math.min(1, Math.hypot(x, z) / r))),
    colorize(new THREE.CircleGeometry(r * 0.5, 5).rotateX(-Math.PI / 2).rotateY(0.6).translate(0, r * 0.18, 0), (cc) => cc.setScalar(0.62))];
  const flor = [];
  for (let k = 0; k < 7; k++) {
    const a = k * 2.39996, d = k ? 0.55 + hash(k, 1, 7) * 0.25 : 0, r = 0.36 + hash(k, 2, 7) * 0.12, tilt = d * 0.9;
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt)).setPosition(Math.cos(a) * d, (1 - d) * 0.3, Math.sin(a) * d);
    for (const g of bloom(r)) flor.push(g.applyMatrix4(m));
  }
  return (TUNNEL_SHAPES = { frame, clumps: [clump(0.4), clump(2.1), clump(4.4)], strand, petal, rose: roseBloom(8, 4), floret: mergeGeometries(flor) });
}
export function tunnelStats(plan) {
  const S = tunnelShapes(), D = tunnelDressing(plan);
  const parts = { frames: D.frames.length * tris(S.frame), clumps: D.clumps.length * tris(S.clumps[0]), roses: D.roses.length * tris(S.rose), florets: D.florets.length * tris(S.floret), strands: D.strands.length * tris(S.strand), petals: D.petals.length * tris(S.petal) };
  return { arches: D.frames.length, counts: { clumps: D.clumps.length, roses: D.roses.length, florets: D.florets.length, strands: D.strands.length, petals: D.petals.length }, tris: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}

// 터널 바닥 판석 띠 그림 (가로 1칸 × 세로 터널 폭 · 가로로 이어 붙임 · 양쪽 끝은 경계석)
function stripTexture(width = 2) {
  const W = 256, Hh = Math.round(256 * width), c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const ctx = c.getContext('2d'), px = W; // 1칸 = 256px
  ctx.fillStyle = '#a59d90'; ctx.fillRect(0, 0, W, Hh);
  const rowH = 0.34 * px, widths = [0.34, 0.5, 0.66].map((w) => w * px);
  for (let row = 0, y = 0; y < Hh; row++, y += rowH) for (let x = -hash(row, 0, 5) * px, i = 0; x < W; i++) {
    const w = widths[(hash(row, i, 6) * widths.length) | 0], col = new THREE.Color(STONE_COLORS[(hash(row, i, 7) * STONE_COLORS.length) | 0]);
    ctx.fillStyle = '#' + col.getHexString();
    for (const o of [0, W]) ctx.fillRect(x + o + 1.5, y + 1.5, w - 3, rowH - 3); // 가로로 이어 붙여도 이음매가 안 보이게
    x += w;
  }
  const curb = 0.12 * px;
  ctx.fillStyle = 'rgba(228, 221, 208, 0.75)'; ctx.fillRect(0, 0, W, curb); ctx.fillRect(0, Hh - curb, W, curb);
  ctx.fillStyle = '#968e82'; ctx.fillRect(0, 0, W, 3); ctx.fillRect(0, Hh - 3, W, 3);
  const tex = canvasTexture(c, true); tex.anisotropy = 8;
  return tex;
}
export function buildRoseTunnel(world, plan) {
  const arches = tunnelArches(plan);
  if (!arches.length) return null;
  const H = ROSE_TUNNEL.half;
  for (const a of arches) for (const sg of [-1, 1]) world.addCollider({ type: 'c', x: a.x - a.tz * sg * H, z: a.z + a.tx * sg * H, r: 0.08 }); // 철 기둥
  // 바닥 판석 띠: 이어진 아치끼리 한 띠 (반 칸씩 앞뒤로 늘림)
  if (typeof document !== 'undefined') {
    const mats = new Map(), matOf = (w) => { if (!mats.has(w)) mats.set(w, toonMat({ map: stripTexture(w) })); return mats.get(w); };
    const ribbon = (pts, half, closed, y) => {
      const P = closed ? [...pts, pts[0], pts[1]] : pts, pos = [], uv = [], idx = []; let s = 0;
      const n = P.length - (closed ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const p = P[i], a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
        const d1 = i ? [p[0] - a[0], p[1] - a[1]] : [b[0] - p[0], b[1] - p[1]], d2 = i < P.length - 1 ? [b[0] - p[0], b[1] - p[1]] : d1;
        const l1 = Math.hypot(...d1), l2 = Math.hypot(...d2), n1 = [-d1[1] / l1, d1[0] / l1], n2 = [-d2[1] / l2, d2[0] / l2];
        const m = [n1[0] + n2[0], n1[1] + n2[1]], ml = Math.hypot(...m), k = half / Math.max(0.35, (m[0] * n1[0] + m[1] * n1[1]) / ml); // 꺾인 곳은 맞붙임
        const ox = (m[0] / ml) * k, oz = (m[1] / ml) * k;
        if (i) s += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]);
        pos.push(p[0] - ox, y, p[1] - oz, p[0] + ox, y, p[1] + oz); uv.push(s, 1, s, 0);
        if (i) { const q = i * 2; idx.push(q - 2, q, q - 1, q - 1, q, q + 1); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
      if (geo.attributes.normal.getY(0) < 0) { idx.reverse(); geo.setIndex(idx); geo.computeVertexNormals(); } // 위를 보게
      const strip = new THREE.Mesh(geo, matOf(Math.round(half * 20) / 10)); strip.receiveShadow = true; world.scene.add(strip);
    };
    // 터널 줄 (갈림목 포함 한 띠 · 앞뒤 반 칸 늘림) · T자 가지 (갈림목 가운데에서 출입구까지) · 공원 밖 둘레 돌길
    const ext = ROSE_TUNNEL.step / 2, sp = plan.spine.filter((p) => p.pave), f = sp[0], e = sp.at(-1);
    ribbon([[f.x - f.tx * ext, f.z - f.tz * ext], ...sp.map((p) => [p.x, p.z]), [e.x + e.tx * ext, e.z + e.tz * ext]], H, false, 0.036);
    ribbon(plan.spurLine, H, false, 0.04);
    for (const w of plan.walks || []) ribbon(w.pts, w.half, w.closed, 0.033);
  }
  // 아치 틀 · 덩굴 덩어리(세 가지) · 장미 · 늘어진 줄기 · 꽃잎 → 토막마다 InstancedMesh (같은 모양을 돌려 씀)
  const S = tunnelShapes(), D = tunnelDressing(plan), mat = toonMat({ vertexColors: true, side: THREE.DoubleSide });
  const V = THREE.Vector3, m4 = new THREE.Matrix4(), sc = new V(), e = new THREE.Euler();
  const chunks = new Map(), bucket = (c) => { if (!chunks.has(c)) chunks.set(c, { frames: [], clumps: [[], [], []], roses: [], florets: [], strands: [], petals: [] }); return chunks.get(c); };
  for (const f of D.frames) bucket(f.c).frames.push(f);
  for (const k of D.clumps) bucket(k.c).clumps[k.v].push(k);
  for (const k of ['roses', 'florets', 'strands', 'petals']) for (const it of D[k]) bucket(it.c)[k].push(it);
  world.treeMeshes ||= [];
  for (const B of chunks.values()) {
    const cx = B.frames.reduce((a, f) => a + f.x, 0) / B.frames.length, cz = B.frames.reduce((a, f) => a + f.z, 0) / B.frames.length;
    const add = (geo, list, fill) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => fill(im, it, i));
      im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
      im.userData.c = [cx, cz]; im.userData.far = 80; im.userData.shadowSet = true;
      world.scene.add(im); world.treeMeshes.push(im);
    };
    add(S.frame, B.frames, (im, f, i) => im.setMatrixAt(i, m4.compose(_v.set(f.x, 0, f.z), _q.setFromAxisAngle(UP, f.ry), sc.set(1, 1, 1))));
    B.clumps.forEach((list, v) => add(S.clumps[v], list, (im, k, i) => {
      im.setMatrixAt(i, m4.compose(_v.set(k.x, k.y, k.z), _q.setFromEuler(e.set((hash(k.x, k.z, 1) - 0.5) * 0.6, k.ry, (hash(k.z, k.x, 2) - 0.5) * 0.6)), sc.set(k.s, k.s * 0.85, k.s)));
      im.setColorAt(i, _c.setScalar(0.88 + hash(k.x, k.y, 3) * 0.2));
    }));
    add(S.floret, B.florets, (im, r, i) => {
      _q.setFromUnitVectors(UP, new V(r.nx, r.ny + 0.35, r.nz).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(UP, r.spin));
      im.setMatrixAt(i, m4.compose(_v.set(r.x, r.y, r.z), _q, sc.setScalar(r.s))); im.setColorAt(i, _c.set(r.color));
    });
    add(S.rose, B.roses, (im, r, i) => {
      _q.setFromUnitVectors(UP, new V(r.nx, r.ny + 0.5, r.nz).normalize()); // 바깥으로 · 살짝 위를 봄
      im.setMatrixAt(i, m4.compose(_v.set(r.x, r.y, r.z), _q, sc.setScalar(r.s))); im.setColorAt(i, _c.set(r.color));
    });
    add(S.strand, B.strands, (im, t, i) => im.setMatrixAt(i, m4.compose(_v.set(t.x, t.y, t.z), _q.setFromAxisAngle(UP, t.ry), sc.set(1, t.len, 1))));
    add(S.petal, B.petals, (im, p, i) => { im.setMatrixAt(i, m4.compose(_v.set(p.x, 0.045, p.z), _q.setFromAxisAngle(UP, p.ry), sc.setScalar(p.s))); im.setColorAt(i, _c.set(p.color)); });
  }
  return { arches: arches.length };
}
