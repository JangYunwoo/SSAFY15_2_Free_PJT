import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {capturePresentationRig,resetPresentationPose,applyPresentationStance} from '../src/game/minigames/battlePresentationMotion.js';
import {normalizeBattleControls,battleAction} from '../src/game/minigames/battleControls.js';
import {BattlePlayerFeedback} from '../src/game/minigames/battlePlayerFeedback.js';

const motion=JSON.parse(await readFile(new URL('../public/battle-assets/exports/resident_prone.json',import.meta.url)));
function avatar(height=1.6){
 const root=new THREE.Group(),torso=new THREE.Group();root.add(torso);
 const joints={};for(const name of ['body','head','armL','armR','elbowL','elbowR','handL','handR','legL','legR','kneeL','kneeR']){
  joints[name]=new THREE.Group();(name.startsWith('leg')?root:torso).add(joints[name]);
 }
 const result={root,torso,joints,s:height/22,P:{headTop:22}};joints.head.position.y=.85*height/1.6;
 capturePresentationRig(result);return result;
}
test('prone and help defaults migrate without erasing an older custom X/H layout',()=>{
 const old=normalizeBattleControls();delete old.bindings.prone;delete old.bindings.help;
 old.bindings.forward='KeyX';old.bindings.reload='KeyH';
 const next=normalizeBattleControls(old);assert.equal(next.bindings.forward,'KeyX');assert.equal(next.bindings.reload,'KeyH');
 assert.notEqual(next.bindings.prone,'KeyX');assert.notEqual(next.bindings.help,'KeyH');
 assert.equal(new Set(Object.values(next.bindings)).size,Object.keys(next.bindings).length);
 assert.equal(battleAction('KeyX',normalizeBattleControls()),'prone');
});
test('authored prone pose lies forward, lowers the torso, keeps head upright and scales proportionally',()=>{
 for(const height of [1.6,1.7]){
  const a=avatar(height);applyPresentationStance(a,{prone:true},{motion,reduced:true});a.root.updateMatrixWorld(true);
  const head=a.joints.head.getWorldPosition(new THREE.Vector3()),q=a.joints.head.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(Math.abs(head.y-.065*height/1.6)<1e-6);assert.ok(head.z>.58*height/1.6);
  assert.ok(q.angleTo(new THREE.Quaternion())<1e-6);assert.ok(a.torso.rotation.x>1.5);
 }
});
test('crawl changes leg motion but reduced motion and stationary support remain stable',()=>{
 const a=avatar();applyPresentationStance(a,{prone:true},{motion,t:0,moving:true,reduced:true});const first=a.joints.legL.rotation.x;
 resetPresentationPose(a);applyPresentationStance(a,{prone:true},{motion,t:.25,moving:true,reduced:true});assert.ok(Math.abs(a.joints.legL.rotation.x-first)>.09);
 resetPresentationPose(a);applyPresentationStance(a,{prone:true},{motion,t:.75,moving:false,reduced:true});assert.equal(a.joints.legL.rotation.x,motion.pose['legL.rotation'][0]);
});
test('standing recovery restores positions and rotations; room reset removes a stale transition',()=>{
 const a=avatar();applyPresentationStance(a,{prone:true},{motion,reduced:true});resetPresentationPose(a,true);
 applyPresentationStance(a,{prone:false},{motion,dt:.016});
 assert.deepEqual(a.torso.position.toArray(),[0,0,0]);assert.deepEqual(a.torso.rotation.toArray().slice(0,3),[0,0,0]);
 assert.equal(a.joints.head.position.y,.85);
});
test('the first rendered prone/standing frame matches the logical hit posture even at tiny dt',()=>{
 const a=avatar();applyPresentationStance(a,{prone:false},{motion,dt:.001});
 resetPresentationPose(a);applyPresentationStance(a,{prone:true},{motion,dt:.001});a.root.updateMatrixWorld(true);
 assert.ok(Math.abs(a.joints.head.getWorldPosition(new THREE.Vector3()).y-.065)<1e-6);
 resetPresentationPose(a);applyPresentationStance(a,{prone:false},{motion,dt:.001});
 assert.deepEqual(a.torso.position.toArray(),[0,0,0]);assert.equal(a.joints.head.position.y,.85);
});
test('head and body confirmation uses authoritative region metadata without changing old packet copy',()=>{
 const f=new BattlePlayerFeedback(),me={id:'a',alive:true,hp:100,ammo:{}},room={id:'r',events:[]};f.consume(room,me,0);
 for(const [event,copy,headshot]of [[{damage:20,region:'head'},'헤드샷 20',true],[{damage:10,region:'body'},'바디샷 10',false],[{damage:12},'적중 12',false]]){
  f.consume({...room,events:[{type:'hit',...event}]},me,100);assert.equal(f.confirmation.text,copy);assert.equal(f.confirmation.headshot,headshot);
 }
});
