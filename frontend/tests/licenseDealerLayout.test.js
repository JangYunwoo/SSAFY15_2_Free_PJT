import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LANDMARKS, SeoulMap } from '../src/game/seoulMap.js';
import { BUILDING_ASSETS } from '../src/game/buildingAssets.js';
import { COURSE, YARD } from '../src/game/licenseYard.js';
import { HOUSE, PARK } from '../src/game/licenseHill.js';

test('dealer grounds stay clear of the driving course and the license office', async () => {
  const site = LANDMARKS.find(l => l.id === 'cardealer');
  assert.deepEqual([site.x, site.z, site.scale], [60, -91.5, 1.5], 'keep the original model position and scale');
  assert.ok(site.x - site.hw >= YARD.x1 + 3, 'leave a clear strip between the course and dealer');
  for (const [x, z] of COURSE) assert.ok(x < site.x - site.hw || z < site.z - site.hd || z > site.z + site.hd);
  for (const rect of [HOUSE, PARK]) assert.ok(rect.z1 < site.z - site.hd, 'license office and parking stay separate');
  const asset = BUILDING_ASSETS.cardealer;
  const data = readFileSync(new URL(`../public/models/${asset.file}.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  const scale = asset.scale * site.scale;
  scene.scale.setScalar(scale);
  scene.position.set(site.x - asset.siteOffsetX * scale, 0, site.z);
  const bounds = new Box3().setFromObject(scene);
  assert.ok(bounds.min.x >= site.x - site.hw && bounds.max.x <= site.x + site.hw, 'model and its paving fit the reserved plot');
  assert.ok(bounds.min.z >= site.z - site.hd && bounds.max.z <= site.z + site.hd);
  const doorX = site.x + site.door[0], doorZ = site.z + site.door[1];
  assert.ok(doorZ > bounds.max.z, 'entrance stays in front of the model');
  assert.ok(doorX > site.x - site.hw && doorX < site.x + site.hw);
  const map = new SeoulMap();
  assert.notEqual(map.surfaceAt(54, -92), 'plaza', 'dealer paving no longer spreads into the western approach');
  for (const x of [site.x - site.hw + 0.5, site.x, site.x + site.hw - 0.5])
    assert.notEqual(map.surfaceAt(x, site.z), 'water');
});
