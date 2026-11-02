import {finishRoofAssembly} from './helpers/constructionRoof.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createLab,labStage,labTotalJobs,labInteract,labPad,labTarget,labStep,labGroundHeight,labDrop,labWorkProgress} from '../src/game/constructionLabRules.js';
import {labMastery,labReward,recordLabClear,loadLabMastery,LAB_MASTERY_KEY} from '../src/game/constructionLabMastery.js';
import {labTaskView} from '../src/game/constructionLabPresentation.js';
import {labWorkMarkerText} from '../src/game/constructionLabWorkMarker.js';
import {labBuildingProgress} from '../src/game/constructionLabBuildView.js';
import {buildLabArena} from '../src/game/constructionLabArena.js';
import {buildLabInstalled} from '../src/game/constructionLabVisuals.js';
import {LAB_ROUNDNESS,LAB_FOUNDATION_TOP,labColumnPosition} from '../src/game/constructionLabGeometry.js';
import {labSteelObstacles} from '../src/game/constructionCargoCollision.js';
import {createCrane,CRANE_PIVOT} from '../src/game/constructionCrane.js';

test('숙련도는 2개 운반·유리 판정 확대 후 공정당 3회 → 2회 → 1회로 성장한다',()=>{
  assert.equal(labMastery(0).pickup,1);assert.equal(labMastery(1).pickup,2);
  assert.equal(labMastery(3).glassWidth,.22);
  for(const [clears,jobs] of [[0,3],[1,3],[2,2],[3,2],[5,2],[6,2],[7,1],[15,1]]){
    const s=createLab(false,clears);assert.equal(labTotalJobs(s),jobs*3+1);
    for(let stage=0;stage<4;stage++){
      s.stage=stage;assert.equal(labStage(s).jobs,stage===3?1:jobs);
      for(let built=0;built<labStage(s).jobs;built++){s.built=built;assert.ok(Number.isFinite(labPad(s).x));assert.ok(Number.isFinite(labTarget(s).y));}
    }
  }
});

test('모든 숙련도에서 네 공정을 끝까지 플레이하면 전체 진행률과 외형이 함께 100%가 된다',()=>{
  for(const clears of [0,6,15]){
    const s=createLab(false,clears),expected=labTotalJobs(s);let previous=0;
    for(let job=0;job<expected;job++){
      s.player={...labPad(s)};s.stock=labStage(s).cost;assert.equal(labInteract(s),true);
      finishRoofAssembly(s);
      if(labStage(s).method==='tamp')for(let t=0;t<30;t++)labStep(s,.05,{work:true});
      else if(labStage(s).method==='bolt'){
        let ticks=0;while(s.manual&&ticks++<1000){labStep(s,.05);if(s.manual&&labWorkProgress(s)>s.manual.zone.start+.005&&labWorkProgress(s)<s.manual.zone.end-.005)labDrop(s);}
        assert.ok(ticks<1000);
      }else{
        const goal=labTarget(s),x=goal.x-CRANE_PIVOT.x,z=goal.z-CRANE_PIVOT.z;
        s.crane={...createCrane(labPad(s)),angle:Math.atan2(z,x),radius:Math.hypot(x,z),height:goal.y+.5,loaded:true};
        assert.equal(labDrop(s),true);for(let t=0;t<16;t++)labStep(s,.05);
      }
      const progress=labBuildingProgress(s);assert.ok(progress>previous);previous=progress;
      assert.equal(s.total,job+1);
    }
    assert.equal(s.done,true);assert.equal(labBuildingProgress(s),1);assert.equal(labTaskView(s).progress,1);
  }
});

test('완공 보상은 품질에 따라 300~450냥이고 한 번만 저장되며 연습·미리보기·중도 종료는 제외한다',()=>{
  const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  const s=createLab();assert.equal(labReward(s).total,0);assert.equal(recordLabClear(s,storage),null);
  Object.assign(s,{done:true,perfect:12,good:0,misses:0});assert.equal(labReward(s).total,450);
  const result=recordLabClear(s,storage);assert.equal(result.coins,450);assert.equal(recordLabClear(s,storage),null);
  assert.equal(loadLabMastery(storage).coins,450);
  const next=createLab(false,1);Object.assign(next,{done:true,perfect:0,good:12});
  assert.equal(labReward(next).total,300);assert.equal(recordLabClear(next,storage).coins,750);
  for(const key of ['practice','preview']){const p={...s,masteryAwarded:false,[key]:true};assert.equal(labReward(p).total,0);assert.equal(recordLabClear(p,storage),null);}
  storage.setItem(LAB_MASTERY_KEY,JSON.stringify({version:1,clears:3}));assert.equal(loadLabMastery(storage).coins,0);
  storage.setItem(LAB_MASTERY_KEY,JSON.stringify({version:1,clears:3,coins:-8}));assert.equal(loadLabMastery(storage).coins,0);
  const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
  const fallback=recordLabClear({...s,masteryAwarded:false,masteryCoins:450},blocked);assert.equal(fallback.saved,false);assert.equal(fallback.coins,900);
});

test('완공 모델은 더 둥근 비율이고 첫 철골부터 기초에 닿으며 충돌도 같은 위치에 있다',()=>{
  const arena=buildLabArena();
  try{
    assert.equal(arena.root.getObjectByName('seoul-arena').scale.z,LAB_ROUNDNESS);
    const columns=arena.pieces.filter(p=>p.object.name==='lab-grounded-column');
    for(const built of [1,2,3]){
      arena.update(labBuildingProgress({stage:1,built}),[],10);arena.root.updateMatrixWorld(true);
      for(const {object} of columns.filter(p=>p.object.visible)){
        const bounds=new THREE.Box3().setFromObject(object);assert.ok(Math.abs(bounds.min.y-LAB_FOUNDATION_TOP)<1e-6);
      }
    }
    const p=labColumnPosition(0),box=labSteelObstacles(1).find(b=>Math.abs(b.x-p.x)<1e-6&&Math.abs(b.z-p.z)<1e-6);
    assert.ok(Math.abs(box.y0-LAB_FOUNDATION_TOP)<1e-7);
    for(const y of [1.45,2.2,2.9]){
      const frame=buildLabInstalled(1,y);frame.position.y=y;
      const bounds=new THREE.Box3().setFromObject(frame);assert.ok(Math.abs(bounds.min.y-(LAB_FOUNDATION_TOP-.03))<1e-6);
      frame.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
    }
  }finally{arena.dispose();}
});

test('발판 측면과 계단 중간으로 진입해 위로 순간 이동할 수 없고 정면 계단은 통과한다',()=>{
  const s=createLab();s.stage=2;
  s.player={x:3.1,z:.8};labStep(s,.05,{walkX:-1});assert.equal(s.player.x,3.1);assert.equal(labGroundHeight(s),0);
  s.player={x:1.2,z:1.5};labStep(s,.05,{walkX:-1});assert.equal(s.player.x,1.2);assert.equal(labGroundHeight(s),0);
  s.player={x:0,z:3.6};for(let i=0;i<16;i++)labStep(s,.05,{walkZ:-1});assert.ok(labGroundHeight(s)>.8);
});

test('콘크리트 납품이 끝나면 표식·버튼·안내 문구가 E 유지 작업을 알려 준다',()=>{
  const s=createLab();s.player={...labPad(s)};s.carry=['concrete','concrete'];labInteract(s);
  assert.equal(s.message,'E를 유지해 작업 진행');assert.match(labTaskView(s).action,/E를 유지해 작업 진행/);
  assert.match(labWorkMarkerText(s,labStage(s)),/E를 유지해 작업 진행/);
});
