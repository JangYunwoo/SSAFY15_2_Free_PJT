// ============================================================
//  차량 꾸미기 합성기 — 편집기 미리보기와 주행 texture 가 쓰는 단 하나의 구현
//  manifest composite.order 그대로: 바탕 차체색 → 보조색 → decals(배열 순) → 명암 → 반사광(finish) → 보호 부품 → body mask
//  - Canvas 2D 로 그리지 않는다 (브라우저마다 보간·감마가 달라 해시가 흔들림). 순수 JS 로 RGBA 버퍼를 채움
//  - 단계가 끝날 때마다 floor(v + 0.5) 로 0..255 정수에 저장 (Uint8 버퍼 자체가 단계 사이 저장소)
//  - body mask 밖 픽셀은 마지막에 RGBA 모두 0 → 그 자리의 계산은 건너뛰어도 결과가 같다
// ============================================================
import { makeInverse, boundingBox } from './decalTransform.js';
import { sha256Hex } from './png.js';

const q8 = (v) => { const r = Math.floor(v + 0.5); return r < 0 ? 0 : r > 255 ? 255 : r; };
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export class CompositeError extends Error {
  constructor(message, code = 'COMPOSITE_INPUT') { super(message); this.name = 'CompositeError'; this.code = code; }
}

/** decal 참조 → 이미지 { width, height, data, tint } */
export function decalImage(template, decal, uploads) {
  if (decal.ref.kind === 'stock') {
    const img = template.stock.get(decal.ref.stockId);
    if (!img) throw new CompositeError(`stock decal ${decal.ref.stockId} 은 목록에 없어요`);
    return img;
  }
  const img = uploads?.get?.(decal.ref.fileId);
  if (!img) throw new CompositeError(`올린 그림 ${decal.ref.fileId} 을 아직 받지 못했어요`, 'DECAL_MISSING');
  return img;
}

// decal 한 장을 out 에 source-over (premultiplied bilinear). 바탕은 늘 불투명
function drawDecal(out, body, W, H, decal, img, secondaryRgb) {
  const iw = img.width, ih = img.height, src = img.data, tint = img.tint === 'secondary';
  const [tr, tg, tb] = secondaryRgb, op = decal.opacity;
  const inv = makeInverse(decal, img, W, H);
  const { x0, y0, x1, y1 } = boundingBox(decal, img, W, H, 0.5);
  // texel 하나의 premultiplied 값 (이미지 밖은 투명 0)
  const tex = new Float64Array(16);
  const at = (xx, yy, k) => {
    if (xx < 0 || yy < 0 || xx >= iw || yy >= ih) { tex[k * 4] = tex[k * 4 + 1] = tex[k * 4 + 2] = tex[k * 4 + 3] = 0; return; }
    const i = (yy * iw + xx) * 4, a = src[i + 3];
    const r = tint ? tr : src[i], g = tint ? tg : src[i + 1], b = tint ? tb : src[i + 2];
    tex[k * 4] = (r * a) / 255; tex[k * 4 + 1] = (g * a) / 255; tex[k * 4 + 2] = (b * a) / 255; tex[k * 4 + 3] = a;
  };
  // lerp 꼴 (a + (b − a)·t): 네 texel 이 같으면 정확히 그 값 (가중치 합 오차로 .5 경계가 흔들리지 않게)
  const lerp = (a, b, t) => a + (b - a) * t;
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const p = py * W + px;
      if (!body[p * 4 + 3]) continue;
      const [ix, iy] = inv(px + 0.5, py + 0.5);
      const fx = ix - 0.5, fy = iy - 0.5, xa = Math.floor(fx), ya = Math.floor(fy);
      if (xa < -1 || ya < -1 || xa >= iw || ya >= ih) continue;
      const tx = fx - xa, ty = fy - ya;
      at(xa, ya, 0); at(xa + 1, ya, 1); at(xa, ya + 1, 2); at(xa + 1, ya + 1, 3);
      const A = lerp(lerp(tex[3], tex[7], tx), lerp(tex[11], tex[15], tx), ty);
      if (A === 0) continue;
      const alpha = (A / 255) * op, keep = 1 - alpha, o = p * 4;
      for (let c = 0; c < 3; c++) {
        const P = lerp(lerp(tex[c], tex[4 + c], tx), lerp(tex[8 + c], tex[12 + c], tx), ty);
        out[o + c] = q8(P * op + out[o + c] * keep);
      }
    }
  }
}

/**
 * Customization v1 한 면 → 1024×512 RGBA (Uint8ClampedArray, straight alpha)
 * template: loadTemplate() 결과 · uploads: Map(fileId → { width, height, data })
 */
export function composite(template, doc, side, { uploads } = {}) {
  const { manifest } = template, { width: W, height: H } = manifest.logicalSize, C = manifest.composite;
  if (!manifest.supportedSides.includes(side)) throw new CompositeError(`모르는 면 ${side}`);
  const body = template.masks.body.data, sec = template.masks.secondary.data, prot = template.masks.protected.data, prgb = template.protectedRgb;
  const out = new Uint8ClampedArray(W * H * 4);
  const [br, bg, bb] = hex(doc.bodyColor), [sr, sg, sb] = hex(doc.secondaryColor);
  // 1 바탕 차체색 · 2 보조색
  for (let p = 0, o = 0; p < W * H; p++, o += 4) {
    if (sec[o + 3]) { out[o] = sr; out[o + 1] = sg; out[o + 2] = sb; } else { out[o] = br; out[o + 1] = bg; out[o + 2] = bb; }
    out[o + 3] = 255;
  }
  // 3 decals (이 면 것만, 배열 순 = 아래부터)
  for (const decal of doc.decals) {
    if (decal.side !== side) continue;
    drawDecal(out, body, W, H, decal, decalImage(template, decal, uploads), [sr, sg, sb]);
  }
  // 4 명암 · 5 반사광 · 6 보호 부품 · 7 body mask — 모두 픽셀 하나만 보므로 한 번에 돈다 (단계마다 정수로 반올림)
  const sh = C.shade, bands = C.reflection[doc.finish];
  if (!bands) throw new CompositeError(`모르는 finish ${doc.finish}`);
  for (let py = 0; py < H; py++) {
    const y = py + 0.5;
    const t = Math.min(1, Math.max(0, (y - sh.top) / (sh.bottom - sh.top))), f = 1 - sh.strength * t * t;
    const ra = bands.map((b) => b.alpha * Math.max(0, 1 - Math.abs(y - b.center) / b.halfWidth));
    for (let px = 0; px < W; px++) {
      const p = py * W + px, o = p * 4;
      if (!body[o + 3]) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
      if (prot[o + 3]) { out[o] = prgb[p * 3]; out[o + 1] = prgb[p * 3 + 1]; out[o + 2] = prgb[p * 3 + 2]; out[o + 3] = 255; continue; }
      for (let c = 0; c < 3; c++) {
        let v = q8(out[o + c] * f);
        for (const a of ra) if (a > 0) v = q8(v + (255 - v) * a);
        out[o + c] = v;
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

/** 두 면 한 번에 { left, right } */
export function compositeBoth(template, doc, opts) {
  return Object.fromEntries(template.manifest.supportedSides.map((side) => [side, composite(template, doc, side, opts)]));
}

/** 합성 결과(또는 아무 RGBA) 의 raw SHA-256 — golden 비교·cache artifact 검증 기준 */
export const rawRgbaSha256 = (buffer) => sha256Hex(buffer);

/** 편집기 미리보기: 바탕 그림 위에 합성 결과를 얹은 RGBA (표시용, 해시 대상 아님) */
export function overlayOnBase(template, rgba) {
  const base = template.base.data, out = new Uint8ClampedArray(base.length);
  for (let o = 0; o < out.length; o += 4) {
    if (rgba[o + 3]) { out[o] = rgba[o]; out[o + 1] = rgba[o + 1]; out[o + 2] = rgba[o + 2]; out[o + 3] = 255; }
    else { out[o] = base[o]; out[o + 1] = base[o + 1]; out[o + 2] = base[o + 2]; out[o + 3] = base[o + 3]; }
  }
  return out;
}
