import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { SoccerPhysics, BALL_RADIUS, PITCH } from '../src/game/minigames/soccerPhysics.js';
import { SoccerSteering } from '../src/game/minigames/soccerAI.js';
import { i18n } from '../src/i18n.js';

// Load game logic without the browser-only rendering and asset imports (i18n is real: float texts resolve through it).
const source = readFileSync(new URL('../src/game/minigames/soccer.js', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace('export class SoccerGame', 'class SoccerGame');
const SoccerGame = new Function('THREE', 'MiniGame', 'sfx', 'SoccerPhysics', 'BALL_RADIUS', 'PITCH', 'SoccerSteering', 'i18n', `${source}\nreturn SoccerGame;`)(
  THREE, class {}, { click() {}, catch() {} }, SoccerPhysics, BALL_RADIUS, PITCH, SoccerSteering, i18n,
);
function setup(distance = 1) {
  const player = (team, x) => ({ team, root: new THREE.Group(), vel: new THREE.Vector3(), yaw: Math.PI / 2, cd: 0 });
  const game = Object.create(SoccerGame.prototype);
  game.me = player('B');
  const opponent = player('R'); opponent.root.position.x = distance;
  Object.assign(game, { owner: opponent, tackleCD: 0, tackleT: 0, tackleDir: new THREE.Vector3(),
    bpos: new THREE.Vector3(distance, 0, 0), bvel: new THREE.Vector3(4, 0, 0), by: 0, bvy: 0, float() {} });
  return { game, opponent };
}
test('nearby tackle takes possession and prevents an immediate steal back', () => {
  const { game, opponent } = setup(); game.tackle();
  assert.equal(game.owner, game.me); assert.equal(game.lastTouch, game.me);
  assert.equal(opponent.cd, 1); assert.equal(game.tackleCD, 1.2);
  assert.equal(game.bvel.length(), 0); assert.equal(game.tackleT, 0);
});
test('a tackle can connect after the player moves into range', () => {
  const { game, opponent } = setup(2); game.tackle();
  assert.equal(game.owner, opponent); assert(game.tackleT > 0);
  assert(game.tackleDir.x > 0.99);
  game.me.root.position.x = 0.8; game.tryTackle();
  assert.equal(game.owner, game.me);
});
test('cooldown prevents repeated tackles', () => {
  const { game, opponent } = setup(); game.tackleCD = 0.5; game.tackle();
  assert.equal(game.owner, opponent); assert.equal(game.tackleT, 0); assert.equal(game.tackleCD, 0.5);
});
test('teammates keep possession without consuming the cooldown', () => {
  const { game, opponent } = setup(); opponent.team = 'B'; game.tackle();
  assert.equal(game.owner, opponent); assert.equal(game.tackleCD, 0);
});
test('high balls and distant opponents cannot be stolen', () => {
  for (const [distance, height] of [[1, 1], [4, 0]]) {
    const { game, opponent } = setup(distance); game.by = height; game.tackle();
    assert.equal(game.owner, opponent);
  }
});
test('a nearby loose ball can be recovered', () => {
  const { game } = setup(); game.owner = null; game.tackle();
  assert.equal(game.owner, game.me);
});
test('tackles are ignored during pauses, celebrations and outside play', () => {
  for (const state of [{ state: 'countdown' }, { state: 'play', pause: 0.5 }, { state: 'play', goalT: 1 }]) {
    const { game, opponent } = setup(); Object.assign(game, state); game.keyDown('KeyQ');
    assert.equal(game.owner, opponent); assert.equal(game.tackleCD, 0);
  }
});
test('a physics-backed shot still scores exactly once in the game loop', () => {
  const { game, opponent } = setup();
  game.me.root.position.set(9, 0, 0); opponent.root.position.set(-8, 0, 4);
  Object.assign(game, { physics: new SoccerPhysics(), ball: new THREE.Group(), ballMesh: new THREE.Mesh(),
    all: [game.me, opponent], owner: game.me, goalT: 0, by: 0, bvy: 0 });
  game.bpos.set(9.5, 0, 0); let goals = 0;
  game.scoreGoal = (team) => { assert.equal(team, 'B'); goals++; game.goalT = 2; game.owner = null; };
  game.kick(game.me, new THREE.Vector3(1, 0, 0), 14.5, 2.4);
  for (let i = 0; i < 90; i++) game.stepBall(1 / 60);
  assert.equal(goals, 1);
  assert.equal(game.ball.position.y, BALL_RADIUS + game.by);
});
test('dribble and tackle possession remain controlled by the existing game rules', () => {
  const { game } = setup();
  Object.assign(game, { physics: new SoccerPhysics(), ball: new THREE.Group(), ballMesh: new THREE.Mesh(), all: [game.me] });
  game.tackle();
  assert.equal(game.owner, game.me);
  game.me.root.rotation.y = Math.PI / 2;
  for (let i = 0; i < 20; i++) game.stepBall(1 / 60);
  assert.equal(game.owner, game.me); assert.equal(game.by, 0);
  assert(Math.abs(game.bpos.x - 0.5) < 0.02);
});
test('the game selects Yuka pursuit, support and goalkeeper arrival behaviors', () => {
  const { game, opponent } = setup();
  Object.assign(opponent, { role: 'fw', av: { animate() {} } });
  game.me.root.position.x = -6; opponent.root.position.x = 2;
  Object.assign(game, { all: [game.me, opponent], owner: null, aiSteering: new SoccerSteering(PITCH), t: 0 });
  game.bpos.set(4, 0, 0);
  game.aiSteering.sync(game.all, game.bpos, game.bvel); game.aiStep(opponent, 1 / 60);
  assert(game.aiSteering.agent(opponent).pursuit.active);
  game.owner = { team: 'R' };
  game.aiStep(opponent, 1 / 60);
  assert(game.aiSteering.agent(opponent).arrive.active);
  opponent.role = 'gk'; game.owner = null;
  game.aiStep(opponent, 1 / 60);
  assert(game.aiSteering.agent(opponent).arrive.active);
  assert(Number.isFinite(opponent.root.position.x));
});
