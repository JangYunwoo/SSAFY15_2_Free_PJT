// ============================================================
//  오픈소스 GT4 · GT3 모델 → 레이싱 리그 골드 · 플래티넘 차체 GLB (1025 #5)
//    node scripts/build-racing-gt.mjs              (전부)
//    node scripts/build-racing-gt.mjs gt3-corsa    (하나만)
//  원본: assets/vehicles/sources/racing-gt/<차>-src.glb (prep-racing-gt.mjs 가 만든 것 · 출처는 public/racing/CREDITS.md)
//  build-real-car.mjs(섬 차)와 같은 방식, 다른 점:
//   1. 레이싱 차 좌표 (m, 앞 -z, 오른쪽 +x, 위 +y, 바닥 y=0 = 타이어 아래, 원점 = 앞뒤 바퀴 가운데)
//   2. 크기는 바퀴에 맞춘다: 앞뒤 축 거리 = 휠베이스, 바퀴 가운데 x = 물리 바퀴 x, 타이어 반지름 = 물리 반지름
//      → 레이싱 바퀴 · 타이어 · 조향(PrimitiveCarVisual)을 그대로 쓰고 휠하우스가 바퀴에 맞는다
//   3. LOD 둘: <자리> (가까이) · <자리>_far (멀리). 'light' 자리는 앞쪽 = light-head · 뒤쪽 = light-tail · 가운데 = trim
//   4. 바퀴 자리 · 반지름 · 삼각형 수는 장면 extras.seoulislandRacingGt 에
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb } from './real-car-glb.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'assets/vehicles/sources/racing-gt');
const OUT = path.join(ROOT, 'frontend/public/racing/models/gt');

// 물리 치수 (src/racing/vehicle/catalog/specs.ts GT4_DIMS · GT3_DIMS, build.ts 의 gt4 · gt3 wheelRadius)
//  바퀴 가운데 x = 폭 / 2 - 0.15 (build.ts buildPhysics)
const GT4 = { width: 1.9, wheelbase: 2.55, wheelRadius: 0.34 };
const GT3 = { width: 2.04, wheelbase: 2.65, wheelRadius: 0.35 };
const SKETCHFAB = 'sketchfab.com/3d-models/';
const MODELS = {
  'gt4-strada': { dims: GT4, source: 'ddiaz-design "2018 BMW M4 F82 GT4" (CC-BY 4.0) · ' + SKETCHFAB + '2018-bmw-m4-f82-gt4-950f5b87902643a3b6127b639c4ef937' },
  'gt4-media': { dims: GT4, front: '+z', source: 'kaleemullah550 "2022 Lotus Emira GT4" (CC-BY 4.0) · ' + SKETCHFAB + '2022-lotus-emira-gt4-440775785e97483ebe7f34ceb9d63794' },
  'gt4-gran': { dims: GT4, front: '-z', source: 'supercarmodels "2017 Mercedes-AMG GT4 (C190)" (CC-BY 4.0) · ' + SKETCHFAB + '2017-mercedes-amg-gt4-c190-9ba52d25081548faa649c2769e507eb5' },
  'gt3-corsa': { dims: GT3, source: 'ddiaz-design "2018 Ferrari 488 GT3" (CC-BY 4.0) · ' + SKETCHFAB + '2018-ferrari-488-gt3-bb14ee3833564f349a317d704a506cd3' },
  'gt3-centro': { dims: GT3, source: 'ddiaz-design "2015 McLaren 650S GT3" (CC-BY 4.0) · ' + SKETCHFAB + '2015-mclaren-650s-gt3-c6d6a85596404133ab8eb2201d1b9bb4' },
  'gt3-boxer': { dims: GT3, source: 'ddiaz-design "2015 Lamborghini Huracan GT3 Racecar" (CC-BY 4.0) · ' + SKETCHFAB + '2015-lamborghini-huracan-gt3-racecar-3e229d0e0f1a43bfa33748c485e56939' },
};

const ORDER = ['body', 'secondary', 'trim', 'glass', 'light-head', 'light-tail'];
/** 기본 단색 (선형). 게임에서는 차마다 자리 재질을 새로 입힌다. */
const COLORS = { body: [0.6, 0.6, 0.6], secondary: [0.05, 0.05, 0.05], trim: [0.02, 0.02, 0.02], glass: [0.01, 0.012, 0.015], 'light-head': [1, 0.95, 0.85], 'light-tail': [0.5, 0, 0] };
const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;

function boxOf(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) { min[i % 3] = Math.min(min[i % 3], positions[i]); max[i % 3] = Math.max(max[i % 3], positions[i]); }
  return { min, max };
}
const centre = (positions) => { const b = boxOf(positions); return b.min.map((v, c) => (v + b.max[c]) / 2); };

export function buildGt(name, cfg = MODELS[name]) {
  const { prims } = readGlb(fs.readFileSync(path.join(SRC, `${name}-src.glb`)));
  const by = (n) => prims.find((p) => p.node === n);
  const tyre = by('tyre');
  if (!tyre) throw new Error(`${name}: 타이어가 없어요`);

  // ---- 1. 방향: 긴 수평 축 = 앞뒤, 앞 = 전조등 쪽 (없으면 미등 반대쪽) ----
  //  front: 원본에서 앞이 보는 방향 ('+x' · '-x' · '+z' · '-z') — 등 자리가 나뉘지 않은 모델만
  const all = boxOf(prims.flatMap((p) => [...p.positions]));
  const lenAxis = cfg.front ? (cfg.front[1] === 'x' ? 0 : 2) : all.max[0] - all.min[0] > all.max[2] - all.min[2] ? 0 : 2;
  const mid = (all.min[lenAxis] + all.max[lenAxis]) / 2;
  const head = by('light-head'), tail = by('light-tail');
  const sign = cfg.front ? (cfg.front[0] === '-' ? -1 : 1) : head ? Math.sign(centre(head.positions)[lenAxis] - mid) : -Math.sign(centre(tail.positions)[lenAxis] - mid);
  // 원본 앞 방향 f, 오른쪽 = f × 위(y)
  const f = [0, 0, 0]; f[lenAxis] = sign;
  const r = [f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0];
  const orient = (x, y, z) => [x * r[0] + z * r[2], y, -(x * f[0] + z * f[2])];
  const nOrient = orient;

  // ---- 2. 바퀴 자리 → 배율 ----
  const quad = new Map();
  const tc = centre(tyre.positions), tcO = orient(tc[0], tc[1], tc[2]);
  for (let i = 0; i < tyre.positions.length; i += 3) {
    const v = orient(tyre.positions[i], tyre.positions[i + 1], tyre.positions[i + 2]);
    const key = `${Math.sign(v[0] - tcO[0])}${Math.sign(v[2] - tcO[2])}`;
    const q = quad.get(key) ?? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (let c = 0; c < 3; c++) { q.min[c] = Math.min(q.min[c], v[c]); q.max[c] = Math.max(q.max[c], v[c]); }
    quad.set(key, q);
  }
  if (quad.size !== 4) throw new Error(`${name}: 타이어가 네 자리로 안 나뉘어요 (${[...quad.keys()]})`);
  const qs = [...quad.values()], mz = (q) => (q.min[2] + q.max[2]) / 2, mx = (q) => (q.min[0] + q.max[0]) / 2;
  const front = qs.filter((q) => mz(q) < tcO[2]), back = qs.filter((q) => mz(q) > tcO[2]);
  const avg = (list, fn) => list.reduce((s, q) => s + fn(q), 0) / list.length;
  const frontZ = avg(front, mz), rearZ = avg(back, mz), cx = avg(qs, mx);
  const halfTrack = avg(qs, (q) => Math.abs(mx(q) - cx));
  const radius = avg(qs, (q) => (q.max[1] - q.min[1]) / 2);
  const ground = Math.min(...qs.map((q) => q.min[1]));
  const { width, wheelbase, wheelRadius } = cfg.dims;
  const S = [(width / 2 - 0.15) / halfTrack, wheelRadius / radius, wheelbase / (rearZ - frontZ)];
  const cz = (frontZ + rearZ) / 2;
  const place = (x, y, z) => { const o = orient(x, y, z); return [(o[0] - cx) * S[0], (o[1] - ground) * S[1], (o[2] - cz) * S[2]]; };

  // ---- 3. 자리별 메시 (가까이 · 멀리) ----
  let zMin = Infinity, zMax = -Infinity;
  for (const p of prims) if (p.node !== 'tyre') for (let i = 0; i < p.positions.length; i += 3) {
    const z = place(p.positions[i], p.positions[i + 1], p.positions[i + 2])[2];
    zMin = Math.min(zMin, z); zMax = Math.max(zMax, z);
  }
  const zFront = zMin + (zMax - zMin) * 0.35, zRear = zMax - (zMax - zMin) * 0.35;
  const meshes = [], materials = ORDER.map((n) => ({ name: n, color: COLORS[n] }));
  const tris = { near: 0, far: 0 };
  for (const far of [false, true]) {
    const slots = new Map();
    const slot = (n) => { if (!slots.has(n)) slots.set(n, { positions: [], normals: [], indices: [], remap: new Map() }); return slots.get(n); };
    for (const p of prims) {
      if (p.node === 'tyre' || p.node.endsWith('_far') !== far) continue;
      const base = p.node.replace(/_far$/, '');
      for (let t = 0; t < p.indices.length; t += 3) {
        const tri = [p.indices[t], p.indices[t + 1], p.indices[t + 2]];
        let n = base;
        if (base === 'light') {
          // 앞 35 % = 전조등 · 뒤 35 % = 미등 · 가운데(거울 · 옆 깜빡이)는 몰딩
          const z = tri.reduce((s, i) => s + place(p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2])[2], 0) / 3;
          n = z < zFront ? 'light-head' : z > zRear ? 'light-tail' : 'trim';
        }
        const s = slot(n);
        for (const i of tri) {
          let j = s.remap.get(i);
          if (j === undefined) {
            j = s.positions.length / 3; s.remap.set(i, j);
            s.positions.push(...place(p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]).map(r4));
            const o = nOrient(p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]);
            const nx = o[0] / S[0], ny = o[1] / S[1], nz = o[2] / S[2], nl = Math.hypot(nx, ny, nz) || 1;
            s.normals.push(nx / nl, ny / nl, nz / nl);
          }
          s.indices.push(j);
        }
      }
    }
    for (const n of ORDER) {
      const s = slots.get(n);
      if (!s) continue;
      if (s.positions.length / 3 > 65535) throw new Error(`${name}: ${n} 정점이 너무 많아요`);
      meshes.push({ name: far ? `${n}_far` : n, material: ORDER.indexOf(n), positions: new Float32Array(s.positions), normals: new Float32Array(s.normals), indices: new Uint16Array(s.indices) });
      tris[far ? 'far' : 'near'] += s.indices.length / 3;
    }
  }
  if (!meshes.some((m) => m.name === 'body') || !meshes.some((m) => m.name === 'body_far')) throw new Error(`${name}: 차체색 자리(body)가 없어요`);

  // ---- 4. 쓰기 ----
  const box = boxOf(meshes.filter((m) => !m.name.endsWith('_far')).flatMap((m) => [...m.positions]));
  const extras = {
    seoulislandRacingGt: {
      source: cfg.source,
      wheelRadius: r3(radius * S[1]),
      wheelX: r3(halfTrack * S[0]),
      wheelZ: [r3((frontZ - cz) * S[2]), r3((rearZ - cz) * S[2])],
      look: { length: r3(box.max[2] - box.min[2]), width: r3(box.max[0] - box.min[0]), height: r3(box.max[1]) },
      // 원본 비율에서 늘린 정도 (x · y 배율 / z 배율): 1 에 가까울수록 원래 모양
      stretch: [r3(S[0] / S[2]), r3(S[1] / S[2])],
      tris,
    },
  };
  const glb = writeGlb({ meshes, materials, extras });
  fs.mkdirSync(OUT, { recursive: true });
  const out = path.join(OUT, `${name}.glb`);
  fs.writeFileSync(out, glb);
  console.log(`${path.relative(ROOT, out)}: ${glb.length} bytes · 가까이 ${tris.near} · 멀리 ${tris.far} 삼각형 · ${JSON.stringify(extras.seoulislandRacingGt.look)} · 늘림 ${extras.seoulislandRacingGt.stretch}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const only = process.argv[2];
  for (const name of Object.keys(MODELS)) if (!only || only === name) buildGt(name);
}
