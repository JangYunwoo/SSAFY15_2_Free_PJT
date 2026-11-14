// ============================================================
//  실루엣 탈것의 "옆면 그림" 텍스처 (DOM 없이 RGBA 배열로)
//  - 원본 그림을 crop 상자만큼 잘라 쓰고, 배경 칸은 가까운 전경 색으로 번지게(bleed) 채운다
//    → 두께 면(그림에 없는 면)이 윤곽선 색으로 자연스럽게 이어진다
//  - 동글서울 그림체: 색을 몇 가지로 모으고(k-means) 각 색을 soft() 파스텔로. 영역(region) = 모은 색 하나
//    꾸미기(look.js)가 영역별로 색을 바꿀 수 있게 칸마다 영역 번호(labels)를 같이 돌려준다
// ============================================================
import * as THREE from 'three';
import { soft } from '../../game/toon.js';
import { borderColor } from './silhouette.js';

export const MAX_REGIONS = 12;   // 서버 DrawnVehicleRules.MAX_REGIONS 와 같은 값 (6 → 12: 사진 색을 덜 뭉갠다 · 예전 6색 문서도 그대로 열린다)
export const TEX_MAX = 256;

const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const _c = new THREE.Color();
export const softRgb = (rgb) => { soft(hex(...rgb), _c); return [_c.r * 255, _c.g * 255, _c.b * 255].map(Math.round); };

const SPLIT_STD = 10;      // 한 통의 색 흩어짐(표준편차)이 이보다 작으면 더 나누지 않는다 → 단색 그림은 씨앗이 적다
const TWIN = 24;           // 이보다 가까운 두 색은 한 색 (RGB 거리)
const MIN_SHARE = 0.01;    // 몸통의 1% 도 안 되는 색은 가장 가까운 색에 넣는다
const BLEND_EDGE = 0.5;    // 칸의 이만큼 넘게가 다른 색 · 그림 밖과 맞닿으면 "얇은 띠"
const BLEND_SHARE = 0.06;  // 흐린 경계 띠로 볼 수 있는 가장 큰 넓이 (몸통 대비)
const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

// 씨앗: median cut — 색이 가장 흩어진 통을 가장 넓은 채널의 가운데 값으로 나눈다 (결정적). 다 고르면 그만
function seeds(data, idx, k) {
  const stat = (box) => {
    const s = [0, 0, 0], q = [0, 0, 0];
    for (const i of box) for (let c = 0; c < 3; c++) { const v = data[i * 4 + c]; s[c] += v; q[c] += v * v; }
    const n = box.length, mean = s.map((v) => v / n), vr = q.map((v, c) => Math.max(0, v / n - mean[c] ** 2));
    const ch = vr.indexOf(Math.max(...vr));
    return { box, mean, ch, sse: (vr[0] + vr[1] + vr[2]) * n, std: Math.sqrt(vr[ch]) };
  };
  const boxes = [stat(idx)];
  while (boxes.length < k) {
    let at = -1;
    boxes.forEach((b, j) => { if (b.box.length > 1 && b.std >= SPLIT_STD && (at < 0 || b.sse > boxes[at].sse)) at = j; });
    if (at < 0) break;
    const { box, ch } = boxes[at];
    const sorted = box.slice().sort((a, b) => data[a * 4 + ch] - data[b * 4 + ch] || a - b);
    const half = sorted.length >> 1;
    boxes.splice(at, 1, stat(sorted.slice(0, half)), stat(sorted.slice(half)));
  }
  return boxes.map((b) => b.mean);
}

/**
 * 전경 칸 색을 최대 k 개로 모은다 (결정적: median cut 씨앗 → k-means). 반환 { centers:[[r,g,b]], assign(Int16, 배경 -1) }
 *  - 흐린 경계 띠(선 가장자리 안티에일리어싱 · 그림과 바탕 사이 번진 칸)는 새 색이 되지 않는다:
 *    두 색(또는 색과 바탕 background) 사이 섞인 색이고 · 얇고(칸 대부분이 경계) · 좁으면 가까운 쪽 색에 넣는다
 *  - 너무 가까운 색은 합치고, 1% 도 안 되는 색은 가장 가까운 색에 넣는다 → 손그림은 그린 색 수만큼, 사진은 k 개까지
 */
export function quantize(img, mask, k = MAX_REGIONS, { background = null } = {}) {
  const { data, width: w } = img, idx = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) idx.push(i);
  const assign = new Int16Array(mask.length).fill(-1);
  if (!idx.length) return { centers: [], assign };
  const px = (i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
  let centers = seeds(data, idx, k);
  const nearest = (p, list) => { let best = 0, bd = Infinity; list.forEach((c, j) => { const d = d2(p, c); if (d < bd) { bd = d; best = j; } }); return best; };
  for (let iter = 0; iter < 8; iter++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const i of idx) {
      const best = nearest(px(i), centers);
      assign[i] = best;
      const s = sum[best]; s[0] += data[i * 4]; s[1] += data[i * 4 + 1]; s[2] += data[i * 4 + 2]; s[3]++;
    }
    centers = centers.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  // 산 색 목록 alive (centers 번호). 칸 옮기기 = assign 을 바꾸고 그 색 중심은 그대로 둔다
  let alive = centers.map((_, j) => j);
  const count = () => { const n = centers.map(() => 0); for (const i of idx) n[assign[i]]++; return n; };
  const moveAll = (from) => { alive = alive.filter((a) => a !== from); for (const i of idx) if (assign[i] === from) assign[i] = alive[nearest(px(i), alive.map((a) => centers[a]))]; };
  // 1) 흐린 경계 띠: 넓이가 작은 색부터. 섞인 색 = 두 끝(다른 색 · 바탕) 사이 선분 가까이 (양 끝 8% 안쪽)
  const h = mask.length / w;
  const isBlend = (p) => {
    const ends = alive.map((a) => centers[a]).filter((c) => c !== p);
    if (background) ends.push(background);
    for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) {
      const A = ends[a], B = ends[b], ab = d2(A, B);
      if (ab < TWIN ** 2) continue;
      const t = ((p[0] - A[0]) * (B[0] - A[0]) + (p[1] - A[1]) * (B[1] - A[1]) + (p[2] - A[2]) * (B[2] - A[2])) / ab;
      if (t < 0.08 || t > 0.92) continue;
      if (d2(p, [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]) <= Math.max(20, 0.15 * Math.sqrt(ab)) ** 2) return true;
    }
    return false;
  };
  for (let changed = true; changed && alive.length > 1;) {
    changed = false;
    const n = count(), edge = centers.map(() => 0);
    for (const i of idx) {
      const c = assign[i], x = i % w, y = (i / w) | 0;
      if ((x > 0 ? assign[i - 1] !== c : true) || (x < w - 1 ? assign[i + 1] !== c : true) || (y > 0 ? assign[i - w] !== c : true) || (y < h - 1 ? assign[i + w] !== c : true)) edge[c]++;
    }
    for (const c of alive.slice().sort((a, b) => n[a] - n[b] || a - b)) {
      if (!n[c] || n[c] > idx.length * BLEND_SHARE || edge[c] < n[c] * BLEND_EDGE || !isBlend(centers[c])) continue;
      moveAll(c); changed = true; break;
    }
  }
  // 2) 1% 미만인 색 → 가장 가까운 색 (작은 것부터) · 3) 가까운 두 색 → 넓은 쪽으로 (가장 가까운 쌍부터)
  for (let n = count(), c; alive.length > 1 && (c = alive.filter((a) => n[a] < idx.length * MIN_SHARE).sort((a, b) => n[a] - n[b] || a - b)[0]) !== undefined; n = count()) moveAll(c);
  for (;;) {
    let pair = null, pd = TWIN ** 2;
    for (let a = 0; a < alive.length; a++) for (let b = a + 1; b < alive.length; b++) { const d = d2(centers[alive[a]], centers[alive[b]]); if (d < pd) { pd = d; pair = [alive[a], alive[b]]; } }
    if (!pair) break;
    const n = count(), [a, b] = pair, keep = n[a] >= n[b] ? a : b, drop = keep === a ? b : a;
    for (const i of idx) if (assign[i] === drop) assign[i] = keep;
    alive = alive.filter((x) => x !== drop);
  }
  // 산 색 = k-means 중심 그대로 (합쳐 넣은 흐린 칸에 끌려가지 않게) · 영역 순서: 넓은 영역부터 (영역 0 = 몸통 대표색)
  const n = count();
  const order = alive.filter((a) => n[a] > 0).sort((a, b) => n[b] - n[a] || a - b);
  const rank = new Map(order.map((a, r) => [a, r]));
  for (const i of idx) assign[i] = rank.get(assign[i]);
  return { centers: order.map((a) => centers[a].map(Math.round)), assign };
}

/**
 * 실루엣 → 텍스처 재료
 * 반환 { width, height, labels(Int16, 칸마다 영역 번호, 빈 칸도 가장 가까운 영역으로 번짐), regions:[{ id, color(원래 색 hex), soft(파스텔 hex) }] }
 * stripBorder(차고의 차 · 탈것 새로 만들기만): 바깥 테두리 선을 색에서 뺀다 (stripOuterBorder · 보트는 안 넘김)
 */
export function buildPaintSource(sil, original = sil.image, { stripBorder = false } = {}) {
  const { image, crop, solid } = sil;
  const [x0, y0, x1, y1] = crop, cw = x1 - x0, ch = y1 - y0, W = image.width;
  // 몸통(구멍 메운) 마스크는 작업 격자에서, 색은 원본에서 뽑는다 (작업 격자 192칸이면 가는 선 · 작은 무늬가 뭉개짐) · 긴 변 TEX_MAX
  const k = original.width / image.width;                 // 원본 칸 / 격자 칸
  const ox0 = x0 * k, oy0 = y0 * k, ow = cw * k, oh = ch * k;
  const t = Math.min(1, TEX_MAX / Math.max(ow, oh));
  const w = Math.max(2, Math.round(ow * t)), h = Math.max(2, Math.round(oh * t));
  const mask = new Uint8Array(w * h), qmask = new Uint8Array(w * h), data = new Uint8ClampedArray(w * h * 4), od = original.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = Math.min(cw - 1, Math.floor(x / w * cw)), gy = Math.min(ch - 1, Math.floor(y / h * ch));
    if (!solid[(gy + y0) * W + gx + x0]) continue;
    const sx = Math.min(original.width - 1, Math.floor(ox0 + (x + 0.5) / t)), sy = Math.min(original.height - 1, Math.floor(oy0 + (y + 0.5) / t));
    const i = (sy * original.width + sx) * 4, d = y * w + x;
    mask[d] = 1;
    data.set(od.subarray(i, i + 4), d * 4);
    qmask[d] = od[i + 3] >= 16 ? 1 : 0;
  }
  // 실루엣 가장자리 몇 칸 안에서 바탕색을 읽은 칸 = 작업 격자 칸이 걸친 바탕 (그림 색이 아니다) → 색 모으기에서 빼고 이웃 색으로
  const bg = borderColor(image);
  const fringe = bg ? edgeDepth(mask, w, h, Math.max(2, Math.ceil(w / cw) + 1)) : null;
  if (fringe) for (let d = 0; d < mask.length; d++) if (qmask[d] && fringe[d] && d2([data[d * 4], data[d * 4 + 1], data[d * 4 + 2]], bg) <= PAPER_DIST ** 2) qmask[d] = 2;
  const keep = Uint8Array.from(qmask, (v) => (v === 1 ? 1 : 0));
  // 색 모으기는 텍스처 칸 그대로 (칸마다 영역 번호도 여기서). 투명 칸(투명 PNG 의 몸통 안쪽)은 가장 넓은 영역 색으로
  const { centers, assign } = quantize({ width: w, height: h, data }, keep.some((v) => v) ? keep : Uint8Array.from(qmask, (v) => (v ? 1 : 0)), MAX_REGIONS, { background: bg });
  for (let d = 0; d < mask.length; d++) if (mask[d] && !qmask[d]) assign[d] = 0;
  // 바탕을 읽은 가장자리 칸: 종이색 영역(선만 그린 그림의 안쪽)이 있으면 그 색, 없으면 이웃 칸 색
  const paperId = bg ? centers.findIndex((c) => d2(c, bg) <= PAPER_DIST ** 2) : -1;
  if (paperId >= 0) for (let d = 0; d < mask.length; d++) if (qmask[d] === 2) assign[d] = paperId;
  fillFrom(assign, mask, w);
  despeckle(assign, mask, w);
  if (!centers.length) centers.push([255, 255, 255]);
  const labels = bleed(assign, w, h);
  const regions = centers.map((rgb, id) => ({ id, color: hex(...rgb), soft: hex(...softRgb(rgb)) }));
  const dark = centers.map(([r, g, b]) => r * 0.3 + g * 0.59 + b * 0.11 < 70);
  const paint = { width: w, height: h, labels, mask, regions, edge: edgeRegion(assign, mask, w, h, dark) };
  if (!stripBorder) return paint;
  // 칠 안 한 종이 = 바탕색과 가까운 영역 (선만 그린 그림의 안쪽). 이 색은 "안쪽 칠" 로 치지 않는다
  const paper = centers.map((c) => !!bg && (c[0] - bg[0]) ** 2 + (c[1] - bg[1]) ** 2 + (c[2] - bg[2]) ** 2 <= PAPER_DIST ** 2);
  return stripOuterBorder(paint, { paper });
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

// 실루엣 가장자리(그림 밖 · 텍스처 끝)에서 D 칸 안의 몸통 칸 = 1 (4 이웃 걸음)
function edgeDepth(mask, w, h, D) {
  const n = mask.length, depth = new Int32Array(n).fill(-1), q = [];
  for (let i = 0; i < n; i++) {
    const x = i % w, y = (i / w) | 0;
    if (!mask[i]) { depth[i] = 0; q.push(i); } else if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { depth[i] = 1; q.push(i); }
  }
  for (let k = 0; k < q.length; k++) {
    const p = q[k];
    if (depth[p] >= D) continue;
    for (const m of near4(p, w, n)) if (m >= 0 && depth[m] < 0) { depth[m] = depth[p] + 1; q.push(m); }
  }
  return Uint8Array.from(depth, (v, i) => (mask[i] && v > 0 && v <= D ? 1 : 0));
}

// 홀로 튄 칸(사진 잡음): 8 이웃 중 같은 영역이 1칸 이하면 이웃에 가장 많은 영역으로 (한 번 · 1칸 굵기 선은 이웃 2칸이라 남는다)
//  그림체가 깔끔해지고 영역 지도 RLE 가 짧아진다 (저장 크기)
function despeckle(assign, mask, w) {
  const n = assign.length, src = Int16Array.from(assign), votes = new Map();
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const x = i % w, l = x > 0, r = x < w - 1, u = i >= w, d = i < n - w;
    let same = 0;
    votes.clear();
    for (const m of [l ? i - 1 : -1, r ? i + 1 : -1, u ? i - w : -1, d ? i + w : -1, l && u ? i - w - 1 : -1, r && u ? i - w + 1 : -1, l && d ? i + w - 1 : -1, r && d ? i + w + 1 : -1]) {
      if (m < 0 || !mask[m]) continue;
      if (src[m] === src[i]) same++; else votes.set(src[m], (votes.get(src[m]) ?? 0) + 1);
    }
    if (same > 1 || !votes.size) continue;
    let best = -1, bn = 0;
    for (const [v, c] of votes) if (c > bn || (c === bn && v < best)) { bn = c; best = v; }
    assign[i] = best;
  }
}

// 몸통 안 빈 칸(-1)을 가까운 몸통 칸 영역으로 (BFS · 몸통 안에서만)
function fillFrom(assign, mask, w) {
  const n = assign.length, q = [];
  for (let i = 0; i < n; i++) if (mask[i] && assign[i] >= 0) q.push(i);
  for (let k = 0; k < q.length; k++) for (const m of near4(q[k], w, n)) if (m >= 0 && mask[m] && assign[m] < 0) { assign[m] = assign[q[k]]; q.push(m); }
  for (let i = 0; i < n; i++) if (mask[i] && assign[i] < 0) assign[i] = 0;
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

const BORDER_RING = 0.04;  // 바깥 테두리 선으로 보는 깊이 · 굵기 (텍스처 긴 변 대비, 최소 2칸 · 8 이웃 걸음)
const LINE_SHARE = 0.5;    // 한 색의 이만큼 넘게가 가장자리 띠면 그 색은 "테두리 선" (넓게 칠한 검은 차는 띠가 작은 몫)
const PAPER_DIST = 40;     // 바탕색과 이만큼 가까운 영역 = 칠 안 한 종이

const near4 = (p, w, n) => { const x = p % w; return [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1]; };
// 8 이웃 (대각선 선도 굵기가 부풀지 않게 — 4 이웃 걸음이면 45° 선이 √2 배 굵게 잰다)
const near8 = (p, w, n) => {
  const x = p % w, l = x > 0, r = x < w - 1, u = p >= w, d = p < n - w;
  return [l ? p - 1 : -1, r ? p + 1 : -1, u ? p - w : -1, d ? p + w : -1, l && u ? p - w - 1 : -1, r && u ? p - w + 1 : -1, l && d ? p + w - 1 : -1, r && d ? p + w + 1 : -1];
};
const SEED_DEPTH = 2;      // 이 깊이 안의 칸에서 띠를 찾기 시작 (선 바깥에 1~2칸 흐린 가장자리가 끼어도)
const LINE_ELONG = 12;     // 선은 길쭉하다: 띠 칸 수 ≥ 이 값 × (가장 굵은 곳 폭)² (동그라미는 약 3)
const lumHex = (c) => parseInt(c.slice(1, 3), 16) * 0.3 + parseInt(c.slice(3, 5), 16) * 0.59 + parseInt(c.slice(5, 7), 16) * 0.11;

/**
 * 바깥 테두리 선 칸 (Uint8Array, 1 = 테두리 선). 색이 아니라 위치와 굵기로 찾는다
 *  - 후보 칸 = 실루엣 가장자리(그림 밖 · crop 끝)에서 R 칸 안 · 다른 색 칸까지 R 칸 안(= 폭이 R 칸 이하)
 *  - 가장자리 SEED_DEPTH 줄 안의 후보 칸에서 같은 색끼리 퍼진 띠 → 그 색이 "선" 이면 테두리
 *    선 = 그 색 칸의 LINE_SHARE 넘게가 띠 (검게 넓게 칠한 몸은 띠가 작은 몫) · 길쭉함(띠 칸 ≥ LINE_ELONG × 가장 굵은 곳²,
 *    가장자리에 붙은 동그란 전조등 같은 무늬는 아님)
 *  - 테두리 띠에 붙은 다음 색 층도 같은 규칙으로 (흐린 선 가장자리 = 안티에일리어싱 층 · 겹으로 그은 선)
 *  - 안쪽 선(창문 · 문)은 가장자리에 닿지 않으므로 남는다. 테두리에 붙은 안쪽 선도 R 칸 밖은 남는다
 *  반환 null = 테두리 선 없음 (mask 없음 포함)
 */
export function outerBorder(paint) {
  const { width: w, height: h, labels, mask } = paint, n = labels.length;
  if (!mask) return null;
  const R = Math.max(2, Math.round(Math.max(w, h) * BORDER_RING));
  // 깊이: 실루엣 가장자리에서 들어간 8 이웃 걸음 (그림 밖 = 0, crop 끝 칸 = 1)
  const depth = new Int32Array(n).fill(-1), q = [];
  for (let i = 0; i < n; i++) {
    const x = i % w, y = (i / w) | 0;
    if (!mask[i]) { depth[i] = 0; q.push(i); } else if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { depth[i] = 1; q.push(i); }
  }
  for (let k = 0; k < q.length; k++) for (const m of near8(q[k], w, n)) if (m >= 0 && depth[m] < 0) { depth[m] = depth[q[k]] + 1; q.push(m); }
  // 폭: 같은 색 안에서 다른 색 칸(실루엣 안)까지 걸음 수
  const inner = new Int32Array(n).fill(0x7fffffff), q2 = [];
  for (let i = 0; i < n; i++) {
    if (mask[i] && near8(i, w, n).some((m) => m >= 0 && mask[m] && labels[m] !== labels[i])) { inner[i] = 1; q2.push(i); }
  }
  for (let k = 0; k < q2.length; k++) {
    const p = q2[k];
    for (const m of near8(p, w, n)) if (m >= 0 && mask[m] && labels[m] === labels[p] && inner[m] > inner[p] + 1) { inner[m] = inner[p] + 1; q2.push(m); }
  }
  const cand = (i) => mask[i] && depth[i] <= R && inner[i] <= R;
  const area = new Map();
  for (let i = 0; i < n; i++) if (mask[i]) area.set(labels[i], (area.get(labels[i]) ?? 0) + 1);
  const band = new Uint8Array(n), lines = new Set();
  let seeds = [];
  for (let i = 0; i < n; i++) if (depth[i] <= SEED_DEPTH && cand(i)) seeds.push(i);
  // 층마다: 씨앗에서 같은 색 후보 칸을 따라 퍼뜨리고, "선" 인 색만 띠에 넣는다 → 그 띠에 붙은 칸이 다음 층 씨앗
  for (let layer = 0; layer <= area.size && seeds.length; layer++) {
    const reach = new Uint8Array(n), q3 = [];
    for (const i of seeds) if (!reach[i]) { reach[i] = 1; q3.push(i); }
    for (let k = 0; k < q3.length; k++) {
      const p = q3[k];
      for (const m of near8(p, w, n)) if (m >= 0 && !reach[m] && !band[m] && labels[m] === labels[p] && cand(m)) { reach[m] = 1; q3.push(m); }
    }
    const got = new Map(), thick = new Map();
    for (const i of q3) { got.set(labels[i], (got.get(labels[i]) ?? 0) + 1); thick.set(labels[i], Math.max(thick.get(labels[i]) ?? 0, inner[i])); }
    const fresh = [...got.keys()].filter((l) => !lines.has(l) && got.get(l) > area.get(l) * LINE_SHARE && got.get(l) >= LINE_ELONG * thick.get(l) ** 2);
    if (!fresh.length) break;
    fresh.forEach((l) => lines.add(l));
    for (const i of q3) if (lines.has(labels[i])) band[i] = 1;
    seeds = [];
    for (const i of q3) if (band[i]) for (const m of near8(i, w, n)) if (m >= 0 && !band[m] && !lines.has(labels[m]) && cand(m)) seeds.push(m);
  }
  return lines.size ? band : null;
}

/**
 * 바깥 테두리 선을 색에서 뺀 칠 재료 (차고의 차 · 탈것 새로 만들기 · 결정 A/B/C)
 *  테두리 선 칸 · 실루엣 밖 칸 → 가장 가까운 "안쪽 칠" 칸의 영역 (backLabels 처럼 BFS)
 *  안쪽 칠 = 테두리 선이 아니고 · 종이(paper[영역])도 아닌 실루엣 칸. 하나도 없으면(선만 그림) 그대로 → 선 색이 차 색
 *  칸이 0 이 된 영역은 지우고 넓은 순으로 번호를 다시 매긴다 (꾸미기에 안 보이는 색이 남지 않게) · 두께 면 영역(edge)도 다시
 *  같은 입력 = 같은 결과
 */
export function stripOuterBorder(paint, { paper = [] } = {}) {
  const band = outerBorder(paint);
  if (!band) return paint;
  const { width: w, height: h, labels, mask } = paint, n = labels.length;
  const out = new Int16Array(n).fill(-1), queue = [];
  for (let i = 0; i < n; i++) if (mask[i] && !band[i] && !paper[labels[i]]) { out[i] = labels[i]; queue.push(i); }
  if (!queue.length) return paint;
  for (let k = 0; k < queue.length; k++) for (const m of near4(queue[k], w, n)) if (m >= 0 && out[m] < 0) { out[m] = out[queue[k]]; queue.push(m); }
  const next = Int16Array.from(labels);
  for (let i = 0; i < n; i++) if (band[i] || !mask[i]) next[i] = out[i];
  // 남은 영역만, 넓은 순 (영역 0 = 몸통 대표색)
  const area = paint.regions.map(() => 0);
  for (let i = 0; i < n; i++) if (mask[i]) area[next[i]]++;
  const keep = paint.regions.map((r) => r.id).filter((id) => area[id] > 0).sort((a, b) => area[b] - area[a] || a - b);
  const rank = new Map(keep.map((id, j) => [id, j]));
  const relabeled = Int16Array.from(next, (l) => rank.get(l) ?? 0);
  const regions = keep.map((id, j) => ({ ...paint.regions[id], id: j }));
  const dark = regions.map((r) => lumHex(r.color) < 70);
  return { ...paint, labels: relabeled, regions, edge: edgeRegion(relabeled, mask, w, h, dark) };
}

/**
 * 좌우 대칭 몸용 칠 재료: 실루엣 밖 칸(mask 0)을 가장 가까운 "안쪽 칠" 영역으로 채운다 (안쪽 칸은 그대로)
 *  대칭으로 넓어진 자리는 바탕이던 칸을 읽게 되는데, 그 칸이 테두리 선 색으로 번져 있으면 몸에 선 색이 묻는다
 *  안쪽 칠 = 바깥 테두리 선(outerBorder: 위치 · 굵기로 찾음)이 아닌 실루엣 칸 (없으면 실루엣 칸 모두)
 *  같은 입력 = 같은 결과 · 두 번 해도 같다 (안쪽 칸만 씨앗이라)
 */
export function fillOutside(paint) {
  const { width: w, labels, mask } = paint, n = labels.length;
  if (!mask) return paint;
  const band = outerBorder(paint);
  const tries = [(i) => mask[i] && !(band && band[i]), (i) => mask[i]];
  for (const seed of tries) {
    const out = new Int16Array(n).fill(-1), queue = [];
    for (let i = 0; i < n; i++) if (seed(i)) { out[i] = labels[i]; queue.push(i); }
    if (!queue.length) continue;
    for (let k = 0; k < queue.length; k++) for (const m of near4(queue[k], w, n)) if (m >= 0 && out[m] < 0) { out[m] = out[queue[k]]; queue.push(m); }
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
