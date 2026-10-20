// ============================================================
//  MVP 4 창작 거래소 API — 주민이 그린 옷·가구·자동차를 올리고 사고팔기
//  작품 · 판매 기록은 서버 DB(market_listings · market_purchases)에 두고, 벨은 서버 원장에서 오감
// ============================================================
import { call } from './v1.js';

// 작품 하나: { id, kind, name, price, art, seedKey, base, modelUrl, creatorPlayerId, creatorName,
//             mine, owned, active, review('pending'·'approved'·'rejected'), reviewNote, soldCount, at }
export const marketApi = {
  // GET /api/v1/market/listings → { listings } (판매 중인 작품 + 내 작품 + 내가 산 작품, 로그인 안 해도 됨)
  listings: () => call('GET', '/market/listings'),
  // POST /api/v1/market/listings → 201 작품 (검수 중으로 시작)
  register: ({ kind, name, price, art, base, modelUrl }) => call('POST', '/market/listings', { kind, name, price, art, base, modelUrl }),
  // POST /api/v1/market/listings/{id}/purchase → { listing, coinBalance, fee, net }
  buy: (id) => call('POST', `/market/listings/${id}/purchase`),
  // POST /api/v1/market/listings/{id}/stop → 작품 (판매 그만두기 · 검수 중이면 올리기 취소)
  stop: (id) => call('POST', `/market/listings/${id}/stop`),
  // GET /api/v1/market/earnings → { sales, count, gross, commission, net }
  earnings: () => call('GET', '/market/earnings'),
};
