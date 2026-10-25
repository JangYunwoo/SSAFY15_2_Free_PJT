// ============================================================
//  Sketchfab GT4 · GT3 모델(1025 #5) → frontend/scripts/build-racing-gt.mjs 가 읽는 원본 (<차>-src.glb)
//    프로젝트 의존성이 아니라서 gltf-transform 이 있는 폴더로 복사해 돌린다:
//      npm i @gltf-transform/core@4 @gltf-transform/extensions@4 meshoptimizer
//      (Sketchfab API 로 받은 GLB · 출처는 frontend/public/racing/CREDITS.md)
//      node prep-racing-gt.mjs <받은.glb> <차> <차>-src.glb       차 = gt4-strada · gt4-media · gt4-gran · gt3-corsa · gt3-centro · gt3-boxer
//  하는 일:
//   1. 노드 이동 · 회전 · 배율을 정점에 굽는다 (평평한 장면 · build 의 readGlb 가 읽을 수 있게)
//   2. 조각마다 (노드 이름 | 재질 이름) 을 아래 RULES 로 칠할 자리에 넣는다:
//        body(차체색) · secondary(보조색) · trim(검은 몰딩 · 카본) · glass · light-head · light-tail · light(앞뒤는 위치로)
//        tyre(바퀴 자리 · 반지름만 재고 build 가 버림) · drop
//      버리는 것: 실내 · 핸들 · 로고 · 엠블럼(badges · decals) · 휠 · 디스크 · 캘리퍼 · 서스펜션 · 보닛 카메라용 중복 차체
//      텍스처 · UV 는 모두 버림 (번호 · 스폰서 · 로고가 텍스처에 있다) — 자리별 단색만 쓴다
//   3. 자리마다 하나로 합쳐 정점을 붙이고(weld) 삼각형을 줄임 (meshopt simplify):
//        가까이(LOD0) 차체 합 ≤ NEAR · 멀리(LOD1, 노드 이름 <자리>_far) ≤ FAR
//   4. 법선은 꺾인 곳(60°)을 나눠 다시 계산 (prep-f1 과 같은 방법)
// ============================================================
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';

const NEAR = 13500;
const FAR = 3600;

// ddiaz-design 모델(LOD_A_* 노드 이름)은 같은 규칙
const DDIAZ = [
  [/_int:|LOD_A_INT_|INTERIOR|_mm_badges_|BADGES|BONNETCAM|BRAKE_CALIPER|LOD_A_ROTOR|LOD_A_WHEEL|LOD_A_BRAKES_|SHIFT_LIT/, 'drop'],
  [/LOD_A_TYRE/, 'tyre'],
  [/HEADLIGHT_LENS/, 'light-head'],
  [/TAILLIGHT_LENS|RED_GLASS/, 'light-tail'],
  [/_mm_lights_(MISC|CARBON)/, 'trim'],
  [/_mm_lights_/, 'light'],
  [/MIRROR_GLASS/, 'trim'],
  [/_mm_windows_/, 'glass'],
  [/LOD_A_EXHAUST/, 'trim'],
  [/LOD_A_MIRROR_(LEFT|RIGHT)_mm_ext_|_mm_ext_spo_/, 'secondary'],
  [/_mm_ext_CARBON/, 'trim'],
  [/_mm_ext_/, 'body'],
  [/_mm_(misc|chassis|cab|ext)_/, 'trim'],
];

const MODELS = {
  // 2018 BMW M4 F82 GT4 · ddiaz-design
  // 그릴 살 · 안쪽 등 틀은 'lights' 조각에 있어서 몰딩으로
  'gt4-strada': { rules: [[/LOD_A_(CHASSIS|FRONTBUMPER|BODY)_mm_lights_/, 'trim'], ...DDIAZ] },
  // 2017 Mercedes-AMG GT4 (C190) · supercarmodels — 재질 이름만 있다
  'gt4-gran': {
    // 그릴 가운데 엠블럼(별)은 크롬(L1Mtl) 조각 안에 붙어 있어서 자리(상자, 원본 상자에 대한 0..1)로 버린다
    dropBoxes: [[/L1Mtl|Misc1|Black1|Mainbody1/, [0.44, 0.2, 0], [0.56, 0.75, 0.06]]],
    rules: [
      [/Rim1|Rotor1|Caliper1|Upperarm|Cupper|Springtop|Hub1|Screen1|Tex1|Mainbody2|Cab1/, 'drop'],
      [/Tyre1/, 'tyre'],
      [/Paint1/, 'body'],
      [/Windows|Glass1/, 'glass'],
      [/Lights4/, 'trim'],
      [/Lights/, 'light'],
      [/L1Mtl|Mainbody1|Misc1|Chassis1|Black1/, 'trim'],
    ],
  },
  // 2022 Lotus Emira GT4 · kaleemullah550
  'gt4-media': {
    rules: [
      [/Rims1|Lugnuts|Rotors|Decals01|Fan/, 'drop'],
      [/Tires/, 'tyre'],
      [/CarPaint/, 'body'],
      [/GLASS/, 'glass'],
      [/LGT/, 'light'],
      [/CommonMetal|CARBON|Grid/, 'trim'],
    ],
  },
  // 2018 Ferrari 488 GT3 · 2015 McLaren 650S GT3 · 2015 Lamborghini Huracan GT3 · ddiaz-design
  'gt3-corsa': { rules: DDIAZ },
  'gt3-centro': { rules: DDIAZ },
  'gt3-boxer': { rules: DDIAZ },
};

const [src, key, out] = process.argv.slice(2);
const cfg = MODELS[key];
if (!cfg) throw new Error(`차 이름: ${Object.keys(MODELS).join(' · ')}`);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);

// ---- 1 · 2. 굽고 자리로 나누기 ----
const slots = new Map(); // 자리 → { positions: number[], indices: number[] }
const unmatched = new Map();
// 원본 전체 상자 (dropBoxes 의 0..1 좌표용)
const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
for (const node of doc.getRoot().listNodes()) {
  if (!node.getMesh()) continue;
  const m = node.getWorldMatrix(), v = [0, 0, 0];
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      const w = [0, 1, 2].map((c) => m[c] * v[0] + m[4 + c] * v[1] + m[8 + c] * v[2] + m[12 + c]);
      for (let c = 0; c < 3; c++) { bmin[c] = Math.min(bmin[c], w[c]); bmax[c] = Math.max(bmax[c], w[c]); }
    }
  }
}
const inBox = (p, [lo, hi]) => [0, 1, 2].every((c) => { const u = (p[c] - bmin[c]) / (bmax[c] - bmin[c]); return u >= lo[c] && u <= hi[c]; });
let boxDropped = 0;
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const label = `${node.getName()}|${prim.getMaterial()?.getName() ?? ''}`;
    const slot = cfg.rules.find(([re]) => re.test(label))?.[1];
    const pos = prim.getAttribute('POSITION');
    const count = pos.getCount();
    const idx = prim.getIndices()?.getArray() ?? Array.from({ length: count }, (_, i) => i);
    if (!slot) { unmatched.set(label, idx.length / 3); continue; }
    if (slot === 'drop') continue;
    if (!slots.has(slot)) slots.set(slot, { positions: [], indices: [] });
    const s = slots.get(slot), base = s.positions.length / 3, v = [0, 0, 0];
    for (let i = 0; i < count; i++) {
      pos.getElement(i, v);
      s.positions.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]);
    }
    // 배율이 음수(거울)인 노드는 감는 방향이 뒤집힌다
    const det = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
    const boxes = (cfg.dropBoxes ?? []).filter(([re]) => re.test(label)).map(([, lo, hi]) => [lo, hi]);
    for (let t = 0; t < idx.length; t += 3) {
      if (boxes.length) {
        const c = [0, 1, 2].map((k) => (s.positions[(base + idx[t]) * 3 + k] + s.positions[(base + idx[t + 1]) * 3 + k] + s.positions[(base + idx[t + 2]) * 3 + k]) / 3);
        if (boxes.some((b) => inBox(c, b))) { boxDropped++; continue; }
      }
      if (det < 0) s.indices.push(base + idx[t], base + idx[t + 2], base + idx[t + 1]);
      else s.indices.push(base + idx[t], base + idx[t + 1], base + idx[t + 2]);
    }
  }
}
if (unmatched.size) throw new Error(`자리가 없는 조각:\n${[...unmatched].map(([l, n]) => `  ${l} ${n}`).join('\n')}`);

// ---- 3. 붙이고 줄이기 ----
let extent = 0;
{
  const all = [...slots.values()].flatMap((s) => s.positions);
  for (let c = 0; c < 3; c++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = c; i < all.length; i += 3) { lo = Math.min(lo, all[i]); hi = Math.max(hi, all[i]); }
    extent = Math.max(extent, hi - lo);
  }
}
function weld({ positions, indices }) {
  const q = extent * 1e-5, map = new Map(), remap = [], out = [];
  for (let i = 0; i < positions.length / 3; i++) {
    const k = `${Math.round(positions[i * 3] / q)},${Math.round(positions[i * 3 + 1] / q)},${Math.round(positions[i * 3 + 2] / q)}`;
    let j = map.get(k);
    if (j === undefined) { j = out.length / 3; map.set(k, j); out.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]); }
    remap.push(j);
  }
  const idx = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = remap[indices[t]], b = remap[indices[t + 1]], c = remap[indices[t + 2]];
    if (a !== b && b !== c && a !== c) idx.push(a, b, c);
  }
  return { positions: Float32Array.from(out), indices: Uint32Array.from(idx) };
}
await MeshoptSimplifier.ready;
const welded = new Map([...slots].map(([k, s]) => [k, weld(s)]));
const bodyTris = [...welded].filter(([k]) => k !== 'tyre').reduce((n, [, s]) => n + s.indices.length / 3, 0);
function reduce(s, ratio) {
  const target = Math.max(3, Math.floor((s.indices.length / 3) * ratio) * 3);
  if (target >= s.indices.length) return s.indices;
  // error 는 크기에 대한 비율: 목표 수까지 줄이되 모양이 너무 무너지지 않게 (0.06 = 길이의 6 %)
  const [idx] = MeshoptSimplifier.simplify(s.indices, s.positions, 3, target, 0.06, []);
  return idx;
}
const lod = (budget) => {
  let ratio = Math.min(1, budget / bodyTris);
  for (let k = 0; k < 8; k++) {
    const res = new Map([...welded].filter(([n]) => n !== 'tyre').map(([n, s]) => [n, reduce(s, ratio)]));
    const total = [...res.values()].reduce((a, i) => a + i.length / 3, 0);
    if (total <= budget) return res;
    ratio *= (budget / total) * 0.97;
  }
  throw new Error(`${budget} 삼각형까지 못 줄였어요`);
};
const near = lod(NEAR), far = lod(FAR);

// ---- 4. 법선 (꺾인 곳은 나눔) · 쓰기 ----
const CREASE = Math.cos(Math.PI / 3);
function creaseNormals(pos, idx) {
  const nt = idx.length / 3, fn = new Float32Array(nt * 3), users = new Map();
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3];
    const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    fn.set([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], t * 3);
    for (let k = 0; k < 3; k++) { const i = idx[t * 3 + k]; if (!users.has(i)) users.set(i, []); users.get(i).push(t); }
  }
  const unit = (t) => { const x = fn[t * 3], y = fn[t * 3 + 1], z = fn[t * 3 + 2], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const outPos = [], outNor = [], outIdx = [], seen = new Map();
  for (let t = 0; t < nt; t++) {
    const me = unit(t);
    for (let k = 0; k < 3; k++) {
      const i = idx[t * 3 + k], n = [0, 0, 0], group = [];
      for (const o of users.get(i)) { const on = unit(o); if (on[0] * me[0] + on[1] * me[1] + on[2] * me[2] >= CREASE) { group.push(o); for (let j = 0; j < 3; j++) n[j] += fn[o * 3 + j]; } }
      const l = Math.hypot(...n) || 1;
      const key2 = i + ':' + group.sort((x, y) => x - y).join(',');
      let j = seen.get(key2);
      if (j === undefined) { j = outPos.length / 3; seen.set(key2, j); outPos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); outNor.push(n[0] / l, n[1] / l, n[2] / l); }
      outIdx.push(j);
    }
  }
  return { positions: Float32Array.from(outPos), normals: Float32Array.from(outNor), indices: Uint32Array.from(outIdx) };
}

const outDoc = new Document();
const buffer = outDoc.createBuffer();
const scene = outDoc.createScene('Vehicle');
const mats = new Map();
const material = (n) => { if (!mats.has(n)) mats.set(n, outDoc.createMaterial(n)); return mats.get(n); };
const add = (name, slot, pos, idx) => {
  const g = creaseNormals(pos, idx);
  const prim = outDoc.createPrimitive()
    .setAttribute('POSITION', outDoc.createAccessor().setType('VEC3').setArray(g.positions).setBuffer(buffer))
    .setAttribute('NORMAL', outDoc.createAccessor().setType('VEC3').setArray(g.normals).setBuffer(buffer))
    .setIndices(outDoc.createAccessor().setType('SCALAR').setArray(g.indices).setBuffer(buffer))
    .setMaterial(material(slot));
  scene.addChild(outDoc.createNode(name).setMesh(outDoc.createMesh(name).addPrimitive(prim)));
};
const log = [];
for (const [slot, idx] of near) { add(slot, slot, welded.get(slot).positions, idx); log.push(`${slot} ${idx.length / 3}/${far.get(slot).length / 3}`); }
for (const [slot, idx] of far) add(`${slot}_far`, slot, welded.get(slot).positions, idx);
if (!welded.has('tyre')) throw new Error('타이어가 없어요');
add('tyre', 'tyre', welded.get('tyre').positions, welded.get('tyre').indices);
await io.write(out, outDoc);
const sum = (m) => [...m.values()].reduce((a, i) => a + i.length / 3, 0);
console.log(`${out}: 원본 ${bodyTris}${boxDropped ? ` (상자로 버림 ${boxDropped})` : ''} → 가까이 ${sum(near)} · 멀리 ${sum(far)} 삼각형 (${log.join(' · ')})`);
