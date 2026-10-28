import test from 'node:test';
import assert from 'node:assert/strict';
import { SurvivalCoopGame } from '../src/game/minigames/survivalCoop.js';
import { SurvivalSoloGame } from '../src/game/minigames/survivalSolo.js';
import { SurvivalClient } from '../src/game/minigames/survivalClient.js';
import { survivalRewardRows } from '../src/api/survivalApi.js';

const receipt = { score: 640, activeSeconds: 120, timeCoins: 40, bossCoins: 50, dailyBonus: 100, requestedCoins: 190, grantedCoins: 10, dailyCap: 3000, dailyEarned: 3000, ranked: true };
function withDom(action) {
  const previous = globalThis.document;
  const create = () => ({ children: [], append(...nodes) { this.children.push(...nodes); }, replaceChildren(...nodes) { this.children = nodes; }, setAttribute() {} });
  const overlay = create();globalThis.document = { createElement: create, getElementById: () => overlay };
  return Promise.resolve().then(() => action(overlay)).finally(() => { globalThis.document = previous; });
}
function game(result) {
  const reports=[];
  const g={state:'play',lobbyEpoch:1,meta:{id:'survival'},stopInput(){},setScoped(){},releaseLook(){},resultTitle:()=> 'end',resultRows:()=> [['time','2:00']],onEnd:(r)=>reports.push(r),client:{current:()=>true,result}};
  return {g,reports};
}
test('server settlement replaces local coins, runs once and freezes finished snapshots',()=>withDom(async()=>{
  let resolve,calls=0;const {g,reports}=game(()=>{calls++;return new Promise((r)=>resolve=r);});
  const pending=SurvivalCoopGame.prototype.finish.call(g);
  await SurvivalCoopGame.prototype.finish.call(g);assert.equal(calls,1);assert.equal(g.state,'settling');
  SurvivalCoopGame.prototype.receiveRoom.call(g,{players:[]});assert.equal(g.snapshot,undefined);
  resolve(receipt);await pending;assert.equal(reports.length,1);assert.equal(reports[0].coins,10);assert.equal(reports[0].score,640);assert.equal(g.state,'done');
}));
test('failed settlement stays retryable and a late response after exit never opens results',()=>withDom(async(overlay)=>{
  let fail=true;const {g,reports}=game(async()=>{if(fail)throw new Error('offline');return receipt;});
  await SurvivalCoopGame.prototype.finish.call(g);assert.equal(reports.length,0);assert.equal(g.state,'settling');
  const retry=overlay.children[0].children.find((c)=>c.onclick);assert.ok(retry);fail=false;retry.onclick();await new Promise((r)=>setImmediate(r));assert.equal(reports.length,1);
  let resolve;const late=game(()=>new Promise((r)=>resolve=r));const pending=SurvivalCoopGame.prototype.finish.call(late.g);late.g.lobbyEpoch++;resolve(receipt);await pending;assert.equal(late.reports.length,0);
}));
test('solo auto-start waits for a socket, sends ready before start, and does not repeat',()=>withDom(()=>{
  const sent=[];const g={meta:{id:'survival'},snapshot:{id:'solo',phase:'waiting'},connection:'connecting',client:{send:(m)=>sent.push(m)}};
  SurvivalCoopGame.prototype.paintLobby.call(g);assert.equal(sent.length,0);g.connection='online';
  SurvivalCoopGame.prototype.paintLobby.call(g);SurvivalCoopGame.prototype.paintLobby.call(g);
  assert.deepEqual(sent,[{t:'ready',ready:true},{t:'start'}]);assert.equal(SurvivalSoloGame.meta.id,'survival');
}));
test('solo create and result routes never submit browser score or coin amounts',async()=>{
  const calls=[];
  const client=new SurvivalClient({request:async(...args)=>{calls.push(args);return {id:'one',players:[]};},Socket:class {},epoch:()=>1,url:()=>'',onRoom(){}});
  client.connect=(r)=>{client.room=r;};await client.createSolo({art:{pixels:[1]}});await client.result();
  assert.deepEqual(calls,[['POST','/survival/solo',{art:{pixels:[1]}}],['POST','/survival/rooms/one/result',{}]]);
} );
test('receipt rows explain daily cap reduction and unranked runs',()=>{
  assert.ok(survivalRewardRows(receipt).some((r)=>r[1]==='10 / 190벨'));
  assert.ok(survivalRewardRows({...receipt,ranked:false}).some((r)=>r[1].includes('미등록')));
});
