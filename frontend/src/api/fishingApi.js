import { call, newKey } from './v1.js';

export const fishingApi = {
  cast: () => call('POST', '/fishing/casts', null, newKey()),
  claim: (castId) => call('POST', `/fishing/casts/${encodeURIComponent(castId)}/claim`, null, newKey()),
  inventory: () => call('GET', '/fishing/catches'),
  sell: (fishId, key = newKey()) => call('POST', `/fishing/catches/${encodeURIComponent(fishId)}/sell`, null, key),
  sellAll: (key = newKey()) => call('POST', '/fishing/catches/sell-all', null, key),
};
