import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoofAssembly,moveRoofPiece,rotateRoofPiece,lockRoofPiece,roofPanelPath,ROOF_BOARD} from '../src/game/constructionRoofAssembly.js';
import {createLab,labStage,labTotalJobs,labInteract,labPad,labLockRoof,labStep,labDrop,labTarget} from '../src/game/constructionLabRules.js';
import {labMastery,labMasteryGain,loadLabMastery,recordLabClear,LAB_MASTERY_KEY} from '../src/game/constructionLabMastery.js';
import {labBuildingProgress} from '../src/game/constructionLabBuildView.js';
import {finishRoofAssembly} from './helpers/constructionRoof.js';
import {CRANE_PIVOT} from '../src/game/constructionCrane.js';

test('패널은 위치·회전을 모두 맞춰야 잠기고 정밀도에 따라 PERFECT/GOOD을 판정한다',()=>{
  const roof=createRoofAssembly(3);
  assert.equal(lockRoofPiece(roof,0),null);moveRoofPiece(roof,0,roof.pieces[0].targetX,roof.pieces[0].targetY);assert.equal(lockRoofPiece(roof,0),null);
  rotateRoofPiece(roof,0,-60);assert.equal(lockRoofPiece(roof,0),'PERFECT');assert.equal(lockRoofPiece(roof,0),null);
  assert.equal(moveRoofPiece(roof,0,1,1),false);assert.equal(rotateRoofPiece(roof,0,15),false);
  moveRoofPiece(roof,1,roof.pieces[1].targetX+20,roof.pieces[1].targetY);rotateRoofPiece(roof,1,-50);assert.equal(lockRoofPiece(roof,1),'GOOD');
  moveRoofPiece(roof,2,roof.pieces[2].targetX,roof.pieces[2].targetY);rotateRoofPiece(roof,2,300);assert.equal(lockRoofPiece(roof,2),'PERFECT');
  assert.equal(roof.ready,true);assert.equal(roof.active,false);assert.equal(lockRoofPiece(roof,2),null);
});

test('잘못된 입력·판정 실패는 자재나 점수를 소모하지 않고 패널을 계속 조정할 수 있다',()=>{
  assert.equal(moveRoofPiece(null,0,1,1),false);assert.equal(rotateRoofPiece(null,0,1),false);assert.equal(lockRoofPiece(null,0),null);
  const r=createRoofAssembly(99);assert.equal(r.pieces.length,3);
  assert.equal(moveRoofPiece(r,99,0,0),false);assert.equal(moveRoofPiece(r,0,NaN,0),false);assert.equal(rotateRoofPiece(r,0,Infinity),false);
  moveRoofPiece(r,0,-100,1000);assert.equal(r.pieces[0].x,40);assert.equal(r.pieces[0].y,380);
  for(const count of [1,2,3])assert.match(roofPanelPath(count),/^M /);
  const s=createLab();s.stage=3;s.stock=2;s.player={...labPad(s)};assert.equal(labInteract(s),false);assert.equal(s.roofAssembly,null);
  s.stock=3;labInteract(s);const before=s.score;assert.equal(labLockRoof(s,0),false);assert.equal(s.stock,3);assert.equal(s.score,before);
  const player={...s.player};labStep(s,.05,{walkX:1,hookX:1});assert.deepEqual(s.player,player);assert.equal(s.crane,null);
});

test('모든 숙련도와 1·2인 모드에서 조립 완료 후 지붕 한 번 설치로 완공하며 미스 시 조립은 유지된다',()=>{
  for(const duo of [false,true])for(const clears of [0,6,15]){
    const s=createLab(duo,clears);s.stage=3;s.total=labTotalJobs(s)-1;s.stock=3;s.player={...labPad(s)};
    s.operating=true;assert.equal(labDrop(s),false);assert.equal(s.stock,3);s.operating=false;
    assert.equal(labInteract(s),true);assert.equal(s.roofAssembly.pieces.length,labMastery(clears).jobs);
    assert.equal(labStage(s).jobs,1);assert.equal(labDrop(s),false);assert.equal(labBuildingProgress(s),.82);
    finishRoofAssembly(s);assert.equal(s.stock,0);assert.equal(s.crane.loaded,true);
    const perfect=s.perfect;assert.equal(labLockRoof(s,0),false);assert.equal(s.perfect,perfect);
    const target=labTarget(s),x=target.x-CRANE_PIVOT.x,z=target.z-CRANE_PIVOT.z;
    Object.assign(s.crane,{angle:Math.atan2(z,x),radius:Math.hypot(x,z),height:target.y+.5});
    assert.equal(labDrop(s),true);for(let i=0;i<16;i++)labStep(s,.05);
    assert.equal(s.done,true);assert.equal(s.built,1);assert.equal(s.total,labTotalJobs(s));assert.equal(labDrop(s),false);
  }
});

test('지붕 미스 후에는 같은 조립 지붕을 재사용하고 자재나 PERFECT를 복제하지 않는다',()=>{
  const s=createLab();s.stage=3;s.stock=3;finishRoofAssembly(s);const perfect=s.perfect;
  s.crane.height=labTarget(s).y+.5;assert.equal(labDrop(s),true);for(let i=0;i<16;i++)labStep(s,.05);
  assert.equal(s.done,false);assert.equal(s.misses,1);assert.equal(s.stock,3);assert.equal(s.roofAssembly.ready,true);
  assert.equal(labDrop(s),true);assert.equal(s.stock,0);assert.equal(s.perfect,perfect);
});

test('PERFECT가 많을수록 숙련 XP가 늘고 기존 완공 기록·잔액은 보존되며 중복 지급하지 않는다',()=>{
  const old={version:1,clears:3,coins:900},data=new Map([[LAB_MASTERY_KEY,JSON.stringify(old)]]),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  assert.equal(loadLabMastery(storage).xp,300);assert.equal(loadLabMastery(storage).coins,900);
  const good={...createLab(false,3),done:true,perfect:0,good:10};
  const perfect={...good,perfect:10,good:0};assert.equal(labMasteryGain(good).total,100);assert.equal(labMasteryGain(perfect).total,150);
  const result=recordLabClear(perfect,storage);assert.equal(result.xp,450);assert.equal(result.gain.bonus,50);
  assert.equal(loadLabMastery(storage).xp,450);assert.equal(recordLabClear(perfect,storage),null);
  assert.equal(labMastery(1,600).jobs,2);assert.equal(createLab(false,1,1500).masteryXP,1500);
  for(const key of ['practice','preview'])assert.equal(labMasteryGain({...good,[key]:true}).total,0);
  assert.equal(labMasteryGain(createLab()).total,0);assert.equal(labMastery(3,-1).xp,300);
  const state=createLab(false,0,600);assert.equal(labTotalJobs(state),7);state.stage=3;assert.equal(labStage(state).jobs,1);
});
