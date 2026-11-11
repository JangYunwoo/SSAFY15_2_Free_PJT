import { CUSTOM_ITEMS, wearPatch } from '../data/customization.js';

export function shopPreviewLook(look, selected, trial = {}) {
  const item = CUSTOM_ITEMS[selected];
  if (!item || item.slot === 'furniture') return { ...look };
  if (item.kind === 'face') {
    return Object.values(trial).reduce((next, id) => {
      const part = CUSTOM_ITEMS[id];
      return part ? { ...next, [part.slot]: id, ...part.patch } : next;
    }, { ...look, [item.slot]: item.id, ...item.patch });
  }
  return { ...look, ...wearPatch(item.slot, item.id, look) };
}
