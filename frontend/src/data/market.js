// ============================================================
//  창작물 판매 (MVP 4 창작 거래소) 숫자 — 임시 값 (docs/mvp4.md: 수수료율은 기준선 측정 후 확정)
//  주민이 직접 그린 윗옷·가구·자동차 디자인을 상점에 올림 → 검수를 통과하면 판매
//  → 팔릴 때마다 상점이 수수료를 떼고 나머지는 만든 주민에게 (올릴 때 드는 돈은 없음)
// ============================================================
export const MARKET_KINDS = {
  top: { name: '윗옷', shop: 'boutique', hint: '티셔츠 앞판을 그려요. 바탕색도 고를 수 있어요' },
  furniture: { name: '가구', shop: 'furniture', hint: '가구를 앞에서 본 모습으로 그려요. 이 그림으로 3D 가구를 만들어요' },
  hair: { name: '헤어', shop: 'salon', hint: '미용실에서 머리 겉면에 그린 그림을 올려요' },
  car: { name: '자동차', shop: 'cardealer', hint: '자동차를 옆에서 본 모습으로, 앞이 왼쪽을 보게 그려요. 이 그림으로 3D 자동차를 만들어요' },
};
export const COMMISSION = 0.05; // 상점 수수료 5% — 서버 MARKET_FEE_BPS(기본 500)와 같게. 실제 금액은 서버가 계산
export const PRICE = { min: 50, max: 3000, step: 10, default: 300 };
export const NAME_MAX = 12;

export const shopFee = (price) => Math.floor(price * COMMISSION); // 서버: floor(price × bps / 10000)
export const creatorGets = (price) => price - shopFee(price);
