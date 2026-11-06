import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { HomerunPhysics } from '../src/game/minigames/homerunPhysics.js';
import { i18n } from '../src/i18n.js';

const source = readFileSync(new URL('../src/game/minigames/homerun.js', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace('export class HomerunGame', 'class HomerunGame');
const HomerunGame = new Function('THREE', 'MiniGame', 'HomerunPhysics', 'sfx', 'setTimeout', 'i18n', `${source}\nreturn HomerunGame;`)(
  THREE, class {}, HomerunPhysics, { jump() {}, gold() {}, end() {}, catch() {}, miss() {} }, () => {}, i18n,
);

test('timed contact launches cannon physics, scores once and measures the landing', () => {
  const game = Object.create(HomerunGame.prototype);
  Object.assign(game, {
    state: 'play', phase: 'pitch', type: { t: 1 }, ballT: 0.88, swingT: -1, judged: false,
    ball: new THREE.Group(), hitPhysics: new HomerunPhysics(),
    hr: 0, hrStreak: 0, maxStreak: 0, longest: 0, score: 0, combo: 0, maxCombo: 0, n: 1,
    pitcher: { animate() {} }, avatar: { animate() {} }, camCtl: { on: false },
    camera: new THREE.PerspectiveCamera(), look: new THREE.Vector3(), shadow: new THREE.Group(),
    float() {}, pose() {}, animatePitcher() {}, pitcherT: 0.8, cool: 0,
  });
  game.ball.position.set(0, 0.9, 0.35);
  game.swing(); assert.equal(game.hitKind, 'hr');
  game.launch(); assert.equal(game.phase, 'result'); assert.equal(game.hitPhysics.active, true);
  assert.equal(game.hr, 1); assert.equal(game.score, 30);
  for (let i = 0; i < 160; i++) game.step(1 / 60, i / 60);
  assert.equal(game.hr, 1); assert.equal(game.score, 30); assert(game.fly.measured);
  assert(game.longest > 100); assert.equal(game.longest, game.hitPhysics.distance);
});

test('the pitch starts exactly at the throwing hand and still reaches the plate on time', () => {
  const game = Object.create(HomerunGame.prototype), release = new THREE.Vector3(0.4, 1.1, -10.5);
  Object.assign(game, {
    phase: 'wait', waitT: 0.005, type: { t: 0.82, curve: 0.55 }, curveDir: 1,
    ball: new THREE.Group(), pitcher: { animate() {} }, avatar: { animate() {} }, camCtl: { on: false },
    camera: new THREE.PerspectiveCamera(), look: new THREE.Vector3(), shadow: new THREE.Group(),
    pose() {}, animatePitcher() { return release.clone(); }, cool: 0,
  });
  game.step(1 / 60, 0);
  assert.equal(game.phase, 'pitch'); assert.equal(game.ballT, 0); assert(game.ball.visible);
  assert(game.ball.position.distanceTo(release) < 1e-9);
  assert(game.pitchPos(0).distanceTo(release) < 1e-9);
  assert(game.pitchPos(game.type.t).distanceTo(new THREE.Vector3(0, 0.9, 0.35)) < 1e-9);
  game.step(1 / 60, 1 / 60);
  assert(game.ball.position.distanceTo(release) < 0.5);
});
