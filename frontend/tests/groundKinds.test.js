// 땅 그림 바닥 종류 굽기 (groundKinds.js · scripts/bake-ground.mjs · vite.config.js groundBakePlugin)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { SeoulMap, LANDMARKS } from '../src/game/seoulMap.js';
import { NX, NZ } from '../src/game/mapConst.js';
import { terrain } from '../src/game/terrainHeight.js';
import { GROUND_BLOCK, GROUND_KINDS, GROUND_P, groundFingerprint, packGround, preloadGroundBake, takeGroundBake, unpackGround } from '../src/game/groundKinds.js';
import { bakeGround } from '../scripts/bake-ground.mjs';

const W = NX * GROUND_P, H = NZ * GROUND_P;
const islandMap = () => { const m = new SeoulMap(); terrain(m, LANDMARKS); return m; };
const sampleKinds = () => { const k = new Uint8Array(W * H); for (let i = 0; i < k.length; i += 977) k[i] = (i % 11) | (i % 3 ? 0 : GROUND_BLOCK); return k; };

test('packed ground kinds round-trip only for the same map size and fingerprint', () => {
  const kinds = sampleKinds(), packed = packGround(kinds, 1234);
  assert.deepEqual(unpackGround(packed, 1234), kinds);
  assert.equal(unpackGround(packed, 1235), null, 'map changed after the bake → compute in place');
  assert.equal(unpackGround(packed.subarray(0, packed.length - 1), 1234), null, 'truncated');
  const bad = packed.slice(); bad[0] ^= 1;
  assert.equal(unpackGround(bad, 1234), null, 'not a ground bake');
  assert.equal(unpackGround(null, 1234), null);
});

test('fingerprint follows the map tiles', () => {
  const a = islandMap(), b = islandMap();
  assert.equal(groundFingerprint(a), groundFingerprint(b), 'the island is built from a fixed seed');
  b.tile[Math.floor(b.tile.length / 2)] ^= 1;
  assert.notEqual(groundFingerprint(a), groundFingerprint(b));
});

test('build bake covers every ground pixel with a known kind', async () => {
  const kinds = unpackGround(gunzipSync(await bakeGround()), groundFingerprint(islandMap()));
  assert.ok(kinds, 'bake matches the island the browser builds');
  assert.equal(kinds.length, W * H);
  const seen = new Set();
  for (const v of kinds) { const code = v & 15; assert.ok(code <= GROUND_KINDS.length && (v & ~(15 | GROUND_BLOCK)) === 0, `bad value ${v}`); seen.add(code); }
  for (const code of [0, 1, 2, 3, 5, 8]) assert.ok(seen.has(code), `kind ${code ? GROUND_KINDS[code - 1] : 'water'} on the island`);
});

test('boot preload: gzip or already-decoded bytes · failures fall back to computing', async (t) => {
  const m = islandMap(), fp = groundFingerprint(m), kinds = sampleKinds(), packed = packGround(kinds, fp);
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = async () => new Response(gzipSync(packed));
  assert.equal(await preloadGroundBake('ground.bin'), true);
  assert.deepEqual(takeGroundBake(m), kinds);
  assert.equal(takeGroundBake(m), null, 'used once');
  globalThis.fetch = async () => new Response(packed); // 서버가 gzip 을 벗겨서 줌
  assert.equal(await preloadGroundBake('ground.bin'), true);
  assert.deepEqual(takeGroundBake(m), kinds);
  globalThis.fetch = async () => new Response('', { status: 404 });
  assert.equal(await preloadGroundBake('ground.bin'), false);
  assert.equal(takeGroundBake(m), null);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  assert.equal(await preloadGroundBake('ground.bin'), false);
  assert.equal(await preloadGroundBake(null), false, 'dev server: nothing baked');
  assert.equal(takeGroundBake(m), null);
});

test('island build uses the bake and boot loads it before building', () => {
  const world = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  assert.ok(/takeGroundBake\(m\);\s*\n\s*const kinds = bakedKinds \|\| classifyGround\(/.test(world), 'buildGround takes the bake before computing');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const load = engine.indexOf("import('virtual:ground-bake')"), wait = engine.indexOf('await groundBake;'), build = engine.indexOf('const world = new World();');
  assert.ok(load > 0 && load < wait && wait < build, 'bake is fetched during the font wait and awaited before new World()');
  const vite = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.ok(/plugins: \[react\(\), groundBakePlugin\(\), roseBakePlugin\(\)\]/.test(vite), 'vite build bakes the ground');
});
