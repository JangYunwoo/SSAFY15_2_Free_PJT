import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {ReloadAnimation,reloadHandContact} from '../src/game/minigames/battleReloadAnimation.js';
import {segmentHitsBox,segmentTriangleDistanceSq} from '../src/game/minigames/battleArmClearance.js';
import {BattlePresentation} from '../src/game/minigames/battlePresentation.js';

test('shell count follows available reserve ammunition while server time remains authoritative',()=>{
 const presentation={state:()=>({duration:2.2}),reduced:false};
 const p={reloadMs:1100,weapon:{category:'shotgun',magazine:0},ammo:{shotgun:2}};
 const pose=BattlePresentation.prototype.weaponPose.call(presentation,p);
 assert.equal(pose.reload,.5);assert.equal(pose.reloadRounds,2);assert.equal(p.weapon.magazine,0);assert.equal(p.ammo.shotgun,2);
});

test('reload seeks server phase without accumulating transform and interruption restores a nested magazine',()=>{
 const root=new THREE.Group(),parent=new THREE.Group(),magazine=new THREE.Group();root.add(parent);parent.add(magazine);
 root.position.set(12,4,-8);root.rotation.set(.3,.8,.1);root.scale.setScalar(.5);parent.rotation.set(.1,-.3,.2);magazine.position.set(.1,-.2,.05);
 const animation=new ReloadAnimation('rifle'),rest=magazine.position.clone(),binding=animation.capture(root,magazine,new THREE.Vector3(0,.04,0));
 const apply=phase=>{animation.sample(phase);return animation.apply(root,binding).clone();};
 const initial=apply(.35),transformed=magazine.localToWorld(binding.anchor.clone());root.worldToLocal(transformed);
 assert.ok(initial.distanceTo(transformed)<1e-10,'contact uses the exact moving part');
 apply(.72);assert.ok(apply(.35).distanceTo(initial)<1e-10,'seek is independent of previous frames');
 apply(0);assert.ok(magazine.position.distanceTo(rest)<1e-10);assert.ok(magazine.quaternion.angleTo(binding.quaternion)<1e-8);assert.equal(magazine.visible,true);
});

test('shotgun shows exactly one shell per missing round, including one and four round reloads',()=>{
 for(const rounds of [1,2,3,4]){
  const animation=new ReloadAnimation('shotgun'),visibleCycles=new Set();
  for(let i=1;i<1000;i++){
   const pose=animation.sample(i/1000,rounds);if(pose.visible&&pose.contact>.8)visibleCycles.add(pose.cycle);
   assert.ok(pose.contact>=0&&pose.contact<=1);assert.ok(pose.offset.toArray().every(Number.isFinite));
  }
  assert.deepEqual([...visibleCycles],Array.from({length:rounds},(_,i)=>i));
  const ended=animation.sample(1,rounds);assert.equal(ended.active,false);assert.equal(ended.contact,0);assert.equal(ended.gunRotation.lengthSq(),0);
 }
});

test('native and drawn reload controllers do not share mutable pose or modify cosmetic artwork',()=>{
 for(const category of ['pistol','rifle','shotgun']){
  const a=new ReloadAnimation(category),b=new ReloadAnimation(category);a.sample(.4,4);const offset=a.pose.offset.clone();
  b.sample(.8,2);assert.deepEqual(a.pose.offset,offset);assert.notEqual(a.pose,b.pose);assert.ok(a.clip instanceof THREE.AnimationClip);
  const hand=reloadHandContact(a.pose,null,null,category,new THREE.Vector3());assert.equal(hand.x,a.pose.offset.x);assert.equal(hand.y,a.pose.offset.y-.08);
  a.sample(0);assert.equal(a.pose.offset.lengthSq(),0);assert.equal(a.pose.rotation.w,1);
 }
});

test('local and remote charging contact is outside the slide and returns smoothly to the magazine',()=>{
 const animation=new ReloadAnimation('pistol'),magazine=new THREE.Vector3(0,-.1,0),slide=new THREE.Vector3(.18,.315,.1),result=new THREE.Vector3();
 reloadHandContact(animation.sample(.89),magazine,slide,'pistol',result);assert.ok(result.distanceTo(slide)<1e-12);
 reloadHandContact(animation.sample(.98),magazine,slide,'pistol',result);assert.ok(result.distanceTo(magazine)<1e-12);
 reloadHandContact(animation.sample(.89),magazine,slide,'shotgun',result);assert.ok(result.distanceTo(magazine)<1e-12);
});

test('forearm clearance refines bounding boxes against real surfaces rather than empty receiver space',()=>{
 const triangle=new THREE.Triangle(new THREE.Vector3(-1,0,-1),new THREE.Vector3(1,0,-1),new THREE.Vector3(0,0,1));
 const a=new THREE.Vector3(0,-1,0),b=new THREE.Vector3(0,1,0);assert.equal(segmentTriangleDistanceSq(a,b,triangle),0);
 a.set(0,.5,0);b.set(.1,.5,0);assert.ok(Math.abs(segmentTriangleDistanceSq(a,b,triangle)-.25)<1e-12);
 a.set(2,0,0);b.set(3,0,0);assert.ok(segmentTriangleDistanceSq(a,b,triangle)>1);
 const box=new THREE.Box3(new THREE.Vector3(-1,-1,-1),new THREE.Vector3(1,1,1));
 assert.equal(segmentHitsBox(new THREE.Vector3(0,0,-2),new THREE.Vector3(0,0,2),box),true);
 assert.equal(segmentHitsBox(new THREE.Vector3(2,0,-2),new THREE.Vector3(2,0,2),box),false);
});
