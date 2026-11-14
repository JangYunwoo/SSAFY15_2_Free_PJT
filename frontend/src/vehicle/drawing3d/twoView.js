// ============================================================
//  앞모습 + 옆모습 두 장 → 한 입체 (2판 · docs/designs/drawn-vehicle-front-view.md §8-5)
//  - 두 그림의 높이를 맞추고, "앞에서 보면 앞 윤곽 · 옆에서 보면 옆 윤곽" 이 되는 몸을 만든다 (두 윤곽 밀어 내기의 교집합)
//    교집합 그대로면 식빵처럼 각지므로, 높이(줄)마다 둥근 단면으로 만든다:
//      pF = 앞 윤곽까지 거리 / 그 줄에서 가장 먼 거리, pS = 옆 윤곽 쪽 같은 값 (줄마다 0 ~ 1)
//      값 = 1 − (max(0, 1−pF)ⁿ + max(0, 1−pS)ⁿ)^(1/n) > 0 이 몸 안 — 앞 · 옆 윤곽은 그대로 지키고 단면은 둥근 사각(n)
//      줄마다 나누므로 귀처럼 가는 줄도 그 굵기대로 둥글게 남는다 (몸 전체 거리로 나누면 가는 곳이 통째로 사라짐)
//    통통함 = n (납작 4 = 모서리만 둥근 상자, 보통 2.4, 통통 2 = 타원). 메시는 Taubin 스무딩 몇 번으로 계단만 다듬는다
//  - 메시: 3D 격자(긴 변 64칸)에서 표면 그물(surface nets) — 칸마다 꼭짓점 하나, 부호가 바뀌는 격자 변마다 사각형
//  - 칠하기: 면 방향으로 섞는다 — 앞(+z) = 앞모습 그림, 양옆(±x) = 옆모습 그림, 그 밖(뒤 · 위 · 아래) = 앞모습 뒷면 색
//    지붕(roof · 차고 차 · 탈것만): 위(+y)를 보는 면 = 옆 그림 세로줄마다 가장 위 안쪽 칠 색 (앞 그림 맨 윗줄이 지붕에 늘어나지 않게)
//    무게(앞 · 옆 · 지붕 · 뒷면)는 노멀에 따라 부드럽게 섞고 합은 1
//    옆모습 그림의 색 영역은 앞모습 영역 중 가장 가까운 색으로 이어 붙여 꾸미기(영역 색 · 무늬)가 두 그림에 같이 먹는다
//  - 몸 좌표: 바닥 y=0 · 좌우 가운데 x=0 · 앞 +z (옆모습 그림 왼쪽 = 앞). DOM 없이 돈다 · 같은 입력 = 같은 메시
// ============================================================
import * as THREE from 'three';
import { applyFinish, finishMat } from './finish.js';
import { composeLook } from './look.js';
import { makeTexture, outerBorder } from './paintTexture.js';
import { backLabels, signedDistance } from './inflate.js';
import { sectionN, widthScale } from './thickness.js';

export const TWO_MAX = { width: 1.40, height: 1.30, length: 2.6 };   // 폭 < 충돌 폭 1.5 · 띄움 포함 ≤ 1.36 · 기본 차 길이
const GRID = 64;                    // 3D 격자 긴 변 칸 수
const ROUND_N = { flat: 4, normal: 2.4, round: 2 };   // 통통함 → 단면 지수 n
const SMOOTH_ROUNDS = 3;            // Taubin 다듬기 횟수 (격자 계단만)
const TAUBIN = [0.5, -0.53];        // λ (줄이며 다듬기) · μ (도로 부풀리기)
const FACE = [0.3, 0.7];            // 노멀 성분이 이 사이에서 그 그림 쪽으로
const ROOF = [0.5, 0.9];            // 노멀 y 가 이 사이에서 지붕 쪽으로 (지붕 무게만큼 앞 · 옆 무게를 줄임 → 위에서 앞 · 옆 그림이 겹치지 않음)

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 두 그림 crop 비율(가로/세로) → 몸 { width(앞 그림 가로), height, length(옆 그림 가로) } (m): 상한 안에서 가장 크게 */
export function twoViewSize(frontAspect, sideAspect) {
  const aF = frontAspect > 0 ? frontAspect : 1, aS = sideAspect > 0 ? sideAspect : 2;
  const height = Math.min(TWO_MAX.height, TWO_MAX.width / aF, TWO_MAX.length / aS);
  return { width: height * aF, height, length: height * aS };
}

/**
 * 두 윤곽 → 지오메트리 (그룹 없음, 재질 하나). 속성: position · normal · uv(앞 그림) · aSideUv(옆 그림) · aFrontW · aSideW
 * front/side: { parts, aspect } (parts 는 crop 0~1 · v 아래로, 옆 그림은 왼쪽 = 앞)
 */
//  thickness(꾸미기 두께 배율): 몸 폭(앞 그림 가로, 폭 상한 안) · 단면 지수(두꺼울수록 꽉 찬 상자)
//  symmetric(차고 차 · 탈것): 앞 윤곽을 좌우 대칭으로 — 부호 거리를 crop 가로 가운데(x=0) 거울 값과 평균 (보트는 안 씀)
//  sideInset(차고 차 · 탈것 = symmetric 과 같이 켬): 옆 그림이 앞 · 뒤 끝 세로줄(테두리 · 굵은 색 띠)을 집지 않게
//    옆 uv 를 그 줄의 실루엣 안쪽으로 당기고(sideInsetUv), 앞을 보는 면에서는 옆 무게를 0 으로 (앞 무게만큼 줄임)
//  roof(차고 차 · 탈것 = symmetric 과 같이 켬): 위를 보는 면 무게 aRoofW (지붕 텍스처 · aSideUv.x 로 읽음). 끄면 0 (보트 · 예전 모습)
export function twoViewGeometry(front, side, { puff = 'normal', thickness = 1, symmetric = false, sideInset = symmetric, roof = symmetric } = {}) {
  const base = twoViewSize(front.aspect, side.aspect);
  const W = Math.min(TWO_MAX.width, base.width * widthScale(thickness)), H = base.height, L = base.length;
  const c = Math.max(W, H, L) / GRID;
  const nx = Math.ceil(W / c) + 4, ny = Math.ceil(H / c) + 4, nz = Math.ceil(L / c) + 4;
  // 대칭이면 x=0 을 가운데로 둔 격자 (i ↔ nx−1−i 가 거울 짝)
  const xs = Float32Array.from({ length: nx }, (_, i) => (symmetric ? (i - (nx - 1) / 2) * c : -W / 2 - 2 * c + i * c));
  const ys = Float32Array.from({ length: ny }, (_, j) => -2 * c + j * c);
  const zs = Float32Array.from({ length: nz }, (_, k) => -L / 2 - 2 * c + k * c);
  // 앞 그림은 (x, y) 평면, 옆 그림은 (z, y) 평면 — 옆 그림 왼쪽(u=0)이 앞(+z)
  const fPolys = front.parts.map(({ polygon }) => polygon.map(([u, v]) => [(u - 0.5) * W, (1 - v) * H]));
  const sPolys = side.parts.map(({ polygon }) => polygon.map(([u, v]) => [(0.5 - u) * L, (1 - v) * H]));
  const dF = signedDistance(fPolys, xs, ys), dS = signedDistance(sPolys, zs, ys);
  if (symmetric) mirrorAverage(dF, nx, ny);
  // 줄(높이 j)마다 가장 먼 거리 — 그 줄의 둥근 단면 크기
  const rowF = new Float32Array(ny), rowS = new Float32Array(ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) rowF[j] = Math.max(rowF[j], dF[j * nx + i]);
    for (let k = 0; k < nz; k++) rowS[j] = Math.max(rowS[j], dS[j * nz + k]);
  }
  if (!(Math.max(...rowF) > 0 && Math.max(...rowS) > 0)) throw new Error('two-view-empty');
  const n = sectionN(ROUND_N[puff] ?? ROUND_N.normal, thickness);
  const at = (i, j, k) => (k * ny + j) * nx + i;
  const field = new Float32Array(nx * ny * nz).fill(-1);
  for (let j = 0; j < ny; j++) {
    if (!(rowF[j] > 0 && rowS[j] > 0)) continue;   // 한쪽 그림에라도 없는 줄은 몸 밖
    for (let k = 0; k < nz; k++) {
      const s = Math.max(0, 1 - dS[j * nz + k] / rowS[j]) ** n;
      for (let i = 0; i < nx; i++) field[at(i, j, k)] = 1 - (Math.max(0, 1 - dF[j * nx + i] / rowF[j]) ** n + s) ** (1 / n);
    }
  }

  // 표면 그물: 부호가 섞인 칸마다 꼭짓점 = 칸 모서리 12개 중 부호가 바뀌는 곳(선형 보간)의 평균
  const cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cell = (i, j, k) => (k * (ny - 1) + j) * (nx - 1) + i;
  const pos = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const corner = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let q = 0; q < 8; q++) {
      const v = field[at(i + (q & 1), j + ((q >> 1) & 1), k + ((q >> 2) & 1))];
      corner[q] = v;
      if (v > 0) mask |= 1 << q;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      if ((corner[a] > 0) === (corner[b] > 0)) continue;
      const t = corner[a] / (corner[a] - corner[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
      n++;
    }
    cellV[cell(i, j, k)] = pos.length / 3;
    pos.push(xs[i] + (sx / n) * c, ys[j] + (sy / n) * c, zs[k] + (sz / n) * c);
  }
  // 부호가 바뀌는 격자 변마다 그 변을 둘러싼 칸 4개의 꼭짓점으로 사각형 (안 → 밖 방향이 바깥 노멀이 되게 감음)
  const idx = [];
  const quad = (a, b, cc, d, flip) => { if (flip) idx.push(a, cc, b, a, d, cc); else idx.push(a, b, cc, a, cc, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const inside = field[at(i, j, k)] > 0;
    if (inside !== (field[at(i + 1, j, k)] > 0)) quad(cellV[cell(i, j - 1, k - 1)], cellV[cell(i, j, k - 1)], cellV[cell(i, j, k)], cellV[cell(i, j - 1, k)], !inside);
    if (inside !== (field[at(i, j + 1, k)] > 0)) quad(cellV[cell(i - 1, j, k - 1)], cellV[cell(i - 1, j, k)], cellV[cell(i, j, k)], cellV[cell(i, j, k - 1)], !inside);
    if (inside !== (field[at(i, j, k + 1)] > 0)) quad(cellV[cell(i - 1, j - 1, k)], cellV[cell(i, j - 1, k)], cellV[cell(i, j, k)], cellV[cell(i - 1, j, k)], !inside);
  }
  if (!idx.length) throw new Error('two-view-empty');
  taubin(pos, idx, SMOOTH_ROUNDS);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.translate(0, -geometry.boundingBox.min.y, 0);
  geometry.computeBoundingBox();
  const count = pos.length / 3, P = geometry.attributes.position, N = geometry.attributes.normal;
  const uv = new Float32Array(count * 2), sideUv = new Float32Array(count * 2), fw = new Float32Array(count), sw = new Float32Array(count), rw = new Float32Array(count);
  const inset = sideInset && side.paint?.mask ? sideInsetUv(side.paint) : null;
  for (let v = 0; v < count; v++) {
    const x = P.getX(v), y = P.getY(v), z = P.getZ(v);
    uv[v * 2] = x / W + 0.5; uv[v * 2 + 1] = 1 - y / H;
    sideUv[v * 2] = inset ? inset(0.5 - z / L, 1 - y / H) : 0.5 - z / L; sideUv[v * 2 + 1] = 1 - y / H;
    const r = roof ? smooth(ROOF[0], ROOF[1], N.getY(v)) : 0, keep = 1 - r;
    const f0 = smooth(FACE[0], FACE[1], N.getZ(v)), f = f0 * keep, s = smooth(FACE[0], FACE[1], Math.abs(N.getX(v))) * (inset ? 1 - f0 : 1) * keep, t = f + s;
    fw[v] = t > keep ? (f / t) * keep : f; sw[v] = t > keep ? (s / t) * keep : s; rw[v] = r;   // 뒷면 = 1 − 앞 − 옆 − 지붕 ≥ 0
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('aSideUv', new THREE.BufferAttribute(sideUv, 2));
  geometry.setAttribute('aFrontW', new THREE.BufferAttribute(fw, 1));
  geometry.setAttribute('aSideW', new THREE.BufferAttribute(sw, 1));
  geometry.setAttribute('aRoofW', new THREE.BufferAttribute(rw, 1));
  return { geometry, size: { width: W, height: H, length: L } };
}

const SIDE_INSET = 0.04;   // 옆 그림 끝에서 이만큼(그림 가로 대비, 최소 2칸) 안쪽부터 읽음 (테두리 굵기 BORDER_RING 과 같은 값)

/**
 * 옆 칠 재료 → (u, v) → 안쪽으로 당긴 u. 텍스처 줄(v)마다 실루엣 칸의 처음 · 끝에서 SIDE_INSET 만큼 들어간 범위로 자른다
 *  (줄이 비었으면 가장 가까운 칸이 있는 줄, 줄이 그만큼 넓지 않으면 그 줄 가운데)
 */
export function sideInsetUv(paint) {
  const { width: w, height: h, mask } = paint, lo = new Float32Array(h), hi = new Float32Array(h), has = new Uint8Array(h);
  const m = Math.max(2, Math.round(w * SIDE_INSET));
  for (let r = 0; r < h; r++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (mask[r * w + x]) { if (a < 0) a = x; b = x; }
    if (a < 0) continue;
    has[r] = 1;
    const l = a + m, u = b - m;
    if (l <= u) { lo[r] = (l + 0.5) / w; hi[r] = (u + 0.5) / w; } else { lo[r] = hi[r] = (a + b + 1) / 2 / w; }
  }
  // 빈 줄 = 가장 가까운 칸 있는 줄 (위 · 아래로 번짐)
  const rows = [...has.keys()].filter((r) => has[r]);
  if (!rows.length) return (u) => u;
  for (let r = 0, k = 0; r < h; r++) {
    while (k + 1 < rows.length && Math.abs(rows[k + 1] - r) <= Math.abs(rows[k] - r)) k++;
    if (!has[r]) { lo[r] = lo[rows[k]]; hi[r] = hi[rows[k]]; }
  }
  return (u, v) => { const r = Math.min(h - 1, Math.max(0, Math.floor(v * h))); return Math.min(hi[r], Math.max(lo[r], u)); };
}

/**
 * 지붕 줄: 옆 그림 세로줄(x)마다 가장 위의 "안쪽 칠" 칸의 줄 번호 (Int32Array(width))
 *  안쪽 칠 = 실루엣 칸 중 바깥 테두리 선(outerBorder)이 아닌 칸 — 새 차는 이미 테두리를 뺀 재료라 띠가 없고,
 *  예전 저장본(테두리 그대로)도 여기서 띠를 건너뛴다. 그 줄에 안쪽 칠이 없으면 가장 위 실루엣 칸, 실루엣이 없는 줄은 가장 가까운 줄
 */
export function roofRows(paint) {
  const { width: w, height: h, mask } = paint, rows = new Int32Array(w).fill(-1);
  if (!mask) return rows.fill(0);
  const band = outerBorder(paint);
  for (let x = 0; x < w; x++) {
    let first = -1;
    for (let y = 0; y < h; y++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      if (first < 0) first = y;
      if (!band || !band[i]) { rows[x] = y; break; }
    }
    if (rows[x] < 0) rows[x] = first;
  }
  const cols = [...rows.keys()].filter((x) => rows[x] >= 0);
  if (!cols.length) return rows.fill(0);
  const out = Int32Array.from(rows);
  for (let x = 0, k = 0; x < w; x++) {
    while (k + 1 < cols.length && Math.abs(cols[k + 1] - x) <= Math.abs(cols[k] - x)) k++;
    if (rows[x] < 0) out[x] = rows[cols[k]];
  }
  return out;
}

/** 지붕 텍스처 다시 그림: 옆 텍스처(RGBA)의 (지붕 줄, x) 칸을 그대로 옮긴다 (꾸미기 영역 색 · 무늬가 같이 먹음) */
export function paintRoof(rows, sidePx, w, out) {
  for (let x = 0; x < w; x++) { const j = (rows[x] * w + x) * 4; out[x * 4] = sidePx[j]; out[x * 4 + 1] = sidePx[j + 1]; out[x * 4 + 2] = sidePx[j + 2]; out[x * 4 + 3] = 255; }
  return out;
}

const PICK = ['front', 'side', 'roof', 'back'];
/**
 * 미리보기에서 누른 곳 → 영역 번호 (앞 영역 번호로). 그 점에서 가장 무게가 큰 그림의 칸을 읽는다
 *  face = 맞은 삼각형 { a, b, c } · uv = 앞 그림 uv (맞은 점) · bary = 무게중심 좌표 [3] (없으면 세 꼭짓점 평균)
 *  반환 { kind: 'front' | 'side' | 'roof' | 'back', region }
 */
export function twoViewRegionAt(model, face, uv, bary = [1 / 3, 1 / 3, 1 / 3]) {
  const A = model.mesh.geometry.attributes, vs = [face.a, face.b, face.c];
  const at = (attr, comp = 0) => (attr ? vs.reduce((sum, v, k) => sum + attr.getComponent(v, comp) * bary[k], 0) : 0);
  const f = at(A.aFrontW), s = at(A.aSideW), r = model.roofRows ? at(A.aRoofW) : 0, w = [f, s, r, 1 - f - s - r];
  const kind = PICK[w.indexOf(Math.max(...w))];
  const cell = (p, u, v) => p.labels[Math.min(p.height - 1, Math.max(0, Math.floor(v * p.height))) * p.width + Math.min(p.width - 1, Math.max(0, Math.floor(u * p.width)))];
  const su = at(A.aSideUv, 0), sv = at(A.aSideUv, 1);
  if (kind === 'front') return { kind, region: cell(model.paint, uv.x, uv.y) };
  if (kind === 'back') return { kind, region: cell(model.back, uv.x, uv.y) };
  if (kind === 'side') return { kind, region: cell(model.sideFront, su, sv) };
  const p = model.sideFront, x = Math.min(p.width - 1, Math.max(0, Math.floor(su * p.width)));
  return { kind, region: p.labels[model.roofRows[x] * p.width + x] };
}

/** 격자 (nx × ny, 줄 j 마다 i) 의 값을 좌우 거울 값과 평균 (제자리). 격자가 x=0 을 가운데로 둘 때 좌우 대칭 */
export function mirrorAverage(d, nx, ny) {
  for (let j = 0; j < ny; j++) for (let i = 0, k = nx - 1; i < k; i++, k--) {
    const a = j * nx + i, b = j * nx + k, m = (d[a] + d[b]) / 2;
    d[a] = m; d[b] = m;
  }
  return d;
}

// 이웃 평균으로 다듬기: λ 로 당기고 μ 로 되밀어 몸이 줄지 않게 (pos 를 제자리에서 고침)
function taubin(pos, idx, rounds) {
  const n = pos.length / 3, nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + (e + 1) % 3]; nb[a].add(b); nb[b].add(a); }
  const lists = nb.map((s) => [...s]), tmp = new Float32Array(pos.length);
  for (let r = 0; r < rounds * 2; r++) {
    const f = TAUBIN[r % 2];
    for (let v = 0; v < n; v++) {
      const L = lists[v];
      let x = 0, y = 0, z = 0;
      for (const u of L) { x += pos[u * 3]; y += pos[u * 3 + 1]; z += pos[u * 3 + 2]; }
      const k = L.length || 1;
      tmp[v * 3] = pos[v * 3] + f * (x / k - pos[v * 3]);
      tmp[v * 3 + 1] = pos[v * 3 + 1] + f * (y / k - pos[v * 3 + 1]);
      tmp[v * 3 + 2] = pos[v * 3 + 2] + f * (z / k - pos[v * 3 + 2]);
    }
    for (let i = 0; i < pos.length; i++) pos[i] = tmp[i];
  }
}

/** 옆 그림 영역 → 앞 그림 영역 중 원래 색이 가장 가까운 것 (꾸미기 영역 색이 옆 그림에도 먹게) */
export function sideRegionMap(sidePaint, frontPaint) {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return sidePaint.regions.map((r) => {
    const a = rgb(r.color);
    let best = 0, bd = Infinity;
    for (const f of frontPaint.regions) {
      const b = rgb(f.color), d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
      if (d < bd) { bd = d; best = f.id; }
    }
    return best;
  });
}

/** 옆 그림을 앞 그림 영역 번호로 바꾼 칠 재료 (composeLook 에 그대로) */
export function sideAsFront(sidePaint, frontPaint) {
  const map = sideRegionMap(sidePaint, frontPaint);
  return { ...sidePaint, regions: frontPaint.regions, labels: Int16Array.from(sidePaint.labels, (l) => map[l] ?? 0) };
}

/** 그림들을 면 방향 무게로 섞는 툰 재질 (map = 앞 그림 · uSideMap = 옆 그림 · uBackMap = 뒷면 색 · uRoofMap = 지붕, 없으면 뒷면 · 무게 0) */
export function threeWayMat(map, sideMap, backMap, roofMap = backMap) {
  const m = finishMat({ map });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    sh.uniforms.uSideMap = { value: sideMap };
    sh.uniforms.uBackMap = { value: backMap };
    sh.uniforms.uRoofMap = { value: roofMap };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSideUv;\nattribute float aFrontW;\nattribute float aSideW;\nattribute float aRoofW;\nvarying vec2 vSideUv;\nvarying float vFrontW;\nvarying float vSideW;\nvarying float vRoofW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSideUv = aSideUv; vFrontW = aFrontW; vSideW = aSideW; vRoofW = aRoofW;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uSideMap;\nuniform sampler2D uBackMap;\nuniform sampler2D uRoofMap;\nvarying vec2 vSideUv;\nvarying float vFrontW;\nvarying float vSideW;\nvarying float vRoofW;')
      .replace('#include <map_fragment>', `#ifdef USE_MAP
        vec4 siF = texture2D( map, vMapUv ), siS = texture2D( uSideMap, vSideUv ), siB = texture2D( uBackMap, vMapUv ), siR = texture2D( uRoofMap, vec2( vSideUv.x, 0.5 ) );
        diffuseColor *= siF * vFrontW + siS * vSideW + siR * vRoofW + siB * max( 0.0, 1.0 - vFrontW - vSideW - vRoofW );
      #endif`);
  };
  m.customProgramCacheKey = () => 'seoulisland-toon-finish-three-way-roof';
  return m;
}

/**
 * 두 장 몸 Mesh. front/side: { parts, aspect, paint } · texture = 앞 그림 텍스처(꾸미기가 다시 그림)
 * 반환 { mesh, back, sideTexture, backTexture, sideFront(앞 영역 번호로 바꾼 옆 칠 재료), roofRows · roofTexture(지붕 · 없으면 null), size }
 * 지붕은 roof(기본 = symmetric · 차고 차 · 탈것)일 때만. 저장본도 열 때마다 여기서 다시 만들어지므로 같이 바뀐다
 */
export function twoViewBody(front, side, texture, { puff = 'normal', thickness = 1, symmetric = false, roof = symmetric } = {}) {
  const { geometry, size } = twoViewGeometry(front, side, { puff, thickness, symmetric, roof });
  const back = { ...front.paint, labels: backLabels(front.paint) };
  const sideFront = sideAsFront(side.paint, front.paint);
  const backTexture = makeTexture(new Uint8ClampedArray(front.paint.width * front.paint.height * 4), front.paint.width, front.paint.height);
  const sideTexture = makeTexture(new Uint8ClampedArray(side.paint.width * side.paint.height * 4), side.paint.width, side.paint.height);
  const rows = roof ? roofRows(side.paint) : null;
  const roofTexture = rows ? makeTexture(new Uint8ClampedArray(side.paint.width * 4), side.paint.width, 1) : null;
  const mesh = new THREE.Mesh(geometry, threeWayMat(texture, sideTexture, backTexture, roofTexture ?? backTexture));
  mesh.castShadow = true;
  mesh.userData.meshTag = 'body';
  return { mesh, back, sideFront, sideTexture, backTexture, roofRows: rows, roofTexture, size };
}

/** 꾸미기 → 앞 · 옆 · 뒷면 · 지붕 텍스처 (스티커는 앞 그림에만 · 지붕은 옆 텍스처에서 옮김) */
export function applyTwoViewLook(model, look, stock) {
  composeLook(model.paint, look, stock, model.texture.image.data);
  composeLook(model.sideFront, { ...look, stickers: [] }, undefined, model.sideTexture.image.data);
  composeLook(model.back, { ...look, stickers: [] }, undefined, model.backTexture.image.data);
  model.texture.needsUpdate = true; model.sideTexture.needsUpdate = true; model.backTexture.needsUpdate = true;
  if (model.roofTexture && model.roofRows) { paintRoof(model.roofRows, model.sideTexture.image.data, model.sideFront.width, model.roofTexture.image.data); model.roofTexture.needsUpdate = true; }
  applyFinish(model.mesh.material, look.finish);
}

