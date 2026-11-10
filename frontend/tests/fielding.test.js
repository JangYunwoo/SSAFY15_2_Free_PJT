import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { FieldingPhysics } from '../src/game/minigames/fieldingPhysics.js';
import * as rules from '../src/game/minigames/fieldingRules.js';
import { i18n } from '../src/i18n.js';

const source = readFileSync(new URL('../src/game/minigames/fielding.js', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace('export class FieldingGame', 'class FieldingGame');
const FieldingGame = new Function('THREE', 'CatchBallGame', 'FieldingPhysics', 'sfx', 'FIELDING_HOME_Z', 'THROW_TARGETS', 'chooseFieldingSituation', 'judgeFieldingThrow', 'runnerPosition', 'throwBeatsRunner', 'poseBat', 'posePitcher', 'i18n', `${source}\nreturn FieldingGame;`)(
  THREE, class { static meta = {}; }, FieldingPhysics, { jump() {}, catch() {} }, 5, rules.THROW_TARGETS,
  rules.chooseFieldingSituation, rules.judgeFieldingThrow, rules.runnerPosition, rules.throwBeatsRunner, () => {}, () => {}, i18n,
);
function game() {
  const g = Object.create(FieldingGame.prototype);
  Object.assign(g, {
    state: 'play', phase: 'field', phaseT: 3, score: 0, caught: 0, combo: 0, maxCombo: 0, goodThrows: 0, divingCatches: 0,
    diveT: 0, diveCd: 0, direction: new THREE.Vector3(1, 0, 0), player: new THREE.Group(), ball: new THREE.Group(), shadow: new THREE.Group(),
    landing: new THREE.Group(), avatar: { animate() {} }, partner: { root: new THREE.Group(), animate() {} },
    receiver: { update() {}, position: new THREE.Vector3(), velocity: { length: () => 0 } }, baseRings: [],
    physics: { step: () => ({ position: new THREE.Vector3(0.5, 0.3, -21), quaternion: new THREE.Quaternion() }) },
    bar: { classList: { add() {}, remove() {} }, querySelector: () => ({ style: {} }) }, float() {}, targetBase: 0,
    situation: rules.FIELDING_SITUATIONS[2], kind: 'ground', playElapsed: 0, runnerElapsed: 0, flyCaught: false, outs: 0, perfectThrows: 0, goods: 0, misses: 0,
    contactFlash: { intensity: 0 }, camera: new THREE.PerspectiveCamera(),
    batter: { root: new THREE.Group(), animate() {} }, pitcher: { root: new THREE.Group(), animate() {} }, runner: { root: new THREE.Group(), animate() {} },
  });
  g.player.position.z = -21; return g;
}
test('catch then perfect throw awards each phase once and resets the play', () => {
  const g = game(); g.step(1 / 60, 0, new Set());
  assert.equal(g.phase, 'aim'); assert.equal(g.caught, 1); assert.equal(g.score, 10);
  g.needle = 0.5; g.release(); assert.equal(g.phase, 'throw');
  g.release(); g.step(1.5, 1.5, new Set());
  assert.equal(g.phase, 'ready'); assert.equal(g.goodThrows, 1); assert.equal(g.score, 40); assert.equal(g.outs, 1); assert.equal(g.perfectThrows, 1);
  assert.equal(g.ball.visible, false);
});
test('diving reaches low balls and cooldown prevents repeated activation', () => {
  const g = game(); g.physics.step = () => ({ position: new THREE.Vector3(1.5, 0.3, -21), quaternion: new THREE.Quaternion() });
  g.keyDown('Space'); assert.equal(g.diveCd, 1.5);
  g.step(0.05, 0, new Set()); assert.equal(g.divingCatches, 1); assert.equal(g.score, 20);
  const remaining = g.diveCd; g.keyDown('Space'); assert.equal(g.diveCd, remaining);
});
test('a missed ball resets the combo without ending the sixty-second challenge', () => {
  const g = game(); g.combo = 4; g.phaseT = 0.01; g.player.position.x = -7;
  g.step(0.02, 0, new Set()); assert.equal(g.phase, 'ready'); assert.equal(g.combo, 0); assert.equal(g.state, 'play');
});

test('outfield movement follows screen directions and stays in the outfield', () => {
  const g = game(); g.phase = 'ready'; g.phaseT = 10;
  g.step(0.1, 0, new Set(['KeyW', 'KeyD']));
  assert(g.player.position.z > -21); assert(g.player.position.x < 0);
  g.player.position.z = -25.99;
  g.step(0.1, 0.1, new Set(['KeyS'])); assert.equal(g.player.position.z, -26);
});

test('a fly catch retires the batter then starts the tagging runner and a second play at home', () => {
  const g = game(); g.kind = 'pop'; g.situation = rules.FIELDING_SITUATIONS[4]; g.targetBase = 3; g.runnerElapsed = null; g.physics.hasBounced = false;
  g.step(1 / 60, 0, new Set());
  assert.equal(g.phase, 'aim'); assert.equal(g.outs, 1); assert.equal(g.runnerElapsed, 0); assert.equal(g.flyCaught, true);
  g.needle = 0.5; g.release(); g.step(2, 2, new Set());
  assert.equal(g.phase, 'ready'); assert.equal(g.outs, 2); assert.equal(g.combo, 1);
});

test('waiting past the throw timer is MISS and a late accurate throw is safe', () => {
  const timeout = game(); timeout.phase = 'aim'; timeout.aimT = 0.5; timeout.aimRemaining = 0.01;
  timeout.step(0.02, 0, new Set());
  assert.equal(timeout.throwGrade, 'MISS'); assert.equal(timeout.misses, 1);
  const late = game(); late.phase = 'aim'; late.playElapsed = 20; late.runnerElapsed = 20; late.needle = 0.5;
  late.release(); late.step(2, 2, new Set());
  assert.equal(late.outs, 0); assert.equal(late.combo, 0); assert.equal(late.goodThrows, 1);
});

test('tagging runners hold their base while the fly is airborne; a bounce allows advance without retiring the batter', () => {
  const g = game(); g.kind = 'pop'; g.situation = rules.FIELDING_SITUATIONS[4]; g.runnerElapsed = null;
  g.physics.step = () => ({ position: new THREE.Vector3(0, 4, -21), quaternion: new THREE.Quaternion() });
  g.step(0.5, 0.5, new Set());
  assert.equal(g.runnerElapsed, null);
  assert.equal(g.runner.root.position.x, g.situation.route[0][0]);
  assert.equal(g.runner.root.position.z, g.situation.route[0][1]);
  g.physics.hasBounced = true;
  g.physics.step = () => ({ position: new THREE.Vector3(0, 0.3, -21), quaternion: new THREE.Quaternion() });
  g.step(0.01, 0.51, new Set());
  assert.equal(g.phase, 'aim'); assert.equal(g.runnerElapsed, 0); assert.equal(g.outs, 0); assert.equal(g.flyCaught, false);
});

