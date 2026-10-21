import * as THREE from 'three';
import { toonMat } from '../toon.js';

export function createBat() {
  const bat = new THREE.Group();
  const part = (top, bottom, length, x, color) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 16), toonMat({ color }));
    mesh.rotation.z = -Math.PI / 2; mesh.position.x = x; mesh.castShadow = true; bat.add(mesh);
  };
  part(0.032, 0.028, 0.3, 0.12, '#805533');
  part(0.072, 0.032, 0.76, 0.65, '#d3a471');
  part(0.048, 0.048, 0.04, -0.05, '#654328');
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 8), toonMat({ color: '#d3a471' }));
  tip.position.x = 1.03; tip.scale.x = 0.35; bat.add(tip);
  return bat;
}

// Aim the avatar's single-joint arms at the two grip points, using its own proportions.
export function poseBat(avatar, bat, yaw, tilt) {
  avatar.root.updateMatrixWorld(true);
  // Keep the grip ahead of the chin; the raised barrel sits beside the head.
  const side = Math.sin(yaw) < 0 ? -1 : 1;
  const grip = new THREE.Vector3(side * 0.1 * Math.max(0, Math.sin(tilt)),
    Math.max(0.8, avatar.chestY(0.85)), avatar.frontZ() * 0.55 + 0.24);
  const placeBat = () => {
    const anchor = avatar.torso.localToWorld(grip.clone());
    bat.position.copy(bat.parent ? bat.parent.worldToLocal(anchor) : anchor);
    bat.rotation.set(0, yaw, tilt); bat.updateMatrixWorld(true);
  };
  placeBat();
  const head = avatar.joints.head, shape = avatar.P.head3;
  if (head && shape) {
    const intersectsHead = () => {
      // A capsule around the entire bat, padded beyond the skin for hair and small accessories.
      for (let i = 0; i <= 30; i++) {
        const p = head.worldToLocal(bat.localToWorld(new THREE.Vector3(-0.08 + i * 1.16 / 30, 0, 0)));
        p.y -= avatar.P.hc * avatar.s;
        const x = p.x / (shape[0] * avatar.s + 0.11);
        const y = p.y / (shape[1] * avatar.s + 0.11);
        const z = p.z / (shape[2] * avatar.s + 0.11);
        if (x * x + y * y + z * z < 1) return true;
      }
      return false;
    };
    // Move hands and bat together, then solve both arms against the corrected grip.
    for (let attempt = 0; attempt < 24 && intersectsHead(); attempt++) {
      grip.x += side * 0.025; placeBat();
    }
  }
  for (const [armName, grip] of [['armL', 0.015], ['armR', 0.15]]) {
    const arm = avatar.joints[armName];
    avatar.joints[armName === 'armL' ? 'elbowL' : 'elbowR']?.rotation.set(0, 0, 0); // 곧은 팔 기준으로 손을 맞춤
    const target = bat.localToWorld(new THREE.Vector3(grip, 0, 0));
    arm.parent.worldToLocal(target); target.sub(arm.position);
    const reach = target.length();
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), target.normalize());
    arm.scale.y = reach / Math.abs(avatar.P.hand * avatar.s);
  }
  avatar.root.updateMatrixWorld(true);
}
