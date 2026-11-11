import spec from '../../shared/construction-team.json' with {type:'json'};
import {createRoofAssembly} from '../src/game/constructionRoofAssembly.js';
import {LAB_GLASS_STATIONS} from '../src/game/constructionGlassSite.js';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ConstructionTeamClient,projectConstructionTeam,constructionKeyMask,TEAM_CONSTRUCTION_STAGES} from '../src/game/constructionTeamClient.js';
import {labStage,labTotalJobs,createLab,labWorkProgress} from '../src/game/constructionLabRules.js';
import {labSteelObstacles} from '../src/game/constructionCargoCollision.js';
import {labBuildingProgress} from '../src/game/constructionLabBuildView.js';
import {labTaskView} from '../src/game/constructionLabPresentation.js';
import {modePlace} from '../src/game/islandPresence.js';
import {needsLegacyConstructionWorkshop} from '../src/game/constructionSoloSession.js';

const session=()=>({sessionId:'room',status:'PLAYING',labGame:true,lab:{stage:0,built:0,total:0,stock:2,perfect:0,good:0,misses:0,elapsed:1,task:0,teamStage:0,done:false,operator:null,manualBy:null,roofBy:null,
  crane:{angle:0,radius:3,height:1.1,loaded:false},roof:{started:false,ready:false,pattern:1,pieces:Array.from({length:3},()=>({locked:false}))},workers:[{id:'a',nickname:'가',x:0,z:8,seq:0,carry:['concrete'],online:true,message:'운반'}, {id:'b',nickname:'나',x:1,z:8,seq:0,carry:[],online:true,message:'대기'}]}});

test('both clients share construction progress and keep their own position, cargo and work controls',()=>{
  const room=session();room.lab.manualBy='a';room.lab.manual={kind:'tamp',progress:1};
  const a=projectConstructionTeam(room,'a'),b=projectConstructionTeam(room,'b');
  assert.equal(a.stock,b.stock);assert.equal(a.manual.kind,'tamp');assert.equal(b.manual,null);
  assert.equal(a.carry.length,1);assert.equal(b.carry.length,0);assert.notEqual(a.player.x,b.player.x);
  a.player.x=99;a.carry.pop();assert.equal(room.lab.workers[0].x,0);assert.equal(room.lab.workers[0].carry.length,1);
  assert.equal(projectConstructionTeam(room,'outsider'),null);
  room.lab.done=true;assert.match(projectConstructionTeam(room,'b').message,/완공/);
});

test('multiplayer keeps six phases, six steel jobs and a single roof lift without shortening solo mastery',()=>{
  const s={...createLab(),team:true,stage:1};
  assert.equal(TEAM_CONSTRUCTION_STAGES.length,6);assert.equal(labStage(s).jobs,6);assert.equal(labStage(s).targets.length,6);
  assert.ok(labStage(s).targets[3][2]>labStage(s).targets[0][2]);assert.equal(labTotalJobs(s),13);
  assert.equal(labStage({...s,stage:3}).jobs,1);assert.equal(labStage(createLab()).jobs,3);
  assert.equal(labBuildingProgress({...s,built:3}),.275);
  assert.ok(labSteelObstacles(6,6).length>labSteelObstacles(3,6).length);
  assert.equal(labWorkProgress({...s,manual:{kind:'tamp',progress:1.8}}),.5);
  assert.equal(needsLegacyConstructionWorkshop({team:true,labGame:true}),false);
});

test('network client sends only bounded key state and actions, retains sequence on reconnect, and releases keys on pause/dispose',()=>{
  let room=session(),now=1000,online=true;const sent=[];
  room.lab.workers[0].seq=41;
  const c=new ConstructionTeamClient({myId:'a',getSession:()=>room,send:m=>sent.push(m),isOnline:()=>online,now:()=>now});
  c.update(new Set(['KeyW','KeyE']),true,.016);assert.equal(sent[0].seq,42);assert.equal(sent[0].keys,17);
  c.update(new Set(['KeyW','KeyE']),true,.016);assert.equal(sent.length,1);
  now+=100;c.update(new Set(['KeyW']),true,.016);c.interact();assert.equal(sent.at(-1).action,'interact');
  assert.equal(sent.at(-1).task,0);assert.equal('score' in sent.at(-1),false);assert.equal('x' in sent.at(-1),false);
  c.update(new Set(['KeyW']),false,.016);assert.equal(sent.at(-1).keys,0);
  online=false;const before=sent.length;c.strike();c.update(new Set(['KeyW']),true,.016);assert.equal(sent.length,before);
  online=true;c.dispose();assert.equal(sent.at(-1).keys,0);const after=sent.length;c.dispose();assert.equal(sent.length,after);
  assert.equal(constructionKeyMask(new Set(['Space','KeyV'])),0);
});

test('roof dragging stays local until server confirms a lock and observers cannot edit the assembly',()=>{
  const room=session();Object.assign(room.lab,{stage:3,roofBy:'a',roof:{started:true,ready:false,pattern:1,pieces:Array.from({length:3},()=>({locked:false}))}});
  const a=projectConstructionTeam(room,'a');a.roofAssembly.pieces[0].x=210;
  const next=projectConstructionTeam(structuredClone(room),'a',a);assert.equal(next.roofAssembly,a.roofAssembly);assert.equal(next.roofAssembly.pieces[0].x,210);
  assert.equal(projectConstructionTeam(room,'b').roofAssembly.active,false);
  const sent=[];const c=new ConstructionTeamClient({myId:'a',getSession:()=>room,send:m=>sent.push(m)});c.update(new Set(),true,.016);c.lockRoof(next,0);
  assert.equal(sent.at(-1).action,'roof');assert.equal(sent.at(-1).x,210);assert.equal(sent.at(-1).lock,true);
  room.lab.roof.pieces[0]={x:100,y:145,angle:0,locked:true};projectConstructionTeam(room,'a',next);
  assert.equal(next.roofAssembly.pieces[0].locked,true);assert.equal(next.roofAssembly.pieces[0].x,100);assert.equal(next.roofAssembly.selected,1);
});


test('non-owners are guided to help instead of starting the occupied roof task, and players leave the island scene',()=>{
  const room=session();Object.assign(room.lab,{stage:3,roofBy:'a',stock:3,roof:{started:true,ready:false,pattern:1,pieces:Array.from({length:3},()=>({locked:false}))}});
  const b=projectConstructionTeam(room,'b'),task=labTaskView(b);
  assert.equal(task.enabled,false);assert.match(task.title,/다른 주민/);
  assert.equal(modePlace('constructionTeam'),'mini:construction');
});


test('server/client roof targets and facade work sites use the same layout',()=>{
  assert.deepEqual(spec.glassStations,LAB_GLASS_STATIONS);
  spec.roofPatterns.forEach((pattern,i)=>assert.deepEqual(pattern,createRoofAssembly(3,{patternIndex:i})));
});

test('multiplayer integration mounts the shared game and never submits solo score or rebuilds the solo briefing',()=>{
  const panel=readFileSync(new URL('../src/components/ConstructionTeamPanel.jsx',import.meta.url),'utf8');
  assert.match(panel,/mountConstructionGame/);assert.match(panel,/network,look:run.look/);
  assert.doesNotMatch(panel,/constructionSoloFinish|api.submit|localStorage/);
  const game=readFileSync(new URL('../src/constructionGame.js',import.meta.url),'utf8');
  assert.match(game,/if\(next==='briefing'&&integrated&&!network\)/);
});
