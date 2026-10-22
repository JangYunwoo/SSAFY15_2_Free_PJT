import * as THREE from 'three';
import { T, NX, NZ, HX, HZ, W } from './seoulMap.js';
import { warpZ } from './mapConst.js';
import { U, toonMat, soft, rbox, stylize, blobShadow } from './toon.js';
import { rng } from './rng.js';
import { LANE_OFFSET, LINE_HW, YELLOW, DASH, GAP } from './roadNetwork.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 서울섬엔 쓸모없는 빌딩·주택을 채우지 않아요. 여기엔 합친 지오메트리 도우미·나무·다리만 있어요.
export const ST = U;
export function seeThrough(m) { return stylize(m); }

const lmatCache = new Map();
export function lmat(color, extra) {
  const key = color + (extra ? JSON.stringify(Object.keys(extra)) : '');
  if (!extra && lmatCache.has(key)) return lmatCache.get(key);
  const m = toonMat({ color, ...extra });
  if (!extra) lmatCache.set(key, m);
  return m;
}

// ---------- 지오메트리 합치기 (정점색) ----------
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Matrix3();
const geoCache = {};
const niCache = new WeakMap();
const nonIndexed = (g) => { if (!g.index) return g; let n = niCache.get(g); if (!n) { n = g.toNonIndexed(); niCache.set(g, n); } return n; };
export class Merger {
  // round: 상자 모서리를 둥글게 (서울섬 그림체). 아주 많은 작은 조각(다리 상판)은 false
  constructor({ round = true } = {}) { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.lit = []; this.round = round; this.litNow = 0; }
  add(geom, color, matrix) {
    const g = nonIndexed(geom);
    const p = g.attributes.position, nm = g.attributes.normal, u = g.attributes.uv;
    soft(color, _c);
    _n.getNormalMatrix(matrix);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(matrix); this.pos.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(nm, i).applyMatrix3(_n).normalize(); this.nor.push(_v.x, _v.y, _v.z);
      if (u) this.uv.push(u.getX(i), u.getY(i)); else this.uv.push(0, 0);
      this.col.push(_c.r, _c.g, _c.b);
      this.lit.push(this.litNow);
    }
    return this;
  }
  // 창문 유리: 밤에 불이 켜지고(정점 lit=1) 십자 창살 · 창턱이 붙음
  pane(w, h, d, color, x = 0, y = 0, z = 0, ry = 0) {
    this.litNow = 1;
    this.box(w, h, d, color, x, y, z, ry, 0, 0, true);
    this.litNow = 0;
    const thinZ = d <= w, frame = '#fffaf0';
    if (thinZ) {
      this.box(0.045, h, d + 0.03, frame, x, y, z, ry, 0, 0, true);
      this.box(w, 0.045, d + 0.03, frame, x, y, z, ry, 0, 0, true);
      this.box(w + 0.14, 0.06, d + 0.16, '#efe6d6', x, y - h / 2 - 0.03, z, ry, 0, 0, true);
    } else {
      this.box(w + 0.03, h, 0.045, frame, x, y, z, ry, 0, 0, true);
      this.box(w + 0.03, 0.045, d, frame, x, y, z, ry, 0, 0, true);
      this.box(w + 0.16, 0.06, d + 0.14, '#efe6d6', x, y - h / 2 - 0.03, z, ry, 0, 0, true);
    }
    return this;
  }
  box(w, h, d, color, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, plain = false) {
    // 얇고 창문 크기인 하늘색 판은 창문으로 봄 (랜드마크마다 따로 고치지 않아도 창살·창턱·밤 불빛이 붙게)
    if (!plain && !rx && !rz && isWindowPane(w, h, d, color)) return this.pane(w, h, d, color, x, y, z, ry);
    _e.set(rx, ry, rz); _q.setFromEuler(_e);
    if (this.round) {
      _m.compose(_v.set(x, y, z), _q, _s.set(1, 1, 1));
      return this.add(rbox(Math.abs(w), Math.abs(h), Math.abs(d)), color, _m);
    }
    geoCache.box ||= new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    _m.compose(_v.set(x, y, z), _q, _s.set(w, h, d));
    return this.add(geoCache.box, color, _m);
  }
  cyl(rt, rb, h, color, x = 0, y = 0, z = 0, seg = 8, sx = 1, sz = 1) {
    const sg = seg >= 6 ? Math.max(seg, 18) : seg; // 둥근 기둥은 매끈하게
    const key = `c${rt}_${rb}_${sg}`;
    geoCache[key] ||= new THREE.CylinderGeometry(rt, rb, 1, sg).toNonIndexed();
    _m.compose(_v.set(x, y, z), _q.identity(), _s.set(sx, h, sz));
    return this.add(geoCache[key], color, _m);
  }
  geom(g, color, x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
    _e.set(rx, ry, rz); _q.setFromEuler(_e);
    _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
    return this.add(g, color, _m);
  }
  sphere(r, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
    geoCache.sph ||= new THREE.SphereGeometry(1, 16, 12).toNonIndexed();
    _m.compose(_v.set(x, y, z), _q.identity(), _s.set(r * sx, r * sy, r * sz));
    return this.add(geoCache.sph, color, _m);
  }
  // 한옥 지붕: 사다리꼴 단면, 처마 끝을 살짝 들어 올림
  hanokRoof(w, d, h, color, x, y, z, ry = 0) {
    const key = 'hroof';
    if (!geoCache[key]) {
      const s = new THREE.Shape();
      s.moveTo(-0.5, 0); s.lineTo(-0.56, 0.08); s.quadraticCurveTo(-0.32, 0.3, -0.2, 0.75); s.lineTo(0.2, 0.75); s.quadraticCurveTo(0.32, 0.3, 0.56, 0.08); s.lineTo(0.5, 0);
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 6 });
      g.translate(0, 0, -0.5);
      geoCache[key] = g.toNonIndexed();
    }
    this.geom(geoCache[key], color, x, y, z, ry + Math.PI / 2, d, h, w);
    const c = Math.cos(ry), sn = Math.sin(ry);
    for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
      const lx = s1 * (w / 2), lz = s2 * (d * 0.55);
      this.box(0.2, 0.14, 0.2, color, x + lx * c + lz * sn, y + 0.12, z - lx * sn + lz * c, ry);
    }
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.lit.some((v) => v)) g.setAttribute('lit', new THREE.Float32BufferAttribute(this.lit, 1));
    g.computeBoundingSphere();
    return g;
  }
  build(material) { return new THREE.Mesh(this.geometry(), material || vcMat()); }
  get empty() { return this.pos.length === 0; }
}
// 창문 판 판별: 하늘색(색상 0.5~0.62 · 밝고 · 채도 있음) + 한 변이 아주 얇고 + 창문만 한 크기
const _wc = new THREE.Color(), _hsl = {};
function isWindowPane(w, h, d, color) {
  if (typeof color !== 'string') return false;
  const thin = Math.min(w, d), wide = Math.max(w, d);
  if (thin > 0.14 || wide < 0.25 || wide > 1.6 || h < 0.3 || h > 1.6) return false;
  _wc.set(color).getHSL(_hsl, THREE.SRGBColorSpace);
  return _hsl.h > 0.5 && _hsl.h < 0.62 && _hsl.l > 0.6 && _hsl.s > 0.25;
}

// 정점색 재질 (건물 · 나무 · 소품): 정점 lit=1 인 창문은 밤에 따뜻하게 불이 켜짐
//  창마다 켜짐/꺼짐을 자리로 정해서 모든 창이 한꺼번에 켜지지 않게
let VC = null;
export function vcMat() {
  if (VC) return VC;
  VC = toonMat({ vertexColors: true });
  const base = VC.onBeforeCompile;
  VC.onBeforeCompile = (sh) => {
    base(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lit;\nvarying float vLit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = lit;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLit;')
      .replace(/#include <fog_fragment>(?![\s\S]*#include <fog_fragment>)/, `
        if (vLit > 0.5 && uLampOn > 0.001) {
          vec3 cell = floor(vStW * vec3(1.1, 1.4, 1.1));
          float on = step(0.28, fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.83, 0.52), on * uLampOn);
        }
        #include <fog_fragment>`);
  };
  VC.customProgramCacheKey = () => 'seoulisland-vc';
  return VC;
}

// ---------- 나무 (잎이 겹겹이 쌓인 둥근 나무, 인스턴싱) ----------
//  round: 초록 잎 나무 · maple: 벚꽃 나무 · ginkgo: 노란 은행나무 · pine: 잎이 층층이 처진 소나무
//  잎 덩어리: 둥근 덩어리 몇 개(속은 짙은 색) 표면에 납작한 잎을 비늘처럼 겹쳐 붙임
//   잎 꼭지는 덩어리 속에 묻히고 끝은 아래로 처지며 살짝 들려서 위 잎이 아래 잎을 덮음
//   잎마다 색을 조금씩 다르게, 꼭지 쪽은 어둡고 끝은 밝게 → 한 장 한 장 보이는 잎
const TREE_COLS = {
  round: { core: '#2f7a3c', leaf: ['#3f9a4b', '#4aa856', '#56b660'], top: '#78c86e' },
  maple: { core: '#e48aa6', leaf: ['#ffb2c6', '#ffc4d3', '#f69ab5'], top: '#ffe0e8' },
  ginkgo: { core: '#d49616', leaf: ['#f3bd28', '#ffcd3c', '#e6a91b'], top: '#ffe07a' },
};
const PINE = { core: '#2a6a44', leaf: ['#3d8956', '#479660', '#36804f'], top: '#5eaa70' };
const TRUNK = '#b0835a';
// 잎 모양 (꼭지 (0, 0) → 끝 (0, -1), 폭 ±0.5)
const leafShape = (pts) => {
  const sh = new THREE.Shape(); sh.moveTo(0, 0);
  for (const [x, y] of pts) sh.lineTo(x, y);
  for (let i = pts.length - 2; i >= 0; i--) sh.lineTo(-pts[i][0], pts[i][1]);
  sh.lineTo(0, 0);
  return new THREE.ShapeGeometry(sh);
};
const LEAF = {
  leaf: () => leafShape([[0.3, -0.06], [0.48, -0.3], [0.44, -0.6], [0.24, -0.86], [0, -1]]), // 끝이 뾰족한 둥근 잎
  blossom: () => { // 다섯 꽃잎 벚꽃
    const sh = new THREE.Shape();
    for (let i = 0; i <= 30; i++) {
      const a = (i / 30) * Math.PI * 2, rad = 0.36 + 0.14 * Math.cos(5 * a), x = Math.sin(a) * rad, y = -0.5 + Math.cos(a) * rad;
      if (i) sh.lineTo(x, y); else sh.moveTo(x, y);
    }
    return new THREE.ShapeGeometry(sh);
  },
  needle: () => leafShape([[0.2, -0.12], [0.24, -0.4], [0.16, -0.78], [0, -1]]), // 길쭉한 소나무 잎 다발
};

// 정점색 조각을 모아 하나로 합치는 도우미 (나무 · 덤불)
function leafKit(seed, shapeKey) {
  const parts = [], r = rng(seed), V = THREE.Vector3, leafGeo = LEAF[shapeKey]();
  const tint = (g, fn) => {
    if (g.attributes.uv) g.deleteAttribute('uv');
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) { fn(c, pos.getX(i), pos.getY(i), pos.getZ(i)); col.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  };
  const flat = (g, color, m) => { g = g.clone(); if (m) g.applyMatrix4(m); const c0 = soft(color); tint(g, (c) => c.copy(c0)); };
  // 잎 한 장: 꼭지를 p 에 두고 끝이 down 쪽, 면은 n 쪽을 봄. 꼭지 쪽은 어둡게, 끝은 밝게
  const leaf = (p, n, down, len, wid, base, k) => {
    const y = down.clone().negate(), z = n.clone(), x = new V().crossVectors(y, z).normalize();
    const g = leafGeo.clone().applyMatrix4(new THREE.Matrix4().makeBasis(x.multiplyScalar(wid), y.multiplyScalar(len), z).setPosition(p));
    const c0 = soft(base).multiplyScalar(k), d = down.clone();
    tint(g, (c, gx, gy, gz) => { const v = Math.min(1, Math.max(0, ((gx - p.x) * d.x + (gy - p.y) * d.y + (gz - p.z) * d.z) / len)); c.copy(c0).multiplyScalar(0.8 + 0.32 * v); });
  };
  // 둥근 덩어리(lobes: [x, y, z, rx, ry, rz]) 표면을 잎으로 덮음. 덩어리 속은 짙은 색 공, 다른 덩어리 속에 묻히는 잎은 뺌
  const crown = (lobes, pal, len, wid, lo, hi) => {
    const inside = (p, skip) => lobes.some((L, j) => j !== skip && ((p.x - L[0]) / L[3]) ** 2 + ((p.y - L[1]) / L[4]) ** 2 + ((p.z - L[2]) / L[5]) ** 2 < 0.92);
    const core = new THREE.SphereGeometry(1, 12, 9), gold = Math.PI * (3 - Math.sqrt(5));
    lobes.forEach(([cx, cy, cz, rx, ry, rz], li) => {
      flat(core, pal.core, new THREE.Matrix4().compose(new V(cx, cy, cz), new THREE.Quaternion(), new V(rx * 0.95, ry * 0.95, rz * 0.95)));
      const N = Math.round((2.15 * 4 * Math.PI * ((rx + ry + rz) / 3) ** 2) / (len * wid)); // 잎이 덩어리를 한 겹 남짓 덮을 만큼
      for (let i = 0; i < N; i++) {
        const yy = 1 - (2 * (i + 0.5)) / N, rr = Math.sqrt(1 - yy * yy), th = i * gold + li;
        if (yy < -0.7) continue; // 바로 아래쪽은 짙은 속만 보여도 됨
        const dir = new V(Math.cos(th) * rr, yy, Math.sin(th) * rr);
        const p = new V(cx + dir.x * rx, cy + dir.y * ry, cz + dir.z * rz);
        if (inside(p, li)) continue;
        const n = new V(dir.x / rx, dir.y / ry, dir.z / rz).normalize();
        // 잎 끝은 아래로 처지되 바깥으로 살짝 들림 (위 잎이 아래 잎을 비늘처럼 덮음). 꼭대기 잎은 덜 들려서 덩어리에 눕게
        const down = new V(0, -1, 0).addScaledVector(n, n.y);
        if (down.lengthSq() < 0.05) down.set(Math.cos(th), 0, Math.sin(th));
        down.normalize().applyAxisAngle(n, (r() - 0.5) * 0.7).addScaledVector(n, 0.42 * (1 - Math.max(0, n.y) ** 2) + 0.06).normalize();
        const face = new V().crossVectors(new V().crossVectors(down, n), down).normalize(); // 잎 면: down 에 수직, 바깥을 봄
        const top = n.y > 0.55 && r() < 0.45;
        leaf(p.clone().addScaledVector(down, -len * 0.42).addScaledVector(n, len * 0.07), face, down, len, wid,
          top ? pal.top : pal.leaf[(r() * 3) | 0], (0.78 + 0.34 * THREE.MathUtils.smoothstep(p.y, lo, hi)) * (0.93 + r() * 0.12));
      }
    });
  };
  return { parts, r, V, tint, flat, leaf, crown, done: () => mergeGeometries(parts) };
}

const treeCache = {};
export function treeGeometry(kind) {
  if (treeCache[kind]) return treeCache[kind];
  const K = leafKit(kind.length * 97 + 13, kind === 'maple' ? 'blossom' : kind === 'pine' ? 'needle' : 'leaf');
  const { r, V, tint, flat, leaf } = K;
  // 줄기: 아래가 넓게 퍼진 원기둥 + 바닥에 뿌리 혹 4개
  const trunkH = kind === 'pine' ? 2.0 : 1.75;
  const trunk = new THREE.LatheGeometry([[0, 0], [0.38, 0], [0.3, 0.08], [0.24, 0.26], [0.2, 0.6], [0.19, trunkH * 0.7], [0.21, trunkH * 0.92], [0, trunkH]].map(([x, y]) => new THREE.Vector2(x, y)), 10);
  const tc = soft(TRUNK);
  tint(trunk, (c, x, y, z) => c.copy(tc).multiplyScalar(0.82 + 0.18 * Math.min(1, y / trunkH) + 0.06 * Math.sin(Math.atan2(z, x) * 3)));
  const root = new THREE.SphereGeometry(1, 8, 6);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    flat(root, '#a07650', new THREE.Matrix4().compose(new V(Math.cos(a) * 0.26, 0.05, Math.sin(a) * 0.26), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, 0)), new V(0.2, 0.11, 0.12)));
  }
  if (kind === 'pine') {
    // 소나무: 아래로 갈수록 넓은 층 6개. 층마다 짙은 고깔 속 + 둘레에 길쭉한 잎 다발이 바깥·아래로 처짐
    const pal = PINE, tiers = [[1.05, 1.45], [1.55, 1.25], [2.05, 1.05], [2.5, 0.85], [2.92, 0.64], [3.3, 0.42]];
    const cone = new THREE.ConeGeometry(1, 1, 10, 1);
    tiers.forEach(([y, rad], ti) => {
      flat(cone, pal.core, new THREE.Matrix4().compose(new V(0, y + 0.15, 0), new THREE.Quaternion(), new V(rad * 0.8, 0.75, rad * 0.8)));
      const n = Math.max(7, Math.round(rad * 11)), phi = 0.9;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ti * 0.5 + r() * 0.2;
        const d = new V(Math.cos(a) * Math.cos(phi), -Math.sin(phi), Math.sin(a) * Math.cos(phi));
        const nrm = new V(Math.cos(a) * Math.sin(phi), Math.cos(phi), Math.sin(a) * Math.sin(phi));
        const len = rad * 1.18, p = new V(Math.cos(a) * rad * 0.12, y + 0.55, Math.sin(a) * rad * 0.12);
        leaf(p, nrm, d, len, len * 0.62, pal.leaf[(r() * 3) | 0], (0.78 + 0.34 * THREE.MathUtils.smoothstep(y, 1.0, 3.4)) * (0.94 + r() * 0.1));
      }
    });
    flat(cone, pal.leaf[1], new THREE.Matrix4().compose(new V(0, 3.75, 0), new THREE.Quaternion(), new V(0.22, 0.55, 0.22))); // 꼭대기
  } else {
    // 둥근 나무: 가운데 큰 덩어리 + 아래 양옆·뒤 덩어리 + 위 덩어리 (몽글몽글 갈래진 수관)
    const blossom = kind === 'maple';
    K.crown([[0, 2.15, 0, 1.22, 0.98, 1.22], [0.78, 1.95, 0.32, 0.86, 0.78, 0.86], [-0.74, 1.98, 0.28, 0.84, 0.76, 0.84], [0.05, 1.92, -0.72, 0.84, 0.76, 0.84], [0.08, 2.88, 0.04, 0.84, 0.72, 0.84]],
      TREE_COLS[kind] || TREE_COLS.round, blossom ? 0.5 : 0.56, blossom ? 0.5 : 0.62, 1.2, 3.5);
  }
  return (treeCache[kind] = K.done());
}

// ---------- 덤불 (나무 잎과 같은 비늘 잎 + 가끔 작은 꽃) ----------
export function leafBushGeometry(seed) {
  const K = leafKit(seed * 31 + 7, 'leaf'), r = K.r;
  const s = 0.9 + r() * 0.2;
  K.crown([[0, 0.3, 0, 0.42 * s, 0.31, 0.42 * s], [0.3 * s, 0.22, 0.1, 0.3, 0.24, 0.3], [-0.28 * s, 0.22, -0.06, 0.29, 0.23, 0.29], [0.04, 0.5, 0.06, 0.25, 0.2, 0.25]],
    TREE_COLS.round, 0.17, 0.19, 0.05, 0.62);
  if (r() < 0.5) {
    const dot = new THREE.SphereGeometry(1, 8, 6), col = ['#ffffff', '#ff9db6', '#ffd166'][(r() * 3) | 0];
    for (let i = 0; i < 6; i++) {
      const a = r() * Math.PI * 2, h = 0.25 + r() * 0.28;
      K.flat(dot, col, new THREE.Matrix4().compose(new K.V(Math.cos(a) * 0.4 * s, h, Math.sin(a) * 0.4 * s), new THREE.Quaternion(), new K.V(0.05, 0.035, 0.05)));
    }
  }
  return K.done();
}

export function buildTrees(world, map, list) {
  const kinds = ['round', 'maple', 'ginkgo', 'pine'];
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  const shadowGeo = new THREE.CircleGeometry(1, 16); shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.InstancedMesh(shadowGeo, blobShadow(new THREE.Group()).material, list.length);
  shadow.renderOrder = 1; shadow.frustumCulled = false;
  let si = 0;
  world.treeMeshes ||= [];
  const cx = list.reduce((a, t) => a + t.x, 0) / list.length, cz = list.reduce((a, t) => a + t.z, 0) / list.length;
  for (const kind of kinds) {
    const items = list.filter((t) => t.kind === kind);
    if (!items.length) continue;
    const im = new THREE.InstancedMesh(treeGeometry(kind), vcMat(), items.length);
    items.forEach((t, i) => {
      dummy.position.set(t.x, 0, t.z); dummy.rotation.set(0, t.ry || 0, 0); dummy.scale.setScalar(t.s); dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, tint.setScalar(0.94 + ((i * 13) % 9) / 140));
      dummy.position.y = 0.04; dummy.scale.setScalar(t.s * 1.35); dummy.updateMatrix();
      shadow.setMatrixAt(si++, dummy.matrix);
    });
    im.frustumCulled = false; im.userData.c = [cx, cz];
    world.scene.add(im); world.treeMeshes.push(im);
  }
  shadow.count = si; shadow.userData.c = [cx, cz];
  world.scene.add(shadow); world.treeMeshes.push(shadow);
}

// ---------- 다리 ----------
// 한강 다리: 물 위로 BRIDGE_H만큼 떠 있고, 양 끝은 비탈 → 수상택시가 다리 밑으로 지나감
// 벽돌 돌다리: 아스팔트 4차선 + 양옆 돌판 인도 + 벽돌 난간 + 크림색 갓돌 + 벽돌 교각 (폭 6칸, 모양은 하나로)
// 작은 다리: 나무 판자 다리 (궁궐 근처는 빨간 난간 다리)
export const BRIDGE_H = 1.7, BRIDGE_RAMP = 3;
const STONE = '#f1dcbc', STONE_DK = '#e2c6a0', BRICK = '#d9946a', BRICK_DK = '#c47f57';
const WOOD = '#c99464', WOOD_DK = '#a87448', RED = '#d8423a', RED_DK = '#a8302c';
const ASPHALT = '#6f737c', LANE_YELLOW = '#f2c14e', LANE_WHITE = '#f6f3ec'; // 땅 위 차도(roadSurface.js)와 같은 색
// 빨간 다리를 놓을 궁궐·성문 근처 (중심 x, z, 반경)
const RED_NEAR = [[0.5, -15, 12], [21, -5.5, 6], [-2.5, 6, 6]].map(([x, z, r]) => [W(x), warpZ(W(x), W(z)), W(r)]); // 한강 남쪽이면 warpZ // 넓히기 전 좌표 → W()
export function buildBridges(world, map) {
  const big = new Merger({ round: false }), deco = new Merger(), small = new Merger({ round: false });
  const isB = (tx, tz, kind) => tx >= 0 && tz >= 0 && tx < NX && tz < NZ && map.tile[tz * NX + tx] === T.BRIDGE && map.bkind[tz * NX + tx] === kind;
  // 칸마다 다리 구간(시작·끝 z): 세로줄마다 이어진 다리 칸을 찾고,
  //  같은 다리(bridgeInfo 의 x 범위)에 속한 줄들은 겹치는 구간을 하나로 묶어 모든 줄이 함께 겹치는 범위를 씀
  //  → 차도·인도 모든 줄이 같은 곡률·단차를 공유해서 한 다리로 보임 (강가가 들쭉날쭉해도)
  //  더 길게 뻗은 줄의 끝 칸은 높이 0 (땅과 같은 높이의 진입로) → 어느 줄로 올라가도 턱이 없음
  const span0 = new Float32Array(NX * NZ), span1 = new Float32Array(NX * NZ);
  const runsOf = (tx) => {
    const out = [];
    for (let tz = 0; tz < NZ; tz++) {
      if (!isB(tx, tz, 1) || isB(tx, tz - 1, 1)) continue;
      let e = tz; while (isB(tx, e + 1, 1)) e++;
      out.push([tz, e + 1]);
    }
    return out;
  };
  const setRun = (tx, a, b, s0, s1) => { for (let j = a; j < b; j++) { span0[j * NX + tx] = s0 - HZ; span1[j * NX + tx] = s1 - HZ; } };
  const grouped = new Set(), decks = [], onDeck = new Uint8Array(NX * NZ);
  for (const b of map.bridgeInfo || []) {
    const txL = Math.floor(b.x0 + HX), wN = Math.round(b.x1 - b.x0);
    const cols = [];
    for (let tx = txL; tx < txL + wN; tx++) if (tx >= 0 && tx < NX) { cols.push(tx); grouped.add(tx); }
    // 모든 줄의 구간을 시작 순으로 놓고 겹치는 것끼리 묶음
    const runs = cols.flatMap((tx) => runsOf(tx).map(([a, e]) => ({ tx, a, e }))).sort((p, q) => p.a - q.a);
    let group = [], reach = -1;
    const flush = () => {
      const lo = Math.max(...group.map((r) => r.a)), hi = Math.min(...group.map((r) => r.e));
      for (const r of group) { setRun(r.tx, r.a, r.e, lo, hi); for (let j = Math.max(r.a, lo); j < Math.min(r.e, hi); j++) onDeck[j * NX + r.tx] = 1; }
      if (hi > lo) decks.push({ x0: txL - HX, x1: txL + wN - HX, z0: lo - HZ, z1: hi - HZ });
      group = [];
    };
    for (const r of runs) {
      if (group.length && r.a >= reach) flush();
      group.push(r); reach = group.length === 1 ? r.e : Math.max(reach, r.e);
    }
    if (group.length) flush();
  }
  for (let tx = 0; tx < NX; tx++) if (!grouped.has(tx)) for (const [a, e] of runsOf(tx)) setRun(tx, a, e, a, e);
  const hAt = (k, z) => BRIDGE_H * THREE.MathUtils.smoothstep(Math.min(z - span0[k], span1[k] - z), 0, Math.min(BRIDGE_RAMP, (span1[k] - span0[k]) * 0.2));
  world.groundY = (x, z) => {
    const tx = Math.floor(x + HX), tz = Math.floor(z + HZ);
    return isB(tx, tz, 1) ? hAt(tz * NX + tx, z) : 0;
  };
  world.bridgePiers = [];
  // 교각: 다리마다 한 번, 가운데 칸(tx)의 길이로 줄 위치를 정하고 다리 폭(xL ~ xL+wN) 양 끝에 기둥
  //  (바깥 칸은 끝이 들쭉날쭉해서 칸마다 세우면 줄이 늘어 수상택시가 못 지나감)
  const pierSpan = (tx, s, xL, wN) => {
    let e = s; while (isB(tx, e + 1, 1)) e++;
    let o0 = -1, o1 = -1;
    for (let j = s; j <= e; j++) if (map.hanOrig ? map.hanOrig[j * NX + tx] : 1) { if (o0 < 0) o0 = j; o1 = j; }
    if (o0 < 0) return;
    const oldLen = o1 - o0 + 1, off = o0, ramp = Math.min(BRIDGE_RAMP, oldLen * 0.2);
    let n = 0;
    for (let j = 0; j < oldLen; j++) if ((off + j) % 3 === 0 && BRIDGE_H * THREE.MathUtils.smoothstep(Math.min(j + 0.5, oldLen - j - 0.5), 0, ramp) > 0.5) n++;
    if (!n) return;
    let a = -1, b = -1;
    for (let j = s; j <= e; j++) if (hAt(s * NX + tx + (j - s) * NX, j + 0.5 - HZ) > 0.5) { if (a < 0) a = j; b = j + 1; }
    if (a < 0) return;
    for (let i = 0; i < n; i++) {
      const z = a - HZ + ((i + 0.5) * (b - a)) / n, h = hAt(Math.floor(z + HZ) * NX + tx, z);
      const top = h - 0.28, bot = -1.2;
      // 기둥은 다리 양 끝에 (수상택시는 기둥 줄 사이로 지나감)
      for (const px of [xL + 0.05, xL + wN - 1 - 0.05]) {
        deco.cyl(0.32, 0.36, top - bot, BRICK, px, (top + bot) / 2, z, 12);
        deco.cyl(0.4, 0.4, 0.12, STONE, px, top - 0.02, z, 12); // 교각 머리 돌
      }
      world.bridgePiers.push({ x0: xL - 0.45, x1: xL + wN - 0.55, z0: z - 0.36, z1: z + 0.36 });
    }
  };
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const k = tz * NX + tx;
    if (map.tile[k] !== T.BRIDGE) continue;
    const x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (map.bkind[k] === 1 && !onDeck[k]) {
      // 다리 곡면보다 길게 뻗은 끝 칸: 땅 높이의 평평한 돌판 진입로
      for (let q = 0; q < 4; q++) big.box(0.985, 0.3, 0.235, (tx + tz + q) % 3 ? STONE : STONE_DK, x, -0.13, tz - HZ + (q + 0.5) / 4);
    } else if (map.bkind[k] === 1) {
      continue; // 곡면 구간은 아래에서 다리 하나로 그림
    } else if (map.roadClass?.[k]) {
      // 차도용 작은 다리 (지천을 건너는 차도): 한강 다리와 같은 톤 — 상판 위는 땅 위 차도 겉면이 그대로 이어지고(world.js 가 안 막음),
      //  그 밑에 벽돌 옆면 상판 · 물 쪽 가장자리에 벽돌 난간 + 크림색 갓돌 (판자·나무 난간은 보행 다리만)
      const water = (dx, dz) => { const nx = tx + dx, nz = tz + dz; return nx >= 0 && nz >= 0 && nx < NX && nz < NZ && map.tile[nz * NX + nx] === T.WATER; };
      small.box(1, 0.32, 1, BRICK_DK, x, -0.175, z);
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (!water(dx, dz)) continue;
        const ex = x + dx * 0.43, ez = z + dz * 0.43, along = dz !== 0;
        small.box(along ? 1 : 0.16, 0.4, along ? 0.16 : 1, (tx + tz) % 2 ? BRICK : BRICK_DK, ex, 0.2, ez);
        small.box(along ? 1.02 : 0.22, 0.08, along ? 0.22 : 1.02, STONE, ex, 0.44, ez);
      }
    } else {
      // 작은 다리: 건너는 방향(물이 없는 쪽)에 수직으로 판자를 깔고, 물 쪽 가장자리에 난간
      const water = (dx, dz) => { const nx = tx + dx, nz = tz + dz; return nx >= 0 && nz >= 0 && nx < NX && nz < NZ && map.tile[nz * NX + nx] === T.WATER; };
      const acrossX = water(-1, 0) || water(1, 0); // 물이 양옆(x)에 있으면 z 방향으로 건너감 → 판자는 x 로 길게
      const red = RED_NEAR.some(([cx, cz, rr]) => Math.hypot(x - cx, z - cz) < rr);
      for (let i = 0; i < 4; i++) {
        const o = -0.375 + i * 0.25, c = red ? (i % 2 ? RED : '#e24c42') : (i + tx + tz) % 3 ? WOOD : '#d6a273';
        if (acrossX) small.box(1, 0.16, 0.235, c, x, -0.02, z + o); else small.box(0.235, 0.16, 1, c, x + o, -0.02, z);
      }
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (!water(dx, dz)) continue;
        const ex = x + dx * 0.45, ez = z + dz * 0.45, along = dz !== 0; // 난간이 x 방향으로 놓이면 along
        if (red) {
          // 빨간 난간: 기둥 + 위·아래 두 줄 가로대 + 기둥 머리
          small.box(along ? 1 : 0.07, 0.07, along ? 0.07 : 1, RED, ex, 0.62, ez);
          small.box(along ? 1 : 0.06, 0.05, along ? 0.06 : 1, RED, ex, 0.34, ez);
          for (const t of [-0.5, 0]) {
            const px = along ? x + t + 0.25 : ex, pz = along ? ez : z + t + 0.25;
            small.box(0.09, 0.62, 0.09, RED_DK, px, 0.31, pz);
          }
        } else {
          // 나무 난간: 낮은 통나무 테두리 + 칸 끝에 둥근 말뚝
          small.box(along ? 1 : 0.13, 0.15, along ? 0.13 : 1, WOOD_DK, ex, 0.13, ez);
          small.cyl(0.08, 0.08, 0.42, WOOD, along ? x - 0.42 : ex, 0.15, along ? ez : z - 0.42, 8);
        }
      }
    }
  }
  for (const b of map.bridgeInfo || []) {
    const txL = Math.floor(b.x0 + HX), wN = Math.round(b.x1 - b.x0), tx = txL + (wN >> 1) - 1; // 예전 2칸 다리의 왼쪽 칸
    let s = Math.floor(b.z0 + HZ); while (s < NZ && !isB(tx, s, 1)) s++;
    while (isB(tx, s - 1, 1)) s--;
    if (isB(tx, s, 1)) pierSpan(tx, s, txL + 0.5 - HX, wN);
  }
  // 한강 다리 곡면: 다리마다 단면(상판 돌판 · 옆면 벽돌 · 바닥 · 양쪽 벽돌 난간 + 갓돌)을 z 를 따라 쓸어 한 덩어리로
  //  높이는 걷는 높이(groundY)와 같은 식 → 모든 줄이 같은 곡률·단차
  const pos = [], col = [], c0 = new THREE.Color(), c1 = new THREE.Color();
  const tri = (a, b, cc, color) => { for (const v of [a, b, cc]) { pos.push(v[0], v[1], v[2]); col.push(color.r, color.g, color.b); } };
  const quad = (a, b, cc, d, color) => { tri(a, b, cc, color); tri(a, cc, d, color); tri(a, cc, b, color); tri(a, d, cc, color); }; // 양면
  for (const d of decks) {
    const H = (z) => BRIDGE_H * THREE.MathUtils.smoothstep(Math.min(z - d.z0, d.z1 - z), 0, Math.min(BRIDGE_RAMP, (d.z1 - d.z0) * 0.2));
    const N = Math.round((d.z1 - d.z0) * 4), xs = [];
    for (let x = d.x0; x <= d.x1 + 1e-6; x += 0.5) xs.push(x);
    const pl = d.x0 + 0.16, pr = d.x1 - 0.16; // 난간 가운데
    for (let i = 0; i < N; i++) {
      const za = d.z0 + i / 4, zb = za + 0.25, ha = H(za), hb = H(zb);
      // 상판: 양옆 1칸은 돌판 인도 (가로 0.5 · 세로 0.25, 줄마다 반 칸 엇갈린 색), 가운데는 땅의 차도와 같은 아스팔트
      for (let j = 0; j < xs.length - 1; j++) {
        const walk = xs[j] < d.x0 + 1 - 1e-6 || xs[j + 1] > d.x1 - 1 + 1e-6;
        soft(walk ? ((i + j + (i % 2 ? 1 : 0)) % 3 ? STONE : STONE_DK) : ASPHALT, c0);
        quad([xs[j], ha, za], [xs[j + 1], ha, za], [xs[j + 1], hb, zb], [xs[j], hb, zb], c0);
      }
      soft(BRICK_DK, c1);
      for (const x of [d.x0, d.x1]) quad([x, ha, za], [x, ha - 0.34, za], [x, hb - 0.34, zb], [x, hb, zb], c1);       // 옆면
      soft('#b88a63', c1); quad([d.x0, ha - 0.34, za], [d.x1, ha - 0.34, za], [d.x1, hb - 0.34, zb], [d.x0, hb - 0.34, zb], c1); // 바닥
      // 난간: 벽돌 벽 (반 칸마다 색을 번갈아 벽돌 줄) + 크림색 갓돌
      soft(i % 2 ? BRICK : BRICK_DK, c0); soft(STONE, c1);
      for (const pc of [pl, pr]) {
        for (const [x0, x1] of [[pc - 0.1, pc - 0.1], [pc + 0.1, pc + 0.1]]) quad([x0, ha, za], [x1, ha + 0.42, za], [x1, hb + 0.42, zb], [x0, hb, zb], c0);
        quad([pc - 0.14, ha + 0.42, za], [pc + 0.14, ha + 0.42, za], [pc + 0.14, hb + 0.42, zb], [pc - 0.14, hb + 0.42, zb], c1);
        quad([pc - 0.14, ha + 0.5, za], [pc + 0.14, ha + 0.5, za], [pc + 0.14, hb + 0.5, zb], [pc - 0.14, hb + 0.5, zb], c1);
        for (const x of [pc - 0.14, pc + 0.14]) quad([x, ha + 0.42, za], [x, ha + 0.5, za], [x, hb + 0.5, zb], [x, hb + 0.42, zb], c1);
      }
    }
    // 차선: 땅 위 차도(roadSurface.js)와 같은 자리·굵기 · 노란 겹실선 + 흰 점선 (점선 위치는 세계 z 로 재서 땅 위 점선과 이어짐)
    //  선 띠는 0.25칸 마디로 상판 곡면을 따라가고, 점선 끝은 정확한 자리에서 자름 · 상판 위로 살짝 띄움
    if (d.x1 - d.x0 >= 6) {
      const cx = (d.x0 + d.x1) / 2, up = 0.012;
      const strip = (x0, x1, z0, z1, c) => {
        soft(c, c1);
        for (let z = z0; z < z1 - 1e-6;) { const zn = Math.min(z1, Math.floor(z * 4 + 1e-6) / 4 + 0.25), a = H(z) + up, b = H(zn) + up; quad([x0, a, z], [x1, a, z], [x1, b, zn], [x0, b, zn], c1); z = zn; }
      };
      for (const s of [-1, 1]) strip(cx + s * YELLOW[0], cx + s * YELLOW[1], d.z0, d.z1, LANE_YELLOW);
      const P = DASH + GAP;
      for (let z0 = Math.floor(d.z0 / P) * P; z0 < d.z1; z0 += P) {
        const a = Math.max(d.z0, z0), b = Math.min(d.z1, z0 + DASH);
        if (b > a) for (const s of [-1, 1]) strip(cx + s * LANE_OFFSET - LINE_HW, cx + s * LANE_OFFSET + LINE_HW, a, b, LANE_WHITE);
      }
    }
    // 4칸마다 네모난 벽돌 기둥 머리 + 가로등 (난간 위)
    for (let z = Math.ceil(d.z0 + HZ) - HZ + 0.5; z < d.z1; z += 1) {
      if ((Math.floor(z + HZ)) % 4 || H(z) < 0.3) continue;
      const h = H(z);
      for (const pc of [pl, pr]) {
        deco.box(0.3, 0.62, 0.3, BRICK, pc, h + 0.31, z);
        deco.box(0.36, 0.1, 0.36, STONE, pc, h + 0.66, z);
        deco.sphere(0.12, '#ffe7a8', pc, h + 0.82, z); world.glowSpots?.push([pc, h + 0.82, z, 1.8, '#ffb867', [pc, z]]);
      }
    }
  }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    world.scene.add(new THREE.Mesh(g, vcMat()));
  }
  for (const M of [big, deco, small]) if (!M.empty) world.scene.add(M.build());
  void rng;
}
