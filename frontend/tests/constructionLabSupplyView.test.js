import test from 'node:test';
import assert from 'node:assert/strict';
import {createLab} from '../src/game/constructionLabRules.js';
import {labSupplyView,highlightLabSupply,labSupplyLabelBottom} from '../src/game/constructionLabSupplyView.js';
import {buildLabSupply} from '../src/game/constructionLabVisuals.js';

test('기초·철골·유리·지붕 공정마다 맞는 자재와 필요량을 강조한다',()=>{
  const s=createLab();
  for(const [stage,kind,cost] of [[0,'concrete',2],[1,'steel',2],[2,'glass',2],[3,'steel',3]]){
    s.stage=stage;const v=labSupplyView(s);assert.equal(v.kind,kind);assert.equal(v.required,cost);assert.equal(v.remaining,cost);assert.equal(v.showMarker,true);
  }
});

test('운반량·납품량·예약 자재를 반영하고 준비가 끝나면 채집 표시를 숨긴다',()=>{
  const s=createLab();s.carry=['concrete'];assert.equal(labSupplyView(s).remaining,1);
  s.stock=1;let v=labSupplyView(s);assert.equal(v.remaining,0);assert.equal(v.showMarker,false);assert.match(v.detail,/놓으세요/);
  s.carry=[];s.stock=2;assert.match(labSupplyView(s).detail,/준비 완료/);
  s.stock=0;s.manual={};assert.equal(labSupplyView(s).showMarker,false);s.manual=null;s.crane={loaded:true};assert.equal(labSupplyView(s).remaining,0);
  s.done=true;assert.equal(labSupplyView(s).active,false);assert.equal(labSupplyView(s).showMarker,false);
});

test('현재 자재만 발광하고 다른 적치장은 흐려지며 다음 공정에서 원래 밝기로 돌아온다',()=>{
  const g=buildLabSupply('steel');
  highlightLabSupply(g,false);g.traverse(o=>{if(o.isMesh){assert.equal(o.material.opacity,.48);assert.equal(o.material.emissiveIntensity,0);}});
  highlightLabSupply(g,true);g.traverse(o=>{if(o.isMesh){assert.equal(o.material.opacity,1);assert.equal(o.material.transparent,false);assert.equal(o.material.depthWrite,true);assert.ok(o.material.emissiveIntensity>0);}});
});

test('자재 안내와 납품 안내가 겹치면 화면 안에서 위아래로 분리한다',()=>{
  const work={left:100,right:300,top:90,bottom:125},supply={left:50,right:180,top:100,bottom:135};
  assert.equal(labSupplyLabelBottom(supply,work,300),168);
  assert.equal(labSupplyLabelBottom({...supply,left:310,right:450},work,300),135);
  assert.equal(labSupplyLabelBottom({left:50,right:180,top:130,bottom:165},{...work,top:120,bottom:155},180),112);
  assert.equal(labSupplyLabelBottom(supply,work,170),135);
});
