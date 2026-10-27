// 기존 Blender export를 새 배치에 맞게 갱신한다. Blender 없이도 배포 GLB와 내비게이션을 동기화할 때 사용한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const assets = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const glbPath = resolve(assets, 'exports/noryangjin_market_interior.glb');
const publicPath = resolve(assets, '../../frontend/public/models/noryangjin_market_interior.glb');
const removed = new Set(Array.from({ length: 12 }, (_, index) => index + 1));
const file = readFileSync(glbPath);
if (file.toString('ascii', 0, 4) !== 'glTF' || file.readUInt32LE(4) !== 2) throw Error('Expected glTF 2.0 GLB');
const jsonLength = file.readUInt32LE(12);
const json = JSON.parse(file.toString('utf8', 20, 20 + jsonLength));
const binStart = 28 + jsonLength;
const binLength = file.readUInt32LE(binStart - 8);
if (file.toString('ascii', binStart - 4, binStart) !== 'BIN\0') throw Error('Expected BIN chunk');
let bin = Buffer.from(file.subarray(binStart, binStart + binLength));

const scene = json.scenes[json.scene ?? 0];
scene.nodes = scene.nodes.filter((index) => {
  const name = json.nodes[index].name ?? '';
  return !/^GEO-STALL_\d\d-/.test(name) && !name.startsWith('GEO-OVERHEAD-');
});

function accessor(index) {
  const a = json.accessors[index], view = json.bufferViews[a.bufferView];
  const offset = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return { a, offset, stride: view.byteStride ?? (a.componentType === 5126 ? 4 : a.componentType === 5123 ? 2 : 4) * (a.type === 'VEC3' ? 3 : 1) };
}
function point(pos, index) {
  const at = pos.offset + pos.stride * index;
  return [bin.readFloatLE(at), bin.readFloatLE(at + 4), bin.readFloatLE(at + 8)];
}
function readIndex(indices, index) {
  const at = indices.offset + indices.stride * index;
  return indices.a.componentType === 5123 ? bin.readUInt16LE(at) : bin.readUInt32LE(at);
}
let hiddenFloorTriangles = 0;
const extraBuffers = [];
// 중앙 2층 '시장 안내' 출입문만 제거한다. 좌우 수산식당 문과 표지는 유지한다.
let removedUpperGuideTriangles = 0;
for (const name of ['GEO-BRANDING-purple-sign', 'GEO-BRANDING-sign-white', 'GEO-BRANDING-upper-glass']) {
  const node = json.nodes.find((entry) => entry.name === name);
  if (!node) throw Error(`Missing ${name}`);
  for (const primitive of json.meshes[node.mesh].primitives) {
    const pos = accessor(primitive.attributes.POSITION), indices = accessor(primitive.indices);
    const kept = [];
    for (let i = 0; i < indices.a.count; i += 3) {
      const triangle = [0, 1, 2].map((delta) => readIndex(indices, i + delta));
      const isUpperGuide = triangle.every((index) => {
        const [x, y, z] = point(pos, index);
        return x >= -0.6 && x <= 4.6 && y >= 4.1 && y <= 6.55 && z >= -15.2 && z <= -14;
      });
      if (isUpperGuide) removedUpperGuideTriangles++;
      else kept.push(...triangle);
    }
    if (kept.length === indices.a.count) continue;
    const bytesPerIndex = indices.a.componentType === 5123 ? 2 : 4;
    const bytes = Buffer.alloc(Math.ceil(kept.length * bytesPerIndex / 4) * 4);
    kept.forEach((value, index) => {
      if (bytesPerIndex === 2) bytes.writeUInt16LE(value, index * 2);
      else bytes.writeUInt32LE(value, index * 4);
    });
    const offset = bin.length + extraBuffers.reduce((sum, buffer) => sum + buffer.length, 0);
    const bufferView = json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: kept.length * bytesPerIndex, target: 34963 }) - 1;
    primitive.indices = json.accessors.push({ bufferView, componentType: indices.a.componentType, count: kept.length, type: 'SCALAR' }) - 1;
    extraBuffers.push(bytes);
  }
}
// 뒤의 바닥 글자 필터도 갱신된 sign-white 인덱스를 읽을 수 있게 한다.
if (extraBuffers.length) {
  bin = Buffer.concat([bin, ...extraBuffers]);
  extraBuffers.length = 0;
}
for (const name of ['GEO-BRANDING-navy', 'GEO-BRANDING-sign-white']) {
  const node = json.nodes.find((entry) => entry.name === name);
  for (const primitive of json.meshes[node.mesh].primitives) {
    const pos = accessor(primitive.attributes.POSITION), indices = accessor(primitive.indices);
    const kept = [];
    for (let i = 0; i < indices.a.count; i += 3) {
      const triangle = [0, 1, 2].map((delta) => readIndex(indices, i + delta));
      if (new Set(triangle).size < 3) { hiddenFloorTriangles++; continue; }
      const vertex = triangle.map((index) => point(pos, index));
      const x = vertex.reduce((sum, v) => sum + v[0], 0) / 3;
      const z = vertex.reduce((sum, v) => sum + v[2], 0) / 3;
      if (vertex.every((v) => v[1] < 0.12) && Math.abs(x) < 2 && (Math.abs(z - 11) < 1 || Math.abs(z + 9) < 1)) {
        hiddenFloorTriangles++;
      } else kept.push(...triangle);
    }
    if (kept.length !== indices.a.count) {
      const bytesPerIndex = indices.a.componentType === 5123 ? 2 : 4;
      const bytes = Buffer.alloc(Math.ceil(kept.length * bytesPerIndex / 4) * 4);
      kept.forEach((value, index) => {
        if (bytesPerIndex === 2) bytes.writeUInt16LE(value, index * 2);
        else bytes.writeUInt32LE(value, index * 4);
      });
      const offset = bin.length + extraBuffers.reduce((sum, buffer) => sum + buffer.length, 0);
      const bufferView = json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: kept.length * bytesPerIndex, target: 34963 }) - 1;
      primitive.indices = json.accessors.push({ bufferView, componentType: indices.a.componentType, count: kept.length, type: 'SCALAR' }) - 1;
      extraBuffers.push(bytes);
    }
  }
}

// 예전 GLB의 왼쪽 저벽은 앞에서 뒤까지 한 상자로 합쳐져 있다. 확장 구역으로 통하는
// 입구를 열기 위해 그 상자만 제거하고, 뒤쪽에 남을 벽은 게임에서 짧게 다시 세운다.
let openedWallTriangles = 0;
for (const [name, minX, maxX, maxY] of [
  ['GEO-STRUCTURE-cream', -16.05, -15.65, 1.25],
  ['GEO-STRUCTURE-navy', -15.70, -15.62, 0.58],
]) {
  const node = json.nodes.find((entry) => entry.name === name);
  if (!node) throw Error(`Missing ${name}`);
  for (const primitive of json.meshes[node.mesh].primitives) {
    const pos = accessor(primitive.attributes.POSITION), indices = accessor(primitive.indices);
    const triangles = [];
    for (let i = 0; i < indices.a.count; i += 3) {
      const index = [0, 1, 2].map((delta) => readIndex(indices, i + delta));
      const vertices = index.map((value) => point(pos, value));
      const candidate = vertices.every(([x, y, z]) => x >= minX && x <= maxX && y >= -0.1 && y <= maxY && z >= -15.1 && z <= 15.1);
      triangles.push({ index, candidate, span: Math.max(...vertices.map((v) => v[2])) - Math.min(...vertices.map((v) => v[2])) });
    }
    // 재실행 또는 Blender에서 분할 벽을 새로 뽑은 경우에는 아무것도 잘라내지 않는다.
    if (!triangles.some(({ candidate, span }) => candidate && span > 29)) continue;
    const kept = triangles.filter(({ candidate }) => !candidate).flatMap(({ index }) => index);
    openedWallTriangles += triangles.length - kept.length / 3;
    const bytesPerIndex = indices.a.componentType === 5123 ? 2 : 4;
    const bytes = Buffer.alloc(Math.ceil(kept.length * bytesPerIndex / 4) * 4);
    kept.forEach((value, index) => {
      if (bytesPerIndex === 2) bytes.writeUInt16LE(value, index * 2);
      else bytes.writeUInt32LE(value, index * 4);
    });
    const offset = bin.length + extraBuffers.reduce((sum, buffer) => sum + buffer.length, 0);
    const bufferView = json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: kept.length * bytesPerIndex, target: 34963 }) - 1;
    primitive.indices = json.accessors.push({ bufferView, componentType: indices.a.componentType, count: kept.length, type: 'SCALAR' }) - 1;
    extraBuffers.push(bytes);
  }
}

// STRUCTURE 메시에는 외벽과 기둥이 재질별로 합쳐져 있으므로, 기둥 좌표에
// 완전히 들어가는 삼각형만 제거한다. 재실행 시에는 이미 제거되어 0개가 된다.
const columnBounds = [
  ...[-14.5, 14.5].flatMap((x) => [9, 1, -8]
    .filter((z) => !(x > 0 && z === -8))
    .map((z) => ({ x, z, radiusX: 0.5, radiusZ: 0.5, maxY: 4.5 }))),
  ...[-10, 0, 10].map((x) => ({ x, z: -12, radiusX: 0.45, radiusZ: 0.45, maxY: 4.05 })),
];
let removedColumnTriangles = 0;
for (const name of ['GEO-STRUCTURE-cream', 'GEO-STRUCTURE-navy']) {
  const node = json.nodes.find((entry) => entry.name === name);
  if (!node) throw Error(`Missing ${name}`);
  for (const primitive of json.meshes[node.mesh].primitives) {
    const pos = accessor(primitive.attributes.POSITION), indices = accessor(primitive.indices);
    const kept = [];
    for (let i = 0; i < indices.a.count; i += 3) {
      const triangle = [0, 1, 2].map((delta) => readIndex(indices, i + delta));
      const vertices = triangle.map((index) => point(pos, index));
      const isColumn = columnBounds.some(({ x, z, radiusX, radiusZ, maxY }) =>
        vertices.every(([vx, vy, vz]) => Math.abs(vx - x) < radiusX
          && Math.abs(vz - z) < radiusZ && vy >= -0.1 && vy <= maxY));
      if (isColumn) removedColumnTriangles++;
      else kept.push(...triangle);
    }
    if (kept.length === indices.a.count) continue;
    const bytesPerIndex = indices.a.componentType === 5123 ? 2 : 4;
    const bytes = Buffer.alloc(Math.ceil(kept.length * bytesPerIndex / 4) * 4);
    kept.forEach((value, index) => {
      if (bytesPerIndex === 2) bytes.writeUInt16LE(value, index * 2);
      else bytes.writeUInt32LE(value, index * 4);
    });
    const offset = bin.length + extraBuffers.reduce((sum, buffer) => sum + buffer.length, 0);
    const bufferView = json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: kept.length * bytesPerIndex, target: 34963 }) - 1;
    primitive.indices = json.accessors.push({ bufferView, componentType: indices.a.componentType, count: kept.length, type: 'SCALAR' }) - 1;
    extraBuffers.push(bytes);
  }
}

const finalBin = Buffer.concat([bin, ...extraBuffers]);
bin = finalBin;
json.buffers[0].byteLength = finalBin.length;
const jsonBytes = Buffer.from(JSON.stringify(json));
const paddedJsonLength = Math.ceil(jsonBytes.length / 4) * 4;
const out = Buffer.alloc(12 + 8 + paddedJsonLength + 8 + finalBin.length, 0);
out.write('glTF', 0, 'ascii'); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
out.writeUInt32LE(paddedJsonLength, 12); out.write('JSON', 16, 'ascii');
jsonBytes.copy(out, 20); out.fill(0x20, 20 + jsonBytes.length, 20 + paddedJsonLength);
out.writeUInt32LE(finalBin.length, 20 + paddedJsonLength); out.write('BIN\0', 24 + paddedJsonLength, 'ascii');
finalBin.copy(out, 28 + paddedJsonLength);
writeFileSync(glbPath, out);
writeFileSync(publicPath, out);

const navigationPath = resolve(assets, 'exports/noryangjin_market_interior.navigation.json');
const navigation = JSON.parse(readFileSync(navigationPath, 'utf8'));
navigation.floor = {
  min_xz: [-25.3, -14.85], max_xz: [15.85, 14.85], height: 0,
  regions: [
    { min_xz: [-15.85, -14.85], max_xz: [15.85, 14.85] },
    { min_xz: [-25.3, 2.5], max_xz: [-15.7, 14.85] },
  ],
};
const wingNames = new Set(['left-main-wall', 'wing-back-wall', 'wing-left-wall', 'wing-front-wall',
  'buyer-partition-back', 'buyer-partition-front', 'buyer-counter']);
navigation.colliders = navigation.colliders.filter(({ name, center }) =>
  !removed.has(Number(/^stall-(\d+)$/.exec(name)?.[1]))
  && name !== 'square-column' && name !== 'balcony-support'
  && !(name === 'cutaway-side-wall' && center[0] < 0)
  && !wingNames.has(name) && !name.startsWith('auction-crate-') && !name.startsWith('wing-empty-crate-')
  && !['buyer-storage-shelf', 'buyer-ice-bin', 'buyer-transfer-cart', 'fillet-table-left', 'fillet-table-right'].includes(name));
const obstacle = (name, center, size) => ({ name, center, size, blocks_ground_navigation: true });
navigation.colliders.push(
  obstacle('left-main-wall', [-15.85, 0.6, -6.25], [0.3, 1.2, 17.5]),
  obstacle('wing-back-wall', [-20.575, 0.6, 2.5], [9.45, 1.2, 0.3]),
  obstacle('wing-left-wall', [-25.3, 0.6, 8.675], [0.3, 1.2, 12.35]),
  obstacle('wing-front-wall', [-20.575, 0.35, 14.85], [9.45, 0.7, 0.3]),
  obstacle('buyer-partition-back', [-16.9, 2.7, 4.65], [0.34, 5.4, 4.3]),
  obstacle('buyer-partition-front', [-16.9, 2.7, 12.925], [0.34, 5.4, 3.85]),
  obstacle('buyer-counter', [-21.15, 0.48, 9], [1.4, 0.96, 2.3]),
  obstacle('wing-empty-crate-1', [-23, 0.225, 4.25], [0.93, 0.45, 0.72]),
  obstacle('wing-empty-crate-2', [-21.7, 0.225, 4.25], [0.93, 0.45, 0.72]),
  obstacle('buyer-storage-shelf', [-22.8, 1.35, 3.35], [3.5, 2.7, 0.8]),
  obstacle('buyer-ice-bin', [-23.55, 0.46, 12.6], [1.8, 0.92, 1.18]),
  obstacle('buyer-transfer-cart', [-23.65, 0.65, 6.3], [1.48, 1.3, 0.94]),
  obstacle('fillet-table-left', [-8, 0.5, -10.85], [2.62, 1, 1.1]),
  obstacle('fillet-table-right', [3, 0.5, -10.85], [2.62, 1, 1.1]),
);
let crateId = 0;
for (const z of [1.5, 6.5]) for (const x of [-5, 0, 5]) {
  navigation.colliders.push(obstacle(`auction-crate-${++crateId}`, [x, 0.75, z], [4, 1.5, 3.1]));
}
navigation.interaction_points = navigation.interaction_points.filter(({ id }) => !removed.has(id));
navigation.notes = [...navigation.notes.filter((note) => !note.startsWith('Buying wing:')),
  'Buying wing: left-front floor region and partition visuals are built by NoryangjinInterior.'];
writeFileSync(navigationPath, JSON.stringify(navigation, null, 2) + '\n');

const reportPath = resolve(assets, 'reports/market-interior-navigation.json');
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
report.reachable_stalls = navigation.interaction_points.length;
const gridStep = report.grid_metres, radius = report.player_radius;
const [minX, minZ] = navigation.floor.min_xz, [maxX, maxZ] = navigation.floor.max_xz;
const obstacles = navigation.colliders.filter((collider) => collider.blocks_ground_navigation);
const inFloor = (x, z) => navigation.floor.regions.some(({ min_xz: [ax, az], max_xz: [bx, bz] }) => x >= ax && x <= bx && z >= az && z <= bz);
const free = (i, j) => {
  const x = minX + i * gridStep, z = minZ + j * gridStep;
  return inFloor(x, z) && Array.from({ length: 16 }, (_, k) => k * Math.PI / 8)
    .every((angle) => inFloor(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius))
    && !obstacles.some(({ center: [cx, , cz], size: [w, , d] }) => Math.abs(x - cx) < w / 2 + radius && Math.abs(z - cz) < d / 2 + radius);
};
const start = [Math.round((navigation.spawn[0] - minX) / gridStep), Math.round((navigation.spawn[2] - minZ) / gridStep)];
const queue = [start], visited = new Set([start.join(',')]);
for (let head = 0; head < queue.length; head++) {
  const [i, j] = queue[head];
  for (const next of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
    const key = next.join(',');
    if (visited.has(key) || !free(...next)) continue;
    visited.add(key); queue.push(next);
  }
}
report.reachable_cells = visited.size;
for (const [x, , z] of [...navigation.interaction_points.map(({ position }) => position), [-18.95, 0, 9], [13.7, 0, -2.5]]) {
  if (!visited.has(`${Math.round((x - minX) / gridStep)},${Math.round((z - minZ) / gridStep)}`)) throw Error(`Unreachable market target: ${x}, ${z}`);
}
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');

const metadataPath = resolve(assets, 'exports/noryangjin_market_interior.json');
const metadata = JSON.parse(readFileSync(metadataPath, 'utf8'));
metadata.glb_bytes = out.length;
metadata.render_meshes = json.scenes[json.scene ?? 0].nodes.length;
metadata.triangles = scene.nodes.reduce((total, nodeIndex) => total + json.meshes[json.nodes[nodeIndex].mesh].primitives.reduce((meshTotal, primitive) => {
  const indices = accessor(primitive.indices);
  for (let i = 0; i < indices.a.count; i += 3) {
    const a = readIndex(indices, i), b = readIndex(indices, i + 1), c = readIndex(indices, i + 2);
    if (a !== b && b !== c && a !== c) meshTotal++;
  }
  return meshTotal;
}, 0), 0);
metadata.notes = metadata.notes.map((note) => note.replace(/(?:12|8) interaction points/, '0 stall interaction points'));
if (!metadata.notes.some((note) => note.startsWith('Buying wing:'))) metadata.notes.push('Buying wing: left wall opened in GLB; floor, partitions, and auction crates are added by the game.');
writeFileSync(metadataPath, JSON.stringify(metadata, null, 2) + '\n');
console.log(`Market GLB updated: ${removed.size} stalls removed, ${removedUpperGuideTriangles} upper guide triangles removed, ${hiddenFloorTriangles} floor triangles hidden, ${openedWallTriangles} wall triangles opened, ${removedColumnTriangles} column triangles removed`);
