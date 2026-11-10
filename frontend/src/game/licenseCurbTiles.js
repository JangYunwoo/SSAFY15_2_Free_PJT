// Follow the actual road edge: separate rotated boxes leave gaps on outer bends and overlap on inner bends.
export function licenseCurbTiles(points, { side, widthAt, skip = () => false, tileLength = 0.45 } = {}) {
  if (points.length < 2) return [];
  if (!(tileLength > 0)) throw new RangeError('tileLength must be positive');
  const last = points.length - 1;
  const closed = Math.hypot(points[0][0] - points[last][0], points[0][1] - points[last][1]) < 1e-6;
  const edges = points.map(([x, z], i) => {
    const a = points[closed && (i === 0 || i === last) ? last - 1 : Math.max(0, i - 1)];
    const b = points[closed && (i === 0 || i === last) ? 1 : Math.min(last, i + 1)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (b[1] - a[1]) / length, nz = -(b[0] - a[0]) / length;
    const offset = side * (widthAt(i) / 2 + 0.1);
    return {
      center: [x + nx * offset, z + nz * offset],
      left: [x + nx * (offset + 0.09), z + nz * (offset + 0.09)],
      right: [x + nx * (offset - 0.09), z + nz * (offset - 0.09)],
    };
  });
  const lengths = edges.slice(1).map((edge, i) => Math.hypot(edge.center[0] - edges[i].center[0], edge.center[1] - edges[i].center[1]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total < 1e-8) return [];
  // An even number of tiles also keeps the two colors alternating where a closed loop meets itself.
  const count = Math.max(2, Math.round(total / tileLength / 2) * 2);
  const unit = closed ? total / count : tileLength;
  const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
  const tiles = [];
  let distance = 0;
  for (let i = 1; i < edges.length; i++) {
    const length = lengths[i - 1], start = distance, end = start + length;
    distance = end;
    if (length < 1e-8 || skip(i - 1, side) || skip(i, side)) continue;
    let at = start;
    while (at < end - 1e-8) {
      const index = Math.floor((at + 1e-8) / unit);
      const to = Math.min(end, (index + 1) * unit);
      const a = (at - start) / length, b = (to - start) / length;
      tiles.push({ index, length: to - at, corners: [
        mix(edges[i - 1].left, edges[i].left, a), mix(edges[i - 1].right, edges[i].right, a),
        mix(edges[i - 1].right, edges[i].right, b), mix(edges[i - 1].left, edges[i].left, b),
      ] });
      at = to;
    }
  }
  return tiles;
}

// Keep the top facing upward even at a tight S-bend where an offset polygon reverses winding.
export function curbTilePositions(corners) {
  const area = corners.reduce((sum, [x, z], i) => {
    const next = corners[(i + 1) % corners.length];
    return sum + x * next[1] - next[0] * z;
  }, 0);
  const outline = area > 0 ? [...corners].reverse() : corners;
  const vertices = [0.08, 0].flatMap(y => outline.map(([x, z]) => [x, y, z]));
  const upward = (a, b, c) => (outline[b][1] - outline[a][1]) * (outline[c][0] - outline[a][0])
    - (outline[b][0] - outline[a][0]) * (outline[c][1] - outline[a][1]) >= 0;
  const top = upward(0, 1, 2) && upward(0, 2, 3) ? [0, 1, 2, 0, 2, 3] : [0, 1, 3, 1, 2, 3];
  for (let i = 0; i < top.length; i += 3) {
    if (!upward(top[i], top[i + 1], top[i + 2])) [top[i + 1], top[i + 2]] = [top[i + 2], top[i + 1]];
  }
  const bottom = [top[2] + 4, top[1] + 4, top[0] + 4, top[5] + 4, top[4] + 4, top[3] + 4];
  return [...top, ...bottom,
    0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0]
    .flatMap(index => vertices[index]);
}
