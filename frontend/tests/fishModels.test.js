import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fishModelFor, fishModelUrl, isMobileView, loadFishModels, resetFishModels } from '../src/fishdex/fishModels.js';

const models = [{ contentKey: 'SEA_BREAM', modelUrl: '/files/a.glb', lodUrl: '/files/a-lod.glb' }, { contentKey: 'MINNOW', modelUrl: '/files/m.glb' }];

test('approved models are fetched once and matched by species code', async () => {
  resetFishModels();
  let calls = 0;
  const api = { fishModels: async () => { calls++; return { models }; } };
  assert.deepEqual(await loadFishModels(api), models);
  await loadFishModels(api);
  assert.equal(calls, 1);
  assert.equal(fishModelFor(models, 'SEA_BREAM').modelUrl, '/files/a.glb');
  assert.equal(fishModelFor(models, 'LONGTOOTH_GROUPER'), null, 'no approved model = fall back to 2D');
  resetFishModels();
});

test('a failed list request is retried next time', async () => {
  resetFishModels();
  let n = 0;
  const api = { fishModels: async () => { n++; if (n === 1) throw new Error('down'); return { models: [] }; } };
  await assert.rejects(loadFishModels(api));
  assert.deepEqual(await loadFishModels(api), []);
  resetFishModels();
});

test('mobile uses the low LOD when there is one', () => {
  assert.equal(fishModelUrl(models[0], { mobile: true }), '/files/a-lod.glb');
  assert.equal(fishModelUrl(models[0], { mobile: false }), '/files/a.glb');
  assert.equal(fishModelUrl(models[1], { mobile: true }), '/files/m.glb');
  assert.equal(fishModelUrl(null), null);
  assert.equal(isMobileView({ matchMedia: () => ({ matches: true }), innerWidth: 1200 }), true);
  assert.equal(isMobileView({ matchMedia: () => ({ matches: false }), innerWidth: 400 }), true);
  assert.equal(isMobileView({ matchMedia: () => ({ matches: false }), innerWidth: 1200 }), false);
  assert.equal(isMobileView(null), false);
});

test('the 3D viewer is code-split and the phone dex never renders it (admin preview only)', () => {
  const src = readFileSync(new URL('../src/components/Fish3D.jsx', import.meta.url), 'utf8');
  assert.match(src, /lazy\(\(\) => import\('\.\/FishModelView\.jsx'\)\)/);
  assert.doesNotMatch(src, /^import .*FishModelView/m);
  const dex = readFileSync(new URL('../src/components/PhoneFishDex.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(dex.slice(dex.indexOf('function FishDex(')), /Fish3D|FishModelView/, 'dex list and detail are 2D only');
});
