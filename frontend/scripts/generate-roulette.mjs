import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROULETTE_MULTIPLIERS } from '../src/game/rouletteRules.js';

// A fully modeled, animation-ready prop. +Y is up, +Z is the front.
const THREE = await import('three');
const here = path.dirname(fileURLToPath(import.meta.url));
const textureDir = path.join(here, 'roulette_textures');
const output = path.join(here, '..', 'public', 'models', 'crimson_roulette.glb');

const mat = (name, color, metalness = 0, roughness = 0.48) => {
  const m = new THREE.MeshStandardMaterial({ name, color, metalness, roughness, side: THREE.DoubleSide });
  return m;
};
const M = {
  lacquer: mat('Crimson lacquer', '#9b1733', .18, .29),
  burgundy: mat('Dark burgundy', '#571326', .13, .4),
  red: mat('Roulette red', '#d63d47', .12, .38),
  coral: mat('Roulette coral', '#ee7858', .1, .45),
  gold: mat('Brushed gold', '#dca953', .75, .28),
  brightGold: mat('Polished gold', '#ffe099', .82, .19),
  black: mat('Black enamel', '#1c1c2a', .12, .36),
  cream: mat('Ivory', '#fff2cd', .02, .53),
  green: mat('Emerald green', '#2ab48a', .08, .42),
  turquoise: mat('Turquoise', '#51c8c5', .05, .34),
  rubber: mat('Black rubber', '#27232b', 0, .75),
};

function add(parent, geometry, material, name, position = [0, 0, 0], rotation = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  parent.add(mesh);
  return mesh;
}
function box(parent, name, dimensions, position, material) {
  return add(parent, new THREE.BoxGeometry(...dimensions), material, name, position);
}
function cyl(parent, name, radiusTop, radiusBottom, height, position, material, sides = 48, rotation = [0, 0, 0]) {
  return add(parent, new THREE.CylinderGeometry(radiusTop, radiusBottom, height, sides), material, name, position, rotation);
}
function torus(parent, name, radius, tube, position, material, segments = 96) {
  return add(parent, new THREE.TorusGeometry(radius, tube, 10, segments), material, name, position);
}
function rod(parent, name, a, b, radius, material) {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
  const delta = to.clone().sub(from);
  const mesh = add(parent, new THREE.CylinderGeometry(radius, radius, delta.length(), 12), material, name);
  mesh.position.copy(from.add(to).multiplyScalar(.5));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  return mesh;
}
function flatSector(inner, outer, begin, end, z, material, parent, name) {
  const steps = 10;
  const positions = [], normals = [], indices = [];
  for (let j = 0; j <= steps; j++) {
    const a = begin + (end - begin) * j / steps;
    const x = Math.sin(a), y = Math.cos(a);
    positions.push(inner * x, inner * y, z, outer * x, outer * y, z);
    normals.push(0, 0, 1, 0, 0, 1);
  }
  for (let j = 0; j < steps; j++) {
    const k = 2 * j;
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(indices);
  return add(parent, g, material, name);
}
function triangle(parent, name, points, z, material) {
  const positions = points.flatMap(([x, y]) => [x, y, z]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  return add(parent, g, material, name);
}
function label(parent, name, texture, dimensions, position, rotation = 0) {
  const m = mat(name + ' texture', '#ffffff', 0, .75);
  m.userData.texture = texture;
  m.transparent = true;
  m.depthWrite = false;
  const mesh = add(parent, new THREE.PlaneGeometry(...dimensions), m, name, position, [0, 0, rotation]);
  mesh.renderOrder = 1;
  return mesh;
}

const root = new THREE.Group(); root.name = 'CrimsonRoulette';
const base = new THREE.Group(); base.name = 'StaticCabinet'; root.add(base);

// Floor-standing cabinet with a low center of gravity and detailed trim.
box(base, 'Wide bottom plinth', [1.94, .12, .78], [0, .065, 0], M.black);
box(base, 'Plinth gold top', [1.98, .055, .82], [0, .148, 0], M.gold);
box(base, 'Crimson base body', [1.68, .83, .65], [0, .59, 0], M.lacquer);
box(base, 'Lower pedestal gold step', [1.83, .065, .73], [0, .23, 0], M.gold);
box(base, 'Front recessed panel', [1.42, .62, .012], [0, .61, .335], M.burgundy);
box(base, 'Front gold border top', [1.53, .035, .038], [0, .95, .35], M.gold);
box(base, 'Front gold border bottom', [1.53, .035, .038], [0, .275, .35], M.gold);
for (const side of [-1, 1]) {
  box(base, `Front panel side trim ${side}`, [.036, .69, .04], [side * .755, .615, .35], M.gold);
  box(base, `Rubber foot ${side} front`, [.22, .065, .24], [side * .72, .01, .26], M.rubber);
  box(base, `Rubber foot ${side} back`, [.22, .065, .24], [side * .72, .01, -.26], M.rubber);
  box(base, `Side gold rail ${side}`, [.045, .85, .7], [side * .855, .59, 0], M.gold);
  box(base, `Pedestal red pilaster ${side}`, [.14, .72, .085], [side * .73, .64, .37], M.lacquer);
  const scroll = new THREE.CatmullRomCurve3([
    [side * .73, 1.01, .426], [side * .72, .85, .426], [side * .78, .64, .426],
    [side * .68, .44, .426], [side * .58, .39, .426], [side * .66, .33, .426],
  ].map((point) => new THREE.Vector3(...point)));
  add(base, new THREE.TubeGeometry(scroll, 24, .024, 8, false), M.brightGold, `Pedestal curved gold support ${side}`);
}
box(base, 'Gold pedestal cap', [1.80, .08, .72], [0, 1.047, 0], M.gold);
// Fill the space behind the lower wheel and connect it to the cabinet cap.
// All of these faces remain behind the spinning wheel, so no red panel cuts across its sectors.
box(base, 'Solid wheel support backing', [1.64, .96, .22], [0, 1.52, -.22], M.lacquer);
box(base, 'Wheel support gold side trim left', [.035, .9, .035], [-.80, 1.52, -.09], M.gold);
box(base, 'Wheel support gold side trim right', [.035, .9, .035], [.80, 1.52, -.09], M.gold);
box(base, 'Raised center housing', [1.24, .54, .30], [0, 1.28, -.26], M.burgundy);
box(base, 'Housing front gold face', [1.11, .38, .022], [0, 1.30, -.09], M.gold);
box(base, 'Housing face enamel', [1.02, .29, .024], [0, 1.30, -.068], M.lacquer);
label(base, 'Cabinet title', 'title', [.94, .23], [0, .61, .358]);
for (const side of [-1, 1]) {
  // Uprights and curved-feeling decorative supports remain behind the spinning wheel.
  box(base, `Wheel upright ${side}`, [.19, 1.20, .26], [side * .81, 1.76, -.11], M.lacquer);
  box(base, `Upright inset ${side}`, [.09, 1.04, .015], [side * .81, 1.79, .028], M.gold);
  cyl(base, `Upright finial ${side}`, .13, .13, .11, [side * .81, 2.38, -.11], M.brightGold, 24);
}
rod(base, 'Fixed axle behind wheel', [0, 1.94, -.38], [0, 1.94, .28], .09, M.black);
box(base, 'Back crossbar', [1.60, .18, .15], [0, 1.93, -.29], M.gold);

// Spinnable group: rotating it around its local Z axis animates the roulette.
const wheel = new THREE.Group(); wheel.name = 'RouletteWheel'; wheel.position.set(0, 1.94, .055); root.add(wheel);
cyl(wheel, 'Wheel black drum', .815, .815, .19, [0, 0, 0], M.black, 96, [Math.PI / 2, 0, 0]);
cyl(wheel, 'Wheel back lacquer', .755, .755, .012, [0, 0, -.103], M.lacquer, 96, [Math.PI / 2, 0, 0]);
// Thirty equal visual sectors. The server uses weighted outcome odds (0.82 EV).
const outcomes = ROULETTE_MULTIPLIERS.map(multiplier => multiplier === 0 ? 'miss' : `x${multiplier}`);
const step = Math.PI * 2 / outcomes.length;
for (let i = 0; i < outcomes.length; i++) {
  const center = i * step;
  const outcome = outcomes[i];
  const material = outcome === 'miss' ? (i % 2 ? M.burgundy : M.lacquer)
    : outcome === 'x1' ? M.green : outcome === 'x3' ? M.turquoise
      : outcome === 'x5' ? M.coral : outcome === 'x10' ? M.red : M.brightGold;
  flatSector(.14, .765, center - step / 2 + .002, center + step / 2 - .002, .11, material, wheel,
    `Wedge ${String(i + 1).padStart(2, '0')} ${outcome}`);
  // Larger radial multiplier labels stay readable on the thirty-sector wheel.
  if (outcome !== 'miss') {
    const distance = .65;
    label(wheel, `Outcome ${i + 1} ${outcome}`, outcome, [.17, .08],
      [Math.sin(center) * distance, Math.cos(center) * distance, .121], -center);
  }
  const a = center + step / 2;
  rod(wheel, `Sector divider ${i + 1}`, [Math.sin(a) * .14, Math.cos(a) * .14, .117],
    [Math.sin(a) * .765, Math.cos(a) * .765, .117], .006, M.gold);
  const angle = center;
  const px = Math.sin(angle) * .815, py = Math.cos(angle) * .815;
  add(wheel, new THREE.SphereGeometry(.024, 12, 8), M.brightGold, `Rim peg ${i + 1}`, [px, py, .107]);
  rod(wheel, `Back radial rib ${i + 1}`, [0, 0, -.118], [Math.sin(angle) * .69, Math.cos(angle) * .69, -.118], .013, M.gold);
}
torus(wheel, 'Outer black metal rim', .79, .055, [0, 0, .056], M.black);
torus(wheel, 'Outer gold trim front', .765, .019, [0, 0, .119], M.brightGold);
torus(wheel, 'Outer gold trim rear', .765, .019, [0, 0, -.119], M.gold);
torus(wheel, 'Center gold ring', .148, .022, [0, 0, .137], M.brightGold, 48);
cyl(wheel, 'Front center medallion', .125, .125, .035, [0, 0, .145], M.lacquer, 48, [Math.PI / 2, 0, 0]);
cyl(wheel, 'Front hub button', .055, .055, .02, [0, 0, .174], M.brightGold, 32, [Math.PI / 2, 0, 0]);
cyl(wheel, 'Rear center hub', .14, .14, .05, [0, 0, -.135], M.gold, 48, [Math.PI / 2, 0, 0]);

// The pointer is deliberately OUTSIDE the rotating wheel group.
const pointer = new THREE.Group(); pointer.name = 'FixedPointer'; root.add(pointer);
triangle(pointer, 'Pointer black shadow', [[-.126, 2.866], [.126, 2.866], [0, 2.676]], .215, M.black);
triangle(pointer, 'Twelve oclock gold arrow', [[-.110, 2.857], [.110, 2.857], [0, 2.696]], .226, M.brightGold);
box(pointer, 'Pointer red header', [.35, .085, .18], [0, 2.909, .17], M.lacquer);
box(pointer, 'Pointer gold top trim', [.38, .029, .20], [0, 2.960, .17], M.gold);

// Compact GLB writer. Hierarchy, PBR materials, transparent label textures,
// normals and UVs are preserved without relying on a browser/canvas exporter.
const gltf = {
  asset: { version: '2.0', generator: 'Crimson Roulette procedural Three.js GLB builder' },
  scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [],
  buffers: [{ byteLength: 0 }], bufferViews: [], accessors: [], images: [],
  textures: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
};
const chunks = [];
let binaryLength = 0;
const materialCache = new Map(), imageCache = new Map();
function pushBytes(buf, target) {
  const pad = (4 - (binaryLength % 4)) % 4;
  if (pad) { chunks.push(Buffer.alloc(pad)); binaryLength += pad; }
  const index = gltf.bufferViews.length;
  gltf.bufferViews.push({ buffer: 0, byteOffset: binaryLength, byteLength: buf.length, ...(target ? { target } : {}) });
  chunks.push(buf); binaryLength += buf.length;
  return index;
}
function accessor(array, componentType, type, target, bounds = false) {
  const buf = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  const view = pushBytes(buf, target);
  const numComponents = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
  const acc = { bufferView: view, componentType, count: array.length / numComponents, type };
  if (bounds) {
    acc.min = Array(numComponents).fill(Infinity); acc.max = Array(numComponents).fill(-Infinity);
    for (let i = 0; i < array.length; i += numComponents) {
      for (let j = 0; j < numComponents; j++) {
        acc.min[j] = Math.min(acc.min[j], array[i + j]);
        acc.max[j] = Math.max(acc.max[j], array[i + j]);
      }
    }
  }
  return gltf.accessors.push(acc) - 1;
}
function textureIndex(name) {
  if (imageCache.has(name)) return imageCache.get(name);
  const bytes = fs.readFileSync(path.join(textureDir, `${name}.png`));
  const view = pushBytes(bytes);
  const imgIndex = gltf.images.push({ bufferView: view, mimeType: 'image/png', name }) - 1;
  const texIndex = gltf.textures.push({ sampler: 0, source: imgIndex, name }) - 1;
  imageCache.set(name, texIndex);
  return texIndex;
}
function materialIndex(m) {
  if (materialCache.has(m)) return materialCache.get(m);
  const color = m.color;
  const def = {
    name: m.name,
    pbrMetallicRoughness: {
      baseColorFactor: [color.r, color.g, color.b, 1],
      metallicFactor: m.metalness ?? 0,
      roughnessFactor: m.roughness ?? .5,
    },
    doubleSided: true,
  };
  if (m.userData.texture) {
    def.pbrMetallicRoughness.baseColorTexture = { index: textureIndex(m.userData.texture) };
    def.alphaMode = 'BLEND';
  }
  const index = gltf.materials.push(def) - 1;
  materialCache.set(m, index);
  return index;
}
function meshIndex(mesh) {
  const geometry = mesh.geometry;
  const p = geometry.getAttribute('position');
  let n = geometry.getAttribute('normal');
  if (!n) { geometry.computeVertexNormals(); n = geometry.getAttribute('normal'); }
  const positions = new Float32Array(p.array);
  const normals = new Float32Array(n.array);
  const attributes = {
    POSITION: accessor(positions, 5126, 'VEC3', 34962, true),
    NORMAL: accessor(normals, 5126, 'VEC3', 34962),
  };
  const uv = geometry.getAttribute('uv');
  if (uv) {
    const out = new Float32Array(uv.array.length);
    for (let i = 0; i < uv.array.length; i += 2) { out[i] = uv.array[i]; out[i + 1] = 1 - uv.array[i + 1]; }
    attributes.TEXCOORD_0 = accessor(out, 5126, 'VEC2', 34962);
  }
  const indices = geometry.index ? new Uint32Array(geometry.index.array) : Uint32Array.from({ length: p.count }, (_, i) => i);
  const primitive = { attributes, indices: accessor(indices, 5125, 'SCALAR', 34963), material: materialIndex(mesh.material) };
  return gltf.meshes.push({ name: mesh.name, primitives: [primitive] }) - 1;
}
function traverse(obj) {
  const node = { name: obj.name || 'Group' };
  if (obj.position.lengthSq() > 1e-12) node.translation = obj.position.toArray();
  if (Math.abs(obj.quaternion.x) + Math.abs(obj.quaternion.y) + Math.abs(obj.quaternion.z) > 1e-12) node.rotation = obj.quaternion.toArray();
  if (obj.scale.distanceTo(new THREE.Vector3(1, 1, 1)) > 1e-12) node.scale = obj.scale.toArray();
  if (obj.isMesh) node.mesh = meshIndex(obj);
  const index = gltf.nodes.push(node) - 1;
  if (obj.children.length) node.children = obj.children.map(traverse);
  return index;
}
gltf.scenes[0].nodes.push(traverse(root));
gltf.buffers[0].byteLength = binaryLength;
const jsonBytes = Buffer.from(JSON.stringify(gltf), 'utf8');
const jsonPad = (4 - jsonBytes.length % 4) % 4;
const binBytes = Buffer.concat(chunks);
const binPad = (4 - binBytes.length % 4) % 4;
const header = Buffer.alloc(12); header.write('glTF', 0); header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBytes.length + jsonPad + 8 + binBytes.length + binPad, 8);
const jsonHeader = Buffer.alloc(8); jsonHeader.writeUInt32LE(jsonBytes.length + jsonPad, 0); jsonHeader.write('JSON', 4);
const binHeader = Buffer.alloc(8); binHeader.writeUInt32LE(binBytes.length + binPad, 0); binHeader.write('BIN\0', 4);
fs.writeFileSync(output, Buffer.concat([header, jsonHeader, jsonBytes, Buffer.alloc(jsonPad, 0x20), binHeader, binBytes, Buffer.alloc(binPad)]));
console.log(JSON.stringify({ output, nodes: gltf.nodes.length, meshes: gltf.meshes.length, materials: gltf.materials.length, textures: gltf.textures.length, bytes: fs.statSync(output).size }, null, 2));
