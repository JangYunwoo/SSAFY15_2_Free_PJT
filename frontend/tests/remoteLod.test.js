import test from 'node:test';
import assert from 'node:assert/strict';
import { REMOTE_LOD, REMOTE_PROXY_DISTANCE, remoteAnimationInterval, remoteCrowdLod, remoteCrowdPlan, remoteLodAt, remoteTransformInterval } from '../src/game/remoteLod.js';

test('remote LOD keeps nearby residents detailed and replaces distant residents', () => {
  assert.equal(remoteLodAt(20, 60), REMOTE_LOD.NEAR);
  assert.equal(remoteLodAt(40, 60), REMOTE_LOD.MID);
  assert.equal(remoteLodAt(70, 60), REMOTE_LOD.FAR);
});

test('low FPS tightens animation detail without showing the proxy nearby', () => {
  assert.equal(remoteLodAt(15, 60), REMOTE_LOD.NEAR);
  assert.equal(remoteLodAt(15, 30), REMOTE_LOD.MID);
  assert.equal(remoteLodAt(35, 30), REMOTE_LOD.MID);
  assert.equal(remoteLodAt(REMOTE_PROXY_DISTANCE + 1, 60), REMOTE_LOD.FAR);
  assert.equal(remoteLodAt(REMOTE_PROXY_DISTANCE + 1, 30), REMOTE_LOD.FAR);
  assert.equal(remoteLodAt(15, 0), REMOTE_LOD.NEAR);
});

test('crowd budgets demote nearby avatars only to mid detail', () => {
  assert.equal(remoteCrowdLod(REMOTE_LOD.NEAR, false), REMOTE_LOD.MID);
  assert.equal(remoteCrowdLod(REMOTE_LOD.MID, false), REMOTE_LOD.MID);
  assert.equal(remoteCrowdLod(REMOTE_LOD.FAR, false), REMOTE_LOD.FAR);
  assert.equal(remoteCrowdLod(REMOTE_LOD.NEAR, true), REMOTE_LOD.NEAR);
});

test('animation cadence drops by LOD tier', () => {
  assert.equal(remoteAnimationInterval(REMOTE_LOD.NEAR), 0);
  assert.equal(remoteAnimationInterval(REMOTE_LOD.MID), 1 / 20);
  assert.equal(remoteAnimationInterval(REMOTE_LOD.FAR), 1 / 8);
});

test('render transforms use the same near, mid, and far cadence without changing network intake', () => {
  assert.equal(remoteTransformInterval(REMOTE_LOD.NEAR), 0);
  assert.equal(remoteTransformInterval(REMOTE_LOD.MID), 1 / 20);
  assert.equal(remoteTransformInterval(REMOTE_LOD.FAR), 1 / 8);
});

test('crowds cap detailed residents by FPS while preserving immediate neighbours', () => {
  const entries = Array.from({ length: 15 }, (_, i) => ({ id: `p${i}`, distance: i + 1 }));
  const normal = remoteCrowdPlan(entries, 60);
  const slow = remoteCrowdPlan(entries, 30);
  assert.equal([...normal.values()].filter((x) => x.detailed).length, 6);
  assert.equal([...slow.values()].filter((x) => x.detailed).length, 3);
  assert.equal(normal.get('p14').detailed, false);

  const packed = remoteCrowdPlan(entries.map((entry) => ({ ...entry, distance: 2 })), 30);
  assert.equal([...packed.values()].filter((x) => x.detailed).length, 5, 'only two extra immediate neighbours may exceed the low-FPS budget');
});

test('small groups keep every resident detailed', () => {
  const plan = remoteCrowdPlan([{ id: 'a', distance: 5 }, { id: 'b', distance: 20 }], 30);
  assert.ok([...plan.values()].every((x) => x.detailed));
});
