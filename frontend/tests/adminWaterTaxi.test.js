import test from 'node:test';
import assert from 'node:assert/strict';
import{readFileSync}from'node:fs';
import vm from'node:vm';
import {roomyWater}from'../src/game/boatAutoSail.js';
// @covers frontend/src/game/watertaxi.js
const source=readFileSync(new URL('../src/game/watertaxi.js',import.meta.url),'utf8');
const start=source.slice(source.indexOf('  boardAt('),source.indexOf('  // 가까운 선착장'));
const leave=source.slice(source.indexOf('  leave(pier)'),source.indexOf('  // 배가 지나가기엔'));
const Taxi=vm.runInNewContext(`(class {${start}\n${leave}})`);

test('admin boat spawns without a departure pier and safely disembarks at a real pier',()=>{
  const taxi=new Taxi();taxi.pos={set(x,y,z){Object.assign(this,{x,y,z});}};
  taxi.boat={visible:false};taxi.wake=[];
  taxi.update=()=>({x:taxi.pos.x,z:taxi.pos.z,y:-.42,heading:taxi.heading});
  const pose=taxi.boardAt(10,20);
  assert.equal(taxi.riding,true);assert.equal(taxi.boat.visible,true);assert.equal(taxi.from,null);
  assert.equal(taxi.goal,null);assert.equal(taxi.v,0);assert.equal(pose.x,10);assert.equal(pose.y,-.42);
  assert.doesNotThrow(()=>taxi.leave({x:30,z:40,dir:[1,0]}));
  assert.equal(taxi.riding,false);assert.equal(taxi.boat.visible,false);
});

test('normal pier boarding still restores the original moored boat on disembarkation',()=>{
  const taxi=new Taxi();taxi.boat={visible:true};taxi.wake=[];
  taxi.from={moored:{visible:false}};
  taxi.leave({x:1,z:2,dir:[0,1]});
  assert.equal(taxi.from.moored.visible,true);
});

test('actual map water picker excludes narrow shores, bridge decks, low bridges and piers',()=>{
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  const fn=engine.slice(engine.indexOf('  function adminBoatDestination('),engine.indexOf('  async function confirmAdminMapTeleport'));
  let bridge=false,low=false;
  const world={boatNav:(x,z)=>x>0&&z>0,bridgePiers:[],map:{t:(x,z)=>[x,z],i:()=>0,tile:{get 0(){return bridge?3:0;}}}};
  const pick=vm.runInNewContext(`(${fn.trim()})`,{world,taxi:{underLow:()=>low},roomyWater,TILE:{BRIDGE:3},Math});
  assert.equal(pick(10,10),true);
  assert.equal(pick(.7,10),false);
  bridge=true;assert.equal(pick(10,10),false);bridge=false;
  low=true;assert.equal(pick(10,10),false);low=false;
  world.bridgePiers.push({x:10,z:10,r:1});assert.equal(pick(10,10),false);
});
