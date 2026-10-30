import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Scene} from 'three';
const context=new Proxy({}, {get:(object,key)=>key in object?object[key]:()=>({addColorStop(){},width:1}),set:(object,key,value)=>(object[key]=value,true)});
globalThis.document??={createElement:()=>({style:{},width:0,height:0,getContext:()=>context})};
const {Avatar,defaultLook}=await import('../src/game/character.js');
const {createConstructionResident}=await import('../src/game/constructionResident.js');

test('사람·동물의 현재 얼굴·헤어·옷·모자를 현장과 조종석에 같은 외형으로 적용한다',()=>{
  for(const type of ['human','cat','dog']){
    const look={...defaultLook(),type,shirt:'#ff8fa3',hair:'#3b2416',hat:'beanie_cat_beige',top:'shirt_white'};
    const worker=createConstructionResident(look),driver=createConstructionResident(look);
    assert.notEqual(worker.root,driver.root);
    for(const key of ['type','shirt','hair','hat','top'])assert.equal(worker.avatar.look[key],look[key]);
    assert.deepEqual(driver.avatar.look,worker.avatar.look);
    assert.ok(worker.carryPosition.every(Number.isFinite));assert.ok(worker.carryPosition[1]>0&&worker.carryPosition[1]<1);
    worker.dispose();driver.dispose();
  }
});
test('걷기·작업·운반 애니메이션을 재사용하며 운반 자세와 이동 위치가 서로 방해하지 않는다',()=>{
  const resident=createConstructionResident(defaultLook());resident.root.position.set(2,0,3);resident.root.rotation.y=1;
  resident.animate(.05,1,{moving:true});const phase=resident.avatar.phase;
  resident.animate(.05,2,{moving:true,carrying:true});assert.ok(resident.avatar.phase>phase);
  assert.equal(resident.avatar.joints.armL.rotation.x,-.85);assert.equal(resident.avatar.joints.armR.rotation.x,-.85);
  resident.animate(.05,3,{working:true});assert.ok(Number.isFinite(resident.avatar.joints.armR.rotation.x));
  assert.deepEqual(resident.root.position.toArray(),[2,0,3]);assert.equal(resident.root.rotation.y,1);resident.dispose();
});
test('게임 종료 시 섬 캐릭터의 공유 도형·재질·텍스처를 해제하지 않는다',()=>{
  const island=new Avatar(defaultLook()),resident=createConstructionResident(defaultLook()),shared=new Set(),owned=new Set();
  island.root.traverse(o=>{if(o.geometry)shared.add(o.geometry);for(const mat of [o.material].flat().filter(Boolean)){shared.add(mat);for(const value of Object.values(mat))if(value?.isTexture)shared.add(value);}});
  resident.root.traverse(o=>{if(o.geometry){assert.ok(!shared.has(o.geometry));owned.add(o.geometry);}});
  let sharedDisposals=0,ownedDisposals=0;
  for(const item of shared)item.addEventListener('dispose',()=>sharedDisposals++);
  for(const item of owned)item.addEventListener('dispose',()=>ownedDisposals++);
  const scene=new Scene();scene.add(resident.root);resident.dispose();resident.dispose();
  assert.equal(resident.root.parent,null);assert.equal(sharedDisposals,0);assert.equal(ownedDisposals,owned.size);
  island.animate(.05,1,{moving:true});island.dispose();
});
test('손 소품은 운반·작업 중에만 숨기고 빈손이 되면 다시 표시한다',()=>{
  const resident=createConstructionResident({...defaultLook(),handAcc:'doll_teddy_beige'});
  assert.ok(resident.avatar.handProp);
  resident.animate(.05,1,{carrying:true});assert.equal(resident.avatar.handProp.visible,false);
  resident.animate(.05,2,{working:true});assert.equal(resident.avatar.handProp.visible,false);
  resident.animate(.05,3);assert.equal(resident.avatar.handProp.visible,true);resident.dispose();
});
test('현재 외형이 실제 엔진에서 건설 화면까지 전달된다',async()=>{
  const engine=await readFile(new URL('../src/game/engine.js',import.meta.url),'utf8');
  const panel=await readFile(new URL('../src/components/ConstructionSoloPanel.jsx',import.meta.url),'utf8');
  assert.match(engine,/constructionSolo:\{ticketId:run.ticketId,profile:run.profile,look:structuredClone\(S.look\)\}/);
  assert.match(panel,/look:run.look/);
});
