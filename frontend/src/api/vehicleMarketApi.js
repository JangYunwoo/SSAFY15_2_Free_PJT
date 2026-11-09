// ============================================================
//  생성 AI 차량 거래 (6/12, Beta v2) — 원본을 유지하고 구매자에게 차량을 복제한다
//  - 창작 거래소의 MarketSession 을 그대로 써서 세션 확인·CSRF·X-Player-ID·요청 키 재사용을 공유
//  - 서버에 보내는 것은 차량 ID 와 가격뿐. GLB 주소·판매자·성능은 보내지 않음
// ============================================================
const id = encodeURIComponent;

export const VEHICLE_BLOCK_REASONS = {
  NOT_GENERATED: 'AI로 만든 차가 아니에요',
  GENERATION_NOT_SUCCEEDED: '생성이 끝나지 않았어요',
  NOT_VALIDATED: '검사를 통과하지 못했어요',
  NOT_STORED: '아직 저장이 끝나지 않았어요',
  NOT_ACTIVE: '지금은 쓸 수 없는 차예요',
  NOT_TRADABLE: '운영 정책으로 판매가 막힌 차예요',
  NOT_CREATOR: '직접 만든 차만 판매할 수 있어요',
};

const MESSAGES = {
  VEHICLE_ALREADY_PURCHASED: '이미 구매한 차량이에요. 차고에서 확인해 주세요.',
  LISTING_SOLD: '이미 다른 주민이 산 차예요.',
  LISTING_NOT_ACTIVE: '판매가 중단된 차예요.',
  PRICE_CHANGED: '가격이 바뀌었어요. 새 가격을 확인하고 다시 눌러 주세요.',
  OWN_VEHICLE: '내 차는 살 수 없어요.',
  INSUFFICIENT_COIN: '냥이 모자라요.',
  VEHICLE_NOT_AVAILABLE: '지금은 이 차를 살 수 없어요.',
  NOT_VEHICLE_OWNER: '내 차만 판매할 수 있어요.',
  ALREADY_LISTED: '이미 판매 중인 차예요.',
};

export function vehicleMarketMessage(e) {
  if (e?.code === 'VEHICLE_NOT_SELLABLE') return VEHICLE_BLOCK_REASONS[e.details?.reason] || '생성·검사·저장을 마친 내 AI 차만 팔 수 있어요.';
  return MESSAGES[e?.code] || e?.message || '잠시 뒤에 다시 시도해 주세요.';
}

export const validPrice = (value) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 && n <= 1000000000;
};

/** client 는 MarketSession. 같은 회원·같은 동작의 재시도는 같은 Idempotency-Key 를 쓴다. */
export function vehicleMarket(client) {
  return {
    listings: () => client.all('/market/vehicle-listings'),
    detail: (listing) => client.read(`/market/vehicle-listings/${id(listing)}`, { withHeaders: true }),
    mine: () => client.read('/me/market/vehicles'),
    list: (asset, price) => client.write('POST', '/market/vehicle-listings', { vehicleAssetId: asset, price }, `vehicle:${asset}:${price}`),
    change: (listing, price, etag) => client.write('PATCH', `/market/vehicle-listings/${id(listing)}`, { price }, `${price}:${etag}`, { 'If-Match': etag }),
    cancel: (listing, etag) => client.write('DELETE', `/market/vehicle-listings/${id(listing)}`, null, etag, { 'If-Match': etag }),
    buy: (listing, etag) => client.write('POST', `/market/vehicle-listings/${id(listing)}/purchase`, null, etag, { 'If-Match': etag }),
  };
}

/** 매물에 실제로 있는 티어 (서버 vehicle_grades) — 고정 목록이 아니라 데이터 기준 */
export function tiersOf(rows) {
  const seen = new Map();
  for (const r of rows || []) if (r?.tier?.code && !seen.has(r.tier.code)) seen.set(r.tier.code, r.tier);
  return [...seen.values()];
}

/** 성능 한 줄: 속도 · 가속 · 조향 (OPEN 일반 = 100) */
export function statsLine(stats, t) {
  return stats ? t('marketStatsLine', { speed: stats.speed ?? '-', accel: stats.accel ?? '-', steer: stats.steer ?? '-' }) : '';
}

