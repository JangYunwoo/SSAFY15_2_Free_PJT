import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { prepareFishArt } from '../src/fishdex/fishArtPresentation.js';
import { frontDirection } from '../src/fishdex/fishArtCamera.js';
import { buildCaughtFish, disposeCaughtFish } from '../src/game/caughtFishMesh.js';

test('dex photography keeps species colors and geometry with continuous, soft highlights', () => {
  const source = new THREE.MeshToonMaterial({ color: '#6b91b3', vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: .8 });
  const root = new THREE.Group(), geometry = new THREE.SphereGeometry();
  const a = new THREE.Mesh(geometry, source), b = new THREE.Mesh(geometry, source);
  root.add(a, b);
  let disposed = 0; source.addEventListener('dispose', () => disposed++);
  prepareFishArt(root);
  assert.ok(a.material.isMeshStandardMaterial);
  assert.equal(a.material, b.material, 'shared material stays shared');
  assert.equal(a.geometry, geometry, 'body and fins do not change');
  assert.ok(a.material.color.equals(source.color));
  assert.equal(a.material.vertexColors, true);
  assert.equal(a.material.opacity, .8);
  assert.equal(a.material.side, THREE.DoubleSide);
  assert.equal(disposed, 1);
  const material = a.material;
  prepareFishArt(root);
  assert.equal(a.material, material, 'already prepared model is unchanged');
  assert.ok(frontDirection('stream').z > frontDirection('stream').x, 'body side is visible without an oversized head');
});

test('unlit eye highlights and material arrays retain their original behavior', () => {
  const eye = new THREE.MeshBasicMaterial({ color: 'white' }), body = new THREE.MeshToonMaterial();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [eye, body]);
  prepareFishArt(mesh);
  assert.equal(mesh.material[0], eye);
  assert.ok(mesh.material[1].isMeshStandardMaterial);
});

test('caught fish use the dex finish, remote catches can opt in, and aquarium/pile models stay inexpensive', () => {
  for (const options of [{}, { lite: true, natural: true }, { lite: true }, { lite: 'pile' }]) {
    const root = buildCaughtFish({ speciesCode: 'SEA_BREAM', shape: 'deep', color: '#d67768' }, options);
    const materials = [];
    root.traverse(o => { if (o.isMesh) materials.push(o.material); });
    const natural = options.natural ?? !options.lite;
    assert.equal(materials.some(m => m.isMeshStandardMaterial), natural);
    if (natural) {
      const material = materials.find(m => m.isMeshStandardMaterial);
      assert.notEqual(material.onBeforeCompile, THREE.Material.prototype.onBeforeCompile, 'world curvature still applies');
    }
    disposeCaughtFish(root);
  }
});

test('crustaceans and cephalopods receive the natural catch finish while lite aquarium models keep toon materials',()=>{
 for(const shape of['shrimp','crab','squid','octopus'])for(const lite of[false,true]){
  const fish=buildCaughtFish({shape,color:'#aa7755'},{lite});
  assert.equal(fish.getObjectByName('body').material.isMeshStandardMaterial===true,!lite);
  disposeCaughtFish(fish);
 }
});
