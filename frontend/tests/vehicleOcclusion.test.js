import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car, makeBody } from '../src/game/car.js';
import { RemoteCar, ModelCache } from '../src/game/remoteCars.js';
import { solidMat, solidObject, toonMat } from '../src/game/toon.js';
import { instantiateVehicleModel, disposeVehicleAppearance } from '../src/game/vehicleAppearance.js';

const materials = (root) => {
  const out = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.blobShadow) return;
    out.push(...(Array.isArray(o.material) ? o.material : [o.material]));
  });
  return out;
};
const isSolid = (material) => Object.hasOwn(material.defines ?? {}, 'NO_SEETHROUGH');

test('only the local car is excluded from see-through', () => {
  const shared = toonMat('#ff8fa3');
  const scene = new THREE.Scene();
  const local = new Car({ scene, interactables: [] });
  const remote = new RemoteCar(scene, new ModelCache());
  assert.ok(materials(local.root).length > 0);
  assert.ok(materials(local.root).every(isSolid));
  assert.ok(materials(remote.root).length > 0);
  assert.ok(materials(remote.root).every((m) => !isSolid(m)));
  assert.equal(isSolid(shared), false, 'world-shared material stays unchanged');
  local.setBody(makeBody('#445566'));
  assert.ok(materials(local.body).every(isSolid));
  remote.dispose();
});

test('solid vehicle paint keeps its custom shader without changing shared materials', () => {
  const base = makeBody('#ffffff');
  const body = instantiateVehicleModel(base);
  const paint = materials(body).find((m) => m.userData.seoulislandOwnedMaterial);
  const shader = paint.onBeforeCompile;
  solidObject(body);
  assert.equal(paint.onBeforeCompile, shader);
  assert.ok(isSolid(paint));
  assert.ok(materials(body).every(isSolid));
  disposeVehicleAppearance(body);

  const shared = toonMat({ color: '#123456' });
  const isolated = solidMat(shared);
  assert.notEqual(isolated, shared);
  assert.equal(isolated.onBeforeCompile, shared.onBeforeCompile);
  assert.ok(isSolid(isolated));
  assert.equal(isSolid(shared), false);
});
