// ============================================================
//  MVP 5 집·부동산 API — backend PropertyController
//  가격·소유자·공간은 서버가 정함. 클라이언트는 필지·공간 id 만 보냄
// ============================================================
import { call } from './v1.js';

export const propertyApi = {
  // GET /properties → { items: [{ parcelId, parcelCode, name, district, propertyType, price, status: AVAILABLE|SOLD|MINE|UNAVAILABLE, furnitureAllowance }] }
  parcels: () => call('GET', '/properties'),
  // POST /property-parcels/{id}/purchase + Idempotency-Key (본문 없음) → 201 { propertyId, spaceId, price, coinBalance }
  //  422 INSUFFICIENT_COIN · 409 ALREADY_OWNED | PARCEL_SOLD | PARCEL_NOT_FOR_SALE
  purchase: (parcelId, key) => call('POST', `/property-parcels/${encodeURIComponent(parcelId)}/purchase`, null, key),
  // 서버 카탈로그 가격으로 한 개 구매. 재시도 시 같은 Idempotency-Key 사용.
  purchaseFurniture: (itemId, key) => call('POST', `/furniture/${encodeURIComponent(itemId)}/purchase`, null, key),
  // GET /me/properties → { items: [{ propertyId, parcelId, name, spaceId, layoutVersion, ... }] }
  mine: () => call('GET', '/me/properties'),
  // GET /me/space-presence → { spaceId, returnPosition } | null (204)
  presence: () => call('GET', '/me/space-presence'),
  // POST /spaces/{id}/enter { returnPosition: {x,z,ry} } → { spaceId, name, layoutVersion, furnitureAllowance, items, returnPosition }
  enter: (spaceId, returnPosition) => call('POST', `/spaces/${encodeURIComponent(spaceId)}/enter`, { returnPosition }),
  // POST /spaces/{id}/exit → { returnPosition }
  exit: (spaceId) => call('POST', `/spaces/${encodeURIComponent(spaceId)}/exit`),
  // GET /spaces/{id}/placements → { layoutVersion, furnitureAllowance, items: [{ id, itemId, x, z, rot }] }
  placements: (spaceId) => call('GET', `/spaces/${encodeURIComponent(spaceId)}/placements`),
  // PUT /spaces/{id}/placements { layoutVersion, items } → 새 배치 · 409 STALE_VERSION
  saveLayout: (spaceId, layoutVersion, items) => call('PUT', `/spaces/${encodeURIComponent(spaceId)}/placements`, { layoutVersion, items }),
};
