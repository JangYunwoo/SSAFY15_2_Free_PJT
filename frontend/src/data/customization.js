import catalog from '../../../shared/customization.json' with { type: 'json' };
export const CUSTOM_ITEMS = Object.fromEntries(catalog.items.map((item) => [item.id, item]));
export const customItems = (kind) => catalog.items.filter((item) => item.kind === kind);
export const slotItems = (slot) => catalog.items.filter((item) => item.slot === slot);
// 옷 부위 (상점 · 옷장 탭 순서) · 다른 부위끼리는 같이 입고 같은 부위는 갈아입음
//  겹치는 순서 (안 → 밖): 몸 → 하의 → 상의 → 목 소품 → 아우터 → 등 소품 · 한벌옷은 상의 · 하의 자리를 한꺼번에 차지
export const WEAR_SLOTS = [
  ['top', '상의'], ['bottom', '하의'], ['onepiece', '한벌옷'], ['outer', '아우터'], ['neckAcc', '목 소품'], ['hat', '모자'], ['faceAcc', '얼굴 소품'], ['backAcc', '등 소품'],
];
export const EQUIPMENT = [...WEAR_SLOTS, ['hairItem', '헤어'], ['browItem', '눈썹'], ['eyeItem', '눈'], ['noseItem', '코'], ['mouthItem', '입'], ['cheekItem', '볼']];
// 벗으면 돌아가는 값 (상의 = 기본 티셔츠 · 하의 = 기본 청바지 · 나머지는 안 입음)
export const BARE = { top: 'tee', bottom: 'pants', onepiece: 'none', outer: 'none', neckAcc: 'none', hat: 'none', faceAcc: 'none', backAcc: 'none', hairItem: 'none', browItem: 'none', eyeItem: 'none', noseItem: 'none', mouthItem: 'none', cheekItem: 'none' };
// 한 부위를 입을 때 같이 바뀌는 것 (서버 CustomizationService.exclusive 와 같은 규칙)
//  한벌옷을 입으면 상의 · 하의를 벗고, 상의나 하의를 입으면 한벌옷을 벗음 (기본 옷으로 벗을 때는 그 부위만)
export function wearPatch(slot, id) {
  const patch = { [slot]: id, ...CUSTOM_ITEMS[id]?.patch };
  if (id === BARE[slot]) return patch;
  if (slot === 'onepiece') Object.assign(patch, { top: BARE.top, bottom: BARE.bottom });
  else if (slot === 'top' || slot === 'bottom') patch.onepiece = BARE.onepiece;
  return patch;
}
// 👗 피팅룸: 입어 본 아이템 id 목록(입어 본 순서) → 착장 { 부위: id } · 같은 부위는 나중 것 · 한벌옷 ↔ 상의/하의로 벗겨진 부위는 기본 옷 값
//  (목록에서 하나를 빼고 다시 계산하면 그 옷 때문에 벗겨졌던 부위가 되돌아옴 · 서버 checkout 에 그대로 보냄)
export const fittingOutfit = (tried) => tried.reduce((fit, id) => ({ ...fit, ...wearPatch(CUSTOM_ITEMS[id].slot, id) }), {});
// 성형외과 부위 (상점 · 옷장 얼굴 칸 순서): [장착 부위, 생김새 키, 이름] · 아이템 patch 가 생김새 키 하나를 덮음
export const CLINIC_PARTS = [['browItem', 'brows', '눈썹'], ['eyeItem', 'eyes', '눈'], ['noseItem', 'nose', '코'], ['mouthItem', 'mouth', '입'], ['cheekItem', 'cheek', '볼']];
export const clinicItem = (key, value) => catalog.items.find((item) => item.kind === 'face' && item.patch?.[key] === value);
