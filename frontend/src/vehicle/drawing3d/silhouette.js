// ============================================================
//  옆모습 그림 → 배경 지우기 → 실루엣(윤곽 다각형) 뽑기
//  - DOM 없이 도는 순수 함수: 입력은 { data: RGBA, width, height } (ImageData 와 같은 모양)
//  - 배경: 가장자리에서 시작해 "가장자리 색과 비슷한 칸"만 물들인다(flood fill). 그래서
//    윤곽선만 그린 그림(피카츄 테두리)도 닫혀 있으면 안쪽이 통째로 몸통이 된다
//  - 선이 살짝 끊긴 그림은 닫기(팽창 → 침식)로 이어 붙이고, 그래도 가늘면 품질 실패로 돌려준다
//  - 실패해도 throw 하지 않는다: { ok: false, reason } → 호출하는 쪽(generate.js)이 기본 실루엣으로 바꾼다
// ============================================================

export const WORK_MAX = 192;          // 작업 격자 긴 변 (칸). 윤곽 정밀도와 속도의 타협
const BG_TOLERANCE = 46;              // 가장자리 색과의 RGB 거리. 종이 얼룩·JPEG 잡음은 배경으로
const BG_TOLERANCE_TIGHT = 12;        // 위로 아무것도 안 남을 때 다시 볼 좁은 거리 (흰 바탕의 흰 물건)
const ALPHA_BG = 16;                  // 이보다 투명하면 무조건 배경 (투명 PNG 업로드)
const ALPHA_BORDER = 0.25;            // 가장자리의 이만큼이 투명하면 오려 낸 PNG: 투명한 곳만 배경
const BORDER_SHARE = 0.15;            // 가장자리 칸의 이만큼은 차지해야 배경색 후보
const MIN_AREA_RATIO = 0.004;         // 전경이 작업 격자의 0.4% 보다 작으면 "빈 그림"
const MAX_AREA_RATIO = 0.97;          // 거의 전부가 전경이면 배경을 못 찾은 것 (복잡한 사진)
const MIN_FILL = 0.14;                // 윤곽 상자 대비 칠한 비율. 이보다 낮으면 선이 안 닫힌 낙서
const KEEP_PART = 0.06;               // 가장 큰 덩어리 대비 이만큼은 되어야 따로 남김 (따로 그린 바퀴 등)
const MAX_PARTS = 4;
const MAX_POINTS = 240;               // 덩어리 하나의 윤곽 점 상한 (메시 크기 · 서버 저장 한도와 같음)
const CLOSE_STEPS = [0, 0.025, 0.03, 0.045, 0.06, 0.08];  // 닫기 반경 (작업 격자 긴 변 대비, 0 → 1칸)
const WIDE_FROM = 3;                  // 이 번째 반경부터는 "닫힌 안쪽" 이 생길 때만 (낙서 줄이 한 덩어리로 붙지 않게)
const HOLE_SHARE = 0.4;               // 큰 반경을 쓸 조건: 채운 몸 중 이만큼이 구멍 메우기로 생긴 안쪽
const LINE_ART_GAIN = 2;              // 가장 넓게 닫았을 때 넓이가 이만큼 늘면 윤곽선만 그린 그림
const LINE_ART_KEEP = 0.85;           // 그때 쓸 반경: 가장 넓게 닫은 넓이의 85% 를 채우는 가장 작은 것

/** 큰 그림을 긴 변 max 칸으로 줄인다 (상자 평균). 투명 칸은 흰 배경으로 섞지 않고 알파를 평균 */
export function downscale(img, max = WORK_MAX) {
  const { width: w, height: h, data } = img;
  const k = Math.max(w, h) / max;
  if (k <= 1) return { width: w, height: h, data: new Uint8ClampedArray(data) };
  const W = Math.max(1, Math.round(w / k)), H = Math.max(1, Math.round(h / k));
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor(y * h / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / H));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor(x * w / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / W));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * w + xx) * 4, al = data[i + 3];
        r += data[i] * al; g += data[i + 1] * al; b += data[i + 2] * al; a += al; n++;
      }
      const o = (y * W + x) * 4;
      if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
      out[o + 3] = a / n;
    }
  }
  return { width: W, height: H, data: out };
}

const dist2 = (d, i, c) => (d[i] - c[0]) ** 2 + (d[i + 1] - c[1]) ** 2 + (d[i + 2] - c[2]) ** 2;

// RGB 점 → 두 색을 잇는 선분까지 거리²
function segDist2(d, i, a, b) {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[i] - a[0], d[i + 1] - a[1], d[i + 2] - a[2]];
  const L = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  const t = L > 0 ? Math.min(1, Math.max(0, (w[0] * v[0] + w[1] * v[1] + w[2] * v[2]) / L)) : 0;
  return (w[0] - t * v[0]) ** 2 + (w[1] - t * v[1]) ** 2 + (w[2] - t * v[2]) ** 2;
}

/** 가장자리 불투명 칸들의 색 중앙값 = 배경색 추정. 가장자리가 전부 투명이면 null */
export function borderColor(img) {
  const { width: w, height: h, data } = img, rs = [], gs = [], bs = [];
  const take = (x, y) => { const i = (y * w + x) * 4; if (data[i + 3] >= ALPHA_BG) { rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]); } };
  for (let x = 0; x < w; x++) { take(x, 0); take(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { take(0, y); take(w - 1, y); }
  if (!rs.length) return null;
  const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  return [med(rs), med(gs), med(bs)];
}

/**
 * 가장자리에서 많이 보이는 색들 (최대 3가지) = 배경색 후보.
 *  한 가지 바탕(흰 종이)은 1색, "투명 배경" 을 흉내 낸 체크무늬 그림(JPG 에 회색 · 흰 칸이 박힘)은 2~3색이 나온다.
 *  가장자리 칸의 15% 넘게 차지하는 색만 (가장자리에 조금 걸친 그림은 배경이 되지 않게). 가장자리가 전부 투명이면 []
 */
export function borderColors(img) {
  const { width: w, height: h, data } = img, buckets = new Map();
  let total = 0;
  const take = (x, y) => {
    const i = (y * w + x) * 4;
    if (data[i + 3] < ALPHA_BG) return;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);   // 16단계로 묶음
    const b = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
    buckets.set(key, b); total++;
  };
  for (let x = 0; x < w; x++) { take(x, 0); take(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { take(0, y); take(w - 1, y); }
  if (!total) return [];
  const colors = [];
  for (const b of [...buckets.values()].sort((p, q) => q.n - p.n)) {
    if (colors.length >= 3 || b.n < total * BORDER_SHARE) break;
    const c = [b.r / b.n, b.g / b.n, b.b / b.n];
    if (!colors.some((d) => dist2(c, 0, d) < 16 * 16)) colors.push(c);   // 묶음 경계로 갈린 같은 색은 하나로
  }
  return colors.length ? colors : [borderColor(img)];
}

/** 가장자리 칸 중 투명한 칸의 비율 (오려 낸 투명 PNG 판별) */
function transparentBorder(img) {
  const { width: w, height: h, data } = img;
  let t = 0, n = 0;
  const take = (x, y) => { n++; if (data[(y * w + x) * 4 + 3] < ALPHA_BG) t++; };
  for (let x = 0; x < w; x++) { take(x, 0); take(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { take(0, y); take(w - 1, y); }
  return n ? t / n : 0;
}

/**
 * 배경 칸 = 1 인 마스크. 가장자리에서 배경색과 비슷하거나 투명한 칸만 따라 퍼진다
 *  - 오려 낸 투명 PNG(가장자리의 25% 넘게 투명): 투명한 칸만 배경, 색은 보지 않는다
 *    (머리카락처럼 가장자리에 닿은 그림 색을 배경색으로 잘못 잡아 그 색이 통째로 지워지던 문제)
 *  - 그 밖: 가장자리에서 많이 보이는 색들(borderColors) 중 아무것과 비슷하면 배경 (체크무늬 바탕도 지워짐)
 */
export function backgroundMask(img, tolerance = BG_TOLERANCE) {
  const { width: w, height: h, data } = img, n = w * h, bg = new Uint8Array(n);
  const cs = transparentBorder(img) >= ALPHA_BORDER ? [] : borderColors(img).filter(Boolean), tol2 = tolerance * tolerance;
  // 배경색 두 가지가 섞인 색(작은 체크 칸을 줄이면 생기는 중간 회색)도 배경: 두 색을 잇는 선분까지 거리로 본다
  const pairs = [];
  for (let a = 0; a < cs.length; a++) for (let b = a + 1; b < cs.length; b++) pairs.push([cs[a], cs[b]]);
  const isBg = (p) => {
    const i = p * 4;
    return data[i + 3] < ALPHA_BG || cs.some((c) => dist2(data, i, c) <= tol2) || pairs.some(([c0, c1]) => segDist2(data, i, c0, c1) <= tol2);
  };
  const stack = [];
  const seed = (p) => { if (!bg[p] && isBg(p)) { bg[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop(), x = p % w;
    if (x > 0) seed(p - 1);
    if (x < w - 1) seed(p + 1);
    if (p >= w) seed(p - w);
    if (p < n - w) seed(p + w);
  }
  return bg;
}

// 정사각 반경 r 팽창/침식 (분리 가능: 가로 → 세로)
function morph(mask, w, h, r, dilate) {
  if (r <= 0) return mask;
  const tmp = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  const pass = (src, dst, horizontal) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let k = -r; k <= r; k++) {
        const xx = horizontal ? x + k : x, yy = horizontal ? y : y + k;
        // 바깥은 배경(0)으로 본다: 침식은 가장자리에서 깎이고 팽창은 넘치지 않는다
        const s = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[yy * w + xx];
        if (dilate ? s : !s) { v = dilate ? 1 : 0; break; }
      }
      dst[y * w + x] = v;
    }
  };
  pass(mask, tmp, true); pass(tmp, out, false);
  return out;
}
const close = (m, w, h, r) => morph(morph(m, w, h, r, true), w, h, r, false);

// 가장자리에서 닿지 않는 빈 칸(구멍) 메우기: 몸통은 속이 찬 장난감처럼
function fillHoles(fg, w, h) {
  const outside = new Uint8Array(fg.length), stack = [];
  const seed = (p) => { if (!fg[p] && !outside[p]) { outside[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop(), x = p % w;
    if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1);
    if (p >= w) seed(p - w); if (p < fg.length - w) seed(p + w);
  }
  const out = new Uint8Array(fg.length);
  for (let i = 0; i < fg.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

/** 4-연결 덩어리 라벨. labels(0 = 없음), 덩어리별 { id, area, box } (큰 것부터) */
export function components(mask, w, h) {
  const labels = new Int32Array(mask.length), parts = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || labels[s]) continue;
    const id = parts.length + 1, stack = [s];
    let area = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    labels[s] = id;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && mask[q] && !labels[q]) { labels[q] = id; stack.push(q); }
      }
    }
    parts.push({ id, area, box: [x0, y0, x1 + 1, y1 + 1] });
  }
  parts.sort((a, b) => b.area - a.area);
  return { labels, parts };
}

/**
 * 한 덩어리의 바깥 윤곽을 칸 모서리 격자 위 다각형으로 (Moore 대신 모서리 따라가기: 항상 닫히고 자기교차 없음).
 * 반환: [[x, y], ...] (격자 좌표, 반시계·y 아래로)
 */
export function traceOutline(labels, w, h, id) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === id;
  // 시작: 위에서부터 첫 칸의 왼쪽 위 모서리, 오른쪽으로 걷는다 (안쪽이 오른손 쪽 → 화면상 시계방향)
  let sx = -1, sy = -1;
  for (let i = 0; i < labels.length && sx < 0; i++) if (labels[i] === id) { sx = i % w; sy = (i - sx) / w; }
  if (sx < 0) return [];
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]; // 오른쪽 · 아래 · 왼쪽 · 위
  let x = sx, y = sy, d = 0;
  const pts = [[x, y]];
  // 모서리 (x, y)에서 방향 d 로 가는 변의 "오른쪽 칸"이 안쪽, "왼쪽 칸"이 바깥이어야 윤곽 위를 걷는다
  const cellRight = (vx, vy, dir) => [[vx, vy], [vx - 1, vy], [vx - 1, vy - 1], [vx, vy - 1]][dir];
  const cellLeft = (vx, vy, dir) => [[vx, vy - 1], [vx, vy], [vx - 1, vy], [vx - 1, vy - 1]][dir];
  for (let guard = 0; guard < 4 * (w + 1) * (h + 1); guard++) {
    x += DX[d]; y += DY[d];
    if (x === sx && y === sy) break;
    // 오른쪽으로 꺾기 → 직진 → 왼쪽 → 뒤 순서로 윤곽 변을 찾는다
    for (const turn of [1, 0, 3, 2]) {
      const nd = (d + turn) % 4, [rx, ry] = cellRight(x, y, nd), [lx, ly] = cellLeft(x, y, nd);
      if (inside(rx, ry) && !inside(lx, ly)) { if (nd !== d) pts.push([x, y]); d = nd; break; }
    }
  }
  return pts;
}

/** Chaikin 한 번 + Ramer–Douglas–Peucker 로 계단을 부드러운 윤곽으로. 닫힌 다각형 */
export function smoothPolygon(pts, epsilon = 0.9, maxPoints = MAX_POINTS) {
  if (pts.length < 3) return pts.slice();
  let p = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    p.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
  }
  let eps = epsilon, out = simplifyClosed(p, eps);
  while (out.length > maxPoints) { eps *= 1.4; out = simplifyClosed(p, eps); }
  return out;
}

function simplifyClosed(pts, eps) {
  // 가장 먼 두 점으로 둘로 나눠 열린 선 두 개를 RDP
  let far = 0, best = -1;
  for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > best) { best = d; far = i; } }
  const a = rdp(pts.slice(0, far + 1), eps), b = rdp([...pts.slice(far), pts[0]], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1], dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  let idx = 0, max = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [pts[0], pts[pts.length - 1]];
  return [...rdp(pts.slice(0, idx + 1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
}

export function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

/**
 * 그림 한 장 → 실루엣
 * 반환 ok=true: { ok, width, height(작업 격자), crop:[x0,y0,x1,y1](격자), mask(전경 1), parts:[{ polygon:[[u,v]...] }] , fill }
 *   polygon 좌표 u·v 는 crop 상자 안 0~1 (u 오른쪽, v 아래). 그림 왼쪽(u=0)이 탈것 앞
 * 반환 ok=false: { ok:false, reason: 'empty'|'no-background'|'scribble'|'degenerate' }
 */
export function extractSilhouette(img) {
  const small = downscale(img);
  const { width: w, height: h } = small;
  let fg, count;
  // 흰 바탕의 흰 물건(변기·눈사람)은 보통 허용 오차면 배경에 묻힌다 → 아무것도 안 남으면 좁혀서 한 번 더
  for (const tol of [BG_TOLERANCE, BG_TOLERANCE_TIGHT]) {
    const bg = backgroundMask(small, tol);
    fg = new Uint8Array(w * h); count = 0;
    for (let i = 0; i < fg.length; i++) if (!bg[i]) { fg[i] = 1; count++; }
    if (count >= w * h * MIN_AREA_RATIO) break;
  }
  if (count < w * h * MIN_AREA_RATIO) return { ok: false, reason: 'empty' };
  if (count > w * h * MAX_AREA_RATIO) return { ok: false, reason: 'no-background' };

  // 끊긴 선 이어 붙이기: 닫기 반경을 몇 단계로 키워 본다
  //  - 보통 그림은 가장 작은 반경 (성기면 = 열린 선이면 다음 반경)
  //  - 윤곽선만 그린 그림(흰 몸 · 선 사이 틈)은 작은 반경에서 선만 남고, 틈이 메워지는 반경에서 안쪽이 통째로 채워져
  //    넓이가 몇 배로 뛴다 → 안쪽을 거의 다 채운 가장 작은 반경을 쓴다 (선만 남은 철사 같은 몸통 대신 속이 찬 몸)
  const tries = [];
  for (const k of CLOSE_STEPS) {
    const r = Math.max(1, Math.round(Math.max(w, h) * k));
    if (tries.some((t) => t.r === r)) continue;
    const closed = close(fg, w, h, r), solid = fillHoles(closed, w, h);
    // 큰 반경은 윤곽선 그림일 때만: 틈이 메워져 닫힌 안쪽(구멍 메우기로 생긴 넓이)이 몸의 큰 몫이어야 한다
    //  (나란히 그은 낙서 줄은 닫기 자체로 줄 사이가 번질 뿐 닫힌 안쪽이 거의 없다)
    if (tries.length >= WIDE_FROM) {
      let a = 0, b = 0;
      for (let i = 0; i < solid.length; i++) { a += solid[i]; b += closed[i]; }
      if (!(a > 0 && (a - b) / a >= HOLE_SHARE)) continue;
    }
    const { labels, parts } = components(solid, w, h);
    if (!parts.length) continue;
    const main = parts[0];
    const keep = parts.filter((p) => p.area >= main.area * KEEP_PART).slice(0, MAX_PARTS);
    const box = keep.reduce((b, p) => [Math.min(b[0], p.box[0]), Math.min(b[1], p.box[1]), Math.max(b[2], p.box[2]), Math.max(b[3], p.box[3])], [w, h, 0, 0]);
    const area = keep.reduce((s, p) => s + p.area, 0);
    const fill = area / ((box[2] - box[0]) * (box[3] - box[1]));
    tries.push({ r, labels, keep, box, fill, solid, area });
  }
  let best = tries[0] ?? null;
  const widest = tries[tries.length - 1];
  if (best && widest.area > best.area * LINE_ART_GAIN) best = tries.find((t) => t.area >= widest.area * LINE_ART_KEEP) ?? widest;
  else if (best && best.fill < MIN_FILL) best = tries.slice(0, 2).find((t) => t.fill >= MIN_FILL) ?? best;
  if (!best || best.fill < MIN_FILL) return { ok: false, reason: 'scribble' };

  const { labels, keep, box, solid } = best;
  const bw = box[2] - box[0], bh = box[3] - box[1];
  if (bw < 4 || bh < 4) return { ok: false, reason: 'empty' };
  const parts = [];
  for (const p of keep) {
    const raw = traceOutline(labels, w, h, p.id);
    const poly = smoothPolygon(raw);
    if (poly.length < 3 || Math.abs(polygonArea(poly)) < 4) continue;
    parts.push({ polygon: poly.map(([x, y]) => [round4((x - box[0]) / bw), round4((y - box[1]) / bh)]) });
  }
  if (!parts.length) return { ok: false, reason: 'degenerate' };
  const mask = new Uint8Array(w * h);
  for (const p of keep) for (let i = 0; i < mask.length; i++) if (labels[i] === p.id) mask[i] = 1;
  return { ok: true, width: w, height: h, crop: box, mask, solid, parts, fill: round4(best.fill), image: small };
}

const round4 = (v) => Math.round(v * 1e4) / 1e4;
