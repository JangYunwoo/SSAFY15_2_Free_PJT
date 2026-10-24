// 중랑 장미공원: 위에서 보면 좌우·상하 대칭인 18×18칸 정원 (landmarkSites.js rosepark · size [9, 9] · 배율 1)
//  가운데 둥근 분수 → 사방으로 뻗는 돌길 + 둥근 고리길 + 바깥 둘레길 · 돌길 사이 잔디 화단에 장미 덤불과 낮은 둥근 생울타리
//  벤치는 분수를 바라보게 8개, 가로등은 돌길 교차점에 12개 (world.buildLamps 가 하얀 정원 가로등으로 그림)
//  출입구는 네 변 가운데 (사방 돌길과 일직선 · 문 없이 생울타리가 끊김) · 서쪽(장미터널 T자 가지가 들어오는 쪽)만 장미 아치
//  바깥 생울타리는 막힘 (걷기·점프 모두 · 충돌체) · 공원 밖 둘레 돌길이 네 출입구를 잇고 장미터널·화랑대로 이어짐 (roseTunnelPlan.js walks)
//  좌표는 부지 가운데 기준 (x 동, z 남) · 배치는 1사분면(x ≥ 0, z ≥ 0)에서 만들어 네 방향으로 뒤집음 → 정확히 대칭 (서쪽 장미 아치만 하나)
//  장미·덤불·생울타리는 InstancedMesh 세 개로 묶음 (gardenStats: 삼각형 수) · 돌길은 평평한 판석 그림 한 장 (pathTexture)
import * as THREE from 'three';
import { basic, toonMat, soft } from './toon.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture } from './textures.js';
import { Merger, vcMat } from './city.js';
import { ROSE_TUNNEL } from '../data/roseTunnel.js';

export const GARDEN = Object.freeze({
  half: 9,            // 부지 반폭 (칸)
  ring: [7.0, 8.0],   // 바깥 둘레길 (가운데에서 안쪽·바깥쪽 끝까지)
  hedge: 8.55,        // 바깥 생울타리 줄
  gate: 1.3,          // 출입구 (네 변 가운데): 생울타리 틈 반폭
  plaza: 3.0,         // 분수 광장 반지름
  basin: 1.62,        // 분수 수반 바깥 반지름
  loop: [4.55, 5.45], // 둥근 고리길
  cross: 0.7,         // 사방 돌길 반폭
  pad: [5.45, 6.45, 0.75], // 대각선 벤치 자리 (반지름 구간 · 대각선에서 반폭)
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
  // 벤치: 분수 광장 대각선 4개 + 고리길 바깥 대각선 벤치 자리 4개 · 모두 분수를 바라봄 (앞 = 가운데 쪽)
  const d1 = 2.55 / Math.SQRT2, d2 = 5.95 / Math.SQRT2;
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
  // 돌 자리 → 가장자리에서 안쪽으로 깎아(erode) 끝선·경계석·줄눈 띠를 정함
  const mask = new Uint8Array(N * N);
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
  const CURB = Math.round(0.12 / S), edge = erode(mask, 1), curb = erode(mask, CURB), gap = erode(mask, CURB + 2);
  const img = ctx.getImageData(0, 0, N, N), d = img.data, curbC = [228, 221, 208], edgeC = [150, 142, 130], gapC = [165, 157, 144];
  for (let k = 0; k < N * N; k++) {
    const o = k * 4;
    if (!mask[k]) { d[o + 3] = 0; continue; }
    const set = (cc, f = 1) => { d[o] = d[o] * (1 - f) + cc[0] * f; d[o + 1] = d[o + 1] * (1 - f) + cc[1] * f; d[o + 2] = d[o + 2] * (1 - f) + cc[2] * f; };
    if (!edge[k]) set(edgeC);
    else if (!curb[k]) set(curbC, 0.7); // 경계석: 밑의 판석 줄눈이 비쳐 마디가 생김
    else if (!gap[k]) set(gapC);
  }
  ctx.putImageData(img, 0, 0);
  const tex = canvasTexture(c); tex.anisotropy = 8;
  return tex;
}

// ---------- 그리기 ----------
const _o = new THREE.Object3D(), _c = new THREE.Color(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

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
//  아치마다: 짙은 녹색 철 기둥 둘 + 반원 · 기둥부터 반원 끝까지 장미 넝쿨 두 겹(잎·장미 그림을 입힌 관 · 잎 사이로 빈틈)이 감싸고 입체 장미가 군데군데 · 아래엔 판석 길 띠
//  넝쿨은 터널을 몇 토막(TUNNEL_CHUNK 아치)으로 나눠 한 덩어리로 · 장미는 InstancedMesh · 토막마다 멀면 안 그림
const VINE_PX = 230; // 넝쿨 그림 밀도 (1칸당 픽셀)
const TUNNEL_CHUNK = 12, ARCH_ROSES = 6, VINE_LAYERS = [[0.13, 1, 0], [0.2, 0.8, 0.37]], VINE_SEG = [32, 6]; // 넝쿨 겹: [관 반지름, 그림 반복 배율, 그림 밀기]
export function tunnelArches(plan) { return plan ? [...plan.spine.filter((p) => p.open), ...plan.spur] : []; }
// 아치 하나가 그리는 줄 (왼쪽 기둥 밑 → 위 → 반원 → 오른쪽 기둥 밑) · 넝쿨 관이 이 줄을 따라감
export function archCurve(a) {
  const H = ROSE_TUNNEL.half, sx = -a.tz, sz = a.tx, pts = [];
  for (const y of [0.08, 0.45, 0.8, 1.15]) pts.push(new THREE.Vector3(a.x - sx * H, y, a.z - sz * H));
  for (let j = 1; j < 12; j++) { const t = Math.PI - (j / 12) * Math.PI; pts.push(new THREE.Vector3(a.x + sx * Math.cos(t) * H, 1.15 + Math.sin(t) * 0.85, a.z + sz * Math.cos(t) * H)); }
  for (const y of [1.15, 0.8, 0.45, 0.08]) pts.push(new THREE.Vector3(a.x + sx * H, y, a.z + sz * H));
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
}
export function tunnelStats(plan) {
  const S = gardenShapes(), n = tunnelArches(plan).length, vine = VINE_LAYERS.length * VINE_SEG[0] * VINE_SEG[1] * 2;
  return { arches: n, roses: n * ARCH_ROSES, tris: n * (vine + ARCH_ROSES * tris(S.roseLite)) };
}
// 넝쿨 그림 (가로 = 관을 따라 · 세로 = 관 둘레 · 위아래·좌우로 이어 붙음): 짙고 밝은 잎을 겹쳐 깔고 핑크·빨강 장미 송이를 무리 지어 · 빈 곳은 투명 (잎 사이로 빈틈)
function garlandTexture() {
  const W = 512, Hh = 128, c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const ctx = c.getContext('2d'), wrap = (fn) => { for (const ox of [-W, 0, W]) for (const oy of [-Hh, 0, Hh]) fn(ox, oy); };
  const LEAF = ['#2f6e30', '#3f8a3c', '#4f9a44', '#5aa84a', '#6cb85a'];
  for (let i = 0; i < 170; i++) { // 잎: 뾰족한 타원 + 잎맥
    const x = hash(i, 1, 60) * W, y = hash(i, 2, 60) * Hh, r = 10 + hash(i, 3, 60) * 8, a = hash(i, 4, 60) * Math.PI * 2, col = LEAF[(hash(i, 5, 60) * LEAF.length) | 0];
    wrap((ox, oy) => {
      ctx.save(); ctx.translate(x + ox, y + oy); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(-r, 0); ctx.quadraticCurveTo(0, -r * 0.62, r, 0); ctx.quadraticCurveTo(0, r * 0.62, -r, 0); ctx.fillStyle = col; ctx.fill();
      ctx.strokeStyle = 'rgba(30,70,30,0.45)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-r * 0.8, 0); ctx.lineTo(r * 0.8, 0); ctx.stroke();
      ctx.restore();
    });
  }
  const ROSE = ['#ff7fae', '#f45f98', '#ffa3c4', '#e8415a', '#d92b3a', '#c8263c', '#ff8fb8'];
  for (let i = 0; i < 46; i++) { // 장미 무리: 몇 송이씩 모여 핌
    const cx = hash(i, 1, 70) * W, cy = hash(i, 2, 70) * Hh, col = ROSE[(hash(i, 3, 70) * ROSE.length) | 0], n = 2 + ((hash(i, 4, 70) * 3) | 0);
    for (let k = 0; k < n; k++) {
      const x = cx + (hash(i, k, 71) - 0.5) * 30, y = cy + (hash(i, k, 72) - 0.5) * 26, r = 7.5 + hash(i, k, 73) * 4.5;
      const base = new THREE.Color(col), dk = base.clone().multiplyScalar(0.68), lt = base.clone().lerp(new THREE.Color('#ffffff'), 0.28);
      wrap((ox, oy) => {
        ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.fillStyle = '#' + base.getHexString(); ctx.fill();
        ctx.strokeStyle = '#' + dk.getHexString(); ctx.lineWidth = 1.4; // 겹겹이 말린 꽃잎 (소용돌이)
        for (const [rr, a0] of [[r * 0.75, 0.3], [r * 0.5, 2.2], [r * 0.25, 4.1]]) { ctx.beginPath(); ctx.arc(x + ox, y + oy, rr, a0, a0 + 4.2); ctx.stroke(); }
        ctx.fillStyle = '#' + lt.getHexString(); ctx.beginPath(); ctx.arc(x + ox - r * 0.3, y + oy - r * 0.35, r * 0.28, 0, Math.PI * 2); ctx.fill();
      });
    }
  }
  const tex = canvasTexture(c, true); tex.anisotropy = 8;
  return tex;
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
  const S = gardenShapes(), H = ROSE_TUNNEL.half, ARCH = '#2f4a33', M = new Merger();
  const V = THREE.Vector3, m4 = new THREE.Matrix4(), sc = new V();
  for (const a of arches) {
    const sx = -a.tz, sz = a.tx;
    for (const s of [-1, 1]) { M.cyl(0.05, 0.06, 1.15, ARCH, a.x + sx * s * H, 0.575, a.z + sz * s * H, 8); world.addCollider({ type: 'c', x: a.x + sx * s * H, z: a.z + sz * s * H, r: 0.08 }); }
    const pts = []; for (let j = 0; j <= 8; j++) { const t = (j / 8) * Math.PI; pts.push(new V(a.x + sx * Math.cos(t) * H, 1.15 + Math.sin(t) * 0.85, a.z + sz * Math.cos(t) * H)); } // 철 아치 (넝쿨 사이로 보임)
    for (let j = 0; j < 8; j++) {
      const p = pts[j], q = pts[j + 1], d = q.clone().sub(p);
      _q.setFromUnitVectors(UP, d.clone().normalize());
      M.add(new THREE.CylinderGeometry(0.045, 0.045, d.length() + 0.02, 6), ARCH, m4.compose(p.clone().add(q).multiplyScalar(0.5), _q, sc.set(1, 1, 1)));
    }
  }
  const frame = M.build(vcMat()); frame.userData.c = [plan.junction.x, plan.junction.z]; world.scene.add(frame);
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
    // 터널 줄 (갈림목 포함 한 띠 · 앞뒤 반 칸 늘림) · T자 가지 (갈림목 가운데에서 출입구까지) · 공원 밖 둘레 돌길 · 화랑대 돌길
    const ext = ROSE_TUNNEL.step / 2, sp = plan.spine.filter((p) => p.pave), f = sp[0], e = sp.at(-1);
    ribbon([[f.x - f.tx * ext, f.z - f.tz * ext], ...sp.map((p) => [p.x, p.z]), [e.x + e.tx * ext, e.z + e.tz * ext]], H, false, 0.036);
    ribbon(plan.spurLine, H, false, 0.04);
    for (const w of plan.walks || []) ribbon(w.pts, w.half, w.closed, 0.033);
  }
  // 넝쿨 두 겹(토막마다 한 덩어리) + 입체 장미 (토막마다 InstancedMesh)
  const roseMat = toonMat({ vertexColors: true, side: THREE.DoubleSide });
  const vineMat = typeof document !== 'undefined' ? toonMat({ map: garlandTexture(), alphaTest: 0.5, side: THREE.DoubleSide }) : null;
  world.treeMeshes ||= [];
  for (let c0 = 0; c0 < arches.length; c0 += TUNNEL_CHUNK) {
    const part = arches.slice(c0, c0 + TUNNEL_CHUNK), out = [];
    const cx = part.reduce((a, p) => a + p.x, 0) / part.length, cz = part.reduce((a, p) => a + p.z, 0) / part.length;
    const rose = new THREE.InstancedMesh(S.roseLite, roseMat, part.length * ARCH_ROSES);
    part.forEach((a, ai) => {
      const curve = archCurve(a), len = curve.getLength();
      if (vineMat) for (const [r, rep, shift] of VINE_LAYERS) {
        const g = new THREE.TubeGeometry(curve, VINE_SEG[0], r, VINE_SEG[1], false), uv = g.attributes.uv, o = hash(a.x, a.z, 80 + r * 10);
        const ur = (len * VINE_PX) / 512, vr = Math.max(1, Math.round((2 * Math.PI * r * VINE_PX) / 128)); // 길이·둘레 모두 1칸 = VINE_PX 픽셀 (늘어나 줄무늬가 되지 않게 · 둘레는 이어 붙게 정수 번)
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ur * rep + o + shift, uv.getY(i) * vr + shift); // 아치마다 그림 자리를 밀어 다르게
        out.push(g);
      }
      for (let b = 0; b < ARCH_ROSES; b++) { // 넝쿨 겉에 입체 장미 (기둥 중간부터 꼭대기까지 고르게)
        const u = 0.12 + ((b + hash(a.x, a.z, 90 + b) * 0.8) / ARCH_ROSES) * 0.76, p = curve.getPointAt(u), t = curve.getTangentAt(u);
        const side = new V(-a.tz, 0, a.tx), out2 = new V().crossVectors(t, side).normalize(); if (out2.y < 0 && Math.abs(t.y) < 0.9) out2.negate(); // 아치 바깥쪽
        const n = (Math.abs(t.y) > 0.9 ? side.clone().multiplyScalar(p.clone().sub(new V(a.x, p.y, a.z)).dot(side) > 0 ? 1 : -1) : out2).add(new V(a.tx, 0, a.tz).multiplyScalar((hash(a.x, a.z, 95 + b) - 0.5) * 1.2)).normalize();
        _q.setFromUnitVectors(UP, n);
        rose.setMatrixAt(ai * ARCH_ROSES + b, m4.compose(p.clone().addScaledVector(n, 0.17), _q, sc.setScalar(0.085 + hash(a.x, a.z, 97 + b) * 0.025)));
        rose.setColorAt(ai * ARCH_ROSES + b, _c.set(roseColor(hash(a.x, a.z, 98 + b), hash(a.x, a.z, 99 + b))));
      }
    });
    const meshes = [rose];
    if (out.length) meshes.push(new THREE.Mesh(mergeGeometries(out), vineMat));
    for (const im of meshes) {
      im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
      im.userData.c = [cx, cz]; im.userData.far = 80; im.userData.shadowSet = true;
      world.scene.add(im); world.treeMeshes.push(im);
    }
  }
  return { arches: arches.length };
}
