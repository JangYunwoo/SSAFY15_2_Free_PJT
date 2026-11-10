import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Villager, buildVillagers, footGroundY } from '../src/game/npcs.js';
import { adoptHostResident } from '../src/game/llmNpc.js';
import { interactionProximity } from '../src/game/interactionZone.js';
import { VILLAGER_LOD, villagerLodAt, villagerUsesDetail } from '../src/game/villagerLod.js';

const context = new Proxy({}, {
  get: (object, key) => key in object ? object[key] : () => ({ addColorStop() {}, width: 1 }),
  set: (object, key, value) => (object[key] = value, true),
});
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => context }) };

test('villager LOD uses hysteresis around the detail boundary', () => {
  assert.equal(villagerUsesDetail(56, true), true);
  assert.equal(villagerUsesDetail(56, false), false);
  assert.equal(villagerUsesDetail(Infinity, true), false);
  assert.equal(villagerLodAt(31, VILLAGER_LOD.NEAR), VILLAGER_LOD.NEAR);
  assert.equal(villagerLodAt(31, VILLAGER_LOD.MID), VILLAGER_LOD.MID);
});

test('villagers keep their full look up to 30m and stay recognizable until the distant tier', () => {
  assert.equal(villagerLodAt(14), VILLAGER_LOD.NEAR, 'a host 14m away (e.g. Haechi) is no longer a proxy');
  assert.equal(villagerLodAt(30), VILLAGER_LOD.NEAR);
  assert.equal(villagerLodAt(40, VILLAGER_LOD.MID), VILLAGER_LOD.MID);
  assert.equal(villagerLodAt(60, VILLAGER_LOD.MID), VILLAGER_LOD.FAR);
});

test('mid-distance villagers keep their avatar but drop shadows and throttle animation', () => {
  const world = { scene: new THREE.Scene(), groundY: () => 0, addCollider() {} };
  const villager = new Villager(world, {
    name: 'test',
    look: { type: 'human', shirt: '#ffffff', pants: '#222222', skin: '#ffdcbf', hair: '#332211' },
  }, 0, 0, 0);
  const shadowCasters = () => { let n = 0; villager.av.root.traverse((o) => { if (o.isMesh && o.castShadow) n++; }); return n; };
  const nearShadows = shadowCasters();
  let animations = 0;
  villager.av.animate = () => { animations++; };

  for (let i = 0; i < 15; i++) villager.update(1 / 60, i / 60, { x: 40, z: 0 });
  assert.equal(villager.lodProxy.visible, false);
  assert.ok(villager.lodParts.some((part) => part.visible));
  assert.equal(shadowCasters(), 0, 'no shadow casting in the mid tier');
  assert.ok(animations >= 2 && animations <= 4, `animation runs about 15 times a second (${animations} in 15 frames)`);

  villager.update(1 / 60, 1, { x: 5, z: 0 });
  assert.equal(shadowCasters(), nearShadows, 'shadows come back nearby');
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

  villager.update(1 / 60, 1, { x: 70, z: 0 });
  assert.equal(villager.lodProxy.visible, true);
  assert.equal(villager.lodProxy.material.customProgramCacheKey(), 'seoulisland-char', 'proxy uses the character shader (curved world, lit so it darkens at night)');
  assert.equal(villager.lodProxy.material.isMeshBasicMaterial, undefined, 'an unlit proxy glows at night');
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

  villager.update(1 / 60, 1, { x: 70, z: 6 });
  assert.equal(villager.lodProxy.visible, true, 'precondition: the old host is using its distant proxy');

  villager.dispose();
  assert.equal(villager.av.root.parent, null);
  assert.equal(villager.lodProxy.parent, null, 'the replaced host must not leave an orphan proxy in the scene');
});

test('minigame interaction follows the visible host instead of the entrance marker', () => {
  const item = { kind: 'minigame', game: 'bug', x: 0, z: 0, r: 1.6, label: 'start' };
  const world = {
    scene: new THREE.Scene(), villagers: [], interactables: [item], map: {},
    groundY: () => 0, canWalkUnder: () => true, addCollider() {},
  };

  buildVillagers(world);

  assert.equal(item.interactionAlsoAtHost, true);
  assert.equal(interactionProximity(item, item.hostSpot), 0);
  assert.equal(interactionProximity(item, { x: item.x, z: item.z }), 0, 'the existing minigame marker remains usable');
});

test('adopted minigame hosts ignore roaming schedules and remain at their entrance post', () => {
  const item = { kind: 'minigame', game: 'locks', x: 0, z: 0, r: 1.7, label: 'start' };
  const world = {
    scene: new THREE.Scene(), villagers: [], interactables: [item], map: {}, spawn: { x: 0, z: 0 },
    groundY: () => 0, canWalkUnder: () => true, addCollider() {}, removeCollider() {},
  };
  buildVillagers(world);
  const home = { ...item.hostSpot };
  const adopted = adoptHostResident(world, 'locks', {}, {
    life: () => ({ x: 50, z: 50, heading: 0, moving: false, anim: 'stand' }),
  });

  adopted.npc.update(1, 1, { x: 0, z: 0 });

  assert.equal(adopted.npc.x, home.x);
  assert.equal(adopted.npc.z, home.z);
  assert.equal(adopted.npc.av.root.visible, true);
});

test('adopted stage host keeps its stage height and dance instead of sinking to the ground', () => {
  const dance = (av, dt, t, base) => { av.root.position.y = base.y + 0.01; };
  const item = { kind: 'minigame', game: 'parade', x: 0, z: 3, r: 1.7, label: 'start', hostAt: { x: 0, z: 0, y: 0.5, face: 0, dance } };
  const world = {
    scene: new THREE.Scene(), villagers: [], interactables: [item], map: {}, spawn: { x: 0, z: 0 },
    groundY: () => 0, canWalkUnder: () => true, addCollider() {}, removeCollider() {},
  };
  buildVillagers(world);
  const adopted = adoptHostResident(world, 'parade', {});

  adopted.npc.update(0.016, 1, { x: 0, z: 2 });

  assert.ok(adopted.npc.av.root.position.y >= 0.5, `stage host stands on the stage (y=${adopted.npc.av.root.position.y})`);
});

test('villagers on a slope stand on the highest ground under their feet', () => {
  const world = { groundY: (x) => x * 0.5 };
  assert.ok(footGroundY(world, 0, 0) > 0, 'uphill side of the feet decides the height');
  assert.equal(footGroundY({}, 0, 0), 0);
});
