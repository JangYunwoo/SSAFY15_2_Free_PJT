import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SoccerPhysics, BALL_RADIUS, PITCH } from '../src/game/minigames/soccerPhysics.js';

function simulation({ x = 0, z = 0, vx = 0, vz = 0, height = 0, vy = 0 } = {}) {
  const physics = new SoccerPhysics();
  const state = { position: { x, z }, velocity: { x: vx, z: vz }, height, verticalVelocity: vy };
  return { physics, state, step(dt = 1 / 60, players = []) {
    const next = physics.step(dt, state, players);
    state.position = { x: next.x, z: next.z }; state.velocity = { x: next.vx, z: next.vz };
    state.height = next.height; state.verticalVelocity = next.vy;
    assert(Object.values(next).filter((v) => typeof v === 'number').every(Number.isFinite));
    return next;
  } };
}

test('a dropped ball bounces and settles on the turf', () => {
  const sim = simulation({ height: 2 }); let bounced = false;
  for (let i = 0; i < 240; i++) { const p = sim.step(); if (i > 15 && p.vy > 0.5) bounced = true; }
  assert(bounced); assert(sim.state.height < 0.02);
});
test('a rolling pass slows down', () => {
  const sim = simulation({ vx: 8 });
  for (let i = 0; i < 60; i++) sim.step();
  assert(sim.state.position.x > 1); assert(Math.abs(sim.state.velocity.x) < 5);
});
test('a fast ball bounces off the sideline without tunnelling', () => {
  const sim = simulation({ z: 6, vz: 20 }); let rebounded = false;
  for (let i = 0; i < 30; i++) { const p = sim.step(1 / 30); assert(p.z < PITCH.halfWidth); if (p.vz < 0) rebounded = true; }
  assert(rebounded);
});
test('goalposts and crossbars reflect shots', () => {
  for (const shot of [{ x: 9, z: 1.7, vx: 15 }, { x: 10, z: 0, vx: 15, height: 1.1 }]) {
    const sim = simulation(shot); let reflected = false;
    for (let i = 0; i < 24; i++) if (sim.step().vx < -1) reflected = true;
    assert(reflected, `shot should hit the goal frame: ${JSON.stringify(shot)}`);
  }
});
test('an on-target shot crosses the goal line and stays in the net', () => {
  const sim = simulation({ x: 9, vx: 15 }); let crossed = false;
  for (let i = 0; i < 80; i++) {
    const p = sim.step(); if (p.x > PITCH.halfLength + BALL_RADIUS) crossed = true;
    assert(p.x < PITCH.halfLength + PITCH.goalDepth + 0.05);
  }
  assert(crossed);
});
test('player colliders deflect a loose ball but respect kick cooldown', () => {
  for (const cd of [0, 1]) {
    const sim = simulation({ x: -2, vx: 10 }); let reflected = false;
    const player = { cd, root: { position: { x: 0, z: 0 }, rotation: { y: 0 } } };
    for (let i = 0; i < 30; i++) if (sim.step(1 / 60, [player]).vx < -1) reflected = true;
    assert.equal(reflected, cd === 0);
  }
});
test('fixed stepping keeps ball travel consistent at 30 and 120 fps', () => {
  const a = simulation({ vx: 8, vy: 3 }), b = simulation({ vx: 8, vy: 3 });
  for (let i = 0; i < 30; i++) a.step(1 / 30);
  for (let i = 0; i < 120; i++) b.step(1 / 120);
  assert(Math.abs(a.state.position.x - b.state.position.x) < 0.05);
});
test('kickoff resets residual spin, motion and accumulated time', () => {
  const sim = simulation({ x: 4, vx: 8, vy: 3 }); sim.step(); sim.physics.reset();
  assert.equal(sim.physics.ball.position.x, 0); assert.equal(sim.physics.ball.position.y, BALL_RADIUS);
  assert.equal(sim.physics.ball.velocity.length(), 0); assert.equal(sim.physics.ball.angularVelocity.length(), 0);
  assert.equal(sim.physics.world.accumulator, 0);
});
