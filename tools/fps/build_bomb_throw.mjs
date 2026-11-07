import { readFile, writeFile } from 'node:fs/promises';
import { parseGlb } from './verify_blueprint_assets.mjs';

export const poses = [
 [0, [0, 0, 0], [0, 0]],
 [.10, [.03, .04, .05], [-.12, -.08]],
 [.20, [.09, .13, .16], [-.40, -.18]],
 [.28, [.10, .16, .20], [-.50, -.22]],
 [.34, [.07, .12, .10], [-.28, -.13]],
 [.40, [-.06, .07, -.25], [.38, .10]],
 [.49, [-.10, -.04, -.31], [.55, .16]],
 [.62, [.03, -.22, .02], [.18, -.08]],
 [.72, [.16, -.36, .18], [-.12, -.18]],
 [.82, [.12, -.18, .12], [-.20, -.14]],
 [.92, [.025, -.035, .02], [-.04, -.03]],
 [1, [0, 0, 0], [0, 0]],
];
const source = 'frontend/public/fps-assets/dongle-lob_bomb-design-v1.glb';
const output = 'frontend/public/fps-assets/dongle-lob_bomb-v4.glb';
export function buildBomb(bytes) {
 const {json, bin} = parseGlb(bytes);
 const clip = json.animations.find(a => a.name === 'Throw');
 if (!clip || clip.channels.length !== 2 || clip.channels.some(c => json.nodes[c.target.node].name !== 'action_pivot')) throw Error('unexpected Throw structure');
 const chunks = [bin]; let offset = bin.length;
 function accessor(values, type, min, max) {
  const data = Buffer.alloc(values.length * 4); values.forEach((v, i) => data.writeFloatLE(v, i * 4));
  const view = json.bufferViews.push({buffer: 0, byteOffset: offset, byteLength: data.length}) - 1;
  chunks.push(data); offset += data.length;
  return json.accessors.push({bufferView: view, componentType: 5126, count: poses.length, type, ...(min ? {min, max} : {})}) - 1;
 }
 const time = accessor(poses.map(p => p[0]), 'SCALAR', [0], [1]);
 const translation = accessor(poses.flatMap(p => p[1]), 'VEC3');
 const rotation = accessor(poses.flatMap(([, , [x,z]]) => [Math.sin(x/2)*Math.cos(z/2), -Math.sin(x/2)*Math.sin(z/2), Math.cos(x/2)*Math.sin(z/2), Math.cos(x/2)*Math.cos(z/2)]), 'VEC4');
 for (const channel of clip.channels) {
  const sampler = clip.samplers[channel.sampler]; sampler.input = time;
  sampler.output = channel.target.path === 'translation' ? translation : rotation;
  sampler.interpolation = 'LINEAR';
 }
 json.buffers[0].byteLength = offset;
 let jsonBytes = Buffer.from(JSON.stringify(json)); jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc((4-jsonBytes.length%4)%4, 0x20)]);
 const body = Buffer.concat(chunks); const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67,0); header.writeUInt32LE(2,4); header.writeUInt32LE(12+8+jsonBytes.length+8+body.length,8);
 const jh=Buffer.alloc(8), bh=Buffer.alloc(8); jh.writeUInt32LE(jsonBytes.length,0); jh.writeUInt32LE(0x4e4f534a,4); bh.writeUInt32LE(body.length,0); bh.writeUInt32LE(0x004e4942,4);
 return Buffer.concat([header,jh,jsonBytes,bh,body]);
}
if (process.argv[1]?.replaceAll('\\','/').endsWith('/build_bomb_throw.mjs')) await writeFile(output, buildBomb(await readFile(source)));
