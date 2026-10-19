import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { FieldingPhysics } from '../src/game/minigames/fieldingPhysics.js';
import { FIELDING_BASES } from '../src/game/minigames/gocheokInterior.js';

const source = readFileSync(new URL('../src/game/minigames/fielding.js', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace('export class FieldingGame', 'class FieldingGame');
const FieldingGame = new Function('THREE', 'CatchBallGame', 'FieldingPhysics', 'sfx', 'FIELDING_BASES', `${source}\nreturn FieldingGame;`)(
  THREE, class { static meta = {}; }, FieldingPhysics, { jump() {}, catch() {} }, FIELDING_BASES,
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
  });
  g.player.position.z = -21; return g;
}
test('catch then perfect throw awards each phase once and resets the play', () => {
  const g = game(); g.step(1 / 60, 0, new Set());
  assert.equal(g.phase, 'aim'); assert.equal(g.caught, 1); assert.equal(g.score, 12);
  g.needle = 0.55; g.release(); assert.equal(g.phase, 'throw');
  g.release(); g.step(0.6, 0.6, new Set());
  assert.equal(g.phase, 'ready'); assert.equal(g.goodThrows, 1); assert.equal(g.score, 32);
  assert.equal(g.ball.visible, false);
});
test('diving reaches low balls and cooldown prevents repeated activation', () => {
  const g = game(); g.physics.step = () => ({ position: new THREE.Vector3(1.5, 0.3, -21), quaternion: new THREE.Quaternion() });
  g.keyDown('Space'); assert.equal(g.diveCd, 1.5);
  g.step(0.05, 0, new Set()); assert.equal(g.divingCatches, 1); assert.equal(g.score, 22);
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

