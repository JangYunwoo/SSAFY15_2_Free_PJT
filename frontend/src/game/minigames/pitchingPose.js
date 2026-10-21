import * as THREE from 'three';

// Time is relative to release (0): set, knee lift, arm cock, stride, release, recovery.
const frames = [
  { t: -1.3, turn: 0.05, lean: 0, lift: 0, step: 0, right: [-0.6, -0.25, 1], left: [0.6, -0.25, 1] },
  { t: -0.8, turn: -0.55, lean: -0.05, lift: 0.95, step: -0.08, right: [-0.5, -0.1, 1], left: [0.5, -0.1, 1] },
  { t: -0.32, turn: -0.7, lean: -0.08, lift: 0.6, step: 0.02, right: [1, 0.15, -0.65], left: [0.1, 0.05, 1] },
  { t: 0, turn: 0.2, lean: 0.14, lift: 0.28, step: 0.32, right: [0.8, 0.35, 1], left: [0.65, -0.5, 0.65] },
  { t: 0.22, turn: 0.45, lean: 0.24, lift: 0.12, step: 0.43, right: [-0.3, -0.7, 1], left: [0.5, -0.75, 0.3] },
  { t: 0.85, turn: 0.05, lean: 0, lift: 0, step: 0, right: [-0.6, -0.25, 1], left: [0.6, -0.25, 1] },
];

export function posePitcher(avatar, seconds) {
  let a = frames[0], b = frames[0];
  for (let i = 1; i < frames.length; i++) {
    a = frames[i - 1]; b = frames[i];
    if (seconds <= b.t) break;
  }
  const k = THREE.MathUtils.smoothstep(seconds, a.t, b.t);
  const blend = (name) => THREE.MathUtils.lerp(a[name], b[name], k);
  const J = avatar.joints;
  avatar.root.position.set(0, 0.2 + blend('lift') * 0.035, -11 + blend('step'));
  avatar.root.rotation.y = 0;
  avatar.torso.position.y = 0; avatar.torso.rotation.set(blend('lean'), blend('turn'), 0);
  J.head.rotation.set(-blend('lean') * 0.5, -blend('turn'), 0);
  J.legL.rotation.set(-blend('lift'), 0, -0.06);
  J.legR.rotation.set(seconds > 0 && seconds < 0.5 ? 0.25 * Math.sin(seconds * Math.PI / 0.5) : 0, 0, 0.06);
  for (const e of [J.elbowL, J.elbowR]) e?.rotation.set(0, 0, 0); // 곧은 팔 기준 자세
  for (const [arm, name] of [[J.armR, 'right'], [J.armL, 'left']]) {
    const down = new THREE.Vector3(0, -1, 0);
    const from = new THREE.Quaternion().setFromUnitVectors(down, new THREE.Vector3().fromArray(a[name]).normalize());
    const to = new THREE.Quaternion().setFromUnitVectors(down, new THREE.Vector3().fromArray(b[name]).normalize());
    arm.scale.set(1, 1, 1);
    arm.quaternion.copy(from).slerp(to, k);
  }
  avatar.root.updateMatrixWorld(true);
  return J.handR.getWorldPosition(new THREE.Vector3());
}
