import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHongdaePlayground } from '../src/game/hongdaePlayground.js';
test('Hongdae entrance opens battle royale and marks the playground like other games', () => {
  const M = new Proxy({}, {get: () => () => {}}), calls = [], markers = [], world = {interactables: []}, l = {id:'hongdaePark',x:10,z:20};
  buildHongdaePlayground({M,col(){},colC(){},add(){},world,l,
    sign(title,name){world.interactables.push({at:l.id,kind:'dialog',name});},
    mini(...args){calls.push(args);},
    marker(...args){markers.push(args);},
  });
  assert.equal(world.interactables[0].name,'홍대 놀이터 (마포구)'); assert.equal(world.interactables[0].hidden,true);
  assert.deepEqual(calls,[['battleroyale','그림 총 배틀로얄 · 4~8인',0,3.1,0,3.8,1.5]]);
  assert.deepEqual(markers,[[0,3.7,0]]);
});
