import { call } from './v1.js';
export const customizationApi = {
  state: () => call('GET', '/me/customization'),
  initialize: (look) => call('PUT', '/me/customization/profile', look),
  buy: (itemId, count, key) => call('POST', '/me/customization/purchases', { itemId, count }, key),
  equip: (slot, itemId, key) => call('PUT', '/me/customization/equipment', { slot, itemId }, key),
  house: (items, revision, key) => call('PUT', '/me/customization/house', { items, revision }, key),
};
