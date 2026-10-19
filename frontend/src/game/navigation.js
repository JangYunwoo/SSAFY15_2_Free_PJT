const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function clearSegment(canWalk, a, b) {
  const count = Math.max(1, Math.ceil(distance(a, b) / 0.2));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    if (!canWalk(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
  }
  return true;
}

// A* over the same collision checks used by player movement, including bridges.
export function findWalkingRoute(canWalk, start, target, { width = 264, height = 220, step = 0.5, radius = 1.3 } = {}) {
  const cols = Math.floor(width / step), rows = Math.floor(height / step), size = cols * rows;
  const point = (id) => ({ x: (id % cols) * step - width / 2 + step / 2, z: Math.floor(id / cols) * step - height / 2 + step / 2 });
  const walk = new Int8Array(size), closed = new Uint8Array(size);
  const costs = new Float64Array(size).fill(Infinity), parents = new Int32Array(size).fill(-1);
  const valid = (id) => {
    if (!walk[id]) { const p = point(id); walk[id] = canWalk(p.x, p.z) ? 1 : -1; }
    return walk[id] === 1;
  };
  // Connect the actual player position to a nearby grid cell without crossing a wall.
  const anchors = [];
  const cx = Math.floor((start.x + width / 2) / step), cz = Math.floor((start.z + height / 2) / step);
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
    const x = cx + dx, z = cz + dz;
    if (x < 0 || z < 0 || x >= cols || z >= rows) continue;
    const id = z * cols + x;
    if (valid(id) && clearSegment(canWalk, start, point(id))) anchors.push(id);
  }
  anchors.sort((a, b) => distance(start, point(a)) - distance(start, point(b)));
  if (!anchors.length) return null;
  const heap = [];
  const push = (id, cost) => {
    const item = { id, cost }; heap.push(item);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p].cost <= cost) break; heap[i] = heap[p]; i = p; }
    heap[i] = item;
  };
  const pop = () => {
    const first = heap[0], last = heap.pop();
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].cost < heap[child].cost) child++;
        if (heap[child].cost >= last.cost) break;
        heap[i] = heap[child]; i = child;
      }
      heap[i] = last;
    }
    return first.id;
  };
  const origin = anchors[0]; costs[origin] = distance(start, point(origin));
  push(origin, costs[origin] + Math.max(0, distance(point(origin), target) - radius));
  while (heap.length) {
    const id = pop(); if (closed[id]) continue;
    closed[id] = 1;
    const p = point(id);
    if (distance(p, target) <= radius) {
      const path = [];
      for (let next = id; next !== -1; next = parents[next]) path.push(point(next));
      path.reverse(); path.unshift({ x: start.x, z: start.z });
      // Remove only collinear grid points; every retained segment stays collision-safe.
      return path.filter((p, i) => {
        if (i === 0 || i === path.length - 1) return true;
        const a = path[i - 1], b = path[i + 1];
        return Math.abs((p.x - a.x) * (b.z - p.z) - (p.z - a.z) * (b.x - p.x)) > 1e-6;
      });
    }
    const x = id % cols, z = Math.floor(id / cols);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dz) || x + dx < 0 || x + dx >= cols || z + dz < 0 || z + dz >= rows) continue;
      const next = id + dz * cols + dx;
      if (closed[next] || !valid(next)) continue;
      if (dx && dz && (!valid(id + dx) || !valid(id + dz * cols))) continue;
      const cost = costs[id] + step * Math.hypot(dx, dz);
      if (cost >= costs[next]) continue;
      const q = point(next);
      if (!clearSegment(canWalk, p, q)) continue;
      costs[next] = cost; parents[next] = id;
      push(next, cost + Math.max(0, distance(q, target) - radius));
    }
  }
  return null;
}

export function routeProgress(path, position) {
  let best = Infinity, index = 0, fraction = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((position.x - a.x) * dx + (position.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(position.x - a.x - t * dx, position.z - a.z - t * dz);
    if (d < best) { best = d; index = i; fraction = t; }
  }
  let remaining = (1 - fraction) * distance(path[index], path[index + 1] || path[index]);
  for (let i = index + 1; i < path.length - 1; i++) remaining += distance(path[i], path[i + 1]);
  return { offRoute: best, remaining: remaining + best, next: path[index + 1] || path[0] };
}

export function reachedDestination(path, position, canWalk) {
  const end = path.at(-1);
  return !!end && distance(position, end) < 0.85 && clearSegment(canWalk, position, end);
}
