import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildArenaModel } from '../src/game/coopArenaModel.js';
import { buildCoopSiteExterior,ARENA_SITE,ARENA_ENTRY } from '../src/game/coopSiteExterior.js';
import { buildCoopDome,DOME_BOUNDS } from '../src/game/coopDome.js';
import { loadCompletedDome } from '../src/game/coopDomeModel.js';
import { buildCoopCrane } from '../src/game/coopCrane.js';
import { clearOfColliders } from '../src/game/collision.js';

test('서울아레나는 파일 다운로드 없이 푸른 유리 원형 건물로 완공되고 다시 초기화된다',async()=>{
  const dome=buildCoopDome({loadModel:loadCompletedDome}),model=await dome.ready;
  assert.ok(model.getObjectByName('seoul-arena'));
  const bounds=new THREE.Box3().setFromObject(model);
  assert.ok(bounds.min.x>=DOME_BOUNDS.x0-1e-5&&bounds.max.x<=DOME_BOUNDS.x1+1e-5);
  assert.ok(bounds.min.z>=DOME_BOUNDS.z0-1e-5&&bounds.max.z<=DOME_BOUNDS.z1+1e-5);
  dome.update(1,[],1,true);assert.equal(model.visible,true);
  dome.update(0,[],8);assert.equal(model.visible,false);dome.dispose();
});
test('남쪽 출입구는 본체와 사무실 충돌체가 막지 않고 소품은 재질별로 합쳐 그린다',()=>{
  const site=buildCoopSiteExterior();
  assert.deepEqual([ARENA_SITE.x+ARENA_ENTRY.x,ARENA_SITE.z+ARENA_ENTRY.z],[83,-104.8]);
  for(const c of site.colliders)assert.ok(!(ARENA_ENTRY.x>c.x0-.4&&ARENA_ENTRY.x<c.x1+.4&&ARENA_ENTRY.z>c.z0-.4&&ARENA_ENTRY.z<c.z1+.4));
  let count=0;
  function visit(o){if(o===site.dome.root)return;if(o.isMesh)count++;o.children.forEach(visit);}
  visit(site.root);assert.ok(count<40,`정적 소품 그리기 ${count}회`);
  site.dispose();
});
test('시공 부품은 철골부터 외벽과 지붕 순서이며 고정된 수만 사용한다',()=>{
  const arena=buildArenaModel();assert.ok(arena.pieces.some(p=>p.from<.2)&&arena.pieces.some(p=>p.from>.9));
  assert.ok(arena.pieces.length<150);arena.dispose();
});

test('사방 칸막이는 걷기를 막고 중앙 입구와 도로 쪽 우회 보행로는 열려 있다',()=>{
  const site=buildCoopSiteExterior(),grid=new Map();
  for(const c of site.colliders)for(let z=Math.floor(c.z0/4);z<=Math.floor(c.z1/4);z++)for(let x=Math.floor(c.x0/4);x<=Math.floor(c.x1/4);x++){
    const key=x*1000+z;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(c);
  }
  const clear=(x,z)=>clearOfColliders(grid,x,z,.3);
  for(let z=-5.85;z<=5.85;z+=.2){assert.equal(clear(-6.85,z),false);assert.equal(clear(6.85,z),false);}
  for(let x=-6.85;x<=6.85;x+=.2){
    assert.equal(clear(x,-5.85),false);
    if(Math.abs(x)>1.3)assert.equal(clear(x,5.85),false);
  }
  for(let z=7;z>=3;z-=.1)assert.equal(clear(0,z),true,'중앙 입구 진입');
  for(let z=0;z<=6.35;z+=.1)assert.equal(clear(-7.55,z),true,'서쪽 도로 옆 보행로');
  for(let x=-7.55;x<=0;x+=.1)assert.equal(clear(x,6.35),true,'남쪽 보행로에서 입구까지');
  site.dispose();
});

test('크레인은 작업 중 후크와 와이어가 연결되고 완공 후 숨었다가 복원된다',()=>{
  const crane=buildCoopCrane(),hook=crane.root.getObjectByName('crane-hook');
  let count=0;crane.root.traverse(o=>{if(o.isMesh)count++;});
  assert.ok(count<30,`크레인 그리기 ${count}회`);
  const wire=hook.parent.children.find(o=>o.isMesh&&o.geometry.parameters?.height===1);
  assert.ok(wire);
  for(let i=0;i<80;i++){
    crane.update(i/5,true,true,false);
    assert.ok(Math.abs(wire.position.y-wire.scale.y/2-hook.position.y)<1e-6);
  }
  let after=0;crane.root.traverse(o=>{if(o.isMesh)after++;});assert.equal(after,count);
  crane.update(20,false,false,true);assert.equal(crane.root.visible,false);
  crane.update(21,false,false,false);assert.equal(crane.root.visible,true);crane.dispose();
});
