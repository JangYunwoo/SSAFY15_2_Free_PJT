import test from 'node:test';
import assert from 'node:assert/strict';
import { RideAlong, conversationRideIds, deniedText, dropSpot, friendCarNear, passengerSeat, rideCamYaw, seatOf } from '../src/game/rideAlong.js';
import { CAR_SCALE } from '../src/game/car.js';
import { pushPose } from '../src/game/remoteMotion.js';
import { ui } from '../src/game/ui.js';

const driving = (id, member, x, z, extra = {}) => ({ id, name: member, member, place: 'world', car: { x, z, h: 0, d: true }, riding: false, ...extra });

test('친구가 운전 중인 차만 (인원 제한 없음), 4m 안에서 가장 가까운 것', () => {
  const me = { x: 0, z: 0 };
  const friends = new Set(['철수', '영희']);
  const list = [
    driving('r1', '철수', 3, 0),
    driving('r2', '영희', 1, 0),
    driving('r3', '모르는사람', 0.5, 0),           // 친구 아님
    driving('r4', '철수', 0.2, 0, { riding: true }), // 남의 차에 타는 중인 주민
    driving('r5', '영희', 0.3, 0, { place: 'race:x' }), // 레이스 중
    { ...driving('r6', '철수', 0.1, 0), car: { x: 0.1, z: 0, h: 0, d: false } }, // 세워 둔 차
  ];
  assert.equal(friendCarNear(list, me, friends)?.id, 'r2');
  assert.equal(friendCarNear([driving('r7', '철수', 5, 0)], me, friends), null); // 4m 밖
  assert.equal(friendCarNear([{ ...driving('g', null, 1, 0) }], me, new Set([null])), null); // 손님(member 없음)
});

test('내릴 자리는 오른쪽 → 왼쪽 → 뒤 → 앞, 모두 막히면 차 자리', () => {
  const c = { x: 10, z: 20, h: 0 };
  const right = dropSpot(c, () => true);
  assert.ok(right[0] < 10 && Math.abs(right[1] - 20) < 1e-9); // 앞이 +z 일 때 오른쪽은 -x
  const left = dropSpot(c, (x) => x > 10);
  assert.ok(left[0] > 10);
  const back = dropSpot(c, (x, z) => z < 20);
  assert.ok(back[1] < 20);
  assert.deepEqual(dropSpot(c, () => false), [10, 20]);
});

test('거절 사유는 사람이 읽는 말로, 모르는 사유는 기본 문구', () => {
  assert.equal(deniedText('declined', '철수'), '철수님이 이번에는 거절했어요');
  assert.equal(deniedText('not-friend'), '친구끼리만 같이 탈 수 있어요');
  assert.equal(deniedText('???'), deniedText('busy'));
});

test('요청 → 탑승 → 내림 상태와 보내는 메시지', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  const nameOf = (id) => ({ d1: '철수', me: '나' }[id]);

  ride.ask({ id: 'd1', name: '철수' });
  ride.ask({ id: 'd1', name: '철수' }); // 기다리는 동안 또 보내지 않음
  assert.deepEqual(sent, [{ t: 'ride.ask', to: 'd1' }]);
  assert.equal(ui.get().carRide.asking, '철수');

  assert.equal(ride.receive({ t: 'ride', driver: 'd1', riders: ['x1', 'me'] }, 'me', nameOf), 'on');
  assert.ok(ride.riding);
  assert.equal(ride.asking, null);
  assert.equal(ui.get().carRide.driverName, '철수');

  ride.leave(); // 타자마자(0.5초 안) E 연타는 무시
  assert.equal(sent.length, 1);
  ride.boardedAt -= 1000;
  ride.leave();
  assert.deepEqual(sent.at(-1), { t: 'ride.leave' });

  assert.equal(ride.receive({ t: 'ride', driver: 'd1', riders: ['x1'] }, 'me', nameOf), 'off');
  assert.ok(!ride.riding);
  assert.equal(ui.get().carRide, null);
});

test('운전자: 요청 카드 → 수락 · 만료된 요청은 닫힘 · 동승자 표시', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  const nameOf = (id) => ({ r1: '영희' }[id]);
  ride.setDriving(true);

  ride.receive({ t: 'ride.req', req: 'q1', from: 'r1', name: '영희', ttl: 15 }, 'me', nameOf);
  assert.equal(ui.get().carRide.req.name, '영희');
  ride.receive({ t: 'ride.req.gone', req: 'q1' }, 'me', nameOf);
  assert.equal(ui.get().carRide, null);

  ride.receive({ t: 'ride.req', req: 'q2', from: 'r1', name: '영희', ttl: 15 }, 'me', nameOf);
  ride.answer(true);
  assert.deepEqual(sent.at(-1), { t: 'ride.answer', req: 'q2', ok: true });
  assert.equal(ride.receive({ t: 'ride', driver: 'me', riders: ['r1'] }, 'me', nameOf), null);
  assert.deepEqual(ui.get().carRide.riderNames, ['영희']);
  ride.receive({ t: 'ride', driver: 'me', riders: ['r1', 'r2'] }, 'me', (id) => ({ r1: '영희', r2: '민수' }[id]));
  assert.deepEqual(ui.get().carRide.riderNames, ['영희', '민수']);
  ride.leave(); // 운전자: 모두 내려 주기
  assert.deepEqual(sent.at(-1), { t: 'ride.leave' });
  ride.receive({ t: 'ride', driver: 'me', riders: [] }, 'me', nameOf);
  assert.ok(!ride.hasRiders);

  ride.receive({ t: 'ride.req', req: 'q3', from: 'r1', name: '영희', ttl: 15 }, 'me', nameOf);
  ride.tick(performance.now() + 20_000);
  assert.equal(ride.req, null);
});

test('운전자가 하차하면 대기 요청을 정리하고 늦게 도착한 요청을 거절한다', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.setDriving(true);
  ride.receive({ t: 'ride.req', req: 'q1', from: 'r1', ttl: 15 }, 'me', () => '친구');
  ride.setDriving(false);
  assert.equal(ui.get().carRide, null);
  assert.deepEqual(sent, [{ t: 'ride.leave' }, { t: 'ride.answer', req: 'q1', ok: false }]);

  ride.receive({ t: 'ride.req', req: 'q2', from: 'r1', ttl: 15 }, 'me', () => '친구');
  assert.equal(ui.get().carRide, null);
  assert.deepEqual(sent.at(-1), { t: 'ride.answer', req: 'q2', ok: false });
});

test('수락 후 탑승 알림 전에 하차해도 서버에 동승 종료를 보낸다', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.setDriving(true);
  ride.receive({ t: 'ride.req', req: 'q1', from: 'r1', ttl: 15 }, 'me', () => '친구');
  ride.answer(true);
  assert.equal(ride.hasRiders, false);
  ride.setDriving(false);
  assert.deepEqual(sent.at(-1), { t: 'ride.leave' });
  assert.equal(ui.get().carRide, null);
});

test('동승 카메라: 차가 움직일 때만 차 뒤로 천천히 돎, 드래그 중 · 멈춤이면 그대로', () => {
  const c = { x: 1, z: 0, h: 0 };
  assert.equal(rideCamYaw(0, c, null, 0.1, false), 0);                   // 직전 자리 없음
  assert.equal(rideCamYaw(0, c, { x: 1, z: 0 }, 0.1, false), 0);         // 멈춤
  assert.equal(rideCamYaw(0, c, { x: 0, z: 0 }, 0.1, true), 0);          // 드래그 중
  const y = rideCamYaw(0, c, { x: 0, z: 0 }, 0.1, false);                // 초당 10m
  assert.ok(Math.abs(y) > 0 && Math.abs(y) < Math.PI);                    // 차 뒤(π) 쪽으로 조금
  assert.ok(Math.abs(rideCamYaw(Math.PI, c, { x: 0, z: 0 }, 0.1, false) - Math.PI) < 1e-9); // 이미 차 뒤
});

test('좌석별 자리: 1 조수석(오른쪽) · 2 뒤 왼쪽 · 3 뒤 오른쪽, 그린 탈것(1자리) · 모르는 번호는 조수석', () => {
  const c = { x: 10, z: 20, h: 0 }; // 앞 = +z, 오른쪽 = -x
  const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  const s1 = passengerSeat(c, 1), s2 = passengerSeat(c, 2), s3 = passengerSeat(c, 3);
  assert.ok(close(s1, [10 - 0.5 * CAR_SCALE, 20]));
  assert.ok(close(passengerSeat(c), s1), '기본값은 조수석 (예전 호출 그대로)');
  assert.ok(s2[0] > 10 && s2[1] < 20, '뒤 왼쪽');
  assert.ok(s3[0] < 10 && s3[1] < 20, '뒤 오른쪽');
  assert.ok(!close(s2, s3) && !close(s1, s3), '세 자리가 겹치지 않음');
  assert.ok(close(passengerSeat(c, 2, 1), s1), '그린 탈것은 1자리');
  assert.ok(close(passengerSeat(c, 7), s1) && close(passengerSeat(c, 0), s1));
  const turned = passengerSeat({ x: 0, z: 0, h: Math.PI / 2 }, 3); // 앞 = +x → 뒤 오른쪽은 -x · +z
  assert.ok(turned[0] < 0 && turned[1] > 0);
});

test('자리가 꽉 차면 full 문구 · ride 알림의 seats 로 내 좌석 (예전 서버는 1)', () => {
  assert.equal(deniedText('full'), '자리가 꽉 찼어요');
  assert.equal(seatOf({ seats: { me: 3 } }, 'me'), 3);
  assert.equal(seatOf({}, 'me'), 1);
  assert.equal(seatOf({ seats: { me: 'x' } }, 'me'), 1);
  assert.equal(seatOf({ seats: { me: 9 } }, 'me'), 1);

  const ride = new RideAlong({ net: { send: () => {} } });
  const nameOf = () => '철수';
  ride.receive({ t: 'ride', driver: 'd1', riders: ['a', 'me'], seats: { a: 1, me: 2 } }, 'me', nameOf);
  assert.equal(ride.seat, 2);
  assert.equal(ui.get().carRide.seat, 2);
  ride.receive({ t: 'ride', driver: 'd1', riders: ['me'] }, 'me', nameOf); // 예전 서버
  assert.equal(ride.seat, 1);
  ride.receive({ t: 'ride', driver: 'd1', riders: [] }, 'me', nameOf);
  assert.equal(ride.seat, 0);
  ride.receive({ t: 'ride.denied', reason: 'full' }, 'me', nameOf);
});

test('다른 주민 좌석: v1 state 의 st, 바이너리(st 없음)는 ride 알림 값 유지, 내리면 비움', () => {
  const r = { buf: [], sync: null };
  pushPose(r, { id: 'b', x: 0, y: 0, z: 0, yaw: 0, on: 'd1', st: 3 }, 1000);
  assert.equal(r.st, 3);
  r.st = 2; // ride 알림(others.seats)
  pushPose(r, { id: 'b', x: 0, y: 0, z: 0, yaw: 0, on: 'd1' }, 1100);
  assert.equal(r.st, 2);
  pushPose(r, { id: 'b', x: 0, y: 0, z: 0, yaw: 0, on: null }, 1200);
  assert.equal(r.st, 0);
});

// ---------- 14번 T3: 짧은 끊김 뒤 같은 차 · 같은 좌석 ----------
const riding = (sent) => {
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.receive({ t: 'ride', driver: 'd1', riders: ['x1', 'me'], seats: { x1: 1, me: 2 } }, 'me', () => '철수');
  return ride;
};
const nameOf = () => '철수';

test('끊김(reset lost) → welcome.ride 있음: 같은 차 · 같은 좌석으로 그대로 (내리지 않음)', () => {
  const sent = [];
  const ride = riding(sent);
  ride.suspend(1000);
  assert.ok(ride.riding && ride.waiting);
  assert.equal(ui.get().carRide.waiting, true);
  const got = ride.restore({ driver: 'd1', seat: 2, riders: ['x1', 'me'], seats: { x1: 1, me: 2 } }, 'me', nameOf);
  assert.equal(got, null); // 같은 차라 다시 탈 일 없음 (화면은 계속 좌석에)
  assert.equal(ride.driver, 'd1');
  assert.equal(ride.seat, 2);
  assert.equal(ride.waiting, false);
  assert.equal(ui.get().carRide.waiting, false);
  assert.deepEqual(sent, []);
});

test('끊김 → welcome.ride null: 그때 내림 (유예 지남 · 서버 바뀜 문구)', () => {
  const ride = riding([]);
  ride.suspend(1000);
  assert.equal(ride.restore(null, 'me', nameOf), 'off');
  assert.equal(ride.riding, false);
  assert.equal(ride.seat, 0);
  const moved = riding([]);
  moved.suspend(1000);
  assert.equal(moved.restore(null, 'me', nameOf, { moved: true }), 'off');
  // 옛 서버(welcome 에 ride 칸 없음)도 확인 대기 중이었으면 내림
  const old = riding([]);
  old.suspend(1000);
  assert.equal(old.restore(undefined, 'me', nameOf), 'off');
});

test('끊김 → 25초 안에 welcome 이 안 옴: 화면만 내림, 그 전엔 그대로', () => {
  const ride = riding([]);
  ride.suspend(1000);
  assert.equal(ride.tick(1000 + 20000), null);
  assert.ok(ride.riding);
  assert.equal(ride.tick(1000 + 25001), 'off');
  assert.equal(ride.riding, false);
  assert.equal(ride.waiting, false);
  assert.equal(ride.restore(null, 'me', nameOf), null); // 늦게 온 welcome 은 이미 내린 상태라 아무 일 없음
});

test('잠깐 끊김(reset 전)에 온 welcome: ride 칸이 서버 기준으로 맞춤 · 옛 서버(칸 없음)는 그대로', () => {
  const ride = riding([]);
  assert.equal(ride.restore(undefined, 'me', nameOf), null);
  assert.ok(ride.riding);
  assert.equal(ride.restore({ driver: 'd1', seat: 3, riders: ['me'], seats: { me: 3 } }, 'me', nameOf), null);
  assert.equal(ride.seat, 3);
  assert.equal(ride.restore(null, 'me', nameOf), 'off');
  // 걷던 화면에 서버가 "타 있음"이라고 하면 (회귀: 3초 넘게 끊긴 뒤 화면만 내렸던 좌석 불일치) 다시 태움
  const walker = new RideAlong({ net: { send() {} } });
  walker.suspend(0); // 동승 아님 → 대기 없이 정리
  assert.equal(walker.waiting, false);
  assert.equal(walker.restore({ driver: 'd1', seat: 1, riders: ['me'], seats: { me: 1 } }, 'me', nameOf), 'on');
  assert.equal(walker.driver, 'd1');
});

test('운전자 화면: 끊겼다 다시 붙으면 welcome.ride 의 동승자 목록 · 그 사이 내렸으면 서버에 ride.leave', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.setDriving(true);
  ride.receive({ t: 'ride', driver: 'me', riders: ['a', 'b'] }, 'me', nameOf);
  ride.suspend(0);
  assert.deepEqual(ride.riders, ['a', 'b']);
  ride.restore({ driver: 'me', seat: 0, riders: ['a'], seats: { a: 1 } }, 'me', nameOf);
  assert.deepEqual(ride.riders, ['a']);
  assert.deepEqual(sent, []);
  ride.driving = false; // 끊긴 동안 차에서 내림 (setDriving 은 오프라인이라 서버에 못 닿음)
  ride.suspend(0);
  ride.restore({ driver: 'me', seat: 0, riders: ['a'], seats: { a: 1 } }, 'me', nameOf);
  assert.deepEqual(sent, [{ t: 'ride.leave' }]);
  assert.deepEqual(ride.riders, []);
});

test('운전자 끊김 ride.hold: 멈춤 표시 → in:0 이면 풀림, 내 차 아닌 hold 는 무시, 내리면 사라짐', () => {
  const ride = riding([]);
  ride.receive({ t: 'ride.hold', driver: 'zz', until: 5, in: 10000 }, 'me', nameOf);
  assert.equal(ride.hold, null);
  ride.receive({ t: 'ride.hold', driver: 'd1', until: 5, in: 10000 }, 'me', nameOf);
  assert.ok(ride.hold);
  assert.equal(ui.get().carRide.hold, true);
  ride.receive({ t: 'ride.hold', driver: 'd1', until: 0, in: 0 }, 'me', nameOf);
  assert.equal(ride.hold, null);
  ride.receive({ t: 'ride.hold', driver: 'd1', until: 5, in: 10000 }, 'me', nameOf);
  assert.equal(ride.receive({ t: 'ride', driver: 'd1', riders: [] }, 'me', nameOf), 'off'); // 유예가 끝나 서버가 모두 내림
  assert.equal(ride.hold, null);
});

// ---------- 운전 바꾸기 (14번 T2) ----------
const names = (id) => ({ o: '철수', f: '영희', g: '민수' }[id] ?? '친구');

test('운전 바꾸기: 주인 차 동승자 R → swap.ask, 빌린 차 · 옛 서버(owner 없음)에서는 안 보냄, 거절 사유는 운전 바꾸기 말로', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.receive({ t: 'ride', driver: 'o', riders: ['f'], seats: { f: 1 }, owner: 'o' }, 'f', names);
  assert.ok(ride.canSwap);
  assert.equal(ui.get().carRide.canSwap, true);
  assert.equal(ride.swap(), 'ask');
  assert.deepEqual(sent, [{ t: 'swap.ask' }]);
  assert.equal(ride.swap(), null); // 기다리는 동안 또 안 보냄
  assert.equal(sent.length, 1);
  ride.receive({ t: 'ride.denied', reason: 'drawn' }, 'f', names);
  assert.equal(ride.swapping, false);
  assert.equal(deniedText('drawn', '철수', true), '그린 탈것은 운전을 넘길 수 없어요');
  assert.equal(deniedText('not-owner'), '주인이 운전하는 차에서만 운전을 바꿀 수 있어요');

  const old = new RideAlong({ net: { send: (m) => sent.push(m) } });
  old.receive({ t: 'ride', driver: 'o', riders: ['f'], seats: { f: 1 } }, 'f', names); // 옛 서버: owner 칸 없음 → 운전자 = 주인으로 봄
  assert.ok(old.canSwap);
  const lentCar = new RideAlong({ net: { send: (m) => sent.push(m) } });
  lentCar.receive({ t: 'ride', driver: 'f', riders: ['o', 'g'], seats: { o: 1, g: 2 }, owner: 'o' }, 'g', names); // 빌린 차의 동승자
  assert.ok(!lentCar.canSwap && !lentCar.canBack);
  const before = sent.length;
  assert.equal(lentCar.swap(), null);
  assert.equal(sent.length, before);
});

test('넘겨받는 사람: ride.car → 빌린 차 운전(car), 다음 내 차 알림은 조용히 · 모두 내려 주기 · ride.leave 안 보냄 → ride.own 으로 내 차', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.receive({ t: 'ride', driver: 'o', riders: ['f', 'g'], seats: { f: 1, g: 2 }, owner: 'o' }, 'f', names);
  ride.swap();
  sent.length = 0;
  assert.equal(ride.receive({ t: 'ride.car', v: { id: 'car1' }, x: 10, z: 5, h: 0, park: false }, 'f', names), 'car');
  assert.ok(!ride.riding);
  assert.deepEqual(ride.lent, { owner: 'o', name: '철수' });
  ride.setDriving(true); // engine enterCar
  ride.receive({ t: 'ride', driver: 'f', riders: ['o', 'g'], seats: { o: 1, g: 2 }, owner: 'o' }, 'f', names);
  ride.receive({ t: 'ride', driver: 'o', riders: [], seats: {}, owner: 'o' }, 'f', names);
  assert.deepEqual(ride.riders, ['o', 'g']);
  assert.equal(ui.get().carRide.lent, '철수');
  ride.leave(); // 빌린 차: 모두 내려 주기 없음
  ride.receive({ t: 'ride.req', req: 'q9', from: 'z', name: '누구', ttl: 15 }, 'f', names); // 빌린 차엔 새로 안 태움 → 바로 거절
  assert.deepEqual(sent, [{ t: 'ride.answer', req: 'q9', ok: false }]);
  ride.setDriving(false); // 차에서 내림 (engine leaveCar): ride.leave 는 안 보냄 — 서버가 내린 move 로 주인 차를 세움
  assert.equal(sent.length, 1);
  assert.equal(ride.receive({ t: 'ride.own', v: null, car: null }, 'f', names), 'own');
  assert.equal(ride.lent, null);
  assert.equal(ui.get().carRide, null);
});

test('주인: 수락하면 내 차 동승자가 됨(handed) → R 은 돌려받기(swap.back) → ride.car 로 이어서 운전, 동승자 알림은 조용히', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.setDriving(true);
  ride.receive({ t: 'ride', driver: 'o', riders: ['f'], seats: { f: 1 }, owner: 'o' }, 'o', names);
  ride.receive({ t: 'ride.req', req: 'q1', kind: 'swap', from: 'f', name: '영희', ttl: 15 }, 'o', names);
  assert.equal(ui.get().carRide.req.kind, 'swap');
  ride.answer(true);
  sent.length = 0;
  assert.equal(ride.receive({ t: 'ride', driver: 'f', riders: ['o'], seats: { o: 1 }, owner: 'o' }, 'o', names), 'handed');
  assert.ok(ride.riding && !ride.driving);
  ride.receive({ t: 'ride', driver: 'o', riders: [], seats: {}, owner: 'o' }, 'o', names);
  assert.deepEqual(sent, [], '내 차를 넘긴 뒤 옛 운전자 알림에 ride.leave 를 보내지 않음');
  assert.ok(ride.canBack && !ride.canSwap);
  assert.equal(ui.get().carRide.canBack, true);
  assert.equal(ride.swap(), 'back');
  assert.deepEqual(sent, [{ t: 'swap.back' }]);
  assert.equal(ride.receive({ t: 'ride.car', v: null, x: 1, z: 2, h: 0, park: false }, 'o', names), 'car');
  assert.equal(ride.lent, null, '내 차를 돌려받음 (빌린 차 아님)');
  ride.setDriving(true);
  ride.receive({ t: 'ride', driver: 'o', riders: ['f'], seats: { f: 1 }, owner: 'o' }, 'o', names);
  assert.deepEqual(ride.riders, ['f']);
  assert.equal(ride.receive({ t: 'ride', driver: 'f', riders: [], seats: {}, owner: 'f' }, 'o', names), null);
});

test('넘겨받아 운전하다 끊김 → welcome.ride=null 이면 빌린 차를 내려놓음(own) · 확인 대기 시간 초과도 own', () => {
  const sent = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) } });
  ride.receive({ t: 'ride', driver: 'o', riders: ['f'], seats: { f: 1 }, owner: 'o' }, 'f', names);
  ride.receive({ t: 'ride.car', v: null, x: 0, z: 0, h: 0, park: false }, 'f', names);
  ride.setDriving(true);
  ride.receive({ t: 'ride', driver: 'f', riders: ['o'], seats: { o: 1 }, owner: 'o' }, 'f', names);
  ride.suspend(0);
  assert.ok(ride.waiting);
  assert.equal(ride.restore(null, 'f', names), 'own');
  assert.equal(ride.lent, null);
  assert.deepEqual(sent, [], '서버는 이미 주인에게 돌려줌 → ride.leave 안 보냄');

  const late = new RideAlong({ net: { send: () => {} } });
  late.receive({ t: 'ride', driver: 'o', riders: ['f'], seats: { f: 1 }, owner: 'o' }, 'f', names);
  late.receive({ t: 'ride.car', v: null, x: 0, z: 0, h: 0, park: false }, 'f', names);
  late.setDriving(true);
  late.receive({ t: 'ride', driver: 'f', riders: ['o'], seats: { o: 1 }, owner: 'o' }, 'f', names);
  late.suspend(0);
  assert.equal(late.tick(30_000), 'own');
});

test('다른 동승자: 운전대가 바뀌어도 같은 좌석으로 그대로 (on 이지만 내리지 않음)', () => {
  const ride = new RideAlong({ net: { send: () => {} } });
  ride.receive({ t: 'ride', driver: 'o', riders: ['f', 'g'], seats: { f: 1, g: 2 }, owner: 'o' }, 'g', names);
  assert.equal(ride.receive({ t: 'ride', driver: 'f', riders: ['o', 'g'], seats: { o: 1, g: 2 }, owner: 'o' }, 'g', names), 'on');
  assert.equal(ride.receive({ t: 'ride', driver: 'o', riders: [], seats: {}, owner: 'o' }, 'g', names), null);
  assert.equal(ride.driver, 'f');
  assert.equal(ride.seat, 2);
});

test('친구가 아니어도 대화 중인 AI 주민이 나를 태우러 온 차(ride_agent_driver 진행 중)에는 타기 프롬프트', () => {
  const me = { x: 0, z: 0 };
  const ai = driving('ai-1', '세연', 2, 0);
  assert.equal(friendCarNear([ai], me, new Set()), null, '친구 아니고 동행도 없으면 프롬프트 없음');
  const talking = { publicId: 'ai-1', interaction: { mode: 'ride_agent_driver', state: 'ACTIVE' } };
  assert.equal(friendCarNear([ai], me, new Set(), conversationRideIds(talking))?.id, 'ai-1');
  assert.equal(conversationRideIds({ ...talking, interaction: { mode: 'follow', state: 'ACTIVE' } }), null, '따라오기 중에는 아님');
  assert.equal(conversationRideIds({ ...talking, interaction: { mode: 'ride_agent_driver', state: 'DONE' } }), null, '끝난 동승은 아님');
  assert.equal(friendCarNear([driving('other', '남', 1, 0)], me, new Set(), conversationRideIds(talking)), null, '다른 사람 차는 그대로 친구만');
});

test('시연: "같이 타자" 라고 한 동행 주민의 요청은 묻지 않고 태움 · 다른 사람 · 운전 바꾸기 요청은 예전처럼 카드', () => {
  const sent = [];
  let companionAsked = true;
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) }, autoAccept: (m) => companionAsked && m.from === 'agent1' });
  const nameOf = (id) => ({ agent1: '몽실', r1: '영희' }[id]);
  ride.setDriving(true);
  ride.receive({ t: 'ride.req', req: 'q1', from: 'agent1', name: '몽실', ttl: 15 }, 'me', nameOf);
  assert.deepEqual(sent.at(-1), { t: 'ride.answer', req: 'q1', ok: true });
  assert.equal(ride.req, null, 'no card for an auto-accepted request');
  ride.receive({ t: 'ride.req', req: 'q2', from: 'r1', name: '영희', ttl: 15 }, 'me', nameOf);
  assert.equal(ride.req?.req, 'q2', "someone else's request is still asked");
  ride.req = null;
  ride.receive({ t: 'ride.req', req: 'q3', from: 'agent1', name: '몽실', ttl: 15, kind: 'swap' }, 'me', nameOf);
  assert.equal(ride.req?.kind, 'swap', 'a swap request is never auto-accepted');
  ride.req = null; companionAsked = false;
  ride.receive({ t: 'ride.req', req: 'q4', from: 'agent1', name: '몽실', ttl: 15 }, 'me', nameOf);
  assert.equal(ride.req?.req, 'q4', 'without the ride request it is asked as before');
});

// 2026-11-20 시연 3차: 나현 · 현민 · 종빈이 차례로 묻는다 — 카드는 하나씩, 앞 카드에 답하면 다음 카드
test('ride request cards queue one after another and demo NPC answers go to their own callback', () => {
  const sent = [], demo = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) }, demoAnswer: (r, ok) => demo.push([r.code, ok]) });
  ride.setDriving(true);
  ride.receive({ t: 'ride.req', req: 'q1', kind: 'ride', from: 'nahyun', name: '나현', ttl: 15 }, 'me', id => id);
  ride.demoOffer({ code: 'hyunmin', id: 'npc-hyunmin', name: '현민', ttl: 15 }, 'me', id => id);
  ride.demoOffer({ code: 'jongbin', id: 'npc-jongbin', name: '종빈', ttl: 15 }, 'me', id => id);
  ride.demoOffer({ code: 'jongbin', id: 'npc-jongbin', name: '종빈', ttl: 15 }); // 같은 요청은 한 번만
  assert.equal(ride.req.name, '나현');
  assert.equal(ride.reqQueue.length, 2);
  ride.answer(true);
  assert.deepEqual(sent.at(-1), { t: 'ride.answer', req: 'q1', ok: true });
  assert.equal(ride.req.name, '현민');
  ride.answer(true);
  assert.deepEqual(demo, [['hyunmin', true]]);
  assert.equal(ride.req.name, '종빈');
  ride.answer(false);
  assert.deepEqual(demo, [['hyunmin', true], ['jongbin', false]]);
  assert.equal(ride.req, null);
});

test('an expired or withdrawn card shows the next one; getting out declines what is left', () => {
  const sent = [], demo = [];
  const ride = new RideAlong({ net: { send: (m) => sent.push(m) }, demoAnswer: (r, ok) => demo.push([r.code, ok]) });
  ride.setDriving(true);
  ride.demoOffer({ code: 'hyunmin', id: 'npc-hyunmin', name: '현민', ttl: 15 });
  ride.receive({ t: 'ride.req', req: 'q1', kind: 'ride', from: 'nahyun', name: '나현', ttl: 15 }, 'me', id => id);
  ride.tick(ride.req.until + 2000);
  assert.deepEqual(demo, [['hyunmin', false]], '시간이 지나면 거절로');
  assert.equal(ride.req.name, '나현');
  ride.receive({ t: 'ride.req.gone', req: 'q1' }, 'me', id => id);
  assert.equal(ride.req, null);
  ride.demoOffer({ code: 'jongbin', id: 'npc-jongbin', name: '종빈', ttl: 15 });
  ride.setDriving(false);
  assert.deepEqual(demo.at(-1), ['jongbin', false]);
  assert.equal(ride.req, null);
  assert.deepEqual(ride.reqQueue, []);
});
