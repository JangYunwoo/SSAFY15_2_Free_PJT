import { call, newKey } from './v1.js';

export const fishingApi = {
  cast: () => call('POST', '/fishing/casts', null, newKey()),
  claim: (castId) => call('POST', `/fishing/casts/${encodeURIComponent(castId)}/claim`, null, newKey()),
  inventory: () => call('GET', '/fishing/catches'),
  sell: (fishId, key = newKey()) => call('POST', `/fishing/catches/${encodeURIComponent(fishId)}/sell`, null, key),
  sellAll: (key = newKey()) => call('POST', '/fishing/catches/sell-all', null, key),
};

/** 하루 생선 매입 한도 안내. sale = 서버 dailySale · fishSale { cap, sold, remaining, resetAt } (오전 5시 초기화) */
export const fishSaleLimitText = (sale) => !sale ? ''
  : sale.remaining > 0 ? `오늘 매입 한도 ${sale.remaining.toLocaleString()} / ${sale.cap.toLocaleString()}냥 남음`
    : '오늘 매입 한도를 다 채웠어요 · 내일 오전 5시부터 다시 사들여요';
