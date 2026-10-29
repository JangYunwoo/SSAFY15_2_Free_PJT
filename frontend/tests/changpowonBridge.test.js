import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SeoulMap, LANDMARKS } from '../src/game/seoulMap.js';
import { ARCH, archY } from '../src/game/changpowonGarden.js';
import { HILL_H } from '../src/game/licenseHill.js';
import { buildChangpowonGarden } from '../src/game/changpowonScene.js';

test('창포원 다리의 보행 높이는 상판을 따르고 다리 밖은 기존 층을 유지한다', () => {
  const map = new SeoulMap();
  const world = {
    map, scene: new THREE.Scene(), water: { material: new THREE.MeshBasicMaterial() },
    walkRects: [], addCollider() {}, groundY: () => HILL_H,
    levelY: (x, z, y) => y + 10,
  };
  buildChangpowonGarden({ world, map, l: LANDMARKS.find((l) => l.id === 'changpowon'), tree() {} });
  // railway.js uses levelY as the fallback for the walking surface.
  for (const z of [ARCH.z0, -135, ARCH.z1]) {
    const expected = HILL_H + archY(ARCH.x, z);
    assert.equal(world.groundY(ARCH.x, z), expected);
    assert.equal(world.levelY(ARCH.x, z, HILL_H), expected);
  }
  assert.equal(world.levelY(ARCH.x + ARCH.hw + 0.1, -135, 3), 13);
  assert.equal(world.levelY(ARCH.x, ARCH.z1 + 0.1, 3), 13);
});
