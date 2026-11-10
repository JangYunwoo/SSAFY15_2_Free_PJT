// ============================================================
//  MVP 5 집·부동산 API — backend PropertyController
//  가격·소유자·공간은 서버가 정함. 클라이언트는 필지·공간 id 만 보냄
// ============================================================
import { call } from './v1.js';

export const propertyApi = {
  templates: () => call('GET', '/property-building-templates'),
  build: (propertyId, templateCode, key) => call('POST', `/me/properties/${encodeURIComponent(propertyId)}/build`, { templateCode }, key),
  invite: (spaceId) => call('POST', `/spaces/${encodeURIComponent(spaceId)}/invitations`),
  revokeInvites: (spaceId) => call('DELETE', `/spaces/${encodeURIComponent(spaceId)}/invitations`),
  // GET /properties → { maxProperties, heldProperties, items: [{ parcelId, parcelCode, name, district, propertyType, propertyClass, classDisplayName,
  //   price, incomePerMinute, maintenancePerMinute, netIncomePerMinute, paybackMinutes, status: AVAILABLE|SOLD|MINE|UNAVAILABLE,
  //   requirements: { maxProperties, heldProperties, coinBalance, blockers: [PROPERTY_LIMIT_REACHED|INSUFFICIENT_COIN] }, ownerName, spaceId?(남의 집 구경 가능할 때), buildingCode, unitLabel, furnitureAllowance }] }
  parcels: () => call('GET', '/properties'),
  // GET /properties/{id} → 위 항목 하나. 구매 확인 직전에 서버 가격을 다시 받음
  parcel: (parcelId) => call('GET', `/properties/${encodeURIComponent(parcelId)}`),
  // GET /properties/{id}/market → { parcelId, currentPrice, pricingModel: 'SYSTEM_QUOTE', asOf, history: [{ price, recordedAt }], ownerName }
  market: (parcelId) => call('GET', `/properties/${encodeURIComponent(parcelId)}/market`),
  // POST /property-parcels/{id}/purchase + Idempotency-Key (본문 없음) → 201 { operationId, propertyId, parcelId, spaceId, price, coinBalance, releasedFloors? }
  //  422 INSUFFICIENT_COIN · 409 ALREADY_OWNED | PARCEL_SOLD | PARCEL_NOT_FOR_SALE
  purchase: (parcelId, key) => call('POST', `/property-parcels/${encodeURIComponent(parcelId)}/purchase`, null, key),
  // 서버 카탈로그 가격으로 한 개 구매. 재시도 시 같은 Idempotency-Key 사용.
  purchaseFurniture: (itemId, key) => call('POST', `/furniture/${encodeURIComponent(itemId)}/purchase`, null, key),
  // GET /me/properties → { serverTime, maxProperties, heldProperties,
  //   items: [{ propertyId, parcelId, name, spaceId, layoutVersion, propertyClass, status, purchasePrice, purchasedAt, homeSite, placement, homeLevel, wallpaper, floor, wallpaperPattern, floorPattern, door, stairs, window,
  //     claimableIncome, incomeCalculatedAt, sellQuote: { currentPrice, purchasePrice, basis, gross, fee, payout, paybackMinutes }, canSell,
  //     sellBlockers: [{ code: PROPERTY_COLLATERALIZED (details { loanStatus: ACTIVE|OVERDUE, activeLoans }) | PROPERTY_RESALE_COOLDOWN (details { availableAt }), message, details }] }] }
  //  basis = 견적 기준 가격 (서버 PROPERTY_SELL_BASIS: CURRENT 면 currentPrice, MIN_PURCHASE 면 min(currentPrice, purchasePrice))
  //  차고 칸 · 주차 · 차 보유 한도는 없음 (V20261026021123) — 판매를 막는 건 대출 담보뿐
  mine: () => call('GET', '/me/properties'),
  // POST /me/properties/{id}/claim-income + Idempotency-Key → 200 { operationId, propertyId, claimedIncome, wholeMinutes, incomeCalculatedAt, coinBalance }
  claimIncome: (propertyId, key) => call('POST', `/me/properties/${encodeURIComponent(propertyId)}/claim-income`, null, key),
  // POST /me/properties/{id}/sell + Idempotency-Key → 200 { operationId, propertyId, name, currentPrice, purchasePrice, basis, gross, fee, payout, settledIncome, coinBalance }
  //  404 PROPERTY_NOT_OWNED · 409 PROPERTY_COLLATERALIZED { loans: [{ loanId, status }] } | PROPERTY_RESALE_COOLDOWN { availableAt } | PROPERTY_ALREADY_SOLD
  sell: (propertyId, key) => call('POST', `/me/properties/${encodeURIComponent(propertyId)}/sell`, null, key),
  // GET /me/property-transfers → { items: [{ transferId, propertyId, propertyName, transferType: CREATE|SALE, counterparty, createdAt }] }
  transfers: () => call('GET', '/me/property-transfers'),
  // GET /me/space-presence → { spaceId, returnPosition } | null (204)
  presence: () => call('GET', '/me/space-presence'),
  // POST /spaces/{id}/enter { returnPosition: {x,z,ry} } → { spaceId, name, layoutVersion, furnitureAllowance, items, wallpaper, floor, wallpaperPattern, floorPattern, door, stairs, window, returnPosition }
  enter: (spaceId, returnPosition) => call('POST', `/spaces/${encodeURIComponent(spaceId)}/enter`, { returnPosition }),
  // POST /spaces/{id}/exit → { returnPosition }
  exit: (spaceId) => call('POST', `/spaces/${encodeURIComponent(spaceId)}/exit`),
  // GET /spaces/{id}/placements → { layoutVersion, furnitureAllowance, items: [{ id, itemId, x, z, rot }] }
  placements: (spaceId) => call('GET', `/spaces/${encodeURIComponent(spaceId)}/placements`),
  // PUT /spaces/{id}/placements { layoutVersion, items } → 새 배치 · 409 STALE_VERSION
  saveLayout: (spaceId, layoutVersion, items) => call('PUT', `/spaces/${encodeURIComponent(spaceId)}/placements`, { layoutVersion, items }),
  // PUT /me/spaces/{id}/{wallpaper|floor|door|stairs|window} + Idempotency-Key { color: '#rrggbb' | null, pattern: id | null }
  //   → 200 { spaceId, wallpaper · wallpaperPattern | floor · floorPattern | door | stairs | window, price, coinBalance }
  //  논현 홈데코 (값은 shared/home-decor.json) · 지금과 같거나 둘 다 null(기본) 이면 무료 · 문 · 계단 · 창문은 무늬만 · 계단은 2층집부터 (409 NO_STAIRS)
  //  400 INVALID_WALLPAPER | INVALID_FLOOR | INVALID_DOOR | INVALID_STAIRS | INVALID_WINDOW · 404 SPACE_NOT_FOUND · 422 INSUFFICIENT_COIN
  paint: (spaceId, part, { color = null, pattern = null }, key) => call('PUT', `/me/spaces/${encodeURIComponent(spaceId)}/${part}`, { color, pattern }, key),
};
