import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createFpsBattle } from '../src/game/fps/battle-match.js';
import { startFpsServer } from '../server/fps-server.mjs';
import { WEAPON_IDS, WEAPONS } from '../src/game/fps/weapons.js';
import { battleWeaponSlots } from '../src/game/fps/battle-play-state.js';
import { FIXED_DT } from '../src/game/fps/core.js';

const zones=JSON.parse(readFileSync(new URL('../../shared/battle-rules.json',import.meta.url))).zone;
const floor={id:'ground',kind:'ground',x:0,y:-.5,z:0,width:320,height:1,depth:320,destructible:false};
const roster=(size,team=false)=>Array.from({length:size},(_,i)=>({id:String(i),name:'p'+i,team:team?1+i%2:0,bot:false}));
async function fixture(t, points, options={}) {
  const arena={id:'test',solids:[floor,...(options.solids||[])],spawns:points.map(([x,z,yaw=0])=>({x,y:0,z,yaw}))};
  const match=await createFpsBattle({code:'TEST',arena,gameMode:'solo',zones,roster:roster(points.length),random:()=>.5,...options});
  t.after(()=>match.dispose());
  for(const member of options.roster||roster(points.length))if(!member.bot)match.setConnected(member.id,true);
  match.step();
  return match;
}
const player=(match,id)=>match.snapshot(id).players.find(p=>p.id===id);
const input=(match,id,seq,data)=>match.submitInput(id,{epoch:1,lifeId:1,seq,moveX:0,moveZ:0,yaw:0,pitch:0,...data});
const pickup=(match,id,item)=>{
  const slots=battleWeaponSlots(player(match,id).weaponIds),slot=!slots[0]?0:!slots[1]?1:undefined;
  if(!match.action(id,{kind:'pickup',id:item.id,slot}))return false;
  const offer=player(match,id).pickupOffer;
  return offer?match.action(id,{kind:'confirmPickup',id:offer.id}):true;
};

test('melee has a separate slot from two guns and replaces only another melee weapon', async t => {
  const m=await fixture(t,[[0,0],[0,-12]]), loot=m.snapshot().loot;
  for(const id of ['lmg','bow','bat']) assert.ok(pickup(m,'0',loot.find(item=>item.weaponId===id)),id);
  assert.deepEqual(battleWeaponSlots(player(m,'0').weaponIds),['lmg','bow','bat']);
  assert.ok(pickup(m,'0',loot.find(item=>item.weaponId==='whip')));
  assert.deepEqual(battleWeaponSlots(player(m,'0').weaponIds),['lmg','bow','whip']);
  assert.ok(m.snapshot().loot.some(item=>item.weaponId==='bat'));
});

test('empty hands, world loot and input replay protection use authoritative positions and a two-gun inventory',async t=>{
  const m=await fixture(t,[[0,0],[0,-12]]);
  assert.deepEqual(player(m,'0').weaponIds,[]);
  const loot=m.snapshot().loot;
  const droppedWeapons = new Set(loot.filter(item => item.type === 'gun').map(item => item.weaponId));
  for (const id of WEAPON_IDS) assert.equal(droppedWeapons.has(id), WEAPONS[id].ammoKind !== 'energycell', id);
  assert.equal(pickup(m,'0',loot.find(l=>l.id===3)),false);
  assert.equal(input(m,'0',0,{fireHeld:true,weaponId:'sniper',victim:'1',damage:999}),true);
  m.step();
  assert.equal(player(m,'1').hp,100);
  assert.equal(input(m,'0',0,{fireHeld:true}),false);
  assert.equal(pickup(m,'0',loot.find(l=>l.weaponId==='lmg')),true);
  assert.equal(pickup(m,'0',loot.find(l=>l.weaponId==='bow')),true);
  assert.equal(pickup(m,'0',loot.find(l=>l.weaponId==='lob_bomb')),true);
  assert.deepEqual(player(m,'0').weaponIds,['lmg','lob_bomb']);
  assert.equal(pickup(m,'0',loot.find(l=>l.weaponId==='lob_bomb')),false);
  assert.equal(m.action('0',{kind:'heal'}),false);
  assert.equal(pickup(m,'0',loot.find(l=>l.type==='heal')),true);
  assert.equal(player(m,'0').heals,1);
  assert.ok(m.action('0',{kind:'drop'}));input(m,'0',1,{weaponSlot:0});m.step();assert.ok(m.action('0',{kind:'drop'}));
  assert.equal(m.action('0',{kind:'drop'}),false);
  assert.deepEqual(player(m,'0').weaponIds,[]);
});

test('a looted launcher creates a shared projectile and machine gun impacts open shared cover',async t=>{
  const panel={id:'panel',kind:'wall',x:0,y:1.65,z:-3,width:4.4,height:3.3,depth:.5,destructible:true};
  const m=await fixture(t,[[0,0],[6,2]],{solids:[panel]});
  const loot=m.snapshot().loot;
  assert.ok(pickup(m,'0',loot.find(l=>l.weaponId==='lmg')));
  for(let i=0;i<155;i++){input(m,'0',i,{aimHeld:true,fireHeld:true});m.step();}
  assert.ok(m.snapshot('1').destruction.solids.some(s=>s.solidId==='panel' && s.cells.some(([,d])=>d>=100)));
  assert.ok(pickup(m,'0',loot.find(l=>l.weaponId==='bow')));
  for(let i=155;i<300;i++){input(m,'0',i,{fireHeld:i>=230,yaw:Math.PI/2,pitch:.4});m.step();}
  input(m,'0',300,{fireHeld:false,yaw:Math.PI/2,pitch:.4});m.step();
  const arrow=m.snapshot('1').projectiles.find(p=>p.kind==='arrow');
  assert.ok(arrow);assert.equal(arrow.actorId,'0');
});

test('healing requires a medkit, missing HP and three uninterrupted seconds',async t=>{
  const m=await fixture(t,[[0,0],[0,-12,Math.PI]]);
  assert.ok(pickup(m,'0',m.snapshot().loot.find(l=>l.id===2)));
  assert.ok(pickup(m,'1',m.snapshot().loot.find(l=>l.id===3)));
  for(let i=0;i<61;i++)m.step();
  input(m,'1',1,{yaw:Math.PI,pitch:-.045,fireHeld:true,aimHeld:true});m.step();
  const damaged=player(m,'0').hp;
  assert.ok(damaged<100);
  assert.ok(m.action('0',{kind:'heal'}));
  input(m,'0',0,{moveX:1});m.step();
  assert.equal(player(m,'0').healIn,0);
  assert.equal(player(m,'0').heals,1);
  assert.ok(m.action('0',{kind:'heal'}));
  for(let i=0;i<361;i++)m.step();
  assert.equal(player(m,'0').hp,Math.min(100,damaged+35));
  assert.equal(player(m,'0').heals,0);
});

test('shrinking zone damage and the time limit settle the final ranking on the worker',async t=>{
  const m=await fixture(t,[[0,0],[0,-12]],{zones:[{start:0,end:1,from:110,to:0,damage:18}]});
  for(let i=0;i<125;i++)m.step();
  const state=m.snapshot('0');
  assert.equal(state.endReason,'time_limit');assert.equal(state.zone.radius,0);
  assert.ok(state.players[1].hp<100);
  assert.equal(state.winnerId,null);
  assert.ok(state.players.every(p=>p.placement===1));
});

test('hits kill opponents, spare teammates and award one winning team without respawns',async t=>{
  const m=await fixture(t,[[0,0],[0,-12],[12,0]],{roster:roster(3,true),gameMode:'team'});
  const gun=m.snapshot().loot.find(l=>l.id===1);
  assert.ok(pickup(m,'0',gun));
  for(let i=0;i<120;i++){input(m,'0',i,{yaw:-Math.PI/2,fireHeld:true});m.step();}
  assert.equal(player(m,'2').hp,100);
  assert.equal(player(m,'0').actor.stats.hits,0);
  for(let i=120;i<250;i++){input(m,'0',i,{fireHeld:true,aimHeld:true});m.step();}
  assert.equal(player(m,'1').hp,0);
  const end=m.snapshot('0');
  assert.equal(end.loot.some(item=>item.type==='wallKit'),false);
  assert.equal(end.phase,'finished');assert.equal(end.winnerTeam,1);
  assert.deepEqual(end.players.map(p=>p.placement),[1,2,1]);
  assert.equal(m.report().players[0].kills,1);
  assert.equal(input(m,'1',600,{fireHeld:true}),false);
});

for (const meters of [95,105]) for (const covered of [false,true]) {
  test(`sniper at ${meters} m: enemy is ${covered ? 'hidden and protected' : 'visible and hittable'}`,async t=>{
    const wall={id:'wall',kind:'wall',x:0,y:2,z:-meters/2,width:8,height:4,depth:1,destructible:false};
    const m=await fixture(t,[[0,0],[0,-meters]],{solids:covered?[wall]:[]});
    assert.equal(Boolean(m.snapshot('0').players[1].actor),!covered);
    assert.equal(Boolean(m.snapshot('1').players[0].actor),!covered);
    assert.ok(pickup(m,'0',m.snapshot().loot.find(i=>i.weaponId==='sniper')));
    for(let seq=0;seq<125;seq++){
      input(m,'0',seq,{pitch:-.005,aimHeld:true,fireHeld:seq===90});m.step();
    }
    assert.equal(player(m,'0').actor.stats.shots,1);
    assert.equal(player(m,'1').hp,covered?100:0);
  });
}

test('personalized snapshots conceal opponents behind cover and spectator switching follows team survival',async t=>{
  const wall={id:'wall',x:0,y:2,z:-6,width:20,height:4,depth:.5,kind:'wall',destructible:false};
  const m=await fixture(t,[[0,0],[0,-12],[10,1],[10,-12]],{roster:roster(4,true),gameMode:'team',solids:[wall]});
  assert.equal(m.snapshot('0').players[1].actor,null);
  assert.ok(m.snapshot('0').players[2].actor);
  assert.equal(m.action('0',{kind:'observe',id:'2'}),false);
  m.leave('2');
  assert.equal(m.snapshot('2').observerId,'0');
  assert.equal(m.action('2',{kind:'observe',id:'1'}),false);
  m.leaveMany(['0','1','3']);
  assert.equal(m.report().endReason,'all_left');
  assert.equal(m.snapshot('1').winnerTeam,null);
});

test('a connected eliminated player can switch between surviving teammates only',async t=>{
  const teamRoster=roster(5,true);
  const m=await fixture(t,[[0,-12],[0,0],[10,-12],[10,0],[22,-12]],{roster:teamRoster,gameMode:'team'});
  const sniper=m.snapshot().loot.find(item=>item.weaponId==='sniper');
  assert.ok(pickup(m,'1',sniper));
  for(let i=0;i<62;i++)m.step();
  input(m,'1',0,{fireHeld:true,aimHeld:true});m.step();
  assert.equal(player(m,'0').hp,0);
  assert.equal(m.snapshot('0').observerId,'2');
  assert.ok(m.action('0',{kind:'observe',id:'4'}));
  assert.equal(m.snapshot('0').observerId,'4');
  assert.equal(m.action('0',{kind:'observe',id:'1'}),false);
});

test('a disconnected seat can reconnect during grace and an absent roster aborts without a winner',async t=>{
  const m=await fixture(t,[[0,0],[0,-12]]);
  m.setConnected('0',false);m.step();m.setConnected('0',true);
  assert.ok(player(m,'0').connected);
  m.setConnected('0',false);m.setConnected('1',false);
  for(let i=0;i<=3600;i++)m.step();
  assert.equal(m.report().endReason,'all_left');
  assert.equal(m.snapshot('0').winnerId,null);
});

test('practice bots use spawn loot, react to a visible opponent and deal damage through the FPS world',async t=>{
  const members=roster(2); members[1].bot=true;
  const m=await fixture(t,[[0,0],[0,-12,Math.PI]],{roster:members,difficulty:'hard'});
  for(let i=0;i<1600;i++)m.step();
  const [human,bot]=m.report().players;
  assert.equal(bot.engaged,true);
  assert.ok(human.hp<100);
  assert.equal(bot.damage,100-human.hp);
});

test('the private bridge accepts a locked roster and issues single-use tickets for existing human seats only',async t=>{
  const worker=await startFpsServer({internalPort:0,bridgeSecret:'test-bridge'});
  t.after(()=>worker.close());
  const roomId=randomUUID(),key=randomUUID(),one=randomUUID(),two=randomUUID();
  const internal='http://127.0.0.1:'+worker.internalAddress.port+'/rooms/'+roomId;
  const post=(url,body,headers={})=>new Promise((resolve,reject)=>{
    const req=http.request(url,{method:'POST',headers:{'Content-Type':'application/json',...headers}},res=>{
      let result='';res.setEncoding('utf8');res.on('data',chunk=>result+=chunk);
      res.on('end',()=>resolve({status:res.statusCode,json:()=>JSON.parse(result)}));
    });
    req.on('error',reject);req.end(JSON.stringify(body));
  });
  const auth={'X-Fps-Room-Key':key,Authorization:'Bearer test-bridge'};
  const admission={mapId:'garden',gameMode:'team',roster:[{id:one,team:1,bot:false,name:'one'},{id:two,team:2,bot:true,name:'bot'}],zones};
  assert.equal((await post(internal,admission)).status,403);
  assert.equal((await post(internal,admission,{...auth,Origin:'https://untrusted.example'})).status,403);
  assert.equal((await post(internal,{...admission,mapId:'unknown'},auth)).status,400);
  assert.equal((await post(internal,admission,auth)).status,200);
  assert.equal((await post(internal+'/ticket',{playerId:two},auth)).status,403);
  const {ticket}=await(await post(internal+'/ticket',{playerId:one},auth)).json();
  const exchange=worker.url+'/battle/session';
  const session=await(await post(exchange,{roomId,ticket})).json();
  assert.equal(session.playerId,one);assert.equal(session.snapshot.mode,'battle');
  assert.equal((await post(exchange,{roomId,ticket})).status,403);
  const publicRoom=worker.url+'/rooms/'+session.roomCode;
  assert.equal((await post(publicRoom+'/join',{name:'intruder'})).status,403);
  assert.equal((await post(publicRoom+'/action',{kind:'kill',targetId:two})).status,401);
  assert.equal((await post(publicRoom+'/action',{kind:'kill',targetId:two},{Authorization:'Bearer '+session.resumeToken})).status,409);
  assert.equal((await post(internal+'/status',{left:[]},{...auth,'X-Fps-Room-Key':randomUUID()})).status,404);
  const end=await(await post(internal+'/status',{left:[one]},auth)).json();
  assert.equal(end.phase,'finished');assert.equal(end.endReason,'all_left');
  assert.equal((await post(internal+'/release',{},auth)).status,200);
});

test('each player starts with five cover walls and successful placements have a five-second cooldown', async t => {
  const match = await fixture(t, [[0,0],[5,2]]);
  input(match,'0',0,{weaponSlot:3});input(match,'1',0,{weaponSlot:3});match.step();
  const aim = {yaw:0,pitch:-Math.atan(1.62 / 4),x:0,y:.925,z:-4};
  const place = aim => match.action('0',{kind:'placeWall',aim});
  assert.equal(player(match,'0').wallKits,5);
  assert.equal(player(match,'1').wallKits,5);
  assert.equal(match.snapshot().loot.some(item=>item.type==='wallKit'),false);
  assert.equal(match.action('0',{kind:'dropKit'}),false);
  assert.equal(place({...aim,pitch:.2}), false);
  assert.equal(place({...aim,z:-50}), false);
  assert.equal(player(match,'0').wallKits,5);
  assert.equal(player(match,'0').wallCooldown,0);
  assert.ok(place(aim));
  assert.equal(player(match,'0').wallKits,4);
  assert.equal(player(match,'0').wallCooldown,5);
  assert.ok(match.action('1',{kind:'placeWall',aim:{...aim,x:5,z:-2}}));
  assert.equal(player(match,'1').wallKits,4);
  assert.equal(player(match,'1').wallCooldown,5);
  const otherAim={...aim,yaw:Math.PI,z:4};
  assert.equal(place(otherAim),false);
  for(let i=0;i<599;i++)match.step();
  assert.equal(place(otherAim),false);
  match.step();
  assert.equal(player(match,'0').wallCooldown,0);
  assert.ok(place(otherAim));
  assert.equal(player(match,'0').wallKits,3);
  assert.equal(player(match,'1').wallCooldown,0);
  const [wall] = match.snapshot('1').walls;
  assert.deepEqual(match.snapshot('0').walls,match.snapshot('1').walls);
  assert.ok(pickup(match,'0',match.snapshot().loot.find(item => item.weaponId === 'lmg')));
  for(let seq=1;seq<161;seq++){input(match,'0',seq,{aimHeld:true,fireHeld:true});match.step();}
  assert.ok(match.snapshot('1').destruction.solids.some(s => s.solidId === wall.id && s.cells.some(([,hp])=>hp>=112)));
});

test('cover walls cannot be used after all five are spent', async t => {
  const match=await fixture(t,[[0,0],[20,20]]);
  input(match,'0',0,{weaponSlot:3});match.step();
  const pitch=-Math.atan(1.62/4);
  for(const [i,yaw] of [0,Math.PI,Math.PI/2,-Math.PI/2,Math.PI/4].entries()) {
    const aim={yaw,pitch,x:-Math.sin(yaw)*4,y:.925,z:-Math.cos(yaw)*4};
    assert.ok(match.action('0',{kind:'placeWall',aim}),`placement ${i+1}`);
    for(let tick=0;tick<600;tick++)match.step();
  }
  assert.equal(player(match,'0').wallKits,0);
  assert.equal(match.action('0',{kind:'placeWall',aim:{yaw:-Math.PI/4,pitch,x:Math.SQRT2*2,y:.925,z:-Math.SQRT2*2}}),false);
  assert.equal(match.snapshot().loot.some(item=>item.type==='wallKit'),false);
});

test('render-ready barrier freezes combat until every human is loaded and a shared countdown completes',async t=>{
 const m=await fixture(t,[[0,0],[0,-12]],{loadingId:'attempt-1'});
 const before=structuredClone(player(m,'0').actor.player);
 assert.equal(m.report().phase,'loading');
 assert.equal(input(m,'0',1,{moveZ:1,fireHeld:true}),false);
 assert.equal(m.action('0',{kind:'wall',aim:{x:0,y:0,z:-2}}),false);
 assert.equal(m.ready('0','stale'),false);assert.equal(m.ready('outsider','attempt-1'),false);
 assert.equal(m.ready('0','attempt-1'),true);assert.equal(m.ready('0','attempt-1'),true);
 for(let i=0;i<240;i++)m.step();
 assert.equal(m.report().phase,'loading');assert.equal(m.report().elapsed,0);
 assert.deepEqual(player(m,'0').actor.player,before);assert.equal(player(m,'1').hp,100);
 assert.equal(m.snapshot('0').loadedCount,1);
 assert.equal(m.ready('1','attempt-1'),true);m.step();assert.equal(m.report().phase,'countdown');
 for(let i=0;i<Math.ceil(3/FIXED_DT)-1;i++)m.step();assert.equal(m.report().phase,'countdown');assert.equal(m.report().elapsed,0);
 m.step();assert.equal(m.report().phase,'playing');assert.equal(m.report().elapsed,0);
 m.step();assert.ok(m.report().elapsed>0);assert.equal(m.ready('0','attempt-1'),false);
});

test('a disconnected or departed loader cancels without advancing combat or awarding a winner',async t=>{
 for(const leave of [false,true]){
  const m=await fixture(t,[[0,0],[0,-12]],{loadingId:'attempt-2'});
  m.ready('0','attempt-2');m.ready('1','attempt-2');m.step();
  if(leave)m.leave('1');else m.setConnected('1',false);
  for(let i=0;i<240;i++)m.step();
  assert.equal(m.report().phase,'cancelled');assert.equal(m.report().elapsed,0);
  assert.equal(m.snapshot('0').winnerId,null);assert.equal(m.report().players[0].placement,0);
 }
});

test('상주 에이전트 봇은 서버가 준 숙련도로 쏘고 (범위 안으로), 연습봇은 방 난이도 그대로 (작업지시 3번)', async () => {
  const { botSkill } = await import('../src/game/fps/battle-match.js');
  const normal = { reactionMs: 800, aimError: 0.1, burstMs: 650, burstPeriodMs: 2400 };
  assert.deepEqual(botSkill({}, normal), normal);
  assert.deepEqual(botSkill({ skill: { reactionMs: 600, aimError: 0.07, burstMs: 700, burstPeriodMs: 2300 } }, normal),
    { reactionMs: 600, aimError: 0.07, burstMs: 700, burstPeriodMs: 2300 });
  const wild = botSkill({ skill: { reactionMs: 1, aimError: 9, burstMs: 'x' } }, normal);
  assert.equal(wild.reactionMs, 300);
  assert.equal(wild.aimError, 0.4);
  assert.equal(wild.burstMs, 650);
});

test('render-ready barrier freezes combat until every human is loaded and a shared countdown completes',async t=>{
 const m=await fixture(t,[[0,0],[0,-12]],{loadingId:'attempt-1'});
 const before=structuredClone(player(m,'0').actor.player);
 assert.equal(m.report().phase,'loading');
 assert.equal(input(m,'0',1,{moveZ:1,fireHeld:true}),false);
 assert.equal(m.action('0',{kind:'wall',aim:{x:0,y:0,z:-2}}),false);
 assert.equal(m.ready('0','stale'),false);assert.equal(m.ready('outsider','attempt-1'),false);
 assert.equal(m.ready('0','attempt-1'),true);assert.equal(m.ready('0','attempt-1'),true);
 for(let i=0;i<240;i++)m.step();
 assert.equal(m.report().phase,'loading');assert.equal(m.report().elapsed,0);
 assert.deepEqual(player(m,'0').actor.player,before);assert.equal(player(m,'1').hp,100);
 assert.equal(m.snapshot('0').loadedCount,1);
 assert.equal(m.ready('1','attempt-1'),true);m.step();assert.equal(m.report().phase,'countdown');
 for(let i=0;i<Math.ceil(3/FIXED_DT)-1;i++)m.step();assert.equal(m.report().phase,'countdown');assert.equal(m.report().elapsed,0);
 m.step();assert.equal(m.report().phase,'playing');assert.equal(m.report().elapsed,0);
 m.step();assert.ok(m.report().elapsed>0);assert.equal(m.ready('0','attempt-1'),false);
});

test('a disconnected or departed loader cancels without advancing combat or awarding a winner',async t=>{
 for(const leave of [false,true]){
  const m=await fixture(t,[[0,0],[0,-12]],{loadingId:'attempt-2'});
  m.ready('0','attempt-2');m.ready('1','attempt-2');m.step();
  if(leave)m.leave('1');else m.setConnected('1',false);
  for(let i=0;i<240;i++)m.step();
  assert.equal(m.report().phase,'cancelled');assert.equal(m.report().elapsed,0);
  assert.equal(m.snapshot('0').winnerId,null);assert.equal(m.report().players[0].placement,0);
 }
});
