// @covers frontend/src/game/engine.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createClickMovementMarker, placeClickMovementMarker } from '../src/game/clickMovement.js';
import { U } from '../src/game/toon.js';

test('이동 원은 언덕 높이와 휘어진 지면 셰이더를 따르고 배 위에서는 수면에 붙는다',()=>{
  const marker=createClickMovementMarker(),height=(x,z)=>2+x*.2+z*.1;
  try{
    assert.equal(marker.visible,false);
    placeClickMovementMarker(marker,4,8,height);
    const points=marker.geometry.attributes.position;
    for(let i=0;i<points.count;i++)assert.ok(Math.abs(marker.position.y+points.getY(i)-height(4+points.getX(i),8+points.getZ(i))-.025)<1e-6);
    const shader={uniforms:{},vertexShader:'#include <common>\n#include <project_vertex>',fragmentShader:'#include <common>\n#include <fog_fragment>\n#include <clipping_planes_fragment>'};
    marker.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uCurve,U.uCurve);
    assert.match(shader.vertexShader,/mvPosition\.y -= mvPosition\.z \* mvPosition\.z \* uCurve/);
    assert.equal(marker.material.depthTest,true);assert.equal(marker.material.depthWrite,false);
    placeClickMovementMarker(marker,-2,3,()=>-.4);
    assert.ok(Math.abs(marker.position.y+.375)<1e-8);
    for(let i=0;i<points.count;i++)assert.ok(Math.abs(points.getY(i))<1e-8);
  }finally{marker.geometry.dispose();marker.material.dispose();}
});

test('world taps cannot steer a boat or start following a resident, while dialogue still works', () => {
  const source = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const start = source.indexOf('  const onUp = (e) =>');
  const calls = [], timers = new Map();
  const context = {
    mode: 'world', drag: { on: true, sx: 5, sy: 6, t: 0 }, dialog: null, keys: new Set(),
    setTimeout: fn => { timers.set(1, fn); return 1; }, clearTimeout: id => timers.delete(id),
    taxi: { riding: false }, seaFishing: { active: false }, performance: { now: () => 20 },
    ui: { get: () => ({}) }, firstTutorialBlocksPointer: () => false, cancelCanvasDrag() {},
    sailToPointer: (x, y) => calls.push([x, y]), interact: () => calls.push('dialog'),
  };
  const onUp = runInNewContext(source.slice(start, source.indexOf('  const onCtx', start)) + '\nonUp;', context);
  const click = { type: 'pointerup', clientX: 5, clientY: 6 };
  onUp(click);
  assert.deepEqual(calls, []);
  assert.equal(timers.size, 0); // 시연: 주민을 눌러도 따라가기를 시작하지 않는다 (더블클릭은 AI 주민 동행만)
  context.taxi.riding = true;
  onUp({ ...click, clientX: 25 });
  for (const pointerType of ['mouse', 'touch', 'pen']) onUp({ ...click, pointerType });
  assert.deepEqual(calls, []);
  assert.equal(timers.size, 0);
  context.dialog = {};
  onUp(click);
  assert.deepEqual(calls, ['dialog']);
  assert.doesNotMatch(source, /followAtPointer|followClickTimer/);
  assert.doesNotMatch(source, /sailToPointer|createClickMovementMarker|placeClickMovementMarker/);
  assert.doesNotMatch(source, /물 위 (?:클릭|탭) 자동 운항/);
  assert.match(source, /W\/S 가속·브레이크\/후진/);
  assert.match(source, /조이스틱 위\/아래 가속·브레이크\/후진/);
  assert.doesNotMatch(source, /planClickMovement|clickMovementStep/);
});
