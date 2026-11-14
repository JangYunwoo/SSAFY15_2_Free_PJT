// ============================================================
//  실루엣 → 둥글게 부풀린 3D 몸통 (2판 · docs/designs/drawn-vehicle-front-view.md §3)
//  - 압출(extrude.js, 지우개처럼 평평한 판) 대신: 윤곽까지 거리 d 만큼 솟는 높이장을 앞 · 뒤 두 장으로 만들어 닫는다
//    가운데는 통통하고 귀 · 꼬리처럼 가는 곳은 얇다. 윤곽에서 두 장이 두께 0 으로 만나 이음매 · 구멍이 없다
//  - 메시: 그림 평면 격자(긴 변 96칸, 칸이 많으면 72칸) 꼭짓점의 부호 거리 → 마칭 스퀘어로 윤곽까지 잘라 삼각형
//  - 칠하기: 앞(그림) 장 = 그림 텍스처, 뒤 장 = "비슷한 색" 텍스처(눈 · 입 · 윤곽선 같은 작은 · 어두운 영역을 지운 영역 지도)
//    앞 장도 둥근 가장자리(옆을 보는 면)로 갈수록 뒷면 색으로 섞는다 → 그림이 가장자리에서 길게 늘어지지 않음
//  - 그림 평면 좌표: px 오른쪽 · py 위 · pz 그림 밖(보는 사람 쪽). 앞모습은 (x, y, z) = (px, py, pz) → 얼굴이 앞(+z)
//    옆모습은 (x, y, z) = (pz, py, −px): 그림 왼쪽 = 앞(+z), 그림 쪽 = 오른쪽 옆(+x), 반대쪽 옆 = 뒷면 색
//  - DOM 없이 돈다 (node 테스트). 같은 입력 = 같은 메시
// ============================================================
import * as THREE from 'three';
import { finishMat, applyFinish } from './finish.js';
import { composeLook } from './look.js';
import { makeTexture } from './paintTexture.js';
import { fitBody } from './extrude.js';
import { applyTwoViewLook, mirrorAverage, twoViewGeometry } from './twoView.js';
import { thicknessOf, widthScale } from './thickness.js';

export const FRONT_MAX = { width: 1.40, height: 1.30, depth: 1.30 };   // 앞모습 몸 (받침 없이, 띄움 0.03 + 몸 ≤ 1.36 · 폭 < 충돌 폭 1.5)
// 통통함: 두께 = k·d_max × (min(d / (r·d_max), 1))^0.5  (d = 윤곽까지 거리, d_max = 가장 안쪽의 거리)
//  제곱근이라 윤곽에서는 수직으로 솟아 둥글고, 가는 곳(d 작음)은 얇다. 원판을 통통(round)하게 하면 거의 공,
//  납작(flat)은 금방 평평한 꼭대기에 닿아 모서리만 둥근 두꺼운 판
export const PUFF = {
  flat: { r: 0.25, k: 0.45, label: '납작' },
  normal: { r: 1, k: 0.8, label: '보통' },
  round: { r: 1, k: 1, label: '통통' },
};
export const PUFFS = Object.keys(PUFF);
export const FRONT_SPLIT = [0.8, 1.2];   // 앞모습 앞 : 뒤 두께 — 얼굴은 덜 튀어나오고 뒤가 통통
export const SIDE_MAX_WIDTH = 1.40;      // 옆모습 좌우 폭 (1판 압출 상한과 같음 · 충돌 폭 1.5 안)
const GRID = [96, 72];                   // 긴 변 칸 수 (칸이 MAX_CELLS 를 넘으면 다음 값)
const MAX_CELLS = 6000;                  // → 삼각형 ≤ 칸 × 2 × 앞뒤 2 ≈ 24k
export const MIN_HALF = 0.03;            // 한쪽 최소 두께: 가는 선이 종잇장처럼 안 보이게
const SMALL_REGION = 0.08;               // 몸의 8% 미만 영역은 뒷면에서 지움 (paintTexture.edgeRegion 과 같은 기준)
const DARK = 70;                         // 이보다 어두우면 윤곽선 (같은 기준)
const BLEND = [0.25, 0.6];               // 앞 장 노멀 · 앞방향이 이 사이에서 그림 → 뒷면 색

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const profileAt = (t) => Math.sqrt(Math.min(1, Math.max(0, t)));   // 단면 0→1

/** crop 비율(가로/세로) → 앞모습 몸 { width, height } (m): 상자 안에서 가장 크게 */
export function frontSize(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const width = Math.min(FRONT_MAX.width, FRONT_MAX.height * a);
  return { width, height: width / a };
}

// 점 → 선분 거리²
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l > 0 ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + t * dx - px, y = ay + t * dy - py;
  return x * x + y * y;
}

/** 다각형들(그림 평면 m) 위 격자 꼭짓점의 부호 거리 (안 +, 밖 −). 덩어리끼리는 합집합 */
export function signedDistance(polys, xs, ys) {
  const nx = xs.length, ny = ys.length, out = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = xs[i], y = ys[j];
    let inside = false, d2 = Infinity;
    for (const p of polys) {
      let odd = false;
      for (let a = 0, b = p.length - 1; a < p.length; b = a++) {
        const [ax, ay] = p[a], [bx, by] = p[b];
        if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
        const s = segDist2(x, y, ax, ay, bx, by);
        if (s < d2) d2 = s;
      }
      if (odd) inside = true;
    }
    out[j * nx + i] = inside ? Math.sqrt(d2) : -Math.sqrt(d2);
  }
  return out;
}

/**
 * 부풀린 몸 지오메트리 (그림 평면 좌표 px · py · pz). 그룹 0 = 앞 장, 1 = 뒤 장
 * parts: [{ polygon:[[u,v]] }] (crop 0~1, v 아래로) · size { width, height } (m) · split [앞, 뒤] 두께 배율
 * thickness: 꾸미기 두께 배율 (thickness.js, 부풀림 높이에 곱함 · 상한 maxHalf 는 그대로)
 * 반환 { geometry, depth(앞뒤 합 m), front, back(m), cells }
 */
// symmetric: 윤곽을 좌우 대칭으로 (부호 거리를 그림 가로 가운데 x=0 거울 값과 평균 · 차고 앞모습 몸만)
export function inflateGeometry(parts, { width: W, height: H }, { puff = 'normal', maxHalf = FRONT_MAX.depth / 2, split = [1, 1], thickness = 1, symmetric = false } = {}) {
  const P = PUFF[puff] ?? PUFF.normal;
  const polys = parts.map(({ polygon }) => polygon.map(([u, v]) => [(u - 0.5) * W, (1 - v) * H]));
  let c = 0, nx = 0, ny = 0;
  for (const n of GRID) {
    c = Math.max(W, H) / n;
    nx = Math.ceil(W / c) + 3; ny = Math.ceil(H / c) + 3;   // 둘레 한 칸 이상 비움 (윤곽이 격자 밖으로 안 나감)
    if ((nx - 1) * (ny - 1) <= MAX_CELLS) break;
  }
  const xs = Float32Array.from({ length: nx }, (_, i) => (symmetric ? (i - (nx - 1) / 2) * c : -W / 2 - c + i * c));
  const ys = Float32Array.from({ length: ny }, (_, j) => -c + j * c);
  const sd = signedDistance(polys, xs, ys);
  if (symmetric) mirrorAverage(sd, nx, ny);
  let dmax = 0;
  for (const v of sd) if (v > dmax) dmax = v;
  if (!(dmax > 0)) throw new Error('inflate-empty');
  const R = P.r * dmax, half = Math.min(maxHalf, P.k * dmax * thicknessOf(thickness));
  const hAt = (d) => Math.max(MIN_HALF, half * profileAt(d / R));

  const pos = [], uv = [], front = [], idxF = [], idxB = [];
  const add = (x, y, z) => { pos.push(x, y, z); uv.push(x / W + 0.5, 1 - y / H); front.push(0); return pos.length / 3 - 1; };
  // 안쪽 격자 꼭짓점: 앞 · 뒤 두 개 / 윤곽 위(가로 · 세로 격자 변) 꼭짓점: 두 장이 같이 씀 (z = 0)
  const cornerF = new Int32Array(nx * ny).fill(-1), cornerB = new Int32Array(nx * ny).fill(-1);
  const edgeV = new Map();
  const corner = (k, back) => {
    const arr = back ? cornerB : cornerF;
    if (arr[k] < 0) { const h = hAt(sd[k]); arr[k] = add(xs[k % nx], ys[(k / nx) | 0], back ? -h * split[1] : h * split[0]); }
    return arr[k];
  };
  const crossing = (k0, k1, key) => {
    let id = edgeV.get(key);
    if (id === undefined) {
      const t = sd[k0] / (sd[k0] - sd[k1]);
      const x0 = xs[k0 % nx], y0 = ys[(k0 / nx) | 0], x1 = xs[k1 % nx], y1 = ys[(k1 / nx) | 0];
      id = add(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0);
      edgeV.set(key, id);
    }
    return id;
  };
  let cells = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    // 반시계(위에서 본 그림 평면, y 위): 왼아래 · 오른아래 · 오른위 · 왼위, 변 열쇠는 가로 2k · 세로 2k+1
    const ks = [j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i];
    const keys = [2 * ks[0], 2 * ks[1] + 1, 2 * ks[3], 2 * ks[0] + 1];
    const ins = ks.map((k) => sd[k] > 0);
    if (!ins.some(Boolean)) continue;
    cells++;
    const ringF = [], ringB = [];
    for (let e = 0; e < 4; e++) {
      const a = ks[e], b = ks[(e + 1) % 4];
      if (ins[e]) { ringF.push(corner(a, false)); ringB.push(corner(a, true)); }
      if (ins[e] !== ins[(e + 1) % 4]) { const v = crossing(a, b, keys[e]); ringF.push(v); ringB.push(v); }
    }
    // 꼭짓점이 모두 정사각형 둘레 위에 순서대로 → 볼록 다각형 → 부채꼴로 나눔. 뒤 장은 반대로 감음
    for (let t = 1; t < ringF.length - 1; t++) {
      idxF.push(ringF[0], ringF[t], ringF[t + 1]);
      idxB.push(ringB[0], ringB[t + 1], ringB[t]);
    }
  }
  if (!idxF.length) throw new Error('inflate-empty');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex([...idxF, ...idxB]);
  geometry.addGroup(0, idxF.length, 0);
  geometry.addGroup(idxF.length, idxB.length, 1);
  geometry.computeVertexNormals();
  // 앞 장 꼭짓점: 앞을 볼수록 그림 (가장자리 · 윤곽 위는 뒷면 색)
  const n = geometry.attributes.normal;
  for (let k = 0; k < cornerF.length; k++) if (cornerF[k] >= 0) front[cornerF[k]] = smooth(BLEND[0], BLEND[1], n.getZ(cornerF[k]));
  geometry.setAttribute('aFront', new THREE.Float32BufferAttribute(front, 1));
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  return { geometry, depth: bb.max.z - bb.min.z, front: bb.max.z, back: -bb.min.z, cells };
}

/**
 * 뒷면 영역 지도: 작은 영역(몸의 8% 미만)과 아주 어두운 영역(윤곽선)을 지우고 둘레 큰 영역으로 채운다
 * → 피카츄 뒤는 노란 몸, 볼 · 눈 · 입 없음. 남길 영역이 없으면 가장 넓은 밝은 영역(없으면 0) 한 색
 */
export function backLabels(paint) {
  const { labels, mask, regions } = paint, n = labels.length, w = paint.width;
  const area = new Float64Array(regions.length);
  let total = 0;
  for (let i = 0; i < n; i++) if (!mask || mask[i]) { area[labels[i]]++; total++; }
  const lum = (hex) => parseInt(hex.slice(1, 3), 16) * 0.3 + parseInt(hex.slice(3, 5), 16) * 0.59 + parseInt(hex.slice(5, 7), 16) * 0.11;
  const keep = regions.map((r) => area[r.id] >= total * SMALL_REGION && lum(r.color) >= DARK);
  if (!keep.some(Boolean)) {
    const light = regions.filter((r) => lum(r.color) >= DARK).sort((a, b) => area[b.id] - area[a.id])[0];
    keep[light ? light.id : 0] = true;
  }
  const out = new Int16Array(n).fill(-1), queue = [];
  for (let i = 0; i < n; i++) if (keep[labels[i]]) { out[i] = labels[i]; queue.push(i); }
  if (!queue.length) { out.fill(keep.indexOf(true)); return out; }
  for (let q = 0; q < queue.length; q++) {
    const p = queue[q], x = p % w;
    for (const m of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1]) {
      if (m >= 0 && out[m] < 0) { out[m] = out[p]; queue.push(m); }
    }
  }
  return out;
}

/**
 * 앞 장 재질: 그림(map) 과 뒷면 색(uBackMap)을 꼭짓점 aFront 로 섞는다 (툰 · 가장자리 빛 패치 위에 덧붙임)
 */
export function blendMat(map, backMap) {
  const m = finishMat({ map });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    sh.uniforms.uBackMap = { value: backMap };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFront;\nvarying float vFront;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFront = aFront;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uBackMap;\nvarying float vFront;')
      .replace('#include <map_fragment>', `#ifdef USE_MAP
        diffuseColor *= mix( texture2D( uBackMap, vMapUv ), texture2D( map, vMapUv ), vFront );
      #endif`);
  };
  m.customProgramCacheKey = () => 'seoulisland-toon-finish-blend';
  return m;
}

/** 꾸미기(look) → 앞 · 뒤 텍스처 다시 그림 · 재질 마감 (메시는 그대로) */
export function applyInflateLook(model, look, stock) {
  if (model.view === 'both') { applyTwoViewLook(model, look, stock); return; }
  const { paint, back } = model;
  composeLook(paint, look, stock, model.texture.image.data);
  composeLook(back, { ...look, stickers: [] }, undefined, model.backTexture.image.data);   // 스티커는 앞(그림)에만
  model.texture.needsUpdate = true; model.backTexture.needsUpdate = true;
  for (const m of model.mesh.material) applyFinish(m, look.finish);
}

// 어느 쪽 그림인지 → 그림 크기(m) · 한쪽 두께 상한 · (그림 쪽 : 반대쪽) 두께 배율
//  두께 배율(thickness): 앞모습은 앞뒤 두께(상한도 같이 늘림) + 좌우 몸 폭(widthScale, 폭 상한 안),
//  옆모습은 부풀림이 곧 좌우 폭 — 충돌 폭 때문에 상한(SIDE_MAX_WIDTH)은 그대로
function viewOpts(view, parts, aspect, thickness = 1) {
  if (view === 'front') {
    const s = frontSize(aspect), t = thicknessOf(thickness);
    return {
      size: { width: Math.min(FRONT_MAX.width, s.width * widthScale(t)), height: s.height },
      maxHalf: (FRONT_MAX.depth / (FRONT_SPLIT[0] + FRONT_SPLIT[1])) * Math.max(1, t), split: FRONT_SPLIT, thickness: t,
    };
  }
  // 옆모습: 1판과 같은 길이 · 높이 (짧은 몸통은 앞뒤로 늘림 → 바퀴 · 충돌이 1판과 같은 범위)
  const { length, height } = fitBody(parts, aspect);
  return { size: { width: length, height }, maxHalf: SIDE_MAX_WIDTH / 2, split: [1, 1], thickness: thicknessOf(thickness) };
}
// 옆모습은 Y 축 90°: (px, py, pz) → (pz, py, −px). 윤곽 보간으로 바닥이 살짝 뜨거나 묻히니 바닥을 y=0 에 맞춤
const orient = (geometry, view) => {
  if (view !== 'front') geometry.rotateY(Math.PI / 2);
  geometry.computeBoundingBox();
  geometry.translate(0, -geometry.boundingBox.min.y, 0);
  geometry.computeBoundingBox();
};
const sizeOf = (geometry) => { const s = geometry.boundingBox.getSize(new THREE.Vector3()); return { width: s.x, height: s.y, length: s.z }; };

/**
 * 부풀린 몸 Mesh 를 만든다. 반환 { mesh, backTexture, back, size, cells }
 * 몸 좌표: 바닥 y=0 · 좌우 가운데 x=0 · 앞 +z. 바퀴 · 좌석 · 충돌은 chassis.js 가 정한다 (앞모습은 바퀴를 숨긴 몸 자체)
 */
//  symmetric: 앞모습 몸을 좌우 대칭으로 (옆모습은 쓰지 않음)
export function inflateBody(parts, aspect, paint, texture, { puff = 'normal', view = 'front', thickness = 1, symmetric = false } = {}) {
  const o = viewOpts(view, parts, aspect, thickness);
  const built = inflateGeometry(parts, o.size, { puff, maxHalf: o.maxHalf, split: o.split, thickness: o.thickness, symmetric: symmetric && view === 'front' });
  orient(built.geometry, view);
  const back = { ...paint, labels: backLabels(paint) };
  const backTexture = makeTexture(new Uint8ClampedArray(paint.width * paint.height * 4), paint.width, paint.height);
  const mesh = new THREE.Mesh(built.geometry, [blendMat(texture, backTexture), finishMat({ map: backTexture })]);
  mesh.castShadow = true;
  mesh.userData.meshTag = 'body';
  return { mesh, backTexture, back, size: sizeOf(built.geometry), cells: built.cells };
}

/** 통통함만 바꿔 같은 Mesh 의 지오메트리를 새로 채운다 (미리보기 · 섬에서 복제한 몸통도 같은 지오메트리라 같이 바뀜) */
export function setPuff(model, puff) {
  if (model.kind !== 'inflate' || !PUFF[puff] || model.puff === puff) return false;
  return reshape(model, puff, model.thickness);
}

/** 두께 배율만 바꿔 같은 Mesh 를 다시 채운다 (꾸미기 모양 탭 − / +). 범위 밖은 1 */
export function setThickness(model, thickness) {
  const t = thicknessOf(thickness);
  if (model.kind !== 'inflate' || thicknessOf(model.thickness) === t) return false;
  return reshape(model, model.puff ?? 'normal', t);
}

function reshape(model, puff, thickness) {
  const t = thicknessOf(thickness);
  let built;
  const symmetric = model.symmetric === true;
  if (model.view === 'both') built = twoViewGeometry({ parts: model.parts, aspect: model.aspect }, model.side, { puff, thickness: t, symmetric });
  else {
    const o = viewOpts(model.view, model.parts, model.aspect, t);
    built = inflateGeometry(model.parts, o.size, { puff, maxHalf: o.maxHalf, split: o.split, thickness: o.thickness, symmetric: symmetric && model.view === 'front' });
    orient(built.geometry, model.view);
  }
  const g = model.mesh.geometry;
  g.dispose();   // GPU 버퍼만 놓는다 (같은 객체를 다시 채우면 다음 그리기 때 다시 올라감)
  for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
  for (const [name, attr] of Object.entries(built.geometry.attributes)) g.setAttribute(name, attr);
  g.setIndex(built.geometry.index);
  g.clearGroups();
  for (const gr of built.geometry.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.boundingBox = built.geometry.boundingBox; g.boundingSphere = null; g.computeBoundingSphere();
  model.puff = puff;
  model.thickness = t;
  model.size = sizeOf(built.geometry);
  return true;
}
