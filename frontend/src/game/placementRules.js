import { ITEMS } from '../data/catalog.js';

export function layoutError(layout) {
  const boxes = [[-4.25, -2.75, -3.6, -2.7], [-0.9, 0.9, 2.5, 3.6]];
  for (const h of layout) {
    const item = ITEMS[h.itemId];
    if (!item || item.kind !== 'furniture') return '배치할 수 없는 가구예요.';
    if (![h.x, h.z].every(Number.isFinite) || !Number.isInteger(h.rot) || h.rot < 0 || h.rot > 3) return '가구 위치와 방향이 올바르지 않아요.';
    const [w, d] = h.rot % 2 ? [...item.size].reverse() : item.size;
    const b = [h.x - w / 2, h.x + w / 2, h.z - d / 2, h.z + d / 2];
    if (b[0] < -4.6 || b[1] > 4.6 || b[2] < -3.6 || b[3] > 3.6) return '가구가 방 밖으로 나가요.';
    if (boxes.some((o) => b[0] < o[1] - 0.001 && b[1] > o[0] + 0.001 && b[2] < o[3] - 0.001 && b[3] > o[2] + 0.001)) return '다른 가구나 옷장·출입구와 겹쳐요.';
    boxes.push(b);
  }
  return null;
}
