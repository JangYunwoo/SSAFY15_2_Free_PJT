import test from 'node:test';
import assert from 'node:assert/strict';
import { NpcWalker, STAY_SECONDS, STAY_MAX_SECONDS, RIDE_MAX_SECONDS, FOLLOW_SECONDS, WAVE_SECONDS, REMOTE_STALE_MS } from '../src/game/npcWalker.js';

// 열린 평지 (x 가 5~6 사이는 벽, z 가 3 이상이면 벽 사이로 지나갈 수 있음) · 길찾기는 벽 옆으로 돌아가는 꺾인 길
const canWalk = (x, z) => !(x > 5 && x < 6 && z < 3);
const route = (cw, from, to) => [{ x: 5.5, z: 4 }, { x: to.x, z: to.z }];
const spots = { gyeongbok: { x: 0, z: -8 }, myeongdong: { x: 10, z: 0 } };

function walker({ whereIs = () => null } = {}) {
  return new NpcWalker({ home: { x: 0, z: 0 }, speed: 2, canWalk, route, placeSpot: (id) => spots[id] || null, whereIs });
}
const run = (w, seconds, dt = 0.1) => { for (let t = 0; t < seconds; t += dt) w.update(dt); };

test('main story refresh keeps following without teleporting or resetting an active path',()=>{
  const target={x:0,z:12},w=walker({whereIs:id=>id==='__main_story_player__'?target:null});
  assert.equal(w.keepFollowing('__main_story_player__'),true);w.update(.5);
  const position=[w.x,w.z],path=w.path,index=w.index,until=w.until;
  assert.equal(w.keepFollowing('__main_story_player__'),true);
  assert.deepEqual([w.x,w.z],position);assert.equal(w.path,path);assert.equal(w.index,index);assert.ok(w.until>until);
  for(let i=0;i<50;i++){run(w,2.5);w.keepFollowing('__main_story_player__');}
  assert.equal(w.mode,'follow');assert.ok(Math.hypot(w.x-target.x,w.z-target.z)<2);
});

test('personal story follow leaves remote/hold state in place and rejects an empty target',()=>{
  const w=walker({whereIs:()=>({x:0,z:12})});w.startRemote();w.x=2;w.z=3;w.holdBy='other';
  assert.equal(w.keepFollowing('__main_story_player__'),true);
  assert.deepEqual([w.x,w.z],[2,3]);assert.equal(w.mode,'follow');assert.equal(w.rm,null);assert.equal(w.holdBy,null);
  const until=w.until;assert.equal(w.keepFollowing(null),false);assert.equal(w.until,until);assert.equal(w.followId,'__main_story_player__');
});

test('go_to: walks a straight line to the landmark door, stays, then walks home', () => {
  const w = walker();
  assert.equal(w.command({ act: 'go_to', place: 'gyeongbok', seq: 1 }), true);
  assert.equal(w.mode, 'goto');
  w.update(0.5);
  assert.ok(w.moving && w.heading !== null, 'walking while on the way');
  run(w, 5); // 8 거리 · 초당 2
  assert.equal(w.mode, 'stay');
  assert.deepEqual([Math.round(w.x), Math.round(w.z)], [0, -8]);
  run(w, STAY_SECONDS + 5);
  assert.equal(w.mode, 'home');
  assert.ok(Math.hypot(w.x, w.z) < 0.01);
});

test('go_to around a wall uses the route; unknown places do nothing', () => {
  const w = walker();
  assert.equal(w.command({ act: 'go_to', place: 'myeongdong', seq: 1 }), true);
  assert.deepEqual(w.path[0], { x: 5.5, z: 4 }, 'wall in the way → route');
  assert.equal(w.command({ act: 'go_to', place: 'jeju', seq: 2 }), false);
  assert.equal(w.mode, 'goto', 'keeps the previous walk');
});

test('the same seq is done once (HTTP reply and island broadcast both arrive)', () => {
  const w = walker();
  assert.equal(w.command({ act: 'wave', seq: 5 }), true);
  assert.equal(w.waving, true);
  assert.equal(w.command({ act: 'go_to', place: 'gyeongbok', seq: 5 }), false);
  assert.equal(w.command({ act: 'go_to', place: 'gyeongbok', seq: 4 }), false, 'older commands are ignored');
  assert.equal(w.mode, 'home');
  run(w, WAVE_SECONDS + 0.2);
  assert.equal(w.waving, false);
});

test('follow: keeps a small gap behind the resident, then gives up and goes home', () => {
  const target = { x: 0, z: 6 };
  const w = walker({ whereIs: (id) => (id === 'r1' ? target : null) });
  assert.equal(w.command({ act: 'follow', follow: 'r1', seq: 1 }), true);
  run(w, 5);
  const gap = Math.hypot(w.x - target.x, w.z - target.z);
  assert.ok(gap > 1 && gap < 2, `stops near (gap ${gap.toFixed(2)})`);
  assert.equal(w.moving, false);
  target.z = 12; // 주민이 멀어지면 다시 따라감
  run(w, 4);
  assert.ok(Math.hypot(w.x - target.x, w.z - target.z) < 2);
  run(w, FOLLOW_SECONDS);
  assert.notEqual(w.mode, 'follow', 'stops following after the time limit');
});

test('follow: a resident who left the island → go home', () => {
  let here = { x: 0, z: 6 };
  const w = walker({ whereIs: () => here });
  w.command({ act: 'follow', follow: 'r1', seq: 1 });
  run(w, 2);
  here = null;
  w.update(0.1);
  assert.equal(w.mode, 'return');
  run(w, 10);
  assert.equal(w.mode, 'home');
  assert.equal(w.command({ act: 'follow', seq: 2 }), false, 'follow needs a resident id');
});

test('story summon overrides a remote companion and approaches the local player immediately', () => {
  const people = new Map([['me', { x: 0, z: 0 }]]);
  const w = walker({ whereIs: (id) => people.get(id) || null });
  w.startRemote();

  assert.equal(w.summon('me', { x: 4, z: 1.5 }), true);
  assert.equal(w.mode, 'follow');
  assert.equal(w.followId, 'me');
  w.update(0.5);
  assert.ok(Math.hypot(w.x, w.z) < Math.hypot(4, 1.5));
});

test('story staging keeps a quest giver fixed locally without following or remote companion state', () => {
  const w = walker();
  w.startRemote();

  assert.equal(w.stage({ x: 27.8, z: 51 }), true);
  w.update(120);

  assert.equal(w.mode, 'story');
  assert.equal(w.companion, false);
  assert.equal(w.followId, null);
  assert.deepEqual({ x: w.x, z: w.z }, { x: 27.8, z: 51 });
});

test('story staging rejects invalid coordinates without replacing the current movement mode', () => {
  const w = walker();
  w.startRemote();

  assert.equal(w.stage({ x: Number.NaN, z: 51 }), false);
  assert.equal(w.stage({ x: 27.8, z: Number.POSITIVE_INFINITY }), false);
  assert.equal(w.mode, 'remote');
});

test('end (conversation wrap-up) waves goodbye without moving', () => {
  const w = walker();
  assert.equal(w.command({ act: 'end', seq: 1 }), true);
  assert.equal(w.waving, true);
  assert.equal(w.mode, 'home');
});

test('go_to with a companion: stays at the place while they are near, goes home when they leave (or after the cap)', () => {
  let friend = { x: 0, z: -7 };
  const w = walker({ whereIs: (id) => (id === 'r-me' ? friend : null) });
  w.command({ act: 'go_to', place: 'gyeongbok', seq: 1, from: 'r-me' });
  run(w, 5);
  assert.equal(w.mode, 'stay');
  run(w, STAY_SECONDS + 20);
  assert.equal(w.mode, 'stay', 'friend is right there → keeps waiting to talk');
  friend = { x: 30, z: 30 };
  run(w, 6);
  assert.notEqual(w.mode, 'stay', 'friend left → heads home');

  friend = { x: 0, z: -7 };
  const w2 = walker({ whereIs: () => friend });
  w2.command({ act: 'go_to', place: 'gyeongbok', seq: 1, from: 'r-me' });
  run(w2, 5 + STAY_MAX_SECONDS + 10);
  assert.notEqual(w2.mode, 'stay', 'does not wait forever');
});

test('ride: rides in the car of the driver (hidden, moves with them), gets out at the place when the car gets near', () => {
  let driver = { x: 1, z: 1 };
  const w = walker({ whereIs: (id) => (id === 'r-me' ? driver : null) });
  assert.equal(w.command({ act: 'ride', place: 'gyeongbok', seq: 1, from: 'r-me' }), true);
  assert.equal(w.riding, true);
  run(w, 1);
  assert.deepEqual([w.x, w.z], [1, 1], 'sits in the car');
  driver = { x: 0, z: -3 }; // 경복궁(0,-8)에서 5 안
  run(w, 0.2);
  assert.equal(w.riding, false);
  assert.equal(w.mode, 'stay');
  assert.deepEqual([w.x, w.z], [0, -8], 'gets out in front of the place');
});

test('ride: driver left the island or took too long → gets out and walks back home (no teleport)', () => {
  let driver = { x: 30, z: 30 };
  const w = walker({ whereIs: () => driver });
  w.command({ act: 'ride', place: 'gyeongbok', seq: 1, from: 'r-me' });
  run(w, RIDE_MAX_SECONDS + 1);
  assert.equal(w.mode, 'return', 'walks back from where the car was');
  assert.ok(Math.hypot(w.x, w.z) > 1);
  run(w, 40);
  assert.equal(w.mode, 'home');
  assert.ok(Math.hypot(w.x, w.z) < 0.01);
  assert.equal(walker().command({ act: 'ride', place: 'gyeongbok', seq: 1 }), false, 'needs a driver');
});

test('companion: true while walking to / staying at a place, riding or following — not at home or on the way back', () => {
  const w = walker({ whereIs: () => ({ x: 0, z: 6 }) });
  assert.equal(w.companion, false);
  w.command({ act: 'go_to', place: 'gyeongbok', seq: 1 });
  assert.equal(w.companion, true);
  run(w, 5);
  assert.equal(w.mode, 'stay');
  assert.equal(w.companion, true);
  w.command({ act: 'go_home', seq: 2 });
  assert.equal(w.mode, 'return');
  assert.equal(w.companion, false);
  w.command({ act: 'follow', follow: 'r1', seq: 3 });
  assert.equal(w.companion, true);
  assert.equal(w.command({ act: 'wave' }), false, 'island-wide notices (no seq) do not stop a companion walk');
  assert.equal(w.mode, 'follow');
});

test('companion session (10-4): a party member who joins midway sees the clone next to the owner; end() sends it home once', () => {
  const owner = { x: 3, z: 4 };
  const w = walker({ whereIs: (id) => (id === 'r-a' ? owner : null) });
  assert.equal(w.command({ act: 'follow', follow: 'r-a', from: 'r-a', seq: 10, join: true }), true);
  assert.deepEqual([w.x, w.z], [3, 4], 'clone appears beside the owner');
  assert.equal(w.companion, true);
  assert.equal(w.hold(30), false, 'clone ignores the public hold');
  assert.equal(w.end(11), true, 'server closed the session → walks back');
  assert.equal(w.companion, false);
  assert.equal(w.end(11), false, 'same end once');
  const solo = walker();
  solo.command({ act: 'go_to', place: 'gyeongbok', seq: 1 });
  solo.command({ act: 'go_home', seq: 2 }); // owner pressed [그래, 가 봐] → HTTP reply first
  assert.equal(solo.end(2), false, 'end broadcast with the same seq does nothing (no second leave line)');
});

// ---------- 동행을 모두에게 (실시간 동기화 S6) ----------
function remoteWalker() {
  let now = 0;
  const w = new NpcWalker({ home: { x: 0, z: 0 }, speed: 2, canWalk, route, placeSpot: (id) => spots[id] || null, whereIs: () => null, now: () => now });
  return { w, at: (ms) => { now = ms; } };
}

test('remote: draws the owner pose on the sender ts timeline (interpolated, delayed) and ignores commands/holds', () => {
  const { w, at } = remoteWalker();
  w.startRemote();
  assert.equal(w.mode, 'remote');
  assert.equal(w.companion, true);
  for (let i = 0; i <= 5; i++) { at(1000 + i * 100); w.remotePose({ ts: 5000 + i * 100, x: i, z: 0, yaw: 1.2, a: null }); }
  at(1500); w.update(0.016); // 보간 지연 250ms → 보낸 시각 5250 → x 2.5
  assert.ok(Math.abs(w.x - 2.5) < 0.05, `x=${w.x}`);
  assert.equal(w.heading, 1.2);
  at(1516); w.update(0.016);
  assert.equal(w.moving, true);
  assert.equal(w.command({ act: 'go_to', place: 'gyeongbok', seq: 99 }), false, '다른 화면이 모는 중엔 행동을 안 받음');
  assert.equal(w.hold(5), false);
  w.remotePose({ ts: 5600, x: 5, z: 0, on: 'r-owner' });
  assert.equal(w.riding, true, 'on 이 있으면 운전자 차 안 (안 보임)');
});

test('remote: end puts every screen at the server last pose and starts the catch-up from the same point (ago fast-forwards)', () => {
  const a = remoteWalker(), b = remoteWalker();
  for (const { w, at } of [a, b]) { w.startRemote(); at(100); w.remotePose({ ts: 1, x: 3, z: 3 }); w.update(0.016); }
  a.w.x = 3.4; // 보간 지연 때문에 화면마다 보이던 자리가 조금 다름
  assert.equal(a.w.end(7, { x: 4, z: 0, ago: 0 }), true);
  assert.equal(b.w.end(7, { x: 4, z: 0, ago: 0 }), true);
  assert.deepEqual([a.w.x, a.w.z], [4, 0]);
  assert.deepEqual([b.w.x, b.w.z], [4, 0]);
  assert.equal(a.w.mode, 'return'); // 계획표가 없으면 제자리로 걸어감
  const late = remoteWalker();
  late.w.startRemote();
  late.w.end(7, { x: 4, z: 0, ago: 1 }); // 1초 늦게 받음 → 1초 걸은 자리에서 시작
  run(a.w, 1, 0.05);
  assert.ok(Math.abs(late.w.x - a.w.x) < 0.01 && Math.abs(late.w.z - a.w.z) < 0.01, `${late.w.x} vs ${a.w.x}`);
  assert.equal(a.w.end(7, { x: 9, z: 9 }), false, '같은 끝은 한 번만');
});

test('remote: stale (no pose for long) returns to the schedule; owner puppetPose carries the car driver while riding', () => {
  const { w, at } = remoteWalker();
  at(0); w.startRemote();
  at(REMOTE_STALE_MS + 1); w.update(0.016);
  assert.notEqual(w.mode, 'remote');
  const o = walker({ whereIs: () => ({ x: 1, z: 1 }) });
  o.command({ act: 'ride', place: 'myeongdong', seq: 1, from: 'r-me' });
  o.update(0.1);
  assert.deepEqual(o.puppetPose('rangi', 0.5, 42), { t: 'npc.pose', code: 'rangi', ts: 42, x: 1, z: 1, yaw: 0.5, a: null, on: 'r-me' });
});
