// 논현 홈데코 창문: 1층 입구 벽(문 쪽) 창 두 개도 그 그림으로 바꿔 끼움 (꽃 상자 · 차양 없이)
//  interiorEntrance.js 는 city.js → roads.json(속성 없는 JSON import) 때문에 node 에서 못 불러와 소스로 확인
// @covers frontend/src/game/interiorEntrance.js
// @covers frontend/src/game/interior.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('입구 벽: 무늬 창이면 겉모습 창 자리(돌려서 x 반대)에 decorWindow 를 부르고 꽃 상자 · 차양 · 막힘은 건너뜀', () => {
  const src = read('../src/game/interiorEntrance.js');
  assert.match(src, /export function entranceWall\(S, \{[^}]*decorWindow = null \}\)/);
  const loop = src.slice(src.indexOf('for (const { x, w } of entranceWindows(front, halfX))'));
  assert.match(loop, /^[^\n]*\{\r?\n\s*if \(decorWindow\) \{ decorWindow\(-x\); continue; \}/, '창 고리 맨 앞에서 바꿔 끼우고 다음 창으로');
  assert.ok(loop.indexOf('decorWindow(-x)') < loop.indexOf('shopWindow('), '겉모습 창보다 먼저');
});

test('Interior: 창문 무늬가 있을 때만 입구 벽 안쪽 면(-z 를 봄)에 decorWindow 를 넘김', () => {
  const src = read('../src/game/interior.js');
  assert.match(src, /decorWindow: this\.decor\.window \? \(x\) => this\.decorWindow\(x, this\.halfZ \+ 0\.17, -1\) : null/);
});
