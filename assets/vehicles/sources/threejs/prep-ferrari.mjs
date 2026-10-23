// ============================================================
//  three.js 예제 페라리(ferrari.glb · Draco · 회전 노드) → build-real-car.mjs 가 읽는 원본 (italia-src.glb)
//    프로젝트 의존성이 아니라서 따로 받은 폴더에서 돌린다:
//      npm i @gltf-transform/core@4.1.1 @gltf-transform/functions@4.1.1 @gltf-transform/extensions@4.1.1 meshoptimizer@0.22.0 draco3dgltf@1.5.7
//      curl -LO https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb
//      node prep-ferrari.mjs ferrari.glb italia-src.glb
//  하는 일:
//   1. 실내 · 핸들 · 엠블럼(yellow_trim · centre)은 버림 (밖에서 안 보이고 삼각형만 많음 · 상표)
//   2. 바퀴는 타이어만 남김 (build 가 바퀴 자리 · 반지름만 읽고 버린다) · 노드 이름 Wheel_*
//   3. 노드 회전 · 이동을 정점에 굽고(평평한 장면) · 삼각형을 줄임 (meshopt simplify) · 법선은 꺾인 곳을 나눠 다시 계산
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
// 법선 · UV 를 버려야 이음매 정점이 붙어(weld) simplify 가 줄일 수 있다 (법선이 있으면 거의 안 줄어듦)
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const a of ['NORMAL', 'TEXCOORD_0', 'TEXCOORD_1']) p.setAttribute(a, null);
await MeshoptSimplifier.ready;
await doc.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.1, error: 0.004, lockBorder: false }),
  dedup(),
  prune(),
);
// 법선 다시 계산 · 꺾인 곳은 나눔(crease 60°): 정점 하나를 쓰는 면들 중 이 면과 60° 안쪽인 면의 법선만 더한다.
//  weld 가 얇은 판의 앞뒤 정점을 한 점으로 합쳐도 앞판 · 뒤판 법선이 서로 지우지 않는다 (그냥 평균 내면 툰 그림자가 얼룩덜룩)
const CREASE = Math.cos(Math.PI / 3);
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
  const pos = p.getAttribute('POSITION').getArray(), idx = p.getIndices().getArray(), nt = idx.length / 3;
  const fn = new Float32Array(nt * 3), users = new Map();
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3];
    const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    fn.set([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], t * 3); // 길이 = 넓이 × 2 (넓이 가중)
    for (let k = 0; k < 3; k++) { const i = idx[t * 3 + k]; if (!users.has(i)) users.set(i, []); users.get(i).push(t); }
  }
  const unit = (t) => { const x = fn[t * 3], y = fn[t * 3 + 1], z = fn[t * 3 + 2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const outPos = [], outNor = [], outIdx = [], seen = new Map();
  for (let t = 0; t < nt; t++) {
    const me = unit(t);
    for (let k = 0; k < 3; k++) {
      const i = idx[t * 3 + k], n = [0, 0, 0], group = [];
      for (const o of users.get(i)) { const on = unit(o); if (on[0] * me[0] + on[1] * me[1] + on[2] * me[2] >= CREASE) { group.push(o); for (let j = 0; j < 3; j++) n[j] += fn[o * 3 + j]; } }
      const l = Math.hypot(...n) || 1, nn = n.map((c) => c / l);
      const key = i + ':' + group.sort((x, y) => x - y).join(',');
      let j = seen.get(key);
      if (j === undefined) { j = outPos.length / 3; seen.set(key, j); outPos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); outNor.push(...nn); }
      outIdx.push(j);
    }
  }
  const buf = root.listBuffers()[0];
  p.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outPos)).setBuffer(buf));
  p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outNor)).setBuffer(buf));
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(outIdx)).setBuffer(buf));
}
await doc.transform(prune());
for (const node of root.listNodes()) {
  const m = node.getMesh();
  if (m && !node.getName().startsWith('Wheel_')) for (const p of m.listPrimitives()) console.log(node.getName(), p.getMaterial()?.getName(), (p.getIndices()?.getCount() ?? 0) / 3);
}
await io.write(out, doc);
