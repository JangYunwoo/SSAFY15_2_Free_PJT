import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activityBeatKey,heartbeatOf} from '../telemetry.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
test('activity observations change for activity, phase and duty without requiring movement',()=>{
  const life={state:'fishing'},tracker={current:{activity:'fishing'}};
  const first=activityBeatKey({life,tracker});assert.equal(first,activityBeatKey({life,tracker}));
  life.state='toMarket';assert.notEqual(first,activityBeatKey({life,tracker}));
  tracker.current={activity:'sell'};assert.notEqual(first,activityBeatKey({life,tracker}));
  assert.notEqual(activityBeatKey({life,tracker}),activityBeatKey({life,tracker,away:true}));
  assert.equal(activityBeatKey({}), 'idle:free:false');
});
test('heartbeat carries an issued fencing token; legacy observations stay untrusted',()=>{
  assert.equal(heartbeatOf({fencingToken:42}).fencingToken,42);
  assert.equal(heartbeatOf({}).fencingToken,undefined);
  assert.equal(heartbeatOf({fencingToken:-1}).fencingToken,undefined);
});
test('actual runner heartbeat loop sends no observation after lease loss, including repeated loss',async()=>{
  const src=readFileSync(new URL('../runner.mjs',import.meta.url),'utf8');
  const method=src.slice(src.indexOf('  async heartbeatLoop() {'),src.indexOf('  /** 요청량 계측',src.indexOf('  async heartbeatLoop() {')));
  for(const alreadyLost of [false,true]){
    let sleeps=0,posts=0;
    const runner={stopped:false,csrf:true,online:true,leaseLost:alreadyLost,lease:{renew:async()=>false},http:()=>posts++};
    const loop=runInNewContext('({'+method+'}).heartbeatLoop',{sleep:async()=>{if(++sleeps>=2)runner.stopped=true;},rand:()=>1,SPEEDUP:1,log(){},WebSocket:{OPEN:1}});
    await loop.call(runner);assert.equal(posts,0);assert.equal(runner.leaseLost,true);
  }
});
