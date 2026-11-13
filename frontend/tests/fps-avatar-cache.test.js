import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AvatarCache, cloneAvatar, lookKey, syncAvatarFromTemplate } from '../src/game/fps/avatar-cache.js';
import { animateFpsAvatar } from '../src/game/fps/avatar-pose.js';

const ctx2d = new Proxy({}, { get: (target, key) => key in target ? target[key] : () => ({ addColorStop() {}, width: 1 }), set: (target, key, value) => { target[key] = value; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook } = await import('../src/game/character.js');

test('cached avatars build once per look and clone with shared geometry but separate nodes', () => {
  let built = 0;
  class Counting extends Avatar { constructor(...args) { super(...args); built++; } }
  const cache = new AvatarCache(Counting, { height: 1.8 }), look = defaultLook();
  const a = cache.create(look), b = cache.create(look), other = cache.create({ ...look, type: look.type === 'human' ? 'animal' : 'human' });
  assert.equal(built, 2);
  assert.ok(a instanceof Avatar && b instanceof Avatar && other instanceof Avatar);
  assert.notEqual(a.root, b.root);
  assert.notEqual(a.joints.head, b.joints.head);
  assert.equal(a.meshes.length, b.meshes.length);
  assert.equal(a.meshes[0].geometry, b.meshes[0].geometry);
  assert.equal(a.meshes[0].material, b.meshes[0].material);
  // Every joint and mesh points into the clone's own tree.
  const nodes = new Set(); a.root.traverse(node => nodes.add(node));
  assert.ok(Object.values(a.joints).every(joint => nodes.has(joint)));
  assert.ok(a.meshes.every(mesh => nodes.has(mesh)));
  assert.ok(nodes.has(a.torso));
  // Animating one clone leaves the other and the template untouched.
  animateFpsAvatar(a, { stance: 'crouched', yaw: 0, pitch: 0, vx: 0, vz: 0 }, .1, 1);
  assert.ok(a.fpsPose && !b.fpsPose);
  const template = cache.templates.get(lookKey(look));
  assert.equal(template.root.parent, null);
  assert.ok(!template.fpsPose);
  assert.ok(Math.abs(b.torso.rotation.x - template.torso.rotation.x) < 1e-9);
  assert.ok(Math.abs(a.torso.rotation.x - template.torso.rotation.x) > 1e-6);
});

test('late template texture swaps reach clones until the sync window ends', () => {
  const template = new Avatar(defaultLook(), { height: 1.8 });
  const source = template.meshes[0], late = new THREE.MeshBasicMaterial();
  source.visible = false;
  const clone = cloneAvatar(template, 0), index = template.meshes.indexOf(source);
  assert.equal(clone.meshes[index].visible, false);
  source.material = late; source.visible = true;
  syncAvatarFromTemplate(clone, 10);
  assert.equal(clone.meshes[index].material, late);
  assert.equal(clone.meshes[index].visible, true);
  syncAvatarFromTemplate(clone, 1e9);
  assert.equal(clone.templateSync, null);
});

test('look keys are stable value keys', () => {
  assert.equal(lookKey(undefined), '{}');
  assert.equal(lookKey({ a: 1 }), lookKey({ a: 1 }));
});
