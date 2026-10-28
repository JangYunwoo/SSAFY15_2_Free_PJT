// ============================================================
//  배치형 단독주택 API — backend property/HomeSiteController (규칙 shared/home-sites.json)
//  GET  /home-sites → { items: [{ propertyId, ownerName, x, z, rot, style, roof, wall, revision }] } (손님도)
//  POST /home-sites/purchase + Idempotency-Key { roof, wall } → 201 { propertyId, spaceId, price, coinBalance, look, placement: null }
//       409 HOME_LIMIT_REACHED | PROPERTY_LIMIT_REACHED · 422 INSUFFICIENT_COIN · 400 INVALID_HOME_LOOK
//  PUT  /me/properties/{id}/home-placement + Idempotency-Key { x, z, rot, style, roof, wall } → { propertyId, placement, fee, coinBalance }
//       처음 놓기 무료 · 옮기기 이사비 · 모양 · 색만 바꾸기 색칠비 · style 이 없으면 지금 모양 그대로 · 400 INVALID_HOME_SPOT · 422 HOME_SPOT_BLOCKED{reason}
//       409 HOME_SPOT_TAKEN | HOME_TOO_FAR | NOT_ON_ISLAND
// ============================================================
import { call } from './v1.js';

export const homeSiteApi = {
  list: () => call('GET', '/home-sites'),
  purchase: (look, key) => call('POST', '/home-sites/purchase', { roof: look.roof, wall: look.wall }, key),
  place: (propertyId, spot, key) => call('PUT', `/me/properties/${encodeURIComponent(propertyId)}/home-placement`,
    { x: spot.x, z: spot.z, rot: spot.rot, style: spot.style, roof: spot.roof, wall: spot.wall }, key),
};
