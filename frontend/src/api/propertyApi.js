// ============================================================
//  MVP 5 집·부동산 API — backend PropertyController
//  가격·소유자·공간은 서버가 정함. 클라이언트는 필지·공간 id 만 보냄
// ============================================================
import { call } from './v1.js';

export const propertyApi = {
  shop: propertyId => call('GET', `/me/properties/${encodeURIComponent(propertyId)}/shop`),
  trade: (propertyId,itemCode,side,key) => call('POST', `/me/properties/${encodeURIComponent(propertyId)}/shop/trades`, {itemCode,side,count:1}, key),
  templates: () => call('GET', '/property-building-templates'),
  build: (propertyId, templateCode, key) => call('POST', `/me/properties/${encodeURIComponent(propertyId)}/build`, { templateCode }, key),
  invite: (spaceId) => call('POST', `/spaces/${encodeURIComponent(spaceId)}/invitations`),
  revokeInvites: (spaceId) => call('DELETE', `/spaces/${encodeURIComponent(spaceId)}/invitations`),
  visit: (code) => call('POST', '/property-visits', { code }),
  // GET /properties → { maxProperties, heldProperties, items: [{ parcelId, name, district, propertyType, propertyClass, classDisplayName,
  //   price, garageSlots, incomePerMinute, maintenancePerMinute, netIncomePerMinute, paybackMinutes, status: AVAILABLE|SOLD|MINE|UNAVAILABLE,
  //   requirements: { maxProperties, heldProperties, coinBalance, blockers: [PROPERTY_LIMIT_REACHED|INSUFFICIENT_COIN] }, furnitureAllowance }] }
  parcels: () => call('GET', '/properties'),
  // GET /properties/{id} → 위 항목 하나. 구매 확인 직전에 서버 가격을 다시 받음
  parcel: (parcelId) => call('GET', `/properties/${encodeURIComponent(parcelId)}`),
  market: (parcelId) => call('GET', `/properties/${encodeURIComponent(parcelId)}/market`),
  // POST /property-parcels/{id}/purchase + Idempotency-Key (본문 없음) → 201 { propertyId, spaceId, price, coinBalance }
  //  422 INSUFFICIENT_COIN · 409 ALREADY_OWNED | PARCEL_SOLD | PARCEL_NOT_FOR_SALE
  purchase: (parcelId, key) => call('POST', `/property-parcels/${encodeURIComponent(parcelId)}/purchase`, null, key),
  // 서버 카탈로그 가격으로 한 개 구매. 재시도 시 같은 Idempotency-Key 사용.
  purchaseFurniture: (itemId, key) => call('POST', `/furniture/${encodeURIComponent(itemId)}/purchase`, null, key),
  // GET /me/properties → { serverTime, maxProperties, heldProperties, capacity: { usedSlots, providedSlots, freeSlots },
  //   items: [{ propertyId, parcelId, name, spaceId, layoutVersion, propertyClass, status, garageSlots, occupancy, parkedVehicles,
  //     claimableIncome, incomeCalculatedAt, sellQuote: { currentPrice, gross, fee, payout, paybackMinutes }, canSell, sellBlockers: [{ code, message, details }] }],
  //   vehicles: [{ vehicleAssetId, status, parkedPropertyId, rowVersion, templateCode }] }
  mine: () => call('GET', '/me/properties'),
  // POST /me/properties/{id}/claim-income + Idempotency-Key → 200 { claimedIncome, wholeMinutes, incomeCalculatedAt, coinBalance }
  claimIncome: (propertyId, key) => call('POST', `/me/properties/${encodeURIComponent(propertyId)}/claim-income`, null, key),
  // POST /me/properties/{id}/sell + Idempotency-Key → 200 { payout, fee, gross, settledIncome, coinBalance }
  //  409 PROPERTY_HAS_VEHICLES | PROPERTY_COLLATERALIZED | VEHICLE_CAPACITY_EXCEEDED | PROPERTY_ALREADY_SOLD
  sell: (propertyId, key) => call('POST', `/me/properties/${encodeURIComponent(propertyId)}/sell`, null, key),
  // PUT /me/vehicles/{id}/parking { propertyId: uuid|null, expectedRowVersion } → { parkedPropertyId, rowVersion, changed }
  //  409 STALE_VEHICLE_VERSION | GARAGE_FULL
  park: (vehicleAssetId, propertyId, expectedRowVersion) =>
    call('PUT', `/me/vehicles/${encodeURIComponent(vehicleAssetId)}/parking`, { propertyId: propertyId ?? null, expectedRowVersion }),
  // GET /me/property-transfers → { items: [{ transferType: CREATE|SALE, counterparty, propertyName, createdAt }] }
  transfers: () => call('GET', '/me/property-transfers'),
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
