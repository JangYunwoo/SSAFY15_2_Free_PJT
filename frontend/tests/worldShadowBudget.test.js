import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { configureWorldShadow } from '../src/game/worldShadow.js';

test('world shadow scan keeps explicit casters and leaves decorations receive-only', () => {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();
  const important = new THREE.Mesh(geometry, material);
  const decoration = new THREE.Mesh(geometry, material);
  important.castShadow = true;
  configureWorldShadow(important, false);
  configureWorldShadow(decoration, false);

  assert.equal(important.castShadow, true);
  assert.equal(important.receiveShadow, true);
  assert.equal(important.userData.castable, true);
  assert.equal(decoration.castShadow, false);
  assert.equal(decoration.receiveShadow, true);
  assert.equal(decoration.userData.castable, undefined);
});

test('flat decoration never becomes an automatic caster', () => {
  const flat = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial());
  configureWorldShadow(flat, true);

  assert.equal(flat.castShadow, false);
  assert.equal(flat.receiveShadow, true);
  assert.equal(flat.userData.castable, undefined);
});
