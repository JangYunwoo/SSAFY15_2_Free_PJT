import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseFieldingSituation, FIELDING_SITUATIONS, judgeFieldingThrow, runnerPosition, throwBeatsRunner } from '../src/game/minigames/fieldingRules.js';
import { FieldingPhysics } from '../src/game/minigames/fieldingPhysics.js';
import * as THREE from 'three';
import { FIELDING_BASES, FIELDING_HOME_Z } from '../src/game/minigames/gocheokInterior.js';

test('first base is screen-left and third is screen-right from the outfield and batting cameras', () => {
  for (const [position, target] of [[[0, 15, -35], [0, 0.8, -10]], [[0, 6, -7], [0, 1, FIELDING_HOME_Z]]]) {
    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 200);
    camera.position.set(...position); camera.lookAt(...target); camera.updateMatrixWorld(true);
    const project = ([x, z]) => new THREE.Vector3(x, 0, z).project(camera).x;
    assert(project(FIELDING_BASES[0]) < 0, 'first base must be on the left');
    assert(project(FIELDING_BASES[1]) > 0, 'third base must be on the right');
  }
  const triple = FIELDING_SITUATIONS.find((s) => s.id === 'batter-triple');
  assert.deepEqual(triple.route, [[0, FIELDING_HOME_Z], FIELDING_BASES[0], FIELDING_BASES[2], FIELDING_BASES[1]]);
});

test('throw grades are symmetric around the exact centre with only PERFECT, GOOD and MISS', () => {
  for (const [offset, grade] of [[0, 'PERFECT'], [0.04, 'PERFECT'], [0.041, 'GOOD'], [0.12, 'GOOD'], [0.121, 'MISS'], [0.5, 'MISS']]) {
    assert.equal(judgeFieldingThrow(0.5 - offset), grade);
    assert.equal(judgeFieldingThrow(0.5 + offset), grade);
  }
  assert.equal(judgeFieldingThrow(-1), 'MISS', 'automatic timeout must never count as a good throw');
});

test('random situations defend extra bases for existing runners, batter-runners and tagging runners', () => {
  assert.equal(chooseFieldingSituation(() => 0).id, 'hit-first');
  assert.equal(chooseFieldingSituation(() => 0.5).id, 'batter-triple');
  assert.equal(chooseFieldingSituation(() => 0.999).id, 'fly-third');
  for (const situation of FIELDING_SITUATIONS) {
    assert.notEqual(situation.target, 0, 'an outfielder should defend extra bases rather than throw a routine single to first');
    if (situation.batterRunner) assert.deepEqual(situation.route[0], [0, 5]);
    if (situation.kind === 'pop') assert.equal(situation.tagUp, true);
  }
});

test('runners follow the bases and a throw must beat their actual arrival time', () => {
  for (const situation of FIELDING_SITUATIONS) {
    const start = runnerPosition(situation, 0);
    assert.equal(start.x, situation.route[0][0]);
    assert.equal(start.z, situation.route[0][1]);
    const distance = situation.route.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - situation.route[i][0], p[1] - situation.route[i][1]), 0);
    const deadline = distance / situation.speed;
    assert.equal(throwBeatsRunner(situation, deadline - 0.01, 'GOOD'), true);
    assert.equal(throwBeatsRunner(situation, deadline + 0.01, 'PERFECT'), false);
    assert.equal(throwBeatsRunner(situation, 0, 'MISS'), false);
    assert.equal(runnerPosition(situation, deadline + 5).arrived, true);
  }
});

test('fly ball collision tracks a bounce and the next play clears it', () => {
  const physics = new FieldingPhysics();
  physics.launch({ x: 0, z: -21 }, 'pop');
  assert.equal(physics.hasBounced, false);
  for (let i = 0; i < 300; i++) physics.step(1 / 120);
  assert.equal(physics.hasBounced, true);
  physics.launch({ x: 2, z: -20 }, 'ground');
  assert.equal(physics.hasBounced, false);
});
