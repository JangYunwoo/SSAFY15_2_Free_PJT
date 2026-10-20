// ============================================================
//  창작물 판매 숫자 (임시 값 — docs/mvp.md "거래소 수수료와 제작자 로열티율"이 정해지면 바꾸기)
//  주민이 직접 그린 옷·가구를 등록비를 내고 상점에 올림 → 팔릴 때마다 상점이 수수료를 떼고 나머지는 만든 주민에게
// ============================================================
export const MARKET_KINDS = {
  top: { name: '윗옷', shop: 'boutique', fee: 100, hint: '티셔츠 앞판을 그려요. 바탕색도 고를 수 있어요' },
  furniture: { name: '가구', shop: 'furniture', fee: 150, hint: '가구를 앞에서 본 모습으로 그려요. 이 그림으로 3D 가구를 만들어요' },
};
export const COMMISSION = 0.1; // 상점 수수료 10%
export const PRICE = { min: 50, max: 3000, step: 10, default: 300 };
export const NAME_MAX = 12;

export const shopFee = (price) => Math.round(price * COMMISSION);
export const creatorGets = (price) => price - shopFee(price);
