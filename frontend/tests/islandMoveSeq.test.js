import test from 'node:test';
import assert from 'node:assert/strict';
import { IslandNet } from '../src/game/net.js';
import { PROTO_V4, decodeMove, encodeMove, nextSeq } from '../src/game/netWire.js';
import { pushFastCar, pushPose, sampleFastCar, staleTs } from '../src/game/remoteMotion.js';
import { MOVEMENT_RULES, TRAVEL_SCALE, WALK_SPEED, GRADE_SPEED } from '../src/game/movementSpeed.js';
import { WORLD_SCALE } from '../src/game/mapConst.js';
import { ACTOR } from '../src/game/seoulMap.js';
import { RideAlong } from '../src/game/rideAlong.js';
import { ui } from '../src/game/ui.js';

// 14번 T4: 순번 q · warp · pose.fix · 늦게 온 옛 점 버리기 · 서버와 같은 이동 상수

test('v4 move 바이트: ts 뒤 q 2B (13B · 18B), 서버 IslandWireTest 와 같은 길이 · v3 는 q 없음', () => {
  const walk = encodeMove({ x: 1, y: 0, z: 2, yaw: 0, a: 'walk', car: null, ts: 70, q: 65535 }, true, true);
  assert.equal(walk.length, 13);
  assert.deepEqual([decodeMove(walk).ts, decodeMove(walk).q], [70, 65535]);
  const car = encodeMove({ x: 1, y: 0, z: 2, yaw: 0, a: 'sit', car: { x: 3, z: 4, h: 0, d: true }, ts: 70, q: 7 }, true, true);
  assert.equal(car.length, 18);
  assert.equal(decodeMove(car).q, 7);
  assert.equal(decodeMove(car).car.x, 3);
  const v3 = encodeMove({ x: 1, y: 0, z: 2, yaw: 0, a: 'walk', car: null, ts: 70, q: 9 }, true, false);
  assert.equal(v3.length, 11);
  assert.equal('q' in decodeMove(v3), false);
  assert.equal(nextSeq(0), 1);
  assert.equal(nextSeq(65535), 1, '65535 다음은 1 (0 은 안 씀)');
});

function fakeNet(v) {
  const sent = [];
  const pose = { x: 1, y: 0, z: 2, yaw: 0, a: 'walk', pl: 'world', car: null };
  const net = new IslandNet({ hello: () => ({}), pose: () => ({ ...pose }), on: { poseFix: (m) => sent.push(['fix', m]) } });
  net.ws = { readyState: WebSocket.OPEN, send: (m) => sent.push(m) };
  net.receive({ t: 'welcome', you: 'me', now: Date.now(), players: [], chat: [], v });
  net.stopClock();
  sent.length = 0;
  return { net, sent, pose };
}

test('move 마다 q 가 1 부터 늘고 JSON 에는 늘 q, v4 서버면 바이너리에도 q · v3 서버면 바이너리에 q 없음', () => {
  const { net, sent, pose } = fakeNet(PROTO_V4);
  net.tick();
  assert.equal(JSON.parse(sent[0]).q, 1, '처음 장소는 JSON');
  pose.x = 5; net.tick();
  assert.equal(sent[1].length, 13);
  assert.equal(decodeMove(sent[1]).q, 2);

  const old = fakeNet(3);
  old.net.tick(); old.pose.x = 5; old.net.tick();
  assert.equal(JSON.parse(old.sent[0]).q, 1);
  assert.equal(old.sent[1].length, 11, '옛 서버(v3)에는 q 를 안 붙임');
});

test('warp(why) 는 {t:warp, why} 다음 바로 새 자세 · pose.fix 는 on.poseFix 로, 다음 자세는 같아도 다시 보냄', () => {
  const { net, sent } = fakeNet(PROTO_V4);
  net.tick();
  sent.length = 0;
  net.warp('taxi');
  assert.deepEqual(JSON.parse(sent[0]), { t: 'warp', why: 'taxi' });
  assert.equal(sent.length, 2, '같은 자리라도 바로 한 번 더');
  sent.length = 0;
  net.receive({ t: 'pose.fix', x: 10, y: 0, z: 10, car: null });
  assert.deepEqual(sent[0], ['fix', { t: 'pose.fix', x: 10, y: 0, z: 10, car: null }]);
  net.tick();
  assert.equal(sent.length, 2, 'pose.fix 뒤 다음 tick 은 자세를 다시 보냄');
});

test('늦게 온 옛 점: rc · state 모두 앞선 ts 를 버리고(역전, 같은 ts 는 받음 — 운전자 탭 숨김 신호) · state 는 자리만 버림 (장소 · 동승은 받음)', () => {
  const r = { buf: [] };
  assert.equal(pushFastCar(r, { ts: 1000, x: 0, z: 0, h: 0 }, 5000), true);
  assert.equal(pushFastCar(r, { ts: 1100, x: 2, z: 0, h: 0 }, 5100), true);
  assert.equal(pushFastCar(r, { ts: 1050, x: 1, z: 0, h: 0 }, 5110), false, '역전');
  assert.equal(r.fast.buf.length, 2);
  assert.ok(sampleFastCar(r, 5150).x >= 0);
  assert.equal(pushFastCar(r, { ts: 1200, x: 3, z: 0, h: 0 }, 5200), true);

  const o = { buf: [] };
  pushPose(o, { x: 0, y: 0, z: 0, yaw: 0, ts: 500, pl: 'world' }, 1000);
  pushPose(o, { x: 2, y: 0, z: 0, yaw: 0, ts: 600 }, 1100);
  pushPose(o, { x: 1, y: 0, z: 0, yaw: 0, ts: 550, pl: 'shop:home' }, 1110);
  assert.deepEqual(o.buf.map((b) => b.x), [0, 2], '옛 자리는 버림');
  assert.equal(o.place, 'shop:home');
  pushPose(o, { x: 2, y: 0, z: 0, yaw: 0, ts: 600 }, 1150); // 같은 ts (동승자 자리는 운전자 차로 바뀌어도 ts 그대로) → 받음
  assert.equal(o.buf.length, 3);
});

test('ts 감김 · 보낸 쪽 새로고침: 65535 → 3 은 뒤, 2초 넘게 앞이면 새 타임라인으로 받음', () => {
  const h = {};
  assert.equal(staleTs(h, 65535), false);
  assert.equal(staleTs(h, 3), false);
  assert.equal(staleTs(h, 60000), false, '2초 넘게 앞 = 새로고침');
  assert.equal(staleTs(h, 59999), true);
  assert.equal(staleTs(h, 'x'), false);
});

test('서버 이동 판정과 같은 표: shared/island-movement.json 이 WORLD_SCALE · ACTOR × TRAVEL_SCALE · 걷기 속도와 맞음', () => {
  assert.equal(MOVEMENT_RULES.worldScale, WORLD_SCALE);
  assert.equal(MOVEMENT_RULES.carStride, ACTOR * TRAVEL_SCALE);
  assert.equal(WALK_SPEED, MOVEMENT_RULES.walkSpeed * WORLD_SCALE);
  assert.equal(GRADE_SPEED.ELITE, 2.2);
});

test('F12 하차 move 보다 늦게 온 탑승 ride 알림: 운전을 그만둔 화면은 동승 UI 를 되살리지 않고 ride.leave 를 보냄', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.setDriving(true);
  ride.setDriving(false); // 하차 (move car.d=false)
  sent.length = 0;
  ride.receive({ t: 'ride', driver: 'me', riders: ['r1'], seats: { r1: 1 } }, 'me', () => '친구');
  assert.equal(ride.hasRiders, false);
  assert.equal(ui.get().carRide, null);
  assert.deepEqual(sent, [{ t: 'ride.leave' }]);
});
