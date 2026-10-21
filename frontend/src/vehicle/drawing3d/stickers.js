// 그린 탈것 스티커 = 차 꾸미기 stock decal 그대로 (shared/vehicle-customization/stock-decals.v1.json)
// 받을 때 크기·RGBA 해시를 검사한다 (template.js decodeVerified). 처음 쓸 때 한 번만 받는다
import { STOCK } from '../customization.js';
import { decodeVerified, fetchBytes, STOCK_URLS } from '../template.js';

export async function loadStickers({ loadBytes = fetchBytes, urls = STOCK_URLS } = {}) {
  const out = new Map();
  await Promise.all(STOCK.items.map(async (s) => {
    const img = await decodeVerified(s.stockId, await loadBytes(urls[s.stockId]), s.rawRgbaSha256, { width: s.width, height: s.height });
    out.set(s.stockId, Object.assign(img, { stockId: s.stockId, label: s.label, tint: s.tint, url: urls[s.stockId] }));
  }));
  return out;
}

let shared = null;
export function sharedStickers() {
  shared ??= loadStickers().catch((e) => { shared = null; throw e; }); // 실패는 기억하지 않음
  return shared;
}
