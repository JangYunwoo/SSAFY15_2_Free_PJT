// WebGL 연결 새는 것 막기: 상점 미리보기를 열고 닫을 때마다 연결이 남아 16개를 넘으면 크롬이 가장 오래된 게임 화면을 끊음 (하얀 화면 + 찡그린 얼굴)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { releaseRenderer, guardMainContext } from '../src/game/webglGuard.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('releaseRenderer: dispose · forceContextLoss · 캔버스 떼기 (확장 없어도 안 터짐)', () => {
  const calls = [];
  releaseRenderer({ dispose: () => calls.push('dispose'), forceContextLoss: () => calls.push('lose'), domElement: { remove: () => calls.push('remove') } });
  assert.deepEqual(calls, ['dispose', 'lose', 'remove']);
  releaseRenderer({ dispose() {}, forceContextLoss() { throw new Error('no ext'); }, domElement: { remove() {} } });
  releaseRenderer(null);
});

test('게임 화면 연결이 끊기면: 돌아오면 그대로 · 안 돌아오면 새로고침', async () => {
  const canvas = new EventTarget();
  let reloads = 0;
  const off = guardMainContext(canvas, { reload: () => reloads++, doc: null, wait: 20 });
  const lost = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(lost);
  assert.ok(lost.defaultPrevented, '브라우저가 돌려줄 수 있게 preventDefault');
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(reloads, 0, '돌아오면 새로고침 안 함');
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(reloads, 1, '안 돌아오면 한 번만 새로고침');
  off();
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(reloads, 1, '정리 뒤에는 안 함');
});

test('미리보기 렌더러는 닫을 때 연결을 놓음 · 모습은 값으로 비교 · 게임 화면은 끊김 지킴', () => {
  for (const f of ['ChassisPreview', 'ClothingPaintStudio', 'DrawnHairPreview', 'DrawnTopPreview', 'DrawnVehiclePreview', 'FishModelView', 'FurniturePreview', 'HairPaintStudio', 'VehiclePreview']) {
    const src = read(`../src/components/${f}.jsx`);
    assert.match(src, /releaseRenderer\(renderer\)/, f);
    assert.doesNotMatch(src, /renderer\.dispose\(\)/, `${f}: dispose() 만으로는 연결이 남음`);
  }
  for (const f of ['DrawnHairPreview', 'DrawnTopPreview', 'ClothingPaintStudio']) {
    const src = read(`../src/components/${f}.jsx`);
    assert.match(src, /const lookKey = JSON\.stringify\(look \|\| \{\}\);/, f);
    assert.doesNotMatch(src, /\}, \[[^\]]*\blook\b[^\]]*\]\);/, `${f}: look 객체를 deps 에 두면 새 객체마다 렌더러를 다시 만듦`);
  }
  // 앱 안 다른 곳도 새 미리보기 렌더러를 만들면 releaseRenderer · forceContextLoss 로 정리해야 함
  const engine = read('../src/game/engine.js');
  assert.match(engine, /const unguardContext = guardMainContext\(canvas\);/);
  assert.match(engine, /unguardContext\(\); renderer\.dispose\(\);/);
});
