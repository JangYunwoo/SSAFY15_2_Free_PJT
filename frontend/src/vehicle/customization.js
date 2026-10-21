// ============================================================
//  Customization v1 값 다루기: 기본값 · 저장 전 정리(canonicalize) · source 전이
//  - 정본은 서버 JSON. 여기서는 편집기가 보낼 모양을 schema 에 맞게 다듬기만 한다
//  - 숫자 반올림: x·y·scale·opacity 소수 4자리, rotation 소수 2자리 (서버·worker 와 같은 값이 나오게)
// ============================================================
import MANIFEST from '../../../shared/vehicle-customization/templates/seoul-car.v1.json' with { type: 'json' };
import STOCK from '../../../shared/vehicle-customization/stock-decals.v1.json' with { type: 'json' };
import { CONTRACT, normalizeRotation } from './schema.js';

export { MANIFEST, STOCK };
export const TEMPLATE_CODE = MANIFEST.templateCode;
export const TEMPLATE_VERSION = MANIFEST.templateVersion;
export const MAX_DECALS = CONTRACT.limits.maxDecals;
export const PRESET_NAME_MAX = CONTRACT.limits.presetNameMaxLength;
export const FINISHES = ['matte', 'glossy', 'metallic'];
export const SIDES = MANIFEST.supportedSides;

// 서버가 기준 차량을 줄 때 만드는 기본 preset 과 같은 값 (API 문서 §2)
export const DEFAULT_LOOK = Object.freeze({ bodyColor: '#FF8FA3', secondaryColor: '#FFFFFF', finish: 'matte', source: 'manual' });

export function defaultCustomization(vehicleAssetId) {
  return {
    version: 1, vehicleAssetId, templateCode: TEMPLATE_CODE, templateVersion: TEMPLATE_VERSION,
    bodyColor: DEFAULT_LOOK.bodyColor, secondaryColor: DEFAULT_LOOK.secondaryColor, finish: DEFAULT_LOOK.finish,
    decals: [], source: DEFAULT_LOOK.source,
  };
}

const round = (v, digits) => { const k = 10 ** digits; return Math.round(v * k) / k; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// '#abc'·'abcdef'·'#AbCdEf' → '#AABBCC' 꼴. 알아볼 수 없으면 그대로 (schema 검사가 거절)
export function normalizeHex(c) {
  if (typeof c !== 'string') return c;
  let h = c.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((ch) => ch + ch).join('');
  return /^[0-9a-f]{6}$/i.test(h) ? `#${h.toUpperCase()}` : c;
}

export function canonicalRotation(r) {
  const n = normalizeRotation(r), out = round(n, 2);
  return out >= 180 ? normalizeRotation(out) : out; // 179.996 → 180 → -180
}

export function canonicalDecal(d) {
  const ref = d.ref?.kind === 'upload' ? { kind: 'upload', fileId: d.ref.fileId } : { kind: 'stock', stockId: d.ref?.stockId };
  return {
    ref, side: d.side,
    x: round(clamp(d.x, 0, 1), 4), y: round(clamp(d.y, 0, 1), 4),
    scale: clamp(round(d.scale, 4), 0.0001, 1),
    rotation: canonicalRotation(d.rotation), flipX: !!d.flipX,
    opacity: round(clamp(d.opacity, 0, 1), 4),
  };
}

/** 편집기 상태 → 서버로 보낼 Customization v1 (필드 순서도 고정) */
export function canonicalize(doc) {
  return {
    version: 1, vehicleAssetId: doc.vehicleAssetId,
    templateCode: doc.templateCode ?? TEMPLATE_CODE, templateVersion: doc.templateVersion ?? TEMPLATE_VERSION,
    bodyColor: normalizeHex(doc.bodyColor), secondaryColor: normalizeHex(doc.secondaryColor), finish: doc.finish,
    decals: (doc.decals ?? []).map(canonicalDecal), source: doc.source,
  };
}

// 의미 있는 편집 = bodyColor·secondaryColor·finish·decals 중 하나라도 달라짐 (contract.source.meaningfulEdit)
export function meaningfulChange(a, b) {
  return a.bodyColor !== b.bodyColor || a.secondaryColor !== b.secondaryColor || a.finish !== b.finish
    || JSON.stringify(a.decals) !== JSON.stringify(b.decals);
}

/** 편집 한 번 뒤의 source. image 는 첫 의미 있는 편집에서 mixed, mixed 는 되돌아가지 않음 */
export function nextSource(source, meaningful) {
  return meaningful ? CONTRACT.source.onFirstMeaningfulEdit[source] ?? source : source;
}

export const stockById = (id) => STOCK.items.find((s) => s.stockId === id) ?? null;
