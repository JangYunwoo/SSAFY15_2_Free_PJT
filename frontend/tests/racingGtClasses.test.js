import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 레이싱 리그 골드 = GT4 · 플래티넘 = GT3 (docs/1025todo리스트.md 5번). racing TS 는 esbuild 로 묶음 (racingDrawnBody 와 같은 방식)
const root = resolve(import.meta.dirname, '..');
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
const dir = mkdtempSync(join(root, 'node_modules/.cache/racing-gt-'));
const out = join(dir, 'gtClasses.mjs');
await build({
  entryPoints: [join(root, 'tests/racing/gtClasses.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
  alias: { racing: join(root, 'src/racing') }, nodePaths: [join(root, 'node_modules')], external: ['three'],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
const R = await import(pathToFileURL(out).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

for (const [tier, prefix] of [['gold', 'gt4-'], ['platinum', 'gt3-']]) {
  test(`${tier}: 차 모양 3가지 이상 · 성능은 티어 안에서 같음 · id 는 서버 CAR_PREFIX(${prefix})`, () => {
    const cars = R.tierCars(tier);
    assert.ok(cars.length >= 6, `${cars.length} cars`);
    assert.ok(new Set(cars.map((c) => c.look)).size >= 3, 'three looks');
    assert.ok(cars.every((c) => c.id.startsWith(prefix)));
    assert.ok(cars.every((c) => c.physics === cars[0].physics && c.gearTop === cars[0].gearTop), 'same physics');
    // 실제 차 이름 · 브랜드를 쓰지 않음
    for (const c of cars) assert.doesNotMatch(c.name, /porsche|bmw|ferrari|lamborghini|mercedes|amg|toyota|supra|mclaren|aston|corvette|mustang|포르쉐|페라리|람보르기니|메르세데스|토요타|맥라렌|콜벳|머스탱/i);
  });
}

test('클래스 순서: 카트 < GT4 < GT3 < F1 (최고속도 · 다운포스 · 횡 g), GT4 는 GT3 보다 늦게 가속', () => {
  const [kart, gt4, gt3, f1] = R.tierFigures();
  assert.deepEqual([kart.tier, gt4.tier, gt3.tier, f1.tier], ['silver', 'gold', 'platinum', 'diamond']);
  assert.ok(kart.top < gt4.top && gt4.top < gt3.top && gt3.top < f1.top, JSON.stringify([kart.top, gt4.top, gt3.top, f1.top]));
  assert.ok(gt4.downforce < gt3.downforce && gt3.downforce < f1.downforce);
  assert.ok(gt4.lateralG < gt3.lateralG && gt3.lateralG < f1.lateralG);
  assert.ok(gt4.kw < gt3.kw && gt4.t100 > gt3.t100);
});

test('예전 골드 · 플래티넘 차 id (sedan-* · sports-*) → GT4 · GT3', () => {
  assert.match(R.resolve('sedan-red'), /^gt4-.*-red$/);
  assert.match(R.resolve('sports-white'), /^gt3-.*-white$/);
  assert.match(R.resolve('sedan-purple'), /^gt4-/);
});

test('GT 차 모양: 폴리곤 적당(모바일) · 도색 영역 분리 · GT3 가 더 넓음', () => {
  // 그리기 수는 다른 닫힌 차체(연습차 21 · 카트 23)와 같은 수준
  const gt4 = R.tierCars('gold').map((c) => R.visualOf(c.id));
  const gt3 = R.tierCars('platinum').map((c) => R.visualOf(c.id));
  for (const v of [...gt4, ...gt3]) {
    assert.ok(v.tris < 30000, `${v.tris} tris`);
    assert.ok(v.draws <= 24, `${v.draws} draws`);
    assert.ok(v.paintMeshes >= 1, 'paint mesh');
  }
  const max = (a, k) => Math.max(...a.map((v) => v[k]));
  assert.ok(max(gt3, 'width') > max(gt4, 'width'), 'GT3 wider');
});
