import test from 'node:test';
import assert from 'node:assert/strict';
import { REMOTE_LOD, remoteAnimationInterval, remoteLodAt } from '../src/game/remoteLod.js';

test('remote LOD keeps nearby residents detailed and replaces distant residents', () => {
  assert.equal(remoteLodAt(20, 60), REMOTE_LOD.NEAR);
  assert.equal(remoteLodAt(40, 60), REMOTE_LOD.MID);
  assert.equal(remoteLodAt(70, 60), REMOTE_LOD.FAR);
});

test('low FPS tightens detail distances for crowded scenes', () => {
  assert.equal(remoteLodAt(15, 60), REMOTE_LOD.NEAR);
  assert.equal(remoteLodAt(15, 30), REMOTE_LOD.MID);
  assert.equal(remoteLodAt(35, 30), REMOTE_LOD.FAR);
  assert.equal(remoteLodAt(15, 0), REMOTE_LOD.NEAR);
});

test('animation cadence drops by LOD tier', () => {
  assert.equal(remoteAnimationInterval(REMOTE_LOD.NEAR), 0);
  assert.equal(remoteAnimationInterval(REMOTE_LOD.MID), 1 / 20);
  assert.equal(remoteAnimationInterval(REMOTE_LOD.FAR), 1 / 8);
});
