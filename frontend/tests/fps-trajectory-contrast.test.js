import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TrajectoryView } from '../src/game/fps/trajectory-view.js';
import { createFpsWorld } from '../src/game/fps/core.js';

const trajectory = {
  weaponId: 'lob_bomb', points: [{ x: 1, y: 2, z: 3 }, { x: 1, y: 4, z: 3 }, { x: 4, y: 4, z: 3 }],
  firstContact: { position: { x: 4, y: 4, z: 3 }, normal: { x: 0, y: 0, z: 1 } },
};
const luminance = color => .2126 * color.r + .7152 * color.g + .0722 * color.b;

test('trajectory has physical dark segments and a gold contact ring with contrast against cream ground', () => {
  const scene = new THREE.Scene(), view = new TrajectoryView(scene);
  view.update(trajectory);
  const ground = new THREE.Color('#e9dec8'), dark = view.segments.material.color;
  assert.ok((luminance(ground) + .05) / (luminance(dark) + .05) > 6);
  assert.ok(view.segments.geometry.parameters.radiusTop >= .02, 'guide width does not rely on WebGL line width');
  assert.equal(view.segments.count, 2);
  const matrix = new THREE.Matrix4(), center = new THREE.Vector3(), scale = new THREE.Vector3(), rotation = new THREE.Quaternion();
  for (const [index, expected, length] of [[0, [1, 3, 3], 2], [1, [2.5, 4, 3], 3]]) {
    view.segments.getMatrixAt(index, matrix); matrix.decompose(center, rotation, scale);
    assert.deepEqual(center.toArray(), expected);
    assert.ok(Math.abs(scale.y - length * .72) < 1e-6);
  }
  assert.ok((luminance(view.markerGold.material.color) + .05) / (luminance(view.marker.material.color) + .05) > 5);
  assert.equal(view.marker.visible, true);
  assert.ok(Math.abs(view.marker.position.z - 3.008) < 1e-6);
  for (const mesh of [view.line, view.segments, view.marker, view.markerGold]) assert.equal(mesh.material.depthTest, true);
  view.dispose();
});

test('moving, clipped and cancelled guides retain their buffers and dispose every pooled resource', () => {
  const scene = new THREE.Scene(), view = new TrajectoryView(scene);
  const position = view.geometry.getAttribute('position'), distance = view.geometry.getAttribute('lineDistance');
  const instances = view.segments.instanceMatrix, meshes = [view.line, view.segments, view.marker, view.markerGold];
  const geometries = meshes.map(mesh => mesh.geometry), materials = meshes.map(mesh => mesh.material);
  for (let i = 0; i < 300; i++) {
    view.update({ ...trajectory, points: trajectory.points.map(point => ({ ...point, y: point.y + i / 100 })) });
    assert.equal(view.geometry.getAttribute('position'), position); assert.equal(view.geometry.getAttribute('lineDistance'), distance);
    assert.equal(view.segments.instanceMatrix, instances);
    meshes.forEach((mesh, index) => { assert.equal(mesh.geometry, geometries[index]); assert.equal(mesh.material, materials[index]); });
  }
  view.update({ points: Array.from({ length: 400 }, (_, x) => ({ x, y: 1, z: 0 })), firstContact: null });
  assert.equal(view.geometry.drawRange.count, 241); assert.equal(view.segments.count, 240); assert.equal(view.marker.visible, false);
  for (const hidden of [null, { points: [], firstContact: null }, { points: [trajectory.points[0]], firstContact: trajectory.firstContact }]) {
    view.update(hidden);
    for (const mesh of [view.line, view.segments, view.marker]) assert.equal(mesh.visible, false);
  }
  let disposed = 0;
  for (const resource of [...geometries, ...materials, view.segments]) resource.addEventListener('dispose', () => disposed++);
  view.dispose(); assert.equal(disposed, 9); assert.equal(scene.children.length, 0);
});

function projectedBounds(geometry, matrix, camera, width, height) {
  const positions = geometry.getAttribute('position'), point = new THREE.Vector3();
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, near = Infinity;
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i).applyMatrix4(matrix).applyMatrix4(camera.matrixWorldInverse);
    near = Math.min(near, -point.z);
    point.applyMatrix4(camera.projectionMatrix);
    const x = (point.x + 1) * width / 2, y = (1 - point.y) * height / 2;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  return { width: right - left, height: bottom - top, near };
}

