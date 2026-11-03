// 1102 운전면허 시험 무작위 사건 (횡단보도 양보 · 돌발 정지 · 갈림길 방향) · 점수 · 감독관 한마디
import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE, SPEED_LIMIT_KMH } from '../src/game/licenseYard.js';
import {
  createLicenseTest, stepLicenseTest, licenseTestHud, courseProgress, planLicenseEvents, coursePoint, lateralOffset, licenseScorecard, examinerLine,
  STOP_LINES, LANDMARKS, MISSIONS, RULES, EXAMINER_LINES, EVENT_SPOTS, PASS_SCORE, DEDUCT,
} from '../src/game/licenseTest.js';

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
const idx = (id) => MISSIONS.findIndex((m) => m.id === id);
// 사건 하나만 둔 판을 그 사건 조금 앞 구간부터
function eventRun(event, mission, from) {
  const s = createLicenseTest({ events: [{ state: 'todo', ...event }] });
  Object.assign(s, { mission: idx(mission), maxP: from, p: from });
  return s;
}
// 코스 가운데 선에서 off(p)(운전자 왼쪽 +) 만큼 옆으로 달림 · until 이 참이 되면 멈춤
function driveSide(s, a, b, speed, off = () => 0, until = () => false) {
  const pts = segment(a, b);
  for (let i = 1; i < pts.length && s.status === 'running' && !until(s); i++) {
    const [ax, az] = pts[i - 1], [bx, bz, p] = pts[i], c = coursePoint(p), o = off(p);
    stepLicenseTest(s, car(bx + c.dz * o, bz - c.dx * o, Math.atan2(bx - ax, bz - az), speed), Math.hypot(bx - ax, bz - az) / (0.75 * speed));
  }
  return s;
}
const holdAt = (s, secs, speed = 0) => {
  const c = coursePoint(s.p);
  for (let t = 0; t < secs && s.status === 'running'; t += 0.1) stepLicenseTest(s, car(c.x, c.z, Math.PI, speed), 0.1);
  return s;
};

// Value: protects=1102 each run picks 2-3 of the new events with seeded spots/direction while core sections stay; fails_when=the same seed gives a different run, a run gets 0-1 or 4 events, events overlap, or some variant never appears; why_new=test felt monotonous; seam=pure planner; no_claim=3D props
test('무작위 사건: 같은 seed 는 같은 판 · 판마다 2~3개 · 자리 · 방향이 고루 나오고 서로 겹치지 않음', () => {
  assert.deepEqual(planLicenseEvents(42), planLicenseEvents(42));
  assert.deepEqual(createLicenseTest({ seed: 42 }).events, planLicenseEvents(42));
  const seen = new Set(), sigs = new Set();
  for (let seed = 1; seed <= 300; seed++) {
    const ev = planLicenseEvents(seed), ids = ev.map((e) => e.id);
    assert.ok(ev.length >= 2 && ev.length <= 3, `seed ${seed}: ${ids}`);
    assert.equal(new Set(ids).size, ids.length);
    for (let i = 1; i < ev.length; i++) assert.ok(ev[i].p - ev[i - 1].p > 2, `seed ${seed}: 사건끼리 2칸 넘게 떨어짐`);
    const cw = ev.find((e) => e.id === 'crosswalk'), hz = ev.find((e) => e.id === 'hazard'), turn = ev.find((e) => e.id === 'turn');
    if (hz) {
      const [lo, hi] = EVENT_SPOTS.hazard[hz.spot];
      assert.ok(hz.p >= lo && hz.p <= hi);
      assert.notEqual(hz.spot, cw?.spot);
      if (turn) assert.notEqual(hz.spot, 'west');
    }
    seen.add(`n${ev.length}`);
    for (const e of ev) seen.add(`${e.id}:${e.spot ?? e.dir}`);
    sigs.add(JSON.stringify(ev.map((e) => [e.id, e.spot ?? e.dir])));
  }
  for (const k of ['n2', 'n3', 'crosswalk:north', 'crosswalk:school', 'turn:left', 'turn:right', 'hazard:north', 'hazard:west', 'hazard:school']) assert.ok(seen.has(k), k);
  assert.ok(sigs.size >= 8, `판 모양 ${sigs.size}가지`);
  assert.deepEqual(MISSIONS.map((m) => m.id), ['stop', 'light', 'park', 'curve', 'speed', 'finish'], '기본 구간은 그대로');
});

// Value: protects=1102 crosswalk yield: waiting before the crosswalk scores full, driving through while the animal crosses costs 10 points but never fails; fails_when=waiting is penalised, driving through is free, or it becomes an instant fail; why_new=new event; seam=pure state; no_claim=animal mesh
test('횡단보도: 동물이 다 건널 때까지 기다리면 만점 · 건너는 중에 들어가면 -10 (실격 아님)', () => {
  const cw = { id: 'crosswalk', spot: 'north', p: EVENT_SPOTS.crosswalk.north, side: 1, who: 'rabbit', ped: 0, bad: false };
  const ok = eventRun(cw, 'curve', 27);
  driveSide(ok, 27, cw.p - 1.6, 1.5, undefined, (s) => s.events[0].state === 'now');
  assert.equal(ok.events[0].state, 'now');
  const hud = licenseTestHud(ok);
  assert.match(hud.big, /토끼가 건너요! 멈추세요/);
  assert.equal(hud.tone, 'stop');
  driveSide(ok, ok.p, cw.p - 1.6, 1);
  holdAt(ok, RULES.pedSecs + 0.2);
  assert.equal(ok.events[0].state, 'done');
  driveSide(ok, ok.p, cw.p + 3, 2);
  assert.equal(ok.score, 100);

  const rush = eventRun(cw, 'curve', 27);
  driveSide(rush, 27, cw.p + 3, 3);
  assert.equal(rush.status, 'running');
  holdAt(rush, RULES.pedSecs);
  assert.equal(rush.events[0].state, 'miss');
  assert.equal(rush.score, 100 - DEDUCT.event);
  const row = licenseTestHud(rush).missions.find((m) => m.id === 'crosswalk');
  assert.deepEqual([row.lost, row.state], [DEDUCT.event, 'miss']);
});

// Value: protects=1102 sudden-hazard braking: stopping quickly scores full, stopping late costs 5, not stopping costs 10, none fail the run; fails_when=judging thresholds flip or hazard becomes a hard fail; why_new=new event; seam=pure state; no_claim=prop animation
test('돌발 정지: 튀어나오면 바로 멈추면 만점 · 늦게 멈추면 -5 · 못 멈추면 -10', () => {
  const hz = { id: 'hazard', spot: 'north', p: 33.5, thing: 'cat', at: 0, end: 0 };
  const ok = eventRun(hz, 'curve', 27);
  driveSide(ok, 27, hz.p, 2, undefined, (s) => s.events[0].state === 'now');
  assert.equal(ok.events[0].state, 'now');
  assert.match(licenseTestHud(ok).big, /🐱 앗! 고양이가 건너요! 급정지/);
  holdAt(ok, 0.3);
  assert.equal(ok.events[0].state, 'done');
  assert.equal(ok.score, 100);
  assert.ok(EXAMINER_LINES.hazardPass.includes(licenseTestHud(ok).examiner));

  const late = eventRun(hz, 'curve', 27);
  driveSide(late, 27, hz.p, 2, undefined, (s) => s.events[0].state === 'now');
  holdAt(late, RULES.hazardSecs + 0.5, 0.5); // 천천히 굴러가다
  holdAt(late, 0.3);                          // 멈춤
  assert.equal(late.events[0].state, 'miss');
  assert.equal(late.score, 100 - DEDUCT.late);

  const hit = eventRun(hz, 'curve', 27);
  driveSide(hit, 27, hz.p + 2, 3);
  assert.equal(hit.status, 'running');
  assert.equal(hit.events[0].state, 'miss');
  assert.equal(hit.score, 100 - DEDUCT.event);
});

// Value: protects=1102 direction call at the fork: the called side scores full, the wrong side costs 10 points but the run continues to a pass; fails_when=left/right are swapped, the wrong side fails the test, or the call is never shown; why_new=new event; seam=pure state + lateral offset; no_claim=sign mesh
test('갈림길 방향: 말한 쪽 길로 가면 만점 · 반대쪽이면 -10 이지만 계속 달려 합격', () => {
  const call = (dir) => ({ id: 'turn', dir, from: EVENT_SPOTS.turn.from, p: EVENT_SPOTS.turn.p });
  const lane = (side) => (p) => (p > EVENT_SPOTS.turn.from - 0.5 && p < EVENT_SPOTS.turn.p + 2.5 ? side * 1.05 : 0);
  // 서쪽 직선은 남쪽으로 달림 → 운전자 왼쪽 = 동쪽 (+x)
  const c = coursePoint(EVENT_SPOTS.turn.p);
  assert.ok(lateralOffset(c.x + 1, c.z) > 0.9, '동쪽 = 왼쪽');

  const ok = eventRun(call('left'), 'speed', 54);
  driveSide(ok, 54, EVENT_SPOTS.turn.from - 1, 2);
  assert.equal(ok.events[0].state, 'now');
  assert.match(licenseTestHud(ok).big, /왼쪽 길로/);
  assert.match(licenseTestHud(ok).missions.find((m) => m.id === 'turn').label, /⬅️/);
  driveSide(ok, ok.p, EVENT_SPOTS.turn.p + 3, 2, lane(1));
  assert.equal(ok.events[0].state, 'done');
  assert.equal(ok.score, 100);

  const wrong = eventRun(call('right'), 'speed', 54);
  driveSide(wrong, 54, EVENT_SPOTS.turn.p + 3, 2, lane(1));
  assert.equal(wrong.events[0].state, 'miss');
  assert.equal(wrong.score, 100 - DEDUCT.event);
  driveSide(wrong, wrong.p, LANDMARKS.finish + 0.5, (SPEED_LIMIT_KMH - 4) / 9);
  assert.equal(wrong.status, 'passed', wrong.reason);
  assert.equal(wrong.stars, 3, '90점 = 별 3개');
});

// Value: protects=1102 points pass line and per-section scorecard; fails_when=a low score still passes, or the scorecard drops event/off rows or totals wrong; why_new=points system; seam=pure state; no_claim=HUD markup
test('점수: 합격선 아래면 종료선에서 불합격 · 점수표는 코스 순서 구간별 감점과 총점', () => {
  const low = createLicenseTest({ events: [] });
  Object.assign(low, { mission: idx('finish'), maxP: LANDMARKS.finish - 2, score: PASS_SCORE - 5 });
  driveSide(low, LANDMARKS.finish - 2, LANDMARKS.finish + 0.5, 1.5);
  assert.equal(low.status, 'failed');
  assert.match(low.reason, new RegExp(`${PASS_SCORE}점`));
  assert.ok(EXAMINER_LINES.lowScore.includes(licenseTestHud(low).examiner));
  assert.ok(licenseTestHud(low).scorecard, '끝나면 점수표');

  const s = createLicenseTest({ events: [
    { id: 'hazard', spot: 'north', p: 33.5, thing: 'dog', state: 'miss', at: 0, end: 0 },
    { id: 'turn', dir: 'left', from: EVENT_SPOTS.turn.from, p: EVENT_SPOTS.turn.p, state: 'done' },
  ] });
  s.marks.push({ id: 'hazard', pts: 10, why: 'x' }, { id: 'off', pts: 5, why: '코스 이탈' });
  s.score = 85;
  const card = licenseScorecard(s);
  assert.deepEqual(card.rows.map((r) => r.id), ['stop', 'light', 'park', 'hazard', 'curve', 'turn', 'speed', 'finish', 'off']);
  assert.deepEqual(card.rows.filter((r) => r.lost).map((r) => [r.id, r.lost]), [['hazard', 10], ['off', 5]]);
  assert.deepEqual([card.score, card.pass], [85, PASS_SCORE]);
  assert.ok(card.rows.find((r) => r.id === 'turn').event && !card.rows.find((r) => r.id === 'stop').event);
});

// Value: protects=1102 varied examiner lines chosen per run seed; fails_when=one fixed line per event or the same seed shows different lines; why_new=examiner reactions felt repetitive; seam=pure state; no_claim=speech bubble UI
test('감독관 한마디: 사건마다 여러 가지 · 같은 seed 면 같은 말', () => {
  for (const key of ['start', 'stop', 'light', 'park', 'passed', 'failed', 'cwPass', 'hazardPass', 'turnFail']) assert.ok(EXAMINER_LINES[key].length >= 2, key);
  assert.notEqual(examinerLine({ key: 'passed', n: 0 }), examinerLine({ key: 'passed', n: 1 }));
  assert.equal(examinerLine({ key: 'nope', n: 0 }), null);
  const lines = (seed) => {
    const s = createLicenseTest({ seed, events: [] });
    const [x, z] = segment(STOP_LINES.stop.p - 0.9, STOP_LINES.stop.p - 0.6).at(-1);
    driveSide(s, 0, STOP_LINES.stop.p - 0.6, 2);
    for (let t = 0; t < 1; t += 0.1) stepLicenseTest(s, car(x, z, Math.PI, 0), 0.1);
    return [s.reaction.key, s.reaction.n, licenseTestHud(s).examiner];
  };
  assert.deepEqual(lines(7), lines(7));
  assert.equal(lines(7)[0], 'stop');
  const many = new Set(Array.from({ length: 12 }, (_, i) => lines(i + 1)[2]));
  assert.ok(many.size >= 2, '판마다 다른 말이 나옴');
});

// Value: protects=1103 the sudden-stop event is always an animal crossing the road (no ball) with a built critter; fails_when=a hazard kind has no model, or the HUD stops saying the animal crosses; why_new=animals crossing request; seam=HAZARDS + buildCritter; no_claim=walk animation timing
test('돌발 정지는 길을 건너는 동물 (강아지 · 고양이 · 아기 오리)', async () => {
  const { HAZARDS } = await import('../src/game/licenseTest.js');
  const { buildCritter } = await import('../src/game/licenseCritters.js');
  assert.deepEqual(HAZARDS.map((h) => h.id), ['dog', 'cat', 'duckling']);
  for (const h of HAZARDS) {
    const g = buildCritter(h.id);
    assert.equal(g.userData.kind, h.id);
    assert.ok(g.userData.body.children.length >= 4, `${h.id} 모양`);
    const s = eventRun({ id: 'hazard', spot: 'north', p: 33.5, thing: h.id, at: 0, end: 0, state: 'now' }, 'curve', 30);
    assert.match(licenseTestHud(s).prompt, new RegExp(`${h.subj} 길을 건너요`));
  }
});
