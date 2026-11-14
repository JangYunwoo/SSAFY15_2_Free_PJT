import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';

// @covers ../src/game/placedHomes.js
const source = readFileSync(new URL('../src/game/placedHomes.js', import.meta.url), 'utf8');
const helpers = source.slice(source.indexOf('const _hsl'), source.indexOf('// 1) 박공집'));
const builder = source.slice(source.indexOf('function scallopHouse('), source.indexOf('// 2층 창'));
const build = runInNewContext(`${helpers}\n${builder}\nscallopHouse;`, {
  THREE, GLASS: '#bfe3f2', upperWindow() {},
});

function arches(lift) {
  const out = [];
  const merger = {
    box() {}, cyl() {}, sphere() {}, pane() {},
    geom(g, color, x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
      if (rx !== -Math.PI / 2 || sx < 1) return;
      const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
      const geometry = g.clone().applyMatrix4(matrix);
      geometry.computeBoundingBox();
      out.push(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })));
    },
  };
  build(merger, '#53565f', '#e6e0d5', lift);
  assert.equal(out.length, 2, 'keep the same two arch meshes, with no extra draw geometry');
  return out;
}

for (const lift of [0, 2.1]) {
  test(`arched roof wall separates both caps from the trim at lift ${lift}`, () => {
    const meshes = arches(lift);
    try {
      const [trim, wall] = meshes.map(m => m.geometry.boundingBox);
      assert.ok(wall.min.z < trim.min.z - .02, 'rear wall must cover the trim interior without coplanar faces');
      assert.ok(wall.max.z > trim.max.z + .02, 'front wall stays in front of the trim interior');
      assert.ok(Math.abs(wall.max.z - 1.85) < 1e-5, 'front door facade stays in its original plane');
    } finally { for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); } }
  });

  test(`rear arch is a wall with a visible outer trim for every home rotation at lift ${lift}`, () => {
    const meshes = arches(lift);
    try {
      for (const yaw of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const group = new THREE.Group(); group.add(...meshes); group.rotation.y = yaw; group.updateMatrixWorld(true);
        const direction = new THREE.Vector3(0, 0, 1).transformDirection(group.matrixWorld);
        const hitAt = (x, y) => {
          const origin = new THREE.Vector3(x, y, -10).applyMatrix4(group.matrixWorld);
          return new THREE.Raycaster(origin, direction).intersectObjects(meshes, false)[0];
        };
        const center = hitAt(.2, 2.37 + lift + .6);
        assert.equal(center?.object, meshes[1], 'rear center shows the wall, not overlapping brown trim');
        const rim = hitAt(1.3, 2.37 + lift + .2);
        assert.equal(rim?.object, meshes[0], 'outer brown arch remains visible');
      }
    } finally { for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); } }
  });
}
