import catalog from '../../../shared/customization.json' with { type: 'json' };
export const CUSTOM_ITEMS = Object.fromEntries(catalog.items.map((item) => [item.id, item]));
export const customItems = (kind) => catalog.items.filter((item) => item.kind === kind);
export const EQUIPMENT = [
  ['top', '옷'], ['hat', '머리 액세서리'], ['faceAcc', '얼굴 액세서리'], ['backAcc', '등 액세서리'], ['hairItem', '헤어'], ['eyeItem', '눈'], ['noseItem', '코'], ['mouthItem', '입'],
];
// 성형외과 부위: [장착 부위, 생김새 키, 이름] · 아이템 patch 가 생김새 키 하나를 덮음
export const CLINIC_PARTS = [['eyeItem', 'eyes', '눈'], ['noseItem', 'nose', '코'], ['mouthItem', 'mouth', '입']];
export const clinicItem = (key, value) => catalog.items.find((item) => item.kind === 'face' && item.patch?.[key] === value);
export function equipmentPatch(slot, id, base) {
  const fallback = { top: { top: 'tee' }, hat: { hat: 'none' }, faceAcc: { faceAcc: 'none' }, backAcc: { backAcc: 'none' },
    hairItem: { hairItem: 'none', hairStyle: base?.hairStyle || 'short' },
    eyeItem: { eyeItem: 'none', eyes: base?.eyes || 'dot' }, noseItem: { noseItem: 'none', nose: 'base' }, mouthItem: { mouthItem: 'none', mouth: base?.mouth || 'small' } };
  return id === 'none' ? fallback[slot] : { [slot]: id, ...CUSTOM_ITEMS[id]?.patch };
}
