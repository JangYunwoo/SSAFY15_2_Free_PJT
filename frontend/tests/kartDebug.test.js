import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRace, stepRace, kartSummary } from '../src/game/minigames/kartRace.js';
import { getTrack } from '../src/game/minigames/kartTracks.js';
import { startRecord, KartRecorder } from '../src/game/minigames/kartRecord.js';
import { parseDevQuery, nextScale, warpAhead, warpRetry, warpBeforeGate, jumpLastLap, debugLines } from '../src/game/minigames/kartDebug.js';

// 앞으로만 달림 (중심선을 따라가도록 조향만 조금)
const drive = (race, ticks) => { for (let i = 0; i < ticks && !race.karts[0].race.finished; i++) stepRace(race, [{ throttle: 1 }]); };

test('parseDevQuery reads track:mode:difficulty and skipcd', () => {
  assert.equal(parseDevQuery(''), null);
  assert.deepEqual(parseDevQuery('?kart=speed:time_attack:expert&skipcd'), { track: 'speed', mode: 'TIME_ATTACK', difficulty: 'EXPERT', skipCountdown: true });
  assert.deepEqual(parseDevQuery('?kart=technical'), { track: 'technical', mode: null, difficulty: null, skipCountdown: false });
  assert.deepEqual(parseDevQuery('?kart=::beginner'), { track: null, mode: null, difficulty: 'BEGINNER', skipCountdown: false });
});

test('nextScale steps through the list and stops at the ends', () => {
  assert.equal(nextScale(1, 1), 2); assert.equal(nextScale(4, 1), 4);
  assert.equal(nextScale(1, -1), 0.5); assert.equal(nextScale(0.25, -1), 0.25);
});

for (const id of ['rookie', 'technical', 'speed']) {
  test(`${id}: warping gate by gate then crossing the finish counts a full lap`, () => {
    const race = createRace({ seed: 1, kartCount: 1, track: getTrack(id), laps: 2 });
    const k = race.karts[0], C = race.track.gates.length;
    for (let i = 0; i < C; i++) { assert.ok(warpAhead(race, k)); assert.equal(k.race.nextCheckpoint, i + 1); }
    assert.equal(k.race.checkpointCount, C);
    assert.ok(warpAhead(race, k), 'all gates done → stays in front of the finish');
    assert.equal(k.race.nextCheckpoint, C);
    drive(race, 120 * 3);
    assert.equal(k.race.lap, 1, 'driving 6m across the finish counts the lap');
    // 같은 gate 앞으로 다시: 진행 상태는 그대로
    warpAhead(race, k);
    const next = k.race.nextCheckpoint, before = k.race.checkpointCount;
    warpRetry(race, k);
    assert.equal(k.race.nextCheckpoint, next); assert.equal(k.race.checkpointCount, before);
    drive(race, 120 * 2);
    assert.ok(k.race.nextCheckpoint > next, 'driving through the retried gate is accepted');
  });
}

test('jumpLastLap + warp to the finish ends the race and the record is never saved', async () => {
  const race = createRace({ seed: 3, kartCount: 1, track: getTrack('rookie') });
  const k = race.karts[0];
  assert.ok(jumpLastLap(race, k)); assert.equal(k.race.lap, race.laps - 1);
  assert.equal(jumpLastLap(race, k), false, 'already on the last lap');
  warpBeforeGate(race, k, race.track.gates.length);
  drive(race, 120 * 3);
  assert.ok(k.race.finished);
  assert.equal(warpAhead(race, k), null, 'no warping after the finish');
  assert.match(debugLines(race, k, { seed: 3 }).join('\n'), /checksum [0-9a-f]{8}/);
  // 개발 도구를 쓴 판: 회원이어도 서버 · 손님 기록 모두 건드리지 않음
  let calls = 0;
  const rec = startRecord({ difficulty: 'NORMAL', trackId: 'rookie', mode: 'GRAND_PRIX' }); rec.debug = true;
  const out = new KartRecorder({ api: { submit: async () => { calls++; return {}; } }, member: true, guest: { apply: () => { calls++; } } }).finalize(rec, kartSummary(race, k), 'KEYBOARD');
  assert.equal(out.state, 'debug'); assert.equal(calls, 0);
});
