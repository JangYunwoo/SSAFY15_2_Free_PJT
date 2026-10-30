import test from 'node:test';
import assert from 'node:assert/strict';
import {resetLabMasteryXP,loadLabMastery,LAB_MASTERY_KEY} from '../src/game/constructionLabMastery.js';
import {createLab,labStage} from '../src/game/constructionLabRules.js';

test('경험치만 0으로 초기화하고 완공 횟수·냥을 보존하며 재접속 후 기본 능력을 복원한다',()=>{
  const data=new Map([[LAB_MASTERY_KEY,JSON.stringify({version:1,clears:9,xp:1700,coins:3500})]]),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  assert.equal(loadLabMastery(storage).jobs,1);
  const reset=resetLabMasteryXP(storage);assert.equal(reset.xp,0);assert.equal(reset.level,0);assert.equal(reset.clears,9);assert.equal(reset.coins,3500);
  const loaded=loadLabMastery(storage);assert.equal(loaded.xp,0);assert.equal(loaded.pickup,1);assert.equal(loaded.glassWidth,.16);
  assert.equal(labStage(createLab(false,loaded.clears,loaded.xp)).jobs,3);
});
test('저장에 실패하면 초기화 성공으로 표시하지 않는다',()=>{
  assert.equal(resetLabMasteryXP(null),null);
  assert.equal(resetLabMasteryXP({getItem(){return null;},setItem(){throw Error('blocked');}}),null);
});
