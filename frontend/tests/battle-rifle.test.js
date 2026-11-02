import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { BattlePresentation } from '../src/game/minigames/battlePresentation.js';
import { BattleCombatFeedback } from '../src/game/minigames/battleCombatFeedback.js';
import { cloneBattleRifle } from '../src/game/minigames/battleRifle.js';
import { BattleTraining } from '../src/game/minigames/battleTraining.js';
import {BATTLE_COMBAT_RULES} from '../src/game/minigames/battleHitboxes.js';
import { capturePresentationRig, resetPresentationPose, applyPresentationFlinch } from '../src/game/minigames/battlePresentationMotion.js';

const arts = JSON.parse(await readFile(new URL('../public/battle-assets/exports/default_guns.json', import.meta.url)));
function template() {
  const root = new THREE.Group(), magazine = new THREE.Group();
  root.userData.rifle = true;magazine.name='magazine';magazine.position.y=-.15;root.add(magazine);return root;
}

test('only the default rifle uses CC0 geometry; saved pixels remain exact and do not mutate', () => {
  const presentation=Object.create(BattlePresentation.prototype);
  presentation.world={arts};presentation.rifle=template();
  const saved=structuredClone(arts.rifle),before=JSON.stringify(saved);
  const custom=presentation.createWeapon(saved,'rifle'),stock=presentation.createWeapon(arts.rifle,'rifle');
  assert.ok(!custom.mesh.userData.rifle && stock.mesh.userData.rifle);
  assert.ok(custom.mesh.geometry.attributes.position.count>0);
  assert.equal(JSON.stringify(saved),before);
  const pistol=presentation.createWeapon(arts.pistol,'pistol');assert.ok(!pistol.mesh.userData.rifle);
  custom.dispose();stock.dispose();pistol.dispose();
});

test('reloading one rifle moves only its magazine and restores the grip and muzzle contract', () => {
  const source=template(),a=cloneBattleRifle(source),b=cloneBattleRifle(source),muzzle=a.muzzle.clone();
  a.animate({reload:.5});
  assert.ok(a.mesh.getObjectByName('magazine').position.y<-.3);
  assert.equal(b.mesh.getObjectByName('magazine').position.y,-.15);
  assert.equal(source.getObjectByName('magazine').position.y,-.15);
  a.animate({reload:0});assert.equal(a.mesh.getObjectByName('magazine').position.y,-.15);
  assert.deepEqual(a.muzzle,muzzle);assert.ok(a.muzzle.z>0);
});

test('training emits the same visual shot and precise impact events as a match', () => {
  const training=new BattleTraining('rifle',{},{}),seen=[];
  for(let i=0;i<12;i++){const room=training.tick(.05,{yaw:0,pitch:0,fire:i===0},()=>.5);seen.push(...room.effects);}
  assert.equal(seen.filter(e=>e.type==='shot').length,1);
  const impact=seen.find(e=>e.type==='impact');
  assert.equal(impact.target,'target1');assert.equal(impact.surface,'character');
  assert.ok(Math.abs(impact.z-(88+BATTLE_COMBAT_RULES.postures.standing.head.max[2]))<.0001);
  assert.equal(training.hits,1);assert.equal(training.room.players[0].weapon.magazine,23);
  assert.equal(new Set(seen.map(e=>e.id)).size,seen.length);
});

test('cosmetic particles have a hard budget, expire, and restart without leaked meshes', () => {
  const scene=new THREE.Scene(),feedback=new BattleCombatFeedback(scene),position=new THREE.Vector3();
  assert.equal(feedback.hurtRoll(),0);
  for(let i=0;i<30;i++)feedback.impact(position,{ground:true});
  assert.equal(feedback.active.length,80);
  feedback.update(1,performance.now()+1000);assert.equal(feedback.active.length,0);
  feedback.shot(position,0,{own:true,rifle:true});assert.ok(feedback.active.some(i=>i.kind==='shell'));
  feedback.clear();assert.equal(feedback.light.intensity,0);assert.equal(feedback.kick(),0);
  feedback.dispose();assert.equal(scene.children.length,0);
});

test('expired combat particles reuse their mesh and material without growing the pool',()=>{
  const scene=new THREE.Scene(),feedback=new BattleCombatFeedback(scene),position=new THREE.Vector3(),velocity=new THREE.Vector3(1,2,3);
  feedback.add('spark',position,velocity,{color:'#ff0000',life:.1});
  const first=feedback.active[0],mesh=first.mesh,material=mesh.material;
  feedback.update(.2,performance.now());assert.equal(feedback.active.length,0);assert.equal(feedback.poolSize,1);
  feedback.add('spark',position,velocity,{color:'#00ff00',life:.1});
  assert.equal(feedback.active[0],first);assert.equal(feedback.active[0].mesh,mesh);assert.equal(feedback.active[0].mesh.material,material);assert.equal(material.color.getHexString(),'00ff00');assert.equal(feedback.poolSize,0);
  feedback.clear();assert.equal(feedback.poolSize,1);feedback.dispose();assert.equal(feedback.poolSize,0);assert.equal(scene.children.length,0);
});

test('low battle quality caps combat particles while retaining visible feedback',()=>{
  const feedback=new BattleCombatFeedback(new THREE.Scene()),position=new THREE.Vector3();feedback.setBudget(.5);
  for(let i=0;i<20;i++)feedback.impact(position,{ground:true});assert.equal(feedback.maxActive,40);assert.equal(feedback.active.length,40);feedback.dispose();
});

test('reduced motion disables muzzle light, brass ejection and camera roll', () => {
  const feedback=new BattleCombatFeedback(new THREE.Scene());feedback.reduced=true;
  feedback.shot(new THREE.Vector3(),0,{own:true,rifle:true});feedback.hurt();
  assert.equal(feedback.active.length,0);assert.equal(feedback.light.intensity,0);assert.equal(feedback.hurtRoll(),0);
  feedback.dispose();
});

test('repeated hit flinches restore the original torso instead of accumulating rotation', () => {
  const avatar={joints:{},torso:new THREE.Group()};capturePresentationRig(avatar);
  for(let i=0;i<30;i++){resetPresentationPose(avatar);applyPresentationFlinch(avatar,.5);}
  assert.equal(avatar.torso.rotation.x,-.08);resetPresentationPose(avatar);assert.equal(avatar.torso.rotation.x,0);
});

test('shipped GLB dependencies and original CC0 license exist locally', async () => {
  const base=new URL('../public/battle-assets/models/rifle/',import.meta.url),bytes=await readFile(new URL('rifle.glb',base));
  assert.equal(bytes.readUInt32LE(0),0x46546c67);
  const json=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
  for(const image of json.images||[])if(image.uri)assert.ok((await readFile(new URL(image.uri,base))).length>0);
  assert.match(await readFile(new URL('LICENSE.txt',base),'utf8'),/Creative Commons Zero, CC0/);
});
