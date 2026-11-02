// ============================================================
//  배치형 단독주택 API — backend property/HomeSiteController (규칙 shared/home-sites.json)
//  GET  /home-sites → { items: [{ propertyId, spaceId, ownerName, x, z, rot, style, roof, wall, revision, level }] } (손님도 · level 4~ 는 2층집)
//       spaceId 로 로그인한 누구나 들어가 구경 (POST /spaces/{spaceId}/enter · 가구는 주인만)
//  POST /home-sites/purchase + Idempotency-Key { roof, wall } → 201 { propertyId, spaceId, price, coinBalance, look, placement: null }
//       409 HOME_LIMIT_REACHED | PROPERTY_LIMIT_REACHED · 422 INSUFFICIENT_COIN · 400 INVALID_HOME_LOOK
//  PUT  /me/properties/{id}/home-placement + Idempotency-Key { x, z, rot, style, roof, wall } → { propertyId, placement, fee, coinBalance }
//       처음 놓기 무료 · 옮기기 이사비 · 모양 · 색만 바꾸기 색칠비 · style 이 없으면 지금 모양 그대로 · 400 INVALID_HOME_SPOT · 422 HOME_SPOT_BLOCKED{reason}
//       409 HOME_SPOT_TAKEN | HOME_TOO_FAR | NOT_ON_ISLAND
//  POST /me/properties/{id}/home-expansion + Idempotency-Key { level } → { propertyId, homeLevel, price, coinBalance, revision }
//       한 단계씩 (level = 지금 + 1 · 값 shared/home-sites.json levels) · 409 HOME_LEVEL_CHANGED | HOME_MAX_LEVEL · 422 INSUFFICIENT_COIN
//  📮 방명록 (집 앞 우체통 · 회원만) — backend property/HomeGuestbookController
//  GET  /home-sites/{id}/guestbook?before= → 집주인 { mine: true, ownerName, items: [{ id, authorName, body, at }], more, maxLength }
//                                          손님 { mine: false, ownerName, items: 이 집이 받은 방명록 (다른 사람 것도), more, remaining, maxLength }
//  POST /home-sites/{id}/guestbook { text } → 201 { item, remaining } · 409 GUESTBOOK_OWN_HOME | GUESTBOOK_TOO_FAR | NOT_ON_ISLAND · 429 GUESTBOOK_LIMIT
//       받은 사람이 섬에 있으면 바로, 없으면 다음 접속 때 메일 GUESTBOOK
// ============================================================
import { call } from './v1.js';

export const homeSiteApi = {
  list: () => call('GET', '/home-sites'),
  purchase: (look, key) => call('POST', '/home-sites/purchase', { roof: look.roof, wall: look.wall }, key),
  place: (propertyId, spot, key) => call('PUT', `/me/properties/${encodeURIComponent(propertyId)}/home-placement`,
    { x: spot.x, z: spot.z, rot: spot.rot, style: spot.style, roof: spot.roof, wall: spot.wall }, key),
  expand: (propertyId, level, key) => call('POST', `/me/properties/${encodeURIComponent(propertyId)}/home-expansion`, { level }, key),
  guestbook: (propertyId, before) => call('GET', `/home-sites/${encodeURIComponent(propertyId)}/guestbook${before ? `?before=${before}` : ''}`),
  writeGuestbook: (propertyId, text) => call('POST', `/home-sites/${encodeURIComponent(propertyId)}/guestbook`, { text }),
};
