import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildRoulettePreview, BETTING_STATIONS, ROULETTE_PREVIEW, STATION_ART } from '../src/design/casinoRoulettePreview.js';
import { casinoColliderDistance } from '../src/game/casinoInterior.js';
import { ROULETTE_ART } from '../src/design/casinoRouletteArt.js';

test('preview places the original wheel and nine paired terminals/seats without game interactions', async (t) => {
  let asset;
  const wheel = new THREE.Group();
  const textures = [];
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async (url) => { textures.push(url); return new THREE.Texture(); });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async (url) => { asset = url; return { scene: wheel }; });
  const scene = new THREE.Scene();
  const { root, colliders } = await buildRoulettePreview(scene);
  assert.equal(asset, '/models/crimson_roulette.glb');
  assert.deepEqual(wheel.position.toArray(), [ROULETTE_PREVIEW.x, 0, ROULETTE_PREVIEW.z]);
  assert.equal(wheel.scale.x, 2.1);
  assert.equal(root.userData.visualOnly, true);
  assert.deepEqual(textures, [...STATION_ART, ...ROULETTE_ART].map((file) => `/textures/casino/runtime/${file}`));
  const art = [];
  root.traverse((part) => { if (part.name === 'casino-generated-station-panel') art.push(part); });
  assert.equal(art.length, 63);
  assert.ok(art.every((part) => part.material.map.colorSpace === THREE.SRGBColorSpace));
  assert.equal(root.children.filter((p) => p.name === 'casino-betting-terminal').length, 9);
  assert.equal(root.children.filter((p) => p.name === 'casino-betting-chair').length, 9);
  assert.equal(new Set(BETTING_STATIONS.map((s) => s.x)).size, 3);
  assert.equal(new Set(BETTING_STATIONS.map((s) => s.z)).size, 3);
  assert.equal(colliders.length, 19);
  const clear = (x, z) => colliders.every((c) => casinoColliderDistance(c, x, z) > .3);
  // Central runner stays open, and both aisles through the grid reach every row.
  for (let z = -13; z <= 14; z += .25) assert.ok(clear(0, z));
  for (const x of [-16, -12, -8, -4]) for (let z = -9; z < 4; z += .25) assert.ok(clear(x, z));
  for (const station of BETTING_STATIONS) {
    assert.ok(!clear(station.x, station.z));
    assert.ok(!clear(station.x, station.z + 1.45));
    assert.ok(clear(station.x + 1, station.z + 1.45));
  }
  assert.equal(root.userData.spots, undefined);
});

test('a failed original model load leaves no partial installation in the scene', async (t) => {
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => new THREE.Texture());
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => { throw new Error('missing wheel'); });
  const scene = new THREE.Scene();
  await assert.rejects(buildRoulettePreview(scene), /missing wheel/);
  assert.equal(scene.children.length, 0);
});

test('failed generated art loading does not silently show incomplete furniture', async (t) => {
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => { throw new Error('missing artwork'); });
  const scene = new THREE.Scene();
  await assert.rejects(buildRoulettePreview(scene), /missing artwork/);
  assert.equal(scene.children.length, 0);
});
