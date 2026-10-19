import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createBat, poseBat } from '../src/game/minigames/battingPose.js';

test('both hands remain attached to the grip throughout ready, contact and follow-through poses', () => {
  for (const animal of [false, true]) {
    const root = new THREE.Group(), torso = new THREE.Group(), joints = {};
    root.add(torso); root.position.set(-0.95, 0, 0.35); root.rotation.y = Math.PI / 2;
    const handLength = animal ? 5.7 : 3.95, s = 1.7 / 22;
    for (const [name, side] of [['armL', -1], ['armR', 1]]) {
      const arm = new THREE.Group(), hand = new THREE.Group();
      arm.position.set(side * (animal ? 4.7 : 2.95) * s, (animal ? 11.6 : 9.25) * s, 0);
      hand.position.y = -handLength * s; arm.add(hand); torso.add(arm);
      joints[name] = arm; joints[name === 'armL' ? 'handL' : 'handR'] = hand;
    }
    const avatar = { root, torso, joints, P: { hand: -handLength }, s, chestY: () => 0.8, frontZ: () => animal ? 0.41 : 0.19 };
    const scene = new THREE.Scene(), bat = createBat(); scene.add(root, bat);
    for (const [yaw, tilt] of [[-1.6, 0.9], [0, 0.06], [2.66, 0.06]]) {
      poseBat(avatar, bat, yaw, tilt);
      for (const [name, x] of [['handL', 0.015], ['handR', 0.15]]) {
        const hand = joints[name].getWorldPosition(new THREE.Vector3());
        const grip = bat.localToWorld(new THREE.Vector3(x, 0, 0));
        assert(hand.distanceTo(grip) < 1e-6, `${name} stays on the bat`);
      }
    }
  }
});

test('the complete bat clears human and animal heads throughout the full swing', () => {
  const proportions = [
    { arm: [2.95, 9.25], head: 10.2, hc: 5.9, head3: [5.9, 5.5, 5.4], hand: -3.95, bodyD: 2.3 },
    { arm: [4.7, 11.6], head: 12, hc: 5, head3: [5.2, 4.95, 4.95], hand: -5.7, bodyD: 3.9 },
  ];
  for (const P of proportions) {
    const root = new THREE.Group(), torso = new THREE.Group(), joints = {}, s = 1.7 / 22;
    root.add(torso); root.position.set(-0.95, 0, 0.35); root.rotation.y = Math.PI / 2;
    torso.position.y = 0.02;
    const head = new THREE.Group(); head.position.y = P.head * s; head.rotation.x = 0.08;
    torso.add(head); joints.head = head;
    for (const [name, side] of [['armL', -1], ['armR', 1]]) {
      const arm = new THREE.Group(), hand = new THREE.Group();
      arm.position.set(side * P.arm[0] * s, P.arm[1] * s, 0);
      hand.position.y = P.hand * s; arm.add(hand); torso.add(arm);
      joints[name] = arm; joints[name === 'armL' ? 'handL' : 'handR'] = hand;
    }
    const avatar = { root, torso, joints, P, s, chestY: () => 0.8, frontZ: () => P.bodyD * s };
    const scene = new THREE.Scene(), bat = createBat(); scene.add(root, bat);
    for (let i = 0; i <= 80; i++) {
      const yaw = -1.6 + i * 4.26 / 80;
      const contact = Math.max(0, Math.min(1, (yaw + 1.6) / 1.6));
      poseBat(avatar, bat, yaw, THREE.MathUtils.lerp(0.9, 0.06, contact));
      bat.traverse((mesh) => {
        if (!mesh.geometry) return;
        const positions = mesh.geometry.attributes.position;
        for (let v = 0; v < positions.count; v++) {
          const p = head.worldToLocal(mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(positions, v)));
          p.y -= P.hc * s;
          const distance = (p.x / (P.head3[0] * s + 0.025)) ** 2
            + (p.y / (P.head3[1] * s + 0.025)) ** 2 + (p.z / (P.head3[2] * s + 0.025)) ** 2;
          assert(distance >= 1, `bat intersects head at yaw ${yaw}`);
        }
      });
      for (const [hand, x] of [['handL', 0.015], ['handR', 0.15]]) {
        assert(joints[hand].getWorldPosition(new THREE.Vector3()).distanceTo(bat.localToWorld(new THREE.Vector3(x, 0, 0))) < 1e-6);
      }
    }
  }
});
