// ============================================================
//  그린 탈것 꾸미기 문서 (look v1): 영역 색 · 두께 면 색 · 무늬 · 스티커 · 재질
//  - 생성된 몸통(model)은 그대로 두고, 이 JSON 하나로 겉모습을 정한다 → 저장·되돌리기·서버 검증이 쉬움
//  - composeLook: 영역 번호 지도(paint.labels) + look → 옆면 텍스처 RGBA (DOM 없음, node 테스트 가능)
//  - 스티커는 기존 차 꾸미기의 stock decal(shared/vehicle-customization, 해시 검증된 PNG)을 그대로 쓴다
//  - 서버 검증(5단계)도 같은 한도를 쓴다: 숫자를 바꾸면 백엔드 GeneratedVehicleLook 도 같이
// ============================================================
import { FINISHES, normalizeHex, STOCK } from '../customization.js';

export const LOOK_VERSION = 1;
export const MAX_STICKERS = 12;
export const PATTERNS = ['stripes', 'diagonal', 'dots', 'checker', 'zigzag'];
export const PATTERN_LABEL = { stripes: '가로 줄', diagonal: '사선', dots: '물방울', checker: '체크', zigzag: '지그재그' };
export const STICKER_IDS = STOCK.items.map((s) => s.stockId);
export const STICKER_SIZE = [0.05, 0.6];  // 텍스처 높이 대비
export const PATTERN_SCALE = [0.5, 2];
export { FINISHES };
export const FINISH_LABEL = { matte: '무광', glossy: '유광', metallic: '메탈릭' }; // 차 꾸미기(ColorPanel)와 같은 이름

const HEX = /^#[0-9a-f]{6}$/;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r4 = (v) => Math.round(v * 1e4) / 1e4;

/** 처음 꾸미기 = 생성 직후 모습 (영역 색은 파스텔로 고친 원래 색) */
export function defaultLook(paint) {
  return {
    version: LOOK_VERSION,
    regions: Object.fromEntries(paint.regions.map((r) => [String(r.id), normalizeHex(r.soft).toLowerCase()])),
    edge: null,           // null = 두께 면이 가장자리 영역 색을 따라감
    pattern: null,
    stickers: [],
    finish: 'matte',
  };
}

/** 숫자 정리 (같은 모습 = 같은 JSON). 저장 직전·되돌리기 비교에 씀 */
export function canonicalLook(look) {
  return {
    version: LOOK_VERSION,
    regions: Object.fromEntries(Object.entries(look.regions ?? {}).sort(([a], [b]) => a - b).map(([k, v]) => [k, String(v).toLowerCase()])),
    edge: look.edge ? String(look.edge).toLowerCase() : null,
    pattern: look.pattern ? {
      kind: look.pattern.kind, color: String(look.pattern.color).toLowerCase(),
      region: Number.isInteger(look.pattern.region) ? look.pattern.region : -1,
      scale: r4(clamp(Number(look.pattern.scale) || 1, ...PATTERN_SCALE)),
    } : null,
    stickers: (look.stickers ?? []).map((s) => ({
      stockId: s.stockId, u: r4(clamp(s.u, 0, 1)), v: r4(clamp(s.v, 0, 1)),
      size: r4(clamp(s.size, ...STICKER_SIZE)), rotation: Math.round(((((s.rotation ?? 0) + 180) % 360 + 360) % 360) - 180),
      color: s.color ? String(s.color).toLowerCase() : null, flip: !!s.flip,
    })),
    finish: look.finish ?? 'matte',
  };
}

/**
 * 검사: 클라이언트 값을 믿지 않는 서버와 같은 규칙. 반환 오류 목록 (빈 배열 = 통과)
 * regionCount = 생성된 몸통의 영역 수 (없는 영역 색은 거절)
 */
export function validateLook(look, regionCount) {
  const errs = [];
  if (!look || typeof look !== 'object') return ['look'];
  if (look.version !== LOOK_VERSION) errs.push('version');
  const regions = look.regions;
  if (!regions || typeof regions !== 'object' || Array.isArray(regions)) errs.push('regions');
  else for (const [k, v] of Object.entries(regions)) {
    if (!/^\d+$/.test(k) || Number(k) >= regionCount) errs.push(`regions.${k}`);
    else if (!HEX.test(v)) errs.push(`regions.${k}.color`);
  }
  if (look.edge !== null && !HEX.test(look.edge)) errs.push('edge');
  if (look.pattern !== null) {
    const p = look.pattern;
    if (!p || !PATTERNS.includes(p.kind)) errs.push('pattern.kind');
    else {
      if (!HEX.test(p.color)) errs.push('pattern.color');
      if (!Number.isInteger(p.region) || p.region < -1 || p.region >= regionCount) errs.push('pattern.region');
      if (!(p.scale >= PATTERN_SCALE[0] && p.scale <= PATTERN_SCALE[1])) errs.push('pattern.scale');
    }
  }
  if (!Array.isArray(look.stickers) || look.stickers.length > MAX_STICKERS) errs.push('stickers');
  else look.stickers.forEach((s, i) => {
    if (!STICKER_IDS.includes(s?.stockId)) errs.push(`stickers.${i}.stockId`);
    if (!(s?.u >= 0 && s.u <= 1 && s.v >= 0 && s.v <= 1)) errs.push(`stickers.${i}.position`);
    if (!(s?.size >= STICKER_SIZE[0] && s.size <= STICKER_SIZE[1])) errs.push(`stickers.${i}.size`);
    if (!(Number.isFinite(s?.rotation) && s.rotation >= -180 && s.rotation <= 180)) errs.push(`stickers.${i}.rotation`);
    if (s?.color !== null && !HEX.test(s?.color)) errs.push(`stickers.${i}.color`);
    if (typeof s?.flip !== 'boolean') errs.push(`stickers.${i}.flip`);
  });
  if (!FINISHES.includes(look.finish)) errs.push('finish');
  return errs;
}

const rgbOf = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** 영역 색 (look 에 없으면 생성 직후 색) */
export const regionColor = (paint, look, id) => look.regions?.[String(id)] ?? paint.regions[id]?.soft ?? '#ffffff';
/** 두께 면 색: 직접 고른 색, 아니면 가장자리 영역의 지금 색 */
export const edgeColor = (paint, look) => look.edge ?? regionColor(paint, look, paint.edge ?? 0);

// 무늬가 켜지는 칸인지 (x, y 텍스처 칸 · period 칸)
function patternOn(kind, x, y, period) {
  switch (kind) {
    case 'stripes': return Math.floor(y / period) % 2 === 0;
    case 'diagonal': return ((Math.floor((x + y) / period) % 2) + 2) % 2 === 0;
    case 'checker': return (Math.floor(x / period) + Math.floor(y / period)) % 2 === 0;
    case 'dots': {
      const cx = (Math.floor(x / period) + 0.5) * period, cy = (Math.floor(y / period) + 0.5) * period;
      return (x - cx) ** 2 + (y - cy) ** 2 <= (period * 0.3) ** 2;
    }
    case 'zigzag': {
      const tri = Math.abs(((x / period) % 2 + 2) % 2 - 1) * period * 0.6;
      return Math.floor((y + tri) / period) % 2 === 0;
    }
    default: return false;
  }
}

/**
 * look → 옆면 텍스처 RGBA. stock = Map(stockId → { width, height, data, tint })
 * 순서: 영역 색 → 무늬(고른 영역에만) → 스티커(몸통 밖은 잘림) — 차 꾸미기 합성 순서(바탕 → 보조 → decal)와 같은 생각
 */
export function composeLook(paint, look, stock = new Map(), out = null) {
  const { width: w, height: h, labels, mask } = paint;
  const px = out ?? new Uint8ClampedArray(w * h * 4);
  const colors = paint.regions.map((r) => rgbOf(regionColor(paint, look, r.id)));
  for (let i = 0; i < labels.length; i++) {
    const c = colors[labels[i]] ?? colors[0];
    px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2]; px[i * 4 + 3] = 255;
  }
  const p = look.pattern;
  if (p && PATTERNS.includes(p.kind)) {
    const pc = rgbOf(p.color), period = Math.max(2, Math.round(h * 0.12 * (p.scale || 1)));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (p.region >= 0 && labels[i] !== p.region) continue;
      if (patternOn(p.kind, x, y, period)) { px[i * 4] = pc[0]; px[i * 4 + 1] = pc[1]; px[i * 4 + 2] = pc[2]; }
    }
  }
  for (const s of look.stickers ?? []) drawSticker(px, w, h, mask, s, stock.get(s.stockId));
  return px;
}

// 스티커 한 장: 텍스처 칸마다 스티커 이미지의 어느 칸인지 거꾸로 계산 (회전·뒤집기), 알파 섞기
function drawSticker(px, w, h, mask, s, img) {
  if (!img) return;
  const sh = s.size * h, sw = sh * (img.width / img.height);
  const cx = s.u * w, cy = s.v * h, a = (s.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const reach = Math.hypot(sw, sh) / 2;
  const tint = img.tint === 'secondary' && s.color ? rgbOf(s.color) : null;
  const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(w - 1, Math.ceil(cx + reach));
  const y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(h - 1, Math.ceil(cy + reach));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x;
    if (mask && !mask[i]) continue; // 몸통 밖(두께 면으로 번진 칸)에는 붙이지 않음
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    let lx = (dx * cos + dy * sin) / sw + 0.5, ly = (-dx * sin + dy * cos) / sh + 0.5;
    if (lx < 0 || lx >= 1 || ly < 0 || ly >= 1) continue;
    if (s.flip) lx = 1 - lx;
    const j = (Math.floor(ly * img.height) * img.width + Math.floor(lx * img.width)) * 4;
    const al = img.data[j + 3] / 255;
    if (al <= 0) continue;
    const src = tint ?? [img.data[j], img.data[j + 1], img.data[j + 2]];
    for (let k = 0; k < 3; k++) px[i * 4 + k] = px[i * 4 + k] * (1 - al) + src[k] * al;
  }
}

/** 스티커 기본값 (가운데 위쪽) */
export const newSticker = (stockId, u = 0.5, v = 0.45) => ({ stockId, u, v, size: 0.28, rotation: 0, color: STOCK.items.find((s) => s.stockId === stockId)?.tint === 'secondary' ? '#ffffff' : null, flip: false });
export const stickerInfo = (stockId) => STOCK.items.find((s) => s.stockId === stockId) ?? null;
