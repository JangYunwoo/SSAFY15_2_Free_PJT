import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { batchStaticAvatarMeshes } from '../src/game/avatarMeshBatch.js';

const ctx2d = new Proxy({}, { get: (target, key) => key in target ? target[key] : () => ({ addColorStop() {}, width: 1 }), set: (target, key, value) => { target[key] = value; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, npcLook } = await import('../src/game/character.js');

function avatarWith(meshes, protectedMesh = null) {
  const root = new THREE.Group();
  for (const mesh of meshes) root.add(mesh);
  return { root, meshes, protectedMesh };
}

function mesh(material, x, part = 'body') {
  const item = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  item.position.x = x;
  item.userData.part = part;
  return item;
}

test('same joint, material, and part are combined without changing their bounds', () => {
  const material = new THREE.MeshBasicMaterial({ color: '#336699' });
  const left = mesh(material, -2), right = mesh(material, 2);
  const avatar = avatarWith([left, right]);
  avatar.root.updateMatrixWorld(true);
  const before = new THREE.Box3().setFromObject(avatar.root);

  const stats = batchStaticAvatarMeshes(avatar);
  avatar.root.updateMatrixWorld(true);
  const after = new THREE.Box3().setFromObject(avatar.root);

  assert.deepEqual(stats, { before: 2, after: 1, batches: 1, merged: 1 });
  assert.equal(avatar.meshes.length, 2, 'logical appearance pieces stay available');
  assert.ok(avatar.meshes.every((item) => item.visible && !item.layers.isEnabled(0)));
  const rendered = avatar.root.children.find((item) => item.userData.avatarBatch);
  assert.ok(rendered?.visible);
  assert.deepEqual(after.min.toArray(), before.min.toArray());
  assert.deepEqual(after.max.toArray(), before.max.toArray());
  assert.equal(rendered.userData.avatarBatchPart, 'body');
});

test('joint, material, part, dynamic reference, and painted surfaces remain separate', () => {
  const material = new THREE.MeshBasicMaterial({ color: '#336699' });
  const otherMaterial = new THREE.MeshBasicMaterial({ color: '#336699' });
  const protectedMesh = mesh(material, 0);
  const painted = mesh(material, 1); painted.userData.hairPaint = true;
  const otherPart = mesh(material, 2, 'hat');
  const otherMat = mesh(otherMaterial, 3);
  const otherJoint = new THREE.Group();
  const jointMesh = mesh(material, 4); otherJoint.add(jointMesh);
  const avatar = avatarWith([protectedMesh, painted, otherPart, otherMat]);
  avatar.root.add(otherJoint); avatar.meshes.push(jointMesh);

  const stats = batchStaticAvatarMeshes(avatar);

  assert.equal(stats.merged, 0);
  assert.equal(avatar.meshes.length, 5);
  assert.equal(protectedMesh.parent, avatar.root);
  assert.equal(jointMesh.parent, otherJoint);
});

test('representative player and NPC looks reduce close-range draw submissions', () => {
  const looks = [
    defaultLook(),
    { ...defaultLook(), gender: 'f', hairStyle: 'long' },
    npcLook({ type: 'cat' }),
  ];
  for (const look of looks) {
    const avatar = new Avatar(look);
    assert.ok(avatar.meshBatch.merged >= 10, `${look.type}/${look.hairStyle}: ${JSON.stringify(avatar.meshBatch)}`);
    assert.equal(avatar.meshBatch.before, avatar.meshes.length);
    for (const joint of Object.values(avatar.joints)) assert.ok(joint.parent, 'animated joint hierarchy remains attached');
  }
});
