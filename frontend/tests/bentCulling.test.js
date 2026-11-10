import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { bentSphere, shownOnlyWhenBent, worldBoundingSphere } from '../src/game/bentCulling.js';
import { WORLD_CURVE } from '../src/game/toon.js';

// 위에서 비스듬히 내려다보는 좁은 화각 카메라 (멀리 줌아웃한 월드 카메라와 같은 모양)
function view() {
  const cam = new THREE.PerspectiveCamera(20, 1.5, 0.1, 400);
  cam.position.set(0, 8, 0); cam.lookAt(0, 0, -30); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  return { cam, frustum };
}

test('a far model above the top edge sinks into view with the curved horizon and must not be culled', () => {
  const { cam, frustum } = view(), far = new THREE.Sphere(new THREE.Vector3(0, 1, -140), 1.5);
  assert.equal(frustum.intersectsSphere(far), false, 'three would cull it by its unbent sphere');
  assert.equal(shownOnlyWhenBent(frustum, far, cam, WORLD_CURVE), true, 'but the bent model is on screen');
});

test('models already in view, off to the side, or with the curve off are left to three', () => {
  const { cam, frustum } = view();
  assert.equal(shownOnlyWhenBent(frustum, new THREE.Sphere(new THREE.Vector3(0, 0, -30), 1), cam, WORLD_CURVE), false, 'in view: three draws it');
  assert.equal(shownOnlyWhenBent(frustum, new THREE.Sphere(new THREE.Vector3(200, 0, -60), 1), cam, WORLD_CURVE), false, 'far to the side stays culled');
  assert.equal(shownOnlyWhenBent(frustum, new THREE.Sphere(new THREE.Vector3(0, 1, -140), 1.5), cam, 0), false, 'flat world (mini games)');
});

test('the bent sphere covers both the unbent and the most sunken place', () => {
  const { cam } = view(), s = new THREE.Sphere(new THREE.Vector3(0, 0, -100), 2), b = bentSphere(s, cam, WORLD_CURVE);
  const toView = (p) => p.clone().applyMatrix4(cam.matrixWorldInverse);
  const c = toView(s.center), z = Math.abs(c.z) + s.radius, sunk = c.clone().setY(c.y - z * z * WORLD_CURVE).applyMatrix4(cam.matrixWorld);
  assert.ok(b.center.distanceTo(s.center) + s.radius <= b.radius + 1e-6, 'covers the unbent sphere');
  assert.ok(b.center.distanceTo(sunk) <= b.radius + 1e-6, 'covers the sunken centre');
});

test('world bounding sphere follows the mesh transform', () => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  m.position.set(10, 0, -5); m.scale.setScalar(2); m.updateMatrixWorld();
  const s = worldBoundingSphere(m, new THREE.Sphere());
  assert.deepEqual(s.center.toArray(), [10, 0, -5]);
  assert.ok(Math.abs(s.radius - 2 * Math.sqrt(3)) < 1e-6);
});
