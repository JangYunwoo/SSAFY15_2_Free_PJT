// 가구가 놓이는 층 (바닥 · 벽걸이 · 천장걸이 · 러그) 과 앉는 자리 — 배치 판정(placementRules · propertyDemo) · 실내(interior) 가 같이 씀
//  같은 층 가구끼리만 겹침을 봄: 벽걸이는 바닥 가구 위 벽에, 천장걸이는 바닥 가구 위에 걸 수 있음
//  서버 CustomizationService.validateLayout · PropertyService.validate 와 같은 규칙

// 벽걸이는 등이 벽에서 이만큼 안 (반 칸 격자라 딱 붙여 저장할 수 없음 · 그림은 벽까지 밀어 붙임)
export const WALL_REACH = 0.6;

// 앉는 가구 좌석 윗면 높이 (shared/items.json seatH 와 같음) — 같은 방 다른 주민이 앉은 높이 (others.js)
export const HOME_SEAT_H = 0.4;

export const layerOf = (item) => item?.mount || 'floor';
// 두 층 가구가 서로 겹치면 안 되는지: 같은 층끼리만 · 러그(mount 'rug')는 바닥 가구 아래에도, 러그끼리도 겹쳐 깔 수 있음 (나중에 깐 것이 위)
export const RUG = 'rug';
export const clashes = (a, b) => a === b && a !== RUG;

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
