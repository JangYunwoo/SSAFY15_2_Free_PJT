import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHealPack } from '../src/game/fps/heal-pack.js';
import { createFarmScarecrow } from '../src/game/scarecrow.js';

test('heal pack has a grounded case, carrying handle and medical cross', () => {
  const pack = createHealPack();
  const bounds = new THREE.Box3().setFromObject(pack);
  assert.ok(Math.abs(bounds.min.y) < .01);
  assert.ok(bounds.max.y > .45);
  for (const name of ['case', 'handle', 'cross-horizontal', 'cross-vertical']) assert.ok(pack.getObjectByName(name));
});

test('farm scarecrow retains its original parts and can be scaled to a training target', () => {
  const target = createFarmScarecrow();
  assert.deepEqual(target.children.map(part => part.name), ['post', 'arms', 'body', 'head', 'hat']);
  target.scale.setScalar(1.8 / 2.61);
  const bounds = new THREE.Box3().setFromObject(target);
  assert.ok(Math.abs(bounds.min.y) < .01);
  assert.ok(Math.abs(bounds.max.y - 1.8) < .01);
});
