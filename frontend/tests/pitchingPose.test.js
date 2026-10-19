import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { posePitcher } from '../src/game/minigames/pitchingPose.js';

function pitcher(animal = false) {
  const root = new THREE.Group(), torso = new THREE.Group(), joints = {}, s = 1.6 / 22;
  root.add(torso);
  for (const name of ['head', 'armL', 'armR', 'legL', 'legR']) {
    const joint = new THREE.Group(); joints[name] = joint;
    (name.startsWith('leg') ? root : torso).add(joint);
  }
  for (const [name, side] of [['armL', -1], ['armR', 1]]) {
    joints[name].position.set(side * (animal ? 4.7 : 2.95) * s, (animal ? 11.6 : 9.25) * s, 0);
    const hand = new THREE.Group(); hand.position.y = -(animal ? 5.7 : 3.95) * s;
    joints[name].add(hand); joints[name === 'armL' ? 'handL' : 'handR'] = hand;
  }
  joints.head.position.y = (animal ? 12 : 10.2) * s;
  return { root, torso, joints };
}

test('windup visibly lifts the front leg, cocks the arm, releases and recovers', () => {
  const avatar = pitcher(); posePitcher(avatar, -1.3);
  const ready = avatar.joints.handR.getWorldPosition(new THREE.Vector3());
  posePitcher(avatar, -0.8);
  assert(avatar.joints.legL.rotation.x < -0.8); assert(avatar.torso.rotation.y < -0.4);
  posePitcher(avatar, -0.32);
  const cocked = avatar.joints.handR.getWorldPosition(new THREE.Vector3());
  assert(cocked.distanceTo(ready) > 0.15);
  const release = posePitcher(avatar, 0);
  assert(release.distanceTo(avatar.joints.handR.getWorldPosition(new THREE.Vector3())) < 1e-8);
  assert(avatar.root.position.z > -10.8);
  posePitcher(avatar, 0.22); assert(avatar.torso.rotation.x > 0.2);
  posePitcher(avatar, 1.5);
  assert(Math.abs(avatar.joints.legL.rotation.x) < 1e-6); assert.equal(avatar.root.position.z, -11);
});
test('motion is continuous and all hand positions remain finite for both character types', () => {
  for (const animal of [false, true]) {
    const avatar = pitcher(animal); let previous = posePitcher(avatar, -1.3);
    for (let t = -1.3; t <= 1; t += 1 / 120) {
      const hand = posePitcher(avatar, t);
      assert([hand.x, hand.y, hand.z].every(Number.isFinite));
      assert(hand.distanceTo(previous) < 0.06, `no frame jumps: animal=${animal}, time=${t}, distance=${hand.distanceTo(previous)}`);
      previous = hand;
    }
  }
});
