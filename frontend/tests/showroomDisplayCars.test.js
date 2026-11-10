import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { showroomDisplayCar } from '../src/game/seoulBuildingModels.js';
import { toonMat } from '../src/game/toon.js';

test('showroom cars reuse the exterior bays without taking their display rooms or changing exterior paint', () => {
  const glb = readFileSync(new URL('../public/models/vovol_car_showroom.glb', import.meta.url));
  const { nodes } = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  for (const [bay, paint, color] of [['CENTER', 'silver', '#ffd166'], ['UPPER', 'pearl', '#7bc8f6']]) {
    const model = new THREE.Group();
    model.position.set(3, 5, 7);
    model.scale.setScalar(0.15);
    const original = new THREE.MeshBasicMaterial();
    const meshes = nodes.filter((node) => node.mesh !== undefined && node.name.startsWith(`GEO-DISPLAY_FRONT_${bay}-`));
    for (const node of meshes) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 2), original);
      mesh.name = node.name;
      mesh.position.set(10, 4, 6);
      model.add(mesh);
    }
    const car = showroomDisplayCar(model, bay, color);
    const bodyName = `GEO-DISPLAY_FRONT_${bay}-car-${paint}`;
    assert.equal(car.getObjectByName(bodyName).material, toonMat(color));
    assert.equal(model.getObjectByName(bodyName).material, original);
    assert.equal(car.getObjectByName(`GEO-DISPLAY_FRONT_${bay}-car-tire`).material, toonMat('#3b3b44'));
    assert.equal(car.getObjectByName(`GEO-DISPLAY_FRONT_${bay}-car-window`).material, toonMat('#bfe6f7'));
    const frameName = `GEO-DISPLAY_FRONT_${bay}-vovol-frame`;
    assert.ok(model.getObjectByName(frameName));
    assert.equal(car.getObjectByName(frameName), undefined);
    assert.ok(car.getObjectByName(`GEO-DISPLAY_FRONT_${bay}-vovol-chrome`));
    assert.equal(car.getObjectByName(`GEO-DISPLAY_FRONT_${bay}-vovol-warm`), undefined);
    const bounds = new THREE.Box3().setFromObject(car);
    assert.ok(Math.abs(bounds.min.y) < 1e-6);
    assert.ok(Math.abs(bounds.max.x - bounds.min.x - 1.9) < 1e-6);
  }
  assert.throws(() => showroomDisplayCar(new THREE.Group(), 'CENTER', '#ffd166'), /Missing showroom car/);
});
