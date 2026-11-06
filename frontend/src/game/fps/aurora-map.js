const COLORS = Object.freeze({ ivory: '#eee2d0', mint: '#a7c9bd', teal: '#285f5b', paving: '#d9d2c6', planting: '#c7d8a5' });
const solid = (id, x, y, z, width, height, depth, kind, color, extra = {}) => ({ id, x, y, z, width, height, depth, kind, color, destructible: false, ...extra });

function meshSolid(id, vertices, indices, kind, color, extra = {}) {
  const xs = vertices.filter((_, index) => index % 3 === 0);
  const ys = vertices.filter((_, index) => index % 3 === 1);
  const zs = vertices.filter((_, index) => index % 3 === 2);
  const min = [Math.min(...xs), Math.min(...ys), Math.min(...zs)];
  const max = [Math.max(...xs), Math.max(...ys), Math.max(...zs)];
  return solid(id, (min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2,
    max[0] - min[0], max[1] - min[1], max[2] - min[2], kind, color, { geometry: { vertices, indices }, ...extra });
}

function cylinder(id, x, z, radius, height, kind, color) {
  const vertices = [], indices = [], segments = 64;
  for (const y of [0, height]) {
    vertices.push(x, y, z);
    for (let index = 0; index < segments; index++) {
      const angle = index / segments * Math.PI * 2;
      vertices.push(x + Math.cos(angle) * radius, y, z + Math.sin(angle) * radius);
    }
  }
  for (let index = 0; index < segments; index++) {
    const a = index + 1, b = (index + 1) % segments + 1, c = a + segments + 1, d = b + segments + 1;
    indices.push(0, a, b, segments + 1, d, c, a, c, b, b, c, d);
  }
  return meshSolid(id, vertices, indices, kind, color, { radius });
}

function ringWalkway(x, z) {
  const vertices = [], indices = [], innerRadius = 16.8, outerRadius = 24, segments = 96;
  for (let index = 0; index <= segments; index++) {
    const angle = index / segments * Math.PI * 2;
    for (const [radius, y] of [[innerRadius, 2.55], [outerRadius, 2.55], [innerRadius, 3], [outerRadius, 3]]) {
      vertices.push(x + Math.cos(angle) * radius, y, z + Math.sin(angle) * radius);
    }
  }
  for (let index = 0; index < segments; index++) {
    const a = index * 4, b = a + 4;
    indices.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3,
      a, a + 1, b, a + 1, b + 1, b,
      a, b, a + 2, a + 2, b, b + 2,
      a + 1, a + 3, b + 1, a + 3, b + 3, b + 1);
  }
  return meshSolid('aurora-core-ring', vertices, indices, 'ring', COLORS.ivory, { centerX: x, centerZ: z, innerRadius, outerRadius, elevation: 3 });
}

function walkway(id, x, z, width, sections, kind, color) {
  const vertices = [], indices = [];
  for (const [offset, y] of sections) vertices.push(x - width / 2, y, z + offset, x + width / 2, y, z + offset);
  for (let index = 0; index < sections.length - 1; index++) {
    const a = index * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  return meshSolid(id, vertices, indices, kind, color, { sections, centerX: x, centerZ: z });
}

function greenhouse(id, x, z, width, depth) {
  const vertices = [], indices = [], profile = [[-width / 2, 0], [-width / 2, 2]];
  for (let index = 1; index <= 24; index++) {
    const angle = Math.PI - index / 24 * Math.PI;
    profile.push([Math.cos(angle) * width / 2, 2 + Math.sin(angle) * 6]);
  }
  profile.push([width / 2, 0]);
  for (const [offset, y] of profile) vertices.push(x + offset, y, z - depth / 2, x + offset, y, z + depth / 2);
  for (let index = 0; index < profile.length - 1; index++) {
    const a = index * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return meshSolid(id, vertices, indices, 'greenhouse-shell', '#c7e4df', { wallHeight: 2, archHeight: 6 });
}

function capsule(id, x, z) {
  const vertices = [], indices = [], radius = 5.5, halfStraight = 8.5, rings = [], segments = 32;
  for (let index = 0; index <= 8; index++) {
    const angle = -Math.PI / 2 + index / 8 * Math.PI / 2;
    rings.push([-halfStraight + Math.sin(angle) * radius, Math.cos(angle)]);
  }
  for (let index = 0; index <= 8; index++) {
    const angle = index / 8 * Math.PI / 2;
    rings.push([halfStraight + Math.sin(angle) * radius, Math.cos(angle)]);
  }
  for (const [offset, scale] of rings) for (let index = 0; index < segments; index++) {
    const angle = index / segments * Math.PI * 2;
    vertices.push(x + offset, 4 + Math.cos(angle) * 4 * scale, z + Math.sin(angle) * radius * scale);
  }
  for (let ring = 0; ring < rings.length - 1; ring++) for (let index = 0; index < segments; index++) {
    const a = ring * segments + index, b = ring * segments + (index + 1) % segments;
    indices.push(a, b, a + segments, b, b + segments, a + segments);
  }
  return meshSolid(id, vertices, indices, 'cargo', COLORS.ivory, { radius, length: 28 });
}

const core = cylinder('aurora-core', 8, 6, 16, 14, 'core', COLORS.ivory);
const ring = ringWalkway(8, 6);
const pillars = Array.from({ length: 8 }, (_, index) => {
  const angle = (index + .5) / 8 * Math.PI * 2;
  return cylinder(`aurora-core-pillar-${index + 1}`, 8 + Math.cos(angle) * 21, 6 + Math.sin(angle) * 21, .6, 3, 'core-pillar', COLORS.teal);
});
const ramps = [-13, 29].map((x, index) => walkway(`aurora-core-ramp-${index + 1}`, x, 6, 6, [[0, 3], [16, 3], [40, 0]], 'ramp', COLORS.ivory));
const greenhouses = [greenhouse('aurora-greenhouse-west-north', -104, -8, 20, 32), greenhouse('aurora-greenhouse-west-south', -104, 37, 20, 28), greenhouse('aurora-greenhouse-east', -61, 2, 16, 56)];
const cargo = [capsule('aurora-cargo-1', -6, -101), capsule('aurora-cargo-2', 38, -108)];
const lab = { id: 'aurora-lab', x: 91, z: 9, width: 40, depth: 86, height: 6, door: { x: 71, z: 9, width: 8 }, maintenanceLane: { x: 120, z: -5, width: 8, depth: 50 } };
const panels = [-17, 9, 35].map((z, index) => solid(`aurora-east-panel-${index + 1}`, 111, 2, z, .5, 4, 7, 'wall', '#e6c8bd', { destructible: true, zone: 'D' }));
const labWalls = [
  ...[[-34, -20.5], [-13.5, 5.5], [12.5, 31.5], [38.5, 52]].map(([start, end], index) => solid(`aurora-lab-east-wall-${index}`, 111, 3, (start + end) / 2, .8, 6, end - start, 'lab-wall', COLORS.ivory)),
  ...panels.map((panel, index) => solid(`aurora-lab-panel-lintel-${index}`, 111, 5, panel.z, .8, 2, 7, 'lab-wall', COLORS.ivory)),
  ...[[-34, 5], [13, 52]].map(([start, end], index) => solid(`aurora-lab-west-wall-${index}`, 71, 3, (start + end) / 2, .8, 6, end - start, 'lab-wall', COLORS.ivory)),
  solid('aurora-lab-door-lintel', 71, 5.4, 9, .8, 1.2, 8, 'lab-wall', COLORS.ivory),
  ...[-34, 52].flatMap((z, index) => [
    solid(`aurora-lab-end-${index}-west`, 78, 3, z, 14, 6, .8, 'lab-wall', COLORS.ivory),
    solid(`aurora-lab-end-${index}-east`, 104, 3, z, 14, 6, .8, 'lab-wall', COLORS.ivory),
    solid(`aurora-lab-end-${index}-lintel`, 91, 5.4, z, 12, 1.2, .8, 'lab-wall', COLORS.ivory),
  ]),
];
const labFurniture = [[80, -23, 5, 9], [99, -8, 6, 4], [83, 22, 5, 10], [101, 45, 6, 4]].map(([x, z, width, depth], index) => solid(`aurora-lab-bench-${index}`, x, .6, z, width, 1.2, depth, 'lab-bench', COLORS.mint));
const pools = [-28, 32].map((x, index) => ({ id: `aurora-pool-${index + 1}`, x, y: -.15, z: 102, width: 46, depth: 34 }));
const bridges = pools.map((pool, index) => walkway(`aurora-bridge-${index + 1}`, pool.x, pool.z, 6, [[-23, 0], [-17, 1], [17, 1], [23, 0]], 'bridge', COLORS.ivory));
const planters = [
  ...greenhouses.flatMap(house => [-1, 1].flatMap(side => [-1, 1].map(end => ({ x: house.x + side * (house.width / 2 - 2), z: house.z + end * house.depth / 4, width: 3, depth: house.depth / 2 - 5, height: 1.2, zone: 'B' })))),
  ...[
    [-123, -43, 10, 3, 1.8], [-83, -39, 3, 12, 1.8], [-79, 19, 3, 10, 1.8], [-83, 60, 12, 3, 1.2], [-44, 42, 3, 11, 1.8],
    [-31, -34, 10, 3, 1.2], [42, -38, 9, 3, 1.8], [-28, 52, 10, 3, 1.2], [45, 51, 9, 3, 1.2],
    [-59, -96, 5, 8, 1.8], [-45, -67, 10, 4, 1.2], [-12, -57, 6, 4, 1.8], [18, -62, 8, 3, 1.2], [55, -81, 6, 6, 1.8],
    [-26, -122, 8, 3, 1.8], [26, -131, 9, 3, 1.2], [75, -114, 5, 10, 1.8], [93, -93, 12, 4, 1.8],
    [61, -23, 3, 9, 1.8], [59, 32, 3, 8, 1.2], [132, 25, 3, 9, 1.8],
    [-61, 84, 10, 3, 1.2], [0, 79, 9, 3, 1.8], [64, 85, 10, 3, 1.2], [-60, 123, 8, 3, 1.8], [2, 127, 10, 3, 1.2], [65, 123, 8, 3, 1.8],
  ].map(([x, z, width, depth, height]) => ({ x, z, width, depth, height })),
].map((item, index) => solid(`aurora-planter-${index}`, item.x, item.height / 2, item.z, item.width, item.height, item.depth, 'planter', COLORS.ivory, { zone: item.zone }));
const crates = [
  [-74, -88, 5, 3, 8], [-67, -114, 8, 1.2, 4], [-34, -103, 5, 1.2, 5], [17, -93, 5, 1.8, 4],
  [55, -99, 4, 3, 7], [72, -66, 8, 1.2, 4], [-3, -133, 8, 2, 4],
].map(([x, z, width, height, depth], index) => solid(`aurora-crate-${index}`, x, height / 2, z, width, height, depth, 'crate', index % 2 ? COLORS.mint : '#d8ba78'));
const coverPlacements = [
  ['A', -38, -20, 'panel'], ['A', 49, -15, 'panel'], ['A', -38, 28, 'panel'], ['A', 48, 23, 'low'], ['A', 8, 48, 'high'],
  ['B', -120, -28, 'panel'], ['B', -70, -28, 'panel'], ['B', -70, 48, 'panel'], ['B', -119, 13, 'low'], ['B', -53, 25, 'high'],
  ['C', -58, -82, 'panel'], ['C', -27, -91, 'panel'], ['C', 42, -118, 'panel'], ['C', 66, -88, 'low'], ['C', -49, -117, 'high'],
  ['D', 56, -10, 'panel'], ['D', 54, 19, 'panel'], ['D', 100, 34, 'panel'], ['D', 81, -14, 'low'], ['D', 100, 17, 'high'],
  ['E', -74, 76, 'panel'], ['E', 75, 76, 'panel'], ['E', -75, 116, 'panel'], ['E', 78, 112, 'low'], ['E', 8, 117, 'high'],
];
const cover = coverPlacements.map(([zone, x, z, type], index) => {
  const height = type === 'low' ? 1.2 : 2.1;
  return solid(`aurora-cover-${index + 1}`, x, height / 2, z, type === 'panel' ? 4 : 3, height,
    type === 'panel' ? .4 : 2, 'cover', type === 'panel' ? '#ed8b42' : '#285f5b', { zone, destructible: type === 'panel' });
});
const spawns = [
  [-105, -132], [105, -132], [-137, -67], [137, -67], [-137, 80], [137, 80], [-102, 137], [102, 137],
].map(([x, z], index) => ({ id: `spawn-${index + 1}`, x, y: 0, z, yaw: Math.atan2(x, z) }));
const paths = [
  { id: 'aurora-bypass', points: [[-130, -120], [-130, 112], [-108, 132], [109, 132], [132, 111], [132, -116], [110, -134], [-108, -134], [-130, -120]], width: 6, color: '#dfd7c8' },
  { id: 'aurora-north-main', points: [[-129, -47], [-84, -50], [-41, -43], [8, -33], [52, -43], [126, -48]], width: 8, color: '#d5cecb' },
  { id: 'aurora-south-main', points: [[-124, 69], [-76, 66], [-34, 62], [8, 57], [51, 66], [116, 69]], width: 8, color: '#d5cecb' },
  { id: 'aurora-lab-entry', points: [[39, 9], [71, 9], [106, 9]], width: 8, color: '#d5cecb' },
  { id: 'aurora-greenhouse-aisle', points: [[-82, -40], [-82, -5], [-82, 51], [-75, 65]], width: 6, color: '#d5cecb' },
  { id: 'aurora-maintenance', points: [[120, -30], [120, 20]], width: 8, color: '#d5cecb' },
];
const trees = [];
const pavilions = [];
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  const x = sx * 128, z = sz * 128, id = `aurora-pavilion-${sx}-${sz}`;
  pavilions.push(
    solid(`${id}-outer-x`, x + sx * 9, 2.5, z, .8, 5, 18, 'lab-wall', COLORS.ivory),
    solid(`${id}-outer-z`, x, 2.5, z + sz * 9, 18, 5, .8, 'lab-wall', COLORS.ivory),
    solid(`${id}-roof`, x, 5.15, z, 19, .3, 19, 'roof', COLORS.mint),
  );
  for (const side of [-1, 1]) pavilions.push(
    solid(`${id}-inner-x-${side}`, x - sx * 9, 2.5, z + side * 5.5, .8, 5, 7, 'lab-wall', COLORS.ivory),
    solid(`${id}-inner-z-${side}`, x + side * 5.5, 2.5, z - sz * 9, 7, 5, .8, 'lab-wall', COLORS.ivory),
  );
  pavilions.push(
    solid(`${id}-lintel-x`, x - sx * 9, 4.25, z, .8, 1.5, 4, 'lab-wall', COLORS.teal),
    solid(`${id}-lintel-z`, x, 4.25, z - sz * 9, 4, 1.5, .8, 'lab-wall', COLORS.teal),
  );
}
for (let index = 0; index < 16; index++) for (const side of [-1, 1]) {
  const coordinate = -142 + index * 18.8;
  trees.push({ id: `aurora-tree-ns-${side}-${index}`, x: coordinate, z: side * 148, height: 6.5 + index % 3, trunkRadius: .4, crownRadius: 3, color: '#93ac48' });
  trees.push({ id: `aurora-tree-ew-${side}-${index}`, x: side * 148, z: coordinate, height: 6.5 + index % 3, trunkRadius: .4, crownRadius: 3, color: '#93ac48' });
}
for (const planter of planters.filter(item => item.zone !== 'B')) {
  trees.push({ id: `${planter.id}-tree`, x: planter.x, z: planter.z, height: 5.5, trunkRadius: .35, crownRadius: 2.2, color: '#93ac48' });
}
const ground = [
  solid('aurora-ground-north', 0, -.4, -35.25, 311, .8, 240.5, 'ground', COLORS.paving),
  solid('aurora-ground-south', 0, -.4, 137.25, 311, .8, 36.5, 'ground', COLORS.paving),
  solid('aurora-pool-west-bank', -103.25, -.4, 102, 104.5, .8, 34, 'ground', COLORS.paving),
  solid('aurora-pool-middle-bank', 2, -.4, 102, 14, .8, 34, 'ground', COLORS.paving),
  solid('aurora-pool-east-bank', 105.25, -.4, 102, 100.5, .8, 34, 'ground', COLORS.paving),
  ...pools.map(pool => solid(`${pool.id}-bed`, pool.x, -.95, pool.z, pool.width, .7, pool.depth, 'ground', '#91b9b1')),
];
const boundaries = [
  ...[-155.5, 155.5].map((x, index) => solid(`aurora-boundary-x-${index}`, x, 2, 0, 1, 4, 311, 'boundary', COLORS.ivory, { boundary: true })),
  ...[-155.5, 155.5].map((z, index) => solid(`aurora-boundary-z-${index}`, 0, 2, z, 311, 4, 1, 'boundary', COLORS.ivory, { boundary: true })),
];
const solids = [...ground, ...boundaries, ...pavilions, core, ring, ...pillars, ...ramps, ...greenhouses, ...cargo, ...labWalls, ...panels, ...labFurniture, ...bridges, ...planters, ...crates, ...cover,
  ...trees.map(tree => cylinder(tree.id, tree.x, tree.z, tree.trunkRadius, tree.height, 'tree', '#8f8465'))];

export const AURORA_ARENA = {
  id: 'aurora', label: '동글 오로라 연구정원', size: 311, theme: 'aurora',
  bounds: { minX: -155.5, maxX: 155.5, minZ: -155.5, maxZ: 155.5 },
  spawn: { x: 8, y: 0, z: 53, yaw: 0 }, spawns, duelSpawns: [spawns[2], spawns[3]], solids,
  zones: [{ id: 'A', label: '중앙 코어', x: 8, z: 6 }, { id: 'B', label: '온실 정원', x: -87, z: 10 }, { id: 'C', label: '북쪽 화물장', x: 5, z: -98 }, { id: 'D', label: '실험실', x: 91, z: 9 }, { id: 'E', label: '수경 정원', x: 2, z: 102 }],
  scenery: { core, ring, pillars, ramps, greenhouses, cargo, lab, panels, pools, water: pools, bridges, paths, trees, planters, crates, cover },
  targets: [[8, 35], [-81, -19], [-22, -76], [92, 26], [5, 72]].map(([x, z], index) => ({ id: `aurora-target-${index}`, x, y: .95, z, width: .9, height: 1.8, depth: .7, maxHp: 100, label: '오로라 연습 표적' })),
};

const smallBounds = { minX: -127, maxX: 42, minZ: -42, maxZ: 66 };
const smallSpawns = [
  { id: 'small-spawn-1', x: -118, y: 0, z: -32, yaw: -Math.PI / 2 },
  { id: 'small-spawn-2', x: 35, y: 0, z: 54, yaw: Math.PI / 2 },
  { id: 'small-spawn-3', x: -119, y: 0, z: 58, yaw: 0 },
  { id: 'small-spawn-4', x: 31, y: 0, z: -33, yaw: Math.PI },
];
export const AURORA_SMALL_ARENA = {
  ...AURORA_ARENA, id: 'aurora-small', label: '오로라 연구정원 · A+B', bounds: smallBounds, spawns: smallSpawns, duelSpawns: smallSpawns.slice(0, 2),
  targets: AURORA_ARENA.targets.filter(target => target.x > smallBounds.minX && target.x < smallBounds.maxX && target.z > smallBounds.minZ && target.z < smallBounds.maxZ),
  solids: [...solids.filter(item => !item.destructible || (item.x - item.width / 2 > smallBounds.minX && item.x + item.width / 2 < smallBounds.maxX && item.z - item.depth / 2 > smallBounds.minZ && item.z + item.depth / 2 < smallBounds.maxZ)),
    ...[smallBounds.minX, smallBounds.maxX].map((x, index) => solid(`aurora-small-boundary-x-${index}`, x, 2, 12, 1, 4, 108, 'boundary', COLORS.ivory, { boundary: true })),
    ...[smallBounds.minZ, smallBounds.maxZ].map((z, index) => solid(`aurora-small-boundary-z-${index}`, -42.5, 2, z, 169, 4, 1, 'boundary', COLORS.ivory, { boundary: true })),
  ],
};
