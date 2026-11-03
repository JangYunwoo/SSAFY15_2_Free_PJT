export const WORLD_DECOR_CELL = 48;

export function worldCellKey(x, z, size = WORLD_DECOR_CELL) {
  return `${Math.floor(x / size)},${Math.floor(z / size)}`;
}

export function worldCellBounds(points) {
  if (!points.length) return { center: [0, 0], radius: 0 };
  const center = points.reduce(([x, z], point) => [x + point.x, z + point.z], [0, 0]);
  center[0] /= points.length;
  center[1] /= points.length;
  const radius = points.reduce((max, point) => Math.max(max, Math.hypot(point.x - center[0], point.z - center[1])), 0);
  return { center, radius };
}

export function worldCellEdgeDistance(centerDistance, radius = 0) {
  return Math.max(0, centerDistance - radius);
}
