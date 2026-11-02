import { NX, NZ } from './mapConst.js';
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Follow corners in order and cap each step so slow frames cannot overshoot.
export function walkingStep(path, position, index, maxDistance) {
  while (index < path.length && distance(position, path[index]) < 0.01) index++;
  if (index >= path.length) return { x: 0, z: 0, index };
  const target = path[index], length = distance(position, target);
  const scale = Math.min(Math.max(0, maxDistance), length) / length;
  return { x: (target.x - position.x) * scale, z: (target.z - position.z) * scale, index };
}

export function pickMapPlace(places, position, radius) {
  let selected = null, best = radius;
  for (const place of places) {
    if (place.cat === '지역') continue;
    const d = distance(place, position);
    if (d <= best) { selected = place; best = d; }
  }
  return selected;
}

export function clearSegment(canWalk, a, b) {
  const count = Math.max(1, Math.ceil(distance(a, b) / 0.2));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    if (!canWalk(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
  }
  return true;
}

// A* over the same collision checks used by player movement, including bridges.
//  cost(x, z) ≥ 1 (선택): 칸 비용 배수 — 길 안내는 선로 · 장애물 가까이 · 꽃밭/덤불을 비싸게 해 피해 간다 (막지는 않음)
//  smooth: 지그재그를 줄을 당기듯 펴되, 원래 길보다 비싼 칸(선로 · 장애물 옆)으로는 질러가지 않는다
export function findWalkingRoute(canWalk, start, target, { width = NX, height = NZ, step = 0.5, radius = 1.3, cost = null, smooth = false } = {}) {
  const cols = Math.floor(width / step), rows = Math.floor(height / step), size = cols * rows;
  const point = (id) => ({ x: (id % cols) * step - width / 2 + step / 2, z: Math.floor(id / cols) * step - height / 2 + step / 2 });
  const walk = new Int8Array(size), closed = new Uint8Array(size);
  const weights = cost ? new Float32Array(size) : null;
  const weight = (id) => {
    if (!weights) return 1;
    if (!weights[id]) { const p = point(id); weights[id] = Math.max(1, cost(p.x, p.z) || 1); }
    return weights[id];
  };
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
      if (smooth) return smoothWalkingRoute(path, canWalk, cost);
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
      const g = costs[id] + step * Math.hypot(dx, dz) * (weights ? (weight(id) + weight(next)) / 2 : 1);
      if (g >= costs[next]) continue;
      const q = point(next);
      if (!clearSegment(canWalk, p, q)) continue;
      costs[next] = g; parents[next] = id;
      push(next, g + Math.max(0, distance(q, target) - radius));
    }
  }
  return null;
}

// 줄 당기기: 각 점에서 막힘 없이 곧게 보이는 가장 먼 점으로 바로 잇는다 (지그재그 · 계단 모양 제거)
//  곧은 선의 칸 비용이 원래 그 구간에서 가장 비싼 칸보다 비싸면 질러가지 않음 → 선로 · 장애물 옆 · 꽃밭을 새로 밟지 않음
export function smoothWalkingRoute(path, canWalk, cost = null, { window = 48, sample = 0.25 } = {}) {
  if (!path || path.length < 3) return path;
  const c = cost ? (x, z) => Math.max(1, cost(x, z) || 1) : () => 1;
  const vertexCost = path.map((p) => c(p.x, p.z));
  const along = [0]; // 원래 길을 따라 간 비용 누적
  for (let k = 1; k < path.length; k++) along.push(along[k - 1] + distance(path[k - 1], path[k]) * (vertexCost[k - 1] + vertexCost[k]) / 2);
  // a → b 곧은 선: 걸을 수 있고, 가장 비싼 칸이 limit 이하이며, 비용 합이 budget 이하
  const straight = (a, b, limit, budget) => {
    const n = Math.max(1, Math.ceil(distance(a, b) / sample)), ds = distance(a, b) / n;
    let total = 0, prev = null;
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n, ck = c(x, z);
      if (!canWalk(x, z) || ck > limit + 1e-6) return false;
      if (prev !== null) total += ds * (prev + ck) / 2;
      prev = ck;
    }
    return total <= budget + 1e-6;
  };
  const out = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let best = i + 1, limit = Math.max(vertexCost[i], vertexCost[i + 1]);
    for (let j = i + 2; j < path.length && j <= i + window; j++) {
      limit = Math.max(limit, vertexCost[j]);
      if (straight(path[i], path[j], limit, along[j] - along[i])) best = j;
      else if (j - best > 6) break; // 한참 안 보이면 그만 (먼 점은 대부분 막힘)
    }
    out.push(path[best]);
    i = best;
  }
  return out;
}

// 지난 모서리 빼기: 목표로 가는 길에 거쳐야 할 모서리라도, 지금 자리가 그 모서리보다 이미 목표에 가까우면
// 그 모서리로 되돌아갔다 오는 길(같은 자리를 두 번 지나 화살표가 겹침)을 만들지 않는다
export function remainingCorners(from, corners, target) {
  const d = (p) => distance(p, target);
  let start = 0;
  for (let i = 0; i < corners.length; i++) if (d(corners[i]) >= d(from) - 1e-6) start = i + 1;
  return corners.slice(start);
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

// Bounded ring search around a clicked point (buildings, rivers, sea) for the closest walkable spot.
export function nearestWalkable(canWalk, x, z, { maxRadius = 8, step = 0.25 } = {}) {
  if (canWalk(x, z)) return { x, z, snapped: false };
  for (let r = step; r <= maxRadius + 1e-9; r += step) {
    const count = Math.max(8, Math.ceil(Math.PI * 2 * r / step));
    let best = null;
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (canWalk(px, pz)) { best = { x: px, z: pz, snapped: true }; break; }
    }
    if (best) return best;
  }
  return null;
}

// Route to the destination; when it is walkable and visible from the last grid point, end exactly on it.
export function routeTo(canWalk, start, target, options) {
  const path = findWalkingRoute(canWalk, start, target, options);
  if (path && canWalk(target.x, target.z) && clearSegment(canWalk, path.at(-1), target)
    && Math.hypot(path.at(-1).x - target.x, path.at(-1).z - target.z) > 1e-6) path.push({ x: target.x, z: target.z });
  return path;
}

// One active walking guide. `place` is what the map pin shows; `target` is the snapped walkable endpoint.
export function createNavigator({ canWalk, draw, clear, route = routeTo, snap = nearestWalkable }) {
  let current = null;
  return {
    get current() { return current; },
    start(from, { x, z, name, id, r }) { // r: 정해진 도착 원 반경 (체크포인트) · 없으면 기본값
      if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, reason: 'invalid' };
      const target = snap(canWalk, x, z);
      if (!target) return { ok: false, reason: 'unwalkable' };
      let path = route(canWalk, from, target), end = target;
      // A snapped spot can sit behind a wall; fall back to approaching the original point like before.
      if (!path && target.snapped) { path = route(canWalk, from, { x, z }); end = path?.at(-1); }
      // Keep the previous guide untouched when the new destination is unreachable.
      if (!path) return { ok: false, reason: 'noRoute' };
      if (current) clear();
      current = { place: { x, z, name, id, ...(Number.isFinite(r) ? { r } : {}) }, target: { x: end.x, z: end.z }, path, rerouteT: 0 };
      draw(path);
      return { ok: true, navigation: current };
    },
    reroute(from) {
      if (!current) return null;
      const path = route(canWalk, from, current.target);
      if (!path) return null;
      clear(); current.path = path; draw(path);
      return path;
    },
    stop() {
      if (current) clear();
      current = null;
    },
  };
}
