import test from 'node:test';
import assert from 'node:assert/strict';
import { panelView,constructionView } from '../src/game/coopRules.js';
import { constructionLesson,constructionAward } from '../src/game/coopTutorial.js';
import { workshopActions } from '../src/game/coopWorkshopRules.js';

test('근무 선택과 개인 급여는 서버 값을 유지하고 방장만 선택 권한을 갖는다',()=>{
  const s={shiftMinutes:3,hostId:'a',shiftPlans:[{minutes:3,pay:330}],players:[{playerId:'a',earnedBase:50,projectedPay:55}]};
  const view=panelView(s,'a',0);assert.equal(view.host,true);assert.equal(view.shiftMinutes,3);assert.equal(view.me.earnedBase,50);
  assert.equal(panelView(s,'b',0).host,false);assert.deepEqual(view.shiftPlans,s.shiftPlans);
});
test('중간 완공 감상은 근무를 끝내지 않고 다음 작업 대기 시간을 보여준다',()=>{
  const s={status:'PLAYING',skillGame:true,shiftMinutes:1,phase:'CELEBRATE',goal:3,assembled:3,resetAt:10000,completedRounds:1};
  assert.equal(constructionView(s,5000).complete,true);assert.equal(panelView(s,'a',1000,5000).cycleLeft,4);
  assert.equal(constructionLesson(s).id,'next');assert.deepEqual(workshopActions(s,'a'),[]);
});
test('근무 종료는 튜토리얼 완료 안내로 넘어가고 실제 작업이 있어야 별 평가를 보여준다',()=>{
  const s={status:'FINISHED',skillGame:true,shiftMinutes:5,outcome:'SHIFT_COMPLETE',players:[{perfect:2,completedUnits:4}]};
  assert.equal(constructionLesson(s).title,'근무 완료!');assert.equal(constructionAward(s).stars,3);
  s.players=[{perfect:0,completedUnits:0}];assert.equal(constructionAward(s),null);
});
