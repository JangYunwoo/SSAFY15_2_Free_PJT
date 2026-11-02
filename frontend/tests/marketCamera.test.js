import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MARKET_CAMERAS, marketCameraPose } from '../src/game/marketCamera.js';
import { MARKET_HALF, MARKET_WALL } from '../src/game/marketNavigation.js';

test('single-floor market offers follow and wide views only', () => {
  assert.deepEqual(MARKET_CAMERAS.map(({ id }) => id), ['close', 'wide']);
  assert(!MARKET_CAMERAS.some(({ label, description }) => /층|2층/.test(label + description)));
});

test('wide view fits the whole hall in landscape and portrait', () => {
  for (const aspect of [0.5, 0.75, 1, 1.6, 2]) {
    const pose = marketCameraPose('wide', { x: 0, y: 0, z: 0 }, aspect);
    const camera = new THREE.PerspectiveCamera(aspect < 1 ? 58 : 40, aspect, 0.1, 300);
    camera.position.set(...pose.position); camera.lookAt(...pose.target); camera.updateMatrixWorld();
    for (const x of [-MARKET_HALF.x, MARKET_HALF.x]) for (const z of [-MARKET_HALF.z, MARKET_HALF.z]) for (const y of [0, MARKET_WALL.height]) {
      const screen = new THREE.Vector3(x, y, z).project(camera);
      assert(Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1, `${aspect}: clipped ${x},${y},${z}`);
    }
  }
});
