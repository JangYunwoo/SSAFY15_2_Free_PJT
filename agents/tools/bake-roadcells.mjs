#!/usr/bin/env node
// ============================================================
//  차도 칸 굽기 → agents/data/roadcells.json
//
//  걷기 지도(walkgrid.json)는 차도 · 산책로 · 광장 · 다리를 모두 "걸을 수 있음" 한 겹으로만 갖는다.
//  작업지시 1번 "에이전트가 차도에서 대기하거나 할 일 없이 오래 머물지 않게" 를 지키려면 어느 칸이 차도인지 알아야 해서
//  같은 칸 크기(NX × NZ)로 차도(T.ROAD) 칸만 비트로 따로 굽는다. 지도가 바뀌면 walkgrid 와 함께 다시 굽는다:
//    node agents/tools/bake-roadcells.mjs
// ============================================================
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONT = join(HERE, '..', '..', 'frontend', 'src');
const { SeoulMap, T, NX, NZ, HX, HZ } = await import(pathToFileURL(join(FRONT, 'game', 'seoulMap.js')).href);

const map = new SeoulMap();
const bits = Buffer.alloc(Math.ceil((NX * NZ) / 8));
let n = 0;
for (let i = 0; i < NX * NZ; i++) {
  if (map.tile[i] !== T.ROAD) continue;
  bits[i >> 3] |= 1 << (i & 7);
  n++;
}
const out = join(HERE, '..', 'data', 'roadcells.json');
writeFileSync(out, JSON.stringify({ note: '차도 칸 비트 (walkgrid 와 같은 칸 · bake-roadcells.mjs)', nx: NX, nz: NZ, hx: HX, hz: HZ, cells: n, bits: bits.toString('base64') }) + '\n');
console.log(`차도 ${n}칸 → ${out}`);
