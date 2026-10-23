// ============================================================
//  레이싱 F1 차(frontend/public/racing/models/f1-2026.glb · meshopt · 양자화 · LOD 둘) → build-real-car.mjs 가 읽는 원본 (f1-src.glb)
//    프로젝트 의존성이 아니라서 gltf-transform 이 있는 폴더(F1 레포 등)로 복사해 돌린다:
//      npm i @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer
//      node prep-f1.mjs ../../../../frontend/public/racing/models/f1-2026.glb f1-src.glb
//  하는 일:
//   1. 먼 거리용 LOD1 은 버리고 LOD0 만 남김
//   2. 양자화 · meshopt 를 풀고 노드 회전 · 이동을 정점에 굽는다 (평평한 장면 · build 의 readGlb 가 읽을 수 있게)
//   3. 삼각형을 줄임(meshopt simplify · 섬에서 여러 대가 달림) · 법선은 꺾인 곳을 나눠 다시 계산 (prep-ferrari 와 같은 방법)
//   재질 이름(paint · accent · carbon · tyre · rim)은 그대로 — build 가 자리로 나눈다
// ============================================================
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { clearNodeTransform, dequantize, flatten, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const [src, out] = process.argv.slice(2);
const RATIO = 0.12; // 몸체 약 10만 → 1만 남짓 삼각형 (italia 와 비슷한 크기)
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(src);
const root = doc.getRoot();

// LOD1 (와 그 아래) 메시를 버림
const drop = (node) => { node.getMesh()?.dispose(); node.setMesh(null); node.listChildren().forEach(drop); };
for (const node of root.listNodes()) if (/_LOD[1-9]$/.test(node.getName())) drop(node);
await doc.transform(dequantize(), flatten());
for (const node of root.listNodes()) clearNodeTransform(node);
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const a of ['NORMAL', 'TEXCOORD_0', 'TEXCOORD_1']) p.setAttribute(a, null);
await MeshoptSimplifier.ready;
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: RATIO, error: 0.004, lockBorder: false }), prune());  // dedup 은 안 씀: 값이 같은 재질(paint · accent · carbon)을 하나로 합쳐 버린다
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
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) console.log(m.getName(), p.getMaterial()?.getName(), (p.getIndices()?.getCount() ?? 0) / 3);
for (const ext of root.listExtensionsUsed()) ext.dispose();
await io.write(out, doc);
console.log(`${out}: ${root.listMeshes().length} meshes`);
