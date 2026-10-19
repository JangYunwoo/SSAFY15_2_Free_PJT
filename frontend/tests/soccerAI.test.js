import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { SoccerSteering } from '../src/game/minigames/soccerAI.js';
import { PITCH } from '../src/game/minigames/soccerPhysics.js';

const player = (x = 0, z = 0, team = 'B') => {
  const root = new THREE.Group(); root.position.set(x, 0, z);
  return { root, vel: new THREE.Vector3(), yaw: 0, role: 'df', team };
};

test('arrival reaches a support position and slows to a stop', () => {
  const p = player(), ai = new SoccerSteering(PITCH), target = { x: 5, z: 2 };
  for (let i = 0; i < 360; i++) {
    ai.sync([p], target, { x: 0, z: 0 }); ai.move(p, target, 4.4, false, 1 / 60);
    assert(p.vel.length() <= 4.4 + 1e-6);
  }
  assert(Math.hypot(p.root.position.x - 5, p.root.position.z - 2) < 0.2);
  assert(p.vel.length() < 0.05);
});
test('pursuit leads a moving ball instead of heading only to its current position', () => {
  const p = player(), ai = new SoccerSteering(PITCH);
  ai.sync([p], { x: 5, z: 0 }, { x: 0, z: 5 }); ai.move(p, { x: 0, z: 0 }, 5.4, true, 1 / 60);
  assert(p.vel.x > 0); assert(p.vel.z / p.vel.x > 0.1);
});
test('prediction uses the dribbler velocity while the ball is held', () => {
  const p = player(), owner = player(4, 0, 'R'), ai = new SoccerSteering(PITCH);
  owner.vel.set(0, 0, -3);
  ai.sync([p, owner], { x: 4, z: 0 }, { x: 0, z: 15 }, owner);
  assert.equal(ai.ball.velocity.z, -3);
});
test('teammates spread apart but opponents remain reachable', () => {
  for (const team of ['B', 'R']) {
    const p = player(), neighbor = player(0, 0.5, team), ai = new SoccerSteering(PITCH);
    ai.sync([p, neighbor], { x: 4, z: 0 }, { x: 0, z: 0 });
    ai.move(p, { x: 4, z: 0 }, 4, false, 1 / 60);
    if (team === 'B') assert(p.vel.z < 0);
    else assert.equal(p.vel.z, 0);
  }
});
test('players stay inside the pitch and a zero-duration frame is safe', () => {
  const p = player(10.6, 6.6), ai = new SoccerSteering(PITCH);
  for (let i = 0; i < 120; i++) {
    ai.sync([p], { x: 30, z: 30 }, { x: 5, z: 5 }); ai.move(p, { x: 30, z: 30 }, 5.4, true, 1 / 60);
    assert(p.root.position.x <= 10.7); assert(p.root.position.z <= 6.7);
  }
  ai.move(p, { x: 0, z: 0 }, 5.4, false, 0);
  assert(Number.isFinite(p.vel.x));
});
test('kickoff clears previous steering state', () => {
  const p = player(), ai = new SoccerSteering(PITCH);
  ai.move(p, { x: 5, z: 0 }, 4, false, 1 / 60);
  const old = ai.agent(p);
  p.root.position.set(-6, 0, 2); p.vel.set(0, 0, 0);
  ai.reset([p], { x: 0, z: 0 }, { x: 0, z: 0 });
  assert.notEqual(ai.agent(p), old);
  assert.equal(ai.proxies.get(p).position.x, -6);
});
