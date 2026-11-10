import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {BattleTraining} from '../src/game/minigames/battleTraining.js';
import {BattleTutorialTraining} from '../src/game/minigames/battleTutorial.js';
import {BattleAimTraining} from '../src/game/minigames/battleAimCoach.js';
import {BattlePresentation} from '../src/game/minigames/battlePresentation.js';
import {battleCategory} from '../src/game/minigames/battleModel.js';
import {normalizeBattleControls} from '../src/game/minigames/battleControls.js';
import {BATTLE_COMBAT_RULES} from '../src/game/minigames/battleHitboxes.js';
import {BATTLE_TRAINING_OPTIONS_KEY,loadBattleTrainingOptions,saveBattleTrainingOptions,canConfigureBattleTraining,battleTrainingInfiniteAmmo,setBattleTrainingInfiniteAmmo} from '../src/game/minigames/battleTrainingOptions.js';
import {BattleTrainingTarget,disposeBattleTrainingTargetSource} from '../src/game/minigames/battleTrainingTargets.js';

const input={x:0,z:0,yaw:0,pitch:0,fire:false};
const advance=(range,seconds,more={})=>{for(let elapsed=0;elapsed<seconds;elapsed+=.05)range.tick(.05,{...input,...more},()=>.5);};

test('range preferences are separately stored, strictly normalized, finite by default and resilient to blocked storage',()=>{
 const values=new Map([['seoul-island-battle-controls-v1','unchanged']]),storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
 assert.deepEqual(loadBattleTrainingOptions(storage),{infiniteAmmo:false});
 for(const value of ['true',1,null,{},false]){values.set(BATTLE_TRAINING_OPTIONS_KEY,JSON.stringify({infiniteAmmo:value}));assert.equal(loadBattleTrainingOptions(storage).infiniteAmmo,false);}
 assert.equal(saveBattleTrainingOptions(storage,{infiniteAmmo:true,serverMatch:true}),true);
 assert.deepEqual(loadBattleTrainingOptions(storage),{infiniteAmmo:true});assert.equal(values.get('seoul-island-battle-controls-v1'),'unchanged');
 const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('quota');}};
 assert.deepEqual(loadBattleTrainingOptions(blocked),{infiniteAmmo:false});assert.equal(saveBattleTrainingOptions(blocked,{infiniteAmmo:true}),false);
});

test('only ordinary local shooting ranges accept infinite reserve, including late subtype flags',()=>{
 const ordinary=new BattleTraining('pistol',{},null);assert.equal(canConfigureBattleTraining(ordinary),true);assert.equal(setBattleTrainingInfiniteAmmo(ordinary,true),true);
 const tutorial=new BattleTutorialTraining({},null),coach=new BattleAimTraining(normalizeBattleControls(),{},null),mobility=new BattleTraining('pistol',{},null,{mobility:true,infiniteAmmo:true});
 const network={room:{id:'practice-server-room'},infiniteAmmo:true};
 for(const range of [tutorial,coach,mobility,network,null]){
  if(range)range.infiniteAmmo=true;assert.equal(canConfigureBattleTraining(range),false);assert.equal(battleTrainingInfiniteAmmo(range),false);assert.equal(setBattleTrainingInfiniteAmmo(range,true),false);
 }
 ordinary.isTutorial=true;assert.equal(battleTrainingInfiniteAmmo(ordinary),false);
});

for(const category of ['pistol','rifle','shotgun']){
 test(category+': infinite reserve keeps magazine size, reload delay and firing interruption while preserving drawn art',()=>{
  const art={pixels:[0,7,23,255],scope:{enabled:true,pixels:[9,8,7,255]}},before=JSON.stringify(art),range=new BattleTraining(category,art,null,{infiniteAmmo:true}),p=range.room.players[0],c=battleCategory(category);
  p.weapon.magazine=0;p.ammo[category]=0;range.action('reload');
  assert.ok(range.reloadUntil>=c.reload);range.tick(.05,{...input,fire:true},()=>.5);
  assert.ok(p.reloadMs>0);assert.equal(p.weapon.magazine,0);assert.equal(range.room.effects.filter(e=>e.type==='shot').length,0);
  advance(range,c.reload+.1);assert.equal(p.weapon.magazine,c.magazine);assert.equal(p.ammo[category],0);
  range.tick(.05,{...input,fire:true},()=>.5);assert.equal(p.weapon.magazine,c.magazine-1);assert.equal(p.art,art);assert.equal(JSON.stringify(art),before);
  const magazine=p.weapon.magazine;assert.equal(range.setInfiniteAmmo(false),true);assert.equal(p.weapon.magazine,magazine);
  p.weapon.magazine=0;range.action('reload');assert.equal(range.reloadUntil,0);advance(range,c.reload+.1);assert.equal(p.weapon.magazine,0);
 });
 test(category+': finite reserve remains conserved, and turning infinity off mid-reload grants no ammunition',()=>{
  const c=battleCategory(category),range=new BattleTraining(category,{},null),p=range.room.players[0];
  p.weapon.magazine=c.magazine-2;p.ammo[category]=7;range.action('reload');advance(range,c.reload+.1);
  assert.equal(p.weapon.magazine,c.magazine);assert.equal(p.ammo[category],5);
  p.weapon.magazine=0;p.ammo[category]=0;range.setInfiniteAmmo(true);range.action('reload');advance(range,.1);range.setInfiniteAmmo(false);advance(range,c.reload+.1);
  assert.equal(p.weapon.magazine,0);assert.equal(p.ammo[category],0);
 });
 test(category+': authored head hits preserve damage; body hits deal exactly half and emit matching local metadata',()=>{
  const outcomes=[];
  for(const [region,height]of [['head',1.34],['body',.5]]){
   const range=new BattleTraining(category,{},null),p=range.room.players[0],c=battleCategory(category),events=[],effects=[];
   for(const target of range.room.players.slice(1))target.z=92;
   const pitch=Math.atan2(height-1.25,8)-(c.recoilPitch||0);
   for(let i=0;i<12;i++){const room=range.tick(.05,{...input,pitch,fire:i===0},()=>.5);events.push(...room.events);effects.push(...room.effects);}
   const hits=events.filter(e=>e.type==='hit'),impacts=effects.filter(e=>e.type==='impact'&&e.target);
   assert.equal(hits.length,c.pellets);assert.equal(impacts.length,c.pellets);assert.equal(range.lastHit.region,region);
   for(const hit of [...hits,...impacts]){assert.equal(hit.hitRegion,region);assert.equal(hit.region,region);assert.equal(hit.headshot,region==='head');}
   assert.equal(range[region==='head'?'headHits':'bodyHits'],c.pellets);assert.equal(p.damage,c.damage*c.pellets*(region==='head'?1:.5));outcomes.push(p.damage);
  }
  assert.equal(outcomes[1],outcomes[0]*.5);
 });
}

test('training damage still respects the first world surface before a target',()=>{
 const range=new BattleTraining('rifle',{},null),p=range.room.players[0];p.x=-36;p.z=-35;
 for(const target of range.room.players.slice(1)){target.x=-36;target.z=-55;}
 const effects=[];for(let i=0;i<20;i++)effects.push(...range.tick(.05,{...input,fire:i===0},()=>.5).effects);
 assert.equal(range.hits,0);assert.equal(p.damage,0);assert.ok(effects.some(e=>e.type==='impact'&&e.surface==='environment'));
});

test('infinite shotgun animation plans every missing shell even with zero finite reserve',()=>{
 const range=new BattleTraining('shotgun',{},null,{infiniteAmmo:true}),p=range.room.players[0],presentation=Object.create(BattlePresentation.prototype);presentation.game={training:range};presentation.state=()=>({duration:2.2});p.weapon.magazine=0;p.ammo.shotgun=0;p.reloadMs=1000;
 assert.equal(presentation.weaponPose(p).reloadRounds,battleCategory('shotgun').magazine);range.setInfiniteAmmo(false);assert.equal(presentation.weaponPose(p).reloadRounds,1);
});

test('farm scarecrow stays within standing hit regions and targets isolate flash and resource ownership',()=>{
 const a=new BattleTrainingTarget(),b=new BattleTrainingTarget(),volumes=BATTLE_COMBAT_RULES.postures.standing;
 assert.equal(a.root.name,'farm-scarecrow');
 for(const [name,region] of [['head','head'],['hat','head'],['body','body'],['post','body'],['arms','shoulders']]){
  const part=a.root.getObjectByName(name),bounds=new THREE.Box3().setFromObject(part),v=volumes[region];
  const expectedMin=[v.min[0],v.min[1],-v.max[2]],expectedMax=[v.max[0],v.max[1],-v.min[2]];
  for(let axis=0;axis<3;axis++){assert.ok(bounds.min.toArray()[axis]>=expectedMin[axis]-1e-6);assert.ok(bounds.max.toArray()[axis]<=expectedMax[axis]+1e-6);}
 }
 const headA=a.root.getObjectByName('head'),headB=b.root.getObjectByName('head'),bodyA=a.root.getObjectByName('body'),headRest=headA.material.color.clone(),bodyRest=bodyA.material.color.clone();
 assert.equal(headA.geometry,headB.geometry);assert.notEqual(headA.material,headB.material);let disposed=0;headA.geometry.addEventListener('dispose',()=>disposed++);
 a.hit('head',100);assert.notDeepEqual(headA.material.color,headRest);assert.deepEqual(headB.material.color,headRest);assert.deepEqual(bodyA.material.color,bodyRest);
 a.update(.2,301);assert.deepEqual(headA.material.color,headRest);a.dispose();a.dispose();assert.equal(disposed,0);b.dispose();disposeBattleTrainingTargetSource();assert.equal(disposed,1);
});

test('shipped scarecrow is self-contained and includes explicit head/body regions within its draw budget',async()=>{
 const bytes=await readFile(new URL('../public/battle-assets/exports/training_scarecrow.glb',import.meta.url));assert.equal(bytes.readUInt32LE(0),0x46546c67);
 const source=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
 const regions=new Set(source.nodes.map(node=>node.extras?.hitRegion));assert.ok(regions.has('head'));assert.ok(regions.has('body'));
 assert.ok(source.meshes.length<=12);assert.ok(source.materials.length<=6);assert.ok(bytes.length<150_000);assert.ok((source.images||[]).every(image=>!image.uri));
 const authored=BATTLE_COMBAT_RULES.postures.standing;
 for(const node of source.nodes.filter(node=>node.mesh!==undefined)){
  const region=node.extras?.hitRegion,volume=authored[region],matrix=node.matrix?new THREE.Matrix4().fromArray(node.matrix):new THREE.Matrix4().compose(new THREE.Vector3().fromArray(node.translation||[0,0,0]),new THREE.Quaternion().fromArray(node.rotation||[0,0,0,1]),new THREE.Vector3().fromArray(node.scale||[1,1,1]));
  for(const primitive of source.meshes[node.mesh].primitives){
   const positions=source.accessors[primitive.attributes.POSITION],bounds=new THREE.Box3(new THREE.Vector3().fromArray(positions.min),new THREE.Vector3().fromArray(positions.max)).applyMatrix4(matrix),min=[volume.min[0],volume.min[1],-volume.max[2]],max=[volume.max[0],volume.max[1],-volume.min[2]];
   // The support foot may reach the ground .02 below the body hitbox; all shootable forms stay inside it.
   for(let axis=0;axis<3;axis++){assert.ok(bounds.min.toArray()[axis]>=min[axis]-.021,node.name+' minimum axis '+axis);assert.ok(bounds.max.toArray()[axis]<=max[axis]+1e-6,node.name+' maximum axis '+axis);}
  }
 }
});
