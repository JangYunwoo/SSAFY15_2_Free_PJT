// 14번 T7: 지연 · 손실 · 역전 · 중복 주입 규칙(netem.mjs) · 중계(netem-proxy.mjs) · 동기화 지표(sync-metrics.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import {
  createFaultSchedule, deliveryOrder, mulberry32, parseBurst, parseDirection, planFrames, seedFor,
} from '../../tools/perf/netem.mjs';
import { acceptKey, encodeFrame, frameReader, startNetemProxy } from '../../tools/perf/netem-proxy.mjs';
import {
  RideView, WAITING, circleLags, countRubberBands, countTeleports, duplicateBoarding, judge, percentile, reconnectSummary,
  replayRider, replayTick, seatMismatches, speedCv, twoCars, zeroCars,
} from '../../tools/perf/sync-metrics.mjs';

const RULE = { delay: 80, jitter: 40, loss: 0.02, reorder: 0.05, dup: 0.02, burst: parseBurst('3000@20s') };
const times = Array.from({ length: 600 }, (_, i) => i * 100); // 60초 · 10Hz

// ---------- netem 규칙 ----------

test('같은 씨앗 → 같은 버림 · 역전 · 중복 · 지연', () => {
  const a = planFrames(RULE, 42, times), b = planFrames(RULE, 42, times);
  assert.deepEqual(a, b);
  assert.deepEqual(deliveryOrder(a), deliveryOrder(b));
});

test('다른 씨앗 → 다른 결정', () => {
  const pick = (p) => p.map((x) => `${x.drop}|${x.reorder}|${x.dupDelay != null}`).join();
  assert.notEqual(pick(planFrames(RULE, 1, times)), pick(planFrames(RULE, 2, times)));
});

test('프레임 i 의 결정은 앞 프레임 결과와 상관없음 (난수를 늘 같은 개수만 꺼냄)', () => {
  const full = planFrames(RULE, 7, times);
  const noBurst = planFrames({ ...RULE, burst: [] }, 7, times);
  // burst 밖 프레임은 burst 유무와 상관없이 같은 손실 · 역전 · 중복
  for (let i = 0; i < times.length; i++) {
    if (times[i] >= 20000 && times[i] < 23000) continue;
    assert.equal(full[i].drop, noBurst[i].drop, `frame ${i}`);
    assert.equal(full[i].reorder, noBurst[i].reorder);
    assert.equal(full[i].delay, noBurst[i].delay);
  }
});

test('burst-drop 3000@20s: 20 ~ 23초 프레임 전부 버림, 그 밖은 burst 아님', () => {
  const p = planFrames(RULE, 3, times);
  for (const f of p) {
    const inside = f.at >= 20000 && f.at < 23000;
    if (inside) assert.equal(f.drop, 'burst');
    else assert.notEqual(f.drop, 'burst');
  }
  assert.deepEqual(parseBurst('500@5s,3000@20000'), [{ durMs: 500, atMs: 5000 }, { durMs: 3000, atMs: 20000 }]);
  assert.deepEqual(parseBurst(undefined), []);
  assert.throws(() => parseBurst('3초'));
});

test('비율이 대략 맞고, 지연은 delay ± jitter 안', () => {
  const many = Array.from({ length: 20000 }, (_, i) => i);
  const p = planFrames({ ...RULE, burst: [] }, 11, many);
  const share = (f) => p.filter(f).length / p.length;
  assert.ok(Math.abs(share((x) => x.drop === 'loss') - 0.02) < 0.006);
  assert.ok(Math.abs(share((x) => x.reorder) - 0.05 * 0.98) < 0.01);
  assert.ok(Math.abs(share((x) => x.dupDelay != null) - 0.02 * 0.98) < 0.006);
  for (const x of p) assert.ok(x.delay >= 40 && x.delay <= 120);
});

test('keepFirst: 앞 프레임(hello · welcome)은 버리지 않음', () => {
  const s = createFaultSchedule({ ...RULE, loss: 1 }, 1, { keepFirst: 2 });
  assert.equal(s.next(0).drop, null);
  assert.equal(s.next(1).drop, null);
  assert.equal(s.next(2).drop, 'loss');
});

test('흔들림만으로는 순서가 안 바뀌고, 역전 표시된 프레임만 뒤로 · 중복은 두 번', () => {
  const jitterOnly = planFrames({ delay: 80, jitter: 40, loss: 0, reorder: 0, dup: 0, burst: [] }, 5, times);
  assert.deepEqual(deliveryOrder(jitterOnly), times.map((_, i) => i));
  const p = planFrames(RULE, 5, times);
  const order = deliveryOrder(p);
  const dups = p.filter((x) => x.sends.length === 2).length;
  const kept = p.filter((x) => x.sends.length > 0).length;
  assert.equal(order.length, kept + dups);
  // 역전 프레임이 있으면 그 번호 뒤에 더 큰 번호가 먼저 나온 곳이 있다
  const inversions = order.filter((v, i) => i > 0 && v < order[i - 1]).length;
  assert.ok(p.some((x) => x.reorder) && inversions > 0);
  // 역전 · 중복 아닌 프레임끼리는 순서 그대로
  const plain = order.filter((i) => !p[i].reorder);
  const firsts = plain.filter((v, k) => plain.indexOf(v) === k);
  assert.deepEqual(firsts, [...firsts].sort((x, y) => x - y));
});

test('방향별 옵션 · 씨앗 줄', () => {
  const args = { delay: '80', jitter: '40', loss: '0.02', 'down-loss': '0.1', 'up-delay': '10', 'burst-drop': '3000@20s' };
  assert.deepEqual(parseDirection(args, 'up'), { delay: 10, jitter: 40, loss: 0.02, reorder: 0, dup: 0, burst: [{ durMs: 3000, atMs: 20000 }] });
  assert.equal(parseDirection(args, 'down').loss, 0.1);
  assert.throws(() => parseDirection({ loss: '2' }, 'up'));
  assert.notEqual(seedFor(1, 0, 'up'), seedFor(1, 0, 'down'));
  assert.equal(seedFor(1, 0, 'up'), seedFor(1, 0, 'up'));
  const r = mulberry32(9);
  assert.ok(r() >= 0 && r() < 1);
});

// ---------- 중계 ----------

test('WebSocket 프레임: 마스크 풀기 · 조각 합치기 · 길이 126', () => {
  const got = [];
  const read = frameReader((op, p) => got.push([op, p.toString()]));
  const mask = (op, text, fin = true) => {
    const body = Buffer.from(text), key = Buffer.from([1, 2, 3, 4]);
    const head = body.length < 126 ? Buffer.from([(fin ? 0x80 : 0) | op, 0x80 | body.length]) : Buffer.from([(fin ? 0x80 : 0) | op, 0x80 | 126, body.length >> 8, body.length & 255]);
    return Buffer.concat([head, key, Buffer.from(body.map((b, i) => b ^ key[i & 3]))]);
  };
  const long = 'x'.repeat(300);
  const all = Buffer.concat([mask(1, 'hel', false), mask(9, 'p'), mask(0, 'lo'), mask(1, long)]);
  read(all.subarray(0, 5)); read(all.subarray(5));
  assert.deepEqual(got, [[9, 'p'], [1, 'hello'], [1, long]]);
  assert.equal(encodeFrame(2, Buffer.alloc(70000)).length, 70010);
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
});

/** 시험용 서버: 받은 걸 그대로 돌려줌 (중계의 서버 쪽 최소 구현을 그대로 씀) */
function echoServer() {
  const server = createServer();
  const sockets = new Set();
  server.stop = () => { for (const s of sockets) s.destroy(); server.close(); };
  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(req.headers['sec-websocket-key'])}\r\nX-Cookie: x\r\n\r\n`);
    socket.on('data', frameReader((op, p) => { if (op === 1 || op === 2) socket.write(encodeFrame(op, op === 1 ? `${req.headers.cookie ?? ''}|${p}` : p)); }));
    socket.on('error', () => {});
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

function client(port, n, { cookie = 'sid=1' } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/island`, { headers: { Cookie: cookie } });
    ws.binaryType = 'arraybuffer';
    const got = [];
    ws.onopen = () => { for (let i = 0; i < n; i++) ws.send(i % 5 === 4 ? new Uint8Array([i]) : String(i)); };
    ws.onmessage = (e) => got.push(typeof e.data === 'string' ? e.data : `bin:${new Uint8Array(e.data)[0]}`);
    ws.onerror = reject;
    setTimeout(() => { ws.close(); resolve(got); }, 600);
  });
}

test('중계: 규칙 없으면 글 · 바이너리 · 쿠키를 그대로 순서대로 / 손실 1이면 첫 프레임만', async () => {
  const echo = await echoServer();
  const target = `ws://127.0.0.1:${echo.address().port}`;
  const clean = await startNetemProxy({ target, up: parseDirection({}, 'up'), down: parseDirection({}, 'down') });
  const got = await client(clean.port, 10);
  assert.deepEqual(got, ['sid=1|0', 'sid=1|1', 'sid=1|2', 'sid=1|3', 'bin:4', 'sid=1|5', 'sid=1|6', 'sid=1|7', 'sid=1|8', 'bin:9']);
  assert.equal(clean.stats().connections[0].up.frames, 10);
  await clean.close();

  const lossy = await startNetemProxy({ target, up: parseDirection({ loss: '1' }, 'up'), down: parseDirection({}, 'down'), keepFirst: 1 });
  assert.deepEqual(await client(lossy.port, 10), ['sid=1|0']);
  assert.equal(lossy.stats().connections[0].up.loss, 9);
  await lossy.close();
  echo.stop();
});

// ---------- 지표 ----------

const line = (n, step, { dt = 1000 / 60, t0 = 0 } = {}) => Array.from({ length: n }, (_, i) => ({ t: t0 + i * dt, x: i * step, z: 0 }));

test('순간이동: 차 3m · 사람 1m 넘는 프레임 수, 정상 이동 구간은 뺌', () => {
  const f = line(3600, 0.4); // 60초, 24m/s
  assert.equal(countTeleports(f).count, 0);
  f[100].x += 5; // 앞으로 5m 튀었다 (다음 프레임에 돌아옴 → 2번)
  const r = countTeleports(f);
  assert.equal(r.count, 2);
  assert.ok(Math.abs(r.perMin - 2) < 0.01);
  assert.equal(countTeleports(f, { exclude: [[f[99].t, f[101].t]] }).count, 0);
  assert.equal(countTeleports(line(100, 1.2), { threshold: 1 }).count, 99);
});

test('고무줄: 진행 방향 반대로 0.3m 넘게 되돌아간 횟수', () => {
  const f = line(600, 0.4);
  assert.equal(countRubberBands(f).count, 0);
  // 200번째에서 세 프레임 동안 0.15m 씩 뒤로 (합 0.45m) → 1번
  const g = f.map((p, i) => ({ ...p, x: i < 200 ? p.x : i < 203 ? f[199].x - (i - 199) * 0.15 : f[199].x - 0.45 + (i - 202) * 0.4 }));
  assert.equal(countRubberBands(g).count, 1);
  // 0.2m 만 되돌아가면 안 셈
  const h = line(600, 0.4).map((p, i) => ({ ...p, x: i < 200 ? p.x : i === 200 ? 199 * 0.4 - 0.2 : 199 * 0.4 - 0.2 + (i - 200) * 0.4 }));
  assert.equal(countRubberBands(h).count, 0);
});

test('속도 CV: 고르면 0, 0.2 · 0.6 번갈아가면 0.5', () => {
  assert.ok(speedCv(line(100, 0.4)) < 1e-9);
  let x = 0;
  const f = Array.from({ length: 101 }, (_, i) => { const p = { t: i, x, z: 0 }; x += i % 2 ? 0.2 : 0.6; return p; });
  assert.ok(Math.abs(speedCv(f) - 0.5) < 1e-9);
  assert.equal(speedCv(line(2, 1)), null);
  assert.equal(speedCv([{ t: 0, x: 0, z: 0 }, { t: 1, x: 0.4, z: 0 }, { t: 2, x: 50, z: 0 }, { t: 3, x: 50.4, z: 0 }, { t: 4, x: 50.8, z: 0 }], { teleport: 3 }) < 1e-9, true);
});

test('원 궤적 지연: 보이는 자리를 보낸 시각으로 되짚음 (한 바퀴 넘어도)', () => {
  const cx = 30, cz = 30, R = 40, w = 25 / 40 / 1000, t0 = 1000;
  const shown = (t, lag) => { const th = (t - lag - t0) * w; return { t, x: cx + R * Math.cos(th), z: cz + R * Math.sin(th) }; };
  const frames = [2000, 9000, 15000, 31000].map((t) => shown(t, 150));
  for (const l of circleLags(frames, { cx, cz, w, t0 })) assert.ok(Math.abs(l - 150) < 1e-6);
  assert.equal(percentile([5, 1, 3, 2, 4], 0.5), 3);
  assert.equal(percentile([], 0.95), null);
});

test('좌석 불일치: 1초 넘게 다를 때만 1번', () => {
  const server = [{ t: 0, v: null }, { t: 1000, v: 'A' }, { t: 30000, v: null }];
  assert.equal(seatMismatches(server, [{ t: 0, v: null }, { t: 1200, v: 'A' }, { t: 30100, v: null }]).count, 0);
  // 화면이 5초째 reset 으로 내렸는데 서버는 계속 태움 → 25초 불일치 1번
  const r = seatMismatches(server, [{ t: 0, v: null }, { t: 1100, v: 'A' }, { t: 5000, v: null }]);
  assert.equal(r.count, 1);
  assert.equal(r.longestMs, 25000);
  // 끝까지 다르면 to 에서 닫음
  assert.equal(seatMismatches([{ t: 0, v: 'A' }], [{ t: 0, v: null }], { to: 2000 }).count, 1);
  assert.equal(seatMismatches([{ t: 0, v: 'A' }], [{ t: 0, v: null }], { to: 900 }).count, 0);
});

test('RideView: 탐 · 내림 · reset(lost) → welcome.ride 는 frontend rideAlong 과 같게 (14번 T3)', () => {
  const v = new RideView('B');
  v.receive({ t: 'ride', driver: 'A', riders: ['B', 'C'] }, 10);
  assert.equal(v.driver, 'A');
  v.receive({ t: 'ride', driver: 'X', riders: [] }, 20); // 다른 차 소식은 상관없음
  assert.equal(v.driver, 'A');
  v.lost(30); // 끊김이 3초 넘음: 확인 대기 (내리지 않음)
  assert.equal(v.driver, 'A');
  v.welcome({ ride: { driver: 'A', riders: ['B'] } }, 35); // 같은 차 → 그대로
  assert.equal(v.driver, 'A');
  v.lost(36);
  v.welcome({ ride: null }, 38); // 서버에 동승 없음 → 그때 내림
  assert.equal(v.driver, null);
  v.receive({ t: 'ride', driver: 'A', riders: ['B'] }, 40);
  v.lost(41);
  v.welcome({}, 45); // 옛 서버(ride 칸 없음)도 대기 중이었으면 내림
  v.receive({ t: 'ride', driver: 'A', riders: ['B'] }, 46);
  v.lost(47);
  v.welcome({ ride: { driver: 'A', riders: ['B'] } }, 47 + 25001); // 확인 대기가 먼저 끝남 → 그 시각에 내림
  v.receive({ t: 'ride', driver: 'A', riders: ['B'] }, 30000);
  v.receive({ t: 'ride', driver: 'A', riders: [] }, 30010);
  const W = WAITING;
  assert.deepEqual(v.line.slice(1), [{ t: 10, v: 'A' }, { t: 30, v: W }, { t: 35, v: 'A' }, { t: 36, v: W }, { t: 38, v: null },
    { t: 40, v: 'A' }, { t: 41, v: W }, { t: 45, v: null }, { t: 46, v: 'A' }, { t: 47, v: W }, { t: 25047, v: null },
    { t: 30000, v: 'A' }, { t: 30010, v: null }]);
  // 확인 대기 구간은 불일치로 안 셈 (화면은 "연결을 다시 잇는 중" — 동승을 주장하지 않음), 대기 뒤 다르면 셈
  assert.equal(seatMismatches([{ t: 0, v: 'A' }, { t: 100, v: null }], [{ t: 0, v: 'A' }, { t: 50, v: W }, { t: 5000, v: null }], { to: 6000 }).count, 0);
  assert.equal(seatMismatches([{ t: 0, v: 'A' }, { t: 100, v: null }], [{ t: 0, v: 'A' }, { t: 50, v: W }, { t: 5000, v: 'A' }], { to: 8000 }).count, 1);
  const all = new RideView(null);
  all.receive({ t: 'ride', driver: 'A', riders: ['B'] }, 1);
  all.receive({ t: 'ride', driver: 'D', riders: ['E'] }, 2);
  assert.deepEqual(all.cars(), [{ driver: 'A', riders: ['B'] }, { driver: 'D', riders: ['E'] }]);
});

test('중복 탑승: 두 차 · 같은 차 두 번 · 자기 차 · 좌석 번호 중복', () => {
  const ok = { t: 1, cars: [{ driver: 'A', riders: ['B', 'C'], seats: { B: 1, C: 2 } }, { driver: 'D', riders: ['E'] }] };
  assert.equal(duplicateBoarding([ok]).count, 0);
  const bad = [
    { t: 2000, cars: [{ driver: 'A', riders: ['B'] }, { driver: 'D', riders: ['B'] }] },
    { t: 3000, cars: [{ driver: 'A', riders: ['B', 'B'] }] },
    { t: 4000, cars: [{ driver: 'A', riders: ['A'] }] },
    { t: 5000, cars: [{ driver: 'A', riders: ['B', 'C'], seats: { B: 1, C: 1 } }] },
  ];
  const r = duplicateBoarding([ok, ...bad]);
  assert.equal(r.count, 4);
  assert.deepEqual(r.examples.map((e) => e.issues[0]), ['two-cars:B', 'same-car:B', 'self:A', 'seat:A#1']);
});

test('중복 탑승: 운전 바꾸기 묶음(announce 새 운전자 → 옛 운전자) 사이 스냅숏은 안 셈, 묶음 뒤까지 남으면 셈 (14번 T7 재측정)', () => {
  const v = new RideView(null);
  const snaps = [];
  const recv = (m, t) => { v.receive(m, t); snaps.push({ t, cars: v.cars() }); };
  recv({ t: 'ride', driver: 'O', riders: ['F', 'X'] }, 0);       // 주인 O 운전, F · X 동승
  recv({ t: 'ride', driver: 'F', riders: ['O', 'X'] }, 10_000);  // swap: 새 운전자 F 먼저
  recv({ t: 'ride', driver: 'O', riders: [] }, 10_002);          // 같은 잠금의 옛 운전자 (2ms 뒤)
  assert.equal(duplicateBoarding(snaps).count, 0);
  assert.equal(duplicateBoarding(snaps, { batchMs: 0 }).count, 1, '묶음을 안 보면 예전처럼 two-cars:X');
  const stuck = snaps.slice(0, 2); // 옛 운전자 알림이 끝내 안 옴 → 남은 문제는 셈
  assert.equal(duplicateBoarding(stuck).count, 1);
  assert.deepEqual(duplicateBoarding(stuck).examples[0].issues, ['two-cars:X']);
});

test('차 두 대: 한 차(주인 기준)를 2명 이상 운전 중인 프레임', () => {
  const snaps = [
    { t: 1, residents: [{ id: 'A', driving: true }, { id: 'B', driving: false, carOwner: 'A' }] },
    { t: 2, residents: [{ id: 'A', driving: true }, { id: 'B', driving: true, carOwner: 'A' }] }, // 동승자가 car.d=true
    { t: 3, residents: [{ id: 'A', driving: true }, { id: 'B', driving: true }] }, // 각자 자기 차
  ];
  assert.equal(twoCars(snaps).count, 1);
});

test('재접속: ≤20초는 같은 번호 · 서버 · 화면 모두 같은 차, 20초 넘으면 둘 다 정리', () => {
  const s = reconnectSummary([
    { cutMs: 5000, sameId: true, serverRiding: true, clientRiding: true },
    { cutMs: 15000, sameId: true, serverRiding: true, clientRiding: false }, // 지금 코드: 화면만 내림
    { cutMs: 25000, sameId: true, serverRiding: false, clientRiding: false },
    { cutMs: 25000, sameId: true, serverRiding: true, clientRiding: false },
  ]);
  assert.deepEqual(s.rows.map((r) => r.ok), [true, false, true, false]);
  assert.equal(s.rate, 0.5);
  assert.equal(reconnectSummary([]).rate, null);
});

test('보간 다시 돌리기: 고른 10Hz 기록 → 60fps 프레임이 순간이동 · 고무줄 없이 고르게', () => {
  const R = 40, w = 25 / 40 / 1000;
  const pose = (t) => { const th = t * w; return { x: R * Math.cos(th), z: R * Math.sin(th), h: th + Math.PI / 2 }; };
  const rc = [], st = [];
  for (let t = 0; t <= 10000; t += 100) {
    const c = pose(t);
    rc.push({ at: t + 40, m: { ts: t & 0xffff, x: c.x, z: c.z, h: c.h } });
    st.push({ at: t + 90, p: { x: c.x, y: 0, z: c.z, yaw: c.h, ts: t & 0xffff, car: { x: c.x, z: c.z, h: c.h, d: true } } });
  }
  const rider = replayRider(rc, st, { from: 1000, to: 9000 });
  assert.ok(rider.length > 450 && rider.every((f) => f.src === 'fast'));
  assert.equal(countTeleports(rider).count, 0);
  assert.equal(countRubberBands(rider).count, 0);
  assert.ok(speedCv(rider) < 0.05);
  const lags = circleLags(rider, { cx: 0, cz: 0, w, t0: 0 });
  assert.ok(percentile(lags, 0.95) < 200, `p95 ${percentile(lags, 0.95)}`);
  // 빠른 길이 끊기면 (rc 없음) tick 의 차로
  const tickOnly = replayRider([], st, { from: 1000, to: 9000 });
  assert.ok(tickOnly.length > 450 && tickOnly.every((f) => f.src === 'tick'));
  const watcher = replayTick(st, { from: 1000, to: 9000 });
  assert.equal(countTeleports(watcher).count, 0);
  assert.ok(percentile(circleLags(watcher, { cx: 0, cz: 0, w, t0: 0 }), 0.5) > 200); // DELAY 250ms 가 보임
});

test('판정: T7 표 기준 · 기준 CV ×1.5 · 안 돌린 시나리오 줄은 없음', () => {
  const good = {
    rider: { teleports: 0, rubberPerMin: 1, lagP95: 150, cv: 0.06 },
    watcher: { teleportsPerMin: 1, rubberPerMin: 2, cv: 0.1 },
    seatMismatch: 0, duplicate: 0, twoCars: 0, reconnect: { ok: 3, total: 3 },
  };
  assert.equal(judge(good, { baselineCv: 0.05 }).pass, true);
  assert.equal(judge({ ...good, rider: { ...good.rider, cv: 0.08 } }, { baselineCv: 0.05 }).pass, false);
  assert.equal(judge({ ...good, rider: { ...good.rider, cv: 0.08 } }).pass, true); // 기준값 없으면 기록만
  assert.equal(judge({ ...good, seatMismatch: 2 }).pass, false);
  assert.equal(judge({ ...good, reconnect: { ok: 1, total: 3 } }).pass, false);
  assert.equal(judge({ ...good, rider: { ...good.rider, lagP95: 200 } }).pass, false);
  assert.deepEqual(judge({ seatMismatch: 0 }).rows.map((r) => r.name), ['좌석 불일치']);
});

test('운전 바꾸기 (14번 T2): 차 0대 = 그 주인 차를 아무도 안 모는 프레임 · 넘겨받은 사람도 주인 차로 셈 · judge 줄', () => {
  const snaps = [
    { t: 1, residents: [{ id: 'a', driving: true, carOwner: 'a' }, { id: 'b', driving: false, carOwner: 'a' }] },
    { t: 2, residents: [{ id: 'a', driving: false, carOwner: 'b' }, { id: 'b', driving: true, carOwner: 'a' }] }, // b 가 a 차를 몬다
    { t: 3, residents: [{ id: 'a', driving: false, carOwner: 'b' }, { id: 'b', driving: false, carOwner: 'b' }] }, // 아무도 안 몬다
    { t: 4, residents: [{ id: 'a', driving: true, carOwner: 'a' }, { id: 'b', driving: true, carOwner: 'a' }] }, // 둘이 같은 차
  ];
  assert.equal(zeroCars(snaps, 'a').count, 1);
  assert.equal(twoCars(snaps).count, 1);
  const ok = judge({ swap: { handoffs: 6, ok: 6, zeroCars: 0 } });
  assert.ok(ok.pass);
  assert.deepEqual(ok.rows.map((r) => r.name), ['운전 바꾸기 성공', '차 0대 (운전 바꾸기 중)']);
  assert.equal(judge({ swap: { handoffs: 6, ok: 5, zeroCars: 0 } }).pass, false);
  assert.equal(judge({ swap: { handoffs: 6, ok: 6, zeroCars: 2 } }).pass, false);
  assert.equal(judge({ swap: { skipped: true } }).rows.length, 0);
});
