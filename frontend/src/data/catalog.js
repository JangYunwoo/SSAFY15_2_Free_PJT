// 상점 목록: 저장소 맨 위 shared/items.json (백엔드와 같은 파일)
import CATALOG from '../../../shared/items.json' with { type: 'json' };
import CROP_CATALOG from '../../../shared/crops.json' with { type: 'json' };

export default CATALOG;
export const ITEMS = Object.fromEntries(CATALOG.items.map((it) => [it.id, it]));
export const itemsOf = (kind) => CATALOG.items.filter((it) => it.kind === kind);
// 상점에서 파는 것만 (reward = 레이싱 리그 보상처럼 받기만 하는 물건 — 옷장 · 내 가구에는 보임)
//  shop = 다른 가게 물건 (가구점 · 집 안 가구 구매에는 안 보임) — 창문 가구 'homedecor' 는 이제 팔지 않음 (논현 홈데코 창문 = 방에 있는 창문 모양 바꾸기 · home-decor.json window) · 전에 산 창문은 보관함 · 배치 그대로
export const shopItemsOf = (kind) => itemsOf(kind).filter((it) => !it.reward && !it.shop);
export const soldAt = (shop) => CATALOG.items.filter((it) => it.shop === shop);
export const isFree = (id) => CATALOG.free.includes(id);
export const FACES = CATALOG.faces;
export const HAIR_STYLES = CATALOG.hairStyles;

// 옷 · 소품 그림 (상점 카드 · 옷장 카드)
export const ITEM_ICON = {
  tee: '👕', stripe: '👕', hoodie: '🧥', overalls: '👖', jacket: '🧥', dress: '👗',
  pants: '👖', shorts: '🩳', skirt: '👗', straw: '👒', cap: '🧢', beanie: '🧶', bow: '🎀', crown: '🌼',
  racesuit: '🏁', helmet: '⛑️', trophy: '🏆',
  glasses: '👓', sunglasses: '🕶️', backpack: '🎒', scarf: '🧣',
};
// 가구 그림 (논현 가구점 · 가구 카드 썸네일): public/textures/furniture/<png>.png · scripts/paint-furniture-pngs.mjs 로 그림
export const furnitureImage = (item) => (item?.png ? `${import.meta.env?.BASE_URL || '/'}textures/furniture/${item.png}.png` : null);
// 가구 카테고리 (가구점 · 놓아 보기 · 가구 구매 · 배치 목록의 탭): 가구마다 shared/items.json · customization.json 의 "category" 하나
//  새 가구를 넣으면 이 중 하나를 꼭 달기 (tests/furnitureCategories.test.js 가 확인)
export const FURNITURE_CATEGORIES = [
  ['seat', '🛋️ 소파·의자'], ['table', '🍽️ 테이블·책상'], ['storage', '🗄️ 수납'], ['bed', '🛏️ 침대·러그'],
  ['light', '💡 조명'], ['plant', '🪴 식물'], ['kitchen', '🍳 주방'], ['appliance', '📺 가전·욕실'],
  ['wall', '🖼️ 벽 장식'], ['deco', '🧸 소품'],
];
export const inFurnitureCategory = (category) => (item) => category === 'all' || item.category === category;

// 텃밭 작물 · 규칙: 저장소 맨 위 shared/crops.json (백엔드 CropCatalog 와 같은 파일, 가격 기준은 서버)
export const FARM_RULES = CROP_CATALOG.farm;
export const CROPS = CROP_CATALOG.crops;
export const CROP = Object.fromEntries(CROPS.map((c) => [c.code, c]));
// 비료 { item, name, price, icon }: 심은 칸에 주면 남은 시간과 상관없이 바로 다 자람 (FarmGrowth.fertilize)
export const FERTILIZER = CROP_CATALOG.fertilizer;
// 확장 가격 = expandPriceUnit × (지금 칸 수 − basePlots + expandStep) — CropCatalog.FarmRules.expandPrice 와 같은 식 (표시용)
export const farmExpandPrice = (plots) => (plots + FARM_RULES.expandStep > FARM_RULES.maxPlots
  ? null
  : FARM_RULES.expandPriceUnit * (plots - FARM_RULES.basePlots + FARM_RULES.expandStep));
