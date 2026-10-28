import test from 'node:test';
import assert from 'node:assert/strict';
import {battleLabelVisible} from '../src/game/minigames/battleReadability.js';
test('label occlusion accepts the production obstacle iterator and hides bodies behind a wall',()=>{
 const camera={x:-3,y:1.5,z:0},player={x:3,z:0,alive:true,visible:true};
 assert.equal(typeof battleLabelVisible(camera,player),'boolean');
 assert.equal(battleLabelVisible(camera,player,[]),true);
 assert.equal(battleLabelVisible(camera,player,[{x:0,z:0,baseY:0,width:1,depth:4,height:4}]),false);
 assert.equal(battleLabelVisible(camera,{...player,visible:false},[]),false);
});
