import test from 'node:test';
import assert from 'node:assert/strict';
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
