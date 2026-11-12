import * as THREE from 'three';
import { T, NX, NZ, HX, HZ, W } from './seoulMap.js';
import { warpZ, WK } from './mapConst.js';
import { U, toonMat, soft, rbox, stylize, blobShadow } from './toon.js';
import { rng } from './rng.js';
import { LANE_OFFSET, LINE_HW, YELLOW, DASH, GAP } from './roadNetwork.js';
import { footBridges, FOOT_EXT } from './footBridges.js';
import { DECK_PAD, RAIL_OUT } from './roadBridges.js';
import { bridgeDeckSpans, bridgePierRows, pierColumns, deckHeight, deckPoint, viaductLevels, PIER_R, PIER_COL_R } from './bridgePiers.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldCellBounds } from './worldCells.js';

// 동글서울엔 쓸모없는 빌딩·주택을 채우지 않아요. 여기엔 합친 지오메트리 도우미·나무·다리만 있어요.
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
// 땅에 깐 얇고 넓은 판 (Merger.box 가 윗면을 잘게 나눔): 두께 FLAT_H 이하 · 한 변이 FLAT_SPLIT 칸 넘음 · 밑면이 땅에서 FLAT_GROUND 안
export const FLAT_H = 0.2, FLAT_SPLIT = 1, FLAT_GROUND = 0.3;
const niCache = new WeakMap();
const EMPTY = new Float32Array(0), EMPTY_I = new Uint32Array(0);
// Float32Array 를 그대로 읽어도 되는 속성 (섞이지 않음 · 정규화 안 됨 · 칸 수 맞음)
const plainAttr = (a, k) => a && !a.isInterleavedBufferAttribute && !a.normalized && a.itemSize === k && a.array instanceof Float32Array;
const nonIndexed = (g) => { if (!g.index) return g; let n = niCache.get(g); if (!n) { n = g.toNonIndexed(); niCache.set(g, n); } return n; };
// 펼친(non-indexed) 도형 + 원래 인덱스 도형을 짝으로 (인덱스 Merger 는 짝을 써서 정점을 공유 · 값은 펼친 것과 같음)
export const withIndexedTwin = (g) => { const flat = g.toNonIndexed(); flat.userData.indexedTwin = g; return flat; };
// 인덱스 Merger: 섬을 짓는 동안(World 생성자)만 켬 → 같은 정점을 한 번만 계산 · 저장 (섬 정점의 2/3 가 중복이었음)
//  건물 안 · 미니게임 · 그 밖의 Merger 는 그대로 펼친 지오메트리 (mergeGeometries 는 인덱스 있는 것 · 없는 것을 섞어 합치지 못함)
let indexDefault = false;
export function setMergerIndexing(on) { const was = indexDefault; indexDefault = !!on; return was; }
export class Merger {
  // round: 상자 모서리를 둥글게 (동글서울 그림체). 아주 많은 작은 조각(다리 상판)은 false
  // 정점은 처음부터 Float32Array 에 씀 (예전 JS 배열 push → 마지막에 Float32Array 로 복사: 섬 짓기의 1/3)
  //  계산 순서는 three 의 applyMatrix4 · applyMatrix3 · normalize 와 같아서 결과 정점이 비트 단위로 같음
  //  indexed: 같은 정점을 공유하는 인덱스 지오메트리로 (기본은 setMergerIndexing 으로 켠 동안만) · 펼치면 예전과 비트 단위로 같음
  constructor({ round = true, indexed = indexDefault } = {}) {
    this.n = 0; this.cap = 0; this.P = this.N = this.UV = this.C = this.L = EMPTY; this.anyLit = false; this.round = round; this.litNow = 0;
    this.indexed = indexed; this.I = EMPTY_I; this.ni = 0; this.flatN = 0; // flatN: 펼쳤을 때 정점 수 (창문 불빛 난수가 씀 · 인덱스여도 같은 값)
  }
  get pos() { return this.P.subarray(0, this.n * 3); }
  get lit() { return this.L.subarray(0, this.n); }
  grow(need) {
    if (need <= this.cap) return;
    const cap = Math.max(need, this.cap * 2, 1024), more = (a, k) => { const b = new Float32Array(cap * k); b.set(a.subarray(0, this.n * k)); return b; };
    this.P = more(this.P, 3); this.N = more(this.N, 3); this.UV = more(this.UV, 2); this.C = more(this.C, 3); this.L = more(this.L, 1); this.cap = cap;
  }
  growIndex(need) {
    if (need <= this.I.length) return;
    const b = new Uint32Array(Math.max(need, this.I.length * 2, 1024)); b.set(this.I.subarray(0, this.ni)); this.I = b;
  }
  add(geom, color, matrix) {
    if (this.indexed) {
      // 인덱스 도형(또는 펼친 도형의 짝)이면 그 정점만 계산하고 인덱스를 이어 붙임 · 아니면 펼친 그대로 + 차례 인덱스
      const src = geom.index ? geom : geom.userData.indexedTwin;
      if (src && src.index) {
        const sp = src.attributes.position, sn = src.attributes.normal, su = src.attributes.uv;
        if (plainAttr(sp, 3) && plainAttr(sn, 3) && (!su || plainAttr(su, 2))) {
          const base = this.n, idx = src.index.array, m = idx.length;
          this.writeVerts(sp, sn, su, color, matrix);
          this.growIndex(this.ni + m);
          const I = this.I; let o = this.ni;
          for (let i = 0; i < m; i++) I[o++] = idx[i] + base;
          this.ni = o; this.flatN += m;
          return this;
        }
      }
      const g = nonIndexed(geom), base = this.n, count = g.attributes.position.count;
      this.addFlat(g, color, matrix);
      this.growIndex(this.ni + count);
      for (let i = 0; i < count; i++) this.I[this.ni++] = base + i;
      return this;
    }
    return this.addFlat(nonIndexed(geom), color, matrix);
  }
  addFlat(g, color, matrix) {
    const p = g.attributes.position, nm = g.attributes.normal, u = g.attributes.uv;
    if (!plainAttr(p, 3) || !plainAttr(nm, 3) || (u && !plainAttr(u, 2))) { this.flatN += p.count; return this.addSlow(p, nm, u, color, matrix); }
    this.flatN += p.count;
    return this.writeVerts(p, nm, u, color, matrix);
  }
  // 정점 count 개를 행렬로 옮겨 뒤에 씀 (Float32Array 속성만)
  writeVerts(p, nm, u, color, matrix) {
    const count = p.count;
    soft(color, _c);
    _n.getNormalMatrix(matrix);
    this.grow(this.n + count);
    const e = matrix.elements, ne = _n.elements, pa = p.array, na = nm.array, ua = u ? u.array : null;
    const P = this.P, N = this.N, UV = this.UV, C = this.C, L = this.L, r = _c.r, gg = _c.g, b = _c.b, lit = this.litNow;
    const affine = e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1;
    let o3 = this.n * 3, o2 = this.n * 2, o1 = this.n;
    for (let i = 0, i3 = 0; i < count; i++, i3 += 3) {
      let x = pa[i3], y = pa[i3 + 1], z = pa[i3 + 2];
      const w = affine ? 1 : 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      P[o3] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w; P[o3 + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w; P[o3 + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      x = na[i3]; y = na[i3 + 1]; z = na[i3 + 2];
      let nx = ne[0] * x + ne[3] * y + ne[6] * z, ny = ne[1] * x + ne[4] * y + ne[7] * z, nz = ne[2] * x + ne[5] * y + ne[8] * z;
      const k = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      N[o3] = nx * k; N[o3 + 1] = ny * k; N[o3 + 2] = nz * k;
      C[o3] = r; C[o3 + 1] = gg; C[o3 + 2] = b;
      if (ua) { UV[o2] = ua[i * 2]; UV[o2 + 1] = ua[i * 2 + 1]; } else { UV[o2] = 0; UV[o2 + 1] = 0; }
      L[o1] = lit;
      o3 += 3; o2 += 2; o1++;
    }
    this.n += count;
    if (lit) this.anyLit = true;
    return this;
  }
  // 다른 Merger 의 정점을 뒤에 이어 붙임 (메시 하나로)
  append(o) {
    if (this.indexed !== o.indexed) throw new Error('Merger.append: indexed 가 같아야 함');
    this.grow(this.n + o.n);
    const n = this.n, k = o.n;
    this.P.set(o.P.subarray(0, k * 3), n * 3); this.N.set(o.N.subarray(0, k * 3), n * 3); this.UV.set(o.UV.subarray(0, k * 2), n * 2);
    this.C.set(o.C.subarray(0, k * 3), n * 3); this.L.set(o.L.subarray(0, k), n);
    if (this.indexed) { this.growIndex(this.ni + o.ni); for (let i = 0; i < o.ni; i++) this.I[this.ni++] = o.I[i] + n; }
    this.n += k; this.flatN += o.flatN; this.anyLit ||= o.anyLit;
    return this;
  }
  // 섞인(interleaved) · 정규화된 속성 같은 드문 경우: three 로 하나씩 읽음
  addSlow(p, nm, u, color, matrix) {
    soft(color, _c);
    _n.getNormalMatrix(matrix);
    this.grow(this.n + p.count);
    for (let i = 0; i < p.count; i++) {
      const o3 = this.n * 3, o2 = this.n * 2;
      _v.fromBufferAttribute(p, i).applyMatrix4(matrix); this.P[o3] = _v.x; this.P[o3 + 1] = _v.y; this.P[o3 + 2] = _v.z;
      _v.fromBufferAttribute(nm, i).applyMatrix3(_n).normalize(); this.N[o3] = _v.x; this.N[o3 + 1] = _v.y; this.N[o3 + 2] = _v.z;
      this.UV[o2] = u ? u.getX(i) : 0; this.UV[o2 + 1] = u ? u.getY(i) : 0;
      this.C[o3] = _c.r; this.C[o3 + 1] = _c.g; this.C[o3 + 2] = _c.b;
      this.L[this.n++] = this.litNow;
    }
    if (this.litNow) this.anyLit = true;
    return this;
  }
  // 창문 유리: 밤에 불이 켜지고(정점 lit=1) 십자 창살 · 창턱이 붙음
  pane(w, h, d, color, x = 0, y = 0, z = 0, ry = 0) {
    this.glow(w, h, d, color, x, y, z, ry);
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
  // 밤에 불 켜지는 창 판 (창틀 없음 · 빌딩 유리 커튼월 창 줄): 정점 lit = 1 + 창마다 정한 난수 → 셰이더가 창 하나를 통째로 켜고 끔
  //  (예전엔 셰이더가 월드 좌표 격자 칸마다 켜짐을 정해서 칸 경계에 걸친 창이 중간에 잘려 보였음)
  glow(w, h, d, color, x = 0, y = 0, z = 0, ry = 0) {
    this.litNow = 1 + litSeed(x, y, z, this.flatN * 3);
    this.box(w, h, d, color, x, y, z, ry, 0, 0, true);
    this.litNow = 0;
    return this;
  }
  box(w, h, d, color, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, plain = false) {
    // 얇고 창문 크기인 하늘색 판은 창문으로 봄 (랜드마크마다 따로 고치지 않아도 창살·창턱·밤 불빛이 붙게)
    if (!plain && !rx && !rz && isWindowPane(w, h, d, color)) return this.pane(w, h, d, color, x, y, z, ry);
    _e.set(rx, ry, rz); _q.setFromEuler(_e);
    // 땅에 깐 얇고 넓은 판(광장 바닥 · 데크): 윗면을 1칸 격자로 잘게 나눔
    //  휘는 지평선(toon.js: 꼭짓점마다 y -= 깊이² · uCurve)은 꼭짓점 사이를 곧게 이어서, 모서리 넷뿐인 큰 판은 가운데가 처져
    //  1칸 격자로 휘는 땅 밑으로 들어감 → 시점을 낮추면 판 위로 땅이 비쳐 보였음 (처짐 ≈ uCurve · (판 깊이 / 2)²)
    if (!rx && !rz && Math.abs(h) <= FLAT_H && Math.max(Math.abs(w), Math.abs(d)) > FLAT_SPLIT && y - Math.abs(h) / 2 < FLAT_GROUND) {
      const sx = Math.max(1, Math.ceil(Math.abs(w) / FLAT_SPLIT)), sz = Math.max(1, Math.ceil(Math.abs(d) / FLAT_SPLIT)), key = `flat${sx}_${sz}`;
      geoCache[key] ||= withIndexedTwin(new THREE.BoxGeometry(1, 1, 1, sx, 1, sz));
      _m.compose(_v.set(x, y, z), _q, _s.set(w, h, d));
      return this.add(geoCache[key], color, _m);
    }
    if (this.round) {
      _m.compose(_v.set(x, y, z), _q, _s.set(1, 1, 1));
      return this.add(rbox(Math.abs(w), Math.abs(h), Math.abs(d)), color, _m);
    }
    geoCache.box ||= withIndexedTwin(new THREE.BoxGeometry(1, 1, 1));
    _m.compose(_v.set(x, y, z), _q, _s.set(w, h, d));
    return this.add(geoCache.box, color, _m);
  }
  cyl(rt, rb, h, color, x = 0, y = 0, z = 0, seg = 8, sx = 1, sz = 1) {
    const sg = seg >= 6 ? Math.max(seg, 18) : seg; // 둥근 기둥은 매끈하게
    const key = `c${rt}_${rb}_${sg}`;
    geoCache[key] ||= withIndexedTwin(new THREE.CylinderGeometry(rt, rb, 1, sg));
    _m.compose(_v.set(x, y, z), _q.identity(), _s.set(sx, h, sz));
    return this.add(geoCache[key], color, _m);
  }
  geom(g, color, x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
    _e.set(rx, ry, rz); _q.setFromEuler(_e);
    _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
    return this.add(g, color, _m);
  }
  sphere(r, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
    // 작은 공(화분 꽃 · 장식 구슬)은 성기게: 삼각형 352 → 140
    const small = r * Math.max(sx, sy, sz) < 0.15, key = small ? 'sphS' : 'sph';
    geoCache[key] ||= withIndexedTwin(small ? new THREE.SphereGeometry(1, 10, 8) : new THREE.SphereGeometry(1, 16, 12));
    _m.compose(_v.set(x, y, z), _q.identity(), _s.set(r * sx, r * sy, r * sz));
    return this.add(geoCache[key], color, _m);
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
    const n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.P.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.N.slice(0, n * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.UV.slice(0, n * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.C.slice(0, n * 3), 3));
    if (this.anyLit) g.setAttribute('lit', new THREE.BufferAttribute(this.L.slice(0, n), 1));
    if (this.indexed) g.setIndex(new THREE.BufferAttribute(n <= 65536 ? Uint16Array.from(this.I.subarray(0, this.ni)) : this.I.slice(0, this.ni), 1));
    g.computeBoundingSphere();
    return g;
  }
  build(material) { return new THREE.Mesh(this.geometry(), material || vcMat()); }
  get empty() { return this.n === 0; }
}
// 창 하나의 켜짐 난수 0 ~ 0.999 (자리 + 지금까지 쌓인 정점 수 → 같은 모양 건물이 여러 채여도 다르게 · 매번 같은 결과)
const litSeed = (x, y, z, n) => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + n * 0.1731) * 43758.5453; return Math.min(0.999, v - Math.floor(v)); };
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
//  밤엔 모든 창이 켜짐 · 창마다 전등 색(따뜻한 전등 / 흰 형광등)은 Merger.glow 가 창 하나에 정한 정점 lit 난수로 (창이 중간에 잘리지 않게)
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
          float h = fract(vLit); // 창마다 정한 난수 (Merger.glow) — 창 하나가 통째로 같은 색
          vec3 lampC = mix(vec3(1.0, 0.83, 0.52), vec3(0.93, 0.96, 1.0), step(0.78, h)); // 밤엔 모든 창이 켜짐 · 대부분 따뜻한 전등 · 가끔 흰 형광등
          gl_FragColor.rgb = mix(gl_FragColor.rgb, lampC, uLampOn);
        }
        #include <fog_fragment>`);
  };
  VC.customProgramCacheKey = () => 'seoulisland-vc';
  return VC;
}
// 같은 정점색 재질을 일반 메시 · 인스턴싱 · 인스턴싱+색이 같이 쓰면, three 가 그 사이를 오갈 때마다 셰이더 프로그램을 다시 고름
//  (WebGLRenderer setProgram → getProgram · getParameters: 섬 프레임 CPU 의 큰 몫) → 인스턴싱은 종류마다 따로 쓰는 복사본으로
const vcInst = {};
export function vcMatFor(o) {
  if (!VC || o.material !== VC || !o.isInstancedMesh) return o.material;
  const key = o.instanceColor ? 'color' : 'plain';
  if (!vcInst[key]) {
    const m = VC.clone();
    m.onBeforeCompile = VC.onBeforeCompile; m.customProgramCacheKey = VC.customProgramCacheKey; // clone 은 이 둘을 안 옮김
    vcInst[key] = m;
  }
  return vcInst[key];
}

// ---------- 나무 (잎이 겹겹이 쌓인 둥근 나무, 인스턴싱) ----------
//  round: 초록 잎 나무 · maple: 벚꽃 나무 · ginkgo: 노란 은행나무 · autumn: 주황 단풍나무 (둥근 나무 모양 · 남산 카페) · poplar: 위로 길쭉한 미루나무 (광나루 강가 줄나무) · pine: 길쭉한 잎 다발이 치마처럼 처진 층이 겹겹이 쌓인 침엽수 (동숲 삼나무 느낌)
//  잎 덩어리: 둥근 덩어리 몇 개(속은 짙은 색) 표면에 납작한 잎을 비늘처럼 겹쳐 붙임
//   잎 꼭지는 덩어리 속에 묻히고 끝은 아래로 처지며 살짝 들려서 위 잎이 아래 잎을 덮음
//   잎마다 색을 조금씩 다르게, 꼭지 쪽은 어둡고 끝은 밝게 → 한 장 한 장 보이는 잎
const TREE_COLS = {
  round: { core: '#2f7a3c', leaf: ['#3f9a4b', '#4aa856', '#56b660'], top: '#78c86e' },
  maple: { core: '#e48aa6', leaf: ['#ffb2c6', '#ffc4d3', '#f69ab5'], top: '#ffe0e8' },
  ginkgo: { core: '#d49616', leaf: ['#f3bd28', '#ffcd3c', '#e6a91b'], top: '#ffe07a' },
  poplar: { core: '#2c6b35', leaf: ['#3a8a44', '#45984d', '#52a657'], top: '#6dbb63' },
  autumn: { core: '#b8451f', leaf: ['#ec7a2c', '#f58f36', '#de6424'], top: '#ffb35c' },
};
const PALM = { leaf: ['#3f9a4a', '#48a552', '#3a9044'], leafDk: '#2a6e35', leafLt: '#7cc96a', rib: '#6f8f3a', bark: '#e8c48e', ring: '#d6a970', nut: '#8fbf4a', nutLt: '#a9cf5c' };
const PINE = { core: '#2c5634', leaf: ['#4e8a4b', '#5a9853', '#457f44'], edge: '#78ab63', top: '#6aa25c' };
const TRUNK = '#b0835a';
// 잎 모양 (꼭지 (0, 0) → 끝 (0, -1), 폭 ±0.5) · lod: 멀리서 보는 나무용으로 꼭짓점을 줄인 모양
const leafShape = (pts) => {
  const sh = new THREE.Shape(); sh.moveTo(0, 0);
  for (const [x, y] of pts) sh.lineTo(x, y);
  for (let i = pts.length - 2; i >= 0; i--) sh.lineTo(-pts[i][0], pts[i][1]);
  sh.lineTo(0, 0);
  return new THREE.ShapeGeometry(sh);
};
const LEAF = {
  leaf: (lod) => leafShape(lod ? [[0.46, -0.3], [0.3, -0.8], [0, -1]] : [[0.3, -0.06], [0.48, -0.3], [0.44, -0.6], [0.24, -0.86], [0, -1]]), // 끝이 뾰족한 둥근 잎
  blossom: (lod) => { // 다섯 꽃잎 벚꽃
    const sh = new THREE.Shape(), n = lod ? 15 : 30;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, rad = 0.36 + 0.14 * Math.cos(5 * a), x = Math.sin(a) * rad, y = -0.5 + Math.cos(a) * rad;
      if (i) sh.lineTo(x, y); else sh.moveTo(x, y);
    }
    return new THREE.ShapeGeometry(sh);
  },
  // 침엽수 잎 다발: 가늘고 긴 깃털 모양 · 끝이 둥글고 바깥(+z, 잎 면 쪽)으로 휘어 들림
  needle: (lod) => {
    const g = leafShape(lod ? [[0.42, -0.4], [0.3, -0.95], [0, -1.0]] : [[0.3, -0.12], [0.42, -0.4], [0.44, -0.72], [0.34, -0.92], [0.16, -1.0], [0, -1.0]]), pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, 0.36 * pos.getY(i) ** 2);
    g.computeVertexNormals();
    return g;
  },
};

// 정점색 조각을 모아 하나로 합치는 도우미 (나무 · 덤불)
function leafKit(seed, shapeKey, lod = false) {
  const parts = [], r = rng(seed), V = THREE.Vector3, leafGeo = LEAF[shapeKey](lod);
  const tint = (g, fn) => {
    if (g.attributes.uv) g.deleteAttribute('uv');
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) { fn(c, pos.getX(i), pos.getY(i), pos.getZ(i)); col.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  };
  const flat = (g, color, m) => { g = g.clone(); if (m) g.applyMatrix4(m); const c0 = soft(color); tint(g, (c) => c.copy(c0)); };
  // 잎 한 장: 꼭지를 p 에 두고 끝이 down 쪽, 면은 n 쪽을 봄. 꼭지 쪽은 어둡게, 끝은 밝게
  const leaf = (p, n, down, len, wid, base, k, dark = 0.8, light = 1.12) => {
    const y = down.clone().negate(), z = n.clone(), x = new V().crossVectors(y, z).normalize();
    const g = leafGeo.clone().applyMatrix4(new THREE.Matrix4().makeBasis(x.multiplyScalar(wid), y.multiplyScalar(len), z).setPosition(p));
    const c0 = soft(base).multiplyScalar(k), d = down.clone();
    tint(g, (c, gx, gy, gz) => { const v = Math.min(1, Math.max(0, ((gx - p.x) * d.x + (gy - p.y) * d.y + (gz - p.z) * d.z) / len)); c.copy(c0).multiplyScalar(dark + (light - dark) * v); });
  };
  // 둥근 덩어리(lobes: [x, y, z, rx, ry, rz]) 표면을 잎으로 덮음. 덩어리 속은 짙은 색 공, 다른 덩어리 속에 묻히는 잎은 뺌
  const crown = (lobes, pal, len, wid, lo, hi) => {
    const inside = (p, skip) => lobes.some((L, j) => j !== skip && ((p.x - L[0]) / L[3]) ** 2 + ((p.y - L[1]) / L[4]) ** 2 + ((p.z - L[2]) / L[5]) ** 2 < 0.92);
    const core = lod ? new THREE.SphereGeometry(1, 6, 4) : new THREE.SphereGeometry(1, 8, 6), gold = Math.PI * (3 - Math.sqrt(5)); // 속 공은 잎에 거의 가려져서 성기게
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

// 야자수 (강원 아일랜드 모래섬 · 동글동글 귀엽게 · 열매 없음): 밑이 통통하게 부푼 짧은 줄기 (둥근 마디가 쌓인 듯 · 위로 살짝 휨)
//  + 꼭대기 둥근 잎눈 + 사방으로 부드럽게 늘어진 넓은 잎 8장 (끝이 둥근 큰 잎 · 가장자리 홈은 얕게 · 잎줄기 쪽 짙고 끝 밝게)
function palmTree(K, lod) {
  const { r, V, flat } = K, H = 3.6, LEAN = 0.35, ball = new THREE.SphereGeometry(1, 10, 8);
  const at = (u) => new V(LEAN * u * u, H * u, 0);
  // 줄기: 밑이 통통하게 부푼 매끈한 한 덩어리 (선반 모양 + 위로 갈수록 휨) · 은은한 마디 띠 (밝고 어두운 줄 · 마디마다 살짝 볼록)
  const N = lod ? 5 : 8, prof = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24, ring = 1 + 0.06 * Math.max(0, Math.sin(u * N * Math.PI * 2 - 0.6));
    prof.push(new THREE.Vector2((0.2 + 0.2 * Math.pow(1 - u, 2.2)) * ring * (i === 0 ? 0.9 : 1), H * u));
  }
  prof.push(new THREE.Vector2(0, H));
  const trunk = new THREE.LatheGeometry(prof, lod ? 8 : 14), tp = trunk.attributes.position, bark = soft(PALM.bark), ringC = soft(PALM.ring);
  for (let i = 0; i < tp.count; i++) { const u = tp.getY(i) / H; tp.setX(i, tp.getX(i) + LEAN * u * u); }
  K.tint(trunk, (c, x, y) => { const u = y / H, band = 0.5 + 0.5 * Math.sin(u * N * Math.PI * 2 - 0.6); c.copy(bark).lerp(ringC, band * 0.55).multiplyScalar(0.92 + 0.1 * u); });
  const top = at(1);
  flat(ball, PALM.rib, new THREE.Matrix4().compose(top.clone().add(new V(0, 0.08, 0)), new THREE.Quaternion(), new V(0.3, 0.26, 0.3)));
  const FRONDS = lod ? 7 : 8, STEPS = lod ? 7 : 12;
  for (let f = 0; f < FRONDS; f++) {
    const az = (f / FRONDS) * Math.PI * 2 + (r() - 0.5) * 0.2, rise = 0.55 + (f % 2) * 0.15, L = 2.2 + r() * 0.25, Wd = 1.0 + r() * 0.1;
    const out = new V(Math.cos(az), 0, Math.sin(az)), side = new V(-Math.sin(az), 0, Math.cos(az));
    const rib = (s) => top.clone().addScaledVector(out, L * s).add(new V(0, L * (rise * s - 1.0 * s * s), 0));
    const pos = [], col = [], c = new THREE.Color(), dark = soft(PALM.leafDk), mid = soft(PALM.leaf[f % 3]), lite = soft(PALM.leafLt);
    const push = (p, k) => { pos.push(p.x, p.y, p.z); c.copy(dark).lerp(mid, Math.min(1, k * 1.5)).lerp(lite, Math.max(0, k * 1.5 - 0.9) * 0.9); col.push(c.r, c.g, c.b); };
    const w = (s) => Wd * Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, s * 1.02)))) * (0.9 + 0.1 * (1 - s)); // 끝이 둥근 큰 잎
    for (let k = 0; k < STEPS; k++) {
      const s0 = k / STEPS, s1 = (k + 1) / STEPS;
      for (const sg of [-1, 1]) {
        const p0 = rib(s0), p1 = rib(s1), droop = (ww) => new V(0, -0.22 * ww, 0);
        const e0 = rib(s0 + 0.3 / STEPS).addScaledVector(side, sg * w(s0)).add(droop(w(s0)));
        const e1 = rib(s1).addScaledVector(side, sg * w(s1) * 0.82).add(droop(w(s1) * 0.82)); // 얕은 홈
        const tri = sg > 0 ? [[p0, 0], [p1, 0], [e0, 1]] : [[p0, 0], [e0, 1], [p1, 0]];
        const tri2 = sg > 0 ? [[p1, 0], [e1, 0.9], [e0, 1]] : [[p1, 0], [e0, 1], [e1, 0.9]];
        for (const [pp, kk] of [...tri, ...tri2]) push(pp, kk);
      }
    }
    for (const flip of [false, true]) { // 앞뒤 두 장 (양면)
      const g = new THREE.BufferGeometry(), P = pos.slice(), C = col.slice();
      if (flip) for (let i = 0; i < P.length; i += 9) for (let j = 0; j < 3; j++) { [P[i + 3 + j], P[i + 6 + j]] = [P[i + 6 + j], P[i + 3 + j]]; [C[i + 3 + j], C[i + 6 + j]] = [C[i + 6 + j], C[i + 3 + j]]; }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setIndex([...Array(P.length / 3).keys()]); g.computeVertexNormals(); K.parts.push(g);
    }
  }
  return K.done();
}

// lod: 멀리 있는 나무 구역용 (world.update 가 거리로 바꿔 끼움) · 잎을 크고 적게, 줄기 · 고깔은 성기게, 뿌리 혹은 뺌
const TREE_LOD_LEAF = 1.7; // 먼 나무 잎 크기 배율 (잎 수는 이 제곱만큼 줄어듦)
const treeCache = {};
export function treeGeometry(kind, lod = false) {
  const key = lod ? `${kind}:lod` : kind;
  if (treeCache[key]) return treeCache[key];
  const K = leafKit(kind.length * 97 + 13, kind === 'maple' ? 'blossom' : kind === 'pine' ? 'needle' : 'leaf', lod);
  const { r, V, tint, flat, leaf } = K, ls = lod ? TREE_LOD_LEAF : 1;
  if (kind === 'palm') return (treeCache[key] = palmTree(K, lod));
  // 줄기: 아래가 넓게 퍼진 원기둥 + 바닥에 뿌리 혹 4개 (침엽수는 굵고 길게 · 잎 층 아래로 줄기가 드러남)
  const pine = kind === 'pine', tw = pine ? 1.35 : 1, trunkH = pine ? 2.6 : 1.75;
  const trunk = new THREE.LatheGeometry([[0, 0], [0.38, 0], [0.3, 0.08], [0.24, 0.26], [0.2, 0.6], [0.19, trunkH * 0.7], [0.21, trunkH * 0.92], [0, trunkH]].map(([x, y]) => new THREE.Vector2(x * tw, y)), lod ? 6 : 10);
  const tc = soft(TRUNK);
  tint(trunk, (c, x, y, z) => c.copy(tc).multiplyScalar(0.82 + 0.18 * Math.min(1, y / trunkH) + 0.06 * Math.sin(Math.atan2(z, x) * 3)));
  const root = new THREE.SphereGeometry(1, 6, 4);
  for (let i = 0; i < (lod ? 0 : 4); i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    flat(root, '#a07650', new THREE.Matrix4().compose(new V(Math.cos(a) * 0.26 * tw, 0.05, Math.sin(a) * 0.26 * tw), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, 0)), new V(0.2 * tw, 0.11 * tw, 0.12 * tw)));
  }
  if (pine) {
    // 침엽수 (동숲 삼나무): 줄기 위로 층 6개가 고깔처럼 쌓임 — 아래 층일수록 넓고, 위 층 치마 끝이 아래 층 윗부분을 덮음
    //  층마다 짙은 고깔 속 + 둘레에 가늘고 긴 잎 다발이 두 겹(안쪽은 짧고 어둡게) 거의 곧게 처지고 끝은 바깥으로 들림
    //  잎 끝이 층 아래 끝에 가지런히 모여 층마다 물결 테가 또렷함 · 꼭대기도 작은 층
    const pal = PINE, N = 7, yb0 = 1.4, top = 5.0, R0 = 1.42, S = (top - 0.45 - yb0) / N;
    const cone = new THREE.ConeGeometry(1, 1, lod ? 8 : 12, 1);
    for (let ti = 0; ti < N; ti++) {
      const u = ti / (N - 1), yb = yb0 + S * ti, R = R0 * (1 - u * 0.8) ** 1.08; // 층 아래 끝 높이 · 반지름 (위로 갈수록 좁게)
      const h = S * 1.5, yt = yb + h, ra = R * 0.72; // 치마 높이 (위 층 치마가 이 층 윗부분을 덮음) · 잎 다발이 붙는 둘레
      flat(cone, pal.core, new THREE.Matrix4().compose(new V(0, yb + h * 0.7, 0), new THREE.Quaternion(), new V(R * 0.84, h, R * 0.84)));
      for (const [row, k] of [[1, 0.8], [0, 1]]) { // 1 안쪽 겹 (짧고 어둡게, 틈을 메움) · 0 바깥 겹
        const dr = (R - ra) * k, dy = h * (row ? 0.82 : 1), len = Math.hypot(dr, dy), wid = Math.min(0.34, 0.13 + R * 0.15) * ls;
        const n = Math.max(6, Math.round((2 * Math.PI * (ra + dr * 0.55)) / (wid * 0.62)));
        for (let i = 0; i < n; i++) {
          const a = ((i + row * 0.5) / n) * Math.PI * 2 + ti * 0.9 + (r() - 0.5) * 0.08;
          const ca = Math.cos(a), sa = Math.sin(a), droop = Math.atan2(dy, dr) + (r() - 0.5) * 0.08;
          const d = new V(ca * Math.cos(droop), -Math.sin(droop), sa * Math.cos(droop));
          const nrm = new V(ca * Math.sin(droop), Math.cos(droop), sa * Math.sin(droop));
          const col = !row && r() < 0.22 ? pal.edge : pal.leaf[(r() * 3) | 0];
          leaf(new V(ca * ra, yt, sa * ra), nrm, d, len * (0.97 + r() * 0.06), wid, col, (row ? 0.78 : 1) * (0.86 + 0.22 * THREE.MathUtils.smoothstep(yb, 1.3, 4.5)) * (0.95 + r() * 0.08), 0.5, 1.18); // 꼭지(위 층에 가려진 쪽)는 짙게 → 층마다 그늘 띠
        }
      }
    }
    flat(cone, pal.top, new THREE.Matrix4().compose(new V(0, top - 0.12, 0), new THREE.Quaternion(), new V(0.13, 0.42, 0.13))); // 뾰족한 꼭대기
  } else {
    // 둥근 나무: 가운데 큰 덩어리 + 아래 양옆·뒤 덩어리 + 위 덩어리 (몽글몽글 갈래진 수관)
    const blossom = kind === 'maple';
    if (kind === 'poplar') { // 미루나무: 줄기 위로 좁고 높게 쌓인 덩어리 (붓끝처럼 뾰족한 꼭대기)
      K.crown([[0, 2.0, 0, 0.62, 0.8, 0.62], [0, 3.0, 0, 0.6, 0.85, 0.6], [0, 4.0, 0, 0.5, 0.8, 0.5], [0, 4.85, 0, 0.36, 0.6, 0.36], [0, 5.45, 0, 0.2, 0.4, 0.2]], TREE_COLS.poplar, 0.42 * ls, 0.46 * ls, 1.3, 5.6);
      return (treeCache[key] = K.done());
    }
    K.crown([[0, 2.15, 0, 1.22, 0.98, 1.22], [0.78, 1.95, 0.32, 0.86, 0.78, 0.86], [-0.74, 1.98, 0.28, 0.84, 0.76, 0.84], [0.05, 1.92, -0.72, 0.84, 0.76, 0.84], [0.08, 2.88, 0.04, 0.84, 0.72, 0.84]],
      TREE_COLS[kind] || TREE_COLS.round, (blossom ? 0.5 : 0.56) * ls, (blossom ? 0.5 : 0.62) * ls, 1.2, 3.5);
  }
  return (treeCache[key] = K.done());
}

// ---------- 덤불 (나무 잎과 같은 비늘 잎 + 가끔 작은 꽃) ----------
// lod: 멀리 있는 덤불 구역용 (나무 lod 와 같은 방식)
export function leafBushGeometry(seed, lod = false) {
  const K = leafKit(seed * 31 + 7, 'leaf', lod), r = K.r, ls = lod ? TREE_LOD_LEAF : 1;
  const s = 0.9 + r() * 0.2;
  K.crown([[0, 0.3, 0, 0.42 * s, 0.31, 0.42 * s], [0.3 * s, 0.22, 0.1, 0.3, 0.24, 0.3], [-0.28 * s, 0.22, -0.06, 0.29, 0.23, 0.29], [0.04, 0.5, 0.06, 0.25, 0.2, 0.25]],
    TREE_COLS.round, 0.17 * ls, 0.19 * ls, 0.05, 0.62);
  const rd = rng(seed * 17 + 3); // 꽃 점은 따로 뽑음: 잎 수가 다른 lod 와 가까운 덤불이 같은 꽃을 달게
  if (rd() < 0.5) {
    const dot = lod ? new THREE.SphereGeometry(1, 4, 3) : new THREE.SphereGeometry(1, 8, 6), col = ['#ffffff', '#ff9db6', '#ffd166'][(rd() * 3) | 0];
    for (let i = 0; i < 6; i++) {
      const a = rd() * Math.PI * 2, h = 0.25 + rd() * 0.28;
      K.flat(dot, col, new THREE.Matrix4().compose(new K.V(Math.cos(a) * 0.4 * s, h, Math.sin(a) * 0.4 * s), new THREE.Quaternion(), new K.V(0.05, 0.035, 0.05)));
    }
  }
  return K.done();
}

export function buildTrees(world, map, list) {
  const kinds = ['round', 'maple', 'ginkgo', 'autumn', 'pine', 'poplar', 'palm'];
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  const shadowGeo = new THREE.CircleGeometry(1, 16); shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.InstancedMesh(shadowGeo, blobShadow(new THREE.Group()).material, list.length);
  shadow.renderOrder = 1; shadow.frustumCulled = false;
  let si = 0;
  world.treeMeshes ||= [];
  world.treeSlots ||= []; // 나무 하나 = 인스턴스 자리 (배치형 단독주택이 집 자리 나무를 숨겼다 되살림 — placedHomes.js)
  const bounds = worldCellBounds(list);
  for (const kind of kinds) {
    const items = list.filter((t) => t.kind === kind);
    if (!items.length) continue;
    const near = treeGeometry(kind), far = treeGeometry(kind, true);
    const im = new THREE.InstancedMesh(near, vcMat(), items.length);
    items.forEach((t, i) => {
      const gy = world.groundY?.(t.x, t.z) || 0; // 언덕 위 나무는 땅 높이에
      dummy.position.set(t.x, gy, t.z); dummy.rotation.set(0, t.ry || 0, 0); dummy.scale.setScalar(t.s); dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, tint.setScalar(0.94 + ((i * 13) % 9) / 140));
      const tree = dummy.matrix.clone();
      dummy.position.y = gy + 0.04; dummy.scale.setScalar(t.s * 1.35); dummy.updateMatrix();
      world.treeSlots.push({ x: t.x, z: t.z, im, i, shadow, si, tree, shade: dummy.matrix.clone() });
      shadow.setMatrixAt(si++, dummy.matrix);
    });
    im.frustumCulled = false; im.userData.c = bounds.center; im.userData.radius = bounds.radius; im.userData.lod = [near, far]; // 멀면 far 로 바꿔 그림 (world.update)
    world.scene.add(im); world.treeMeshes.push(im);
  }
  shadow.count = si; shadow.userData.c = bounds.center; shadow.userData.radius = bounds.radius;
  world.scene.add(shadow); world.treeMeshes.push(shadow);
}

// ---------- 다리 ----------
// 한강 다리: 물 위로 BRIDGE_H만큼 떠 있고, 양 끝은 비탈 → 수상택시가 다리 밑으로 지나감
// 벽돌 돌다리: 아스팔트 4차선 + 양옆 돌판 인도 + 벽돌 난간 + 크림색 갓돌 + 벽돌 교각 (폭 6칸, 모양은 하나로)
// 작은 다리: 나무 판자 보행 다리 (궁궐 근처는 빨간 난간) · 지천을 건너는 차도는 벽돌 다리
export { BRIDGE_H, BRIDGE_RAMP } from './bridgePiers.js';
const APPROACH_UP = 0.02; // 진입로를 땅 위로 띄우는 높이
const STONE = '#f1dcbc', STONE_DK = '#e2c6a0', BRICK = '#d9946a', BRICK_DK = '#c47f57';
const WOOD = '#c99464', WOOD_DK = '#a87448', RED = '#d8423a', RED_DK = '#a8302c';
const ASPHALT = '#6f737c', LANE_YELLOW = '#f2c14e', LANE_WHITE = '#f6f3ec'; // 땅 위 차도(roadSurface.js)와 같은 색
// 빨간 다리를 놓을 궁궐·성문 근처 (중심 x, z, 반경)
const RED_NEAR = [[0.5, -15, 12], [21, -5.5, 6], [-2.5, 6, 6]].map(([x, z, r]) => [W(x), warpZ(W(x), W(z)), W(r)]); // 한강 남쪽이면 warpZ // 넓히기 전 좌표 → W()
// 한강 대교마다 모양 (실제 다리 사진 참고 · 동글서울 색감): 상판 옆판·바닥·난간·교각 색 + 위·아래 구조물
//  rail: 'brick' 벽돌 벽 + 갓돌 (반포대교 · 기본) | 'metal' 흰 금속 난간 (기둥 + 손잡이 두 줄)
//  lamp: 'brick' 난간 위 벽돌 기둥 등 | 'pole' 긴 금속 가로등
//  extra: 'whiteArch' 가운데 흰 격자 아치 (양화대교) · 'blueArches' 교각 사이마다 파란 아치 트러스 (한강대교 = 동작대교식)
//         'truss' 상판 밑 주황 트러스 · 교각 쪽이 깊은 게르버식 (성수대교) · 'pylon' 가운데 네 다리 주탑 + 부채꼴 케이블 (잠실대교 = 올림픽대교식)
const CONCRETE = '#d3d2cc', CONCRETE_DK = '#b9b8b1';
const BRIDGE_STYLES = {
  default: { side: BRICK_DK, under: '#b88a63', stripe: null, rail: 'brick', lamp: 'brick', pier: BRICK, pierCap: BRICK_DK, pierBand: STONE },
  마포대교: { side: '#4f7fb8', under: '#6f8fae', stripe: '#e9eef2', rail: 'metal', railColor: '#eef2f5', lamp: 'pole', pier: CONCRETE, pierCap: CONCRETE_DK, pierBand: CONCRETE },
  양화대교: { side: '#eef1f3', under: '#c9ced3', stripe: '#9ccc3c', rail: 'metal', railColor: '#f4f6f8', lamp: 'pole', pier: CONCRETE, pierCap: CONCRETE_DK, pierBand: CONCRETE, extra: 'whiteArch' },
  성수대교: { side: '#e07b2a', under: '#b85f1c', stripe: '#f2f0ea', rail: 'metal', railColor: '#f2f0ea', lamp: 'pole', pier: CONCRETE, pierCap: CONCRETE_DK, pierBand: CONCRETE, extra: 'truss' },
  한강대교: { side: '#3f78c4', under: '#5b86bd', stripe: '#d9622b', rail: 'metal', railColor: '#e9eef2', lamp: 'pole', pier: CONCRETE, pierCap: CONCRETE_DK, pierBand: CONCRETE, extra: 'blueArches' },
  잠실대교: { side: '#ddd7c9', under: '#c4bead', stripe: '#9aa7b4', rail: 'metal', railColor: '#eef0f2', lamp: 'pole', pier: CONCRETE, pierCap: CONCRETE_DK, pierBand: CONCRETE, extra: 'pylon' },
  가양대교: { side: '#5aa8d6', under: '#6f9fc0', stripe: '#f2f5f7', rail: 'metal', railColor: '#eef2f5', lamp: 'pole', pier: CONCRETE, pierCap: CONCRETE_DK, pierBand: CONCRETE },
  천호대교: { side: '#5f9e6e', under: '#7aa483', stripe: '#f0efe8', rail: 'metal', railColor: '#eef0ec', lamp: 'pole', pier: CONCRETE, pierCap: CONCRETE_DK, pierBand: CONCRETE },
};
export const bridgeStyle = (name) => BRIDGE_STYLES[name] || BRIDGE_STYLES.default;
export function buildBridges(world, map) {
  const bridgeDecos = new Map(), small = new Merger({ round: false });
  const decoFor = (name) => {
    if (!bridgeDecos.has(name)) bridgeDecos.set(name, new Merger());
    return bridgeDecos.get(name);
  };
  world.bridgeMeshes = [];
  const addBridgeMesh = (mesh, name, part) => {
    mesh.userData.bridgeName = name;
    mesh.userData.bridgePart = part;
    world.bridgeMeshes.push(mesh);
    world.scene.add(mesh);
  };
  const isB = (tx, tz, kind) => tx >= 0 && tz >= 0 && tx < NX && tz < NZ && map.tile[tz * NX + tx] === T.BRIDGE && map.bkind[tz * NX + tx] === kind;
  // 상판 구간·높이는 bridgePiers.js (모든 줄이 같은 곡률·단차 · 더 길게 뻗은 줄의 끝 칸은 땅 높이 진입로)
  const { decks, heightAt } = bridgeDeckSpans(map);
  // 걷는 높이: 한강 다리 칸은 상판 높이 · 그 밖은 언덕 높이 (terrainHeight.js · 땅 판과 같은 삼각형 보간 · 평지는 0)
  const hill = world.terrain?.heightAt || (() => 0);
  world.groundY = (x, z) => {
    const tx = Math.floor(x + HX), tz = Math.floor(z + HZ);
    return isB(tx, tz, 1) ? heightAt(tz * NX + tx, x, z) : hill(x, z);
  };
  // 한강공원 고가 진입로 (땅 위 상판 · bridgeInfo h0 < s0 · h1 > s1): 밑은 땅 (걷는 사람 · 밑으로 지나는 강변도로) · 위는 상판
  //  groundY 는 땅 (나무·소품·카메라) · levelY(x, z, y) 는 지금 높이 y 에 가까운 층 (사람·차)
  //  비탈 낮은 곳(VIADUCT_STEP 아래)은 늘 상판 → 땅에서 비탈로 올라타 그대로 상판을 따라감 (bridgePiers.viaductLevels)
  const { elevated, viaductY, levelY } = viaductLevels(decks, (x, z) => world.groundY(x, z));
  world.viaductY = viaductY;
  world.levelY = levelY;
  // 교각: 다리마다 줄 몇 개만 (bridgePiers.js — 줄 사이 빈 물 PIER_CLEAR 칸 이상, 모든 다리 같은 규칙)
  //  한 줄 = 상판 양끝 아래 굵은 둥근 벽돌 기둥 2개 + 물에 닿는 돌 받침 + 상판 폭 전체 머리 보 (크림색 갓돌)
  //  world.bridgePiers: 배 충돌용 기둥 자리 { x, z, r } (철교 기둥도 railway.js 가 같이 넣음)
  world.bridgePiers = [];
  //  다리 방향 그대로 (기울어진 다리는 머리 보도 다리를 가로질러 놓임)
  const pierRows = new Map(); // 다리 이름 → 교각 줄 자리 s (위 구조물이 교각 사이마다)
  for (const row of bridgePierRows(map, decks)) {
    pierRows.set(row.name, row.rows);
    const deco = decoFor(row.name);
    const st = bridgeStyle(row.name);
    for (const s of row.rows) {
      const top = deckHeight(row.s0, row.s1, s) - 0.34 - (st.extra === 'truss' ? 1.0 : 0), bot = -1.2, [cx, cz] = deckPoint(row, s), ry = Math.atan2(row.ux, row.uz);
      for (const c of pierColumns({ ...row, rows: [s] })) {
        deco.cyl(PIER_COL_R, PIER_COL_R + 0.06, top - bot, st.pier, c.x, (top + bot) / 2, c.z, 14);
        deco.cyl(PIER_R, PIER_R + 0.08, 0.5, STONE_DK, c.x, -0.2, c.z, 14); // 물에 닿는 받침
        world.bridgePiers.push(c);
      }
      deco.box(row.hw * 2 - 0.3, 0.32, 1.1, st.pierCap, cx, top - 0.16, cz, ry); // 머리 보
      deco.box(row.hw * 2 - 0.1, 0.08, 1.24, st.pierBand, cx, top - 0.36, cz, ry); // 머리 보 밑 띠
    }
  }
  // 한강공원 고가 진입로 기둥: 강둑 너머 땅 위 상판 밑에 4.5칸마다 (비탈 낮은 곳은 빼고) · 걷는 사람은 지나가는 장식 충돌체 (나무·소품만 비킴)
  for (const d of elevated) {
    const deco = decoFor(d.name);
    const st = bridgeStyle(d.name), ry = Math.atan2(d.ux, d.uz);
    for (const [from, to, dir] of [[d.s0 - 2, d.h0 + 3.5, -1], [d.s1 + 2, d.h1 - 3.5, 1]]) {
      for (let s = from; dir < 0 ? s > to : s < to; s += dir * 4.5) {
        const top = deckHeight(d.h0, d.h1, s) - 0.34, [cx, cz] = deckPoint(d, s);
        if (top < 0.8) continue;
        for (const a of [-d.hw + 0.7, d.hw - 0.7]) {
          const [x, z] = deckPoint(d, s, a), bot = hill(x, z);
          deco.cyl(PIER_COL_R * 0.8, PIER_COL_R * 0.8 + 0.05, top - bot, st.pier, x, (top + bot) / 2, z, 14);
          world.addCollider?.({ type: 'c', x, z, r: PIER_COL_R * 0.8, decor: true });
        }
        deco.box(d.hw * 2 - 0.3, 0.3, 0.9, st.pierCap, cx, top - 0.15, cz, ry);
      }
    }
  }
  // (띠를 못 정한 보행 다리) 건너는 방향: 이어진 칸 묶음마다 하나 (물이 x 쪽에 더 많이 닿으면 z 로 건넘 · 같으면 긴 쪽)
  //  칸마다 따로 정하면 비스듬한 계단꼴 다리에서 판자 방향이 칸마다 뒤섞임
  const walkOf = new Map(), foot = footBridges(map);
  const walkAxis = (k0) => {
    if (walkOf.has(k0)) return walkOf.get(k0);
    const ped = (k) => map.tile[k] === T.BRIDGE && map.bkind[k] === 2 && !map.roadClass?.[k], comp = [k0], seen = new Set(comp);
    let wx = 0, wz = 0;
    for (let i = 0; i < comp.length; i++) {
      const q = comp[i], qx = q % NX, qz = (q / NX) | 0;
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = qx + dx, nz = qz + dz; if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
        const n = nz * NX + nx;
        if (map.tile[n] === T.WATER) { if (dx) wx++; else wz++; } else if (ped(n) && !seen.has(n)) { seen.add(n); comp.push(n); }
      }
    }
    const xs = comp.map((q) => q % NX), zs = comp.map((q) => (q / NX) | 0);
    const along = wx !== wz ? wx > wz : Math.max(...zs) - Math.min(...zs) >= Math.max(...xs) - Math.min(...xs);
    for (const q of comp) walkOf.set(q, along);
    return along;
  };
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const k = tz * NX + tx;
    if (map.tile[k] !== T.BRIDGE) continue;
    const x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (map.bkind[k] === 1) {
      continue; // 상판 곡면·양 끝 진입로는 아래에서 다리 하나로 그림 (단면을 땅 높이로 이어 씀)
    } else if (map.roadClass?.[k]) {
      continue; // 차도용 작은 다리: 칸 대신 그린 차도 곡선을 따라 아래에서 다리 하나로 그림 (roadBridges.js)
    } else if (foot.of[k] >= 0) {
      continue; // 보행 다리: 강둑 → 강둑 곧은 띠로 아래에서 다리 하나로 그림 (footBridges.js)
    } else {
      // 보행 다리 (띠를 못 정한 갈래 다리 등 · 칸대로): 나무 판자 상판 + 물 쪽 가장자리에 받침 보·난간 (궁궐 근처는 빨간 난간)
      //  판자는 다리 하나(이어진 칸 묶음)가 건너는 방향에 수직 · 난간 기둥은 0.5칸마다 (칸이 바뀌어도 같은 간격)
      //  땅에 닿는 끝은 돌 받침 + 굵은 끝기둥 · 지천 위는 물속 말뚝 (한강 위 노들섬 보행교는 배가 지나가서 말뚝 없음)
      const water = (dx, dz) => { const nx = tx + dx, nz = tz + dz; return nx >= 0 && nz >= 0 && nx < NX && nz < NZ && map.tile[nz * NX + nx] === T.WATER; };
      const land = (dx, dz) => { const nx = tx + dx, nz = tz + dz; if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) return false; const t = map.tile[nz * NX + nx]; return t !== T.WATER && t !== T.BRIDGE; };
      const alongZ = walkAxis(k), red = RED_NEAR.some(([cx, cz, rr]) => Math.hypot(x - cx, z - cz) < rr);
      const rail = red ? RED : WOOD_DK, post = red ? RED_DK : WOOD, cap = red ? STONE : WOOD_DK;
      for (let i = 0; i < 4; i++) {
        const o = -0.375 + i * 0.25, h = ((tx * 7 + tz * 13 + i * 5) % 5) / 5, c = h < 0.4 ? WOOD : h < 0.8 ? '#d6a273' : '#bf8a5a';
        if (alongZ) small.box(1, 0.1, 0.22, c, x, -0.01, z + o); else small.box(0.22, 0.1, 1, c, x + o, -0.01, z);
      }
      const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([dx, dz]) => water(dx, dz));
      for (const [dx, dz] of sides) {
        const ex = x + dx * 0.45, ez = z + dz * 0.45, along = dz !== 0; // 난간이 x 방향으로 놓이면 along
        const P = (t) => (along ? [x + t, ez] : [ex, z + t]); // 이 가장자리를 따라 t (−0.5 ~ 0.5)
        small.box(along ? 1 : 0.16, 0.14, along ? 0.16 : 1, WOOD_DK, x + dx * 0.47, -0.12, z + dz * 0.47); // 받침 보
        small.box(along ? 1.02 : 0.08, 0.07, along ? 0.08 : 1.02, rail, ex, 0.56, ez); // 손잡이
        small.box(along ? 1 : 0.05, 0.05, along ? 0.05 : 1, rail, ex, 0.3, ez);       // 가운데 가로대
        for (const t of [-0.25, 0.25]) { const [px, pz] = P(t); small.box(0.08, 0.56, 0.08, post, px, 0.28, pz); }
        if (map.wk[k] === WK.STREAM && (tx + tz) % 2 === 0) small.cyl(0.07, 0.08, 0.6, WOOD_DK, x + dx * 0.47, -0.45, z + dz * 0.47, 8); // 물속 말뚝
        // 이 가장자리 양 끝: 땅에 닿으면 굵은 끝기둥 + 머리 · 옆 가장자리도 난간이면 모서리 기둥
        for (const t of [-0.5, 0.5]) {
          const [cx, cz] = P(t * 0.9), [ox, oz] = along ? [Math.sign(t), 0] : [0, Math.sign(t)];
          if (land(ox, oz)) {
            small.box(0.14, 0.72, 0.14, post, cx, 0.34, cz);
            small.box(0.2, 0.06, 0.2, cap, cx, 0.73, cz);
          } else if (water(ox, oz)) small.box(0.08, 0.56, 0.08, post, cx, 0.28, cz);
        }
      }
      // 땅에 닿는 끝: 판자 밑 돌 받침 (둑에 걸쳐 놓인 것처럼)
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (!land(dx, dz) || (dx !== 0) === alongZ) continue;
        small.box(dx ? 0.26 : 1.04, 0.22, dx ? 1.04 : 0.26, STONE_DK, x + dx * 0.44, -0.16, z + dz * 0.44);
      }
    }
  }
  // 차도용 작은 다리 (지천을 건너는 차도): 그린 차도 곡선을 따라 (roadBridges.js · world.js 가 같은 상판 위에 차도 겉면을 그림)
  //  상판 = 차도 폭 + 양옆 DECK_PAD 벽돌 판 · 양쪽 가장자리가 물 위인 구간에 벽돌 난간 + 크림색 갓돌 (끊김 없이 한 줄) · 난간 양 끝은 벽돌 기둥 + 갓돌
  //  예전엔 칸마다 네모 판·난간이라 곡선 차도와 어긋나 끊기고 차도 위로 튀어나왔음
  //  끝기둥은 다 모은 뒤 POST_MERGE 안에 겹친 것은 하나만 (한 다리를 두 도로가 나눠 건너는 곳: 갈림목이 다리 위 · 두 토막 끝기둥이 나란히 겹쳐 튀어나왔음)
  const POST_MERGE = 1.1, posts = [];
  for (const rb of world.roadBridges?.bridges || []) {
    const { pts, hw } = rb, seg = (i) => { const p = pts[i], q = pts[i + 1]; return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, len: Math.hypot(q.x - p.x, q.z - p.z), ry: Math.atan2(q.x - p.x, q.z - p.z), nx: (p.nx + q.nx) / 2, nz: (p.nz + q.nz) / 2 }; };
    for (let i = rb.deck[0]; i < rb.deck[1]; i++) { const g = seg(i); small.box((hw + DECK_PAD) * 2, 0.32, g.len + 0.03, BRICK_DK, g.x, -0.175, g.z, g.ry); }
    rb.railRuns.forEach((runs, n) => {
      for (const sd of runs) {
        const sg = n ? 1 : -1, off = sg * (hw + RAIL_OUT);
        for (let i = sd[0]; i < sd[1]; i++) {
          const g = seg(i), x = g.x + g.nx * off, z = g.z + g.nz * off;
          small.box(0.16, 0.4, g.len + 0.04, i % 4 < 2 ? BRICK : BRICK_DK, x, 0.2, z, g.ry);
          small.box(0.24, 0.08, g.len + 0.05, STONE, x, 0.44, z, g.ry);
        }
        for (const i of [sd[0], sd[1]]) {
          const p = pts[i], x = p.x + p.nx * off, z = p.z + p.nz * off, ry = Math.atan2(p.nz, -p.nx); // 차도 진행 방향
          if (!posts.some((q) => Math.hypot(q.x - x, q.z - z) < POST_MERGE)) posts.push({ x, z, ry });
        }
      }
    });
  }
  for (const { x, z, ry } of posts) {
    small.box(0.3, 0.58, 0.3, BRICK_DK, x, 0.29, z, ry);
    small.box(0.36, 0.08, 0.36, STONE, x, 0.62, z, ry);
  }
  // 보행 다리 (지천·노들섬): 칸 묶음마다 강둑 → 강둑 곧은 나무 다리 하나 (footBridges.js · 걷는 띠와 같은 모양)
  //  판자는 건너는 방향에 수직 · 양옆 받침 보 + 난간(손잡이·가운데 가로대·0.5칸마다 기둥) · 양 끝은 굵은 끝기둥 + 머리와 둑에 걸친 돌 받침
  //  지천 위는 물속 말뚝 (한강 위 노들섬 보행교는 배가 지나가서 말뚝 없음) · 궁궐 근처는 빨간 난간
  for (const f of foot.strips) {
    const P = (s, a = 0) => [f.ax + f.ux * s + f.vx * a, f.az + f.uz * s + f.vz * a], ry = Math.atan2(f.ux, f.uz), hw = f.hw, L = f.len;
    const [mx, mz] = P(L / 2), red = RED_NEAR.some(([cx, cz, rr]) => Math.hypot(mx - cx, mz - cz) < rr);
    const rail = red ? RED : WOOD_DK, post = red ? RED_DK : WOOD, cap = red ? STONE : WOOD_DK;
    const n = Math.max(1, Math.round(L / 0.25)), step = L / n;
    for (let i = 0; i < n; i++) {
      const h = ((i * 5 + f.tiles[0]) % 7) / 7, c = h < 0.45 ? WOOD : h < 0.8 ? '#d6a273' : '#bf8a5a';
      const [x, z] = P((i + 0.5) * step);
      small.box(hw * 2, 0.1, step - 0.035, c, x, -0.01, z, ry);
    }
    const stream = f.tiles.some((q) => map.wk[q] === WK.STREAM);
    for (const sg of [-1, 1]) {
      const ae = sg * (hw - 0.03), ar = sg * (hw - 0.07);
      { const [x, z] = P(L / 2, ae); small.box(0.14, 0.14, L, WOOD_DK, x, -0.12, z, ry); } // 받침 보
      { const [x, z] = P(L / 2, ar); small.box(0.08, 0.07, L - 0.1, rail, x, 0.56, z, ry); small.box(0.05, 0.05, L - 0.1, rail, x, 0.3, z, ry); } // 손잡이 · 가운데 가로대
      const posts = Math.max(1, Math.round((L - 0.24) / 0.5));
      for (let i = 1; i < posts; i++) { const [x, z] = P(0.12 + (i * (L - 0.24)) / posts, ar); small.box(0.08, 0.56, 0.08, post, x, 0.28, z, ry); }
      for (const s of [0.12, L - 0.12]) { const [x, z] = P(s, ar); small.box(0.14, 0.72, 0.14, post, x, 0.34, z, ry); small.box(0.2, 0.06, 0.2, cap, x, 0.73, z, ry); } // 끝기둥
      if (stream) for (let s = FOOT_EXT + 0.6; s < L - FOOT_EXT - 0.4; s += 1.5) { const [x, z] = P(s, ae); small.cyl(0.07, 0.08, 0.6, WOOD_DK, x, -0.45, z, 8); } // 물속 말뚝
    }
    for (const s of [0.35, L - 0.35]) { const [x, z] = P(s); small.box(hw * 2 + 0.08, 0.22, 0.7, STONE_DK, x, -0.16, z, ry); } // 둑에 걸친 돌 받침
  }
  // 한강 다리 곡면: 다리마다 단면(상판 돌판 · 옆면 벽돌 · 바닥 · 양쪽 벽돌 난간 + 갓돌)을 z 를 따라 쓸어 한 덩어리로
  //  높이는 걷는 높이(groundY)와 같은 식 → 모든 줄이 같은 곡률·단차
  const c0 = new THREE.Color(), c1 = new THREE.Color();
  for (const d of decks) {
    const deco = decoFor(d.name), pos = [], col = [];
    const tri = (a, b, cc, color) => { for (const v of [a, b, cc]) { pos.push(v[0], v[1], v[2]); col.push(color.r, color.g, color.b); } };
    const quad = (a, b, cc, e, color) => { tri(a, b, cc, color); tri(a, cc, e, color); tri(a, cc, b, color); tri(a, e, cc, color); }; // 양면
    const st = bridgeStyle(d.name);
    // 다리 틀 (bridgePiers.js): a = 옆(−hw 서쪽 ~ +hw) · s = 길이 방향(북 → 남) · W(a, 높이, s) → 세계 좌표 · ry = 상자를 다리 방향으로 돌리는 각
    const W = (a, h, s) => [d.cx + d.vx * a + d.ux * s, h, d.cz + d.vz * a + d.uz * s], ry = Math.atan2(d.ux, d.uz);
    const at = (a, s) => { const p = W(a, 0, s); return [p[0], p[2]]; };
    // 진입로: 상판 곡면 밖으로 더 뻗은 자리(강둑 너머) — 곡면 단면(차도·인도·난간·차선)을 땅 높이로 그대로 이어 그림
    //  끝은 강둑을 따라 비스듬히 (d.cut: 옆 a 에서 lo(a)..hi(a) · 강둑에서 조금만 땅 위로) · 땅 위는 APPROACH_UP 만큼 띄워 땅과 안 겹침
    //  끝은 인도 끝기둥으로 마무리 · 그 너머는 땅 위 차도가 이어짐
    const hw = d.hw, { lo, hi } = d.cut;
    const sA = Math.min(lo(-hw), lo(hw)), sB = Math.max(hi(-hw), hi(hw));
    const H = (s) => Math.max(APPROACH_UP, deckHeight(d.h0, d.h1, s)); // 곡면(+ 한강공원 고가) 밖은 땅 높이 진입로
    // 길이 방향 s 구간 [sa, sb] 를 옆 a0 → a1 로 쓴 면 (높이는 상판 + y0 → y1) · 끝은 옆 자리마다 lo..hi 로 잘림 (비스듬한 끝)
    const sweep = (a0, y0, a1, y1, sa, sb, color) => {
      const c = (a, s) => Math.max(lo(a), Math.min(hi(a), s)), p0 = c(a0, sa), q0 = c(a0, sb), p1 = c(a1, sa), q1 = c(a1, sb);
      if (q0 - p0 < 1e-6 && q1 - p1 < 1e-6) return;
      quad(W(a0, H(p0) + y0, p0), W(a1, H(p1) + y1, p1), W(a1, H(q1) + y1, q1), W(a0, H(q0) + y0, q0), color);
    };
    const N = Math.ceil((sB - sA) * 4), as = [];
    for (let a = -hw; a <= hw + 1e-6; a += 0.5) as.push(a);
    const pl = -hw + 0.16, pr = hw - 0.16; // 난간 가운데
    for (let i = 0; i < N; i++) {
      const sa = sA + i / 4, sb = sa + 0.25;
      // 상판: 양옆 1칸은 돌판 인도 (가로 0.5 · 세로 0.25, 줄마다 반 칸 엇갈린 색), 가운데는 땅의 차도와 같은 아스팔트
      for (let j = 0; j < as.length - 1; j++) {
        const walk = as[j] < -hw + 1 - 1e-6 || as[j + 1] > hw - 1 + 1e-6;
        soft(walk ? ((i + j + (i % 2 ? 1 : 0)) % 3 ? STONE : STONE_DK) : ASPHALT, c0);
        sweep(as[j], 0, as[j + 1], 0, sa, sb, c0);
      }
      soft(st.side, c1);
      for (const a of [-hw, hw]) sweep(a, 0, a, -0.34, sa, sb, c1);       // 옆판
      if (st.stripe) { soft(st.stripe, c1); for (const a of [-hw - 0.01, hw + 0.01]) sweep(a, -0.02, a, -0.09, sa, sb, c1); } // 옆판 위 띠
      soft(st.under, c1); sweep(-hw, -0.34, hw, -0.34, sa, sb, c1); // 바닥
      if (st.rail === 'brick') {
        // 난간: 벽돌 벽 (반 칸마다 색을 번갈아 벽돌 줄) + 크림색 갓돌
        soft(i % 2 ? BRICK : BRICK_DK, c0); soft(STONE, c1);
        for (const pc of [pl, pr]) {
          for (const a of [pc - 0.1, pc + 0.1]) sweep(a, 0, a, 0.42, sa, sb, c0);
          sweep(pc - 0.14, 0.42, pc + 0.14, 0.42, sa, sb, c1);
          sweep(pc - 0.14, 0.5, pc + 0.14, 0.5, sa, sb, c1);
          for (const a of [pc - 0.14, pc + 0.14]) sweep(a, 0.42, a, 0.5, sa, sb, c1);
        }
      } else {
        // 난간: 흰 금속 손잡이 두 줄 (기둥은 아래에서 0.75칸마다) + 인도 끝 낮은 턱
        soft(st.railColor, c1);
        for (const pc of [pl, pr]) for (const y of [0.24, 0.5]) { sweep(pc - 0.04, y, pc + 0.04, y, sa, sb, c1); sweep(pc - 0.04, y - 0.05, pc + 0.04, y - 0.05, sa, sb, c1); for (const a of [pc - 0.04, pc + 0.04]) sweep(a, y - 0.05, a, y, sa, sb, c1); }
        soft(CONCRETE, c0);
        for (const pc of [pl, pr]) { sweep(pc - 0.1, 0.08, pc + 0.1, 0.08, sa, sb, c0); for (const a of [pc - 0.1, pc + 0.1]) sweep(a, 0, a, 0.08, sa, sb, c0); }
      }
    }
    // 차선: 땅 위 차도(roadSurface.js)와 같은 굵기 · 노란 겹실선 + 흰 점선 · 선 띠는 0.25칸 마디로 상판 곡면을 따라가고 점선 끝은 정확한 자리에서 자름
    if (hw * 2 >= 6) {
      const up = 0.012;
      const strip = (a0, a1, s0, s1, c) => {
        soft(c, c1);
        for (let s = s0; s < s1 - 1e-6;) { const sn = Math.min(s1, Math.floor(s * 4 + 1e-6) / 4 + 0.25); sweep(a0, up, a1, up, s, sn, c1); s = sn; }
      };
      for (const sg of [-1, 1]) strip(sg * YELLOW[0], sg * YELLOW[1], sA, sB, LANE_YELLOW);
      const P = DASH + GAP;
      for (let s0 = Math.floor(sA / P) * P; s0 < sB; s0 += P) {
        const a = Math.max(sA, s0), b = Math.min(sB, s0 + DASH);
        if (b > a) for (const sg of [-1, 1]) strip(sg * LANE_OFFSET - LINE_HW, sg * LANE_OFFSET + LINE_HW, a, b, LANE_WHITE);
      }
    }
    if (st.rail === 'metal') for (let s = sA + 0.3; s < sB - 0.2; s += 0.75) for (const pc of [pl, pr]) { // 금속 난간 기둥
      if (s < lo(pc) + 0.3 || s > hi(pc) - 0.3) continue;
      const [x, z] = at(pc, s), h = H(s);
      deco.box(0.06, 0.5, 0.06, st.railColor, x, h + 0.25, z, ry);
    }
    if (st.lamp === 'brick') {
      // 4칸마다 네모난 벽돌 기둥 머리 + 가로등 (난간 위)
      for (let s = Math.ceil(Math.min(d.s0, d.h0 + 3)) + 0.5; s < Math.max(d.s1, d.h1 - 3); s += 4) {
        const h = H(s);
        if (h < 0.3) continue;
        for (const pc of [pl, pr]) {
          const [x, z] = at(pc, s);
          deco.box(0.3, 0.62, 0.3, BRICK, x, h + 0.31, z, ry);
          deco.box(0.36, 0.1, 0.36, STONE, x, h + 0.66, z, ry);
          deco.sphere(0.12, '#ffe7a8', x, h + 0.82, z); world.glowSpots?.push([x, h + 0.82, z, 1.8, '#ffb867', [x, z]]);
        }
      }
    } else {
      // 4칸마다 긴 금속 가로등 (난간 위 · 차도 쪽으로 팔)
      for (let s = Math.ceil(Math.min(d.s0, d.h0 + 3)) + 1.5; s < Math.max(d.s1, d.h1 - 3) - 0.5; s += 4) {
        const h = H(s);
        for (const [pc, sg] of [[pl, 1], [pr, -1]]) {
          const [x, z] = at(pc, s), [ax, az] = at(pc + sg * 0.55, s);
          deco.cyl(0.045, 0.06, 1.7, '#8d949c', x, h + 0.85, z, 6);
          deco.box(0.6, 0.06, 0.07, '#8d949c', (x + ax) / 2, h + 1.68, (z + az) / 2, ry);
          deco.box(0.18, 0.07, 0.12, '#5f666e', ax, h + 1.64, az, ry);
          deco.sphere(0.07, '#fff2c4', ax, h + 1.58, az); world.glowSpots?.push([ax, h + 1.58, az, 1.8, '#ffd9a0', [x, z]]);
        }
      }
    }
    // 진입로 끝: 인도·난간 끝에 끝기둥 (땅 위 차도엔 인도가 없어서 인도는 여기서 끝남) — 조금 굵은 벽돌 기둥 + 갓돌 + 등
    for (const pc of [pl, pr]) for (const s of [lo(pc) + 0.18, hi(pc) - 0.18]) {
      const [x, z] = at(pc, s);
      deco.box(0.4, 0.78, 0.4, st.rail === 'brick' ? BRICK_DK : st.side, x, APPROACH_UP + 0.39, z, ry);
      deco.box(0.48, 0.1, 0.48, st.rail === 'brick' ? STONE : CONCRETE, x, APPROACH_UP + 0.83, z, ry);
      deco.sphere(0.13, '#ffe7a8', x, APPROACH_UP + 1.0, z); world.glowSpots?.push([x, APPROACH_UP + 1.0, z, 1.8, '#ffb867', [x, z]]);
    }
    bridgeExtras(world, deco, st, d, { W, at, H, ry, rows: pierRows.get(d.name) || [] });
    // 교대: 상판 끝마다 강둑을 따라 비스듬히 놓인 돌 옹벽 (상판 밑면 아래 · 상판 폭 그대로) → 상판 밑 둑 흙 단면이 안 보임
    //  강둑 띠(bankN·bankS)에만 · 예전처럼 다리 방향 네모 상자면 강둑이 비스듬한 쪽에서 돌 덩어리가 물 위로 몇 칸 튀어나옴
    soft(STONE_DK, c1);
    for (const [band, out] of [[d.cut.bankN, -1], [d.cut.bankS, 1]]) {
      const ends = (a) => { const [l, r] = band(a); return out < 0 ? [l - 0.6, r + 0.3] : [l - 0.3, r + 0.6]; }; // 땅 쪽으로 0.6 더 · 물 쪽 0.3
      const [p0, p1] = ends(-hw), [q0, q1] = ends(hw), top = -0.34 + APPROACH_UP - 0.02, bot = -1.2;
      const box = (s0a, s1a, s0b, s1b) => [[-hw, s0a], [hw, s0b], [hw, s1b], [-hw, s1a]];
      const ring = box(p0, p1, q0, q1), Wp = ([a, s], h) => W(a, h, s);
      quad(Wp(ring[0], top), Wp(ring[1], top), Wp(ring[2], top), Wp(ring[3], top), c1);
      for (let i = 0; i < 4; i++) { const u = ring[i], v = ring[(i + 1) % 4]; quad(Wp(u, top), Wp(v, top), Wp(v, bot), Wp(u, bot), c1); }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      const deck = new THREE.Mesh(g, vcMat());
      // 한강대교처럼 큰 상판은 그림자 맵에서 수만 삼각형을 매 프레임 다시 그리게 된다.
      // 상판은 얇고 수면 위라 자체 그림자 이득이 작다. 그림자는 받되 투영 패스에서는 뺀다.
      deck.userData.shadowSet = true;
      deck.receiveShadow = true;
      addBridgeMesh(deck, d.name, 'deck');
    }
  }
  for (const [name, M] of bridgeDecos) if (!M.empty) {
    const mesh = M.build();
    // 난간·가로등·트러스는 정점 수가 많아 그림자 맵 재렌더 비용이 크다. 본 화면에서는 그림자를 받되 자체 그림자는 생략한다.
    mesh.userData.shadowSet = true;
    mesh.receiveShadow = true;
    addBridgeMesh(mesh, name, 'detail');
  }
  if (!small.empty) world.scene.add(small.build());
  void rng;
}

// 대교 위·아래 구조물 (BRIDGE_STYLES extra) · 다리 틀 좌표: a 옆 · s 길이 · H(s) 상판 높이 · W(a, y, s) 세계 좌표
//  선 부재는 두 점 사이 굵기 r 의 원기둥 (deco 한 덩어리) · 배가 부딪히는 물속 다리(주탑)는 world.bridgePiers 에
const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3(), _sq = new THREE.Quaternion();
function strut(M, a, b, r, color, seg = 6) {
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _dir.length();
  if (len < 1e-4) return;
  _sq.setFromUnitVectors(_up, _dir.normalize());
  const g = new THREE.CylinderGeometry(r, r, len, seg).toNonIndexed();
  g.applyQuaternion(_sq); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  M.geom(g, color); g.dispose();
}
function bridgeExtras(world, M, st, d, { W, H, rows }) {
  const hw = d.hw, len = d.s1 - d.s0, mid = (d.s0 + d.s1) / 2;
  if (st.extra === 'whiteArch') {
    // 양화대교: 가운데 흰 아치 한 쌍 (위·아래 두 줄 + 지그재그 격자) · 꼭대기 가로 보 · 상판까지 내린 줄
    const half = Math.min(9, len * 0.28), rise = 2.6, C = '#f6f7f8';
    const y = (s, k) => H(s) + 0.5 + rise * (1 - ((s - mid) / half) ** 2) - k;
    for (const a of [-hw + 0.15, hw - 0.15]) {
      const n = 24;
      for (let i = 0; i < n; i++) {
        const s0 = mid - half + (2 * half * i) / n, s1 = mid - half + (2 * half * (i + 1)) / n;
        strut(M, W(a, y(s0, 0), s0), W(a, y(s1, 0), s1), 0.09, C);
        strut(M, W(a, y(s0, 0.45), s0), W(a, y(s1, 0.45), s1), 0.07, C);
        strut(M, W(a, y(s0, i % 2 ? 0 : 0.45), s0), W(a, y(s1, i % 2 ? 0.45 : 0), s1), 0.04, C);
        if (i % 3 === 1) strut(M, W(a, y(s1, 0.45), s1), W(a, H(s1) + 0.5, s1), 0.025, '#dfe3e6');
      }
    }
    for (let i = 1; i < 6; i++) { const s = mid - half * 0.7 + (1.4 * half * i) / 6; strut(M, W(-hw + 0.15, y(s, 0.1), s), W(hw - 0.15, y(s, 0.1), s), 0.06, C); }
  } else if (st.extra === 'blueArches') {
    // 한강대교(동작대교식): 교각 사이마다 파란 아치 트러스 (위 곡선 줄 · 상판 쪽 아래 줄 · 세로 · X자 가새 · 꼭대기 가로 보)
    const C = '#3d7cc9', C2 = '#5a93d6';
    const marks = [d.s0 + 1.5, ...rows, d.s1 - 1.5].sort((x, z) => x - z);
    for (let k = 0; k < marks.length - 1; k++) {
      const a0 = marks[k], a1 = marks[k + 1], m = (a0 + a1) / 2, half = (a1 - a0) / 2, rise = Math.min(2.4, half * 0.55);
      const y = (s) => H(s) + 0.55 + rise * (1 - ((s - m) / half) ** 2);
      const n = Math.max(6, Math.round(half * 2.2));
      for (const a of [-hw + 0.12, hw - 0.12]) for (let i = 0; i < n; i++) {
        const s0 = a0 + (2 * half * i) / n, s1 = a0 + (2 * half * (i + 1)) / n;
        strut(M, W(a, y(s0), s0), W(a, y(s1), s1), 0.08, C);
        strut(M, W(a, H(s0) + 0.55, s0), W(a, H(s1) + 0.55, s1), 0.05, C2);
        strut(M, W(a, H(s1) + 0.55, s1), W(a, y(s1), s1), 0.04, C);
        strut(M, W(a, H(s0) + 0.55, s0), W(a, y(s1), s1), 0.03, C2);
      }
      for (let i = 1; i < 4; i++) { const s = a0 + (2 * half * i) / 4; strut(M, W(-hw + 0.12, y(s), s), W(hw - 0.12, y(s), s), 0.05, C); }
    }
  } else if (st.extra === 'truss') {
    // 성수대교: 상판 밑 주황 트러스 (교각 쪽이 깊고 가운데가 얕은 게르버식) · 옆면 양쪽 · 세로 + 지그재그
    const C = '#e07b2a', C2 = '#c96a20';
    const marks = [d.s0, ...rows, d.s1].sort((x, z) => x - z);
    const depth = (s) => { let near = Infinity; for (const r of rows) near = Math.min(near, Math.abs(s - r)); return 0.35 + 0.85 * Math.max(0, 1 - near / 5); };
    for (const a of [-hw + 0.08, hw - 0.08]) {
      const n = Math.round((marks.at(-1) - marks[0]) / 0.8);
      for (let i = 0; i < n; i++) {
        const s0 = marks[0] + ((marks.at(-1) - marks[0]) * i) / n, s1 = marks[0] + ((marks.at(-1) - marks[0]) * (i + 1)) / n;
        if (H(s0) < 0.6) continue;
        const t0 = H(s0) - 0.34, t1 = H(s1) - 0.34, b0 = t0 - depth(s0), b1 = t1 - depth(s1);
        strut(M, W(a, b0, s0), W(a, b1, s1), 0.06, C);
        strut(M, W(a, t1, s1), W(a, b1, s1), 0.035, C2);
        strut(M, W(a, i % 2 ? t0 : b0, s0), W(a, i % 2 ? b1 : t1, s1), 0.035, C);
      }
    }
  } else if (st.extra === 'pylon') {
    // 잠실대교(올림픽대교식): 가운데 네 다리 주탑 (다리 양옆 물에서 올라와 꼭대기에서 모임) + 부채꼴 케이블 + 꼭대기 조형
    const C = '#d9d4c7', top = H(mid) + 6.2, apex = W(0, top, mid);
    const feet = [[-hw - 0.6, mid - 1.6], [hw + 0.6, mid - 1.6], [-hw - 0.6, mid + 1.6], [hw + 0.6, mid + 1.6]];
    for (const [a, s] of feet) {
      const f = W(a, -0.5, s);
      strut(M, f, apex, 0.22, C, 8);
      world.bridgePiers.push({ x: f[0], z: f[2], r: 0.45 });
      M.cyl(0.42, 0.48, 0.5, STONE_DK, f[0], -0.2, f[2], 10);
    }
    for (let k = 0; k < 2; k++) strut(M, W(-hw - 0.2, H(mid) - 0.2, mid - 1.0 + 2 * k), W(hw + 0.2, H(mid) - 0.2, mid - 1.0 + 2 * k), 0.12, C); // 상판 받치는 가로 보
    M.sphere(0.35, '#d9b04a', apex[0], top + 0.3, apex[2]); M.cyl(0.08, 0.2, 0.6, '#c9a24a', apex[0], top + 0.75, apex[2], 6);
    for (const sg of [-1, 1]) for (let i = 1; i <= 9; i++) {
      const s = mid + sg * (1.8 + i * 0.85);
      if ((sg < 0 && s < d.s0 + 1) || (sg > 0 && s > d.s1 - 1)) continue;
      const ya = top - 0.25 - i * 0.12;
      for (const a of [-hw + 0.1, hw - 0.1]) strut(M, W(0, ya, mid + sg * 0.15), W(a, H(s) + 0.05, s), 0.018, '#f0f0f0', 4);
    }
  }
}
