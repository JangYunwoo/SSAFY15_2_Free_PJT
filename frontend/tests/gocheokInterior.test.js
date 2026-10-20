import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildGocheokInterior, FIELDING_BASES } from '../src/game/minigames/gocheokInterior.js';

test('one base per throw target and one separate home plate', () => {
  const interior = buildGocheokInterior(new THREE.Scene());
  assert.equal(interior.baseMeshes.length, 3);
  assert.equal(interior.group.children.filter((m) => m.name.startsWith('base-')).length, 3);
  interior.baseMeshes.forEach((base, i) => assert.deepEqual([base.position.x, base.position.z], FIELDING_BASES[i]));
  assert.equal(interior.group.children.filter((m) => m.name === 'home-plate').length, 1);
});
test('stands and ceiling leave the player and low/high ball flight visible', () => {
  const scene = new THREE.Scene(); buildGocheokInterior(scene); scene.updateMatrixWorld(true);
  const camera = new THREE.Vector3(0, 15, 16);
  for (const x of [-5, 0, 5]) for (const z of [-13, -7, 1]) for (const y of [0.4, 2, 6.5]) {
    const ball = new THREE.Vector3(x, y, z), direction = ball.clone().sub(camera);
    const ray = new THREE.Raycaster(camera, direction.clone().normalize(), 0, direction.length() - 0.01);
    assert.equal(ray.intersectObjects(scene.children, true).length, 0, `blocked view at ${x}, ${y}, ${z}`);
  }
});

test('outfield camera has an unobstructed view toward home and incoming balls', () => {
  const scene = new THREE.Scene(); buildGocheokInterior(scene, { outfieldView: true }); scene.updateMatrixWorld(true);
  const camera = new THREE.Vector3(0, 15, -35);
  for (const x of [-5, 0, 5]) for (const z of [-23, -16, 0, 5]) for (const y of [0.4, 2, 6.5]) {
    const target = new THREE.Vector3(x, y, z), direction = target.clone().sub(camera);
    const ray = new THREE.Raycaster(camera, direction.clone().normalize(), 0, direction.length() - 0.01);
    assert.equal(ray.intersectObjects(scene.children, true).length, 0, `blocked outfield view at ${x}, ${y}, ${z}`);
  }
});
