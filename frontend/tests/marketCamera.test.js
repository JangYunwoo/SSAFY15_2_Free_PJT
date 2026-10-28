import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MARKET_CAMERAS, marketCameraPose } from '../src/game/marketCamera.js';

test('floor-aware camera follows the close view downstairs and looks over the market upstairs', () => {
  const p = { x: 0, y: 0, z: 3 };
  assert.deepEqual(marketCameraPose('close', p), marketCameraPose('adaptive', p));
  const upstairs = marketCameraPose('adaptive', { ...p, y: 4.23, z: -12.5 });
  assert(upstairs.position[2] < -14.85, 'viewpoint is behind the rear wall');
  assert(upstairs.position[1] > 7.4, 'viewpoint is above the rear wall');
  assert(upstairs.target[2] > upstairs.position[2], 'looks toward the market floor');
  assert.equal(MARKET_CAMERAS.length, 3);
});

test('wide view fits tubs and the left buying wing in landscape and portrait', () => {
  for (const aspect of [0.5, 0.75, 1, 1.6, 2]) {
    const pose = marketCameraPose('wide', { x: 0, y: 0, z: 0 }, aspect);
    const camera = new THREE.PerspectiveCamera(aspect < 1 ? 58 : 40, aspect, 0.1, 300);
    camera.position.set(...pose.position); camera.lookAt(...pose.target); camera.updateMatrixWorld();
    for (const x of [-12.5, 12.5]) for (const z of [-6.9, 8.9]) for (const y of [0, 4.05]) {
      const screen = new THREE.Vector3(x, y, z).project(camera);
      assert(Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1, `${aspect}: clipped ${x},${y},${z}`);
    }
    for (const z of [2.5, 14.85]) {
      const screen = new THREE.Vector3(-25.3, 0, z).project(camera);
      assert(Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1, `${aspect}: clipped wing ${z}`);
    }
  }
});
