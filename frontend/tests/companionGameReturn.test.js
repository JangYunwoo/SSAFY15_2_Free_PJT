import test from 'node:test';
import assert from 'node:assert/strict';
import { companionGameReturnSpot, shouldKeepCompanionSession } from '../src/game/companionGameReturn.js';

test('game return places the companion beside, never on top of, the player', () => {
  const spot = companionGameReturnSpot({ x: 10, z: 20 }, point => point);
  assert.deepEqual(spot, { x: 11.55, z: 21.1 });
  assert.ok(Math.hypot(spot.x - 10, spot.z - 20) >= 0.8);
});

test('blocked first return point tries the next safe entrance-side position', () => {
  const spot = companionGameReturnSpot({ x: 0, z: 0 }, point => point.x > 0 ? { x: 0, z: 0 } : point);
  assert.deepEqual(spot, { x: -1.55, z: 1.1 });
});

test('invalid player or unavailable safe positions leave the NPC where it is', () => {
  assert.equal(companionGameReturnSpot(null, point => point), null);
  assert.equal(companionGameReturnSpot({ x: 0, z: 0 }, () => null), null);
});

test('silent companion keeps checking after returning from a game so following resumes on the island', () => {
  const silent = { sessionId: 'nahyun', silent: true };
  assert.equal(shouldKeepCompanionSession({ enabled: true, session: silent, mode: 'mini', online: true }), true);
  assert.equal(shouldKeepCompanionSession({ enabled: true, session: silent, mode: 'world', online: true }), true);
  assert.equal(shouldKeepCompanionSession({ enabled: true, session: { sessionId: 'normal' }, mode: 'world', online: true }), false);
  assert.equal(shouldKeepCompanionSession({ enabled: true, session: silent, mode: 'world', online: false }), false);
});
