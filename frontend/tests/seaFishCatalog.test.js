import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEA_FISH, marketDisplaySpeciesForTub, pickGuestSeaFish, seaFishByCode } from '../src/game/seaFishCatalog.js';
import { makeSeaFishModel } from '../src/game/seaFishModel.js';

test('six sea species have a unique code, centimeter range and visible model', () => {
  assert.equal(SEA_FISH.length, 6);
  assert.equal(new Set(SEA_FISH.map((fish) => fish.code)).size, 6);
  for (const fish of SEA_FISH) {
    assert.ok(fish.size[1] > fish.size[0]);
    assert.equal(seaFishByCode(fish.code), fish);
    const model = makeSeaFishModel(fish.code);
    assert.equal(model.userData.speciesCode, fish.code);
    let meshes = 0;
    model.traverse((node) => { if (node.isMesh) meshes++; });
    assert.ok(meshes > 3, `${fish.code} has a visible island-style model (body, fins, eyes)`);
    model.traverse((node) => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } });
  }
});

test('guest fish lengths remain individual integer centimeters, including repeated species', () => {
  assert.equal(pickGuestSeaFish(() => 0).lengthCm, 5);
  assert.equal(pickGuestSeaFish(() => 0.99).lengthCm, 60);
  const first = pickGuestSeaFish(() => 0.01);
  const second = pickGuestSeaFish(() => 0.01);
  assert.equal(first.code, second.code);
  assert.equal(first.lengthCm, second.lengthCm);
});

test('the six central tubs display all six sea fish species', () => {
  const displayCodes = Array.from({ length: 6 }, (_, index) => marketDisplaySpeciesForTub(index).code);
  assert.deepEqual(displayCodes, SEA_FISH.map((species) => species.code));
  assert.equal(marketDisplaySpeciesForTub(6).code, SEA_FISH[0].code);
});
