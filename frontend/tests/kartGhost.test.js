import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIM_VERSION } from '../src/game/minigames/kartConfig.js';
import { runRace, checksum, createRace, stepRace } from '../src/game/minigames/kartRace.js';
import { scriptedPlayer } from '../src/game/minigames/kartAI.js';
import { raceSetup } from '../src/game/minigames/kartTracks.js';
import { ghostBody, verifyGhost, GhostRunner, quantize, MAX_GHOST_INPUTS } from '../src/game/minigames/kartGhost.js';
import { rng } from '../src/game/rng.js';

// kart.js 타임어택과 같은 방식으로 한 판 녹화: 입력은 quantize, 완주 tick 의 checksum
function recordTimeAttack(trackId, seed) {
  const setup = raceSetup(trackId, 'TIME_ATTACK'), pilot = scriptedPlayer(rng(seed));
  let finish = null;
  const { race, trace } = runRace({ seed, track: setup.track, kartCount: 1, laps: setup.laps, duration: setup.duration,
    controllers: [(k, r) => { const i = pilot(k, r); return quantize({ ...i, steer: i.steer * 0.97 + 0.0000123 }); }],
    onTick(r) { if (!finish && r.karts[0].race.finished) finish = { finishTick: r.tick, checksum: checksum(r) }; } });
  return { setup, race, trace, finish, body: ghostBody(trace, finish) };
}

test('a time-attack trace becomes a server ghost body: [tick, throttle, brake, steer, drift, recover], ascending, version and seed kept', () => {
  const { body, finish, race } = recordTimeAttack('technical', 11);
  assert.ok(race.karts[0].race.finished);
  assert.equal(body.simVersion, SIM_VERSION); assert.equal(body.seed, 11); assert.equal(body.hz, 120);
  assert.equal(body.finishTick, finish.finishTick); assert.match(body.checksum, /^[0-9a-f]{8}$/);
  assert.ok(body.inputs.length > 3 && body.inputs.length <= MAX_GHOST_INPUTS);
  let prev = 0;
  for (const e of body.inputs) {
    assert.equal(e.length, 6); assert.ok(e[0] > prev && e[0] <= body.finishTick); prev = e[0];
    assert.ok(e[1] >= 0 && e[1] <= 1 && e[3] >= -1 && e[3] <= 1 && (e[4] === 0 || e[4] === 1));
  }
  // 서버 검증 식: finishTick/hz 와 기록 시간 차 = 복구 벌점(2초) 정수배
  const diff = race.karts[0].race.finishTime - body.finishTick / body.hz;
  assert.ok(Math.abs(diff / 2 - Math.round(diff / 2)) < 1e-6, `penalty ${diff}`);
});

test('replaying the ghost reproduces the same finish tick and checksum on every track', () => {
  for (const track of ['rookie', 'technical', 'speed']) {
    const { body, setup } = recordTimeAttack(track, 5);
    const ghost = JSON.parse(JSON.stringify(body)); // 서버를 거친 것처럼
    assert.deepEqual(verifyGhost(ghost, setup), { ok: true }, track);
  }
});

test('a ghost from another simulation version, a tampered input or a wrong checksum is not shown', () => {
  const { body, setup } = recordTimeAttack('rookie', 3);
  assert.equal(verifyGhost({ ...body, simVersion: SIM_VERSION + 1 }, setup).reason, 'version');
  assert.equal(verifyGhost({ ...body, checksum: '00000000' }, setup).reason, 'checksum');
  const tampered = JSON.parse(JSON.stringify(body));
  tampered.inputs[Math.floor(tampered.inputs.length / 2)][3] *= -1; // 한 번의 핸들을 반대로
  assert.equal(verifyGhost(tampered, setup).ok, false);
  assert.equal(verifyGhost(null, setup).ok, false);
});

test('the ghost runs in its own race next to the player: no collisions, no effect on the player race', () => {
  const { body, setup } = recordTimeAttack('rookie', 9);
  const ghost = new GhostRunner(body, setup);
  const alone = createRace({ seed: 1, track: setup.track, kartCount: 1, laps: setup.laps, duration: setup.duration });
  const withGhost = createRace({ seed: 1, track: setup.track, kartCount: 1, laps: setup.laps, duration: setup.duration });
  const pilotA = scriptedPlayer(rng(4)), pilotB = scriptedPlayer(rng(4));
  for (let i = 0; i < 2400; i++) {
    stepRace(alone, [pilotA(alone.karts[0], alone)]);
    ghost.step();
    stepRace(withGhost, [pilotB(withGhost.karts[0], withGhost)]);
  }
  assert.equal(checksum(alone), checksum(withGhost));
  assert.equal(withGhost.events.filter((e) => e.type === 'kartHit').length, 0);
  assert.ok(ghost.race.tick === 2400 || ghost.race.phase === 'done');
});
