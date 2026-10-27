import test from 'node:test';
import assert from 'node:assert/strict';
import { constructionView,timingProgress,panelView } from '../src/game/coopRules.js';
import { workshopActions,workshopTarget } from '../src/game/coopWorkshopRules.js';
import { buildCoopDome } from '../src/game/coopDome.js';
import { CoopSites } from '../src/game/coop.js';

test('두 단계 외형은 시공에서 지붕 설치로 이어지고 성공 때만 완공한다',()=>{
  const state={status:'PLAYING',skillGame:true,goal:3,assembled:2,phase:'ROOF',roofProgress:.5};
  const view=constructionView(state,100);assert.ok(Math.abs(view.progress-.91)<1e-6);assert.equal(view.roofProgress,.5);
  assert.equal(constructionView({...state,roofProgress:0},100).progress,.82);
  assert.equal(constructionView({...state,status:'FINISHED',outcome:'SUCCESS',assembled:3,resetAt:200},100).complete,true);
  assert.equal(constructionView({...state,status:'FINISHED',resetAt:0},100).progress,0);
});

test('타이밍 게이지는 서버 시각을 보정하고 판정 완료한 작업은 숨긴다',()=>{
  const slot={by:'a',since:1000,timingMs:4000,hit:false};
  assert.equal(timingProgress(slot,500,2500),.5);assert.equal(timingProgress(slot,0,9000),1);
  const state={players:[{playerId:'a'}],slots:[slot]};
  assert.equal(panelView(state,'a',500,2500).timingSlot,slot);
  slot.hit=true;assert.equal(panelView(state,'a',500,2500).timingSlot,null);
});

test('지붕 단계에는 자재 대신 지붕 작업 지점으로 안내한다',()=>{
  const s={status:'PLAYING',phase:'ROOF',siteX:0,siteZ:0,players:[{playerId:'a',online:true,left:'NONE',carry:0}],
    slots:[{slot:0,x:0,z:2.65,stock:0,required:0}],materials:[{id:1,x:3,z:3}]};
  assert.equal(workshopActions(s,'a').length,1);assert.equal(workshopTarget(s,'a',{x:0,z:11}).kind,'coopAssemble');
});

test('키를 뗄 때 타이밍 조립은 유지하고 지붕 올리기와 강제 취소는 멈춘다',()=>{
  const coop=Object.create(CoopSites.prototype),sent=[];
  coop.net={send:m=>sent.push(m)};coop.publish=()=>{};coop.session={sessionId:'s',skillGame:true,phase:'BUILD'};coop.hold={slot:0};
  coop.release(true);assert.ok(coop.hold);assert.equal(sent.length,0);
  coop.release();assert.equal(coop.hold,null);assert.equal(sent[0].t,'coop.assembleCancel');
  coop.hold={slot:0};coop.session.phase='ROOF';coop.release(true);assert.equal(coop.hold,null);
});

test('지붕 부품만 함께 내려와 제자리에 맞춰지고 종료하면 다시 초기화된다',()=>{
  const dome=buildCoopDome();dome.update(.82,[],1,false,[],0);
  const roof=dome.pieces.filter(p=>p.roof);assert.ok(roof.length>0);
  for(const part of roof)assert.ok(Math.abs(part.object.position.y-part.y-1.2)<1e-6);
  dome.update(.91,[],2,false,[],.5);for(const part of roof)assert.ok(Math.abs(part.object.position.y-part.y-.6)<1e-6);
  dome.update(0,[],3);assert.ok(dome.pieces.every(p=>!p.object.visible));dome.dispose();
});
