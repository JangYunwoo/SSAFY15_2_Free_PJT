import test from 'node:test';
import assert from 'node:assert/strict';
import {navigationControls,stopAutoOnEscape,setTutorialInputBlock} from '../src/game/navigationControls.js';
import {createNavigator,walkingStep,reachedDestination} from '../src/game/navigation.js';

const menus=['bag','questLog','npcBook','phone','garage','mapBig','propertyPanel','homeInvite','npcLook','chatOpen','photo'];
test('browsing any island menu keeps automatic travel enabled and blocks direct movement',()=>{
 for(const key of menus)assert.deepEqual(navigationControls({[key]:{}}),{manual:false,automatic:true},key);
 assert.deepEqual(navigationControls({bag:{},questLog:{},phone:{}}),{manual:false,automatic:true});
 assert.deepEqual(navigationControls({}),{manual:true,automatic:true});
});
test('dialogs, activities and authentication block travel until dismissed · lost focus blocks only direct movement',()=>{
 for(const key of ['tutorialDialogOpen','exitConfirm','authExpired','shop','casino']){
  assert.deepEqual(navigationControls({[key]:true,bag:{}}),{manual:false,automatic:false},key);
  assert.equal(navigationControls({[key]:false}).automatic,true);
 }
 for(const key of ['dialog','subway','cab','tour','seaFishing'])assert.deepEqual(navigationControls({}, {[key]:true}),{manual:false,automatic:false},key);
 assert.deepEqual(navigationControls({}, {focused:false}),{manual:false,automatic:true},'다른 창을 봐도 자동이동은 계속');
 assert.deepEqual(navigationControls({shop:true}, {focused:false}),{manual:false,automatic:false});
 assert.equal(navigationControls({}, {focused:true}).automatic,true);
});
test('Escape closes browsing panels without cancelling travel, and stops travel on the bare world',()=>{
 for(const key of menus)assert.equal(stopAutoOnEscape('Escape',true,navigationControls({[key]:{}})),false,key);
 assert.equal(stopAutoOnEscape('Escape',true,navigationControls({})),true);
 assert.equal(stopAutoOnEscape('Escape',false,navigationControls({})),false);
 assert.equal(stopAutoOnEscape('KeyM',true,navigationControls({})),false);
 assert.equal(stopAutoOnEscape('Escape',true,navigationControls({}, {dialog:true})),false);
});
test('tutorial cleanup and repeated notifications do not reset input or automatic navigation',()=>{
 let state={tutorialDialogOpen:false},clears=0,writes=0;
 const guide=createNavigator({canWalk:()=>true,draw(){},clear(){}});guide.start({x:0,z:0},{x:8,z:0,name:'상점'});const route=guide.current;
 const context={get:()=>state,clearInput:()=>clears++,set:patch=>{writes++;state={...state,...patch};}};
 setTutorialInputBlock(false,context);assert.equal(clears,0);assert.equal(writes,0);
 setTutorialInputBlock(true,context);assert.equal(clears,1);assert.equal(writes,1);assert.equal(navigationControls(state).automatic,false);
 setTutorialInputBlock(true,context);assert.equal(clears,1);assert.equal(writes,1);
 setTutorialInputBlock(false,context);assert.equal(clears,1);assert.equal(writes,2);assert.equal(navigationControls(state).automatic,true);
 assert.equal(guide.current,route);
});
test('actual route advances while switching menus, keeps going without focus, pauses for a dialog and ends on arrival',()=>{
 const position={x:0,z:0};let cleared=0;
 const guide=createNavigator({canWalk:()=>true,draw(){},clear(){cleared++;}});
 guide.start(position,{x:10,z:0,name:'목적지'});const route=guide.current;let index=1;
 const advance=(state,focused=true,dialog=false)=>{
  if(navigationControls(state,{focused,dialog}).automatic){const step=walkingStep(route.path,position,index,.15);index=step.index;position.x+=step.x;position.z+=step.z;}
 };
 for(const key of menus){const before={...position};advance({[key]:{}});assert.notDeepEqual(position,before,key);assert.equal(guide.current,route);}
 const unfocused={...position};advance({},false);assert.notDeepEqual(position,unfocused,'다른 창을 봐도 걸어감');
 const paused={...position};for(let i=0;i<10;i++)advance({bag:{}},true,true);assert.deepEqual(position,paused);assert.equal(guide.current,route);
 for(let i=0;i<100&&!reachedDestination(route.path,position,()=>true);i++)advance({questLog:{}});
 assert.ok(reachedDestination(route.path,position,()=>true));guide.stop();assert.equal(guide.current,null);assert.equal(cleared,1);
});
