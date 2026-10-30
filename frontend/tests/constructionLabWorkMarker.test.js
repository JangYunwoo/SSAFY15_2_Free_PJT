import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLabWorkMarker,updateLabWorkMarker,labWorkMarkerText,labWorkMarkerScreenPosition} from '../src/game/constructionLabWorkMarker.js';
import {createLab,labPad,labStage} from '../src/game/constructionLabRules.js';

test('다음 작업 고리·화살표·점선은 설치 자재 뒤에 가려지지 않고 별도 그림자를 만들지 않는다',()=>{
  const marker=buildLabWorkMarker();marker.root.traverse(o=>{if(!o.material)return;assert.equal(o.material.depthTest,false);assert.equal(o.material.depthWrite,false);assert.ok(o.renderOrder>=18);assert.equal(o.castShadow,false);});
});

test('작업이 끝나면 다음 납품 위치로 이동하고 잠시 강조하며 완공·직접 작업 중에는 숨긴다',()=>{
  const marker=buildLabWorkMarker(),s=createLab();
  let p=labPad(s);updateLabWorkMarker(marker,{...p,y:.42,time:2,key:'0:0'});assert.equal(marker.root.position.x,p.x);
  s.built=1;p=labPad(s);updateLabWorkMarker(marker,{...p,y:.42,time:4,key:'0:1'});assert.equal(marker.root.position.x,p.x);assert.equal(marker.changedAt,4);
  const fresh=marker.glow.material.opacity;updateLabWorkMarker(marker,{...p,y:.42,time:8,key:'0:1'});assert.equal(marker.changedAt,4);assert.notEqual(fresh,marker.glow.material.opacity);
  updateLabWorkMarker(marker,{...p,y:.42,time:8,key:'0:1',visible:false});assert.equal(marker.root.visible,false);
});

test('다음 작업 번호와 납품량을 표시하고 준비·연결·직접 시공 상태를 구분한다',()=>{
  const s=createLab();assert.match(labWorkMarkerText(s,labStage(s)),/자재 놓을 곳 · 1\/3 \(0\/2\)/);
  s.built=1;s.stock=1;assert.match(labWorkMarkerText(s,labStage(s)),/다음 자재 놓을 곳 · 2\/3 \(1\/2\)/);
  s.stock=2;assert.match(labWorkMarkerText(s,labStage(s)),/E를 유지해 작업 진행/);
  s.crane={loaded:true};assert.match(labWorkMarkerText(s,labStage(s)),/납품 완료/);
  s.manual={};assert.match(labWorkMarkerText(s,labStage(s)),/시공 중/);
});

test('작업 위치 안내 문구는 화면 모서리를 벗어나지 않고 작은 화면에서도 읽을 크기를 유지한다',()=>{
  for(const width of [320,559,1280])for(const p of [{x:-2,y:2},{x:0,y:0},{x:2,y:-2}]){
    const pos=labWorkMarkerScreenPosition(p,width,300,220);assert.ok(pos.left>=120&&pos.left<=width-120);assert.ok(pos.top>=62&&pos.top<=235);
  }
});
