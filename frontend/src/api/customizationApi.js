import { call } from './v1.js';
export const customizationApi = {
  state: () => call('GET', '/me/customization'),
  initialize: (look) => call('PUT', '/me/customization/profile', look),
  buy: (itemId, count, key) => call('POST', '/me/customization/purchases', { itemId, count }, key),
  equip: (slot, itemId, key) => call('PUT', '/me/customization/equipment', { slot, itemId }, key),
  // 👗 피팅룸: 입어 본 착장 { 부위: 아이템 id } 의 없는 것을 모두 사고 그대로 장착 (한 번에) → { ...상태, bought, spent }
  checkout: (outfit, key) => call('POST', '/me/customization/checkout', { outfit }, key),
  // 🎁 세트: 없는 것을 할인가로 사고 세트 전체를 장착 → { ...상태, bought, spent }
  buySet: (setId, key) => call('POST', `/me/customization/sets/${encodeURIComponent(setId)}`, null, key),
  applyDrawnHair: (creationId, expectedRevision, key) => call('PUT', '/me/customization/drawn-hair', { creationId, expectedRevision }, key),
  applyDrawnTop: (creationId, expectedRevision, key) => call('PUT', '/me/customization/drawn-top', { creationId, expectedRevision }, key),
  house: (items, revision, key) => call('PUT', '/me/customization/house', { items, revision }, key),
  // 👕 옷장: 얼굴 부위 · 머리 모양 · 피부/털/머리/신발/바지 색 (무료)
  base: (patch, key) => call('PUT', '/me/customization/base', patch, key),
  // 코디: { items: [{ id, name, outfit: { top, bottom, onepiece, outer, neckAcc, hat, faceAcc, backAcc, shoe, pants }, at }], limit }
  outfits: () => call('GET', '/me/customization/outfits'),
  saveOutfit: (name) => call('POST', '/me/customization/outfits', { name }),
  deleteOutfit: (id) => call('DELETE', `/me/customization/outfits/${encodeURIComponent(id)}`),
  wearOutfit: (id, key) => call('POST', `/me/customization/outfits/${encodeURIComponent(id)}/wear`, null, key),
  applyDesign: (slot, designVersionId, expectedCustomizationRevision, shirt, key) => call('PUT', `/me/design-targets/${encodeURIComponent(slot)}/application`, { designVersionId, expectedCustomizationRevision, shirt }, key),
  removeDesign: (slot, expectedCustomizationRevision, key) => call('DELETE', `/me/design-targets/${encodeURIComponent(slot)}/application`, { expectedCustomizationRevision }, key),
};
