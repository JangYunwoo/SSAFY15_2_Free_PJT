import assert from 'node:assert/strict';
import { test } from 'node:test';
import DATA from '../../shared/kart-tracks.json' with { type: 'json' };
import { KART_PHYSICS, KART_TUNING, SIM_HZ, TRACK_SHAPE, RECOVERY, raceReward } from '../src/game/minigames/kartConfig.js';
import { buildTrack, CTRL, gateCrossing, project, surfaceAt } from '../src/game/minigames/kartTrack.js';
import { TRACK_IDS, TRACK_DEFS, MODES, DEFAULT_TRACK_ID, getTrack, trackShape, validateTrack, raceSetup, modeReward } from '../src/game/minigames/kartTracks.js';
import { createRace, stepRace, runRace, recoverKart, checksum, kartSummary } from '../src/game/minigames/kartRace.js';
import { createRoster, decide, scriptedPlayer } from '../src/game/minigames/kartAI.js';
import { speedOf } from '../src/game/minigames/kartPhysics.js';
import { startRecord, KartRecorder } from '../src/game/minigames/kartRecord.js';
import { fitMap } from '../src/game/minigames/kartPresentation.js';
import { rng } from '../src/game/rng.js';

const T = (sec) => Math.round(sec * SIM_HZ);
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const evs = (race, type) => race.events.filter((e) => e.type === type);
function place(race, k, index, { lateral = 0, reverse = false, speed = 0 } = {}) {
  const tr = race.track, i = ((index % tr.N) + tr.N) % tr.N, p = tr.pts[i], t = tr.tan[i], n = tr.nrm[i], dir = reverse ? -1 : 1;
  k.position.x = p.x + n.x * lateral; k.position.z = p.z + n.z * lateral; k.prevPosition.x = k.position.x; k.prevPosition.z = k.position.z;
  k.heading = Math.atan2(t.x * dir, t.z * dir); k.velocity.x = t.x * dir * speed; k.velocity.z = t.z * dir * speed;
  const pr = project(tr, k.position, null); k.trackIndex = pr.index; k.lateral = pr.lateral; k.s = pr.s; k.surface = 'asphalt';
}
const drive = (race, n, input = { throttle: 1 }) => { for (let i = 0; i < n; i++) stepRace(race, race.karts.map(() => input)); };

test('track data lives in shared/kart-tracks.json: beginner · technical · speed, the beginner one is the original course', () => {
  assert.deepEqual(TRACK_IDS, ['rookie', 'technical', 'speed']);
  assert.deepEqual(TRACK_DEFS.map((t) => t.tier), ['BEGINNER', 'TECHNICAL', 'SPEED']);
  assert.equal(DEFAULT_TRACK_ID, 'rookie');
  const rookie = TRACK_DEFS[0];
  assert.deepEqual(rookie.ctrl.map((p) => [...p]), CTRL);
  const sh = trackShape(rookie);
  for (const k of ['halfRoad', 'curb', 'wall', 'samples', 'checkpoints', 'laps', 'padRadius']) assert.equal(sh[k], TRACK_SHAPE[k], k);
  assert.deepEqual([...sh.pads], TRACK_SHAPE.pads);
  // 같은 정의 → 기존 buildTrack() 과 같은 중심선 (기존 경기·checksum 그대로)
  const a = getTrack('rookie'), b = buildTrack();
  assert.equal(a.N, b.N); assert.ok(Math.abs(a.len - b.len) < 1e-9);
  for (let i = 0; i < a.N; i += 37) { assert.ok(Math.abs(a.pts[i].x - b.pts[i].x) < 1e-9); assert.ok(Math.abs(a.pts[i].z - b.pts[i].z) < 1e-9); }
  assert.equal(checksum(createRace({ seed: 9, track: a })), checksum(createRace({ seed: 9 })));
  assert.notEqual(checksum(createRace({ seed: 9, track: getTrack('speed') })), checksum(createRace({ seed: 9 })));
  // 데이터 파일과 모듈이 같은 값 (서버 KartTrackCatalog 가 같은 파일을 읽음)
  assert.deepEqual(DATA.tracks.map((t) => [t.id, t.checkpoints, t.laps, t.duration, t.minLapSeconds]), TRACK_DEFS.map((t) => [t.id, t.checkpoints, t.laps, t.duration, t.minLapSeconds]));
  assert.equal(DATA.speedCap, KART_TUNING.speedCap);
  assert.throws(() => getTrack('nope'), /unknown kart track/);
  assert.equal(getTrack('speed'), getTrack('speed'), 'geometry built once and shared');
});

test('every track passes validation: 8 ordered gates, width order, wall-separated sections, radius, pads, respawn and grid on the road', () => {
  for (const id of TRACK_IDS) assert.deepEqual(validateTrack(getTrack(id)), [], id);
  const tech = getTrack('technical'), speed = getTrack('speed'), rookie = getTrack('rookie');
  assert.ok(tech.shape.halfRoad < rookie.shape.halfRoad && speed.shape.halfRoad > rookie.shape.halfRoad, 'technical is narrower, speed is wider');
  assert.ok(speed.len > rookie.len && tech.len > rookie.len);
  // 커브 수: 테크니컬 > 초보 (heading 이 크게 바뀌는 구간 수)
  const bends = (t) => { let n = 0, acc = 0; for (let i = 0; i < t.N; i++) { acc += Math.abs(t.dTheta[i]); if (acc > 1.2) { n++; acc = 0; } } return n; };
  assert.ok(bends(tech) > bends(rookie), `${bends(tech)} vs ${bends(rookie)}`);
});

test('validation rejects a track whose sections are close enough to cut through the wall, or a too-narrow road', () => {
  const def = TRACK_DEFS[0];
  const pinched = buildTrack({ ...trackShape(def) }, { ctrl: [[-26, -15], [0, -17], [24, -15], [24, -6], [0, -8], [-26, -6]], startNear: { x: -4, z: -16.8 } });
  pinched.def = { ...def };
  assert.ok(validateTrack(pinched).some((p) => /shortcut/.test(p)), validateTrack(pinched).join());
  const narrow = buildTrack({ ...trackShape(def), halfRoad: 1 }, { ctrl: def.ctrl, startNear: { x: -4, z: -16.8 } });
  narrow.def = { ...def };
  assert.ok(validateTrack(narrow).some((p) => /narrow/.test(p)));
  const badLap = getTrack('rookie');
  assert.ok(validateTrack({ ...badLap, def: { ...def, minLapSeconds: 60 } }).some((p) => /minLapSeconds/.test(p)), 'server min lap must not reject a legal lap');
});

test('on every track: a legal 3-lap run counts exactly 24 checkpoints and stores the best lap', () => {
  for (const id of TRACK_IDS) {
    const track = getTrack(id);
    const { race } = runRace({ seed: 2, track, kartCount: 1, controllers: [scriptedPlayer(rng(2))] });
    const k = race.karts[0], s = kartSummary(race, k);
    assert.ok(k.race.finished, id); assert.equal(s.checkpointCount, 24, id); assert.equal(s.completedLaps, 3);
    assert.equal(s.bestLapTime, Math.round(Math.min(...k.race.lapTimes) * 1000) / 1000);
    assert.ok(s.bestLapTime >= track.def.minLapSeconds, `${id} best lap ${s.bestLapTime} ≥ server minimum ${track.def.minLapSeconds}`);
    assert.ok(s.finishTime >= track.def.minLapSeconds * 3);
  }
});

test('on every track: shortcuts, reverse laps and teleports are not counted', () => {
  for (const id of TRACK_IDS) {
    const track = getTrack(id), N = track.N;
    // 1) 출발 직후 결승선 바로 앞으로 순간이동 → finish 를 지나도 lap 아님
    let race = createRace({ seed: 1, track, kartCount: 1 }); let k = race.karts[0];
    drive(race, T(1.5)); assert.ok(k.race.started, id);
    place(race, k, N - 10, { speed: 12 }); drive(race, T(1));
    assert.equal(k.race.lap, 0, id); assert.equal(k.race.checkpointCount, 0, id); assert.equal(evs(race, 'missedCheckpoint').length, 1, id);
    // 2) 중간 gate 로 순간이동해서 지나가도 순서가 아니면 무효 (다음 gate 는 여전히 0)
    race = createRace({ seed: 1, track, kartCount: 1 }); k = race.karts[0];
    drive(race, T(1.5));
    place(race, k, track.gates[4].index - 6, { speed: 10 }); drive(race, T(0.8), { throttle: 1 });
    assert.equal(k.race.nextCheckpoint, 0, id); assert.equal(k.race.checkpointCount, 0, id);
    // 3) 역주행: 거꾸로 달리면 gate 를 세지 않고 경고
    race = createRace({ seed: 1, track, kartCount: 1 }); k = race.karts[0];
    drive(race, T(1));
    place(race, k, track.gates[1].index + 8, { reverse: true, speed: 10 });
    for (let i = 0; i < T(2.5); i++) stepRace(race, [{ throttle: 1, steer: 0 }]);
    assert.equal(k.race.checkpointCount, 0, id);
    assert.ok(evs(race, 'reverse').length >= 1, `${id} reverse warning`);
    // 4) gate 에서 먼 샘플을 추적 중인데 gate 를 가로지른 선분 = 순간이동 → 무효
    const g = track.gates[2], a = track.pts[(g.index - 3 + N) % N], b = track.pts[(g.index + 3) % N];
    assert.equal(gateCrossing(g, a, b, (g.index - 40 + N) % N, N), 0, id);
    assert.equal(gateCrossing(g, a, b, g.index, N), 1, id);
    assert.equal(gateCrossing(g, b, a, g.index, N), -1, id);
  }
});

test('on every track: recovery puts the kart back on the road at the last valid checkpoint', () => {
  for (const id of TRACK_IDS) {
    const track = getTrack(id), race = createRace({ seed: 1, track, kartCount: 4 });
    const k = race.karts[0];
    drive(race, T(1));
    k.race.lastSafeCheckpoint = 3;
    const pose = recoverKart(race, k, 'manual');
    const pr = project(track, pose, null);
    assert.notEqual(surfaceAt(track, pr.dist), 'grass', id);
    assert.ok(Math.abs(pr.index - track.gates[3].index) < 30, id);
    assert.equal(k.recovery.penalty, RECOVERY.penalty);
  }
});

// 고정 seed 20경기 × 트랙 3개: AI 3대가 플레이어와 같은 물리로 모두 완주
function aiRace(track, seed, difficulty = 'NORMAL') {
  const roster = createRoster({ difficulty, rng: rng(seed * 7919) });
  const controllers = [scriptedPlayer(rng(seed)), ...roster.map((ai) => (k, r) => decide(ai, k, r, r.karts[0]))];
  const st = { stuck: new Map(), stuckLeft: 0, outside: 0, maxSpeed: 0 };
  const { race } = runRace({ seed, track, controllers, gridOrder: [0, 1, 2, 3].map((_, i) => (i + seed) % 4), onTick(rc) {
    for (const k of rc.karts) {
      if (k.isPlayer || k.race.finished) continue;
      st.maxSpeed = Math.max(st.maxSpeed, speedOf(k));
      if (Math.abs(k.lateral) > track.shape.wall + 1e-3) st.outside++;
      const s = st.stuck.get(k.id) || { t: 0, x: k.position.x, z: k.position.z };
      if (speedOf(k) < 0.2 && Math.hypot(k.position.x - s.x, k.position.z - s.z) < 0.25) s.t += rc.dt; else Object.assign(s, { t: 0, x: k.position.x, z: k.position.z });
      st.stuck.set(k.id, s);
    }
  } });
  for (const s of st.stuck.values()) if (s.t >= 3) st.stuckLeft++;
  return { race, st };
}

for (const id of ['rookie', 'technical', 'speed']) {
  test(`20 fixed-seed AI grand prix on ${id}: all AI finish 24 checkpoints with the player's physics, no stuck, no wall escape`, () => {
    const track = getTrack(id);
    for (const seed of SEEDS) {
      const { race, st } = aiRace(track, seed);
      for (const k of race.karts) assert.equal(k.cfg, KART_PHYSICS, 'same physics config for player and AI');
      for (const k of race.karts.slice(1)) {
        assert.ok(k.race.finished, `${id} seed ${seed} kart ${k.id} did not finish`);
        assert.equal(k.race.checkpointCount, 24);
        assert.ok(k.race.finishTime < track.def.duration, `${id} seed ${seed} ${k.race.finishTime}`);
      }
      assert.equal(st.stuckLeft, 0, `${id} seed ${seed} stuck`);
      assert.equal(st.outside, 0, `${id} seed ${seed} boundary`);
      assert.ok(st.maxSpeed <= KART_TUNING.speedCap + 1e-9);
    }
  });
}

test('modes: AI grand prix (4 karts) · time attack (alone) · practice (alone, no save); rewards only in grand prix', () => {
  const gp = raceSetup('technical', 'GRAND_PRIX'), ta = raceSetup('speed', 'TIME_ATTACK'), pr = raceSetup('rookie', 'PRACTICE');
  assert.equal(gp.kartCount, 4); assert.equal(ta.kartCount, 1); assert.equal(pr.kartCount, 1);
  assert.equal(gp.laps, 3); assert.equal(ta.laps, 3); assert.ok(pr.laps > 3);
  assert.equal(gp.track.id, 'technical'); assert.equal(ta.duration, 150);
  assert.ok(MODES.GRAND_PRIX.ai && !MODES.TIME_ATTACK.ai && !MODES.PRACTICE.ai);
  assert.ok(MODES.GRAND_PRIX.saved && MODES.TIME_ATTACK.saved && !MODES.PRACTICE.saved);
  const res = { dnf: false, finishRank: 1, finishTime: 60 };
  assert.equal(modeReward('GRAND_PRIX', res), raceReward(res));
  assert.equal(modeReward('TIME_ATTACK', res), 0);
  assert.equal(modeReward('PRACTICE', res), 0);
  assert.throws(() => raceSetup('rookie', 'DRAG'), /unknown kart mode/);
  // 타임어택: 혼자 달려도 같은 판정 (순위 1, 24 checkpoint)
  const { race } = runRace({ seed: 3, track: ta.track, kartCount: 1, laps: ta.laps, duration: ta.duration, controllers: [scriptedPlayer(rng(3))] });
  const s = kartSummary(race, race.karts[0]);
  assert.equal(s.finishRank, 1); assert.equal(s.checkpointCount, 24);
});

test('practice runs never reach the server or the guest record; time attack sends its track and mode', () => {
  let calls = 0, guest = 0;
  const api = { submit: async () => { calls++; return {}; } };
  const summary = { dnf: true, finishRank: null, finishTime: null, bestLapTime: 20, completedLaps: 4, checkpointCount: 35, driftCount: 1, boostCount: 0, offroadTime: 0 };
  for (const member of [true, false]) {
    const rec = startRecord({ difficulty: 'NORMAL', trackId: 'speed', mode: 'PRACTICE' });
    new KartRecorder({ api, member, guest: { apply: () => { guest++; return null; } } }).finalize(rec, summary, 'KEYBOARD');
    assert.equal(rec.state, 'practice'); assert.equal(rec.localReward, 0);
  }
  assert.equal(calls, 0); assert.equal(guest, 0);
  const ta = startRecord({ difficulty: 'NORMAL', trackId: 'technical', mode: 'TIME_ATTACK' });
  new KartRecorder({ api, member: true }).finalize(ta, { ...summary, dnf: false, finishRank: 1, finishTime: 70, completedLaps: 3, checkpointCount: 24 }, 'KEYBOARD');
  assert.equal(calls, 1); assert.equal(ta.body.trackId, 'technical'); assert.equal(ta.body.mode, 'TIME_ATTACK'); assert.equal(ta.localReward, 0);
});

test('the minimap fits every track inside the HUD canvas', () => {
  for (const id of TRACK_IDS) {
    const t = getTrack(id), f = fitMap(t, 170, 120);
    for (const p of t.pts) {
      const x = f.ox + p.x * f.k, y = f.oy + p.z * f.k;
      assert.ok(x >= 7.9 && x <= 162.1 && y >= 7.9 && y <= 112.1, `${id} (${x},${y})`);
    }
  }
});
