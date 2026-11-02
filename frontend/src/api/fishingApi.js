import { call, newKey } from './v1.js';

export const fishingApi = {
  // spot = { x, z, water: 'sea' | 'han', bait } — 찌 위치 · 물 종류 힌트 (어종 · 등급 · 가격은 서버가 정함)
  cast: (spot = null) => call('POST', '/fishing/casts', spot, newKey()),
  // hook = 필드 낚시 연타 결과 { presses, hookMs } (서버가 등급 표로 다시 검증 · 없으면 예전 규칙)
  claim: (castId, hook = null) => call('POST', `/fishing/casts/${encodeURIComponent(castId)}/claim`, hook, newKey()),
  inventory: () => call('GET', '/fishing/catches'),
  collection: () => call('GET', '/fishing/collection'),
  collectionDetail: (code) => call('GET', `/fishing/collection/${encodeURIComponent(code)}`),
  flags: () => call('GET', '/fishing/flags'),
  // 배낚시 출항권 (20분 · 배 종류 · 목적지 구역)
  boat: () => call('GET', '/fishing/boat'),
  startBoatTrip: (boatType, zone, key = newKey()) => call('POST', '/fishing/boat/trips', { boatType, zone }, key),
  endBoatTrip: () => call('POST', '/fishing/boat/trips/current/end', null, newKey()),
  // 관리자가 승인한 물고기 3D (8번 생성 플랫폼). 승인본이 없는 어종은 목록에 없음
  fishModels: () => call('GET', '/fish-models'),
  sell: (fishId, key = newKey()) => call('POST', `/fishing/catches/${encodeURIComponent(fishId)}/sell`, null, key),
  sellAll: (key = newKey()) => call('POST', '/fishing/catches/sell-all', null, key),
};

/** 하루 생선 매입 한도 안내. sale = 서버 dailySale · fishSale { cap, sold, remaining, resetAt } (오전 5시 초기화) */
export const fishSaleLimitText = (sale) => !sale ? ''
  : sale.remaining > 0 ? `오늘 매입 한도 ${sale.remaining.toLocaleString()} / ${sale.cap.toLocaleString()}냥 남음`
    : '오늘 매입 한도를 다 채웠어요 · 내일 오전 5시부터 다시 사들여요';
