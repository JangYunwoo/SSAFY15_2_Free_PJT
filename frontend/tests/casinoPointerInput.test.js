import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source=await readFile(new URL('../src/game/engine.js',import.meta.url),'utf8');
const pointerSource=source.slice(source.indexOf('  const drag = {'),source.indexOf('  function followAtPointer('));

function casinoPointerHarness(firstTut = null, decorRoom = null) {
  const listeners=new Map(),captured=new Set(),classes=new Set(),subscribers=new Set();
  const state={casino:null};
  const ui={get:()=>state,subscribe:callback=>{subscribers.add(callback);return()=>subscribers.delete(callback);}};
  const canvas={focus(){},classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},
    setPointerCapture:id=>captured.add(id),hasPointerCapture:id=>captured.has(id),
    releasePointerCapture(id){captured.delete(id);listeners.get('lostpointercapture')?.({pointerId:id});},
    addEventListener:(name,callback)=>listeners.set(name,callback)};
  const deltas=[],makeView={dragging:false},interior={view:{drag:(...delta)=>deltas.push(delta)}};
  const pointerLook = { locked: false, release() {} };
  const {drag,cancelCanvasDrag}=new Function('ui','canvas','mode','seaFishing','mini','makeView','interior','mirrorView','hideHint','firstTut','tryRoom','decorRoom','pointerLook','freeCam','rotateFreeCamera','pointerLookAllowed','stopFreeCamera',`${pointerSource};return {drag,cancelCanvasDrag};`)(ui,canvas,'interior',{},null,makeView,interior,()=>null,()=>{},firstTut,null,decorRoom,pointerLook,null,()=>{},()=>true,()=>{});
  const emit=(name,patch={})=>listeners.get(name)?.({pointerId:7,button:0,clientX:120,clientY:90,type:name,...patch});
  return {drag,classes,captured,deltas,makeView,emit,cancelCanvasDrag,openCasino(){state.casino={kind:'lounge'};subscribers.forEach(callback=>callback());}};
}

test('opening a casino panel releases a held camera pointer before game selection',()=>{
  const h=casinoPointerHarness();
  h.emit('pointerdown');h.emit('pointermove',{clientX:150});
  assert.equal(h.captured.has(7),true);
  assert.equal(h.drag.on,true);
  assert.equal(h.deltas.length,1);
  h.openCasino();
  assert.equal(h.captured.size,0);
  assert.equal(h.drag.on,false);
  assert.equal(h.drag.pointerId,null);
  assert.equal(h.classes.has('grabbing'),false);
  h.emit('pointermove',{clientX:200});h.emit('pointerdown');
  assert.equal(h.deltas.length,1);
  assert.equal(h.captured.size,0);
});

test('release, cancellation and lost capture stop camera dragging',()=>{
  for(const ending of ['pointerup','pointercancel','lostpointercapture','blur']) {
    const h=casinoPointerHarness();h.emit('pointerdown');
    if(ending==='lostpointercapture')h.captured.clear();
    if(ending==='blur')h.cancelCanvasDrag();else h.emit(ending);
    assert.equal(h.drag.on,false,ending);
    assert.equal(h.drag.pointerId,null,ending);
    assert.equal(h.captured.size,0,ending);
    assert.equal(h.classes.has('grabbing'),false,ending);
    h.emit('pointermove',{clientX:200});
    assert.equal(h.deltas.length,0,ending);
  }
});

test('casino pointer handling preserves tutorial input blocking',()=>{
  for(const tutorial of [{phase:'cutscene'},{confirm:{}}]) {
    const h=casinoPointerHarness(tutorial);h.emit('pointerdown');
    assert.equal(h.drag.on,false);assert.equal(h.captured.size,0);
  }
});

test('a tutorial that opens during dragging still releases pointer capture',()=>{
  const tutorial={phase:null},h=casinoPointerHarness(tutorial);h.emit('pointerdown');
  tutorial.phase='cutscene';h.emit('pointerup');
  assert.equal(h.drag.on,false);assert.equal(h.captured.size,0);
});

test('home decor room preview: dragging the game screen turns the room view, not the shop camera',()=>{
  const turns=[],h=casinoPointerHarness(null,{drag:(...delta)=>turns.push(delta)});
  h.emit('pointerdown');h.emit('pointermove',{clientX:150,clientY:100});
  assert.deepEqual(turns,[[30,10]]);
  assert.equal(h.deltas.length,0);
  assert.equal(h.captured.has(7),true);
  h.emit('pointerup');
  assert.equal(h.drag.on,false);assert.equal(h.captured.size,0);
});
