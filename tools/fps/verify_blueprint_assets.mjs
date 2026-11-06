import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const sha256 = data => createHash('sha256').update(data).digest('hex');
export function parseGlb(bytes) {
  if (bytes.length < 12 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) throw Error('invalid GLB header');
  let offset = 12, json, bin;
  while (offset < bytes.length) {
    const length = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4);
    const chunk = bytes.subarray(offset + 8, offset + 8 + length);
    if (chunk.length !== length) throw Error('truncated GLB chunk');
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8').trim());
    if (type === 0x004e4942) bin = chunk;
    offset += length + 8;
  }
  if (!json || !bin || offset !== bytes.length) throw Error('missing or malformed GLB chunks');
  return { json, bin };
}
const components = { SCALAR:1, VEC2:2, VEC3:3, VEC4:4, MAT2:4, MAT3:9, MAT4:16 };
const sizes = { 5120:1, 5121:1, 5122:2, 5123:2, 5125:4, 5126:4 };
export function accessorBytes(glb, index) {
  const a = glb.json.accessors?.[index], view = glb.json.bufferViews?.[a?.bufferView];
  if (!a || !view || a.sparse || view.buffer !== 0) throw Error(`unsupported accessor ${index}`);
  const width = components[a.type] * sizes[a.componentType], stride = view.byteStride ?? width;
  if (!width || stride < width) throw Error(`invalid accessor ${index}`);
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), end = start + Math.max(0, a.count - 1) * stride + width;
  if (end > (view.byteOffset ?? 0) + view.byteLength || end > glb.bin.length) throw Error(`accessor ${index} out of bounds`);
  const out = Buffer.alloc(a.count * width);
  for (let i = 0; i < a.count; i++) glb.bin.copy(out, i * width, start + i * stride, start + i * stride + width);
  return out;
}
export function frozenGlb(glb) {
  const j = glb.json;
  return { nodes: (j.nodes ?? []).map((node, index) => ({ index, ...node })), animations: (j.animations ?? []).map(animation => ({ animation, accessors: animation.samplers.flatMap(s => [s.input, s.output]).map(index => ({ index, definition: j.accessors[index], sha256: sha256(accessorBytes(glb, index)) })) })) };
}
export function compareGlbs(original, candidate) {
  const a = frozenGlb(original), b = frozenGlb(candidate), errors = [];
  if (JSON.stringify(original.json.scene) !== JSON.stringify(candidate.json.scene) || JSON.stringify(original.json.scenes) !== JSON.stringify(candidate.json.scenes)) errors.push('original scene roots or default scene changed');
  const parents = nodes => {
    const result = nodes.map(() => []);
    for (const node of nodes) for (const child of node.children ?? []) if (result[child]) result[child].push(node.index);
    return result;
  };
  const originalParents = parents(a.nodes), candidateParents = parents(b.nodes);
  if (b.nodes.length < a.nodes.length) errors.push('original nodes removed');
  for (const old of a.nodes) {
    const fresh = b.nodes[old.index];
    if (!fresh) continue;
    const { mesh: om, children: oc = [], ...oldRest } = old;
    const { mesh: nm, children: nc = [], ...newRest } = fresh;
    if (JSON.stringify(oldRest) !== JSON.stringify(newRest)) errors.push(`node ${old.index} metadata changed`);
    if (oc.some((child, i) => nc[i] !== child)) errors.push(`node ${old.index} original children changed`);
    if (JSON.stringify(originalParents[old.index]) !== JSON.stringify(candidateParents[old.index])) errors.push(`node ${old.index} parents changed`);
  }
  if (JSON.stringify(a.animations) !== JSON.stringify(b.animations)) errors.push('animation channels, samplers, accessors or bytes changed');
  const j = candidate.json;
  for (const [i, n] of (j.nodes ?? []).entries()) {
    if (n.mesh !== undefined && (!Number.isInteger(n.mesh) || !j.meshes?.[n.mesh])) errors.push(`node ${i} mesh index invalid`);
    for (const child of n.children ?? []) if (!Number.isInteger(child) || !j.nodes?.[child]) errors.push(`node ${i} child index invalid`);
  }
  for (const [i, mesh] of (j.meshes ?? []).entries()) for (const primitive of mesh.primitives ?? []) {
    if (primitive.material !== undefined && !j.materials?.[primitive.material]) errors.push(`mesh ${i} material index invalid`);
    for (const index of [...Object.values(primitive.attributes ?? {}), ...(primitive.indices === undefined ? [] : [primitive.indices])]) {
      try { accessorBytes(candidate, index); } catch { errors.push(`mesh ${i} accessor ${index} invalid`); }
    }
  }
  return errors;
}
async function main() {
  const args = process.argv.slice(2), index = args.indexOf('--ids');
  if (index < 0 || !args[index + 1]) throw Error('usage: node tools/fps/verify_blueprint_assets.mjs --ids all|rifle,bow');
  const inventory = JSON.parse(await readFile('assets/fps/blueprint-inventory.json', 'utf8'));
  const sourceErrors = [];
  for (const [path, expected] of Object.entries(inventory.sourceGuard ?? {})) {
    try {
      let contents = await readFile(path, 'utf8');
      if (path.endsWith('/weapons.js')) contents = contents.replace(/assetUrl:\s*'[^']*'/g, "assetUrl: '<URL>'");
      if (sha256(contents) !== expected) sourceErrors.push(`source changed: ${path}`);
    } catch { sourceErrors.push(`source missing: ${path}`); }
  }
  const ids = args[index + 1] === 'all' ? inventory.records.map(r => r.id) : args[index + 1].split(',');
  const results = [];
  for (const id of ids) {
    const record = inventory.records.find(r => r.id === id), errors = [...sourceErrors], unknown = [];
    if (!record) { results.push({ id, status:'fail', errors:['unknown ID'], unknown }); continue; }
    try {
      const oldBytes = await readFile(record.path);
      if (sha256(oldBytes) !== record.sha256) errors.push('original GLB hash changed');
      const newPath = `frontend/public/fps-assets/dongle-${id}-design-v1.glb`;
      let candidate;
      try { candidate = await readFile(newPath); } catch { unknown.push(`missing ${newPath}`); }
      if (candidate) errors.push(...compareGlbs(parseGlb(oldBytes), parseGlb(candidate)));
      const blend = `assets/fps/dongle-${id}-design-v1.blend`, reference = `assets/fps/blueprints/${id}.png`, manifestPath = `assets/fps/dongle-${id}-design-v1.json`;
      for (const path of [blend, reference, manifestPath]) {
        try { await readFile(path); } catch { unknown.push(`missing ${path}`); }
      }
      if (!unknown.includes(`missing ${manifestPath}`)) {
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        for (const [key, expected] of Object.entries({ id, sourceGlb:record.path, reference, blend, glb:newPath })) {
          if (manifest[key] !== expected) errors.push(`manifest ${key} mismatch`);
        }
        if (!unknown.includes(`missing ${reference}`) && manifest.referenceSha !== sha256(await readFile(reference))) errors.push('manifest referenceSha mismatch');
        if (!manifest.partrecipes || !Object.keys(manifest.partrecipes).length) errors.push('manifest partrecipes missing');
      }
    } catch (e) { errors.push(e.message); }
    results.push({ id, status: errors.length ? 'fail' : unknown.length ? 'unknown' : 'pass', errors, unknown });
  }
  console.log(JSON.stringify({ schema:1, scope:'mechanical preservation and required files only; visual and runtime review required', results }, null, 2));
  if (results.some(r => r.status !== 'pass')) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exitCode = 1; });
