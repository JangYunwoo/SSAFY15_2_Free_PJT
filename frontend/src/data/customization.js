import catalog from '../../../shared/customization.json' with { type: 'json' };
export const CUSTOM_ITEMS = Object.fromEntries(catalog.items.map((item) => [item.id, item]));
export const customItems = (kind) => catalog.items.filter((item) => item.kind === kind);
export const EQUIPMENT = [
  ['top', '옷'], ['hat', '머리 액세서리'], ['faceAcc', '얼굴 액세서리'], ['backAcc', '등 액세서리'], ['hairItem', '헤어'], ['faceItem', '얼굴'],
];
export function equipmentPatch(slot, id, base) {
  const fallback = { top: { top: 'tee' }, hat: { hat: 'none' }, faceAcc: { faceAcc: 'none' }, backAcc: { backAcc: 'none' },
    hairItem: { hairItem: 'none', hairStyle: base?.hairStyle || 'short' },
    faceItem: { faceItem: 'none', eyes: base?.eyes || 'dot', mouth: base?.mouth || 'small', brows: base?.brows || 'none', cheek: base?.cheek || 'blush' } };
  return id === 'none' ? fallback[slot] : { [slot]: id, ...CUSTOM_ITEMS[id]?.patch };
}
