import test from 'node:test';
import assert from 'node:assert/strict';
import {BattlePointerLock,lockedBattleMotion,chordedBattleButton} from '../src/game/minigames/battlePointerLock.js';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setup(request=()=>Promise.resolve()) {
  const doc=new EventTarget(),calls=[],changes=[],errors=[];let allowed=true;
  const canvas={ownerDocument:doc,requestPointerLock:(...args)=>{calls.push(args);return request(...args);}};
  doc.pointerLockElement=null;doc.exitPointerLock=()=>{doc.pointerLockElement=null;doc.dispatchEvent(new Event('pointerlockchange'));};
  const control=new BattlePointerLock(canvas,{allowed:()=>allowed,onChange:v=>changes.push(v),onFailure:e=>errors.push(e)});
  const acquire=()=>{doc.pointerLockElement=canvas;doc.dispatchEvent(new Event('pointerlockchange'));};
  return {doc,canvas,calls,changes,errors,control,acquire,disallow:()=>{allowed=false;}};
}
test('no-button mousemove rotates, unlocked input and pointermove duplicates are ignored',()=>{
  assert.deepEqual(lockedBattleMotion({type:'mousemove',movementX:90,movementY:-30,buttons:0},true),{dx:90,dy:-30});
  assert.equal(lockedBattleMotion({type:'pointermove',movementX:90,movementY:-30,buttons:0},true),null);
  assert.equal(lockedBattleMotion({type:'mousemove',movementX:90,movementY:-30,buttons:1},false),null);
});
test('request is synchronous, deduplicated, and remains pending until the browser capture event',async()=>{
  const h=setup();h.control.request();h.control.request();assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0],[{unadjustedMovement:true}]);
  await flush();assert.equal(h.control.locked,false);assert.ok(h.control.pending);assert.deepEqual(h.changes,[]);
  h.acquire();assert.equal(h.control.locked,true);assert.equal(h.control.pending,null);assert.deepEqual(h.changes,[true]);h.control.dispose();
});
test('unsupported raw input retries normal lock once without entering drag mode',async()=>{
  let call=0;const h=setup(()=>++call===1?Promise.reject(Object.assign(new Error(),{name:'NotSupportedError'})):Promise.resolve());
  h.control.request(true);await flush();assert.equal(h.calls.length,2);assert.deepEqual(h.calls[1],[]);assert.equal(h.control.mode,'standard');assert.equal(h.errors.length,0);
  h.acquire();assert.equal(h.control.locked,true);h.control.dispose();
});
test('denied capture reports failure, never pretends capture or repeats without another click',async()=>{
  const h=setup(()=>Promise.reject(Object.assign(new Error('denied'),{name:'NotAllowedError'})));
  h.control.request();await flush();assert.equal(h.calls.length,1);assert.equal(h.errors.length,1);assert.equal(h.control.locked,false);assert.equal(h.control.pending,null);
  h.control.request(false);await flush();assert.equal(h.calls.length,2);h.control.dispose();
});
test('release cancels outstanding rejection so it cannot reacquire after a menu opens',async()=>{
  let reject;const h=setup(()=>new Promise((_,r)=>{reject=r;}));h.control.request();h.control.release();reject(Object.assign(new Error(),{name:'NotSupportedError'}));
  await flush();assert.equal(h.calls.length,1);assert.equal(h.errors.length,0);assert.equal(h.control.pending,null);h.control.dispose();
});
test('late acquisition after leaving play is released and cannot take menu input',()=>{
  const h=setup();h.control.request();h.disallow();h.acquire();assert.equal(h.control.locked,false);assert.equal(h.doc.pointerLockElement,null);h.control.dispose();
});
test('legacy void API errors clear pending and disposal removes event listeners',()=>{
  const h=setup(()=>undefined);h.control.request(false);h.doc.dispatchEvent(new Event('pointerlockerror'));assert.equal(h.errors.length,1);assert.equal(h.control.pending,null);
  h.control.dispose();const count=h.changes.length;h.acquire();assert.equal(h.changes.length,count);
});
test('synchronous unsupported options and ordinary capture release have defined recovery',()=>{
  const h=setup(options=>{if(options)throw new TypeError('unsupported options');});h.control.request(true);assert.equal(h.calls.length,2);h.acquire();h.control.release();
  assert.deepEqual(h.changes,[true,false]);assert.equal(h.control.locked,false);h.control.dispose();
});
test('a browser that never acknowledges capture times out without pretending lock and permits an explicit retry',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});let reject;
  const h=setup(()=>new Promise((_,r)=>{reject=r;}));h.control.request();t.mock.timers.tick(2000);
  assert.equal(h.control.locked,false);assert.equal(h.control.pending,null);assert.equal(h.errors[0].name,'TimeoutError');assert.equal(h.calls.length,1);
  reject(Object.assign(new Error(),{name:'NotSupportedError'}));await flush();assert.equal(h.calls.length,1);
  h.control.request(false);assert.equal(h.calls.length,2);h.acquire();t.mock.timers.tick(3000);assert.equal(h.control.locked,true);assert.equal(h.errors.length,1);h.control.dispose();
});
test('a fulfilled request without a capture event also expires; release and disposal cancel its deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const h=setup();h.control.request();await flush();t.mock.timers.tick(2000);assert.equal(h.errors.length,1);assert.equal(h.control.locked,false);
  h.control.request();h.control.release();t.mock.timers.tick(3000);assert.equal(h.errors.length,1);h.control.request();h.control.dispose();t.mock.timers.tick(3000);assert.equal(h.errors.length,1);
});

test('chorded buttons (aim held, then fire) arrive as pointermove and are turned into press/release',()=>{
  assert.deepEqual(chordedBattleButton({type:'pointermove',button:0,buttons:3}),{button:0,down:true});
  assert.deepEqual(chordedBattleButton({type:'pointermove',button:0,buttons:2}),{button:0,down:false});
  assert.deepEqual(chordedBattleButton({type:'pointermove',button:2,buttons:3}),{button:2,down:true});
  assert.deepEqual(chordedBattleButton({type:'pointermove',button:2,buttons:1}),{button:2,down:false});
  assert.equal(chordedBattleButton({type:'pointermove',button:-1,buttons:3}),null);
  assert.equal(chordedBattleButton({type:'mousemove',button:0,buttons:1}),null);
});
