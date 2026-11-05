import test from 'node:test';
import assert from 'node:assert/strict';
import { panelView,constructionView } from '../src/game/coopRules.js';
import { constructionLesson,constructionAward } from '../src/game/coopTutorial.js';
import { i18n } from '../src/i18n.js';
i18n.set('ko');
import { workshopActions, workshopActivity } from '../src/game/coopWorkshopRules.js';

test('근무 선택과 개인 급여는 서버 값을 유지하고 방장만 선택 권한을 갖는다',()=>{
  const s={shiftMinutes:3,hostId:'a',shiftPlans:[{minutes:3,pay:330}],players:[{playerId:'a',earnedBase:50,projectedPay:55}]};
  const view=panelView(s,'a',0);assert.equal(view.host,true);assert.equal(view.shiftMinutes,3);assert.equal(view.me.earnedBase,50);
  assert.equal(panelView(s,'b',0).host,false);assert.deepEqual(view.shiftPlans,s.shiftPlans);
});
test('한 건물 완공 뒤 감상해도 다음 건물을 다시 짓지 않고 근무 정산을 기다린다',()=>{
  const s={status:'PLAYING',skillGame:true,shiftMinutes:1,phase:'CELEBRATE',goal:3,assembled:3,resetAt:10000,completedRounds:1};
  assert.equal(constructionView(s,5000).complete,true);assert.equal(panelView(s,'a',1000,5000).tourLeft,4);
  assert.equal(constructionLesson(s).id,'complete');assert.deepEqual(workshopActions(s,'a'),[]);
  assert.equal(constructionView(s,15000).complete,true);assert.equal(panelView(s,'a',0,15000).tourLeft,0);
  assert.doesNotMatch(constructionLesson(s).text,/다음 작업이 이어/);
});

test('서버 공정 진행을 그대로 표시하고 건물 전체 진행도는 단계 전환에서 줄지 않는다',()=>{
  const s={status:'PLAYING',skillGame:true,shiftMinutes:5,phase:'BUILD',goal:31,assembled:4,buildStages:['기초','골조'],buildStage:{index:0,count:8,name:'기초',completed:4,total:5},players:[]};
  const before=constructionView(s).progress;
  s.assembled=5;s.buildStage={index:1,count:8,name:'지하 설비',completed:0,total:4};
  const v=panelView(s,'a',0);assert.equal(v.buildStage.name,'지하 설비');assert.equal(v.buildStage.index,1);
  assert.equal(v.buildStages,s.buildStages);assert.ok(v.progress>before);
  assert.match(constructionLesson({...v,me:{assembled:5}}).title,/2\/8 · 지하 설비/);
  assert.match(constructionLesson({...v,me:{assembled:5}}).text,/4회/);
});

test('완공 카메라는 한 번만 재생하고 이후 이동은 허용하되 추가 시공은 금지한다',()=>{
  const s={status:'PLAYING',phase:'CELEBRATE',resetAt:10000,tourEndsAt:10000,materials:[{id:1}],slots:[{slot:0,by:null}],players:[{playerId:'a',online:true,left:'NONE',carry:2}]};
  assert.deepEqual(workshopActivity(s,9999,true),{canMove:false,touring:true});
  assert.deepEqual(workshopActivity(s,10000,true),{canMove:true,touring:false});
  assert.equal(workshopActivity(s,11000,false).canMove,false);assert.deepEqual(workshopActions(s,'a'),[]);
  s.status='FINISHED';s.outcome='SHIFT_COMPLETE';assert.deepEqual(workshopActivity(s,11000,true),{canMove:false,touring:false});
});
test('근무 종료는 튜토리얼 완료 안내로 넘어가고 실제 작업이 있어야 별 평가를 보여준다',()=>{
  const s={status:'FINISHED',skillGame:true,shiftMinutes:5,outcome:'SHIFT_COMPLETE',players:[{perfect:2,completedUnits:4}]};
  assert.equal(constructionLesson(s).title,'근무 완료!');assert.equal(constructionAward(s).stars,3);
  s.players=[{perfect:0,completedUnits:0}];assert.equal(constructionAward(s),null);
});
