// 장미공원 돌길 픽셀 종류 굽기 (roseGarden.rosePathKinds · scripts/bake-rose-path.mjs · vite.config.js roseBakePlugin)
//  + 강변도로 띠(seoulMap.expressways)가 강변도로 거리를 칸마다 한 번만 재고 범위 밖 칸은 건너뜀
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { GARDEN, paved, rosePathKinds, packRosePath, unpackRosePath, preloadRosePathBake, takeRosePathBake } from '../src/game/roseGarden.js';
import { HAN_PARKS, HAN_ROAD_D, hanRoadDist } from '../src/game/hanParks.js';
import { NX, NZ, HX, HZ } from '../src/game/mapConst.js';

const N = 256; // 경계석 띠가 끝선보다 넓어지는 가장 작은 크기 근처 (2048 은 느린 판정이 오래 걸림)
// 따로 짠 느린 판정: 반지름 r 네모 안이 모두 돌이고 그림 안이면 깎이지 않음
function slowKinds(n) {
  const S = (2 * GARDEN.half) / n, mask = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) mask[j * n + i] = paved(-GARDEN.half + (i + 0.5) * S, -GARDEN.half + (j + 0.5) * S) ? 1 : 0;
  const keeps = (i, j, r) => { for (let y = j - r; y <= j + r; y++) for (let x = i - r; x <= i + r; x++) if (x < 0 || y < 0 || x >= n || y >= n || !mask[y * n + x]) return false; return true; };
  const curb = Math.round(0.12 / S), out = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    out[k] = !mask[k] ? 0 : !keeps(i, j, 1) ? 1 : !keeps(i, j, curb) ? 2 : !keeps(i, j, curb + 2) ? 3 : 4;
  }
  return out;
}

test('path pixel kinds match a slow box check (edge line · curb · grout band · stone)', () => {
  const kinds = rosePathKinds(N), slow = slowKinds(N);
  assert.deepEqual(kinds, slow);
  const seen = new Set(kinds);
  for (const v of [0, 1, 2, 3, 4]) assert.ok(seen.has(v), `kind ${v} appears`);
});

test('packed bake round-trips · a changed garden or path shape falls back to computing', () => {
  const kinds = rosePathKinds(N), packed = packRosePath(kinds, N);
  assert.deepEqual(unpackRosePath(packed, N), kinds);
  assert.equal(unpackRosePath(packed, N * 2), null, 'other size');
  assert.equal(unpackRosePath(packed.subarray(0, packed.length - 1), N), null, 'short');
  const wrongHead = packed.slice(); wrongHead[8] ^= 1;
  assert.equal(unpackRosePath(wrongHead, N), null, 'garden fingerprint');
  // paved() 가 바뀐 것처럼: 띄엄띄엄 다시 잰 자리 하나가 어긋나면 버림
  const moved = packed.slice(); moved[16] = moved[16] ? 0 : 4;
  assert.equal(unpackRosePath(moved, N), null, 'spot check against paved()');
  assert.equal(unpackRosePath(null, N), null);
});

test('boot preload: gzip or already-decoded bytes · failures fall back to computing', async (t) => {
  const kinds = rosePathKinds(N), packed = packRosePath(kinds, N);
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = async () => new Response(gzipSync(packed));
  assert.equal(await preloadRosePathBake('rose.bin'), true);
  assert.deepEqual(takeRosePathBake(N), kinds);
  assert.equal(takeRosePathBake(N), null, 'used once');
  globalThis.fetch = async () => new Response(packed);
  assert.equal(await preloadRosePathBake('rose.bin'), true);
  assert.deepEqual(takeRosePathBake(N), kinds);
  globalThis.fetch = async () => new Response('', { status: 404 });
  assert.equal(await preloadRosePathBake('rose.bin'), false);
  assert.equal(takeRosePathBake(N), null);
  assert.equal(await preloadRosePathBake(null), false, 'dev server: nothing baked');
});

test('the garden takes the bake and boot loads it before building the island', () => {
  const rose = readFileSync(new URL('../src/game/roseGarden.js', import.meta.url), 'utf8');
  assert.ok(/baked = takeRosePathBake\(N\), kinds = baked \|\| rosePathKinds\(N\)/.test(rose), 'pathTexture takes the bake before computing');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const load = engine.indexOf("import('virtual:rose-path-bake')"), wait = engine.indexOf('await roseBake;'), build = engine.indexOf('const world = new World();');
  assert.ok(load > 0 && load < wait && wait < build, 'bake is fetched during the font wait and awaited before new World()');
  const vite = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.ok(/bakePlugin\('rose-path-bake', 'rose-path\.bin'/.test(vite), 'vite build bakes the rose path');
});

test('river road distance always lies between the plain bank and the deepest park (expressways skips tiles outside)', () => {
  const lo = Math.min(HAN_ROAD_D, ...HAN_PARKS.map((p) => p.depth)), hi = Math.max(HAN_ROAD_D, ...HAN_PARKS.map((p) => p.depth));
  for (let tz = -1; tz <= NZ; tz++) for (let tx = -1; tx <= NX; tx++) {
    const d = hanRoadDist(tx + 0.5 - HX, tz + 0.5 - HZ);
    if (d < lo || d > hi) assert.fail(`tile ${tx},${tz}: ${d} outside [${lo}, ${hi}]`);
  }
  const map = readFileSync(new URL('../src/game/seoulMap.js', import.meta.url), 'utf8');
  assert.ok(/if \(d < dLo \|\| d > dHi \+ 1\) continue;/.test(map) && /roadDist\(tx \+ dx, tz \+ dz\)/.test(map), 'expressways uses the bounds and the per-tile cache');
});
