import { ITEMS } from '../data/catalog.js';
import { clashes, placedLayer, wallError } from './furnitureMount.js';

// 예전 내 집 방 (서버 CustomizationService.validateLayout 과 같은 숫자)
const ROOM = { minX: -4.6, maxX: 4.6, minZ: -3.6, maxZ: 3.6 };

export function layoutError(layout) {
  // 옷장 · 출입구는 모든 층을 막음 · 가구끼리는 같은 층(바닥 · 벽걸이 · 천장걸이 · 받침 위)만 겹침을 봄
  //  받침 위 소품인지는 놓는 순서와 상관없이 나머지 배치 전체로 정함
  const fixed = [[-4.25, -2.75, -3.6, -2.7], [-0.9, 0.9, 2.5, 3.6]], boxes = [];
  const itemOf = (id) => ITEMS[id];
  for (const [i, h] of layout.entries()) {
    const item = ITEMS[h.itemId];
    if (!item || item.kind !== 'furniture') return '배치할 수 없는 가구예요.';
    if (![h.x, h.z].every(Number.isFinite) || !Number.isInteger(h.rot) || h.rot < 0 || h.rot > 3) return '가구 위치와 방향이 올바르지 않아요.';
    const [w, d] = h.rot % 2 ? [...item.size].reverse() : item.size;
    const b = [h.x - w / 2, h.x + w / 2, h.z - d / 2, h.z + d / 2];
    if (b[0] < ROOM.minX || b[1] > ROOM.maxX || b[2] < ROOM.minZ || b[3] > ROOM.maxZ) return '가구가 방 밖으로 나가요.';
    const wall = wallError(item, h.x, h.z, h.rot, ROOM); if (wall) return wall;
    const hit = (o) => b[0] < o[1] - 0.001 && b[1] > o[0] + 0.001 && b[2] < o[3] - 0.001 && b[3] > o[2] + 0.001;
    const layer = placedLayer(item, h.x, h.z, h.rot, layout.filter((_, j) => j !== i), itemOf, h.shelf);
    if (fixed.some(hit) || boxes.some((o) => clashes(o.layer, layer) && hit(o))) return '다른 가구나 옷장·출입구와 겹쳐요.';
    boxes.push(Object.assign(b, { layer }));
  }
  return null;
}
