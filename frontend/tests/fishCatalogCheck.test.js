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
  const kind = clone(); kind.species[5].kind = 'MOLLUSC';
  assert.ok(checkCatalog(kind, zones, FISH_SHAPES).some((e) => e.includes('kind MOLLUSC')));
  const riverSquid = clone(); const sq = riverSquid.species.find((s) => s.kind === 'CEPHALOPOD'); sq.water = 'FRESH'; sq.zones = ['HAN_RIVER'];
  assert.ok(checkCatalog(riverSquid, zones, FISH_SHAPES).some((e) => e.includes('두족류는 바다에만')));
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

// Value: protects=수산생물 도감 200종 — 기존 83종을 그대로 두고 117종을 더하며 물고기 · 갑각류(새우 · 게) · 두족류(오징어 · 문어)를 실제 사는 물대로 나누고, 등급별 기준가가 기존 경제 범위 안에 있음; fails_when=기존 어종 code · 등급 · 가격이 바뀜 · 새우 · 게 · 오징어 · 문어가 빠짐 · 두족류가 민물에 삶 · 새 가격이 등급 범위를 벗어나 시간당 수입이 흔들림 · 상어 북항이가 사라짐; why_new=수산생물 200종 확장; seam=fish-catalog.v2.json (서버 FishingRules · DB 시드 원본); no_claim=실제 서식지 학술 정확도
test('the aquatic catalog keeps the 83 old species and adds 117 fish, crustaceans and cephalopods by real habitat', async () => {
  const { execSync } = await import('node:child_process');
  const species = catalog.species;
  assert.equal(species.length, 200);
  const byCode = new Map(species.map((s) => [s.code, s]));
  let before = null;
  try { before = JSON.parse(execSync('git show 4f87f2f1f:backend/src/main/resources/fishing/fish-catalog.v2.json', { cwd: new URL('../..', import.meta.url), stdio: ['ignore', 'pipe', 'ignore'] }).toString()); } catch { /* 얕은 클론이면 건너뜀 */ }
  if (before) {
    assert.equal(before.species.length, 83);
    for (const o of before.species) {
      const n = byCode.get(o.code);
      assert.ok(n, `${o.code} kept`);
      // 부캉이(BUKHANG_SHARK)는 200종 뒤에 이름 · 등급 · 기준가를 일부러 바꿈 (S+ 급, 아래에서 따로 확인)
      const fixed = o.code === 'BUKHANG_SHARK' ? ['water', 'weight', 'shape', 'cm'] : ['name', 'grade', 'water', 'basePrice', 'weight', 'shape', 'cm'];
      for (const k of fixed) assert.deepEqual(n[k], o[k], `${o.code}.${k} unchanged`);
      assert.equal(n.kind, 'FISH', `${o.code} is a fish`);
    }
  }
  const count = (f) => species.filter(f).length;
  assert.equal(count((s) => s.kind === 'FISH'), 167);
  assert.equal(count((s) => s.kind === 'CRUSTACEAN'), 21);
  assert.equal(count((s) => s.kind === 'CEPHALOPOD'), 12);
  assert.ok(count((s) => s.kind === 'CRUSTACEAN' && s.water === 'FRESH') >= 3, 'freshwater crabs, prawns and crayfish live in the river');
  for (const name of ['대하', '보리새우', '꽃게', '대게', '살오징어', '한치', '대문어', '낙지', '주꾸미', '참게', '가재', '징거미새우'])
    assert.ok(species.some((s) => s.name === name), `${name} is in the dex`);
  for (const s of species.filter((x) => x.kind === 'CRUSTACEAN')) assert.ok(['shrimp', 'crab'].includes(s.shape), `${s.code} crustacean body`);
  for (const s of species.filter((x) => x.kind === 'CEPHALOPOD')) assert.ok(['squid', 'octopus'].includes(s.shape) && s.water === 'SEA', `${s.code} sea cephalopod`);
  for (const s of species.filter((x) => x.water === 'FRESH')) assert.deepEqual(s.zones, ['HAN_RIVER'], `${s.code} lives in the river zone`);
  // 경제: 새 어종 기준가는 기존 같은 등급 · 같은 물의 최소 ~ 최대 안
  if (before) {
    const range = {};
    for (const o of before.species) { const k = `${o.grade}/${o.water}`; const r = range[k] || (range[k] = [Infinity, 0]); r[0] = Math.min(r[0], o.basePrice); r[1] = Math.max(r[1], o.basePrice); }
    for (const s of species.filter((x) => !before.species.some((o) => o.code === x.code))) {
      const k = `${s.grade}/${s.water}`, r = range[k] || range[`${s.grade}/SEA`];
      assert.ok(r && s.basePrice >= r[0] && s.basePrice <= r[1], `${s.code} ${k} price ${s.basePrice} within ${r}`);
      assert.equal(s.weight, 10, `${s.code} same weight inside its grade`);
    }
  }
  const shark = byCode.get('BUKHANG_SHARK');
  assert.equal(shark.name, '부캉이');
  assert.equal(shark.grade, 'S+');
  assert.equal(shark.basePrice, 950);
  assert.equal(shark.weight, 20);
});
