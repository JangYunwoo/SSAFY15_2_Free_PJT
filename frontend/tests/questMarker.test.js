import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createQuestMarker, questMarkerHeight, questMarkerSymbol, QUEST_MARKER_SIZE } from '../src/game/questMarker.js';
import { PERSON } from '../src/game/seoulMap.js';
import { U, WORLD_CURVE } from '../src/game/toon.js';
import * as THREE from 'three';

test('NPC markers prioritise rewards and still offer other quests while one is active', () => {
  assert.equal(questMarkerSymbol(['active', 'open']), '!');
  assert.equal(questMarkerSymbol(['open', 'ready']), '?');
  assert.equal(questMarkerSymbol(['active', 'done', 'locked', 'unavailable']), null);
  assert.equal(questMarkerSymbol([]), null);
});

test('large quest symbols keep their bottom above the actual head, including scaled and elevated NPCs',()=>{
  for(const [base,height,scale] of [[0,1.5,PERSON],[3,1.7,.8]]){
    const villager={av:{height,root:{position:{y:base},scale:{y:scale}}}};
    for(const time of [0,Math.PI/6,Math.PI/2]){
      const gap=questMarkerHeight(villager,time)-QUEST_MARKER_SIZE.height/2-(base+height*scale);
      assert.ok(Math.abs(gap-QUEST_MARKER_SIZE.headGap)<1e-12);
    }
  }
  assert.equal(questMarkerHeight({},0),1.5*PERSON+QUEST_MARKER_SIZE.height/2+QUEST_MARKER_SIZE.headGap);
});

test('outlined yellow symbols follow world curvature, switch states and release both textures',()=>{
  const oldDocument=globalThis.document,draws=[];
  globalThis.document={createElement:()=>{
    const context=new Proxy({}, {get:(_target,key)=> (...args)=>draws.push([key,...args]),set:(target,key,value)=>{target[key]=value;draws.push(['style',key,value]);return true;}});
    return {getContext:()=>context};
  }};
  try{
    const marker=createQuestMarker(),sprite=marker.sprite;
    assert.equal(sprite.visible,false);
    assert.equal(sprite.scale.x,QUEST_MARKER_SIZE.width);assert.equal(sprite.scale.y,QUEST_MARKER_SIZE.height);
    marker.update('!',1,2,3);const offer=sprite.material;
    assert.equal(sprite.visible,true);assert.deepEqual(sprite.position.toArray(),[1,2,3]);
    assert.equal(offer.map.image.width,512);assert.equal(offer.map.image.height,640);
    assert.deepEqual(draws.filter(([name])=>name==='scale'),[['scale',4,4],['scale',4,4]]);
    assert.equal(offer.depthTest,true);assert.equal(offer.depthWrite,false);assert.equal(offer.toneMapped,false);
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.sprite.vertexShader};
    offer.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uCurve,U.uCurve,'uses the active world/first-person camera curvature');
    assert.match(shader.vertexShader,/uniform float uCurve;/);
    assert.match(shader.vertexShader,/mvPosition\.y -= mvPosition\.z \* mvPosition\.z \* uCurve;\s*gl_Position = projectionMatrix \* mvPosition;/);
    assert.equal(offer.customProgramCacheKey(),'quest-marker-world-curve');
    marker.update('?',4,5,6);const reward=sprite.material;assert.notEqual(reward,offer);
    assert.deepEqual(sprite.position.toArray(),[4,5,6]);
    marker.update(null,0,0,0);assert.equal(sprite.visible,false);
    marker.update('unavailable',0,0,0);assert.equal(sprite.visible,false);
    marker.update('!',1,2,3);assert.equal(sprite.material,offer);assert.equal(sprite.visible,true);
    assert.equal(draws.filter(([name])=>name==='roundRect'||name==='fill').length,0);
    assert.equal(draws.filter(([name])=>name==='stroke').length,8);
    assert.deepEqual(draws.filter(([name,key])=>name==='style'&&key==='strokeStyle').map(([, ,value])=>value),['#624421','#fff15a','#624421','#ffe94a']);
    assert.deepEqual(draws.filter(([name,key])=>name==='style'&&key==='lineWidth').map(([, ,value])=>value),[44,34,44,34]);
    let textures=0,materials=0;
    for(const material of [offer,reward]){material.map.addEventListener('dispose',()=>textures++);material.addEventListener('dispose',()=>materials++);}
    marker.dispose();assert.equal(textures,2);assert.equal(materials,2);
    const highlighted = createQuestMarker({ throughWalls: true });
    highlighted.update('!', 1, 2, 3);
    assert.equal(highlighted.sprite.material.depthTest, false);
    assert.equal(highlighted.sprite.material.depthWrite, false);
    assert.ok(highlighted.sprite.renderOrder > sprite.renderOrder);
    highlighted.dispose();
  }finally{if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;}
});

test('Remi marker follows the quest NPC only during the nearby active story step', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const source = engine.slice(engine.indexOf('  function updateRemiStoryMarker('), engine.indexOf('  // 같은 수첩으로'));
  const mainStory = { snapshot: { status: 'ACTIVE', currentStep: 'TALK_TO_LOCAL' } };
  const calls = [], llmNpcs = new Map();
  const update = runInNewContext(`${source}\nupdateRemiStoryMarker;`, {
    mainStory, mode: 'world', save: { authenticated: true }, llmNpcs,
    remiEntrance: { villager: { x: 4, z: 8 } }, questMarkerHeight: () => 2,
    remiStoryMarker: { update: (...args) => calls.push(args) },
  });
  update({ x: 0, z: 0 }, true);
  llmNpcs.set('karaoke', { npc: { x: 9, z: 5 } });
  update({ x: 0, z: 0 }, true);
  update({ x: 100, z: 0 }, true);
  mainStory.snapshot.currentStep = 'DISCOVER_FIRST_PLACE';
  update({ x: 0, z: 0 }, true);
  assert.deepEqual(calls, [['!', 4, 2, 8], ['!', 9, 2, 5], [null], [null]]);
});

test('near and distant quest anchors receive the same vertical bend as the NPC head',()=>{
  const villager={av:{height:1.5,root:{position:{y:2},scale:{y:PERSON}}}};
  const head=2+1.5*PERSON;
  const offset=QUEST_MARKER_SIZE.height/2+QUEST_MARKER_SIZE.headGap;
  for(const curve of [0,WORLD_CURVE,WORLD_CURVE*.25]){
    for(const depth of [-5,-25,-70,-110]){
      const headOnScreen=head-depth*depth*curve;
      const markOnScreen=questMarkerHeight(villager)-depth*depth*curve;
      assert.ok(Math.abs(markOnScreen-headOnScreen-offset)<1e-12);
    }
  }
});
