// 가구가 놓이는 층 (바닥 · 벽걸이 · 천장걸이 · 받침 위 · 러그) 과 앉는 자리 — 배치 판정(placementRules · propertyDemo) · 실내(interior) 가 같이 씀
//  같은 층 가구끼리만 겹침을 봄: 벽걸이는 바닥 가구 위 벽에, 천장걸이는 바닥 가구 위에, 소품은 테이블 윗면에 놓을 수 있음 · 러그는 러그끼리도 겹쳐 깔 수 있음
//  서버 CustomizationService.validateLayout · PropertyService.validate 와 같은 규칙

// 벽걸이는 등이 벽에서 이만큼 안 (반 칸 격자라 딱 붙여 저장할 수 없음 · 그림은 벽까지 밀어 붙임)
export const WALL_REACH = 0.6;

// 앉는 가구 좌석 윗면 높이 (shared/items.json seatH 와 같음) — 같은 방 다른 주민이 앉은 높이 (others.js)
export const HOME_SEAT_H = 0.4;

export const layerOf = (item) => item?.mount || 'floor';
// 두 층 가구가 서로 겹치면 안 되는지: 같은 층끼리만 · 러그(mount 'rug')는 바닥 가구 아래에도, 러그끼리도 겹쳐 깔 수 있음 (나중에 깐 것이 위)
export const RUG = 'rug';
export const clashes = (a, b) => a === b && a !== RUG;

// 놓인 칸 (축 정렬 사각형): 가로 · 깊이는 rot 홀수면 바뀜
export function rectOf(item, x, z, rot) {
  const [w, d] = item.size, hw = ((rot || 0) % 2 ? d : w) / 2, hd = ((rot || 0) % 2 ? w : d) / 2;
  return { x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd };
}
const inside = (a, b) => a.x0 >= b.x0 - 1e-6 && a.x1 <= b.x1 + 1e-6 && a.z0 >= b.z0 - 1e-6 && a.z1 <= b.z1 + 1e-6;

// 올려놓기: surface = 윗면 높이 (테이블 · 콘솔 · 수납장 …) · tabletop = 그 위에 올릴 수 있는 소품
//  소품의 칸이 같은 층 surface 가구의 칸 안에 다 들어가면 그 윗면에 올라감 (층 'top' — 받침 가구와는 겹쳐도 되고 같은 받침 위 소품끼리만 겹침을 봄)
//  아니면 그냥 바닥 가구 · others: 같은 층에 놓인 다른 가구 [{ itemId, x, z, rot, shelf }] · itemOf: id → 가구
//  선반장처럼 shelves (위 선반 높이들) 가 있으면 단이 여럿: shelf = 몇 번째 단 (0 = 윗면) · 단마다 층이 따로 ('top1' · 'top2')
export const levelsOf = (item) => (item?.surface ? [item.surface, ...(item.shelves || [])] : []);
export function surfaceUnder(item, x, z, rot, others, itemOf, shelf = 0) {
  if (!item?.tabletop) return null;
  const r = rectOf(item, x, z, rot);
  for (const h of others) {
    const it = itemOf(h.itemId);
    if (it?.surface && inside(r, rectOf(it, h.x, h.z, h.rot))) {
      const levels = levelsOf(it), s = Math.min(Math.max(shelf || 0, 0), levels.length - 1); // 받침에 없는 단이면 가장 위 단
      return { h, it, shelf: s, y: levels[s], shelves: levels.length };
    }
  }
  return null;
}
export function placedLayer(item, x, z, rot, others, itemOf, shelf = 0) {
  const on = surfaceUnder(item, x, z, rot, others, itemOf, shelf);
  return on ? (on.shelf ? `top${on.shelf}` : 'top') : layerOf(item);
}

// 등 뒤 벽까지 남는 틈: 칸 가운데(x, z) · 방향(rot) · floor { minX, maxX, minZ, maxZ } 바닥 끝 (벽 안쪽 면)
export function wallGap(item, x, z, rot, floor) {
  if (item?.mount !== 'wall' || !floor) return 0;
  const hd = item.size[1] / 2; // 등 쪽 두께는 돌려도 가구 깊이
  const gap = [(z - hd) - floor.minZ, (x - hd) - floor.minX, floor.maxZ - (z + hd), floor.maxX - (x + hd)][(rot || 0) % 4];
  return Math.max(0, gap);
}

// 벽걸이가 벽에 닿는지 (아니면 알림 문구)
export const wallError = (item, x, z, rot, floor) =>
  item?.mount === 'wall' && wallGap(item, x, z, rot, floor) > WALL_REACH + 1e-6 ? '벽걸이 가구는 벽에 붙여 걸어 주세요' : null;

// 앉는 자리 (방 좌표): seats [[dx, dz]] 는 정면(+z) 기준 가구 안 자리 → rot 만큼 돌림 · yaw = 가구 정면
export function seatsOf(item, x, z, rot) {
  if (!item?.seats) return [];
  const a = (rot || 0) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
  return item.seats.map(([dx, dz]) => ({ x: x + dx * c + dz * s, z: z - dx * s + dz * c, yaw: a, seatH: item.seatH }));
}
