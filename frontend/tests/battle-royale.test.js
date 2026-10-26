import test from 'node:test';
import assert from 'node:assert/strict';
import { BATTLE_RULES, battleCategory, moveBattle, reconcileBattle, nearestBattleLoot, battleUpgradeLabel } from '../src/game/minigames/battleModel.js';
import { BattleClient, unpackBattleArt } from '../src/game/minigames/battleClient.js';
import { BattleTraining } from '../src/game/minigames/battleTraining.js';
import { battleCameraFrame } from '../src/game/minigames/battleCamera.js';
import { BATTLE_COMBAT_RULES } from '../src/game/minigames/battleHitboxes.js';

test('shared categories have distinct fire contracts and no artwork-derived stat', () => {
  assert.deepEqual(Object.keys(BATTLE_RULES.categories), ['pistol', 'rifle', 'shotgun']);
  assert.equal(battleCategory('pistol').magazine, 8); assert.equal(battleCategory('rifle').magazine, 24);
  assert.equal(battleCategory('shotgun').pellets, 6); assert.equal(battleCategory('missing'), null);
});
test('movement prediction is normalized, bounded, and collides with the same covers', () => {
  const a = moveBattle({ x: 70, z: 70 }, { x: 1, z: 0, yaw: 0 }, .05);
  assert.ok(Math.abs(a.x - 70.26) < 1e-9);
  const b = moveBattle({ x: 70, z: 70 }, { x: 1, z: 1, yaw: 0 }, 50);
  assert.ok(Math.abs(Math.hypot(b.x - 70, b.z - 70) - .26) < 1e-9);
  const blocked=moveBattle({ x: -2.95, z: 18 }, { x: 1, z: 0, yaw: 0 });assert.equal(blocked.x,-2.95);assert.equal(blocked.z,18);
});
test('reconciliation only replays commands newer than the server processed sequence', () => {
  const state = { x: 70, z: 70, ack: 4 };
  const pending = [4,5].map(seq => ({ seq, input: { x: 1 }, dt: .05 }));
  assert.ok(Math.abs(reconcileBattle(state, pending).x - 70.26) < 1e-9);
});
test('pickup prompt is absent for distant loot and eliminated participants', () => {
  const room = { loot: [{ id: 1, x: 5, z: 0 }, { id: 2, x: 1, z: 0 }] };
  assert.equal(nearestBattleLoot(room, { x: 0, z: 0, alive: true }).id, 2);
  assert.equal(nearestBattleLoot(room, { x: 0, z: 0, alive: false }), null);
  assert.equal(nearestBattleLoot({ loot: room.loot.slice(0,1) }, { x: 0, z: 0, alive: true }), null);
});
test('compact appearance reconstructs cosmetic pixels without granting scope performance', () => {
  const bytes = new Uint8Array(64 * 40 * 4); bytes[3] = 255;
  const art = unpackBattleArt({ pixels64: Buffer.from(bytes).toString('base64'), grip: { x: .2,y:.5 }, muzzle:{x:.8,y:.5} });
  assert.equal(art.pixels.length, bytes.length); assert.equal(art.pixels[3], 255); assert.equal(art.scope.enabled, false);
  assert.equal(unpackBattleArt({ pixels64: 'AA==' }), null);
});
test('upgrade labels show current to next level and capped percentage units', () => {
  assert.match(battleUpgradeLabel('reload', { mods:{reload:1} }), /1 → 2.*-20%/);
});

test('compact cosmetic scopes preserve both canvas sizes, old scope bodies and anchors without affecting zoom rules',()=>{
  for(const count of [64*40,192*120]){
    const middle=Math.floor(count/2),runs=Buffer.from([middle>>8,middle&255,0,0,0,0,0,1,234,170,0,255,(count-middle-1)>>8,(count-middle-1)&255,0,0,0,0]);
    const body=Buffer.from([10,0,60,70,90,255]);
    const source={pixels64:Buffer.alloc(64*40*4).toString('base64'),grip:{x:.2,y:.5},muzzle:{x:.8,y:.5},
      scope:{enabled:true,integrated:false,anchor:{x:.5,y:.2},reticle:{pixelCount:count,runs64:runs.toString('base64')},body:{pixelCount:64*40,runs64:body.toString('base64')}}};
    const art=unpackBattleArt(source);
    assert.equal(art.scope.enabled,true);assert.equal(art.scope.pixels.length,count*4);assert.deepEqual(art.scope.pixels.slice(middle*4,middle*4+4),[234,170,0,255]);
    assert.deepEqual(art.scope.anchor,source.scope.anchor);assert.equal(art.scope.bodyPixels.length,64*40*4);assert.equal(battleCategory('rifle').zoom,44);
    const malformed=structuredClone(source);malformed.scope.reticle.runs64=Buffer.from([255,255,1,2,3,4]).toString('base64');
    assert.equal(unpackBattleArt(malformed).scope.enabled,false);
    malformed.scope.reticle.runs64='$$$';assert.equal(unpackBattleArt(malformed).scope.enabled,false);
    assert.equal(unpackBattleArt({...source,pixels64:'$$$'}),null);
  }
});
function fixture() {
  const sockets=[],calls=[],updates=[]; let account=1;
  class Socket { readyState=1;sent=[];constructor(url){this.url=url;sockets.push(this);}send(v){this.sent.push(JSON.parse(v));}close(){this.readyState=3;} }
  const room={id:'test',you:'a',rosterVersion:1,players:[{id:'a',ack:6,art:{}}]};
  const request=async (...args)=>{calls.push(args);return args[0]==='POST'&&(/\/(rooms|practice)$/).test(args[1])?room:{items:{}};};
  const client=new BattleClient({request,Socket,url:id=>'ws://test/'+id,epoch:()=>account,onRoom:r=>updates.push(r)});
  return {client,sockets,calls,updates,room,changeAccount:()=>account++};
}
test('battle REST routes reuse protected survival namespace and input sequences survive snapshots', async () => {
  const h=fixture();await h.client.artworks();await h.client.saveArtwork('rifle',{},2);await h.client.create({});
  assert.equal(h.calls[0][1],'/survival/battle/artworks'); assert.equal(h.calls[1][1],'/survival/battle/artworks/rifle');
  h.client.input({x:1});h.client.action('reload');
  assert.equal(h.sockets[0].sent[0].seq,7);assert.equal(h.sockets[0].sent[1].kind,'reload');
  await h.client.leave();assert.equal(h.calls.at(-1)[1],'/survival/battle/rooms/test/leave');
});
test('account changes discard battle frames and late room entry', async () => {
  const h=fixture();await h.client.create({});const count=h.updates.length;h.changeAccount();
  h.sockets[0].onmessage({data:JSON.stringify({t:'state',room:h.room})});
  assert.equal(h.updates.length,count);assert.equal(h.client.socket,null);
});

test('solo practice uses its own protected entry and the same session-bound transport', async () => {
  const h=fixture();await h.client.practice({look:{}});
  assert.equal(h.calls[0][1],'/survival/battle/practice');assert.equal(h.sockets.length,1);
  h.changeAccount();h.sockets[0].onmessage({data:JSON.stringify({t:'state',room:h.room})});assert.equal(h.client.socket,null);
});

test('local range uses category fire cadence, ammunition and canonical target hits', () => {
  const range = new BattleTraining('rifle', {}, {}), input = { x: 0, z: 0, yaw: 0, pitch: 0, fire: true };
  for (let i = 0; i < 20; i++) range.tick(.05, input, () => .5);
  const me = range.room.players[0];
  // The 180ms rule carries its remainder across 50ms steps (six shots, not five).
  assert.equal(me.weapon.magazine, 18);
  assert.equal(range.hits, 6);
  assert.equal(me.damage, 60);
  assert.equal(range.room.players[2].hp, 40);
});

test('local range reload takes the category duration and suppresses firing', () => {
  const range = new BattleTraining('pistol', {}, {}), input = { x: 0, z: 0, yaw: 0, pitch: 0, fire: false };
  range.room.players[0].weapon.magazine = 0;
  range.action('reload');
  for (let i = 0; i < 20; i++) range.tick(.05, { ...input, fire: true });
  assert.equal(range.room.players[0].weapon.magazine, 0);
  assert.equal(range.hits, 0);
  for (let i = 0; i < 9; i++) range.tick(.05, input);
  assert.equal(range.room.players[0].weapon.magazine, 8);
});

test('range cover blocks hits using the shared collision manifest', () => {
  const range = new BattleTraining('rifle', {}, {}), me = range.room.players[0];
  // The stock module moved into the crossroads yard with the composition pass.
  me.x = 0; me.z = 24;
  Object.assign(range.room.players[2], { x: 0, z: 12 });
  range.tick(.05, { yaw: 0, pitch: 0, fire: true }, () => .5);
  for (let i = 0; i < 10; i++) range.tick(.05, { yaw: 0, pitch: 0, fire: false });
  assert.equal(range.hits, 0);
  assert.equal(me.damage, 0);
});

test('third-person camera aims at the canonical hit without moving the bullet origin', () => {
  const frame = battleCameraFrame({x:0,z:100},0,0,[],[{id:'other',alive:true,visible:true,x:0,z:90}],'me',85);
  assert.deepEqual(frame.eye,{x:0,y:1.25,z:100});
  assert.equal(frame.target.x,0); assert.equal(frame.target.y,1.25); assert.ok(Math.abs(frame.target.z-(90+BATTLE_COMBAT_RULES.postures.standing.head.max[2]))<1e-9);
  assert.ok(frame.position.z>100); assert.ok(frame.position.x>0); assert.ok(frame.distance>3);
});

test('third-person aim stops at cover and does not target hidden participants', () => {
  const cover={x:0,z:95,width:3,height:2.2,depth:2};
  const target={id:'other',alive:true,visible:true,x:0,z:90};
  assert.equal(battleCameraFrame({x:0,z:100},0,0,[cover],[target],'me',85).target.z,96);
  const hidden=battleCameraFrame({x:0,z:100},0,0,[],[{...target,visible:false}],'me',85);
  assert.equal(hidden.target.z,15);
});

test('third-person camera retracts before a wall and stays above ground at extreme pitch', () => {
  const frame=battleCameraFrame({x:0,z:15.5},0,0,[{x:0,z:18,width:5,height:2.2,depth:3}]);
  assert.ok(frame.position.z<16.32); assert.ok(frame.position.z>15.5); assert.ok(frame.distance<1);
  for(const pitch of [-1.1,1.1]){
    const tilted=battleCameraFrame({x:109,z:109},Math.PI/4,pitch,[]);
    assert.ok(tilted.position.y>=.25); assert.ok(Math.abs(tilted.position.x)<=109.65); assert.ok(Math.abs(tilted.position.z)<=109.65);
    assert.ok(Object.values(tilted.target).every(Number.isFinite));
  }
});
