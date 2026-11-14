import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputCorrection } from '../src/vehicle/inputCorrection.js';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
const success={jobId:'job',status:'SUCCEEDED',outputFileId:'corrected',previewUrl:'/preview'};
const make=overrides=>createInputCorrection({drawings:[{blob:new Blob(['source']),viewRole:'FRONT'}],upload:async()=>({fileId:'original'}),create:async()=>success,get:async()=>success,cancel:async()=>{},key:()=> 'key',wait:async()=>{},...overrides});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
test('user explicitly selects the original or correction; repeat correction reuses original',async()=>{
  let uploads=0;const requests=[];
  const session=make({upload:async()=>{uploads++;return {fileId:'original'};},create:async body=>{requests.push(body);return success;}});
  assert.equal(await session.correct(0),true);assert.equal(session.selected()[0].fileId,'original');
  session.select(0,true);assert.equal(session.selected()[0].fileId,'corrected');
  session.select(0,false);assert.equal(session.selected()[0].fileId,'original');
  await session.correct(0);assert.equal(uploads,1);
  assert.deepEqual(requests,[{fileId:'original',requestKey:'key'},{fileId:'original',requestKey:'key'}]);
});
test('double click is single flight and a busy session cannot submit',async()=>{
  const wait=deferred();let calls=0;const session=make({create:async()=>{calls++;return wait.promise;}});
  const first=session.correct(0);assert.equal(await session.correct(0),false);
  assert.equal(session.selected(),null);assert.equal(session.select(0,true),false);
  wait.resolve(success);await first;assert.equal(calls,1);
});
test('input/mode disposal cancels a late job and suppresses its response',async()=>{
  const wait=deferred(),cancelled=[];const session=make({create:()=>wait.promise,cancel:async id=>cancelled.push(id)});
  const pending=session.correct(0);await Promise.resolve();session.dispose();wait.resolve(success);
  assert.equal(await pending,false);assert.deepEqual(cancelled,['job']);assert.deepEqual(session.get().items,{});assert.equal(session.selected(),null);
});
test('failures preserve original; account switch suppresses a late result',async()=>{
  for(const status of ['FAILED','TIMEOUT','CANCELLED','SUCCEEDED']) {
    const session=make({create:async()=>({jobId:'job',status})});
    assert.equal(await session.correct(0),false);assert.deepEqual(session.get().items,{});
    assert.equal(session.selected()[0].fileId,'original');assert.equal(session.get().busy,false);
  }
  let current=true;const wait=deferred();const session=make({isCurrent:()=>current,get:()=>wait.promise,create:async()=>({jobId:'job',status:'RUNNING'})});
  const pending=session.correct(0);await new Promise(r=>setImmediate(r));current=false;wait.resolve(success);
  assert.equal(await pending,false);assert.equal(session.selected(),null);assert.deepEqual(session.get().items,{});
});

// @covers frontend/src/components/GameInputConfirm.jsx
test('rendered multiview confirmation requires user identity confirmation; ready original alone stays usable',async()=>{
  const vite=await createServer({server:{middlewareMode:true},appType:'custom',logLevel:'silent'});
  try {
    const {default:Confirm}=await vite.ssrLoadModule('/src/components/GameInputConfirm.jsx');
    const ask={mode:'GAME_DESIGN',drawings:[{blob:new Blob(['one'])}],url:'/front'};
    const props={ask,generationAvailable:true,coins:100,cost:0,onConfirm:()=>{},onCancel:()=>{}};
    const single=renderToStaticMarkup(React.createElement(Confirm,props));
    assert.doesNotMatch(single,/class="btn green big" disabled/);
    const both=renderToStaticMarkup(React.createElement(Confirm,{...props,ask:{...ask,drawings:[...ask.drawings,...ask.drawings],sideUrl:'/side'}}));
    assert.match(both,/type="checkbox"/);
    assert.match(both,/class="btn green big" disabled/);
    assert.match(both,/src="\/front"/);assert.match(both,/src="\/side"/);
    const offline=renderToStaticMarkup(React.createElement(Confirm,{...props,generationAvailable:false,onRefreshAvailability:()=>{}}));
    assert.match(offline,/class="btn green big" disabled/);
    assert.match(offline,/지금은 생성 요청을 보내지 않습니다/);
    assert.match(offline,/생성 가능 상태 다시 확인/);
    assert.match(offline,/src="\/front"/);
  } finally {await vite.close();}
});
