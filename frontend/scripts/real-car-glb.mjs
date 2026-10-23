import { inflateSync } from 'node:zlib';

// ============================================================
//  실제 차 모델 빌드(build-real-car.mjs)가 쓰는 작은 도구: GLB 읽기 · 쓰기 · PNG 풀기
//  - 의존성 없이 node 만으로 (gltf-transform · pngjs 를 들이지 않음)
//  - 읽기는 이 빌드에 필요한 만큼만: 프리미티브(노드 · 재질 이름) · 정점 위치/법선/UV · 노드 이동(translation)
// ============================================================

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const ARRAYS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

export function readGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('GLB 가 아니에요');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8, bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLen));
  const accessor = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = COMPONENTS[a.type], T = ARRAYS[a.componentType];
    const stride = v.byteStride ?? n * T.BYTES_PER_ELEMENT, off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++) {
      const base = bin.byteOffset + off + k * stride;
      const view = new T(bin.buffer, base, n);
      for (let c = 0; c < n; c++) out[k * n + c] = view[c];
    }
    return out;
  };
  // 프리미티브 목록 [{ node, material, positions, normals, uvs, indices }] (부모 이동까지 더한 모델 좌표)
  const prims = [];
  const visit = (i, parent = [0, 0, 0]) => {
    const node = json.nodes[i], t = node.translation ?? [0, 0, 0];
    if (node.matrix || (node.rotation && node.rotation.some((v, k) => Math.abs(v - [0, 0, 0, 1][k]) > 1e-6))
      || (node.scale && node.scale.some((v) => Math.abs(v - 1) > 1e-6))) throw new Error(`${node.name}: 회전 · 배율이 있는 노드는 아직 못 읽어요`);
    const at = t.map((v, k) => v + parent[k]);
    if (node.mesh !== undefined) {
      for (const p of json.meshes[node.mesh].primitives) {
        const positions = accessor(p.attributes.POSITION);
        for (let k = 0; k < positions.length; k++) positions[k] += at[k % 3];
        const n = positions.length / 3;
        prims.push({
          node: node.name ?? `node${i}`, material: json.materials?.[p.material]?.name ?? null, positions,
          normals: accessor(p.attributes.NORMAL), uvs: p.attributes.TEXCOORD_0 !== undefined ? accessor(p.attributes.TEXCOORD_0) : null,
          indices: p.indices !== undefined ? accessor(p.indices) : Float64Array.from({ length: n }, (_, k) => k),
        });
      }
    }
    for (const c of node.children ?? []) visit(c, at);
  };
  for (const r of json.scenes[json.scene ?? 0].nodes) visit(r);
  // 안에 든 이미지(bufferView)의 바이트 · 팔레트 텍스처를 GLB 에 넣어 둔 모델용
  const image = (k) => { const v = json.bufferViews[json.images[k].bufferView]; return Buffer.from(bin.buffer, bin.byteOffset + (v.byteOffset ?? 0), v.byteLength); };
  return { json, prims, image };
}

/**
 * GLB 쓰기: meshes = [{ name, material, positions: Float32Array, normals: Float32Array, indices: Uint16Array|Uint32Array }]
 * materials = [{ name, color: [r, g, b] (선형) }] · extras 는 장면(scene) extras 로
 */
export function writeGlb({ meshes, materials, extras }) {
  const chunks = [], views = [], accessors = [];
  let offset = 0;
  const push = (arr, target) => {
    const bytes = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    chunks.push(bytes, Buffer.alloc(pad));
    offset += bytes.length + pad;
    return views.length - 1;
  };
  const vec3 = (arr) => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < arr.length; i++) { min[i % 3] = Math.min(min[i % 3], arr[i]); max[i % 3] = Math.max(max[i % 3], arr[i]); }
    accessors.push({ bufferView: push(arr, 34962), componentType: 5126, count: arr.length / 3, type: 'VEC3', min, max });
    return accessors.length - 1;
  };
  const index = (arr) => {
    accessors.push({ bufferView: push(arr, 34963), componentType: arr instanceof Uint16Array ? 5123 : 5125, count: arr.length, type: 'SCALAR' });
    return accessors.length - 1;
  };
  const gltfMeshes = meshes.map((m) => ({
    name: m.name,
    primitives: [{ attributes: { POSITION: vec3(m.positions), NORMAL: vec3(m.normals) }, indices: index(m.indices), material: m.material }],
  }));
  const json = {
    asset: { version: '2.0', generator: 'seoul-island build-real-car.mjs' },
    scene: 0,
    scenes: [{ name: 'Vehicle', nodes: meshes.map((_, i) => i), extras }],
    nodes: meshes.map((m, i) => ({ name: m.name, mesh: i })),
    meshes: gltfMeshes,
    materials: materials.map((m) => ({ name: m.name, pbrMetallicRoughness: { baseColorFactor: [...m.color, 1], metallicFactor: 0, roughnessFactor: 1 }, doubleSided: true })),
    accessors, bufferViews: views, buffers: [{ byteLength: offset }],
  };
  let text = Buffer.from(JSON.stringify(json), 'utf8');
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8);
  const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
  return Buffer.concat([header, chunk(0x4e4f534a, text), chunk(0x004e4942, bin)]);
}

// 8bit RGBA · 비인터레이스 PNG 만 (Kenney colormap 형식)
export function readPng(buf) {
  let pos = 8, width = 0, height = 0, idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('latin1', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0) throw new Error('8bit RGBA 비인터레이스 PNG 만 읽어요');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), bpp = 4, row = width * bpp, out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (row + 1)], src = y * (row + 1) + 1;
    for (let x = 0; x < row; x++) {
      const a = x >= bpp ? out[y * row + x - bpp] : 0, b = y ? out[(y - 1) * row + x] : 0, c = x >= bpp && y ? out[(y - 1) * row + x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      out[y * row + x] = (raw[src + x] + pred) & 0xff;
    }
  }
  return { width, height, data: out };
}
