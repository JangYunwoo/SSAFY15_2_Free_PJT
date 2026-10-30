import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {BattlePresentation} from '../src/game/minigames/battlePresentation.js';
import {cloneBattleSidearm,SIDEARM_MODELS} from '../src/game/minigames/battleSidearms.js';
import {BattleCombatFeedback} from '../src/game/minigames/battleCombatFeedback.js';
import {BATTLE_FIRE_FEEL,sampleWeaponKick,sampleShotgunPump} from '../src/game/minigames/battleWeaponFeel.js';
import {BattleTraining} from '../src/game/minigames/battleTraining.js';

const arts=JSON.parse(await readFile(new URL('../public/battle-assets/exports/default_guns.json',import.meta.url)));
function template(category){
  const root=new THREE.Group();root.userData={weaponCategory:category,muzzle:[0,.2,.6],ejection:[.1,.2,.1]};
  for(const name of category==='pistol'?['slide','sidearm-magazine']:['pump']){const part=new THREE.Group();part.name=name;part.position.set(0,.2,.4);root.add(part);}
  return root;
}
for(const category of ['pistol','shotgun']){
  test(category+': default models load while saved artwork and scopes stay exact',()=>{
    const p=Object.create(BattlePresentation.prototype);p.world={arts};p.defaultWeapons={[category]:template(category)};
    const saved=structuredClone(arts[category]);saved.scope={enabled:true,pixels:[...saved.pixels]};const before=JSON.stringify(saved);
    const stock=p.createWeapon(arts[category],category),custom=p.createWeapon(saved,category);
    assert.equal(stock.mesh.userData.weaponCategory,category);assert.ok(custom.mesh.isMesh);assert.ok(!custom.mesh.userData.weaponCategory);
    assert.equal(JSON.stringify(saved),before);custom.dispose();stock.dispose();
    p.defaultWeapons[category]=null;const fallback=p.createWeapon(arts[category],category);assert.ok(fallback.mesh.isMesh);fallback.dispose();
  });
  test(category+': parts animate independently, settle, and never move muzzle or source',()=>{
    const source=template(category),a=cloneBattleSidearm(source),b=cloneBattleSidearm(source),muzzle=a.muzzle.clone();
    a.animate({reload:.5,kick:1,fireAge:.26});
    const name=category==='pistol'?'slide':'pump';assert.ok(a.mesh.getObjectByName(name).position.z<.4);
    assert.equal(source.getObjectByName(name).position.z,.4);assert.equal(b.mesh.getObjectByName(name).position.z,.4);
    a.animate({reload:0,kick:0,fireAge:1});assert.equal(a.mesh.getObjectByName(name).position.z,.4);
    assert.deepEqual(a.muzzle,muzzle);
  });
  test(category+': shipped original model, local texture, provenance and CC0 license are complete',async()=>{
    const base=new URL(`../public/battle-assets/models/${category}/`,import.meta.url),bytes=await readFile(new URL(category+'.glb',base));
    const json=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
    assert.equal(bytes.readUInt32LE(0),0x46546c67);for(const image of json.images||[])if(image.uri)assert.ok((await readFile(new URL(image.uri,base))).length);
    assert.match(await readFile(new URL('LICENSE.txt',base),'utf8'),/Creative Commons Zero, CC0/);
    const info=JSON.parse(await readFile(new URL('source.json',base),'utf8'));assert.equal(info.license,'CC0-1.0');assert.equal(info.creator,'Kenney');
    assert.ok(SIDEARM_MODELS[category].muzzle[2]>0);
  });
}
test('pistol brass ejects immediately; shotgun ejects exactly one delayed hull, not one per pellet',()=>{
  const feedback=new BattleCombatFeedback(new THREE.Scene()),position=new THREE.Vector3();
  feedback.shot(position,0,{own:true,category:'pistol'});assert.equal(feedback.active.filter(i=>i.kind==='shell').length,1);
  feedback.clear();feedback.shot(position,0,{own:true,category:'shotgun'});assert.equal(feedback.pending.length,1);assert.equal(feedback.active.filter(i=>i.kind==='hull').length,0);
  feedback.update(.08,performance.now());assert.equal(feedback.pending.length,1);
  feedback.update(.08,performance.now());assert.equal(feedback.pending.length,0);assert.equal(feedback.active.filter(i=>i.kind==='hull').length,1);
  feedback.clear();feedback.shot(position,0,{category:'shotgun'});feedback.clear();feedback.update(.2,performance.now());assert.equal(feedback.active.length,0);assert.equal(feedback.pending.length,0);
  feedback.dispose();
});
test('pistol returns quickly, shotgun has a larger slower kick and a complete pump cycle',()=>{
  assert.ok(BATTLE_FIRE_FEEL.shotgun.kickZ>BATTLE_FIRE_FEEL.pistol.kickZ*2);
  assert.ok(sampleWeaponKick('shotgun',.15)>sampleWeaponKick('pistol',.15));
  for(const t of [-1,0,.07,.5,Infinity])assert.equal(sampleShotgunPump(t),0);
  assert.ok(sampleShotgunPump(.26)>.99);assert.equal(sampleWeaponKick('pistol',Infinity),0);
  assert.equal(sampleWeaponKick('shotgun',1),0);
});
test('shotgun six pellet impacts stay inside the shared effect budget and reduced motion has no casings',()=>{
  const feedback=new BattleCombatFeedback(new THREE.Scene()),position=new THREE.Vector3();
  for(let i=0;i<6;i++)feedback.impact(position,{character:true,category:'shotgun'});assert.equal(feedback.active.length,18);
  feedback.clear();feedback.reduced=true;
  for(const category of ['pistol','shotgun'])feedback.shot(position,0,{own:true,category});
  assert.equal(feedback.active.length,0);assert.equal(feedback.pending.length,0);assert.equal(feedback.light.intensity,0);feedback.dispose();
});
test('sidearm fire keeps shared ammunition, cadence, pellet count and damage',()=>{
  for(const [category,damage,pellets]of [['pistol',20,1],['shotgun',54,6]]){
    const training=new BattleTraining(category,{},{}),me=training.room.players[0],rounds=me.weapon.magazine;let shotCount=0,impacts=0;
    // Keep this full-damage/cadence check inside both categories' effective range.
    for(const target of training.room.players.slice(1))target.z=92;
    for(let i=0;i<8;i++){const r=training.tick(.05,{yaw:0,pitch:0,fire:i===0},()=>.5);shotCount+=r.effects.filter(e=>e.type==='shot').length;impacts+=r.effects.filter(e=>e.type==='impact').length;}
    assert.equal(shotCount,1);assert.equal(impacts,pellets);assert.equal(me.weapon.magazine,rounds-1);assert.equal(me.damage,damage);
  }
});
