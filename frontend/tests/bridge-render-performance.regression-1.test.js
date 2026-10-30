// Regression: ISSUE-002 — Han bridge midpoint frame drops
// Found by /qa on 2026-10-29
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SeoulMap } from '../src/game/seoulMap.js';
import { buildBridges } from '../src/game/city.js';

test('large bridges are separate cullable meshes and thin details skip the shadow pass', () => {
  const map = new SeoulMap();
  const world = {
    scene: new THREE.Scene(),
    terrain: { heightAt: () => 0 },
    roadBridges: { bridges: [] },
    glowSpots: [],
    addCollider() {},
  };

  buildBridges(world, map);

  const names = new Set(map.bridgeInfo.map((bridge) => bridge.name));
  assert.ok(world.bridgeMeshes?.length >= names.size * 2, 'deck and detail meshes are registered per bridge');
  for (const name of names) {
    const meshes = world.bridgeMeshes.filter((mesh) => mesh.userData.bridgeName === name);
    assert.ok(meshes.some((mesh) => mesh.userData.bridgePart === 'deck'), `${name}: separate deck mesh`);
    const detail = meshes.find((mesh) => mesh.userData.bridgePart === 'detail');
    assert.ok(detail, `${name}: separate detail mesh`);
    assert.equal(detail.userData.shadowSet, true, `${name}: detail shadow scan is disabled`);
    assert.equal(detail.castShadow, false, `${name}: thin details skip the shadow-map draw`);
  }
});
