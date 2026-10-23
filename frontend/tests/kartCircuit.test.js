import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KART_PHYSICS, KART_TUNING } from '../src/game/minigames/kartConfig.js';
import { analyzeStroke, buildCircuit, circuitInfo, findSelfIntersection, normalizeStroke, straightRuns } from '../src/game/minigames/kartCircuit.js';
import { CUSTOM_TRACK_ID, TRACK_IDS, customTrackDef, getTrack, isCustomTrack, modeReward, modesFor, raceSetup, selectableTrackIds, setCustomTrack, trackDef, validateTrack } from '../src/game/minigames/kartTracks.js';
import { runRace, kartSummary } from '../src/game/minigames/kartRace.js';
import { createRoster, decide, scriptedPlayer } from '../src/game/minigames/kartAI.js';
import { speedOf } from '../src/game/minigames/kartPhysics.js';
import { startRecord, KartRecorder } from '../src/game/minigames/kartRecord.js';
import { rng } from '../src/game/rng.js';

// 화면에 그린 것 같은 선 (화면 좌표 · y 아래 방향)
const ellipse = (n = 200, over = 1.02) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 * over; return [200 + 150 * Math.cos(a), 150 + 100 * Math.sin(a)]; });
const poly = (corners, per = 40) => {
  const out = [];
  for (let c = 0; c < corners.length - 1; c++) { const [x0, y0] = corners[c], [x1, y1] = corners[c + 1]; for (let i = 0; i < per; i++) out.push([x0 + ((x1 - x0) * i) / per, y0 + ((y1 - y0) * i) / per]); }
  return out;
};
const rect = () => poly([[20, 20], [400, 20], [400, 300], [20, 300], [20, 24]]);
const wavy = () => Array.from({ length: 400 }, (_, i) => { const a = (i / 400) * Math.PI * 2, r = 120 + 25 * Math.sin(5 * a); return [220 + r * 1.3 * Math.cos(a), 160 + r * Math.sin(a)]; });
const lShape = () => poly([[30, 30], [380, 30], [380, 140], [200, 140], [200, 320], [30, 320], [30, 34]]);
const figureEight = () => Array.from({ length: 300 }, (_, i) => { const a = (i / 300) * Math.PI * 2; return [200 + 150 * Math.sin(a), 150 + 80 * Math.sin(2 * a)]; });
// 두 직선 사이가 화면에서 20px 밖에 안 되는 U자 (서로 다른 구간이 너무 가까움)
const tightU = () => poly([[20, 20], [400, 20], [400, 300], [20, 300], [20, 170], [380, 170], [380, 150], [20, 150], [20, 22]]);

test('self intersection: a figure eight crosses itself, a simple loop does not', () => {
  const pts = (list) => list.map(([x, z]) => ({ x, z }));
  assert.equal(findSelfIntersection(pts([[0, 0], [10, 0], [10, 10], [0, 10]])), null);
  const hit = findSelfIntersection(pts([[0, 0], [10, 10], [10, 0], [0, 10]]));
  assert.ok(hit); assert.ok(Math.abs(hit.x - 5) < 1e-9 && Math.abs(hit.z - 5) < 1e-9);
});

test('drawn strokes are rejected with a reason: crossed, open, too short, flat, roads too close', () => {
  const crossed = buildCircuit(figureEight());
  assert.equal(crossed.ok, false); assert.equal(crossed.code, 'crossed');
  assert.ok(Math.hypot(crossed.hit.x - 200, crossed.hit.z - 150) < 2, 'marks the crossing in screen coordinates');
  const open = analyzeStroke(ellipse(200, 0.6));
  assert.equal(open.code, 'open'); assert.ok(open.hit && open.start);
  assert.equal(analyzeStroke([[3, 3], [3, 3]]).code, 'short');
  assert.equal(analyzeStroke([[0, 0], [300, 200]]).code, 'open', 'a straight line never comes back to the start');
  assert.equal(analyzeStroke(poly([[0, 0], [300, 0], [300, 4], [0, 4], [0, 0.5]])).code, 'flat');
  const close = buildCircuit(tightU());
  assert.equal(close.ok, false); assert.equal(close.code, 'tooClose');
  assert.ok(close.hit && close.hit.z > 140 && close.hit.z < 180, 'marks the place between the two close roads');
});

test('drawing past the start point is trimmed instead of counted as a crossing', () => {
  const r = buildCircuit(ellipse(220, 1.1));
  assert.equal(r.ok, true, r.message);
});

for (const [name, stroke] of Object.entries({ ellipse: ellipse(), rect: rect(), wavy: wavy(), lShape: lShape() })) {
  test(`drawn ${name} becomes a valid circuit (same checks as the built-in tracks)`, () => {
    const r = buildCircuit(stroke);
    assert.equal(r.ok, true, r.message);
    const { def, track, info } = r;
    assert.equal(def.id, CUSTOM_TRACK_ID); assert.equal(def.laps, 3); assert.equal(def.checkpoints, 8);
    assert.deepEqual(validateTrack(track), []);
    assert.equal(track.gates.length, 8);
    // 크기: 배경 안 · 길이는 기존 코스 범위
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of track.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    assert.ok(x1 - x0 <= 140 + 2 * track.shape.wall && z1 - z0 <= 100 + 2 * track.shape.wall, `${name} size ${x1 - x0}×${z1 - z0}`);
    assert.ok(track.len >= 150 && track.len <= 420, `${name} length ${track.len}`);
    // 출발선은 가장 긴 직선 안 (f1: 출발선 = 직선 가운데)
    const runs = straightRuns(track), longest = runs[0];
    if (longest && longest.length > 20) {
      const home = runs.find((r) => ((0 - r.start + track.N) % track.N) < r.count); // 출발선이 들어 있는 직선
      assert.ok(home && home.length >= longest.length * 0.9, `${name} start line is not on (one of) the longest straight(s)`);
      const off = Math.min(home.mid, track.N - home.mid);
      assert.ok(off <= home.count * 0.1, `${name} start line ${off} samples from its straight's middle`);
    }
    assert.ok(def.pads.length >= 1 && def.pads.length <= 3);
    assert.ok(def.duration >= 150 && def.duration <= 300);
    assert.equal(info.length, Math.round(track.len));
    assert.ok(info.difficulty >= 1 && info.difficulty <= 5);
    assert.ok(['입문', '중급', '고급'].includes(info.level));
    assert.deepEqual(circuitInfo(track), info);
  });
}

test('circuit card tells shapes apart: a wavy loop has more corners and is harder than an ellipse', () => {
  const e = buildCircuit(ellipse()).info, w = buildCircuit(wavy()).info, r = buildCircuit(rect()).info;
  assert.ok(w.corners > e.corners); assert.ok(w.difficulty > e.difficulty);
  assert.equal(r.corners, 4);
  assert.equal(w.tier, 'TECHNICAL');
});

test('the same drawing (saved as 0..1 points) always rebuilds the same circuit, at any screen size', () => {
  const norm = normalizeStroke(wavy());
  const a = buildCircuit(norm), b = buildCircuit(JSON.parse(JSON.stringify(norm)));
  assert.deepEqual(a.def, b.def);
  const bigger = buildCircuit(norm.map(([x, y]) => [x * 900 + 40, y * 900 + 10]));
  assert.equal(bigger.ok, true);
  assert.ok(Math.abs(bigger.track.len - a.track.len) < 1, 'scale-free: length comes from the target, not from pixels');
});

test('custom track registry: selectable, only grand prix / practice, never saved or rewarded', () => {
  setCustomTrack(null);
  assert.deepEqual(selectableTrackIds(), [...TRACK_IDS]);
  assert.equal(trackDef(CUSTOM_TRACK_ID), null);
  const { def } = buildCircuit(ellipse());
  setCustomTrack(def);
  try {
    assert.deepEqual(selectableTrackIds(), [...TRACK_IDS, CUSTOM_TRACK_ID]);
    assert.ok(isCustomTrack(CUSTOM_TRACK_ID) && !isCustomTrack('rookie'));
    assert.equal(customTrackDef().name, def.name);
    assert.deepEqual([...modesFor(CUSTOM_TRACK_ID)], ['GRAND_PRIX', 'PRACTICE']);
    assert.ok(modesFor('rookie').includes('TIME_ATTACK'));
    assert.throws(() => raceSetup(CUSTOM_TRACK_ID, 'TIME_ATTACK'));
    const gp = raceSetup(CUSTOM_TRACK_ID, 'GRAND_PRIX');
    assert.equal(gp.kartCount, 4); assert.equal(gp.mode.saved, false); assert.equal(gp.mode.reward, false);
    assert.equal(gp.duration, def.duration);
    assert.equal(modeReward('GRAND_PRIX', { dnf: false, finishRank: 1, finishTime: 60, trackId: CUSTOM_TRACK_ID }), 0);
    assert.ok(modeReward('GRAND_PRIX', { dnf: false, finishRank: 1, finishTime: 60, trackId: 'rookie' }) > 0);
    // 다시 그리면 트랙 기하도 새로 만듦
    const first = getTrack(CUSTOM_TRACK_ID);
    setCustomTrack(buildCircuit(wavy()).def);
    assert.notEqual(getTrack(CUSTOM_TRACK_ID), first);
    // 회원이어도 서버에 보내지 않고 손님 기록도 건드리지 않음
    let calls = 0, guest = 0;
    const summary = { dnf: false, finishRank: 1, finishTime: 70, bestLapTime: 22, completedLaps: 3, checkpointCount: 24, driftCount: 2, boostCount: 1, offroadTime: 0 };
    for (const member of [true, false]) {
      const rec = startRecord({ difficulty: 'NORMAL', trackId: CUSTOM_TRACK_ID, mode: 'GRAND_PRIX' });
      new KartRecorder({ api: { submit: async () => { calls++; return {}; } }, member, guest: { apply: () => { guest++; return null; } } }).finalize(rec, summary, 'KEYBOARD');
      assert.equal(rec.state, 'custom'); assert.equal(rec.localReward, 0);
    }
    assert.equal(calls, 0); assert.equal(guest, 0);
    // 회원 출발 티켓도 받지 않음 (서버가 모르는 트랙) · 기본 코스는 받음
    let starts = 0;
    const startApi = { start: async () => { starts++; return {}; }, submit: async () => ({}) };
    assert.equal(new KartRecorder({ api: startApi, member: true }).start(startRecord({ difficulty: 'NORMAL', trackId: CUSTOM_TRACK_ID, mode: 'GRAND_PRIX' })), null);
    assert.equal(starts, 0);
    new KartRecorder({ api: startApi, member: true }).start(startRecord({ difficulty: 'NORMAL', trackId: 'rookie', mode: 'GRAND_PRIX' }));
    assert.equal(starts, 1);
  } finally { setCustomTrack(null); }
});

// 그린 서킷에서도 AI 3대가 플레이어와 같은 물리로 완주 (멈춤 · 벽 밖 없음)
for (const [name, make] of Object.entries({ ellipse: () => ellipse(), rect, wavy, lShape })) {
  test(`AI grand prix on a drawn ${name}: everyone finishes 3 laps`, () => {
    const { def } = buildCircuit(make());
    setCustomTrack(def);
    try {
      const setup = raceSetup(CUSTOM_TRACK_ID, 'GRAND_PRIX'), track = setup.track;
      for (const seed of [1, 2, 3, 4, 5]) {
        const roster = createRoster({ difficulty: 'NORMAL', rng: rng(seed * 7919) });
        const controllers = [scriptedPlayer(rng(seed)), ...roster.map((ai) => (k, r) => decide(ai, k, r, r.karts[0]))];
        const stuck = new Map(); let outside = 0;
        const { race } = runRace({ seed, track, laps: setup.laps, duration: setup.duration, controllers, onTick(rc) {
          for (const k of rc.karts) {
            if (k.race.finished) continue;
            if (Math.abs(k.lateral) > track.shape.wall + 1e-3) outside++;
            const s = stuck.get(k.id) || { t: 0, max: 0, x: k.position.x, z: k.position.z };
            if (speedOf(k) < 0.2 && Math.hypot(k.position.x - s.x, k.position.z - s.z) < 0.25) s.t += rc.dt; else Object.assign(s, { t: 0, x: k.position.x, z: k.position.z });
            s.max = Math.max(s.max, s.t); stuck.set(k.id, s);
          }
        } });
        for (const k of race.karts) {
          assert.equal(k.cfg, KART_PHYSICS);
          assert.ok(k.race.finished, `${name} seed ${seed} kart ${k.id} did not finish`);
          assert.equal(kartSummary(race, k).checkpointCount, 24);
        }
        for (const [id, s] of stuck) assert.ok(s.max < 3, `${name} seed ${seed} kart ${id} stuck ${s.max}s`);
        assert.equal(outside, 0, `${name} seed ${seed} boundary`);
        assert.ok(race.karts.every((k) => speedOf(k) <= KART_TUNING.speedCap + 1e-9));
      }
    } finally { setCustomTrack(null); }
  });
}
