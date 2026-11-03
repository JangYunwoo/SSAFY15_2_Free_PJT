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

export class WorldCellActivationIndex {
  constructor(size = WORLD_DECOR_CELL, defaultFar = 125) {
    this.size = size;
    this.defaultFar = defaultFar;
    this.rebuild([]);
  }

  rebuild(meshes) {
    this.buckets = new Map();
    this.always = [];
    this.active = [...meshes];
    this.selectionX = NaN;
    this.selectionZ = NaN;
    this.selectionViewRange = NaN;
    this.steadySelection = { changed: false, active: this.active, inactive: [] };
    this.maxFar = this.defaultFar;
    this.maxRadius = this.size / Math.SQRT2;
    for (const mesh of meshes) {
      const center = mesh.userData?.c;
      if (!center) { this.always.push(mesh); continue; }
      const key = worldCellKey(center[0], center[1], this.size);
      if (!this.buckets.has(key)) this.buckets.set(key, []);
      this.buckets.get(key).push(mesh);
      this.maxFar = Math.max(this.maxFar, mesh.userData.far || this.defaultFar);
      this.maxRadius = Math.max(this.maxRadius, mesh.userData.radius || 0);
    }
  }

  select(x, z, viewRange = 1) {
    const ix = Math.floor(x / this.size), iz = Math.floor(z / this.size);
    if (ix === this.selectionX && iz === this.selectionZ && viewRange === this.selectionViewRange) return this.steadySelection;

    const reach = this.maxFar * viewRange + this.maxRadius + this.size / 2;
    const cells = Math.ceil(reach / this.size);
    const active = [...this.always];
    for (let dz = -cells; dz <= cells; dz++) for (let dx = -cells; dx <= cells; dx++) {
      const bucket = this.buckets.get(`${ix + dx},${iz + dz}`);
      if (bucket) active.push(...bucket);
    }
    const next = new Set(active);
    const inactive = this.active.filter((mesh) => !next.has(mesh));
    this.active = active;
    this.selectionX = ix;
    this.selectionZ = iz;
    this.selectionViewRange = viewRange;
    this.steadySelection.active = active;
    return { changed: true, active, inactive };
  }
}
