// ============================================================
//  seoul-car v1 템플릿 자산 불러오기 (마스크·바탕 그림·stock decal)
//  - 자산은 shared/vehicle-customization/ 의 불변 PNG. 프런트 번들에 같이 들어간다 (URL 이 아니라 해시로 무결성 확인)
//  - 받은 PNG 를 직접 decode 해서 raw RGBA SHA-256 을 manifest 값과 비교. 다르면 바로 실패 (조용히 다른 그림으로 합성하지 않음)
//  - loadBytes(url) 는 바꿔 끼울 수 있다: 브라우저는 fetch, node 테스트는 fs
// ============================================================
import { MANIFEST, STOCK } from './customization.js';
import { decodePng, sha256Hex } from './png.js';

// Vite 가 빌드할 때 이 new URL(...) 들을 자산 파일로 복사한다 (문자열 그대로여야 함)
export const ASSET_URLS = {
  bodyMask: new URL('../../../shared/vehicle-customization/templates/seoul-car/v1/body-mask.png', import.meta.url).href,
  secondaryMask: new URL('../../../shared/vehicle-customization/templates/seoul-car/v1/secondary-mask.png', import.meta.url).href,
  protectedMask: new URL('../../../shared/vehicle-customization/templates/seoul-car/v1/protected-mask.png', import.meta.url).href,
  baseImage: new URL('../../../shared/vehicle-customization/templates/seoul-car/v1/base.png', import.meta.url).href,
};
export const STOCK_URLS = {
  'stripe-01': new URL('../../../shared/vehicle-customization/stock-decals/stripe-01.png', import.meta.url).href,
  'stripe-02': new URL('../../../shared/vehicle-customization/stock-decals/stripe-02.png', import.meta.url).href,
  'star-01': new URL('../../../shared/vehicle-customization/stock-decals/star-01.png', import.meta.url).href,
  'heart-01': new URL('../../../shared/vehicle-customization/stock-decals/heart-01.png', import.meta.url).href,
  'bolt-01': new URL('../../../shared/vehicle-customization/stock-decals/bolt-01.png', import.meta.url).href,
  'flame-01': new URL('../../../shared/vehicle-customization/stock-decals/flame-01.png', import.meta.url).href,
  'circle-01': new URL('../../../shared/vehicle-customization/stock-decals/circle-01.png', import.meta.url).href,
  'checker-01': new URL('../../../shared/vehicle-customization/stock-decals/checker-01.png', import.meta.url).href,
  'paw-01': new URL('../../../shared/vehicle-customization/stock-decals/paw-01.png', import.meta.url).href,
};

export class AssetIntegrityError extends Error {
  constructor(name, want, have) {
    super(`꾸미기 자산 ${name} 이 계약과 달라요 (raw RGBA SHA-256 ${have} ≠ ${want})`);
    this.name = 'AssetIntegrityError'; this.code = 'ASSET_INTEGRITY'; this.asset = name;
  }
}

export async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`자산을 받지 못했어요 (${res.status}) ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** PNG 바이트 → 이미지, 해시가 맞는지까지 (want 가 없으면 해시 검사 없이) */
export async function decodeVerified(name, bytes, want, size) {
  const img = await decodePng(bytes);
  if (size && (img.width !== size.width || img.height !== size.height)) {
    throw new AssetIntegrityError(name, `${size.width}x${size.height}`, `${img.width}x${img.height}`);
  }
  img.rawRgbaSha256 = await sha256Hex(img.data);
  if (want && img.rawRgbaSha256 !== want) throw new AssetIntegrityError(name, want, img.rawRgbaSha256);
  return img;
}

// 보호 부품 색: protected mask 픽셀마다 어느 영역 색인지 (archTrims → lights 순서로 처음 맞는 것)
function insideShape(s, x, y) {
  if (s.shape === 'rect') return x >= s.x0 && x < s.x1 && y >= s.y0 && y < s.y1;
  if (s.shape === 'ring') { const d = (x - s.cx) ** 2 + (y - s.cy) ** 2; return d >= s.r0 * s.r0 && d < s.r1 * s.r1; }
  if (s.shape === 'circle') return (x - s.cx) ** 2 + (y - s.cy) ** 2 < s.radius * s.radius;
  throw new Error(`모르는 모양 ${s.shape}`);
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export function protectedColors(manifest, protectedMask) {
  const { width, height } = manifest.logicalSize, out = new Uint8Array(width * height * 3);
  const regions = [...manifest.regions.archTrims, ...manifest.regions.lights].map((r) => ({ r, rgb: hex(r.color) }));
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const i = py * width + px;
    if (!protectedMask.data[i * 4 + 3]) continue;
    const hit = regions.find(({ r }) => insideShape(r, px + 0.5, py + 0.5));
    if (!hit) throw new Error(`보호 마스크 (${px}, ${py}) 가 어느 영역에도 없어요`);
    out.set(hit.rgb, i * 3);
  }
  return out;
}

/**
 * 템플릿 하나를 다 불러온다.
 * 돌려주는 값: { manifest, size, masks: { body, secondary, protected }, base, protectedRgb, stock: Map(stockId → 이미지+정보) }
 */
export async function loadTemplate({ loadBytes = fetchBytes, manifest = MANIFEST, stockCatalog = STOCK, urls = ASSET_URLS, stockUrls = STOCK_URLS } = {}) {
  const size = manifest.logicalSize;
  const one = async (key) => decodeVerified(key, await loadBytes(urls[key]), manifest.assets[key].rawRgbaSha256, size);
  const [body, secondary, prot, base] = await Promise.all(['bodyMask', 'secondaryMask', 'protectedMask', 'baseImage'].map(one));
  const stock = new Map();
  await Promise.all(stockCatalog.items.map(async (s) => {
    const url = stockUrls[s.stockId];
    if (!url) throw new Error(`stock decal ${s.stockId} 자산 주소가 없어요`);
    const img = await decodeVerified(s.stockId, await loadBytes(url), s.rawRgbaSha256, { width: s.width, height: s.height });
    stock.set(s.stockId, Object.assign(img, { stockId: s.stockId, label: s.label, tint: s.tint }));
  }));
  return { manifest, size, masks: { body, secondary, protected: prot }, base, protectedRgb: protectedColors(manifest, prot), stock };
}

/**
 * preset 의 upload decal 들을 받아 decode 하고 서버가 알려 준 rawRgbaSha256 과 맞는지 본다.
 * decalFiles: CustomizationResponse.decalFiles · have: 이미 받은 이미지 Map (편집 중 올린 것) · 돌려주는 값: Map(fileId → 이미지)
 */
export async function loadUploadDecals(doc, decalFiles = [], { loadBytes = fetchBytes, have = new Map() } = {}) {
  const out = new Map();
  const ids = [...new Set(doc.decals.filter((d) => d.ref.kind === 'upload').map((d) => d.ref.fileId))];
  await Promise.all(ids.map(async (id) => {
    const meta = decalFiles.find((f) => f.fileId === id);
    const known = have.get(id);
    if (known && (!meta || known.rawRgbaSha256 === meta.rawRgbaSha256)) { out.set(id, known); return; }
    if (!meta?.url) throw Object.assign(new Error(`올린 그림 ${id} 의 주소가 없어요`), { code: 'DECAL_MISSING' });
    const img = await decodeVerified(`decal ${id}`, await loadBytes(meta.url), meta.rawRgbaSha256);
    out.set(id, Object.assign(img, { tint: 'none' }));
  }));
  return out;
}

// 브라우저에서는 한 번만 받는다 (실패는 기억하지 않음)
let shared = null;
export function sharedTemplate(opts) {
  if (!shared) {
    shared = loadTemplate(opts);
    shared.catch(() => { shared = null; });
  }
  return shared;
}
