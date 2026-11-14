import test from 'node:test';
import assert from 'node:assert/strict';
import {BattleOnboarding} from '../src/game/minigames/battleOnboarding.js';
import {normalizeBattleControls} from '../src/game/minigames/battleControls.js';
import {BattleFrameStats,applyBattleQuality,restoreBattleQuality} from '../src/game/minigames/battlePerformance.js';
import {exportBattleStudy,parseBattleStudy,summarizeBattleStudy} from '../src/game/minigames/battleStudy.js';
import {resultLoadout,nextBattleTip,battleRoundPresentation} from '../src/game/minigames/battleResults.js';
import {battleLabelVisible} from '../src/game/minigames/battleReadability.js';
import {battleHeight} from '../src/game/minigames/battleTerrain.js';
import {finishBattleWorkshopLoad} from '../src/game/minigames/battleWorkshop.js';
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};};
const room={id:'live',phase:'playing',zone:[100,0,0],nextZone:{x:0,z:0,radius:30,in:20}};
const player={alive:true,x:0,z:0,weapon:{id:'p',category:'pistol',magazine:6},reloadMs:0,ammo:{pistol:16}};
test('elimination permits spectating only while the room is playing; natural end has no saving or spectator state for bots',()=>{
 const me={alive:false,placement:6},r={phase:'playing',practice:true,players:[me,{alive:true}]};
 assert.equal(battleRoundPresentation(r,me).canSpectate,true);const ended=battleRoundPresentation({...r,phase:'finished'},me);
 assert.equal(ended.canSpectate,false);assert.equal(ended.standing,'6위');assert.equal(ended.outcome,'탈락 · 6위');assert.match(ended.status,/친구와 연습 종료/);assert.doesNotMatch(ended.status,/저장 중|관전/);
});
test('victory and timeout ties retain their distinct final outcomes',()=>{
 const me={alive:true,placement:1},r={phase:'finished',practice:true,players:[me,{alive:false}]};
 assert.equal(battleRoundPresentation(r,me).outcome,'최후 생존 · 경기 종료');const tied=battleRoundPresentation({...r,players:[me,{alive:true}]},me);assert.equal(tied.standing,'공동 1위');assert.match(tied.outcome,/제한 시간 종료/);
});
test('real multiplayer result persistence still distinguishes saving from committed results',()=>{
 const me={alive:false,placement:4},r={phase:'finished',practice:false,players:[me,{alive:true}]};
 assert.equal(battleRoundPresentation(r,me).status,'경기 기록 저장 중…');assert.equal(battleRoundPresentation({...r,resultSaved:true},me).status,'경기 기록 저장 완료');
});
test('first match guide advances on actual aim, completed reload and safe circle check, then persists completion',()=>{
 const s=storage(),g=new BattleOnboarding(s,'a');g.observe(room,player,{scoped:true});assert.equal(g.steps.reload,false);g.observe(room,{...player,reloadMs:800});g.observe(room,{...player,weapon:{...player.weapon,magazine:8}},{mapOpen:true});assert.equal(g.enabled,false);assert.equal(new BattleOnboarding(s,'a').enabled,false);assert.equal(new BattleOnboarding(s,'b').enabled,true);
});
test('cancelled reload, weapon swap, inactive aim and local training never mark those steps completed',()=>{
 const g=new BattleOnboarding(storage(),'a');g.observe({...room,id:'training'},player,{scoped:true,mapOpen:true});assert.equal(g.steps.weapon,false);g.observe(room,{...player,reloadMs:500},{scoped:true,interactive:false});g.observe(room,player);assert.equal(g.steps.reload,false);assert.equal(g.steps.aim,false);g.observe(room,{...player,reloadMs:500});g.observe(room,{...player,weapon:{id:'new',magazine:8}});assert.equal(g.steps.reload,false);
});
test('guide follows remapped keys and can be skipped and explicitly restarted',()=>{
 const s=storage(),g=new BattleOnboarding(s,'a'),bindings={...normalizeBattleControls().bindings,pickup:'KeyJ'};assert.match(g.hint(bindings,room,{alive:true}),/\[J\]/);g.setEnabled(false);assert.equal(new BattleOnboarding(s,'a').enabled,false);g.setEnabled(true);assert.equal(g.steps.weapon,false);assert.equal(new BattleOnboarding(s,'a').enabled,true);
});
test('entering announced circle completes navigation without asking safe players to walk outside',()=>{
 const g=new BattleOnboarding(storage(),'a');g.observe(room,{...player,x:40});g.observe(room,player);assert.equal(g.steps.zone,true);assert.equal(g.hint(normalizeBattleControls().bindings,room,{...player,alive:false}),'');
});
test('frame statistics bound samples and exclude menu/hidden gaps while retaining genuine slow frames',()=>{
 const f=new BattleFrameStats();f.sample(0,true);f.sample(16,true);f.sample(116,true);f.sample(5000,false);f.sample(9000,true);f.sample(9016,true);assert.equal(f.view().samples,3);assert.equal(f.view().medianMs,16);assert.equal(f.view().p95Ms,100);for(let i=1;i<1500;i++)f.sample(9016+i*20,true,{calls:50,triangles:200});assert.equal(f.view().samples,1200);assert.equal(f.view().calls,50);assert.equal(f.view().triangles,200);
});
test('quality settings reduce resolution/shadows and restore shared renderer state on leaving',()=>{
 const r={ratio:2,shadowMap:{enabled:true},getPixelRatio(){return this.ratio;},setPixelRatio(v){this.ratio=v;},getSize(v){return v.set(1280,720);},setSize(){}},g={controls:{graphics:'low'},daylight:{sun:{castShadow:true,shadow:{map:null,mapSize:{x:2048,set(x){this.x=x;}}}}}};applyBattleQuality(g,r);assert.equal(r.ratio,.75);assert.equal(r.shadowMap.enabled,false);g.frameStats=new BattleFrameStats();g.frameStats.sample(0,true);g.frameStats.sample(500,true);g.controls.graphics='balanced';applyBattleQuality(g,r);assert.equal(g.frameStats.view().samples,0);assert.equal(r.shadowMap.enabled,true);assert.equal(g.daylight.sun.shadow.mapSize.x,1024);restoreBattleQuality(g);assert.equal(r.ratio,2);assert.equal(r.shadowMap.enabled,true);assert.equal(normalizeBattleControls({graphics:'invalid'}).graphics,'high');
});
test('export strips identity, artwork, coordinates and room IDs while bounding numeric data',()=>{
 const f=exportBattleStudy([{id:'private-room',ruleVersion:'v',status:'finished',practice:true,difficulty:'easy',cause:'zone',at:25,firstWeaponAt:Infinity,shotsHit:5,shotsFired:10,rematchedTo:'private-next',x:30,account:'secret',art:{pixels:[1]},performance:{samples:60,p95Ms:30,fps:60,graphics:'low',gpu:'private'}}],{participant:'P01',ruleVersion:'v'});const s=JSON.stringify(f);assert.ok(!/private|secret|pixels|account/.test(s));assert.equal(f.runs[0].firstWeaponAt,null);assert.equal(f.runs[0].rematchStarted,true);assert.equal(f.runs[0].performance.graphics,'low');assert.equal(parseBattleStudy(f).runs[0].rematchStarted,true);
});
test('study isolates bots and rule versions, excludes abandonment, and takes latest three completed runs per person',()=>{
 const make=(participant,practice,version='v')=>exportBattleStudy(Array.from({length:5},(_,i)=>({ruleVersion:version,practice,status:i===0?'left':'finished',firstWeaponAt:4,firstCombatAt:i===1?null:20,cause:'combat',at:30})),{participant,ruleVersion:version});const files=[make('P01',false),make('P02',true),make('P03',false,'old')];const s=summarizeBattleStudy(files,{ruleVersion:'v'});assert.equal(s.participants,1);assert.equal(s.runs,3);assert.equal(s.firstCombat,20);assert.equal(summarizeBattleStudy(files,{ruleVersion:'v',practice:true}).participants,1);assert.equal(summarizeBattleStudy([...files,make('P01',false)],{ruleVersion:'v'}).runs,3);
});
test('study rejects wrong formats, unassigned participant codes and oversized run lists',()=>{
 for(const value of [{format:'other'},{format:'drawn-gun-study-v1',participant:'Alice',ruleVersion:'v',runs:[]},{format:'drawn-gun-study-v1',participant:'P01',ruleVersion:'v',runs:Array(31).fill({})}])assert.throws(()=>parseBattleStudy(value));
});
test('result loadout only contains known categories and the next tip explains the measured problem',()=>{
 assert.deepEqual(resultLoadout({loadout:[{category:'rifle'},{category:'invalid'}]}),[{category:'rifle'}]);assert.match(nextBattleTip({cause:'zone'}),/수축/);assert.match(nextBattleTip({drySeconds:20}),/예비 탄약/);assert.match(nextBattleTip({shotsFired:20,shotsHit:0}),/사격장/);
});
test('enemy label needs server visibility and camera sight; a wall or hidden actor cannot reveal a label',()=>{
 const y=battleHeight(100,100),camera={x:100,y:y+1.2,z:105},p={x:100,z:100,visible:true,alive:true},wall={x:100,z:102,width:2,depth:1,height:3,baseY:y};assert.equal(battleLabelVisible(camera,p,[]),true);assert.equal(battleLabelVisible(camera,p,[wall]),false);assert.equal(battleLabelVisible(camera,{...p,visible:false},[]),false);assert.equal(battleLabelVisible(camera,{...p,alive:false},[]),false);
});
const workshop=()=>({epoch:1,assetsReady:Promise.resolve(),presentation:{ready:true},player:{position:{}},client:{artworks:async()=>({items:{pistol:{revision:2}}})},workshopLoading:true,workshopView:'workshop',paints:0,paintWorkshop(){this.paints++;}});
test('asset completion keeps an opened report visible while still refreshing the artwork bank',async()=>{
 let resolve;const g=workshop();g.assetsReady=new Promise(r=>resolve=r);const pending=finishBattleWorkshopLoad(g,1);g.workshopView='report';resolve();await pending;assert.equal(g.paints,0);assert.equal(g.workshopView,'report');assert.equal(g.bank.pistol.revision,2);assert.equal(g.workshopLoading,false);
});
test('workshop itself refreshes exactly once when its current load finishes',async()=>{const g=workshop();await finishBattleWorkshopLoad(g,1);assert.equal(g.paints,1);assert.equal(g.workshopLoading,false);});
test('a stale artwork response cannot replace a newer match or workshop state',async()=>{let resolve;const g=workshop();g.client.artworks=()=>new Promise(r=>resolve=r);const pending=finishBattleWorkshopLoad(g,1);await Promise.resolve();g.epoch=2;g.bank={current:true};resolve({items:{stale:true}});await pending;assert.deepEqual(g.bank,{current:true});assert.equal(g.paints,0);assert.equal(g.workshopLoading,true);});
test('asset failure preserves the selected report instead of replacing it with the workshop',async()=>{const g=workshop();g.presentation.ready=false;g.workshopView='report';await finishBattleWorkshopLoad(g,1);assert.match(g.error,/에셋/);assert.equal(g.paints,0);assert.equal(g.workshopLoading,false);});
