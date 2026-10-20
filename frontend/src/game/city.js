import * as THREE from 'three';
import { T, NX, NZ, HX, HZ } from './seoulMap.js';
import { U, toonMat, soft, rbox, stylize, blobShadow } from './toon.js';
import { rng } from './rng.js';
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

// ---------- 나무 (원래 서울섬 동글동글 나무, 인스턴싱) ----------
//  round: 초록 뭉게 나무 · maple: 벚꽃 나무 · ginkgo: 노란 은행나무 · pine: 고깔 소나무
const TREE_COLS = {
  round: ['#38a852', '#2c9346', '#6acb80'], maple: ['#ff7ea2', '#ff638e', '#ffb6ca'], ginkgo: ['#ffbd1a', '#f0a000', '#ffd650'],
};
// 나무는 인덱스 지오메트리를 그대로 합침 (정점 수 아낌)
//  잎 덩어리: 가운데 큰 공 + 아래 고리 5개 + 위 고리 3개 + 꼭대기 → 몽글몽글한 구름 모양
//  정점색은 아래가 어둡고 위가 밝게 (둥근 덩어리가 입체로 보이게)
const treeCache = {};
function treeGeometry(kind) {
  if (treeCache[kind]) return treeCache[kind];
  const parts = [];
  const part = (g, color, x, y, z, sx, sy = sx, sz = sx) => {
    g = g.clone(); g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)));
    const c = soft(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  };
  part(new THREE.CylinderGeometry(0.17, 0.26, 1, 8, 1), '#9a6a45', 0, 0.75, 0, 1, 1.5, 1);
  let lo = 1.3, hi = 3.4;
  if (kind === 'pine') {
    const c = ['#2a8748', '#35a058', '#4fb86c'], cg = new THREE.ConeGeometry(1, 1, 12, 1);
    [[1.3, 1.5, 1.7], [1.0, 1.3, 2.5], [0.7, 1.1, 3.2]].forEach(([r, h, y], i) => part(cg, c[i], 0, y, 0, r, h, r));
    lo = 1.0; hi = 3.8;
  } else {
    const [a, b, top] = TREE_COLS[kind] || TREE_COLS.round, sg = new THREE.SphereGeometry(1, 16, 12);
    part(sg, a, 0, 2.2, 0, 1.08, 0.98, 1.08);                       // 가운데
    for (let i = 0; i < 5; i++) {                                    // 아래 고리
      const t = (i / 5) * Math.PI * 2 + 0.3, rr = 0.8 + (i % 2) * 0.08;
      part(sg, i % 2 ? b : a, Math.cos(t) * rr, 1.82 + (i % 3) * 0.06, Math.sin(t) * rr, 0.66 + (i % 2) * 0.06);
    }
    for (let i = 0; i < 3; i++) {                                    // 위 고리
      const t = (i / 3) * Math.PI * 2 + 1.1;
      part(sg, i === 0 ? top : a, Math.cos(t) * 0.48, 2.72, Math.sin(t) * 0.48, 0.6);
    }
    part(sg, top, 0.08, 3.08, -0.04, 0.46);                          // 꼭대기
  }
  const g = mergeGeometries(parts), pos = g.attributes.position, col = g.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 1.0 && kind !== 'pine') continue; // 줄기는 그대로
    const k = 0.76 + 0.34 * THREE.MathUtils.smoothstep(y, lo, hi);
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  return (treeCache[kind] = g);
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
// 서울섬 다리처럼 하얀 상판 + 알록달록 난간 + 나무 기둥 (폭 4칸: 차도 2칸 + 양옆 인도, 모양은 하나로)
export const BRIDGE_H = 1.7, BRIDGE_RAMP = 3;
// 원래 서울섬 다리 색: 마포 민트 · 한강 분홍 · 반포 연보라 (+ 새 다리들)
const RAIL = { 양화대교: '#ffd166', 마포대교: '#7fcb98', 한강대교: '#ff8fa3', 반포대교: '#c3a6ff', 성수대교: '#7bc8f6', 잠실대교: '#ff9f43' };
export function buildBridges(world, map) {
  const big = new Merger({ round: false }), deco = new Merger(), small = new Merger({ round: false });
  const isB = (tx, tz, kind) => tx >= 0 && tz >= 0 && tx < NX && tz < NZ && map.tile[tz * NX + tx] === T.BRIDGE && map.bkind[tz * NX + tx] === kind;
  const span0 = new Float32Array(NX * NZ), span1 = new Float32Array(NX * NZ);
  for (let tx = 0; tx < NX; tx++) for (let tz = 0; tz < NZ; tz++) {
    if (!isB(tx, tz, 1) || isB(tx, tz - 1, 1)) continue;
    let e = tz; while (isB(tx, e + 1, 1)) e++;
    for (let j = tz; j <= e; j++) { span0[j * NX + tx] = tz - HZ; span1[j * NX + tx] = e + 1 - HZ; }
  }
  const hAt = (k, z) => BRIDGE_H * THREE.MathUtils.smoothstep(Math.min(z - span0[k], span1[k] - z), 0, Math.min(BRIDGE_RAMP, (span1[k] - span0[k]) * 0.2));
  world.groundY = (x, z) => {
    const tx = Math.floor(x + HX), tz = Math.floor(z + HZ);
    return isB(tx, tz, 1) ? hAt(tz * NX + tx, z) : 0;
  };
  world.bridgePiers = [];
  // 다리마다 난간 색
  const railOf = (x) => {
    let name = '', bd = 1e9;
    (map.bridgeInfo || []).forEach((b) => { const d = Math.abs((b.x0 + b.x1) / 2 - x); if (d < bd) { bd = d; name = b.name; } });
    return RAIL[name] || '#ffd166';
  };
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
      for (const px of [xL + 0.05, xL + wN - 1 - 0.05]) deco.cyl(0.32, 0.36, top - bot, '#c99468', px, (top + bot) / 2, z, 12);
      world.bridgePiers.push({ x0: xL - 0.45, x1: xL + wN - 0.55, z0: z - 0.36, z1: z + 0.36 });
    }
  };
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const k = tz * NX + tx;
    if (map.tile[k] !== T.BRIDGE) continue;
    const x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (map.bkind[k] === 1) {
      for (let q = 0; q < 4; q++) {
        const zq = tz - HZ + (q + 0.5) / 4, h = hAt(k, zq);
        big.box(1.02, 0.3, 0.27, '#fff8ec', x, h - 0.13, zq);
      }
      const h = hAt(k, z), rc = railOf(x);
      for (const [nx, sx] of [[tx - 1, -1], [tx + 1, 1]]) {
        if (isB(nx, tz, 1)) continue;
        for (let q = 0; q < 2; q++) { const zq = tz - HZ + 0.25 + q * 0.5; big.box(0.16, 0.14, 0.52, rc, x + sx * 0.44, hAt(k, zq) + 0.62, zq); }
        if (tz % 2 === 0) deco.box(0.18, 0.62, 0.18, '#c99468', x + sx * 0.44, h + 0.31, z);
        if (tz % 4 === 0) { deco.sphere(0.14, '#ffe7a8', x + sx * 0.44, h + 0.75, z); world.glowSpots?.push([x + sx * 0.44, h + 0.75, z, 1.8, '#ffb867']); }
      }
    } else {
      small.box(1, 0.16, 1, '#e9b98f', x, -0.02, z);
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = tx + dx, nz = tz + dz;
        if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
        if (map.tile[nz * NX + nx] === T.WATER) small.box(dx ? 0.1 : 1, 0.3, dz ? 0.1 : 1, '#c99468', x + dx * 0.45, 0.2, z + dz * 0.45);
      }
    }
  }
  for (const b of map.bridgeInfo || []) {
    const txL = Math.floor(b.x0 + HX), wN = Math.round(b.x1 - b.x0), tx = txL + (wN >> 1) - 1; // 예전 2칸 다리의 왼쪽 칸
    let s = Math.floor(b.z0 + HZ); while (s < NZ && !isB(tx, s, 1)) s++;
    while (isB(tx, s - 1, 1)) s--;
    if (isB(tx, s, 1)) pierSpan(tx, s, txL + 0.5 - HX, wN);
  }
  for (const M of [big, deco, small]) if (!M.empty) world.scene.add(M.build());
  void rng;
}
