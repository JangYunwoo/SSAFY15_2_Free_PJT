import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
  // 레이싱 경험 4단계: 같은 모델(모양)의 색 차는 성능이 같고, 모델끼리는 성향만 다름 (장점 ↔ 단점, MODELS=1 racing:balance 로 1% 안)
  test(`${tier}: 차 모양 3가지 이상 · 같은 모델 색 차는 같은 성능 · 모델끼리 성향만 다름 · id 는 서버 CAR_PREFIX(${prefix})`, () => {
    const cars = R.tierCars(tier);
    assert.ok(cars.length >= 6, `${cars.length} cars`);
    assert.ok(new Set(cars.map((c) => c.look)).size >= 3, 'three looks');
    assert.ok(cars.every((c) => c.id.startsWith(prefix)));
    const byLook = Map.groupBy(cars, (c) => c.look);
    for (const same of byLook.values()) assert.ok(same.every((c) => c.physics === same[0].physics), '같은 모델 색 차 = 같은 성능');
    const models = [...byLook.values()].map((v) => v[0]);
    assert.equal(new Set(models.map((m) => m.physics)).size, models.length, '모델마다 성향');
    // 차이는 작다: 무게 ±3% · 최고속도 ±3%
    const phys = models.map((m) => JSON.parse(m.physics));
    for (const p of phys) {
      assert.ok(Math.abs(p.mass / phys[0].mass - 1) <= 0.03, 'mass');
      assert.ok(Math.abs(p.maxSpeed / phys[0].maxSpeed - 1) <= 0.03, 'top');
    }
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

test('엔진 성격: 카트는 작고 귀엽게, F1은 더 크고 거칠고 높은 대역', () => {
  const kart = R.soundOf('kart-red');
  const f1 = R.soundOf('f1-ferrari');
  assert.ok(kart.volume < f1.volume && kart.distortion < f1.distortion && kart.filterMax < f1.filterMax);
  assert.ok(kart.redlineHz < f1.redlineHz && kart.noise < f1.noise);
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

// ---- 오픈소스 차체 모델 (public/racing/models/gt, scripts/build-racing-gt.mjs) ----
const GT_DIR = join(root, 'public/racing/models/gt');
/** GLB 의 JSON 덩어리 · 메시별 삼각형 수 (three 없이). */
function glbInfo(file) {
  const buf = readFileSync(file);
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'GLB');
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const tris = Object.fromEntries(json.meshes.map((m) => [m.name, m.primitives.reduce((n, p) => n + json.accessors[p.indices].count / 3, 0)]));
  return { json, tris, size: buf.length, extras: json.scenes[0].extras?.seoulislandRacingGt };
}

test('GT 차마다 모델 GLB: 1MB 이하 · 가까이 ≤15k · 멀리 ≤4k 삼각형 · 텍스처 없음 · 바퀴 자리가 물리 바퀴와 같음', () => {
  for (const tier of ['gold', 'platinum']) {
    for (const c of R.tierCars(tier)) {
      assert.ok(c.glb, `${c.id}: glb`);
      const file = join(GT_DIR, `${c.glb}.glb`);
      assert.ok(existsSync(file), file);
      const { json, tris, size, extras } = glbInfo(file);
      assert.ok(size <= 1024 * 1024, `${c.glb}: ${size} bytes`);
      assert.ok(!json.images?.length && !json.textures?.length, `${c.glb}: 텍스처 없음 (로고 · 번호)`);
      const near = Object.entries(tris).filter(([n]) => !n.endsWith('_far')).reduce((a, [, n]) => a + n, 0);
      const far = Object.entries(tris).filter(([n]) => n.endsWith('_far')).reduce((a, [, n]) => a + n, 0);
      assert.ok(near <= 15000 && near > 4000, `${c.glb}: 가까이 ${near}`);
      assert.ok(far <= 4000 && far > 500, `${c.glb}: 멀리 ${far}`);
      assert.ok(tris.body && tris.body_far, `${c.glb}: 차체색 자리`);
      // 이름에 실제 차 · 브랜드 없음 (메시 · 재질 = 칠할 자리)
      for (const n of [...json.meshes.map((m) => m.name), ...json.materials.map((m) => m.name)]) assert.match(n, /^(body|secondary|trim|glass|light-head|light-tail)(_far)?$/);
      assert.ok(extras, `${c.glb}: extras`);
      const [, W, , WB] = c.dims;
      assert.ok(Math.abs(extras.wheelZ[0] + WB / 2) < 0.01 && Math.abs(extras.wheelZ[1] - WB / 2) < 0.01, `${c.glb}: wheelZ ${extras.wheelZ}`);
      assert.ok(Math.abs(extras.wheelX - (W / 2 - 0.15)) < 0.01, `${c.glb}: wheelX ${extras.wheelX}`);
      assert.ok(Math.abs(extras.wheelRadius - c.wheelRadius) < 0.01, `${c.glb}: wheelRadius ${extras.wheelRadius}`);
      assert.ok(extras.look.length > 4 && extras.look.length < 5 && extras.look.width < 2.5 && extras.look.height < 1.5, JSON.stringify(extras.look));
    }
    assert.equal(new Set(R.tierCars(tier).map((c) => c.glb)).size, 3, `${tier}: 모델 3개`);
  }
});

test('GT 모델을 받으면 모델 차체 · 받기 전에는 코드 모양 · 지오메트리는 같은 모델끼리 공유 · 출처 줄', async () => {
  const id = R.tierCars('platinum')[0].id;
  assert.equal(R.visualOf(id).kind, 'code', '받기 전: 코드 모양');
  const glbs = [...new Set(['gold', 'platinum'].flatMap((t) => R.tierCars(t).map((c) => c.glb)))];
  for (const g of glbs) await R.loadGtGlb(g, readFileSync(join(GT_DIR, `${g}.glb`)));
  for (const tier of ['gold', 'platinum']) {
    const cars = R.tierCars(tier);
    for (const c of cars) {
      const near = R.visualOf(c.id), far = R.visualOf(c.id, true);
      assert.equal(near.kind, 'glb', c.id);
      assert.ok(near.draws <= 24, `${c.id}: ${near.draws} draws`);
      assert.ok(near.paintMeshes >= 1, `${c.id}: 차체색`);
      assert.ok(near.tris < 30000 && far.tris < near.tris, `${c.id}: ${near.tris} / ${far.tris}`);
      assert.ok(Math.abs(near.length - c.dims[0]) < 0.5, `${c.id}: 길이 ${near.length}`);
    }
    // 같은 모델 두 색 = 같은 지오메트리
    const [a, b] = cars.filter((c) => c.glb === cars[0].glb);
    assert.deepEqual(R.visualOf(a.id).bodyGeometries, R.visualOf(b.id).bodyGeometries);
  }
  assert.match(R.gtModelCredit(['gt3-corsa', 'gt4-gran']), /ddiaz-design.*supercarmodels.*CC-BY-4\.0/);
  assert.equal(R.gtModelCredit([]), '');
});
