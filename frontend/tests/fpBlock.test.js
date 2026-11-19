import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prefs } from '../src/game/prefs.js';
import { ui } from '../src/game/ui.js';
import { NO_FIRST_PERSON, fpBlocked, toggleFpBlock } from '../src/game/fpBlock.js';
import { FP_WHEEL_PUSH, wheelView } from '../src/game/firstPerson.js';

const range = { min: 3.5, max: 28, step: 0.005 };

test('1인칭 막기: 기본은 꺼짐, 토글하면 prefs 에 저장', () => {
  prefs.replace({});
  assert.equal(fpBlocked(), false);
  assert.equal(toggleFpBlock(), true);
  assert.equal(prefs.get(NO_FIRST_PERSON), true);
  assert.equal(ui.get().fpBlocked, true);
  assert.equal(toggleFpBlock(), false);
  assert.equal(prefs.get(NO_FIRST_PERSON), undefined);
  assert.equal(fpBlocked(), false);
});

test('1인칭 막기: 휠을 끝까지 당겨 계속 굴려도 가장 가까운 3인칭에서 멈춤', () => {
  const noFp = { ...range, noFp: true };
  let v = { fp: false, dist: 5, push: 0 };
  for (let i = 0; i < 20; i++) v = wheelView(v, -FP_WHEEL_PUSH, noFp);
  assert.deepEqual(v, { fp: false, dist: 3.5, push: 0 });
  // 밀면 평소처럼 멀어짐
  assert.equal(wheelView(v, 100, noFp).dist, 4);
  // 혹시 1인칭이었으면 어느 쪽으로 굴려도 3인칭으로
  assert.equal(wheelView({ fp: true, dist: 3.5, push: 0 }, -100, noFp).fp, false);
  assert.equal(wheelView({ fp: true, dist: 3.5, push: 0 }, 100, noFp).fp, false);
  // 막기가 꺼져 있으면 그대로 1인칭으로 넘어감
  assert.equal(wheelView({ fp: false, dist: 3.5, push: 0 }, -FP_WHEEL_PUSH, range).fp, true);
});

test('1인칭 막기: 엔진 · 건물 안 카메라가 모든 1인칭 진입에서 막기를 본다', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /function setFirstPerson\(on\) \{\r?\n\s+on = on && !fpBlocked\(\);/);
  assert.match(engine, /function toggleFirstPerson\(\) \{\r?\n\s+if \(fpBlocked\(\)/);
  assert.match(engine, /step: 0\.01 \* PERSON, noFp: fpBlocked\(\) \}/);
  const room = readFileSync(new URL('../src/game/interiorCamera.js', import.meta.url), 'utf8');
  assert.match(room, /fp = fp && !fpBlocked\(\);/);
  assert.match(room, /noFp: fpBlocked\(\)/);
  assert.match(room, /if \(on && fpBlocked\(\)\) on = false;/);
});
