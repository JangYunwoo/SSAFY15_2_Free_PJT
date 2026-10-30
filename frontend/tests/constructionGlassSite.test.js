import {LAB_ROUNDNESS} from '../src/game/constructionLabGeometry.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {LAB_GLASS_STATIONS,LAB_GLASS_DECK,labFacadeDeckInside} from '../src/game/constructionGlassSite.js';
import {createLab,labGroundHeight,labInteract,labStep,labDrop,labTarget,labPad,labWaypoint} from '../src/game/constructionLabRules.js';
import {buildLabScenery,setLabSceneryComplete,buildLabGlassPlatform} from '../src/game/constructionLabVisuals.js';

test('세 유리 목표는 건물 곡면 외벽 위에 있고 작업 지점은 바로 앞 발판에 있다',()=>{
  for(const station of LAB_GLASS_STATIONS){
    const p=station.target;assert.ok(Math.abs((p.x/3.5)**2+((p.z+2.8125)/(2.13*LAB_ROUNDNESS))**2-1)<1e-9);
    assert.equal(p.y,2);assert.ok(labFacadeDeckInside(station.pad));
    assert.ok(Math.abs(Math.hypot(p.x-station.pad.x,p.z-station.pad.z)-.9)<1e-9);
    assert.ok(Math.abs(Math.hypot(station.normal.x,station.normal.z)-1)<1e-9);
  }
  const platform=buildLabGlassPlatform();assert.ok(platform.children.length>0&&platform.children.length<=6);
});

test('적치장에서 계단을 따라 세 작업 발판에 실제로 걸어갈 수 있다',()=>{
  for(let built=0;built<3;built++){
    const s=createLab();s.stage=2;s.built=built;s.player={x:-7,z:-4};const goal=labPad(s);
    let ticks=0;while(Math.hypot(s.player.x-goal.x,s.player.z-goal.z)>.15&&ticks++<1000){
      const waypoint=labWaypoint(s.player,goal,'facade'),dx=waypoint.x-s.player.x,dz=waypoint.z-s.player.z,len=Math.hypot(dx,dz);
      labStep(s,.05,{walkX:dx/Math.max(1,len),walkZ:dz/Math.max(1,len)});
    }
    assert.ok(ticks<1000);assert.equal(labGroundHeight(s),LAB_GLASS_DECK);assert.equal(s.onFacade,true);
  }
});

test('지상과 옛 작업 장소에서는 시작할 수 없고 발판에서 시작·이탈 취소를 처리한다',()=>{
  const s=createLab();s.stage=2;s.built=1;s.stock=2;s.player={x:0,z:1.2};
  assert.equal(labInteract(s),false);assert.equal(s.stock,2);assert.equal(s.manual,null);
  s.player={x:5.7,z:-.8};assert.equal(labInteract(s),false);
  s.player={...labPad(s)};assert.equal(labInteract(s),true);assert.equal(s.manual.kind,'bolt');assert.equal(s.onFacade,true);
  s.player={x:0,z:1.3};labStep(s,.05);assert.equal(s.manual,null);assert.equal(s.stock,2);
});

test('유리가 깨질 때 파편은 납품 구역이 아닌 건물 외벽에서 생성된다',()=>{
  const s=createLab();s.stage=2;s.stock=2;s.player={...labPad(s)};labInteract(s);
  const target=labTarget(s);
  for(let i=0;i<2;i++){s.elapsed+=.3;s.manual.since=s.elapsed+Math.PI/6;labDrop(s);}
  assert.equal(s.brokenGlass,1);assert.equal(s.glassBreak.x,target.x);assert.equal(s.glassBreak.y,target.y);assert.equal(s.glassBreak.z,target.z);
});

test('유리 공정 완료 후에도 계단으로 내려오고 다음 공정에서 발판에 갇히지 않는다',()=>{
  const s=createLab();s.stage=2;s.built=2;s.total=7;s.stock=2;s.player={...labPad(s)};labInteract(s);
  for(let i=0;i<4;i++){const center=(s.manual.zone.start+s.manual.zone.end)/2;s.elapsed+=.25;s.manual.since=s.elapsed-Math.asin(center*2-1)/3;labDrop(s);}
  assert.equal(s.stage,3);assert.equal(s.onFacade,true);
  const goal={x:0,z:4};let ticks=0;
  while(s.player.z<3.5&&ticks++<200){const waypoint=labWaypoint(s.player,goal,'facade'),dx=waypoint.x-s.player.x,dz=waypoint.z-s.player.z,len=Math.hypot(dx,dz);labStep(s,.05,{walkX:dx/Math.max(1,len),walkZ:dz/Math.max(1,len)});}
  assert.ok(ticks<200);assert.equal(s.onFacade,false);assert.equal(labGroundHeight(s),0);
});

test('완공하면 임시 가림막·콘·바닥 공사선을 숨기고 주변 배경은 유지하며 새 판에 복구한다',()=>{
  const scenery=buildLabScenery(),temporary=scenery.getObjectByName('temporary-construction'),background=scenery.getObjectByName('site-background');
  assert.ok(temporary.children.length>0);setLabSceneryComplete(scenery,true);assert.equal(temporary.visible,false);assert.equal(background.visible,true);
  setLabSceneryComplete(scenery,false);assert.equal(temporary.visible,true);assert.equal(background.visible,true);
});
