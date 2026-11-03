import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Villager } from '../src/game/npcs.js';
import { villagerUsesDetail } from '../src/game/villagerLod.js';

const context = new Proxy({}, {
  get: (object, key) => key in object ? object[key] : () => ({ addColorStop() {}, width: 1 }),
  set: (object, key, value) => (object[key] = value, true),
});
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => context }) };

test('villager LOD uses hysteresis around the detail boundary', () => {
  assert.equal(villagerUsesDetail(13, true), true);
  assert.equal(villagerUsesDetail(13, false), false);
  assert.equal(villagerUsesDetail(Infinity, true), false);
});

test('distant villagers use one proxy and restore their full avatar nearby', () => {
  const world = {
    scene: new THREE.Scene(),
    groundY: () => 0,
    addCollider() {},
  };
  const villager = new Villager(world, {
    name: 'test',
    look: { type: 'human', shirt: '#ffffff', pants: '#222222', skin: '#ffdcbf', hair: '#332211' },
  }, 0, 0, 0);
  let animations = 0;
  villager.av.animate = () => { animations++; };
  villager.av.root.rotation.y = 1.2;

  villager.update(1 / 60, 1, { x: 30, z: 0 });
  assert.equal(villager.lodProxy.visible, true);
  assert.equal(villager.lodProxy.material.customProgramCacheKey(), 'seoulisland-toon', 'proxy follows the curved world shader');
  assert.equal(villager.lodProxy.rotation.y, 0, 'faceted proxy stays fixed instead of appearing to spin');
  assert.ok(villager.lodParts.every((part) => !part.visible));
  assert.equal(animations, 0, 'hidden full avatar does no animation work');

  villager.update(1 / 60, 2, { x: 5, z: 0 });
  assert.equal(villager.lodProxy.visible, false);
  assert.ok(villager.lodParts.some((part) => part.visible));
  assert.equal(animations, 1);
});

test('disposing a distant villager removes its visible LOD proxy', () => {
  const world = {
    scene: new THREE.Scene(),
    groundY: () => 0,
    addCollider() {},
  };
  const host = {
    name: 'test host',
    tag: '#ffffff',
    look: { type: 'human', shirt: '#8b6b52', pants: '#15151b', skin: '#d9a36f', hair: '#c8bea3' },
  };
  const villager = new Villager(world, host, 4, 6, 0);

  villager.update(1 / 60, 1, { x: 40, z: 6 });
  assert.equal(villager.lodProxy.visible, true, 'precondition: the old host is using its distant proxy');

  villager.dispose();
  assert.equal(villager.av.root.parent, null);
  assert.equal(villager.lodProxy.parent, null, 'the replaced host must not leave an orphan proxy in the scene');
});
