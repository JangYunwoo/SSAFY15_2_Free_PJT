import { call, newKey } from './v1.js';
import { i18n } from '../i18n.js';

// 끌어올리기는 castId 마다 같은 Idempotency-Key — 응답을 못 받아 다시 보내도(새로고침 뒤 포함) 물고기는 한 번만 생긴다
export const claimKey = (castId) => `fish-claim:${castId}`;

export const fishingApi = {
  rod: () => call('GET', '/fishing/rod'),
  rodAttempt: () => call('POST', '/fishing/rod/attempt', null, newKey()),
  repairRod: () => call('POST', '/fishing/rod/repair'),
  finishRodRepair: id => call('POST', `/fishing/rod/repair/${encodeURIComponent(id)}/finish`),
  cancelCast: id => call('POST', `/fishing/casts/${encodeURIComponent(id)}/cancel`),
  // spot = { x, z, water: 'sea' | 'han', bait } — 찌 위치 · 물 종류 힌트 (어종 · 등급 · 가격은 서버가 정함)
  cast: (spot = null) => call('POST', '/fishing/casts', spot, newKey()),
  // hook = 필드 낚시 연타 기록 { presses, hookMs }. 포획 응답의 rod 에 최신 내구도가 담긴다.
  // challenge = 던질 때 서버가 준 1회용 값 (그대로 돌려보냄). 속도 경고 · 강제 쉬어가기는 사용하지 않는다.
  claim: (castId, hook = null, challenge = null) => call('POST', `/fishing/casts/${encodeURIComponent(castId)}/claim`,
    challenge ? { ...(hook || {}), challenge } : hook, claimKey(castId)),
  // 실시간 입질 (서버가 입질 순간에 알림): 처음 당기기 기록 · 신호를 놓쳤을 때 지금까지 일어난 일 확인
  hook: (castId) => call('POST', `/fishing/casts/${encodeURIComponent(castId)}/hook`),
  signal: (castId) => call('GET', `/fishing/casts/${encodeURIComponent(castId)}/signal`),
  showcase: id => call('POST', `/fishing/catches/${encodeURIComponent(id)}/showcase`),
  inventory: () => call('GET', '/fishing/catches'),
  collection: () => call('GET', '/fishing/collection'),
  collectionDetail: (code) => call('GET', `/fishing/collection/${encodeURIComponent(code)}`),
  flags: () => call('GET', '/fishing/flags'),
  // 배낚시: 출항권 없음 (수상택시를 멈추면 바로 낚기). 배 목록만
  boat: () => call('GET', '/fishing/boat'),
  // 관리자가 승인한 물고기 3D (8번 생성 플랫폼). 승인본이 없는 어종은 목록에 없음
  fishModels: () => call('GET', '/fish-models'),
  sell: (fishId, key = newKey()) => call('POST', `/fishing/catches/${encodeURIComponent(fishId)}/sell`, null, key),
  sellAll: (key = newKey()) => call('POST', '/fishing/catches/sell-all', null, key),
};

/** 하루 생선 매입 한도 안내. sale = 서버 dailySale · fishSale { cap, sold, remaining, resetAt } (오전 5시 초기화) */
export const fishSaleLimitText = (sale) => !sale || sale.enabled === false ? ''
  : sale.remaining > 0 ? i18n.t('marketFishLimitLeft', { remaining: sale.remaining.toLocaleString(), cap: sale.cap.toLocaleString() })
    : i18n.t('marketFishLimitFull');
