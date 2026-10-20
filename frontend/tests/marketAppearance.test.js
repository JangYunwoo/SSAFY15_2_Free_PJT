import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { latestAppearances, MarketAppearance } from '../src/game/marketAppearance.js';
import { toonMat } from '../src/game/toon.js';

test('server application time picks one appearance per category and suspended newest does not fall back to an older file', () => {
  const result = latestAppearances([
    { id: 'old', category: 'VEHICLE', appliedAt: '2026-10-20T00:00:00Z', designVersionId: 'old', designUsable: true },
    { id: 'new', category: 'VEHICLE', appliedAt: '2026-10-20T01:00:00Z', designVersionId: 'suspended', designUsable: false },
    { id: 'hat', category: 'ACCESSORY', appliedAt: '2026-10-20T00:00:00Z', designVersionId: 'hat' },
  ]);
  assert.equal(result.get('VEHICLE').designVersionId, 'suspended'); assert.equal(result.get('VEHICLE').designUsable, false);
  assert.equal(result.size, 2);
});

test('applying models changes appearance only and account clear restores the base car and removes hats and chair collision', () => {
  const base = new THREE.Group(), root = new THREE.Group(); root.add(base);
  const car = { root, body: base, wheels: [{ visible: true }], tpl: { physics: { maxSpeed: 11 }, size: { width: 1.5 } }, setBody(obj) { this.body.removeFromParent(); this.body = obj; root.add(obj); } };
  const avatar = { hc: 6, s: 0.1, joints: { head: new THREE.Group() }, hatRoot: new THREE.Group() };
  const interior = { kind: 'home', scene: new THREE.Scene(), avatar: { ...avatar, joints: { head: new THREE.Group() } } };
  const physics = JSON.stringify(car.tpl);
  const manager = new MarketAppearance(() => ({ owner: 'A', car, avatar, interior })); manager.owner = 'A';
  for (const category of ['VEHICLE', 'FURNITURE', 'ACCESSORY']) manager.models.set(category, new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial()));
  manager.render(); assert.notEqual(car.body, base); assert.equal(car.wheels[0].visible, false);
  assert.equal(avatar.hatRoot.visible, false);
  assert.equal(avatar.joints.head.children.length, 1); assert.equal(interior.avatar.joints.head.children.length, 1);
  assert.ok(interior.marketCollider); assert.equal(interior.scene.children.length, 1);
  manager.render(); assert.equal(avatar.joints.head.children.length, 1); assert.equal(interior.scene.children.length, 1);
  assert.equal(JSON.stringify(car.tpl), physics);
  manager.clear(); assert.equal(car.body, base); assert.equal(car.wheels[0].visible, true);
  assert.equal(interior.scene.children.length, 0); assert.equal(avatar.joints.head.children.length, 0); assert.equal(interior.marketCollider, null);
  assert.equal(avatar.hatRoot.visible, true);
  assert.equal(JSON.stringify(car.tpl), physics);
});

test('clearing a GLTF appearance disposes its own map but never the world shared gradient texture', () => {
  const map = new THREE.Texture(), material = toonMat({ map }), geometry = new THREE.BoxGeometry();
  let ownDisposed = 0, sharedDisposed = 0, geometryDisposed = 0;
  map.addEventListener('dispose', () => ownDisposed++);
  material.gradientMap.addEventListener('dispose', () => sharedDisposed++);
  geometry.addEventListener('dispose', () => geometryDisposed++);
  const manager = new MarketAppearance(() => ({ car: { body: null } }));
  manager.models.set('FURNITURE', new THREE.Mesh(geometry, material));
  manager.clear(); assert.equal(ownDisposed, 1); assert.equal(geometryDisposed, 1); assert.equal(sharedDisposed, 0);
});

test('fresh suspended server state removes an existing appearance and never fetches its artifact', async () => {
  const base = new THREE.Group(), root = new THREE.Group(); root.add(base);
  const car = { root, body: base, wheels: [{ visible: true }], setBody(obj) { this.body.removeFromParent(); this.body = obj; root.add(obj); } };
  const manager = new MarketAppearance(() => ({ owner: 'A', car })); manager.owner = 'A';
  manager.models.set('VEHICLE', new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  manager.render(); assert.notEqual(car.body, base);
  let fetches = 0; globalThis.fetch = async () => { fetches++; throw new Error('must not fetch a suspended model'); };
  await manager.refresh('A', [{ id: 'target', category: 'VEHICLE', designVersionId: 'version', designUsable: false, appliedAt: '2026-10-20T00:00:00Z' }]);
  assert.equal(fetches, 0); assert.equal(car.body, base); assert.equal(car.wheels[0].visible, true); assert.equal(manager.models.size, 0);
});

test('upstream shirt templates attach to the torso independently of the hat slot and are removed on logout', () => {
  const targets = latestAppearances([
    { id: 'hat', templateId: 'hat-v1', category: 'ACCESSORY', designVersionId: 'hat' },
    { id: 'top', templateId: 'top-v1', category: 'ACCESSORY', designVersionId: 'shirt' },
  ]);
  assert.equal(targets.get('TOP').designVersionId, 'shirt');
  assert.equal(targets.get('ACCESSORY').designVersionId, 'hat');
  const avatar = { torso: new THREE.Group(), P: { bodyW: 2.75, bodyY: [5, 11.6] }, s: 0.06, frontZ: () => 0.2 };
  const manager = new MarketAppearance(() => ({ owner: 'A', car: {}, avatar })); manager.owner = 'A';
  manager.models.set('TOP', new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.2), new THREE.MeshBasicMaterial()));
  manager.render(); assert.equal(avatar.torso.children.length, 1);
  assert.ok(avatar.torso.children[0].position.z > avatar.frontZ());
  manager.clear(); assert.equal(avatar.torso.children.length, 0);
});
