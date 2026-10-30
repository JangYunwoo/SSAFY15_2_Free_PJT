import test from 'node:test';
import assert from 'node:assert/strict';
import {labMastery,labMasteryGain} from '../src/game/constructionLabMastery.js';
import {constructionSubmission} from '../src/game/constructionSoloSession.js';

function progress(quality){
  let xp=0;const runs=[];
  for(let clears=0;clears<7;clears++){
    const before=labMastery(clears,xp),perfect=Math.floor((before.jobs*3+1)*quality);
    const state={done:true,stage:3,built:1,total:before.jobs*3+1,masteryClears:clears,masteryXP:xp,perfect,good:before.jobs*4+1-perfect,misses:0};
    constructionSubmission(state);xp+=labMasteryGain(state).total;
    runs.push(labMastery(clears+1,xp));
  }
  return runs;
}
test('첫 완공 후 2개 운반, 둘째 완공 후 공정 2회가 GOOD·혼합·PERFECT 모두 동일하다',()=>{
  for(const quality of [0,.25,.5,.75,1]){
    const runs=progress(quality);
    assert.equal(runs[0].pickup,2);assert.equal(runs[0].jobs,3);
    assert.equal(runs[1].jobs,2);
  }
});
test('최고 숙련도는 PERFECT 위주 5판, 혼합 6판, GOOD 위주 7판이다',()=>{
  for(const [quality,expected] of [[1,5],[.5,6],[0,7]]){
    const runs=progress(quality),reached=runs.findIndex(run=>run.level===5)+1;
    assert.equal(reached,expected);assert.equal(runs[expected-1].jobs,1);
    assert.ok(runs.slice(0,expected-1).every(run=>run.level<5));
  }
  for(const [xp,jobs] of [[99,3],[100,3],[199,3],[200,2],[699,2],[700,1]])assert.equal(labMastery(0,xp).jobs,jobs);
});
