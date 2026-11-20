// 63빌딩 계단 팀 이어달리기 (stairsRelay.js · stairsRelayClient.js · stairsLayout.js · shared/stairs-relay.json)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { stairLayout, initialStairDirection, TOP, SX, SY } from '../src/game/minigames/stairsLayout.js';
import { StairsRelayClient, stairsSocketUrl, companionRelayInviteOrder } from '../src/game/minigames/stairsRelayClient.js';
import { rng } from '../src/game/textures.js';
import RULES from '../../shared/stairs-relay.json' with { type: 'json' };
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('relay legs add up to 63 floors: 3v3 = 21 each, 2v2 = 32 + 31', () => {
  assert.equal(RULES.top, TOP);
  assert.deepEqual(RULES.legs['3'], [21, 21, 21]);
  assert.deepEqual(RULES.legs['2'], [32, 31]);
  assert.ok(RULES.rewards.minHumans >= 2 && RULES.rewards.win > RULES.rewards.lose && RULES.rewards.lose >= 0);
});

test('same seed → the same stairs for both teams · narrower towers stay inside their lane', () => {
  const a = stairLayout(rng(1234), { limit: 3 }), b = stairLayout(rng(1234), { limit: 3 }), c = stairLayout(rng(99), { limit: 3 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(a.length, TOP + 1);
  for (let i = 1; i <= TOP; i++) {
    assert.ok(Math.abs(a[i].x) <= 3, `stair ${i} inside the tower`);
    assert.equal(a[i].x - a[i - 1].x, a[i].dir * SX, 'each step moves one stair in its direction');
    assert.equal(a[i].y, i * SY);
  }
  const solo = stairLayout(rng(5));
  assert.ok(solo.every((s) => Math.abs(s.x) <= 5), 'solo keeps its wider zigzag');
});

test('solo stairs begin facing the first generated stair, so Space climbs immediately', () => {
  assert.equal(initialStairDirection([{ dir: 0 }, { dir: 1 }]), 1);
  assert.equal(initialStairDirection([{ dir: 0 }, { dir: -1 }]), -1);
  assert.equal(initialStairDirection(null), 1, 'invalid layout retains the safe default');
  const stairs = read('../src/game/minigames/stairs.js');
  assert.match(stairs, /this\.facing = initialStairDirection\(this\.stairs\)/);
});

test('client talks to /stairs and only sends step · start · team', () => {
  const sent = [], client = new StairsRelayClient({ request: async () => ({}), Socket: class {} });
  client.net.send = (m) => sent.push(m);
  assert.equal(client.basePath, '/stairs');
  assert.equal(stairsSocketUrl('room-1', {}, { protocol: 'https:', host: 'example.com' }), 'wss://example.com/ws/stairs/room-1');
  client.step(); client.step(); client.start(); client.switchTeam();
  assert.deepEqual(sent, [{ t: 'step', seq: 1 }, { t: 'step', seq: 2 }, { t: 'start' }, { t: 'team' }]);
});

test('2대2 자동 초대는 동행 주민을 우선 같은 편으로 넣고, 부족한 자리는 자동 주자가 맡는다', () => {
  const residents = [{ playerId: 'near' }, { playerId: 'companion' }, { playerId: 'far' }];
  assert.deepEqual(companionRelayInviteOrder(residents, 'companion'), ['companion']);
  assert.equal(companionRelayInviteOrder(residents, 'missing'), null);
  assert.deepEqual(companionRelayInviteOrder([{ playerId: 'companion' }, { playerId: 'near' }], 'companion'), ['companion']);
  assert.deepEqual(companionRelayInviteOrder([{ playerId: 'companion' }], 'companion'), ['companion']);
});

test('동행 중인 AI는 방 생성 직후 전용 자동 주자로 합류하고 일반 AI 초대와 겹치지 않는다', () => {
  const relay = read('../src/game/minigames/stairsRelay.js');
  assert.match(relay, /followingCompanion && room\?\.id/);
  assert.match(relay, /companion\?\.kind==='agent'/);
  assert.match(relay, /this\.ctx\.followingStairs\?\.\(\)/);
  assert.match(relay, /this\.client\?\.accept\(\{ t: 'roster', room: updated \}\)/);
  assert.match(relay, /if \(companion\?\.kind === 'agent'\) return false;/);
  assert.match(relay, /c\.create\(\{ \.\.\.p, size: 2 \}\), \{ followingCompanion: true \}/);
});

test('resident invitation uses one request identity and ignores late room/account changes', async () => {
  let owner=1,resolve;const calls=[],rooms=[];
  const client=new StairsRelayClient({epoch:()=>owner,Socket:class{},onRoom:r=>rooms.push(r),request:async(method,path,body)=>{calls.push({method,path,body});return new Promise(r=>resolve=r);}});
  client.room={id:'old'};
  const pending=client.inviteResidents(['a','b','c'],'same-request');
  owner=2;resolve({id:'old',players:[]});await pending;
  assert.equal(rooms.length,0);
  assert.deepEqual(calls[0],{method:'POST',path:'/stairs/rooms/old/agents',body:{agents:['a','b','c'],requestId:'same-request'}});
});

test('lobby request completion re-enables controls, including empty results and errors; stale completion preserves new lobby',async()=>{
  // Execute the actual method without importing the renderer/CSS in Node.
  const source=read('../src/game/minigames/stairsRelay.js'),start=source.indexOf('  async enter(action,'),end=source.indexOf('  // ---------- 대기실',start);
  const enter=Function('sfx',`return ({${source.slice(start,end)}}).enter`)({click(){}});
  const paints=[],ctx={epoch:1,busy:false,ctx:{save:{look:{}}},paintLobby(){paints.push(this.busy);}};
  await enter.call(ctx,async()=>[]);assert.deepEqual(paints,[false]);assert.equal(ctx.busy,false);
  await enter.call(ctx,async()=>{throw Error('retry');});assert.equal(ctx.error,'retry');assert.deepEqual(paints,[false,false]);
  let resolve;const pending=enter.call(ctx,()=>new Promise(r=>resolve=r));ctx.epoch=2;ctx.busy=true;resolve();await pending;
  assert.equal(ctx.busy,true);assert.deepEqual(paints,[false,false]);
});

test('solo intro offers the relay · engine switches only from the stairs intro for signed-in players', () => {
  const stairs = read('../src/game/minigames/stairs.js'), engine = read('../src/game/engine.js'), index = read('../src/game/minigames/index.js');
  assert.match(stairs, /this\.ctx\?\.stairsRelay && this\.constructor === StairsGame|!this\.ctx\?\.stairsRelay \|\| this\.constructor !== StairsGame/);
  assert.match(stairs, /stairLayout\(Math\.random\)/, 'solo stairs come from the shared layout');
  assert.match(engine, /stairsRelay: \(\) => api\.openStairsRelay\(\)/);
  assert.match(engine, /openStairsRelay\(\) \{\s*if \(mode !== 'mini' \|\| mini\?\.meta\.id !== 'stairs' \|\| mini\.state !== 'choose'\) return;\s*if \(!save\.authenticated\)/);
  assert.match(index, /GAMES\.stairsrelay = StairsRelayGame;/);
});

test('relay screen: two towers side by side from the server seed · only my leg sends steps · slips cost time, not a life', () => {
  const relay = read('../src/game/minigames/stairsRelay.js');
  assert.match(relay, /stairLayout\(rng\(room\.seed\), \{ limit: LIMIT, top: TOP \}\)/);
  assert.match(relay, /g\.position\.x = this\.sideOf\(team\) \? GAP : -GAP/, 'my team on the left, the other on the right');
  assert.match(relay, /climb\(turn\) \{\s*if \(!this\.myTurn \|\| this\.stumble > 0/);
  assert.match(relay, /this\.client\?\.step\(\)/);
  assert.match(relay, /this\.stumble = SLIP/);
  assert.match(relay, /hearts: 0/);
});

test('relay copy exists in Korean and English', () => {
  const keys = [...read('../src/game/minigames/stairsRelay.js').matchAll(/\bt\('(mini[A-Za-z_]+)'/g), ...read('../src/game/minigames/stairsRelay.js').matchAll(/i18n\.t\('(mini[A-Za-z_]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 20);
  for (const key of new Set([...keys, 'miniStairsPlayTogether', 'miniTitle_stairsrelay', 'miniHint_stairsrelay'])) {
    assert.equal(typeof ko[key], 'string', `ko ${key}`);
    assert.equal(typeof en[key], 'string', `en ${key}`);
  }
});
