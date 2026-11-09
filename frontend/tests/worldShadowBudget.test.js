import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { configureWorldShadow, setWorldSunShadows } from '../src/game/worldShadow.js';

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

test('일몰 후 야외의 실시간 그림자와 발밑 그림자를 함께 끈다', () => {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  const character = new THREE.Group();
  const footShadow = new THREE.Mesh(new THREE.CircleGeometry(1), new THREE.MeshBasicMaterial());
  footShadow.userData.blobShadow = true;
  character.add(footShadow);
  scene.add(character);
  setWorldSunShadows(scene, sun, false);
  assert.equal(sun.castShadow, false);
  assert.equal(footShadow.visible, false);
  setWorldSunShadows(scene, sun, true);
  assert.equal(sun.castShadow, true);
  assert.equal(footShadow.visible, true);
});
