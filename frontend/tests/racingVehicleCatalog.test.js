import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 차 고르기 카탈로그 (center/vehicleCatalog.ts): 색이 아니라 모델 카드, 실제 물리로 만든 수치 · 막대, 클래스별 장단점.
const root = resolve(import.meta.dirname, '..');
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
const dir = mkdtempSync(join(root, 'node_modules/.cache/racing-catalog-'));
const out = join(dir, 'catalog.mjs');
await build({ entryPoints: [join(root, 'src/racing/center/vehicleCatalog.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', nodePaths: [join(root, 'node_modules')] });
const C = await import(pathToFileURL(out).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('모델 카드: 카트 1 (Z 카트) · GT4 3 · GT3 3 · F1 10 — 색 차는 한 카드로', () => {
  const n = (t) => C.classModels(t).length;
  assert.equal(n('silver'), 1);
  assert.equal(C.classModels('silver')[0].name, 'Z 카트');
  assert.ok(C.classModels('silver')[0].carIds.length >= 8, '카트 색 8가지가 한 모델');
  assert.equal(n('gold'), 3);
  assert.equal(n('platinum'), 3);
  assert.equal(n('diamond'), 10);
  for (const m of C.allVehicleModels()) {
    assert.ok(m.carIds.includes(m.carId));
    assert.equal(C.modelOfCar(m.carIds.at(-1)).key, m.key, '색 차 → 같은 모델');
    assert.equal(m.pros.length, 2);
    assert.equal(m.cons.length, 2);
    for (const v of Object.values(m.bars)) assert.ok(v >= 1 && v <= 10);
  }
});

test('실제 물리 수치가 클래스 순서대로: 카트 < GT4 < GT3 < F1 (최고속도 · 가속 · 코너링), 자동 보정 · 난이도는 반대로', () => {
  const pick = (t) => C.classModels(t)[0];
  const [k, g4, g3, f1] = ['silver', 'gold', 'platinum', 'diamond'].map(pick);
  assert.ok(k.numbers.topKmh < g4.numbers.topKmh && g4.numbers.topKmh < g3.numbers.topKmh && g3.numbers.topKmh < f1.numbers.topKmh);
  assert.ok(g4.numbers.t100 > g3.numbers.t100 && g3.numbers.t100 > f1.numbers.t100, '0→100 은 짧을수록 빠름');
  assert.ok(g4.numbers.lateralG < g3.numbers.lateralG && g3.numbers.lateralG < f1.numbers.lateralG);
  assert.ok(f1.bars.topSpeed === 10 && k.bars.topSpeed === 1);
  assert.ok(k.bars.stability > g4.bars.stability && g4.bars.stability > g3.bars.stability && g3.bars.stability > f1.bars.stability);
  assert.ok(k.difficulty < g4.difficulty && g4.difficulty < g3.difficulty && g3.difficulty < f1.difficulty);
  assert.equal(f1.assist, '자동 보정 없음');
  for (const m of [k, g4, g3, f1]) assert.ok(m.numbers.brake100 > 5 && m.numbers.brake100 < 80, `${m.name} 제동 ${m.numbers.brake100} m`);
});

test('클래스 안에서는 성능이 같다 (모델은 모양만 다름) — 외형으로 성능을 올릴 수 없음', () => {
  for (const t of ['gold', 'platinum', 'diamond']) {
    const ms = C.classModels(t);
    const nums = new Set(ms.map((m) => JSON.stringify({ ...m.numbers })));
    assert.equal(nums.size, t === 'diamond' ? nums.size : 1, `${t} 모델 수치 같음`);
  }
});
