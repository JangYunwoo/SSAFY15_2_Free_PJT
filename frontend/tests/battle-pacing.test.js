import test from 'node:test';
import assert from 'node:assert/strict';
import {battlePlayLogKey,loadBattlePlayLog,recordBattlePlay,linkBattleRematch,summarizeBattlePlays,battleMetricLines} from '../src/game/minigames/battlePlayLog.js';
import {battleCrosshairBloom,nextBattleZoneAdvice,weaponHandlingHint} from '../src/game/minigames/battleTuning.js';
import {BattlePlayerFeedback} from '../src/game/minigames/battlePlayerFeedback.js';
import {BATTLE_RULES as RULES} from '../src/game/minigames/battleModel.js';
import {ReviewAudio} from '../src/review/effects.js';
const storage=()=>{const data=new Map();return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};};
const telemetry={firstWeaponAt:2,firstCategory:'pistol',firstCombatAt:20,combatDamageTaken:30,zoneDamageTaken:70,shotsFired:12,shotsHit:4,drySeconds:3,cause:'zone',at:120};
const room=(id='a')=>({id,ruleVersion:RULES.version,practice:true,difficulty:'normal',phase:'playing',telemetry});
const me={alive:false,placement:6,kills:0,damage:40};
test('play log records only server results and keeps accounts and local training separate',()=>{
 const s=storage(),key=battlePlayLogKey('a');assert.equal(recordBattlePlay(s,key,room(),{...me,alive:true}),false);assert.equal(recordBattlePlay(s,key,{...room(),id:'training'},me),false);assert.equal(recordBattlePlay(s,key,{...room(),telemetry:null},me),false);assert.equal(recordBattlePlay(s,key,room(),me),true);assert.equal(loadBattlePlayLog(s,key).length,1);assert.equal(loadBattlePlayLog(s,battlePlayLogKey('b')).length,0);assert.equal(loadBattlePlayLog(s,key)[0].firstCombatAt,20);
});
test('repeated snapshots do not duplicate runs or change completed runs into abandons',()=>{
 const s=storage(),key='x';recordBattlePlay(s,key,room(),me);recordBattlePlay(s,key,room(),me);recordBattlePlay(s,key,room(),me,{left:true});assert.equal(loadBattlePlayLog(s,key).length,1);assert.equal(loadBattlePlayLog(s,key)[0].status,'eliminated');recordBattlePlay(s,key,{...room(),phase:'finished'},me);assert.equal(loadBattlePlayLog(s,key)[0].status,'finished');
});
test('rematch counts only a different actual playing room and cannot count cancelled waiting or training',()=>{
 const s=storage(),key='x';recordBattlePlay(s,key,room(),me);assert.equal(linkBattleRematch(s,key,'a',{id:'b',phase:'waiting'}),false);assert.equal(linkBattleRematch(s,key,'a',{id:'training',phase:'playing'}),false);assert.equal(linkBattleRematch(s,key,'a',{id:'a',phase:'playing'}),false);assert.equal(linkBattleRematch(s,key,'a',{id:'b',phase:'playing'}),true);recordBattlePlay(s,key,{...room(),phase:'finished'},me);assert.equal(summarizeBattlePlays(loadBattlePlayLog(s,key),RULES.version).rematches,1);
});
test('report averages exclude missing combat, other versions and abandoned runs',()=>{
 const s=storage(),key='x';recordBattlePlay(s,key,room(),me);recordBattlePlay(s,key,{...room('b'),telemetry:{...telemetry,firstWeaponAt:4,firstCombatAt:null}},me);recordBattlePlay(s,key,{...room('c'),ruleVersion:'old'},me);recordBattlePlay(s,key,room('d'),{...me,alive:true},{left:true});const summary=summarizeBattlePlays(loadBattlePlayLog(s,key),RULES.version);assert.equal(summary.count,2);assert.equal(summary.firstWeapon,3);assert.equal(summary.firstCombat,20);assert.equal(summary.left,1);assert.equal(summary.zoneDeaths,2);
});
test('play history is bounded and tolerates corrupt storage or unavailable persistence',()=>{
 const s=storage(),key='x';for(let i=0;i<40;i++)recordBattlePlay(s,key,room('r'+i),me);assert.equal(loadBattlePlayLog(s,key).length,30);s.setItem(key,'invalid');assert.deepEqual(loadBattlePlayLog(s,key),[]);const denied={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};assert.equal(recordBattlePlay(denied,key,room(),me),false);assert.match(battleMetricLines({firstWeaponAt:0,firstCombatAt:null})[0],/첫 총 0.0초 · 첫 피해 교환 없음/);
});
test('rifle bloom grows during a burst then settles, with a fixed center and bounded cosmetic gap',()=>{
 const first=battleCrosshairBloom('rifle',1,0),burst=battleCrosshairBloom('rifle',30,.1);assert.ok(burst>first);assert.ok(burst<=18);assert.equal(battleCrosshairBloom('rifle',30,1),first);assert.ok(battleCrosshairBloom('rifle',30,.1,{stable:2})<burst);assert.ok(battleCrosshairBloom('shotgun',1,0)>first);assert.match(weaponHandlingHint('rifle'),/점사/);
});
test('next-circle advice uses only the public announced circle and appears near shrink time',()=>{
 const r={nextZone:{x:0,z:0,radius:20,in:25}},p={x:40,z:0,alive:true};assert.match(nextBattleZoneAdvice(r,p,0),/다음 원 왼쪽 22m · 25초 후 수축/);assert.equal(nextBattleZoneAdvice({...r,nextZone:{...r.nextZone,in:60}},p,0),'');assert.equal(nextBattleZoneAdvice(r,{...p,x:0},0),'');assert.equal(nextBattleZoneAdvice(r,{...p,alive:false},0),'');
});
test('six pellet hit events become one damage label, with kill feedback taking priority',()=>{
 const f=new BattlePlayerFeedback(),p={id:'a',alive:true,hp:100,kills:0,ammo:{}};f.consume({id:'r',events:[]},p,0);f.consume({id:'r',events:Array.from({length:6},()=>({type:'hit',damage:9}))},p,100);assert.equal(f.confirmation.text,'적중 54');f.consume({id:'r',events:[{type:'hit',damage:9}]},{...p,kills:1},200);assert.equal(f.confirmation.text,'처치 +1');f.reset();assert.equal(f.confirmation,null);
});
test('own fire gain uses category options while existing callers retain default behavior',async()=>{
 const audio=new ReviewAudio({sounds:[]}),calls=[];audio.play=async(id,options)=>calls.push({id,options});await audio.fire('pistol',{gain:.82});await audio.fire('rifle');assert.equal(calls[0].options.gain,.82);assert.equal(calls[0].options.tag,'fire');assert.equal(calls[1].options.gain,undefined);assert.notEqual(calls[0].id,calls[1].id);
});
