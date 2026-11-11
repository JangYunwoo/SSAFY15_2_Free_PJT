import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createFishingPointerInput} from '../src/game/fishingPointer.js';
import {createFishingSpaceInput} from '../src/game/fishingKeyboard.js';
import {WorldSeaFishing} from '../src/game/worldSeaFishing.js';
import {createBite} from '../src/game/fishingBite.js';
const key=()=>({code:'Space',target:{id:'view',tagName:'CANVAS'},preventDefault(){},stopImmediatePropagation(){}});
function fixture(){
 const fish=Object.create(WorldSeaFishing.prototype);Object.assign(fish,{phase:'bite',held:false,run:{...createBite(),phase:'hook',challenge:{presses:8,windowMs:4000},hookMs:100},mash(){},land(){this.phase='claim';},message(){},meter(){},hideCard(){}});
 const captures=new Set(),canvas={setPointerCapture:id=>captures.add(id),hasPointerCapture:id=>captures.has(id),releasePointerCapture:id=>captures.delete(id)};
 const state={active:true,blocked:false};
 const pointer=createFishingPointerInput({canvas,context:()=>state,press:()=>fish.press('pointer'),release:()=>fish.release('pointer'),cancel:()=>fish.cancelInput()});
 const keyboard=createFishingSpaceInput({context:()=>({...state,phase:fish.phase}),press:()=>fish.press('keyboard'),release:()=>fish.release('keyboard')});
 return {fish,pointer,keyboard,state,captures};
}
test('click and Space both advance the same mash when alternated or overlapped',()=>{
 const {fish,pointer,keyboard}=fixture();
 pointer.down({pointerId:1,button:0});fish.run.hookMs+=100;
 keyboard.down(key());assert.equal(fish.run.presses,2,'keyboard is not blocked by a held pointer');
 keyboard.up(key());assert.equal(fish.held,true,'the pointer still owns its own hold');
 pointer.up({pointerId:1,button:0});assert.equal(fish.held,false);
 fish.run.hookMs+=100;keyboard.down(key());keyboard.up(key());assert.equal(fish.run.presses,3);
 fish.run.hookMs+=100;pointer.down({pointerId:2,button:0});pointer.up({pointerId:2,button:0});assert.equal(fish.run.presses,4);
});
test('clicking through catch results can be followed immediately by Space charging the next cast',()=>{
 const {fish,pointer,keyboard}=fixture();fish.phase='caught';fish.showcase={};fish.endShowcase=()=>{fish.showcase=null;};fish.dismiss=()=>{fish.phase='ready';};
 pointer.down({pointerId:1,button:0});pointer.up({pointerId:1,button:0});assert.equal(fish.showcase,null);
 keyboard.down(key());assert.equal(fish.phase,'ready');keyboard.up(key());
 keyboard.down(key());assert.equal(fish.phase,'charge');
 pointer.up({pointerId:99,button:0});assert.equal(fish.phase,'charge','unrelated mouse release cannot release Space');
 fish.cancelInput();keyboard.up(key());assert.equal(fish.phase,'ready');
});
test('pointer capture, release outside canvas, cancellation and blocked focus do not leave a stuck input',()=>{
 const {fish,pointer,keyboard,state,captures}=fixture();
 pointer.down({pointerId:7,button:0});assert.ok(captures.has(7));
 assert.equal(pointer.up({pointerId:8,button:0}),false);assert.equal(fish.held,true);
 pointer.up({pointerId:7,button:0});assert.equal(fish.held,false);assert.equal(captures.size,0);
 pointer.down({pointerId:7,button:0});pointer.cancel({pointerId:7});assert.equal(fish.held,false);
 pointer.down({pointerId:7,button:0});state.blocked=true;pointer.up({pointerId:7,button:0});assert.equal(fish.held,false);
 state.blocked=false;fish.run.hookMs+=100;keyboard.down(key());keyboard.up(key());assert.equal(fish.held,false);
 assert.equal(pointer.down({pointerId:7,button:2}),false);assert.equal(pointer.down({pointerId:8,button:0,isPrimary:false}),false);
});
test('Space on other windows still cannot cast, while game canvas Space is captured outside bite',()=>{
 const {fish,keyboard}=fixture();fish.phase='ready';
 assert.equal(keyboard.down({...key(),target:{tagName:'BUTTON'}}),false);
 assert.equal(keyboard.down(key()),true);assert.equal(fish.phase,'charge');fish.cancelInput();keyboard.up(key());
});
