// ============================================================
//  MVP 2 가방·벨 내역 API — docs/erd-api-design.md 8.5
//  모든 증감은 서버 원장(item_transactions · coin_transactions)에 남음. 여기서 바꾸는 건 택시 요금뿐
// ============================================================
import { call } from './v1.js';
import { CUSTOM_ITEMS } from '../data/customization.js';

export const walletApi = {
  // GET /api/v1/me/inventory → { items: [{ itemCode, quantity, name? }] }
  inventory: () => call('GET', '/me/inventory'),
  // GET /api/v1/me/wallet → { coinBalance, recentTransactions: [...] }
  wallet: () => call('GET', '/me/wallet'),
  // GET /api/v1/me/coin-transactions?cursor=&size=20 → { items: [{ id, amount, reasonType, reasonId, balanceAfter, createdAt }], nextCursor }
  coinTransactions: (cursor, size = 20) => call('GET', `/me/coin-transactions?size=${size}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
  // POST /api/v1/taxi-rides { destination, fare, x, z } + Idempotency-Key → 201 { operationId, destination, fare, coinBalance }
  //  x, z: 내릴 자리 — 서버가 섬 위치(WebSocket)에서 거리로 요금을 다시 계산해 적게 내면 FARE_TOO_LOW. 내 부동산(parcelId)은 무료라 안 보냄
  //  벨이 모자라면 422 INSUFFICIENT_COIN { details: { fare, coinBalance } }
  rideTaxi: (destination, fare, key, parcelId, at) => call('POST', '/taxi-rides', { destination, fare, ...(parcelId ? {parcelId} : at ? { x: at.x, z: at.z } : {}) }, key),
};

// 아이템 코드 → 보여 줄 이름·그림 (서버가 name 을 주면 그걸 씀)
export const ITEMS = {
  FRUIT: { name: '과일', icon: '🍎' },
};
export const itemInfo = (it) => ({ name: it.name || ITEMS[it.itemCode]?.name || CUSTOM_ITEMS[it.itemCode]?.name || it.itemCode, icon: ITEMS[it.itemCode]?.icon || '📦' });

// 벨이 늘고 준 까닭 (coin_transactions.reason_type, docs/mvp.md)
export const REASONS = {
  QUEST_REWARD: '퀘스트 보상',
  GAME_REWARD: '미니게임 보상',
  SHOP_PURCHASE: '상점에서 삼',
  VEHICLE_SAVE: '자동차 저장',
  TAXI_FARE: '택시비',
  PROPERTY_BUY: '집을 삼',
  PROPERTY_SELL: '집을 팖',
  MARKET_BUY: '거래소에서 삼',
  MARKET_SELL: '거래소에서 팖',
  CREATOR_ROYALTY: '창작물 수익',
  REFUND: '환불',
  ADMIN_ADJUSTMENT: '운영자 조정',
  LOTTERY_TICKET: '로또를 삼',
  LOTTERY_PRIZE: '로또 당첨금',
  LOAN_DISBURSE: '은행 대출금',
  LOAN_REPAY: '대출 상환',
  PROPERTY_INCOME: '부동산 수익',
  CASINO_BET: '777 판돈',
  CASINO_PRIZE: '777 당첨금',
  PROPERTY_BUILD: '부동산 건축',
  FARM_SEED_BUY: '씨앗을 삼',
  FARM_CROP_SELL: '작물을 팖',
  FARM_EXPAND: '텃밭을 넓힘',
};
