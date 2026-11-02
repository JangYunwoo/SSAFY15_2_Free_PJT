import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkCatalog, checkGlb, glbBudget, main } from '../../scripts/check-fish-catalog.mjs';
import { FISH_SHAPES } from '../src/fishdex/fishSilhouette.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const catalog = read('backend/src/main/resources/fishing/fish-catalog.v2.json');
const zones = read('backend/src/main/resources/fishing/zones.v1.json');
const clone = () => JSON.parse(JSON.stringify(catalog));

test('the committed fish catalog passes the CI check', async () => {
  assert.deepEqual(checkCatalog(catalog, zones, FISH_SHAPES), []);
  assert.equal(await main(fileURLToPath(new URL('../..', import.meta.url))), 0);
});

test('duplicates, broken sums, missing 2D and price order are caught', () => {
  const dup = clone(); dup.species[1].code = dup.species[0].code;
  assert.ok(checkCatalog(dup, zones, FISH_SHAPES).some((e) => e.startsWith('code 중복')));
  const name = clone(); name.species[2].name = name.species[3].name;
  assert.ok(checkCatalog(name, zones, FISH_SHAPES).some((e) => e.startsWith('이름 중복')));
  const sum = clone(); sum.accessGradeMix.SHORE.C = 71;
  assert.ok(checkCatalog(sum, zones, FISH_SHAPES).some((e) => e.includes('SHORE 등급 확률 합')));
  const noShape = clone(); noShape.species[4].shape = 'blob';
  assert.ok(checkCatalog(noShape, zones, FISH_SHAPES).some((e) => e.includes('2D 체형')));
  const hidden = clone(); hidden.species[4].shape = 'blob'; hidden.species[4].visible = false;
  assert.ok(!checkCatalog(hidden, zones, FISH_SHAPES).some((e) => e.includes('2D 체형')), 'hidden species need no 2D yet');
  const order = clone(); order.species[0].basePrice = 1;
  assert.ok(checkCatalog(order, zones, FISH_SHAPES).some((e) => e.startsWith('비싼 순서')));
  const zone = clone(); zone.species[0].zones = ['MOON'];
  assert.ok(checkCatalog(zone, zones, FISH_SHAPES).some((e) => e.includes('모르는 구역 MOON')));
  const legacy = clone(); legacy.species.find((s) => s.code === 'MINNOW').code = 'MINNOW_X';
  assert.ok(checkCatalog(legacy, zones, FISH_SHAPES).includes('기존 code 없음: MINNOW'));
  const empty = clone(); for (const s of empty.species) if (s.zones.includes('OFFSHORE')) s.zones = s.zones.filter((z) => z !== 'OFFSHORE');
  assert.ok(checkCatalog(empty, zones, FISH_SHAPES).some((e) => e.startsWith('OFFSHORE/OFFSHORE_BOAT')));
});

function glb(json, total) {
  const body = Buffer.from(JSON.stringify(json));
  const pad = Buffer.alloc((4 - (body.length % 4)) % 4, 0x20);
  const chunk = Buffer.concat([body, pad]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4);
  const length = total ?? 20 + chunk.length;
  head.writeUInt32LE(length, 8); head.writeUInt32LE(chunk.length, 12); head.write('JSON', 16, 'ascii');
  return Buffer.concat([head, chunk]);
}

test('fish GLBs must parse and stay within the size budget', () => {
  const ok = glb({ asset: { version: '2.0' }, meshes: [{ primitives: [] }] });
  assert.deepEqual(checkGlb(ok, 1024 * 1024, 'ok.glb'), []);
  assert.ok(checkGlb(ok, 10, 'big.glb').some((e) => e.includes('예산')));
  assert.ok(checkGlb(glb({ asset: { version: '2.0' } }), 1e6, 'empty.glb').some((e) => e.includes('메시 없음')));
  assert.ok(checkGlb(glb({ asset: { version: '2.0' }, meshes: [{}] }, 999), 1e6, 'len.glb').some((e) => e.includes('길이')));
  assert.ok(checkGlb(Buffer.from('not a glb at all, sorry'), 1e6, 'bad.glb').some((e) => e.includes('glTF 머리')));
  assert.equal(glbBudget('fish/SEA_BREAM-lod.glb'), 500 * 1024);
  assert.equal(glbBudget('fish/SEA_BREAM.glb'), 1.5 * 1024 * 1024);
});
