import test from 'node:test';
import assert from 'node:assert/strict';
import {FpsBattleInterface} from '../src/game/fps/battle-interface.js';
import {mountBattlePauseMenu} from '../src/game/fps/interface.js';

function fixture(){
  const nodes=new Map(),node=selector=>{if(!nodes.has(selector))nodes.set(selector,{hidden:false,dataset:{},style:{},attrs:{},classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},focus(){this.focused=true;}});return nodes.get(selector);};
  const buttons=['battle-resume','battle-settings','battle-leave','battle-guide'].map(id=>node(id));
  node('.fps-battle-observer').querySelectorAll=()=>[];
  const panel={hidden:true,querySelector:selector=>node(selector.match(/battle-[a-z]+/)?.[0]),querySelectorAll:()=>buttons};
  const calls=[];let guide=true;
  const ui=Object.assign(Object.create(FpsBattleInterface.prototype),{
    battleUiReady:true,stack:['assembling'],root:{dataset:{},querySelector:node},screen:node('screen'),menu:node('menu'),lobby:node('lobby'),battlePause:panel,kitPanel:{hidden:true},
    controls:Object.fromEntries(['enter','retry','rematch','leave'].map(id=>[id,node(id)])),setMap(){},
    actions:{selectedSlot:()=>0,observed:()=>null,observerCount:()=>0,getGuide:()=>guide,toggleGuide:()=>{guide=!guide;},enter:mode=>calls.push(['enter',mode]),onSettings:()=>calls.push(['settings']),leave:()=>calls.push(['leave'])},
  });
  const own={id:'a',name:'나',hp:100,connected:true,weaponIds:[],weaponSlots:[null,null,null],selectedSlot:0,actor:{player:{x:0,y:0,z:0,yaw:0},rifle:{weaponId:'rifle',magazine:30,reserve:150,phase:'ready'}}};
  const room={mapId:'garden',phase:'playing',players:[own],loot:[]};
  return {ui,room,node,calls};
}

test('battle starts directly without pointer capture and keeps its full menu until explicit resume',()=>{
  const {ui,room,node}=fixture();
  ui.accept(room,'a',false,'online');assert.equal(ui.mode,'playing');assert.equal(ui.screen.hidden,true);
  ui.pause();assert.equal(ui.mode,'pause');assert.equal(ui.battlePause.hidden,false);assert.equal(ui.menu.hidden,true);
  assert.equal(ui.screen.attrs['aria-label'],'게임 메뉴');assert.equal(node('battle-resume').focused,true);
  ui.accept(room,'a',false,'online');assert.equal(ui.mode,'pause');assert.equal(ui.battlePause.hidden,false);
  ui.resume();ui.accept(room,'a',false,'online');assert.equal(ui.mode,'playing');assert.equal(ui.screen.hidden,true);assert.equal(ui.battlePause.hidden,true);
});

test('loading, disconnection, death and results retain their dedicated states instead of auto entering',()=>{
  const {ui,room}=fixture();
  ui.accept({...room,phase:'countdown'},'a',false,'online');assert.equal(ui.mode,'assembling');
  ui.accept(room,'a',false,'reconnecting');assert.equal(ui.mode,'reconnecting');
  ui.accept({...room,players:[{...room.players[0],hp:0}]},'a',false,'online');assert.equal(ui.mode,'spectating');
  ui.accept({...room,phase:'finished'},'a',false,'online');assert.equal(ui.mode,'result');assert.equal(ui.screen.hidden,false);
});

test('the reused pause menu routes resume, settings, leave and guide with gamepad input preserved',()=>{
  const {ui,room,node,calls}=fixture();ui.accept(room,'a',false,'online');ui.pause();
  assert.equal(node('battle-guide').textContent,'첫 경기 안내 끄기');
  ui.act('battle-guide');assert.equal(node('battle-guide').textContent,'첫 경기 안내 켜기');
  ui.act('battle-guide');assert.equal(node('battle-guide').textContent,'첫 경기 안내 끄기');
  ui.act('battle-resume','gamepad');ui.act('battle-settings');ui.act('battle-leave');
  assert.deepEqual(calls,[['enter','gamepad'],['settings'],['leave']]);assert.equal(ui.focusable().length,4);
});

test('practice and battles mount the same existing menu markup',t=>{
  const previous=globalThis.document;globalThis.document={createElement:()=>({})};t.after(()=>{globalThis.document=previous;});
  let mounted;const panel=mountBattlePauseMenu({append(node){mounted=node;}});assert.equal(mounted,panel);assert.equal(panel.hidden,true);
  for(const label of ['게임 메뉴','계속하기','플레이 설정','멀티플레이 메인으로','battle-guide'])assert.ok(panel.innerHTML.includes(label),label);
});
