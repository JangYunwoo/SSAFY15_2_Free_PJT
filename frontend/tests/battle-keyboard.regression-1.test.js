import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Regression: ISSUE-004 — island voice hotkey and Tab bypass battle input ownership.
// Found by /qa on 2026-10-26
// Report: .gstack/qa-reports/input-ui-20261026-01/report.md
// Execute the actual engine boundary without booting unrelated WebGL/world services.
const source=fs.readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
const handler=source.slice(source.indexOf('  function onKeyDown(e) {'),source.indexOf('  const onKeyUp ='));
function fixture(route){
 const actions=[],keys=new Set(['KeyW']);
 const mini={meta:{id:'battleroyale'},firstPerson:true,localMenu:false,state:'play',
  keyDown:code=>actions.push(code),handleEscape:()=>true,pauseFirstPerson(){this.localMenu=true;actions.push('pause');}};
 const context={mode:'mini',mini,keys,ui:{get:()=>({})},PTT_KEY:'KeyB',voice:{active:false,setPushToTalk:()=>actions.push('voice')},MOVE_KEYS:[],navigation:null,hideHint(){},handleBattleKeyDown:route};
 vm.createContext(context);const down=vm.runInContext(handler+';onKeyDown;',context);
 const event=(code,patch={})=>({code,repeat:false,target:{tagName:'CANVAS',closest:()=>null},preventDefault(){this.defaultPrevented=true;},...patch});
 return {down,keys,actions,mini,event};
}

test('integrated battle receives B once instead of island push-to-talk',async()=>{
 const route=await import('../src/game/minigames/battleKeyboard.js').catch(()=>({}));
 const h=fixture(route.handleBattleKeyDown);h.down(h.event('KeyB'));
 assert.deepEqual(h.actions,['KeyB']);
});

test('Tab opens battle menu and clears held movement instead of moving focus out',async()=>{
 const route=await import('../src/game/minigames/battleKeyboard.js').catch(()=>({}));
 const h=fixture(route.handleBattleKeyDown),e=h.event('Tab');h.down(e);
 assert.deepEqual(h.actions,['pause']);assert.equal(h.keys.size,0);assert.equal(e.defaultPrevented,true);
});

test('duplicate down and held key after menu cannot retrigger gameplay; fresh press can',async()=>{
 const {handleBattleKeyDown}=await import('../src/game/minigames/battleKeyboard.js');
 const h=fixture(handleBattleKeyDown);h.keys.clear();h.down(h.event('KeyQ'));h.down(h.event('KeyQ'));
 assert.deepEqual(h.actions,['KeyQ']);h.down(h.event('Tab'));h.mini.localMenu=false;
 h.down(h.event('KeyW',{repeat:true}));assert.equal(h.keys.has('KeyW'),false);
 h.down(h.event('KeyW'));assert.equal(h.keys.has('KeyW'),true);
});

test('menu controls and editable dialogs do not leak actions to the battle',async()=>{
 const {handleBattleKeyDown}=await import('../src/game/minigames/battleKeyboard.js');
 const h=fixture(handleBattleKeyDown);
 for(const target of [{tagName:'INPUT'},{tagName:'DIV',isContentEditable:true},{tagName:'BUTTON',closest:s=>s.includes('button')?{}:null},{tagName:'SELECT'}])h.down(h.event('KeyR',{target}));
 h.mini.localMenu=true;h.down(h.event('KeyR'));assert.deepEqual(h.actions,[]);
});
