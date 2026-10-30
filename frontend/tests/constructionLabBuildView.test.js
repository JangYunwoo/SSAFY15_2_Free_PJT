import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Raycaster} from 'three';
import {buildLabArena} from '../src/game/constructionLabArena.js';
import {labBuildingProgress} from '../src/game/constructionLabBuildView.js';

test('기초 시공과 철골 첫 작업 전에는 건물 철골이 나타나지 않고 성공한 철골 작업만 반영한다',()=>{
  const dome=buildLabArena();
  try{
    const columns=dome.pieces.filter(p=>p.object.name==='lab-grounded-column');
    assert.equal(columns.length,48);
    for(const state of [{stage:0,built:0},{stage:0,built:1},{stage:0,built:2},{stage:1,built:0}]){
      dome.update(labBuildingProgress(state),[],10);assert.equal(columns.filter(p=>p.object.visible).length,0);
    }
    const visible=[];
    for(const state of [{stage:1,built:1},{stage:1,built:2},{stage:2,built:0}]){
      dome.update(labBuildingProgress(state),[],10);visible.push(columns.filter(p=>p.object.visible).length);
    }
    assert.ok(visible[0]>0&&visible[0]<visible[1]);assert.ok(visible[1]<visible[2]);assert.equal(visible[2],48);
  }finally{dome.dispose();}
});

test('유리와 지붕도 해당 공정이 끝난 만큼 보이고 새 판은 원래 빈 부지로 복원된다',()=>{
  const dome=buildLabArena();
  try{
    const glass=dome.pieces.filter(p=>p.object.geometry.parameters?.openEnded===true&&p.object.geometry.parameters?.height===1.48);
    assert.equal(glass.length,48);
    dome.update(labBuildingProgress({stage:2,built:0}),[],10);assert.equal(glass.filter(p=>p.object.visible).length,0);
    dome.update(labBuildingProgress({stage:2,built:1}),[],10);const partial=glass.filter(p=>p.object.visible).length;assert.ok(partial>0&&partial<48);
    dome.update(labBuildingProgress({stage:3,built:0}),[],10);assert.equal(glass.filter(p=>p.object.visible).length,48);assert.ok(dome.pieces.filter(p=>p.roof).every(p=>!p.object.visible));
    dome.update(labBuildingProgress({stage:3,built:1,done:true}),[],10,true);assert.ok(dome.pieces.every(p=>p.object.visible));
    dome.update(labBuildingProgress({stage:0,built:0}),[],20);assert.ok(dome.pieces.every(p=>!p.object.visible));
  }finally{dome.dispose();}
});

test('유리 공정을 마치면 지붕이 열린 상태에서도 앞·뒤·양옆 유리가 안팎에서 모두 보인다',()=>{
  const dome=buildLabArena();
  try{
    for(const xp of [0,600,1500]){
      dome.update(labBuildingProgress({stage:3,built:0,masteryXP:xp}),[],10);
      dome.root.updateMatrixWorld(true);
      const glass=dome.pieces.filter(p=>p.object.geometry.parameters?.openEnded===true&&p.object.geometry.parameters?.height===1.48&&p.object.visible).map(p=>p.object);
      assert.equal(glass.length,48);
      const center=new Vector3(0,1.59*1.25,-2.8125);
      for(let i=0;i<48;i++){
        const angle=(i+.5)*Math.PI*2/48,direction=new Vector3(Math.sin(angle),0,Math.cos(angle)).normalize();
        assert.ok(new Raycaster(center,direction,0,10).intersectObjects(glass,false).length>0,`숙련 XP ${xp}: 안쪽에서 본 ${i}번 외벽 유리`);
        const outside=center.clone().addScaledVector(direction,10);
        assert.ok(new Raycaster(outside,direction.clone().negate(),0,12).intersectObjects(glass,false).length>0,`숙련 XP ${xp}: 바깥에서 본 ${i}번 외벽 유리`);
      }
      assert.ok(dome.pieces.filter(p=>p.roof).every(p=>!p.object.visible));
    }
  }finally{dome.dispose();}
});
