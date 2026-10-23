// ============================================================
//  three.js 예제 페라리(ferrari.glb · Draco · 회전 노드) → build-real-car.mjs 가 읽는 원본 (italia-src.glb)
//    프로젝트 의존성이 아니라서 따로 받은 폴더에서 돌린다:
//      npm i @gltf-transform/core@4.1.1 @gltf-transform/functions@4.1.1 @gltf-transform/extensions@4.1.1 meshoptimizer@0.22.0 draco3dgltf@1.5.7
//      curl -LO https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb
//      node prep-ferrari.mjs ferrari.glb italia-src.glb
//  하는 일:
//   1. 실내 · 핸들 · 엠블럼(yellow_trim · centre)은 버림 (밖에서 안 보이고 삼각형만 많음 · 상표)
//   2. 바퀴는 타이어만 남김 (build 가 바퀴 자리 · 반지름만 읽고 버린다) · 노드 이름 Wheel_*
//   3. 노드 회전 · 이동을 정점에 굽고(평평한 장면) · 삼각형을 줄임 (meshopt simplify)
// ============================================================
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { clearNodeTransform, flatten, prune, simplify, weld, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';

const [src, out] = process.argv.slice(2);
const DROP = new Set(['trim', 'leather', 'interior_light', 'interior_dark', 'carpet', 'yellow_trim', 'blue', 'brakes',
  'wheel', 'rim_rr', 'rim_rl', 'rim_fl', 'rim_fr', 'brake', 'centre', 'nuts']);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const doc = await io.read(src);
const root = doc.getRoot();
for (const ext of root.listExtensionsUsed()) ext.dispose();

for (const node of root.listNodes()) {
  const name = node.getName();
  if (name.startsWith('steering') || DROP.has(name)) { node.getMesh()?.dispose(); node.setMesh(null); }
  if (name === 'tire') node.setName(`Wheel_${node.getParentNode().getName()}`);
}
await doc.transform(flatten());
for (const node of root.listNodes()) clearNodeTransform(node);
// 법선 · UV 를 버려야 이음매 정점이 붙어(weld) 줄일 수 있다 · 법선은 다시 계산
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const a of ['NORMAL', 'TEXCOORD_0', 'TEXCOORD_1']) p.setAttribute(a, null);
await MeshoptSimplifier.ready;
await doc.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.08, error: 0.006, lockBorder: false }),
  dedup(),
  prune(),
);
// 부드러운 법선 (면 법선을 넓이만큼 더함 · gltf-transform normals() 는 각진 법선이라 쓰지 않음)
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
  const pos = p.getAttribute('POSITION').getArray(), idx = p.getIndices().getArray(), n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const k of [a, b, c]) for (let j = 0; j < 3; j++) n[k + j] += f[j];
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(n).setBuffer(root.listBuffers()[0]));
}
for (const node of root.listNodes()) {
  const m = node.getMesh();
  if (m && !node.getName().startsWith('Wheel_')) for (const p of m.listPrimitives()) console.log(node.getName(), p.getMaterial()?.getName(), (p.getIndices()?.getCount() ?? 0) / 3);
}
await io.write(out, doc);
