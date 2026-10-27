import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Avatar, defaultLook } from '../src/game/character.js';

const PRINT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

test('a generated tee covers the full torso and both sleeves', async () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = (_url, loaded) => { loaded(new THREE.Texture()); return new THREE.Texture(); };
  try {
    const avatar = new Avatar({ ...defaultLook(), type: 'bear', fur: '#a0703f', print: PRINT_ID });
    await Promise.resolve();
    const surfaces = avatar.meshes.filter((mesh) => mesh.userData.appearanceSurface);
    assert.deepEqual(surfaces.map((mesh) => mesh.userData.appearanceSurface).sort(), ['armL', 'armR', 'torso']);
    assert.ok(surfaces.every((mesh) => mesh.visible && mesh.material.map?.isTexture));

    const torso = surfaces.find((mesh) => mesh.userData.appearanceSurface === 'torso');
    const left = surfaces.find((mesh) => mesh.userData.appearanceSurface === 'armL');
    const right = surfaces.find((mesh) => mesh.userData.appearanceSurface === 'armR');
    torso.geometry.computeBoundingBox();
    assert.ok(torso.geometry.boundingBox.min.z < -1 && torso.geometry.boundingBox.max.z > 1,
      'the printed torso must reach both the front and back');
    assert.equal(left.material.map.repeat.x, 0.25); assert.equal(left.material.map.offset.x, 0);
    assert.equal(right.material.map.repeat.x, 0.25); assert.equal(right.material.map.offset.x, 0.75);
  } finally {
    THREE.TextureLoader.prototype.load = originalLoad;
  }
});

test('prints stay off non-tee tops', () => {
  const avatar = new Avatar({ ...defaultLook(), type: 'bear', fur: '#a0703f', top: 'hoodie_yellow', print: PRINT_ID });
  assert.equal(avatar.meshes.some((mesh) => mesh.userData.appearanceSurface), false);
});

test('a directly painted tee exposes raycastable torso and sleeve surfaces', async () => {
  const originalLoad = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = (_url, loaded) => { loaded(new THREE.Texture()); return new THREE.Texture(); };
  try {
    const avatar = new Avatar({ ...defaultLook(), type: 'bear', fur: '#a0703f', top: 'tee', drawnTopSurfaceArt: 'data:image/png;base64,paint' });
    await Promise.resolve();
    const surfaces = avatar.meshes.filter((mesh) => mesh.userData.clothingPaint);
    assert.deepEqual(surfaces.map((mesh) => mesh.userData.appearanceSurface).sort(), ['armL', 'armR', 'torso']);
    assert.ok(surfaces.every((mesh) => mesh.geometry.attributes.uv && mesh.userData.clothingPaintTexture));
    assert.deepEqual(surfaces.find((mesh) => mesh.userData.appearanceSurface === 'armR').userData.paintUv, [0.25, 0.75]);
  } finally { THREE.TextureLoader.prototype.load = originalLoad; }
});
