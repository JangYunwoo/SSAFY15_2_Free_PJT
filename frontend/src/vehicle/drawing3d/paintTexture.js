// ============================================================
//  실루엣 탈것의 "옆면 그림" 텍스처 (DOM 없이 RGBA 배열로)
//  - 원본 그림을 crop 상자만큼 잘라 쓰고, 배경 칸은 가까운 전경 색으로 번지게(bleed) 채운다
//    → 두께 면(그림에 없는 면)이 윤곽선 색으로 자연스럽게 이어진다
//  - 동글서울 그림체: 색을 몇 가지로 모으고(k-means) 각 색을 soft() 파스텔로. 영역(region) = 모은 색 하나
//    꾸미기(look.js)가 영역별로 색을 바꿀 수 있게 칸마다 영역 번호(labels)를 같이 돌려준다
// ============================================================
import * as THREE from 'three';
import { soft } from '../../game/toon.js';

export const MAX_REGIONS = 6;
export const TEX_MAX = 256;

const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const _c = new THREE.Color();
export const softRgb = (rgb) => { soft(hex(...rgb), _c); return [_c.r * 255, _c.g * 255, _c.b * 255].map(Math.round); };

/** 전경 칸 색을 k 개로 모은다 (결정적: 시작점은 밝기 순 분위수). 반환 { centers:[[r,g,b]], assign(Int16, 배경 -1) } */
export function quantize(img, mask, k = MAX_REGIONS) {
  const { data } = img, idx = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) idx.push(i);
  const assign = new Int16Array(mask.length).fill(-1);
  if (!idx.length) return { centers: [], assign };
  const lum = (i) => data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  const sorted = idx.slice().sort((a, b) => lum(a) - lum(b));
  let centers = [];
  for (let j = 0; j < k; j++) { const i = sorted[Math.floor((j + 0.5) * sorted.length / k)]; centers.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]); }
  for (let iter = 0; iter < 8; iter++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const i of idx) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = (data[i * 4] - centers[c][0]) ** 2 + (data[i * 4 + 1] - centers[c][1]) ** 2 + (data[i * 4 + 2] - centers[c][2]) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      assign[i] = best;
      const s = sum[best]; s[0] += data[i * 4]; s[1] += data[i * 4 + 1]; s[2] += data[i * 4 + 2]; s[3]++;
    }
    centers = centers.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  // 너무 가까운 색끼리 합치고, 칸이 1% 도 안 되는 색은 가장 가까운 색에 넣는다 → 영역 수가 그림마다 알맞게
  const count = centers.map(() => 0);
  for (const i of idx) count[assign[i]]++;
  const alive = [];
  for (let c = 0; c < centers.length; c++) {
    if (count[c] < idx.length * 0.01) continue;
    const twin = alive.find((a) => (centers[a][0] - centers[c][0]) ** 2 + (centers[a][1] - centers[c][1]) ** 2 + (centers[a][2] - centers[c][2]) ** 2 < 24 ** 2);
    if (twin === undefined) alive.push(c);
  }
  if (!alive.length) alive.push(count.indexOf(Math.max(...count)));
  const remap = centers.map((c) => {
    let best = 0, bd = Infinity;
    alive.forEach((a, j) => { const d = (centers[a][0] - c[0]) ** 2 + (centers[a][1] - c[1]) ** 2 + (centers[a][2] - c[2]) ** 2; if (d < bd) { bd = d; best = j; } });
    return best;
  });
  for (const i of idx) assign[i] = remap[assign[i]];
  // 영역 순서: 넓은 영역부터 (영역 0 = 몸통 대표색)
  const area = alive.map(() => 0);
  for (const i of idx) area[assign[i]]++;
  const order = alive.map((_, j) => j).sort((a, b) => area[b] - area[a]);
  const rank = []; order.forEach((j, r) => { rank[j] = r; });
  for (const i of idx) assign[i] = rank[assign[i]];
  return { centers: order.map((j) => centers[alive[j]].map(Math.round)), assign };
}

/**
 * 실루엣 → 텍스처 재료
 * 반환 { width, height, labels(Int16, 칸마다 영역 번호, 빈 칸도 가장 가까운 영역으로 번짐), regions:[{ id, color(원래 색 hex), soft(파스텔 hex) }] }
 */
export function buildPaintSource(sil, original = sil.image) {
  const { image, crop, solid } = sil;
  const [x0, y0, x1, y1] = crop, cw = x1 - x0, ch = y1 - y0, W = image.width;
  // 색 모으기는 작업 격자(작고 빠름)에서: crop 만 떼어 낸 그림과 몸통(구멍 메운) 마스크
  const data = new Uint8ClampedArray(cw * ch * 4), cmask = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const s = ((y + y0) * W + (x + x0)), d = y * cw + x;
    data.set(image.data.subarray(s * 4, s * 4 + 4), d * 4);
    cmask[d] = solid[s];
  }
  const { centers } = quantize({ width: cw, height: ch, data }, cmask);

  // 텍스처는 원본에서 다시 뽑는다 (작업 격자 192칸이면 가는 선이 뭉개짐) · 긴 변 TEX_MAX
  const k = original.width / image.width;                 // 원본 칸 / 격자 칸
  const ox0 = x0 * k, oy0 = y0 * k, ow = cw * k, oh = ch * k;
  const t = Math.min(1, TEX_MAX / Math.max(ow, oh));
  const w = Math.max(2, Math.round(ow * t)), h = Math.max(2, Math.round(oh * t));
  const assign = new Int16Array(w * h).fill(-1), mask = new Uint8Array(w * h), od = original.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = Math.min(cw - 1, Math.floor(x / w * cw)), gy = Math.min(ch - 1, Math.floor(y / h * ch));
    if (!cmask[gy * cw + gx]) continue;
    const sx = Math.min(original.width - 1, Math.floor(ox0 + (x + 0.5) / t)), sy = Math.min(original.height - 1, Math.floor(oy0 + (y + 0.5) / t));
    const i = (sy * original.width + sx) * 4, d = y * w + x;
    mask[d] = 1;
    // 투명 칸(투명 PNG 의 몸통 안쪽)은 가장 넓은 영역 색으로
    if (od[i + 3] < 16) { assign[d] = 0; continue; }
    let best = 0, bd = Infinity;
    for (let c = 0; c < centers.length; c++) {
      const dd = (od[i] - centers[c][0]) ** 2 + (od[i + 1] - centers[c][1]) ** 2 + (od[i + 2] - centers[c][2]) ** 2;
      if (dd < bd) { bd = dd; best = c; }
    }
    assign[d] = best;
  }
  const labels = bleed(assign, w, h);
  const regions = centers.map((rgb, id) => ({ id, color: hex(...rgb), soft: hex(...softRgb(rgb)) }));
  const dark = centers.map(([r, g, b]) => r * 0.3 + g * 0.59 + b * 0.11 < 70);
  return { width: w, height: h, labels, mask, regions, edge: edgeRegion(assign, mask, w, h, dark) };
}

/**
 * 두께 면 색으로 쓸 영역: 몸통 가장자리 칸에서 가장 많은 영역.
 * 아주 어두운 영역(검은 윤곽선)은 건너뛴다: 1m 넘는 두께 면이 전부 검으면 그림의 몸통 색이 사라져 보인다
 */
export function edgeRegion(assign, mask, w, h, dark = []) {
  // 몸통의 8% 도 안 되는 영역은 후보가 아니다: 윤곽선과 배경 사이 번진 회색 같은 경계 띠
  const area = new Map();
  let total = 0;
  for (let i = 0; i < assign.length; i++) if (mask[i] && assign[i] >= 0) { area.set(assign[i], (area.get(assign[i]) ?? 0) + 1); total++; }
  const small = (id) => (area.get(id) ?? 0) < total * 0.08;
  const count = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i] || assign[i] < 0) continue;
    const border = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w];
    if (border) count.set(assign[i], (count.get(assign[i]) ?? 0) + 1);
  }
  let best = -1, n = -1;
  for (const [id, c] of count) if (!dark[id] && !small(id) && c > n) { n = c; best = id; }
  if (best >= 0) return best;
  // 가장자리가 전부 어두우면: 어둡지 않은 영역 중 가장 넓은 것(영역 0 부터 넓은 순), 그것도 없으면 0
  const light = dark.findIndex((d) => !d);
  return light >= 0 ? light : 0;
}

// 배경 칸(-1)을 가까운 전경 영역으로 채운다 (BFS). 텍스처 가장자리 번짐 · 두께 면 색
function bleed(assign, w, h) {
  const out = Int16Array.from(assign), queue = [];
  for (let i = 0; i < out.length; i++) if (out[i] >= 0) queue.push(i);
  for (let q = 0; q < queue.length; q++) {
    const p = queue[q], x = p % w;
    for (const n of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < out.length - w ? p + w : -1]) {
      if (n >= 0 && out[n] < 0) { out[n] = out[p]; queue.push(n); }
    }
  }
  if (out[0] < 0) out.fill(0);
  return out;
}

const FILL_RING = 0.03;   // 테두리 선 굵기로 보는 깊이 (텍스처 긴 변 대비, 최소 2칸)

/**
 * 좌우 대칭 몸용 칠 재료: 실루엣 밖 칸(mask 0)을 가장 가까운 "안쪽 칠" 영역으로 채운다 (안쪽 칸은 그대로)
 *  대칭으로 넓어진 자리는 바탕이던 칸을 읽게 되는데, 그 칸이 테두리 선 색으로 번져 있으면 몸에 선 색이 묻는다
 *  안쪽 칠 = 실루엣 가장자리에서 FILL_RING 칸 넘게 들어간 · 어둡지 않은 칸 (없으면 어둡지 않은 칸 → 실루엣 칸 모두)
 *  같은 입력 = 같은 결과 · 두 번 해도 같다 (안쪽 칸만 씨앗이라)
 */
export function fillOutside(paint) {
  const { width: w, height: h, labels, mask, regions } = paint, n = labels.length;
  if (!mask) return paint;
  const dark = regions.map((r) => { const [cr, cg, cb] = [1, 3, 5].map((i) => parseInt(r.color.slice(i, i + 2), 16)); return cr * 0.3 + cg * 0.59 + cb * 0.11 < 70; });
  // 실루엣 가장자리에서 들어간 깊이 (4 이웃 걸음, 그림 밖 = 0)
  const depth = new Int32Array(n).fill(-1), q = [];
  for (let i = 0; i < n; i++) {
    const x = i % w, y = (i / w) | 0;
    if (!mask[i]) { depth[i] = 0; q.push(i); } else if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { depth[i] = 1; q.push(i); }
  }
  const near = (p, x) => [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1];
  for (let k = 0; k < q.length; k++) {
    const p = q[k];
    for (const m of near(p, p % w)) if (m >= 0 && depth[m] < 0) { depth[m] = depth[p] + 1; q.push(m); }
  }
  const ring = Math.max(2, Math.round(Math.max(w, h) * FILL_RING));
  const tries = [(i) => mask[i] && depth[i] > ring && !dark[labels[i]], (i) => mask[i] && !dark[labels[i]], (i) => mask[i]];
  for (const seed of tries) {
    const out = new Int16Array(n).fill(-1), queue = [];
    for (let i = 0; i < n; i++) if (seed(i)) { out[i] = labels[i]; queue.push(i); }
    if (!queue.length) continue;
    for (let k = 0; k < queue.length; k++) {
      const p = queue[k];
      for (const m of near(p, p % w)) if (m >= 0 && out[m] < 0) { out[m] = out[p]; queue.push(m); }
    }
    const filled = Int16Array.from(labels);
    for (let i = 0; i < n; i++) if (!mask[i]) filled[i] = out[i];
    return { ...paint, labels: filled };
  }
  return paint;
}

/** RGBA → three 텍스처 (DataTexture: node 테스트에서도 만들어짐). 첫 줄 = 그림 위쪽 */
export function makeTexture(px, w, h) {
  const tex = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}
