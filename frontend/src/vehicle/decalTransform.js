// ============================================================
//  decal 좌표 변환 (manifest composite.decals 식 그대로)
//  - 중심 anchor · flipX · scale(렌더 폭 / 템플릿 폭, 종횡비 유지) · rotation(y 아래 좌표에서 시계 방향 +)
//  - 역변환(템플릿 픽셀 → decal 텍셀)은 합성기가, 정변환·hit test 는 편집기 끌기가 쓴다
//  - 삼각함수는 q(v) = round(v·1e9)/1e9, 90° 배수는 정확한 0/±1 (Python 구현과 같은 값)
// ============================================================
import { MANIFEST } from './customization.js';

export const WIDTH = MANIFEST.logicalSize.width;
export const HEIGHT = MANIFEST.logicalSize.height;

const q = (v) => Math.round(v * 1e9) / 1e9;
const RIGHT_ANGLES = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** rotation(degree) → [c, s] */
export function trig(rotation) {
  if (rotation % 90 === 0) return RIGHT_ANGLES[(((Math.round(rotation / 90)) % 4) + 4) % 4];
  const t = (rotation * Math.PI) / 180;
  return [q(Math.cos(t)), q(Math.sin(t))];
}

/** decal 이 템플릿에서 차지하는 폭·높이 (px) */
export function renderSize(decal, image, W = WIDTH) {
  const w = decal.scale * W;
  return { w, h: (w * image.height) / image.width };
}

/**
 * 역변환: 템플릿 위 연속 좌표 (X, Y) → decal 이미지 좌표 (ix, iy).
 * 합성기는 픽셀 중심 X = px + 0.5, Y = py + 0.5 로 부른다.
 */
export function makeInverse(decal, image, W = WIDTH, H = HEIGHT) {
  const [c, s] = trig(decal.rotation);
  const cx = decal.x * W, cy = decal.y * H, iw = image.width, ih = image.height;
  const k = iw / (decal.scale * W), flip = !!decal.flipX;
  return (X, Y) => {
    const dx = X - cx, dy = Y - cy;
    const lx = c * dx + s * dy, ly = -s * dx + c * dy;
    let sx = lx * k;
    const sy = ly * k;
    if (flip) sx = -sx;
    return [sx + iw / 2, sy + ih / 2];
  };
}
export const inverse = (decal, image, X, Y, W, H) => makeInverse(decal, image, W, H)(X, Y);

/** 정변환: decal 이미지 좌표 (ix, iy) → 템플릿 연속 좌표 (X, Y) */
export function forward(decal, image, ix, iy, W = WIDTH, H = HEIGHT) {
  const [c, s] = trig(decal.rotation);
  const k = image.width / (decal.scale * W);
  let sx = ix - image.width / 2;
  const sy = iy - image.height / 2;
  if (decal.flipX) sx = -sx;
  const lx = sx / k, ly = sy / k;
  return [decal.x * W + c * lx - s * ly, decal.y * H + s * lx + c * ly];
}

/** 네 모서리 (이미지 좌상 → 우상 → 우하 → 좌하 순). pad 는 이미지 밖으로 넓힐 texel 수 */
export function corners(decal, image, W = WIDTH, H = HEIGHT, pad = 0) {
  const a = -pad, bx = image.width + pad, by = image.height + pad;
  return [[a, a], [bx, a], [bx, by], [a, by]].map(([ix, iy]) => forward(decal, image, ix, iy, W, H));
}

/**
 * 템플릿 px 단위 축 정렬 경계 { x0, y0, x1, y1 } (정수, 끝은 미포함, 템플릿 안으로 자름).
 * 합성기는 pad = 0.5: bilinear 는 이미지 가장자리 반 texel 밖까지 번진다
 */
export function boundingBox(decal, image, W = WIDTH, H = HEIGHT, pad = 0) {
  const pts = corners(decal, image, W, H, pad);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return {
    x0: Math.max(0, Math.floor(Math.min(...xs)) - 1), y0: Math.max(0, Math.floor(Math.min(...ys)) - 1),
    x1: Math.min(W, Math.ceil(Math.max(...xs)) + 1), y1: Math.min(H, Math.ceil(Math.max(...ys)) + 1),
  };
}

/** (X, Y) 가 decal 사각형 안인가. image.data 가 있으면 alpha 가 있는 곳만 (alphaMin 이상) */
export function hitTest(decal, image, X, Y, { alphaMin = 0, W = WIDTH, H = HEIGHT } = {}) {
  const [ix, iy] = inverse(decal, image, X, Y, W, H);
  if (!(ix >= 0 && ix < image.width && iy >= 0 && iy < image.height)) return false;
  if (!alphaMin || !image.data) return true;
  return image.data[(Math.floor(iy) * image.width + Math.floor(ix)) * 4 + 3] >= alphaMin;
}

/**
 * 이 side 에서 (X, Y) 에 맨 위로 보이는 decal 의 배열 index (없으면 -1). 배열 뒤가 위다.
 * imageOf(decal) → { width, height, data? }
 */
export function topDecalAt(decals, side, imageOf, X, Y, opts) {
  for (let i = decals.length - 1; i >= 0; i--) {
    const d = decals[i];
    if (d.side !== side) continue;
    const img = imageOf(d);
    if (img && hitTest(d, img, X, Y, opts)) return i;
  }
  return -1;
}

/** 화면(clientX, clientY) → 템플릿 연속 좌표. rect = 미리보기 canvas 의 getBoundingClientRect() */
export function screenToTemplate(clientX, clientY, rect, W = WIDTH, H = HEIGHT) {
  return [((clientX - rect.left) / rect.width) * W, ((clientY - rect.top) / rect.height) * H];
}
export function templateToScreen(X, Y, rect, W = WIDTH, H = HEIGHT) {
  return [rect.left + (X / W) * rect.width, rect.top + (Y / H) * rect.height];
}

/** 두 점 사이 각도(degree, y 아래에서 시계 방향 +). 회전 손잡이 끌기에 씀 */
export const angleDeg = (cx, cy, X, Y) => (Math.atan2(Y - cy, X - cx) * 180) / Math.PI;
