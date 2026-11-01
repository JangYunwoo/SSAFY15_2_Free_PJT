import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE, PARKING, SPEED_LIMIT_KMH } from '../src/game/licenseYard.js';
import {
  createLicenseTest, stepLicenseTest, licenseTestHud, courseProgress, parkedIn, bayAt, bayRect,
  STOP_LINES, LANDMARKS, START_POSE, MISSIONS, RULES, RETRY_POSES, EXAMINER_LINES, licenseStars,
} from '../src/game/licenseTest.js';

// 진행도 a → b 구간 점들 (출발 → 종료, 종료 직전까지는 courseProgress 가 계속 늘어남)
const segment = (a, b) => {
  const pts = [];
  for (let i = 0; i < COURSE.length * 2; i++) {
    const [x, z] = COURSE[i % COURSE.length];
    const p = courseProgress(x, z);
    if (p >= a && p <= b && !pts.some((q) => Math.abs(q[2] - p) < 1e-6)) pts.push([x, z, p]);
  }
  return pts.sort((m, n) => m[2] - n[2]);
};

const car = (x, z, heading, speed = 2, driving = true) => ({ x, z, heading, speed, driving });
// 점을 따라 speed(차 속도 단위)로 달림 (0.75 칸/초 × speed)
function drive(s, a, b, speed = 2) {
  const pts = segment(a, b);
  for (let i = 1; i < pts.length && s.status === 'running'; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], d = Math.hypot(bx - ax, bz - az);
    stepLicenseTest(s, car(bx, bz, Math.atan2(bx - ax, bz - az), speed), d / (0.75 * speed));
  }
  return s;
}
function hold(s, x, z, heading, secs) {
  for (let t = 0; t < secs && s.status === 'running'; t += 0.1) stepLicenseTest(s, car(x, z, heading, 0), 0.1);
  return s;
}
const stopAt = (s, line, before = 0.6) => {
  const [x, z] = segment(line.p - before - 0.3, line.p - before).at(-1);
  drive(s, 0, line.p - before);
  return hold(s, x, z, Math.PI, 1);
};
function parkInto(s, bay) {
  const zc = PARKING.zs[bay], r = bayRect(bay);
  drive(s, STOP_LINES.light.p, courseProgress(44, zc), 1.5);
  // 길에서 서쪽으로 칸 안까지 들어가 멈춤
  for (let x = 44; x >= (r.x0 + r.x1) / 2; x -= 0.2) stepLicenseTest(s, car(x, zc, -Math.PI / 2, 1), 0.25);
  hold(s, (r.x0 + r.x1) / 2, zc, -Math.PI / 2, 1.5);
  // 후진해서 길로
  for (let x = (r.x0 + r.x1) / 2; x <= 44; x += 0.2) stepLicenseTest(s, car(x, zc, -Math.PI / 2, -1), 0.25);
  return s;
}

test('면허 시험 코스 지점: 출발 → 경사로 → 신호 → 주차 → S자 → 속도 제한 → 종료 순서', () => {
  const order = [STOP_LINES.slope.p, STOP_LINES.light.p, courseProgress(44, PARKING.zs[0]), LANDMARKS.parkEnd, LANDMARKS.curveEnd, LANDMARKS.speedFrom, LANDMARKS.speedTo, LANDMARKS.finish];
  for (let i = 1; i < order.length; i++) assert.ok(order[i] > order[i - 1], `${i}: ${order[i - 1]} < ${order[i]}`);
  assert.ok(Math.abs(courseProgress(START_POSE.x, START_POSE.z)) < 1.2, '출발 자리는 출발선 바로 앞');
  assert.ok(LANDMARKS.finish > 70 && LANDMARKS.finish < 87, '종료선까지 한 바퀴 거의 다');
});

test('규칙대로 달리면 합격: 경사로 · 신호에서 멈추고 지정 칸에 주차 · 제한 속도 지킴', () => {
  const s = createLicenseTest({ bay: 1 });
  stopAt(s, STOP_LINES.slope);
  assert.equal(MISSIONS[s.mission].id, 'light', s.reason);
  stopAt(s, STOP_LINES.light, 1);
  assert.equal(s.light, 'red', '멈춘 직후는 아직 빨간불');
  const [lx, lz] = segment(STOP_LINES.light.p - 1.3, STOP_LINES.light.p - 1).at(-1);
  hold(s, lx, lz, Math.PI, RULES.greenAfter);
  assert.equal(s.light, 'green');
  parkInto(s, 1);
  assert.equal(MISSIONS[s.mission].id, 'curve', s.reason);
  drive(s, courseProgress(44, PARKING.zs[1]), LANDMARKS.speedFrom - 1, 4);
  assert.equal(MISSIONS[s.mission].id, 'speed', s.reason);
  drive(s, LANDMARKS.speedFrom - 1, LANDMARKS.finish + 0.5, (SPEED_LIMIT_KMH - 4) / 9);
  assert.equal(s.status, 'passed', s.reason);
  assert.ok(licenseTestHud(s).missions.every((m) => m.state === 'done'));
  assert.equal(s.stars, 3, '한 번에 · 이탈 없이 · 2분 안 = 별 3개');
  assert.equal(licenseTestHud(s).examiner, EXAMINER_LINES.passed);
  assert.equal(licenseStars({ retries: 1, offTotal: 2, t: 130 }), 1);
  assert.equal(licenseStars({ retries: 1, offTotal: 0, t: 60 }), 2);
});

// Value: protects=1101 #12 a missed hill stop restarts that section (twice) before failing; fails_when=the first slip fails the whole test or retries never run out; why_new=hill stop was too hard; seam=pure state; no_claim=car teleport
test('경사로 정지선을 놓치면 그 구간부터 다시 (두 번까지) · 세 번째는 불합격', () => {
  const s = createLicenseTest();
  for (let i = 1; i <= RULES.maxRetries; i++) {
    drive(s, 0, STOP_LINES.slope.p + 2.5, 3);
    assert.equal(s.status, 'running');
    assert.equal(s.retries, i);
    assert.deepEqual(s.retry.pose, RETRY_POSES.slope);
    assert.match(licenseTestHud(s).big, /한 번 더! 경사로/);
    assert.equal(licenseTestHud(s).examiner, EXAMINER_LINES.retry);
    s.retry = null; // 화면이 차를 출발 자리로 옮김
  }
  drive(s, 0, STOP_LINES.slope.p + 2.5, 3);
  assert.equal(s.status, 'failed');
  assert.match(s.reason, /경사로/);
});

test('경사로 정지는 정지선 조금 앞 · 조금 지나서 멈춰도 인정 (넓힌 판정)', () => {
  for (const at of [-RULES.slopeZone + 0.2, RULES.slopeOver - 0.1]) {
    const s = createLicenseTest();
    stopAt(s, { ...STOP_LINES.slope, p: STOP_LINES.slope.p + at }, 0);
    assert.equal(s.mission, 1, `stop at ${at}`);
    assert.equal(licenseTestHud(s).examiner, EXAMINER_LINES.slope);
  }
});

test('빨간불에 정지선을 넘으면 신호 위반 · 멈췄다가 초록불 전에 출발해도 위반', () => {
  const run = createLicenseTest();
  run.retries = RULES.maxRetries; // 다시 하기 기회를 다 쓴 판
  stopAt(run, STOP_LINES.slope);
  drive(run, STOP_LINES.slope.p, STOP_LINES.light.p + 1.5, 3);
  assert.equal(run.status, 'failed'); assert.match(run.reason, /신호 위반/);

  const again = createLicenseTest(); // 기회가 남았으면 경사로 정지선 뒤부터 신호만 다시
  stopAt(again, STOP_LINES.slope);
  drive(again, STOP_LINES.slope.p, STOP_LINES.light.p + 1.5, 3);
  assert.equal(again.status, 'running'); assert.equal(again.mission, 1);
  assert.deepEqual(again.retry.pose, RETRY_POSES.light);

  const early = createLicenseTest();
  early.retries = RULES.maxRetries;
  stopAt(early, STOP_LINES.slope);
  stopAt(early, STOP_LINES.light, 1);
  assert.equal(early.light, 'red');
  drive(early, STOP_LINES.light.p - 1, STOP_LINES.light.p + 1.5, 3);
  assert.equal(early.status, 'failed'); assert.match(early.reason, /신호 위반/);
});

test('정지 판정: 정지선 한참 앞에서 멈추면 인정 안 함 · 잠깐 서면 인정 안 함', () => {
  const far = createLicenseTest();
  const [x, z] = segment(0, STOP_LINES.slope.p - 3).at(-1);
  drive(far, 0, STOP_LINES.slope.p - 3);
  hold(far, x, z, Math.PI, 2);
  assert.equal(far.mission, 0, '정지선 앞 2.6칸 밖은 정지 구역 아님');
  const brief = createLicenseTest();
  const [bx, bz] = segment(0, STOP_LINES.slope.p - 0.5).at(-1);
  drive(brief, 0, STOP_LINES.slope.p - 0.5);
  hold(brief, bx, bz, Math.PI, RULES.stopHold - 0.3);
  assert.equal(brief.mission, 0);
});

test('주차 칸 판정: 칸 선 안에 쏙 들어가야 · 반쯤 걸치면 아님', () => {
  const r = bayRect(0), cx = (r.x0 + r.x1) / 2;
  assert.ok(parkedIn(0, cx, PARKING.zs[0], -Math.PI / 2));
  assert.ok(parkedIn(0, cx, PARKING.zs[0], Math.PI / 2), '뒤로 넣어도 됨');
  assert.ok(!parkedIn(0, 43.4, PARKING.zs[0], -Math.PI / 2), '길로 반쯤 나옴');
  assert.ok(!parkedIn(0, cx, PARKING.zs[0] + 0.6, -Math.PI / 2), '옆 선을 밟음');
  assert.ok(!parkedIn(0, cx, PARKING.zs[0], -Math.PI / 2 + 0.9), '비스듬히 걸침');
  assert.equal(bayAt(cx, PARKING.zs[2], -Math.PI / 2), 2);
  assert.equal(bayAt(44, -105, 0), -1);
});

test('다른 칸에 세우면 안내만 · 지정 칸에 안 넣고 지나가면 불합격', () => {
  const s = createLicenseTest({ bay: 2 });
  stopAt(s, STOP_LINES.slope);
  stopAt(s, STOP_LINES.light, 1);
  const [lx, lz] = segment(STOP_LINES.light.p - 1.3, STOP_LINES.light.p - 1).at(-1);
  hold(s, lx, lz, Math.PI, RULES.greenAfter);
  parkInto(s, 0);
  assert.equal(MISSIONS[s.mission].id, 'park', '틀린 칸은 통과 아님');
  assert.equal(s.status, 'running');
  drive(s, courseProgress(44, PARKING.zs[0]), LANDMARKS.parkEnd + 3, 3);
  assert.equal(s.status, 'failed');
  assert.match(s.reason, /3번 주차 칸/);
});

test('속도 제한 구간에서 과속하면 불합격', () => {
  const s = createLicenseTest();
  Object.assign(s, { mission: MISSIONS.findIndex((m) => m.id === 'speed'), maxP: LANDMARKS.speedFrom - 2 });
  drive(s, LANDMARKS.speedFrom - 2, LANDMARKS.speedTo, (SPEED_LIMIT_KMH + 10) / 9);
  assert.equal(s.status, 'failed');
  assert.match(s.reason, /속도 제한/);
});

test('코스 이탈 누적 · 차에서 내림 · 역주행 · 시간 초과는 불합격 · 다시 하면 처음부터', () => {
  const off = createLicenseTest();
  for (let t = 0; t < RULES.offCourseMax + 0.5 && off.status === 'running'; t += 0.1) stepLicenseTest(off, car(50.5, -99, Math.PI, 1), 0.1);
  assert.equal(off.status, 'failed'); assert.match(off.reason, /벗어났/);
  assert.equal(licenseTestHud(off).missions[0].state, 'fail');

  const out = stepLicenseTest(createLicenseTest(), car(START_POSE.x, START_POSE.z, Math.PI, 0, false), 0.1);
  assert.match(out.reason, /차에서 내려/);

  const back = createLicenseTest();
  drive(back, 0, STOP_LINES.slope.p - 0.4);
  hold(back, ...segment(0, STOP_LINES.slope.p - 0.4).at(-1).slice(0, 2), Math.PI, 1);
  drive(back, STOP_LINES.slope.p, 9, 3);
  const [bx, bz] = segment(0, 2).at(-1);
  stepLicenseTest(back, car(bx, bz, 0, -2), 0.1);
  assert.match(back.reason ?? '', /거꾸로/);

  const slow = createLicenseTest();
  hold(slow, START_POSE.x, START_POSE.z, Math.PI, RULES.timeLimit + 1);
  assert.match(slow.reason, /제한 시간/);

  const retry = createLicenseTest({ bay: 0 });
  assert.deepEqual([retry.status, retry.mission, retry.off, retry.light], ['running', 0, 0, 'red']);
});

test('HUD: 지금 임무 · 큰 안내 (출발 · 멈추세요 · 주차 칸 번호)', () => {
  const s = createLicenseTest({ bay: 0 });
  stepLicenseTest(s, car(START_POSE.x, START_POSE.z, Math.PI, 0), 0.1);
  let hud = licenseTestHud(s, car(START_POSE.x, START_POSE.z, Math.PI, 0));
  assert.equal(hud.big, '출발! 🚦');
  assert.equal(hud.missions[0].state, 'now');
  const [x, z] = segment(0, STOP_LINES.slope.p - 1).at(-1);
  drive(s, 0, STOP_LINES.slope.p - 1);
  hud = licenseTestHud(s, car(x, z, Math.PI, 2));
  assert.equal(hud.tone, 'stop'); assert.match(hud.big, /멈추세요/);
  Object.assign(s, { mission: 2 });
  assert.match(licenseTestHud(s, car(44, -110, Math.PI, 2)).prompt, /1번 칸/);
});
