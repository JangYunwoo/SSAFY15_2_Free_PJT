import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseGlb, compareGlbs, frozenGlb, sha256 } from '../../tools/fps/verify_blueprint_assets.mjs';
import { activeAssetOverrides } from '../../tools/fps/publish_blueprint_assets.mjs';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';

const inventory = JSON.parse(await readFile(new URL('../../assets/fps/blueprint-inventory.json', import.meta.url), 'utf8'));
const load = async record => parseGlb(await readFile(new URL(`../../${record.path}`, import.meta.url)));

test('every archived blueprint has its own generated reference, solid recipe and exact original animation', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../assets/fps/blueprint-manifest.json', import.meta.url)));
  assert.deepEqual(manifest.weapons.map(entry => entry.id), WEAPON_IDS);
  const references = new Set(), geometries = new Set();
  for (const entry of manifest.weapons) {
    const original = inventory.records.find(record => record.id === entry.id);
    const recipeBytes = await readFile(new URL(`../../${entry.recipe}`, import.meta.url));
    assert.equal(sha256(recipeBytes), entry.recipeSha);
    const design = JSON.parse(recipeBytes);
    const reference = await readFile(new URL(`../../${design.reference}`, import.meta.url));
    assert.equal(sha256(reference), design.referenceSha);
    references.add(design.referenceSha);
    const bytes = await readFile(new URL(`../../${design.glb}`, import.meta.url));
    assert.equal(sha256(bytes), entry.sha256);
    assert.equal(design.buildReport.outputSha, entry.sha256);
    assert.equal(WEAPONS[entry.id].assetUrl, entry.id === 'whip' ? '/fps-assets/dongle-whip-v1.glb' : (activeAssetOverrides[entry.id] ?? entry.path));
    assert.equal(entry.path, `/fps-assets/dongle-${entry.id}-design-v1.glb`);
    const before = await load(original), after = parseGlb(bytes);
    assert.deepEqual(compareGlbs(before, after), [], entry.id);
    assert.deepEqual(after.json.nodes, before.json.nodes, `${entry.id} all node records exact`);
    assert.deepEqual(after.bin.subarray(0, before.bin.length), before.bin, `${entry.id} original resources exact`);
    assert.notEqual(sha256(bytes), original.sha256);
    assert.ok(Object.keys(design.partrecipes).length >= 10, `${entry.id} distinct measured parts`);
    assert.ok(design.distinctFeatures.length >= 3, `${entry.id} design identity`);
    assert.ok(design.buildReport.partTopology.every(part => part.closed && part.nonManifoldEdges === 0 && part.volume > 0));
    assert.ok(design.buildReport.newTriangles > 500);
    assert.deepEqual(design.buildReport.centralSightRayOccluders, [], `${entry.id} center sight clearance`);
    geometries.add(sha256(JSON.stringify(after.json.meshes)));
  }
  assert.equal(references.size, 31);
  assert.equal(geometries.size, 31);

});

test('all original assets retain their frozen bytes and compare equal to themselves', async () => {
  assert.equal(inventory.records.length, 31);
  let clips = 0, tracks = 0;
  for (const record of inventory.records) {
    const bytes = await readFile(new URL(`../../${record.path}`, import.meta.url));
    assert.equal(sha256(bytes), record.sha256, record.id);
    const glb = parseGlb(bytes);
    assert.deepEqual(compareGlbs(glb, glb), [], record.id);
    assert.deepEqual(frozenGlb(glb), record.rawGlb, record.id);
    assert.equal(glb.json.nodes.length, record.rawGlb.nodes.length);
    clips += glb.json.animations.length;
    tracks += glb.json.animations.reduce((sum, animation) => sum + animation.channels.length, 0);
  }
  assert.equal(clips, 97);
  assert.equal(tracks, 253);
});

test('changed node transforms and animation bytes are rejected', async () => {
  const original = await load(inventory.records[0]);
  const changedNode = { json: structuredClone(original.json), bin: Buffer.from(original.bin) };
  changedNode.json.nodes[0].translation = [100, 0, 0];
  assert.ok(compareGlbs(original, changedNode).some(error => error.includes('node 0')));
  const changedClip = { json: structuredClone(original.json), bin: Buffer.from(original.bin) };
  const accessor = changedClip.json.accessors[changedClip.json.animations[0].samplers[0].output];
  const view = changedClip.json.bufferViews[accessor.bufferView];
  changedClip.bin[(view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)] ^= 1;
  assert.ok(compareGlbs(original, changedClip).some(error => error.includes('animation')));
  const addedClip = { json: structuredClone(original.json), bin: Buffer.from(original.bin) };
  addedClip.json.animations.push(structuredClone(addedClip.json.animations[0]));
  assert.ok(compareGlbs(original, addedClip).some(error => error.includes('animation')));
});
