import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BattleTutorialTraining,BattleTutorialProgress,TUTORIAL_STEPS,TutorialMenuPad,tutorialDirection} from '../src/game/minigames/battleTutorial.js';
import {BattleTraining} from '../src/game/minigames/battleTraining.js';
import {normalizeBattleControls} from '../src/game/minigames/battleControls.js';
import {battleCategory} from '../src/game/minigames/battleModel.js';
const input={x:0,z:0,yaw:0,pitch:0,fire:false,aim:false,autoAmmo:false};
function frames(t,n,more={}){for(let i=0;i<n;i++){const v={...input,...more};t.tick(.05,v,()=>.5);t.observe({interactive:true,yaw:v.yaw,pitch:v.pitch,scoped:v.aim,mapOpen:v.mapOpen});}}
function begin(){const t=new BattleTutorialTraining({},{});t.observe({interactive:true,yaw:0});t.observe({interactive:true,yaw:.2});while(t.step.id==='move')frames(t,1,{z:-1});t.action('pickup',100);t.observe({interactive:true});return t;}

test('quick match never opens onboarding and the entry screen exposes optional practice tools',()=>{
 const royale=readFileSync(new URL('../src/game/minigames/battleRoyale.js',import.meta.url),'utf8'),view=readFileSync(new URL('../src/game/minigames/battleMultiplayerView.js',import.meta.url),'utf8');
 assert.match(royale,/onQuickMatch:\(\)=>this\.enterQueue\(\)/);assert.doesNotMatch(royale,/enterQueue[\s\S]{0,180}tutorialProgress\.shouldOffer/);
 for(const label of ['튜토리얼','감도 · 에임 테스트','BOT 연습 경기'])assert.match(view,new RegExp(label.replace(' · ',' \\· ')));
 assert.match(royale,/intent==='entry'\?'대전 화면으로'/);
});

test('ten steps complete only after actual movement, pickup, ADS hit, reload, swap, healing, upgrade and circle check',()=>{
 const art={pistol:{art:{pixels:[1,2,3],scope:{enabled:true}}}},before=JSON.stringify(art),t=new BattleTutorialTraining(art,{}),p=t.room.players[0];
 t.observe({interactive:true,yaw:0});t.observe({interactive:true,yaw:.2});assert.equal(t.step.id,'move');
 let safety=100;while(t.step.id==='move'&&safety--)frames(t,1,{z:-1});assert.ok(safety>0);assert.equal(t.step.id,'loot');
 t.action('pickup',100);t.observe({interactive:true});assert.equal(t.step.id,'aim');assert.equal(p.weapon.category,'pistol');
 frames(t,5,{aim:true,fire:true});assert.ok(t.hits>0);assert.equal(t.step.id,'reload');
 t.action('reload');frames(t,35);assert.equal(t.reloads,1);assert.equal(t.step.id,'swap');
 t.action('pickup',101);t.observe({interactive:true});assert.equal(t.step.id,'swap');t.action('slot',0);t.observe({interactive:true});assert.equal(t.step.id,'mobility');
 frames(t,3,{z:-1,sprint:true});frames(t,1,{crouch:true});assert.equal(t.step.id,'heal');assert.equal(p.hp,65);
 t.action('heal');frames(t,65);assert.equal(p.hp,100);assert.equal(p.heals,0);assert.equal(t.step.id,'upgrade');
 t.action('upgradeOpen');assert.ok(p.choices.length);t.action('upgrade',-1,{token:p.upgradeToken,choice:p.choices[0]});t.observe({interactive:true});assert.equal(t.step.id,'zone');
 t.observe({interactive:true,mapOpen:true});safety=100;while(!t.complete&&safety--)frames(t,1,{z:-1,crouch:false,mapOpen:true});assert.ok(safety>0);assert.equal(t.index,TUTORIAL_STEPS.length);assert.equal(t.complete,true);assert.equal(JSON.stringify(art),before);
 const ended=t.elapsed;frames(t,10,{fire:true,x:1});assert.equal(t.elapsed,ended);
});
test('inactive look, aiming without hitting and pretending to press next do not complete an action',()=>{
 const t=new BattleTutorialTraining({},{});t.observe({interactive:false,yaw:2});t.observe({interactive:true,yaw:0});assert.equal(t.step.id,'look');
 const a=begin();frames(a,20,{aim:true});a.action('next');assert.equal(a.step.id,'aim');frames(a,5,{aim:false,fire:true});assert.ok(a.hits>0);assert.equal(a.step.id,'aim');
});
test('cancelled reload and selecting the same slot cannot pass reload or swap checks',()=>{
 const t=begin(),p=t.room.players[0];frames(t,5,{aim:true,fire:true});t.action('reload');frames(t,3);t.action('pickup',101);frames(t,40);assert.equal(t.reloads,0);assert.equal(t.step.id,'reload');
 t.retry();t.action('reload');frames(t,50);assert.equal(t.step.id,'swap');const swaps=t.swaps;t.action('slot',p.slot);assert.equal(t.swaps,swaps);t.observe({interactive:true});assert.equal(t.step.id,'swap');
});
test('walking cancels healing without consuming it; retry repairs a fully upgraded training gun',()=>{
 const t=begin(),p=t.room.players[0];p.hp=65;p.heals=1;t.action('heal');frames(t,10);frames(t,1,{x:1});assert.equal(p.healMs,0);assert.equal(p.heals,1);assert.equal(p.hp,65);
 t.index=TUTORIAL_STEPS.findIndex(s=>s.id==='upgrade');p.weapon.mods={power:2,reload:2};t.retry();t.action('upgradeOpen');assert.ok(p.choices.length);assert.equal(p.chips,1);
});
test('tutorial progress is versioned and account scoped; interrupted runs do not count and storage failure remains usable',()=>{
 const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},a=new BattleTutorialProgress(storage,'a');assert.ok(a.shouldOffer);a.save('done');assert.equal(new BattleTutorialProgress(storage,'a').shouldOffer,false);assert.equal(new BattleTutorialProgress(storage,'b').shouldOffer,true);
 const b=new BattleTutorialProgress(storage,'b');b.save('skip');assert.equal(new BattleTutorialProgress(storage,'b').status,'skip');values.set(a.key,'garbage');assert.equal(new BattleTutorialProgress(storage,'a').status,'new');
 const bad=new BattleTutorialProgress({getItem(){throw Error('denied');},setItem(){throw Error('quota');}},'a');assert.ok(bad.shouldOffer);assert.equal(bad.save('done'),false);assert.equal(bad.shouldOffer,false);
});
test('instructions use remapped keys; subscribers detach and retry does not reset the artwork bank',()=>{
 const t=begin(),bindings={...normalizeBattleControls().bindings,pickup:'KeyJ',scope:'KeyK'};assert.match(t.description(bindings),/\[K\]/);t.index=2;assert.match(t.description(bindings),/\[J\]/);
 let count=0;const stop=t.subscribe(()=>count++);stop();t.retry();assert.equal(count,1);t.dispose();assert.equal(t.listeners.size,0);
});
test('gamepad menus ignore held confirm on entry/reconnect and repeat directions only at the bounded interval',()=>{
 const input=new TutorialMenuPad(),pad={axes:[0,0],buttons:Array.from({length:16},()=>({pressed:false}))};pad.buttons[0].pressed=true;assert.equal(input.sample(pad,0).confirm,false);assert.equal(input.sample(pad,300).confirm,false);pad.buttons[0].pressed=false;input.sample(pad,301);pad.buttons[0].pressed=true;assert.equal(input.sample(pad,302).confirm,true);assert.equal(input.sample(pad,303).confirm,false);
 pad.buttons[13].pressed=true;assert.equal(input.sample(pad,304).move,1);assert.equal(input.sample(pad,400).move,0);assert.equal(input.sample(pad,504).move,1);input.sample(null,505);assert.equal(input.sample(pad,506).confirm,false);assert.equal(input.sample(pad,507).move,0);
});
test('retry restores the current step inventory, pickups and target state while retaining prior completed steps',()=>{
 const t=begin(),p=t.room.players[0];frames(t,5,{aim:true,fire:true});t.action('reload');frames(t,35);assert.equal(t.step.id,'swap');const index=t.index,original=p.weapon.id,ammo=p.weapon.magazine,loot=t.room.loot.length;
 t.action('pickup',101);assert.equal(p.guns.filter(Boolean).length,2);t.room.players[1].hp=1;p.vault={x:20,z:20,tx:24,tz:20,elapsed:0,rise:1};p.lift=1;p.upgradeToken='expired';t.retry();
 assert.equal(t.index,index);assert.equal(p.guns.filter(Boolean).length,1);assert.equal(p.weapon.id,original);assert.equal(p.weapon.magazine,ammo);assert.equal(t.room.loot.length,loot);assert.equal(t.room.players[1].hp,100);assert.equal(t.reloadUntil,0);assert.equal(p.reloadMs,0);assert.equal(p.vault,null);assert.equal(p.lift,0);assert.equal(p.upgradeToken,null);
});
test('ADS hit completion uses the shot firing state, including scope release before a delayed impact',()=>{
 for(const aimed of [true,false]){
  const t=begin(),p=t.room.players[0],c=battleCategory(p.weapon.category);t.room.players[2].z=p.z-Math.min(c.range*.6,c.speed*.2);
  frames(t,1,{fire:true,aim:aimed});frames(t,10,{aim:!aimed});assert.ok(t.hits>0);assert.equal(t.step.id,aimed?'reload':'aim');
 }
});
test('automatic ammunition pickup never equips tutorial guns or bypasses the manual pickup objective',()=>{
 const t=new BattleTutorialTraining({},{}),p=t.room.players[0];t.observe({interactive:true,yaw:0});t.observe({interactive:true,yaw:.2});
 let safety=100;while(t.step.id==='move'&&safety--)frames(t,1,{z:-1,autoAmmo:true});frames(t,5,{autoAmmo:true});
 assert.ok(safety>0);assert.equal(t.step.id,'loot');assert.equal(p.weapon,null);assert.equal(p.guns.filter(Boolean).length,0);assert.equal(t.room.loot.length,3);
 t.action('pickup',101);t.observe({interactive:true});assert.equal(t.step.id,'aim');assert.equal(p.weapon.category,'rifle');assert.equal(p.guns.filter(Boolean).length,1);
});
test('a player who turns away can find the objective using camera-relative directions, including wraparound and arrival',()=>{
 const player={x:0,z:10},objective={x:0,z:0,radius:1};
 assert.equal(tutorialDirection(player,objective,0).sector,0);assert.match(tutorialDirection(player,objective,Math.PI).label,/뒤쪽/);
 assert.equal(tutorialDirection(player,objective,-Math.PI/2).sector,2);assert.equal(tutorialDirection(player,objective,Math.PI/2).sector,6);
 assert.equal(tutorialDirection(player,objective,Math.PI*2).sector,0);assert.match(tutorialDirection({x:0,z:.5},objective).label,/안에/);
});
test('missed shots and an already full replacement gun explain the exact recovery action before reload has been taught',()=>{
 const t=begin(),p=t.room.players[0],bindings=normalizeBattleControls().bindings;
 p.weapon.magazine=0;assert.match(t.status(bindings),/\[R\].*장전/);assert.equal(t.step.id,'aim');
 p.ammo[p.weapon.category]=0;assert.match(t.status(bindings),/Esc.*다시 시도/);t.retry();assert.ok(p.weapon.magazine>0);assert.ok(p.ammo[p.weapon.category]>0);
 frames(t,5,{aim:true,fire:true});assert.equal(t.step.id,'reload');t.action('pickup',101);assert.match(t.status(bindings),/가득.*한 발/);
});
test('mobility explains ADS and crouch blockers, and respects hold versus toggle sprint instructions',()=>{
 const t=begin(),p=t.room.players[0],bindings={...normalizeBattleControls().bindings,scope:'KeyK',sprint:'KeyJ'};
 t.index=TUTORIAL_STEPS.findIndex(s=>s.id==='mobility');t.enterStep();frames(t,2,{z:-1,sprint:true,aim:true});assert.equal(t.didSprint,false);assert.match(t.status(bindings),/\[K\].*끄세요/);
 frames(t,1,{crouch:true});assert.match(t.status(bindings),/다시 눌러 선 뒤/);assert.match(t.description(bindings,{sprintToggle:true}),/\[J\].*한 번/);
 frames(t,1,{z:-1,sprint:true,crouch:false});assert.equal(t.didSprint,true);assert.match(t.description(bindings),/달리기 완료/);frames(t,1,{crouch:true});assert.equal(t.step.id,'heal');
});
test('healing cancellation explains that the item is retained and status updates follow actual countdown changes',()=>{
 const t=begin(),p=t.room.players[0],bindings=normalizeBattleControls().bindings;t.index=TUTORIAL_STEPS.findIndex(s=>s.id==='heal');t.enterStep();
 let changes=0;t.subscribe(()=>changes++);t.action('heal');frames(t,1);assert.match(t.status(bindings),/회복 중.*3초/);frames(t,1,{x:1});assert.match(t.status(bindings),/취소.*아이템은 그대로.*\[3\]/);assert.equal(p.heals,1);assert.ok(changes>=3);
 t.action('heal');frames(t,65);assert.equal(t.step.id,'upgrade');assert.equal(p.hp,100);
});
test('tutorial upgrade waits for explicit selection without changing the ordinary range auto-selection rule',()=>{
 const t=begin(),p=t.room.players[0];t.index=TUTORIAL_STEPS.findIndex(s=>s.id==='upgrade');t.enterStep();t.action('upgradeOpen');const choices=[...p.choices],chips=p.chips;
 frames(t,450);assert.deepEqual(p.choices,choices);assert.equal(p.chips,chips);assert.equal(t.step.id,'upgrade');assert.equal(p.upgradeMs,0);
 t.action('upgrade',-1,{token:p.upgradeToken,choice:choices[0]});t.observe({interactive:true});assert.equal(t.step.id,'zone');
 const range=new BattleTraining('pistol',{},{});range.action('upgradeOpen');for(let i=0;i<180;i++)range.tick(.05,input);assert.equal(range.room.players[0].chips,2);
});
