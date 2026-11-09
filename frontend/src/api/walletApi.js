// ============================================================
//  MVP 2 가방·냥 내역 API — docs/erd-api-design.md 8.5
//  모든 증감은 서버 원장(item_transactions · coin_transactions)에 남음. 여기서 바꾸는 건 택시 요금뿐
// ============================================================
import { call } from './v1.js';
import { CUSTOM_ITEMS } from '../data/customization.js';
import { ITEMS as SHOP_ITEMS, ITEM_ICON } from '../data/catalog.js';
import { FARM_ITEMS } from '../game/farmView.js';

export const walletApi = {
  // GET /api/v1/me/inventory → { items: [{ itemCode, quantity, name? }] }
  inventory: () => call('GET', '/me/inventory'),
  // GET /api/v1/me/wallet → { coinBalance, recentTransactions: [...] }
  wallet: () => call('GET', '/me/wallet'),
  // GET /api/v1/me/coin-transactions?cursor=&size=20 → { items: [{ id, amount, reasonType, reasonId, balanceAfter, createdAt }], nextCursor }
  coinTransactions: (cursor, size = 20) => call('GET', `/me/coin-transactions?size=${size}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
  // POST /api/v1/taxi-rides { destination, x, z } + Idempotency-Key → 201 { operationId, destination, fare, coinBalance }
  //  요금은 서버가 정한다 (섬 위치(WebSocket) → 내릴 자리 x, z 거리). 화면은 요금을 보내지 않는다. 내 부동산(parcelId)은 무료
  //  냥이 모자라면 422 INSUFFICIENT_COIN { details: { fare, coinBalance } }
  // POST /api/v1/cafe-orders { menu } + Idempotency-Key → 201 { operationId, menu, price, coinBalance } · 값은 서버가 정함 (남산 카페 커피 45냥)
  //  냥이 모자라면 422 INSUFFICIENT_COIN { details: { price, coinBalance } }
  orderCafe: (menu, key) => call('POST', '/cafe-orders', { menu }, key),
  rideTaxi: (destination, key, parcelId, at, placeCode) => call('POST', '/taxi-rides', { destination, ...(placeCode ? { placeCode } : {}), ...(parcelId ? {parcelId} : at ? { x: at.x, z: at.z } : {}) }, key),
};

// 아이템 코드 → 보여 줄 이름·그림. 서버 가방(/me/inventory)은 코드 · 수량만 주므로 화면 카탈로그에서 찾음 (서버가 name 을 주면 그걸 씀)
//  찾는 순서: 여기 따로 둔 것 → 텃밭 씨앗 · 작물(shared/crops.json) → 옷 · 소품 · 가구 · 얼굴(shared/customization.json · items.json)
export const ITEMS = {
  FRUIT: { name: '과일', icon: '🍎' },
  VEHICLE_TEMPLATE_SEOUL_CAR: { name: '동글서울 자동차', icon: '🚗' },
  FLOWER_BOUQUET: { name: '꽃다발', icon: '💐' },
  CASINO_CHIP: { name: '카지노 칩', image: `${import.meta.env?.BASE_URL || '/'}assets/casino-chip-red-45deg.png` },
};
const KIND_ICON = { top: '👕', bottom: '👖', hat: '🧢', acc: '👓', furniture: '🛋️', hair: '💇', face: '🙂' };
const FACE_ICON = { brows: '〰️', eyes: '👀', nose: '👃', mouth: '👄', cheek: '😊' }; // 성형외과 부위: eyes_sparkle → eyes
function known(code) {
  if (ITEMS[code]) return ITEMS[code];
  if (FARM_ITEMS[code]) return FARM_ITEMS[code];
  const it = CUSTOM_ITEMS[code] || SHOP_ITEMS[code];
  if (!it) return null;
  return { name: it.name, icon: ITEM_ICON[it.style] || (it.kind === 'face' && FACE_ICON[code.split('_')[0]]) || KIND_ICON[it.kind] || '📦' };
}
export const itemInfo = (it) => {
  const k = known(it.itemCode);
  return {
    name: it.name || k?.name || it.itemCode,
    icon: k?.icon || '📦',
    ...(k?.image ? { image: k.image } : {}),
  };
};

// 냥이 늘고 준 까닭 (coin_transactions.reason_type, docs/mvp.md)
export const REASONS = {
  MIGRATION_OPENING_BALANCE: '기존 잔액 이관',
  VEHICLE_GENERATION: 'AI 차량 생성',
  VEHICLE_MODEL_PURCHASE: '차량 모델 구매',
  FARM_FERTILIZER_BUY: '비료 구매',
  DESIGN_LICENSE_BUY: '차량 디자인 사용권 구매',
  DESIGN_LICENSE_SELL: '차량 디자인 사용권 판매',
  QA_REWARD: '오류 신고 보상',
  DRAWN_VEHICLE_SAVE: '직접 그린 차량 저장',
  DRAWN_CAR_SAVED: '직접 그린 차량 저장',
  MAIN_STORY_REWARD: '메인 스토리 보상',
  NICKNAME_CHANGE: '닉네임 변경',
  BUSINESS_REGISTRATION: '사업자 등록',
  BUSINESS_SETTLEMENT: '사업 정산',
  FISH_COLLECTION_REWARD: '물고기 도감 보상',
  FISHING_BOAT_FEE: '낚싯배 이용료',
  SEASON_REWARD: '시즌·이벤트 보상',
  BUSINESS_INVESTMENT: '사업 설비 투자',
  DEVELOPMENT_INCOME_BONUS: '개발 칭호 추가 수입',

  QUEST_REWARD: '퀘스트 보상',
  GAME_REWARD: '미니게임 보상',
  SHOP_PURCHASE: '상점에서 삼',
  VEHICLE_SAVE: '자동차 저장',
  TAXI_FARE: '택시비',
  CAFE_PURCHASE: '카페 커피',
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
  PROPERTY_MOVE: '집 이사 · 색칠',
  CASINO_BET: '777 판돈',
  CASINO_PRIZE: '777 당첨금',
  PROPERTY_BUILD: '부동산 건축 · 집 넓히기',
  FARM_SEED_BUY: '씨앗을 삼',
  FARM_CROP_SELL: '작물을 팖',
  FARM_EXPAND: '텃밭을 넓힘',
  FISH_SALE: '수산시장 생선 판매',
  CASINO_CHIP_BUY: '카지노 칩 환전',
  CASINO_CHIP_SELL: '카지노 칩 환급',
  UPKEEP_PAYMENT: '집 · 차 주간 유지비',
  VEHICLE_REPAIR: '정비소 차 수리',
  VEHICLE_REGISTRATION: '차 등록세 (2대째부터)',
  BUSINESS_PROMOTION: '사업 홍보 전단 인쇄',
};

// 거래 사유 코드는 내부용. 번역이 없거나 이전 버전의 알 수 없는 코드도 화면에 직접 표시하지 않는다.
export function reasonLabel(reasonType, t) {
  const code = typeof reasonType === 'string' ? reasonType.trim().toUpperCase() : '';
  const key = `bagReason${code.toLowerCase().replace(/(^|_)([a-z])/g, (_, __, letter) => letter.toUpperCase())}`;
  const label = code ? t(key) : null;
  return label && label !== key ? label : t('bagReasonOther');
}
