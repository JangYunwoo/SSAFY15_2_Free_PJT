// 상점 안의 거래만 허용한다. 화면 종류를 바꿔 다른 상점의 진열대로 이동할 수 없다.
export const MARKET_SHOPS = {
  car: { shop: 'cardealer', category: 'VEHICLE', name: '자동차', icon: '🚗', note: '성능은 그대로, 나만의 자동차 외형' },
  furniture: { shop: 'furniture', category: 'FURNITURE', name: '의자', icon: '🪑', note: '우리 집에 어울리는 주민의 작품' },
  top: { shop: 'boutique', category: 'ACCESSORY', name: '모자·윗옷', icon: '👒', note: '주민이 만든 옷과 소품을 만나 보세요' },
  // 헤어는 윗옷과 같은 CHARACTER 분류라 템플릿으로 진열대를 나눔
  hair: { shop: 'salon', category: 'CHARACTER', templateId: 'hair-v1', name: '헤어', icon: '✂️', note: '주민이 그린 헤어로 새 머리를 해 보세요' },
};
export function canTradeHere(mode, shop, kind) {
  return mode === 'interior' && !!MARKET_SHOPS[kind] && MARKET_SHOPS[kind].shop === shop;
}
