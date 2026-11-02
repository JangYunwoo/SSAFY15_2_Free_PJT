// ============================================================
//  🌱 텃밭 작물 · 흙두둑 모양 (farm.js plotModel 이 씀)
//  - 잎은 상자 대신 휘어진 판(끝이 뾰족 · 밑동 진하고 끝 밝음) · 작물마다 단계별 모양이 다름
//    상추: 떡잎 → 퍼진 로제트 → 겹겹이 오므린 포기
//    토마토: 떡잎 → 지지대 옆 줄기 + 겹잎 (꽃 · 풋열매) → 빨간 열매
//    딸기: 떡잎 → 세 잎 포기 (흰 꽃) → 빨간 열매가 둘레로 늘어짐
//  - 칸마다 메시 하나: 조각을 정점색으로 칠해 한 덩어리로 합침 · (작물 · 단계)마다 한 번만 만들어 공유
//  - 단위: 작물 모양은 작물 크기 배율(scale) 전 단위 · 흙두둑은 칸 크기 그대로
// ============================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toonMat } from './toon.js';

const C = (hex) => new THREE.Color(hex);
const PAL = {
  soilDry: C('#b98a5c'), soilDryTop: C('#c99a69'), soilWet: C('#6f4728'), soilWetTop: C('#7d5231'),
  leafBase: C('#3f8a32'), leafTip: C('#8fd45a'), sproutBase: C('#5aa83c'), sproutTip: C('#b4e870'),
  lettuceOut: C('#4f9a3a'), lettuceOutTip: C('#9ed864'), lettuceIn: C('#a9dc6a'), lettuceInTip: C('#e2f7a8'),
  stem: C('#4a8a33'), stake: C('#a8794a'), tie: C('#e8dcb8'),
  tomato: C('#e8443a'), tomatoHi: C('#ff7a5c'), tomatoGreen: C('#9ccc4a'), calyx: C('#3f7f2c'),
  berry: C('#e8304a'), berryHi: C('#ff6a7a'), seed: C('#ffe08a'),
  petal: C('#ffffff'), petalBase: C('#f4f0e0'), flowerHeart: C('#ffd23f'), tomatoFlower: C('#ffe14d'),
};

// ---------- 조각: 정점색을 칠한 non-indexed 지오메트리 (position · normal · color 만) ----------
function paint(geo, colorAt) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  g.computeBoundingBox();
  const { min, max } = g.boundingBox, h = Math.max(1e-6, max.y - min.y);
  for (let i = 0; i < p.count; i++) { colorAt(c, (p.getY(i) - min.y) / h, i); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const solid = (geo, color, top = null) => paint(geo, (c, t) => (top ? c.copy(color).lerp(top, t) : c.copy(color)));

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
// 놓기: 기울기(tilt, X 축 → 바깥으로 눕힘) · 방향(yaw) · 자리 · 크기
function place(g, { x = 0, y = 0, z = 0, yaw = 0, tilt = 0, roll = 0, s = 1, sx, sy, sz } = {}) {
  _e.set(tilt, yaw, roll, 'YXZ'); _q.setFromEuler(_e);
  _m.compose(_p.set(x, y, z), _q, _s.set(sx ?? s, sy ?? s, sz ?? s));
  g.applyMatrix4(_m);
  return g;
}

// ---------- 잎: 밑동(원점)에서 +Y 로 뻗고, 앞(+Z)으로 휘는 판 ----------
//  len 길이 · wid 반폭 · bend 휨 · cup 가장자리 말림 · ruffle 가장자리 주름 (상추) · tipT 가장 넓은 자리
function leafGeo({ len, wid, bend = 0.3, cup = 0.2, ruffle = 0, tipT = 0.45, base, tip, seg = 6 }) {
  const across = [-1, -0.5, 0, 0.5, 1], pos = [], idx = [], col = [], c = new THREE.Color();
  // 밑동은 좁은 잎자루 → tipT 에서 가장 넓고 → 끝은 뾰족
  const width = (t) => wid * (0.12 + 0.88 * Math.pow(t < tipT ? Math.sin((Math.PI / 2) * (t / tipT)) : Math.cos((Math.PI / 2) * ((t - tipT) / (1 - tipT))), 0.8));
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, w = width(t);
    for (const s of across) {
      const edge = Math.abs(s);
      const z = bend * len * t * t + cup * w * edge * edge + ruffle * w * edge * Math.sin(t * 18 + s * 2);
      pos.push(s * w, len * t * (1 - 0.15 * bend * t), z);
      c.copy(base).lerp(tip, Math.min(1, t * 1.1 + edge * 0.15)); if (s === 0) c.multiplyScalar(1.08); // 가운데 잎맥 살짝 밝게
      col.push(c.r, c.g, c.b);
    }
  }
  const n = across.length;
  for (let i = 0; i < seg; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + 1, d = a + n, e = d + 1; idx.push(a, d, b, b, d, e); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const ng = g.toNonIndexed(); g.dispose();
  return ng;
}

const stemGeo = (h, r0, r1 = r0 * 0.7, color = PAL.stem) => solid(new THREE.CylinderGeometry(r1, r0, h, 6).translate(0, h / 2, 0), color, color.clone().offsetHSL(0, 0, 0.08));
const ballGeo = (r, color, hi, w = 10, hs = 8) => paint(new THREE.SphereGeometry(r, w, hs), (c, t) => c.copy(color).lerp(hi, Math.max(0, t - 0.45) * 1.4));

// 떡잎 두 장 + 작은 줄기 (모든 작물 첫 단계)
function sproutParts(parts, h = 1) {
  parts.push(stemGeo(0.05 * h, 0.012), ...[0, Math.PI].map((yaw) => place(leafGeo({ len: 0.075 * h, wid: 0.032 * h, bend: 0.5, cup: 0.25, base: PAL.sproutBase, tip: PAL.sproutTip, seg: 4 }), { y: 0.045 * h, yaw, tilt: 1.15 })));
  parts.push(place(leafGeo({ len: 0.05 * h, wid: 0.018 * h, bend: 0.2, cup: 0.4, base: PAL.sproutBase, tip: PAL.sproutTip, seg: 3 }), { y: 0.05 * h, yaw: Math.PI / 2, tilt: 0.3 }));
}

// ---------- 상추 ----------
function lettuceParts(parts, p, ripe) {
  if (!ripe) {
    const n = 4 + Math.round(p * 4), len = 0.1 + 0.13 * p;
    for (let i = 0; i < n; i++) {
      const yaw = (i / n) * Math.PI * 2 + (i % 2) * 0.3, inner = i % 2 === 1;
      parts.push(place(leafGeo({ len: len * (inner ? 0.75 : 1), wid: len * 0.42, bend: 0.35, cup: 0.35, ruffle: 0.12, base: PAL.lettuceOut, tip: PAL.lettuceOutTip }), { y: 0.01, yaw, tilt: inner ? 0.6 : 0.95 }));
    }
    return;
  }
  // 다 자람: 바깥 큰 잎은 퍼지고 · 안쪽으로 갈수록 연둣빛으로 오므려 포기
  const rings = [[8, 0.27, 1.15, 0.0, PAL.lettuceOut, PAL.lettuceOutTip, 0.12], [7, 0.23, 0.7, 0.35, C('#6cb84a'), C('#bfe880'), 0.14], [6, 0.18, 0.32, 0.7, PAL.lettuceIn, PAL.lettuceInTip, 0.12], [4, 0.13, 0.12, 1.4, C('#c4ea86'), C('#eefbc4'), 0.08]];
  rings.forEach(([n, len, tilt, off, base, tip, ruffle], r) => {
    for (let i = 0; i < n; i++) parts.push(place(leafGeo({ len, wid: len * 0.5, bend: r < 2 ? 0.4 : -0.15, cup: r < 2 ? 0.3 : 0.6, ruffle, base, tip }), { y: 0.01 + r * 0.015, yaw: (i / n) * Math.PI * 2 + off, tilt }));
  });
}

// ---------- 토마토 ----------
// 겹잎: 가운데 잎줄기에 작은 잎 3~5장
function compoundLeaf(parts, { x, y, z, yaw, tilt, len }) {
  // 잎줄기는 바깥(+Z)으로 거의 눕고 살짝 위로 · 작은 잎은 양옆으로 펼쳐 위를 봄 (끝 잎 하나)
  const rise = 0.35, pieces = [place(stemGeo(len, 0.006, 0.004), { tilt: Math.PI / 2 - rise })];
  for (const [t, side] of [[0.4, 1], [0.4, -1], [0.72, 1], [0.72, -1], [1, 0]]) {
    const l = leafGeo({ len: len * (side ? 0.45 : 0.5), wid: len * 0.22, bend: 0.15, cup: 0.25, base: PAL.leafBase, tip: PAL.leafTip, seg: 4 });
    pieces.push(place(l, { y: Math.sin(rise) * len * t, z: Math.cos(rise) * len * t, yaw: side * 1.1, tilt: Math.PI / 2 - 0.15 }));
  }
  const g = mergeGeometries(pieces); pieces.forEach((q) => q.dispose());
  parts.push(place(g, { x, y, z, yaw, tilt: tilt - 1.15 })); // tilt 1.15 → 줄기에서 비스듬히 위로
}
function tomatoFruit(parts, x, y, z, r, color, hi) {
  parts.push(place(ballGeo(r, color, hi), { x, y, z, sy: 0.85 }));
  for (let k = 0; k < 5; k++) parts.push(place(leafGeo({ len: r * 0.7, wid: r * 0.18, bend: 0.4, cup: 0, base: PAL.calyx, tip: PAL.calyx, seg: 2 }), { x, y: y + r * 0.8, z, yaw: (k / 5) * Math.PI * 2, tilt: 1.35 }));
}
function tomatoParts(parts, p, ripe) {
  const h = ripe ? 0.62 : 0.18 + 0.4 * p;
  if (ripe || p >= 0.3) { // 지지대 + 묶은 끈
    parts.push(place(solid(new THREE.BoxGeometry(0.022, 0.72, 0.022).translate(0, 0.36, 0), PAL.stake, PAL.stake.clone().offsetHSL(0, 0, 0.08)), { x: -0.07, z: -0.05 }));
    for (const y of [0.25, 0.45]) if (y < h) parts.push(place(solid(new THREE.TorusGeometry(0.04, 0.007, 4, 10), PAL.tie), { x: -0.045, y, z: -0.035, tilt: Math.PI / 2 }));
  }
  parts.push(place(stemGeo(h, 0.017, 0.01), { roll: 0.06 }));
  const n = 2 + Math.round((ripe ? 1 : p) * 5);
  for (let i = 0; i < n; i++) {
    const y = h * (0.25 + 0.7 * (i / Math.max(1, n - 1))), len = 0.14 * (1 - 0.35 * (i / n)) * (ripe ? 1.1 : 0.8 + 0.4 * p);
    compoundLeaf(parts, { x: 0, y, z: 0, yaw: i * 2.4, tilt: 1.15, len });
  }
  parts.push(place(leafGeo({ len: 0.06, wid: 0.03, bend: 0.1, cup: 0.4, base: PAL.leafBase, tip: PAL.leafTip, seg: 3 }), { y: h - 0.01, tilt: 0.2 }));
  if (ripe) {
    for (const [x, y, z, r] of [[0.1, 0.3, 0.06, 0.06], [-0.04, 0.22, 0.11, 0.055], [0.06, 0.45, -0.07, 0.052], [0.11, 0.17, -0.04, 0.048]]) tomatoFruit(parts, x, y, z, r, PAL.tomato, PAL.tomatoHi);
  } else if (p >= 0.5) {
    for (const [x, y, z] of [[0.08, h * 0.55, 0.05], [-0.05, h * 0.7, 0.07]]) tomatoFruit(parts, x, y, z, 0.032, PAL.tomatoGreen, C('#c8e878'));
    parts.push(place(ballGeo(0.014, PAL.tomatoFlower, PAL.tomatoFlower, 6, 4), { x: 0.06, y: h * 0.85, z: -0.05 }));
  }
}

// ---------- 딸기 ----------
function trefoil(parts, { yaw, tilt, len }) { // 잎자루 끝에 잎 세 장
  const pieces = [stemGeo(len, 0.006, 0.005)];
  for (const a of [-0.9, 0, 0.9]) pieces.push(place(leafGeo({ len: len * 0.55, wid: len * 0.26, bend: 0.2, cup: 0.35, ruffle: 0.05, base: PAL.leafBase, tip: PAL.leafTip, seg: 4 }), { y: len, yaw: a, tilt: 1.1 + Math.abs(a) * 0.25 }));
  const g = mergeGeometries(pieces); pieces.forEach((q) => q.dispose());
  parts.push(place(g, { yaw, tilt }));
}
function flower(parts, x, y, z, r) {
  for (let k = 0; k < 5; k++) parts.push(place(ballGeo(r, PAL.petalBase, PAL.petal, 6, 4), { x: x + Math.cos(k * 1.257) * r * 0.9, y, z: z + Math.sin(k * 1.257) * r * 0.9, sy: 0.35 }));
  parts.push(place(ballGeo(r * 0.55, PAL.flowerHeart, PAL.flowerHeart, 6, 4), { x, y: y + r * 0.2, z, sy: 0.6 }));
}
let BERRY = null;
function berryGeo() { // 위는 둥글고 아래는 뾰족한 딸기 (뒤집어 매달 때는 위가 꼭지)
  BERRY ||= paint(new THREE.LatheGeometry([[0, -1], [0.35, -0.8], [0.7, -0.35], [0.85, 0.1], [0.75, 0.45], [0.4, 0.62], [0, 0.65]].map(([x, y]) => new THREE.Vector2(x, y)), 10),
    (c, t, i) => c.copy(PAL.berry).lerp(PAL.berryHi, Math.max(0, t - 0.5)).lerp(PAL.seed, i % 7 === 0 ? 0.35 : 0));
  return BERRY.clone();
}
function strawberryParts(parts, p, ripe) {
  const n = ripe ? 7 : 3 + Math.round(p * 3), len = ripe ? 0.17 : 0.09 + 0.08 * p;
  for (let i = 0; i < n; i++) trefoil(parts, { yaw: (i / n) * Math.PI * 2 + (i % 2) * 0.4, tilt: 0.55 + (i % 2) * 0.25, len: len * (1 - (i % 2) * 0.2) });
  if (ripe) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3, r = 0.2, x = Math.cos(a) * r, z = Math.sin(a) * r;
      parts.push(place(berryGeo(), { x, y: 0.045, z, s: 0.042, yaw: -a, tilt: 0.5 })); // 땅 가까이 늘어짐
      for (let k = 0; k < 4; k++) parts.push(place(leafGeo({ len: 0.03, wid: 0.008, bend: 0.3, cup: 0, base: PAL.calyx, tip: PAL.leafTip, seg: 2 }), { x: x * 0.92, y: 0.07, z: z * 0.92, yaw: k * 1.57, tilt: 1.3 }));
    }
    flower(parts, 0.03, 0.15, -0.06, 0.018);
  } else if (p >= 0.5) {
    flower(parts, 0.05, 0.13, 0.03, 0.02); flower(parts, -0.06, 0.11, -0.04, 0.018);
  }
}

const BUILD = { LETTUCE: lettuceParts, TOMATO: tomatoParts, STRAWBERRY: strawberryParts };

// ---------- 공유 재질 · 모양 캐시 ----------
let MAT = null;
export const cropMaterial = () => (MAT ||= toonMat({ vertexColors: true, side: THREE.DoubleSide }));
const cache = new Map();
function built(key, make) {
  let g = cache.get(key);
  if (!g) {
    const parts = []; make(parts);
    g = mergeGeometries(parts); parts.forEach((q) => q.dispose());
    g.computeBoundingSphere(); g.computeBoundingBox(); g.userData.shared = true;
    cache.set(key, g);
  }
  return g;
}

/**
 * 작물 모양 (작물 크기 배율 전 단위 · 밑동 = 원점)
 *  kind: sprout · growing · ripe · unknown · p: 자라는 정도 0..1 (growing)
 */
export function cropGeometry(code, kind, p = 0) {
  const step = Math.round(p * 4) / 4; // 단계가 많아도 모양은 다섯 가지까지만 (캐시)
  const build = BUILD[code];
  if (kind === 'sprout' || kind === 'unknown' || !build) return built(`sprout:${kind}`, (parts) => sproutParts(parts, kind === 'unknown' ? 0.7 : 1));
  return built(`${code}:${kind}:${step}`, (parts) => build(parts, step, kind === 'ripe'));
}

/** 흙두둑: 둥근 판 + 이랑 두 줄 · wet = 물 준 흙 (진한 색) */
export function bedGeometry(w, d, wet) {
  return built(`bed:${w.toFixed(2)}:${d.toFixed(2)}:${wet ? 1 : 0}`, (parts) => {
    const [lo, hi] = wet ? [PAL.soilWet, PAL.soilWetTop] : [PAL.soilDry, PAL.soilDryTop];
    parts.push(solid(new RoundedBoxGeometry(w, 0.1, d, 2, 0.04).translate(0, 0.05, 0), lo.clone().multiplyScalar(0.85), lo));
    for (const z of [-d * 0.22, d * 0.22]) parts.push(solid(new RoundedBoxGeometry(w * 0.9, 0.07, d * 0.3, 2, 0.03).translate(0, 0.11, z), lo, hi));
  });
}

// ---------- 표시: 물방울 · 반짝이 ----------
let DROP = null, STAR = null;
export function dropGeometry() { // 위가 뾰족한 물방울
  return (DROP ||= (() => {
    const pts = []; for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.cos(a), Math.sin(a))); } // 아래 반구
    for (const [x, y] of [[0.88, 0.5], [0.62, 1.0], [0.3, 1.45], [0, 1.8]]) pts.push(new THREE.Vector2(x, y));                          // 위로 뾰족
    const g = new THREE.LatheGeometry(pts, 16); g.userData.shared = true; return g;
  })());
}
export function starGeometry() { // 납작한 별 (돌면서 반짝)
  return (STAR ||= (() => {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i / 10) * Math.PI * 2, r = i % 2 ? 0.45 : 1; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 1 }).center();
    g.userData.shared = true; return g;
  })());
}
