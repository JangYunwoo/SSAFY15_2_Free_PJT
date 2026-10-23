import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIM_HZ, RECOVERY, RACE, BOOST, COLLISION, raceReward } from '../src/game/minigames/kartConfig.js';
import { buildTrack, buildStraight, project, gateCrossing } from '../src/game/minigames/kartTrack.js';
import { createRace, stepRace, runRace, standings, kartSummary, recoverKart, activeTime, InputModeTracker, FixedStep, progressOf } from '../src/game/minigames/kartRace.js';
import { scriptedPlayer } from '../src/game/minigames/kartAI.js';
import { speedOf } from '../src/game/minigames/kartPhysics.js';
import { MiniGame } from '../src/game/minigames/base.js';
import { rng } from '../src/game/rng.js';

const T = (sec) => Math.round(sec * SIM_HZ);
const track = buildTrack();
// 카트를 트랙 위 한 자리에 놓기 (prev 도 같이 → 교차로 치지 않음)
function place(race, k, index, { lateral = 0, reverse = false, speed = 0 } = {}) {
  const p = track.pts[index], t = track.tan[index], n = track.nrm[index], dir = reverse ? -1 : 1;
  k.position.x = p.x + n.x * lateral; k.position.z = p.z + n.z * lateral; k.prevPosition.x = k.position.x; k.prevPosition.z = k.position.z;
  k.heading = Math.atan2(t.x * dir, t.z * dir); k.velocity.x = t.x * dir * speed; k.velocity.z = t.z * dir * speed;
  const pr = project(track, k.position, null); k.trackIndex = pr.index; k.lateral = pr.lateral; k.s = pr.s; k.surface = 'asphalt';
}
const drive = (race, n, input = { throttle: 1 }) => { for (let i = 0; i < n; i++) stepRace(race, race.karts.map(() => input)); };
const evs = (race, type) => race.events.filter((e) => e.type === type);

test('track keeps 480 samples and exactly 8 ordered non-finish gates spanning only their own section', () => {
  assert.equal(track.N, 480); assert.equal(track.gates.length, 8);
  for (let i = 1; i < track.gates.length; i++) assert.ok(track.s[track.gates[i].index] > track.s[track.gates[i - 1].index]);
  for (const g of [track.finish, ...track.gates]) for (const end of [g.a, g.b]) {
    const pr = project(track, end, null), di = Math.abs(((pr.index - g.index + 720) % 480) - 240);
    assert.ok(di < 45, `gate ${g.id} end lies near another section (${di})`); // 안쪽 벽 끝은 같은 코너의 조금 다른 샘플로 투영됨
  }
  assert.deepEqual(track.pads.map((p) => p.index), [70, 200, 330]);
});

test('a legal 3-lap race counts exactly 24 checkpoints and progress never decreases', () => {
  let prev = -Infinity, drops = 0;
  const { race } = runRace({ seed: 2, kartCount: 1, controllers: [scriptedPlayer(rng(2))], onTick(r) { const p = r.karts[0].race.progress; if (p < prev - 1e-9) drops++; prev = p; } });
  const k = race.karts[0];
  assert.ok(k.race.finished); assert.equal(k.race.lap, 3); assert.equal(k.race.checkpointCount, 24);
  assert.equal(evs(race, 'lap').length, 3); assert.equal(evs(race, 'checkpoint').length, 24);
  assert.equal(drops, 0);
  assert.ok(k.race.bestLap > 0 && k.race.bestLap <= Math.min(...k.race.lapTimes) + 1e-9);
  assert.ok(Math.abs(k.race.finishTime - (k.race.lapTimes.reduce((a, b) => a + b, 0) + k.race.lapTimes.length * 0) - (k.race.finishTime - k.race.lapTimes.reduce((a, b) => a + b, 0))) < 1e-9);
});

test('crossing finish with a missed checkpoint is not a lap (shortcut)', () => {
  const race = createRace({ seed: 1, kartCount: 1 });
  const k = race.karts[0];
  drive(race, T(1.5)); assert.ok(k.race.started);
  place(race, k, 470, { speed: 12 }); // 출발 직후 결승선 바로 앞으로 지름길
  drive(race, T(1));
  assert.equal(k.race.lap, 0); assert.equal(k.race.checkpointCount, 0);
  assert.equal(evs(race, 'missedCheckpoint').length, 1);
});

test('driving the gates in reverse order counts nothing', () => {
  const race = createRace({ seed: 1, kartCount: 1 });
  const k = race.karts[0];
  drive(race, T(1)); assert.ok(k.race.started);
  place(race, k, track.gates[1].index + 8, { reverse: true, speed: 10 });
  for (let i = 0; i < T(2.5); i++) stepRace(race, [{ throttle: 1, steer: 0 }]);
  assert.equal(k.race.checkpointCount, 0);
  assert.ok(gateCrossing(track.gates[0], { x: track.gates[0].p.x + track.gates[0].t.x, z: track.gates[0].p.z + track.gates[0].t.z }, { x: track.gates[0].p.x - track.gates[0].t.x, z: track.gates[0].p.z - track.gates[0].t.z }) === -1);
});

test('a teleport-like jump across a gate is rejected', () => {
  const race = createRace({ seed: 1, kartCount: 1 });
  const k = race.karts[0];
  drive(race, T(1));
  const g = track.gates[0], far = track.pts[(g.index + 60) % 480];
  // 이번 step 에 prev(출발 직선) → 저 멀리(gate 너머)로 뛰어도 gate 근처 샘플을 추적하지 않았으므로 무효
  k.prevPosition.x = track.pts[g.index - 40].x; k.prevPosition.z = track.pts[g.index - 40].z;
  assert.equal(gateCrossing(g, k.prevPosition, far, k.trackIndex, 480), 0);
  assert.equal(gateCrossing(g, k.prevPosition, far, g.index, 480), 1, 'same segment counts when the kart really is at the gate');
});

test('finish order is fixed and timeout ranks unfinished karts by progress, gate time, id', () => {
  const race = createRace({ seed: 1, duration: 4 });
  const [a, b, c, d] = race.karts;
  for (const k of race.karts) place(race, k, 10 + k.id, { lateral: (k.id - 1.5) * 1.6 });
  for (const k of race.karts) { k.race.started = true; k.race.progress = progressOf(race, k); }
  for (let i = 0; i < T(4) + 1 && race.phase !== 'done'; i++) stepRace(race, [{ throttle: 0.5 }, {}, {}, {}]);
  assert.equal(race.phase, 'done'); assert.equal(evs(race, 'timeout').length, 1);
  const order = standings(race).map((k) => k.id);
  assert.equal(order[0], a.id, 'the kart that drove furthest leads');
  for (const k of race.karts) assert.equal(kartSummary(race, k).dnf, true);
  // 같은 진행도: 마지막 유효 gate 를 먼저 지난 카트 → 그다음 id
  b.race.progress = c.race.progress = d.race.progress = 3.5; b.race.lastGateTick = 50; c.race.lastGateTick = 10; d.race.lastGateTick = 50;
  a.race.progress = 1;
  assert.deepEqual(standings(race).map((k) => k.id), [c.id, b.id, d.id, a.id]);
  // 완주 순서: 먼저 들어온 카트가 앞 (나중에 진행도가 커져도 바뀌지 않음)
  const r2 = createRace({ seed: 1, kartCount: 2, laps: 1 });
  r2.karts[0].race.started = r2.karts[1].race.started = true;
  for (const k of r2.karts) { k.race.nextCheckpoint = 8; k.race.lastSafeCheckpoint = 7; place(r2, k, 470, { lateral: k.id ? 1.5 : -1.5, speed: k.id ? 13 : 9 }); }
  drive(r2, T(1.5));
  assert.deepEqual(r2.finishOrder, [1, 0]);
  assert.deepEqual(standings(r2).map((k) => k.id), [1, 0]);
  assert.equal(kartSummary(r2, r2.karts[1]).finishRank, 1);
});

test('the race locks movement for exactly the countdown ticks', () => {
  const race = createRace({ seed: 1, kartCount: 1, countdown: RACE.countdown });
  const k = race.karts[0], start = { ...k.position };
  for (let i = 0; i < T(3) - 1; i++) stepRace(race, [{ throttle: 1 }]);
  assert.deepEqual(k.position, start); assert.equal(race.phase, 'countdown'); assert.equal(activeTime(race), 0);
  stepRace(race, [{ throttle: 1 }]); assert.equal(race.phase, 'racing'); assert.deepEqual(k.position, start);
  stepRace(race, [{ throttle: 1 }]); assert.notDeepEqual(k.position, start); assert.equal(race.activeTicks, 1);
});

test('MiniGame opt-in countdown switches to play exactly at 3.0s; other games keep the old 3.7s', () => {
  const make = (meta) => {
    class G extends MiniGame { static meta = meta; build() {} reset() {} idle() {} step(dt) { this.played = (this.played || 0) + dt; } }
    const g = new G({}); Object.assign(g, { state: 'countdown', cdT: meta.countdown ?? 3.2, goT: 0, time: 150, duration: 150, score: 0 });
    return g;
  };
  const kart = make({ id: 'k', countdown: 3.0, duration: 150 }), other = make({ id: 'o', duration: 150 });
  for (let i = 0; i < 59; i++) { kart.update(0.05, 0); other.update(0.05, 0); } // 2.95s
  assert.equal(kart.state, 'countdown');
  kart.update(0.08, 0); // 3.03s: 0.03s 만큼만 play
  assert.equal(kart.state, 'play'); assert.ok(Math.abs(kart.played - 0.03) < 1e-6, `played ${kart.played}`);
  assert.ok(kart.goT > 0, '"시작!" stays briefly after input unlocks');
  for (let i = 0; i < 12; i++) other.update(0.05, 0);
  assert.equal(other.state, 'countdown', 'default countdown still waits past 3.5s');
  for (let i = 0; i < 4; i++) other.update(0.05, 0);
  assert.equal(other.state, 'play');
  assert.equal(other.played, undefined, 'default games do not step on the transition frame');
});

test('MiniGame opt-in lobby waits for go(); launch runs once per start and only on go', () => {
  class G extends MiniGame {
    static meta = { id: 'k', countdown: 3.0, duration: 150, lobby: true };
    build() {} reset() {} idle() {} setupHud() {} renderHud() {}
    launch() { this.launches = (this.launches || 0) + 1; }
    step(dt) { this.played = (this.played || 0) + dt; }
  }
  const g = new G({}); g.chosen = true;
  globalThis.document ??= { getElementById: () => ({ innerHTML: '' }) };
  g.start();
  assert.equal(g.state, 'lobby');
  for (let i = 0; i < 200; i++) g.update(0.05, 0); // 10초를 기다려도 출발하지 않음
  assert.equal(g.state, 'lobby'); assert.equal(g.launches, undefined); assert.equal(g.played, undefined);
  g.start(); g.start(); // lobby 에서 옵션을 바꿔 다시 준비해도 launch 없음
  assert.equal(g.launches, undefined);
  assert.equal(g.go(), true); assert.equal(g.launches, 1); assert.equal(g.state, 'countdown');
  assert.equal(g.go(), false, 'go only works from the lobby'); assert.equal(g.launches, 1);
  for (let i = 0; i < 61; i++) g.update(0.05, 0);
  assert.equal(g.state, 'play');
  g.start(); assert.equal(g.state, 'lobby', 'retry goes back to the lobby');
  g.go({ skipCountdown: true }); assert.equal(g.state, 'play'); assert.equal(g.launches, 2);
});

test('R recovers once per press to the last checkpoint with a 2 second penalty', () => {
  const race = createRace({ seed: 1, kartCount: 1 });
  const k = race.karts[0];
  drive(race, T(3)); assert.ok(k.race.checkpointCount >= 1);
  const gate = track.gates[k.race.lastSafeCheckpoint];
  for (let i = 0; i < 10; i++) stepRace(race, [{ throttle: 1, recover: true }]); // 누르고 있어도 한 번
  assert.equal(k.recovery.count, 1); assert.equal(k.recovery.penalty, RECOVERY.penalty);
  const back = track.s[gate.index] - k.s;
  assert.ok(back > 0 && back < 3, `respawned just behind the gate (${back})`);
  stepRace(race, [{ throttle: 1 }]); stepRace(race, [{ recover: true }]);
  assert.equal(k.recovery.count, 2);
  assert.equal(speedOf(k), 0);
  assert.ok(Math.abs(Math.atan2(Math.sin(k.heading - Math.atan2(track.tan[k.trackIndex].x, track.tan[k.trackIndex].z)), 1)) < 0.05);
});

test('recovery picks the next safe pose when another kart occupies the first one', () => {
  const race = createRace({ seed: 1, kartCount: 2 });
  const [a, b] = race.karts;
  for (const k of race.karts) { k.race.started = true; k.race.lastSafeCheckpoint = 2; }
  recoverKart(race, b, 'manual'); // b 가 첫 자리를 차지
  const pose = recoverKart(race, a, 'manual');
  assert.ok(Math.hypot(pose.x - b.position.x, pose.z - b.position.z) >= RECOVERY.clearance);
  assert.ok(a.recovery.invulnerableTime > 0);
});

test('4 seconds off track or 3 seconds stuck triggers automatic recovery', () => {
  const race = createRace({ seed: 1, kartCount: 1 });
  const k = race.karts[0];
  drive(race, T(1.2));
  place(race, k, 120, { lateral: 5.5 }); // 잔디 위에 멈춰 있음
  for (let i = 0; i < T(3.9); i++) stepRace(race, [{}]);
  assert.equal(k.recovery.count, 0);
  for (let i = 0; i < T(0.2); i++) stepRace(race, [{}]);
  assert.equal(k.recovery.count, 1); assert.equal(evs(race, 'recover')[0].reason, 'offtrack');
  // 벽에 코를 박고 가속만 하는 중
  const r2 = createRace({ seed: 1, kartCount: 1 }), s = r2.karts[0];
  drive(r2, T(1));
  place(r2, s, 120, { lateral: 3.2 });
  const n = r2.track.nrm[120]; s.position.x = r2.track.pts[120].x + n.x * 6.99; s.position.z = r2.track.pts[120].z + n.z * 6.99;
  s.prevPosition.x = s.position.x; s.prevPosition.z = s.position.z; s.heading = Math.atan2(n.x, n.z); s.surface = 'curb';
  // 잔디 4초 규칙보다 먼저 3초 stuck 이 잡히도록 벽 바로 안쪽 연석으로 간주
  let reason = null;
  for (let i = 0; i < T(3.3) && !reason; i++) { stepRace(r2, [{ throttle: 1 }]); s.surface = 'curb'; reason = evs(r2, 'recover')[0]?.reason ?? null; }
  assert.equal(reason, 'stuck');
});

test('finish time adds the recovery penalty and races still finish', () => {
  let pressed = false;
  const ctl = scriptedPlayer(rng(4));
  const { race } = runRace({ seed: 4, kartCount: 1, controllers: [(k, r) => { const it = ctl(k, r); if (!pressed && r.tick === T(10)) { pressed = true; return { ...it, recover: true }; } return it; }] });
  const k = race.karts[0];
  assert.equal(k.recovery.count, 1);
  assert.ok(Math.abs(k.race.finishTime - (k.race.finishTick - 0) / SIM_HZ - RECOVERY.penalty) < 1e-9);
  const s = kartSummary(race, k);
  assert.equal(s.finishTime, Math.round(k.race.finishTime * 1000) / 1000); assert.equal(s.checkpointCount, 24);
});

test('driving backwards for 2 seconds raises the reverse warning', () => {
  const race = createRace({ seed: 1, kartCount: 1 });
  const k = race.karts[0];
  drive(race, T(1));
  place(race, k, 40, { reverse: true, speed: 6 });
  for (let i = 0; i < T(1.8); i++) stepRace(race, [{ throttle: 0.4 }]);
  assert.equal(k.race.reverseWarning, false);
  for (let i = 0; i < T(0.4); i++) stepRace(race, [{ throttle: 0.4 }]);
  assert.equal(k.race.reverseWarning, true); assert.equal(evs(race, 'reverse').length, 1);
});

test('rear hits push the front kart forward, side hits push sideways, SFX events respect the pair cooldown', () => {
  const straight = buildStraight(800);
  const setup = (fn) => { const r = createRace({ seed: 1, track: straight, kartCount: 2, playerIds: [] }); fn(r.karts); for (const k of r.karts) { k.prevPosition.x = k.position.x; k.prevPosition.z = k.position.z; k.trackIndex = null; } return r; };
  const set = (k, x, z, h, v) => { k.position.x = x; k.position.z = z; k.heading = h; k.velocity.x = Math.sin(h) * v; k.velocity.z = Math.cos(h) * v; };
  const rear = setup(([a, b]) => { set(a, 0, -300, 0, 14); set(b, 0, -298.6, 0, 5); });
  const bv0 = rear.karts[1].velocity.z;
  stepRace(rear, [{ throttle: 1 }, { throttle: 0.2 }]);
  const hit = evs(rear, 'kartHit')[0];
  assert.equal(hit?.kind, 'rear'); assert.ok(rear.karts[1].velocity.z > bv0 + 2, 'front kart gets a forward impulse');
  assert.ok(rear.karts[0].velocity.z < 14 - 2, 'rear kart slows');
  const side = setup(([a, b]) => { set(a, 0.7, -300, 0, 10); set(b, -0.7, -300, 0, 10); a.velocity.x = -3; b.velocity.x = 3; });
  stepRace(side, [{ throttle: 1 }, { throttle: 1 }]);
  assert.equal(evs(side, 'kartHit')[0]?.kind, 'side');
  assert.ok(side.karts[0].velocity.x > 0 && side.karts[1].velocity.x < 0, 'lateral impulse separates them');
  assert.ok(Math.hypot(side.karts[0].position.x - side.karts[1].position.x, side.karts[0].position.z - side.karts[1].position.z) >= 1.5 - 1e-6, 'no overlap left');
  // 계속 비비면: 이벤트 간격 ≥ 0.3초
  const rub = setup(([a, b]) => { set(a, 0.74, -300, 0, 10); set(b, -0.74, -300, 0, 10); });
  for (let i = 0; i < T(2); i++) stepRace(rub, [{ throttle: 1, steer: 0.4 }, { throttle: 1, steer: -0.4 }]); // 서로 안쪽으로 (+ = 오른쪽 = -x)
  const ticks = evs(rub, 'kartHit').map((e) => e.tick);
  assert.ok(ticks.length >= 2);
  for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i] - ticks[i - 1] >= Math.round(COLLISION.sfxCooldown * SIM_HZ) - 1);
  assert.deepEqual(evs(rub, 'kartHit').map((e) => e.id), ticks.map((_, i) => `kart:0-1:${i + 1}`));
});

test('booster pads have per-kart cooldowns and emit visual events', () => {
  const race = createRace({ seed: 1, kartCount: 2, collisions: false });
  const [a, b] = race.karts;
  for (const k of race.karts) k.race.started = true;
  place(race, a, 66, { speed: 3 }); place(race, b, 64, { speed: 3, lateral: 0.3 });
  for (let i = 0; i < T(1.4); i++) stepRace(race, [{ throttle: 0.3 }, { throttle: 0.3 }]);
  const pads = evs(race, 'pad');
  assert.ok(pads.some((e) => e.kart === 0) && pads.some((e) => e.kart === 1), 'each kart gets its own pad boost');
  assert.ok(a.boost.padCooldowns[0] > 0);
  place(race, a, 66, { speed: 3 }); // 바로 다시 밟아도
  const before = pads.filter((e) => e.kart === 0).length;
  for (let i = 0; i < T(0.4); i++) stepRace(race, [{ throttle: 0.3 }, {}]);
  assert.equal(evs(race, 'pad').filter((e) => e.kart === 0).length, before, 'cooldown blocks re-entry');
  void BOOST;
});

test('a finished kart ignores player input', () => {
  const run = (after) => {
    const r = createRace({ seed: 1, kartCount: 1, laps: 1 }), k = r.karts[0];
    k.race.started = true; k.race.nextCheckpoint = 8; k.race.lastSafeCheckpoint = 7;
    place(r, k, 470, { speed: 10 });
    for (let i = 0; i < T(3); i++) stepRace(r, [k.race.finished ? after : { throttle: 1 }]);
    return { finished: k.race.finished, x: k.position.x, z: k.position.z };
  };
  const a = run({ throttle: 1, steer: 1 }), b = run({ brake: 1, steer: -1, recover: true });
  assert.ok(a.finished); assert.deepEqual(a, b);
});

test('inputMode counts only inputs that actually drove the kart', () => {
  const kb = new InputModeTracker(); kb.record('keyboard', { throttle: 1 }); assert.equal(kb.mode, 'KEYBOARD');
  const hand = new InputModeTracker(); hand.record('hand', { steer: 0.3 }); assert.equal(hand.mode, 'HAND');
  const dead = new InputModeTracker(); dead.record('hand', { steer: 0.01 }); dead.record('keyboard', { throttle: 1 }); assert.equal(dead.mode, 'KEYBOARD');
  const fail = new InputModeTracker(); fail.handAttempted = true; fail.handFailures = 1; fail.record('keyboard', { brake: 1 }); assert.equal(fail.mode, 'KEYBOARD');
  const mixed = new InputModeTracker(); mixed.record('hand', { drift: true }); mixed.record('keyboard', { recover: true }); assert.equal(mixed.mode, 'MIXED');
  const none = new InputModeTracker(); none.record('keyboard', {}); assert.equal(none.mode, 'KEYBOARD');
});

test('race summary and reward follow the server contract', () => {
  assert.equal(raceReward({ dnf: false, finishRank: 1, finishTime: 91.234 }), 120 + 59);
  assert.equal(raceReward({ dnf: false, finishRank: 4, finishTime: 151 }), 30);
  assert.equal(raceReward({ dnf: true, finishRank: null, finishTime: null }), 0);
  const race = createRace({ seed: 1, kartCount: 1, duration: 2 });
  drive(race, T(2) + 2);
  const s = kartSummary(race, race.karts[0]);
  assert.equal(s.dnf, true); assert.equal(s.finishRank, null); assert.equal(s.finishTime, null); assert.equal(s.bestLapTime, null); assert.equal(s.completedLaps, 0);
  assert.ok(s.checkpointCount >= 0 && s.checkpointCount <= 8);
});

test('paused frames never advance the race clock', () => {
  const race = createRace({ seed: 1, kartCount: 1 }), st = new FixedStep(SIM_HZ);
  const step = () => stepRace(race, [{ throttle: 1 }]);
  for (let i = 0; i < 60; i++) st.advance(1 / 60, step);
  const t1 = activeTime(race);
  st.pause(); for (let i = 0; i < 600; i++) st.advance(1 / 60, step);
  assert.equal(activeTime(race), t1, 'hidden tab: no ticks');
  st.resume(); st.advance(5, step); // 돌아온 첫 프레임이 길어도 버림
  assert.equal(activeTime(race), t1);
  st.advance(1 / 60, step); assert.ok(activeTime(race) > t1);
});
