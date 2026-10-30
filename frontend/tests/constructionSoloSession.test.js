import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ConstructionSoloSession,constructionSubmission,needsLegacyConstructionWorkshop} from '../src/game/constructionSoloSession.js';
import {labMastery} from '../src/game/constructionLabMastery.js';

function completed(xp=0){const jobs=labMastery(0,xp).jobs;return {masteryClears:0,masteryXP:xp,done:true,stage:3,built:1,total:jobs*3+1,perfect:jobs*3+1,good:jobs,misses:0};}
function setup(){
  let lobby={sessionId:'lobby',status:'WAITING',players:[{left:'NONE'}]},progress={xp:0,plays:0};
  const calls={starts:0,submits:[],entered:[],exits:0};
  const save={member:true,authenticated:true,owner:1,data:{coins:100},setCoins(n){this.data.coins=n;}};
  const api={async start(){return {ticketId:`ticket-${++calls.starts}`};},async submit(...args){calls.submits.push(args);progress={xp:150,plays:1};return {accepted:true,coins:415,coinBalance:515};}};
  const progressApi={async one(){return progress;}};
  const session=new ConstructionSoloSession({api,progressApi,save,getLobby:()=>lobby,leaveLobby:async()=>{lobby=null;},onEnter:r=>calls.entered.push(r),onExit:()=>calls.exits++});
  return {session,save,api,progressApi,calls,setLobby:l=>lobby=l};
}
test('서버 숙련도에서 시작하고 완료를 한 번만 정산한 뒤 새 티켓으로 재도전한다',async()=>{
  const f=setup();assert.equal(await f.session.start(),true);assert.equal(f.calls.entered[0].profile.xp,0);
  const first=f.session.finish(completed()),duplicate=f.session.finish(completed());assert.equal(first,duplicate);
  const result=await first;assert.equal(result.gain.total,150);assert.equal(result.reward.total,415);assert.equal(f.save.data.coins,515);
  assert.equal((await f.session.finish(completed())),result);assert.equal(f.calls.submits.length,1);
  assert.deepEqual(f.calls.submits[0],['construction','ticket-1',415,{perfect:10,good:3,misses:0,jobs:3}]);
  assert.equal(await f.session.start(true),true);assert.equal(f.session.run.profile.xp,150);assert.equal(f.session.run.ticketId,'ticket-2');
  f.session.close();assert.equal(f.session.run,null);assert.equal(f.calls.exits,1);
});
test('3·2·1회 공정의 기록과 보상은 숙련도와 일치한다',()=>{
  for(const [xp,jobs] of [[0,3],[199,3],[200,2],[699,2],[700,1]]){
    const s=completed(xp),body=constructionSubmission(s);assert.equal(body.construction.jobs,jobs);
    assert.ok(body.score>=300&&body.score<=450);
    for(const patch of [{done:false},{practice:true},{preview:true},{stage:2},{built:0},{total:0},{perfect:100},{good:0},{misses:-1},{misses:1.5}])
      assert.throws(()=>constructionSubmission({...s,...patch}));
  }
});
test('로그인·혼자 대기 조건을 통과하지 못하면 티켓을 발급하지 않는다',async()=>{
  for(const modify of [f=>f.save.member=false,f=>f.save.authenticated=false,f=>f.setLobby(null),f=>f.setLobby({status:'PLAYING',players:[]}),f=>f.setLobby({status:'WAITING',players:[{left:'NONE'},{left:'NONE'}]})]){
    const f=setup();modify(f);await assert.rejects(f.session.start());assert.equal(f.calls.starts,0);
  }
  const f=setup();await assert.rejects(f.session.start(true));assert.equal(f.calls.starts,0);
});
test('시작 중 계정·대기실이 바뀌거나 나가기에 실패하면 게임에 진입하지 않는다',async()=>{
  for(const change of ['account','lobby','leave']){
    const f=setup();
    if(change==='account')f.progressApi.one=async()=>{f.save.owner=2;return {xp:0,plays:0};};
    if(change==='lobby')f.api.start=async()=>{f.setLobby(null);return {ticketId:'changed'};};
    if(change==='leave')f.session.leaveLobby=async()=>{};
    await assert.rejects(f.session.start());assert.equal(f.calls.entered.length,0);assert.equal(f.session.busy,false);
    if(change==='account')assert.equal(f.calls.starts,0);
  }
});
test('시작 중 중복 클릭은 한 번만 처리하고 시작 실패 후 다시 시도할 수 있다',async()=>{
  const f=setup();let release;f.progressApi.one=()=>new Promise(resolve=>release=resolve);
  const pending=f.session.start();assert.equal(await f.session.start(),false);release({xp:0,plays:0});await pending;assert.equal(f.calls.starts,1);
  const g=setup();g.api.start=async()=>{throw Error('network');};await assert.rejects(g.session.start(),/network/);assert.equal(g.session.busy,false);
});
test('저장 실패는 같은 티켓으로 재시도하며 거절·잘못된 기록은 보상하지 않는다',async()=>{
  const f=setup();await f.session.start();const submit=f.api.submit;f.api.submit=async()=>{throw Error('offline');};
  await assert.rejects(f.session.finish(completed()),/offline/);assert.equal(f.session.run.settled,false);assert.equal(f.save.data.coins,100);
  f.api.submit=async()=>({accepted:false,message:'rejected'});await assert.rejects(f.session.finish(completed()),/rejected/);
  f.api.submit=submit;await assert.rejects(f.session.finish({...completed(),done:false}));assert.equal(f.calls.submits.length,0);
  await f.session.finish(completed());assert.equal(f.calls.submits[0][1],'ticket-1');
});
test('서버 정산 후 숙련도 조회 실패도 같은 티켓으로 복구하고 계정 변경 시 잔액을 덮지 않는다',async()=>{
  const f=setup();await f.session.start();const read=f.progressApi.one;f.progressApi.one=async()=>{throw Error('progress offline');};
  await assert.rejects(f.session.finish(completed()),/offline/);f.progressApi.one=read;await f.session.finish(completed());assert.equal(f.session.run.result.xp,150);
  const g=setup();await g.session.start();g.api.submit=async()=>{g.save.owner=2;return {accepted:true,coins:415,coinBalance:515};};
  await assert.rejects(g.session.finish(completed()),/로그인/);assert.equal(g.save.data.coins,100);
});
test('재도전 요청 중 나가면 늦은 응답이 공사 화면을 다시 열지 않는다',async()=>{
  const f=setup();await f.session.start();await f.session.finish(completed());
  let release;f.api.start=()=>new Promise(resolve=>release=resolve);
  const pending=f.session.start(true);await Promise.resolve();f.session.close();release({ticketId:'late'});
  await assert.rejects(pending,/취소/);assert.equal(f.calls.entered.length,1);assert.equal(f.session.run,null);
});
test('공사장 입구에서는 협동 대기실 없이 새 싱글 게임을 시작한다',async()=>{
  const f=setup();f.setLobby(null);let leaves=0;f.session.leaveLobby=async()=>leaves++;
  assert.equal(await f.session.startFromSite(),true);
  assert.equal(f.calls.entered.length,1);assert.equal(f.calls.entered[0].ticketId,'ticket-1');assert.equal(leaves,0);
});
test('기존 혼자 대기를 정리하고 새 게임을 열되 진행 중 협동 공사는 덮지 않는다',async()=>{
  const f=setup();assert.equal(await f.session.startFromSite(),true);assert.equal(f.calls.entered.length,1);
  for(const lobby of [{status:'PLAYING',players:[{left:'NONE'},{left:'NONE'}]},{status:'WAITING',players:[{left:'NONE'},{left:'NONE'}]}]){
    const g=setup();g.setLobby(lobby);await assert.rejects(g.session.startFromSite());assert.equal(g.calls.starts,0);
  }
});
test('입구 시작도 로그인·네트워크·대기실 변경을 검증한다',async()=>{
  const f=setup();f.setLobby(null);f.save.authenticated=false;await assert.rejects(f.session.startFromSite());assert.equal(f.calls.starts,0);
  const g=setup();g.setLobby(null);g.api.start=async()=>{g.setLobby({sessionId:'other',status:'WAITING',players:[{left:'NONE'}]});return {ticketId:'other'};};
  await assert.rejects(g.session.startFromSite(),/대기실 상태/);assert.equal(g.calls.entered.length,0);
  const h=setup();h.setLobby(null);h.api.start=async()=>{throw Error('offline');};await assert.rejects(h.session.startFromSite(),/offline/);assert.equal(h.session.busy,false);
});
test('복귀한 혼자 대기는 이전 3D 작업장을 자동으로 열지 않고 협동 진행은 유지한다',()=>{
  assert.equal(needsLegacyConstructionWorkshop(null),false);
  assert.equal(needsLegacyConstructionWorkshop({status:'WAITING',players:[{left:'NONE'},{left:'LEFT'}]}),false);
  assert.equal(needsLegacyConstructionWorkshop({status:'WAITING',players:[{left:'NONE'},{left:'NONE'}]}),true);
  for(const status of ['WAITING','READY','PLAYING','FINISHED'])assert.equal(needsLegacyConstructionWorkshop({status,players:[{left:'NONE'}]}),false);
  assert.equal(needsLegacyConstructionWorkshop({status:'PLAYING',players:[{left:'NONE'},{left:'NONE'}]}),true);
});
test('옛 싱글 게임이 복구돼도 새 입장 시 기존 판을 정리하고 새 게임을 연다',async()=>{
  for(const status of ['READY','PLAYING','FINISHED']){
    const f=setup();f.setLobby({sessionId:'old',status,players:[{left:'NONE'}]});
    let leaves=0;f.session.leaveLobby=async()=>{leaves++;f.setLobby(null);};
    assert.equal(await f.session.startFromSite(),true);assert.equal(leaves,1);assert.equal(f.calls.entered.length,1);
  }
});
test('실제 엔진의 공사장 입구는 모드 선택으로 연결되고 잠금도 유지한다',async()=>{
  const source=await readFile(new URL('../src/game/engine.js',import.meta.url),'utf8');
  const branch=source.match(/if \(nearest.kind === 'coop'\) \{[^\n]+\}/)?.[0];
  assert.ok(branch,'공사장 입구 전용 진입 경로가 있어야 한다');
  const interact=new Function('nearest','storyLocked','tierLocked','chooseConstruction',branch);
  for(const [story,tier,expected] of [[false,false,1],[true,false,0],[false,true,0]]){
    let entered=0;interact({kind:'coop'},()=>story,()=>tier,()=>entered++);assert.equal(entered,expected);
  }
});

test('혼자 남은 협동 대기실과 진행 중 공사를 싱글로 바꾸지 않는다',async()=>{
  for(const status of ['WAITING','READY','PLAYING','FINISHED']){
    const lobby={sessionId:'team',team:true,status,players:[{left:'NONE'}]};
    assert.equal(needsLegacyConstructionWorkshop(lobby),true);
    const f=setup();f.setLobby(lobby);
    await assert.rejects(f.session.startFromSite(),/혼자 대기/);
    assert.equal(f.calls.starts,0);
  }
});
