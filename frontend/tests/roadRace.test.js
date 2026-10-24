import assert from 'node:assert/strict';
import { test } from 'node:test';
import DATA from '../../shared/road-race-courses.json' with { type: 'json' };
import { buildCourse, COURSE_DEFS, COURSE_IDS, ROAD_RACE_RULES, predictTime, projectCourse } from '../src/game/roadRaceCourse.js';
import { RoadRaceJudge, roadRaceReward } from '../src/game/roadRace.js';
import { requestBody } from '../src/game/roadRaceSession.js';
import { fallbackModels, GRADE_ORDER } from '../src/game/vehicleModels.js';
import { T, RC, EX, NX, HX, HZ } from '../src/game/mapConst.js';
import { LANDMARKS } from '../src/game/seoulMap.js';
import { seoul, driveCourse } from './roadRaceDrive.js';

const { map, world } = seoul();
const models = fallbackModels();
const courses = Object.fromEntries(COURSE_IDS.map((id) => [id, buildCourse(map, id)]));

test('five Seoul Island courses (시청·강남·홍대·강변·서울 일주) are built from existing map tiles, no new roads, bridges only on the grand tour', () => {
  assert.deepEqual(COURSE_IDS, ['cityhall', 'gangnam', 'hongdae', 'riverside', 'grandtour']);
  for (const c of Object.values(courses)) {
    assert.ok(c.length > 80, `${c.id} length ${c.length}`);
    for (const k of c.tiles) {
      if (!c.def.bridges) assert.notEqual(map.tile[k], T.BRIDGE, `${c.id} uses a bridge`);
      assert.notEqual(map.tile[k], T.WATER, `${c.id} goes through water`);
    }
    // 도로 데이터는 그대로: 같은 지도에서 다시 만들어도 같은 경로
    assert.equal(buildCourse(map, c.id), c);
  }
  assert.ok(courses.riverside.surface.offroad > 0.7, 'riverside is mostly unpaved');
  assert.ok(courses.cityhall.surface.road > 0.85 && courses.hongdae.surface.road > 0.5);
});

test('only a course marked bridges crosses the Han; the same anchors without it have no route', () => {
  const def = { id: 'bridge-check', theme: 'arterial', bridges: true, anchors: [[-8.5, 40], [-8.5, 100]], checkpoints: 2, timeLimit: 60 };
  const c = buildCourse(map, def);
  assert.ok(c.tiles.some((k) => map.tile[k] === T.BRIDGE), 'crosses the bridge');
  for (const k of c.tiles) assert.notEqual(map.tile[k], T.WATER);
  assert.throws(() => buildCourse(map, { ...def, id: 'bridge-check-off', bridges: false }), /no route/);
});

test('start, ordered checkpoints and finish come from the data file; the server copy of segment lengths matches the map', () => {
  for (const def of DATA.courses) {
    const c = courses[def.id];
    assert.equal(c.checkpoints.length, def.checkpoints);
    for (let i = 1; i < c.checkpoints.length; i++) assert.ok(c.checkpoints[i].s > c.checkpoints[i - 1].s);
    assert.ok(Math.abs(c.checkpoints.at(-1).s - c.length) < 1.01, 'last checkpoint is the finish');
    assert.equal(def.segments.length, def.checkpoints);
    def.segments.forEach((m, i) => assert.ok(Math.abs(m - c.segments[i]) < 0.01, `${def.id} segment ${i}: ${m} vs ${c.segments[i]}`));
    // 출발 자리에 기본 차가 설 수 있음
    assert.ok(world.canDrive(c.start.x, c.start.z, 0.6), `${def.id} start`);
  }
});

test('each course favors its body class on every grade (straight SPORTS · alley KEI · offroad SUV · mixed SEDAN)', () => {
  const favored = [...new Set(COURSE_DEFS.map((d) => d.favored))].sort();
  assert.deepEqual(favored, ['KEI', 'SEDAN', 'SPORTS', 'SUV']);
  for (const def of COURSE_DEFS) for (const grade of GRADE_ORDER) {
    const times = Object.fromEntries(models.filter((m) => m.grade.code === grade).map((m) => [m.bodyClass, predictTime(map, courses[def.id], m.physics)]));
    const winner = Object.entries(times).sort((a, b) => a[1] - b[1])[0][0];
    assert.equal(winner, def.favored, `${def.id} ${grade}: ${JSON.stringify(times)}`);
  }
  assert.equal(courses.gangnam.def.turbo, false, '도심 혼합 코스는 터보 금지');
});

test('the free starter car (OPEN common) finishes every course on the real map within the time limit', () => {
  const open = models.find((m) => m.starter);
  for (const def of COURSE_DEFS) {
    const r = driveCourse(def.id, open.physics, { judge: true });
    assert.ok(r.result?.finished, `${def.id}: ${JSON.stringify(r.result)}`);
    assert.equal(r.result.checkpointCount, def.checkpoints);
    assert.ok(r.result.finishTime <= def.timeLimit, `${def.id} ${r.result.finishTime}s > ${def.timeLimit}`);
    // 서버 규칙: 구간마다 최고 속도로도 그보다 빨리 갈 수 없음
    let prev = 0;
    r.result.splits.forEach((s, i) => { assert.ok(s - prev >= def.segments[i] / ROAD_RACE_RULES.maxWorldSpeed); prev = s; });
  }
});

test('the grand tour starts at the driving license test center, crosses the Han twice on big roads and comes back', () => {
  const c = courses.grandtour, lic = LANDMARKS.find((s) => s.id === 'license');
  assert.ok(Math.hypot(c.start.x - lic.x, c.start.z - (lic.z + lic.door[1])) < 6, 'start flag by the license center door');
  assert.ok(Math.hypot(c.points.at(-1).x - c.start.x, c.points.at(-1).z - c.start.z) < 1, 'finish = start (one lap)');
  let crossings = 0, prev = false;
  for (const k of c.tiles) { const han = map.tile[k] === T.BRIDGE && map.bkind[k] === 1; if (han && !prev) crossings++; prev = han; }
  assert.equal(crossings, 2, 'south over one Han bridge, back north over another');
  assert.ok(c.surface.road > 0.85, `mostly paved ${JSON.stringify(c.surface)}`);
  const big = c.tiles.filter((k) => map.transport.roadClass[k] === RC.ARTERIAL || map.express[k] !== EX.NONE).length / c.tiles.length;
  assert.ok(big > 0.5, `mostly big roads (arterial · riverside expressway) ${big}`);
  assert.ok(c.length > 3 * courses.cityhall.length, 'goes round the whole map');
  assert.ok(Math.min(...c.points.map((p) => p.x)) < -75, 'reaches the west end (서쪽 끝 한강 다리 · 영등포 · 구로)');
  // 차종 · 등급 상관없이 모든 기본 차가 다리 끝에서 걸리지 않고 완주
  for (const m of models) {
    const r = driveCourse('grandtour', m.physics, { judge: true });
    assert.ok(r.result?.finished, `${m.modelCode}: ${JSON.stringify(r.result ?? { stuck: r.stuck })}`);
  }
});

test('the starter car drives straight over every Han bridge both ways without snagging on the bridge ends', () => {
  const open = models.find((m) => m.starter), seen = new Set(), bridges = [];
  for (let k = 0; k < map.tile.length; k++) {
    if (seen.has(k) || map.tile[k] !== T.BRIDGE || map.bkind[k] !== 1) continue;
    const q = [k], xs = [], zs = []; seen.add(k);
    while (q.length) {
      const j = q.pop(), [x, z] = [(j % NX) + 0.5 - HX, Math.floor(j / NX) + 0.5 - HZ]; xs.push(x); zs.push(z);
      for (const d of [1, -1, NX, -NX]) if (!seen.has(j + d) && map.tile[j + d] === T.BRIDGE && map.bkind[j + d] === 1) { seen.add(j + d); q.push(j + d); }
    }
    if (xs.length > 20) bridges.push({ x: Math.round(xs.reduce((a, b) => a + b) / xs.length) + 0.5, z0: Math.min(...zs), z1: Math.max(...zs) });
  }
  assert.ok(bridges.length >= 6, `${bridges.length} Han bridges`);
  for (const b of bridges) for (const [from, to] of [[b.z0 - 5, b.z1 + 5], [b.z1 + 5, b.z0 - 5]]) {
    const r = driveCourse({ id: `bridge ${b.x} ${from}`, theme: 'arterial', bridges: true, anchors: [[b.x, from], [b.x, to]], checkpoints: 2, timeLimit: 60 }, open.physics, { judge: true });
    assert.ok(r.result?.finished, `bridge x=${b.x} ${from < to ? 'south' : 'north'}bound: ${JSON.stringify(r.result ?? { stuck: r.stuck })}`);
  }
});

// 판정만 따로: 코스 꺾은선을 따라 손으로 옮겨 봄
const along = (c, s) => { const p = c.points.find((q) => q.s >= s) ?? c.points.at(-1); return { x: p.x, z: p.z }; };
function run(c, judge, s0, s1, speed = 10, dt = 1 / 30) { for (let s = s0; s <= s1; s += speed * dt) judge.update(along(c, s), dt); }

test('checkpoints count only in order; jumping ahead warns and is not counted', () => {
  const c = courses.cityhall, j = new RoadRaceJudge(c);
  j.start(along(c, 0));
  // 1번 체크포인트를 건너뛰고 코스 바깥으로 돌아 2번 근처에 도착 (순서 위반) → 경고만
  const cp1 = c.checkpoints[1];
  j.index = cp1.index - 2; j.last = along(c, cp1.s - 2);
  const evs = j.update(along(c, cp1.s), 1 / 30);
  assert.ok(evs.some((e) => e.type === 'wrongCheckpoint' && e.i === 1 && e.expected === 0));
  assert.equal(j.next, 0); assert.deepEqual(j.splits, []);
});

test('a teleport ends the race as invalid; off-course returns to the last checkpoint with a penalty; time limit is a DNF', () => {
  const c = courses.hongdae;
  let j = new RoadRaceJudge(c); j.start(along(c, 0));
  run(c, j, 0, c.checkpoints[0].s + 1);
  assert.equal(j.next, 1);
  const evs = j.update(along(c, c.length - 1), 1 / 30); // 한 프레임에 결승 근처로
  assert.ok(evs.some((e) => e.type === 'teleport')); assert.equal(j.result().reason, 'teleport'); assert.equal(j.result().finished, false);
  // 코스 이탈 6초 → 1번 체크포인트로 복귀 +3초
  j = new RoadRaceJudge(c); j.start(along(c, 0));
  run(c, j, 0, c.checkpoints[0].s + 1);
  const off = along(c, c.checkpoints[0].s + 2), far = { x: off.x + 14, z: off.z + 14 };
  assert.ok(projectCourse(c, far, j.index).dist > ROAD_RACE_RULES.corridor);
  j.last = far;
  let returned = null;
  for (let t = 0; t < 7 && !returned; t += 1 / 30) returned = j.update(far, 1 / 30).find((e) => e.type === 'returned');
  assert.ok(returned); assert.equal(j.returns, 1); assert.equal(j.penalty, ROAD_RACE_RULES.returnPenalty);
  assert.ok(Math.hypot(returned.pose.x - c.checkpoints[0].x, returned.pose.z - c.checkpoints[0].z) < 1.5);
  // 시간 제한
  j = new RoadRaceJudge(c); j.start(along(c, 0));
  let end = null;
  for (let t = 0; t < c.def.timeLimit + 1 && !end; t += 0.5) end = j.update(along(c, 1), 0.5).find((e) => e.type === 'dnf');
  assert.equal(end.reason, 'timeout'); assert.equal(j.result().finished, false);
});

test('a clean run finishes with splits = checkpoints, reward formula matches the server, request has only server fields', () => {
  const c = courses.hongdae, j = new RoadRaceJudge(c);
  j.start(along(c, 0));
  run(c, j, 0, c.length + 1, 9);
  const r = j.result();
  assert.ok(r.finished); assert.equal(r.splits.length, c.checkpoints.length); assert.equal(r.finishTime, r.splits.at(-1));
  for (let i = 1; i < r.splits.length; i++) assert.ok(r.splits[i] > r.splits[i - 1]);
  assert.equal(roadRaceReward(c.def, r), c.def.reward + Math.min(Math.floor(c.def.reward / 2), Math.ceil(Math.max(0, c.def.timeLimit * 0.75 - r.finishTime))));
  assert.equal(roadRaceReward(c.def, { finished: false }), 0);
  const body = requestBody({ raceId: 'r' }, r, 'open-common');
  assert.deepEqual(Object.keys(body).sort(), ['courseId', 'finishTime', 'finished', 'offCourseTime', 'raceId', 'returns', 'splits', 'vehicleModelCode']);
  assert.equal(body.courseId, 'hongdae');
  // 진행 추적은 근처 구간만: 코스 다른 부분에 가까워도 건너뛰지 않음
  const p = projectCourse(c, along(c, 30), c.checkpoints[0].index);
  assert.ok(Math.abs(p.s - 30) < 2);
});

test('guide path: dashes follow the course centerline (roads) from the car to the next checkpoint, then a short preview', async () => {
  const { guidePath, pointAt } = await import('../src/game/roadRaceCourse.js');
  const c = courses.cityhall, cps = c.checkpoints;
  const g = guidePath(c, c.start, 0);
  assert.ok(Math.abs(g.remain - cps[0].s) < 1.01, `remain ${g.remain}`);
  const before = g.dashes.filter((d) => !d.beyond), after = g.dashes.filter((d) => d.beyond);
  assert.ok(before.length >= Math.floor(cps[0].s / 2) - 1 && after.length > 0);
  // 모든 점은 코스 중심선 위 (= 차도 위) · 앞으로만 진행
  for (const d of g.dashes) assert.ok(projectCourse(c, d, null).dist < 1e-6);
  for (let i = 1; i < g.dashes.length; i++) assert.ok(g.dashes[i].s > g.dashes[i - 1].s);
  // 이번 구간 안에서만 위치를 찾음: 체크포인트 3을 지나 4로 가는 중이면 앞 구간에 붙지 않음
  const mid = pointAt(c, (cps[2].s + cps[3].s) / 2), g3 = guidePath(c, mid, 3);
  assert.ok(Math.abs(g3.remain - (cps[3].s - (cps[2].s + cps[3].s) / 2)) < 0.5);
  // 결승 구간은 미리 보기 없음 · 끝났으면 null
  assert.equal(guidePath(c, pointAt(c, cps.at(-2).s + 1), cps.length - 1).dashes.some((d) => d.beyond), false);
  assert.equal(guidePath(c, c.start, cps.length), null);
});
