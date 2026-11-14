import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canAdminMapTeleport, adminMapDestination } from '../src/game/adminMapTeleport.js';
import { IslandNet } from '../src/game/net.js';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

test('관리자·섬 탐색 중에만 순간이동을 제공하고 다른 상태는 막는다', () => {
  assert.equal(canAdminMapTeleport({ role:'ADMIN',mode:'world' }),true);
  for(const role of ['USER','GUEST',null,undefined])assert.equal(canAdminMapTeleport({role,mode:'world'}),false);
  for(const mode of ['mini','interior','make','loading'])assert.equal(canAdminMapTeleport({role:'ADMIN',mode}),false);
  assert.equal(canAdminMapTeleport({role:'ADMIN',mode:'world',blocked:true}),false);
});

test('지도 위치는 걸을 수 있는 가까운 땅으로 보정하고 외해·지도 밖·잘못된 값은 거부한다', () => {
  assert.deepEqual(adminMapDestination({x:0,z:0},()=>true),{x:0,z:0,snapped:false});
  const snapped=adminMapDestination({x:0,z:0},(x,z)=>x>=1&&Math.abs(z)<.5);
  assert.ok(snapped?.snapped&&snapped.x>=1);
  assert.equal(adminMapDestination({x:0,z:0},()=>false),null);
  for(const at of [null,{x:NaN,z:0},{x:0,z:Infinity},{x:1e6,z:0}])assert.equal(adminMapDestination(at,()=>true),null);
});

function connected(){
  const sent=[];
  const net=new IslandNet({hello:()=>({}),pose:()=>({x:0,y:0,z:0,yaw:0,a:'idle',pl:'world'}),on:{}});
  net.me='admin';net.ws={readyState:WebSocket.OPEN,send:s=>sent.push(JSON.parse(s)),close(){}};
  return {net,sent};
}

test('water destination requires sailing clearance while walkable bridges remain land destinations',()=>{
  assert.deepEqual(adminMapDestination({x:0,z:0},()=>false,()=>true),{x:0,z:0,snapped:false,sea:true});
  assert.deepEqual(adminMapDestination({x:0,z:0},()=>true,()=>true),{x:0,z:0,snapped:false});
  assert.equal(adminMapDestination({x:0,z:0},()=>false,()=>false),null);
  assert.equal(adminMapDestination({x:1e6,z:0},()=>false,()=>true),null);
});

test('boat request is sent to the server and approval preserves the boat mode',async()=>{
  const {net,sent}=connected();
  const pending=net.adminTeleport({x:10,y:-.42,z:20,sea:true});
  assert.equal(sent[0].sea,true);
  net.receive({t:'admin.teleport',requestId:sent[0].requestId,ok:true,x:10,y:-.42,z:20,sea:true});
  assert.equal((await pending).sea,true);
});

test('승인 전에는 예전 위치를 보내지 않고 일치하는 서버 응답만 처리하며 중복 요청을 막는다', async()=>{
  const {net,sent}=connected();
  const pending=net.adminTeleport({x:30,y:2,z:-20});
  assert.equal(sent.length,1);assert.equal(sent[0].t,'admin.teleport');
  net.tick();assert.equal(sent.length,1);
  assert.deepEqual(await net.adminTeleport({x:40,y:0,z:1}),{ok:false,reason:'busy'});
  net.receive({t:'admin.teleport',requestId:'wrong',ok:true,x:99,y:0,z:0});
  assert.ok(net.adminTeleportRequest);
  net.receive({t:'admin.teleport',requestId:sent[0].requestId,ok:true,x:30,y:2,z:-20});
  assert.equal((await pending).x,30);assert.equal(net.adminTeleportRequest,null);
  net.tick();assert.equal(sent.at(-1).t,'move');
});

test('거절·연결 종료·시간 초과 후에도 다시 요청할 수 있다', async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {net,sent}=connected();
  let pending=net.adminTeleport({x:1,y:0,z:2});
  net.receive({t:'admin.teleport',requestId:sent[0].requestId,ok:false,reason:'forbidden'});
  assert.equal((await pending).reason,'forbidden');
  pending=net.adminTeleport({x:1,y:0,z:2});t.mock.timers.tick(7001);
  assert.equal((await pending).reason,'timeout');
  pending=net.adminTeleport({x:1,y:0,z:2});net.close();
  assert.equal((await pending).reason,'offline');
  assert.equal((await net.adminTeleport({x:1,y:0,z:2})).reason,'offline');
  const {net:another}=connected();
  assert.equal((await another.adminTeleport({x:NaN,y:0,z:2})).reason,'invalid');
});

test('확인창은 관리자 전용이고 취소에 먼저 초점을 맞추며 서버 승인 후에만 이동한다',()=>{
  const ui=readFileSync(new URL('../src/components/MapSearch.jsx',import.meta.url),'utf8');
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  assert.match(ui,/teleportPrompt = admin &&/);
  assert.match(ui,/cancelTeleport\.current\?\.focus/);
  assert.match(ui,/onClick=\{\(\) => engine\.confirmAdminMapTeleport\(\)\}/);
  assert.match(ui,/role=\{teleportPrompt \? 'alertdialog'/);
  const confirm=engine.slice(engine.indexOf('async function confirmAdminMapTeleport'),engine.indexOf('const mmMove'));
  assert.ok(confirm.indexOf('await net.adminTeleport')<confirm.indexOf('player.position.set'));
  assert.match(confirm,/snapCamera\(\); net\.forget\(\); net\.forcePose\(\)/);
  for(const key of Object.keys(ko).filter(k=>k.startsWith('adminMapTeleport')))assert.ok(en[key]);
});
