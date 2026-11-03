import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { assemblyHall } from '../src/game/landmarkDetails.js';

test('the Assembly has a waving national flag on the left and Assembly flag on the right', () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  const urls = [];
  THREE.TextureLoader.prototype.load = (url) => {
    urls.push(url);
    return new THREE.Texture();
  };
  try {
    const meshes = [];
    const world = {};
    const M = new Proxy({}, { get: () => () => {} });
    assemblyHall({ M, add: (mesh) => meshes.push(mesh), world, l: { x: 0, z: 0 } });

    assert.deepEqual(urls.map((url) => url.split('/').at(-1)), [
      'taegeukgi-assembly.png',
      'assembly-flag.svg',
    ]);
    const flags = meshes.filter((mesh) => mesh.geometry?.type === 'PlaneGeometry');
    assert.equal(flags.length, 2);
    assert.deepEqual(flags.map((flag) => flag.position.x), [-2.2, 2.7]);
    assert.equal(meshes.length, 2); // no old '국회' sign
    assert.equal(world.landmarkTicks.length, 1);

    const before = flags.map((flag) => flag.geometry.getAttribute('position').getZ(12));
    world.landmarkTicks[0](0.5, 0.5, { x: 0, z: 0 });
    flags.forEach((flag, i) => {
      const z = flag.geometry.getAttribute('position').getZ(12);
      assert.ok(Math.abs(z - before[i]) > 0.001);
    });
  } finally {
    THREE.TextureLoader.prototype.load = originalLoad;
  }
});
