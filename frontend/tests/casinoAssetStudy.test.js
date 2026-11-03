import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyCasinoAssetArt, buildCasinoAssetStudy, CASINO_ASSET_STUDIES } from '../src/design/casinoAssetStudy.js';
import { decorateRoulettePreview } from '../src/design/casinoRouletteArt.js';

test('generated skins preserve geometry, source materials, game marks and transforms', () => {
  const model = new THREE.Group(), art = Object.fromEntries(['felt','velvet','crest','fascia'].map(k => [k,new THREE.Texture()]));
  const specs = [['top','Crimson center felt','felt'],['blue','Royal blue playing felt','felt'],['seat','Red chair cushion','velvet'],['apron','Dark wooden table apron','crest'],['Cabinet_LowerPanel','','fascia'],['Outcome_1_x20','label',null],['Reel_1_1','reel',null]];
  const originals = specs.map(([name, material]) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({name:material, color:'#123456'}));
    mesh.name=name; mesh.position.set(1,2,3); model.add(mesh);
    return { material: mesh.material, geometry: mesh.geometry };
  });
  assert.equal(applyCasinoAssetArt(model, art),5);
  model.children.forEach((mesh,i) => {
    assert.deepEqual(mesh.geometry.attributes.position.array, originals[i].geometry.attributes.position.array);
    if (specs[i][2] === 'felt') {
      assert.notEqual(mesh.geometry, originals[i].geometry);
      assert.equal(mesh.material.map.wrapS, THREE.RepeatWrapping);
      assert.ok([...mesh.geometry.attributes.uv.array].every(Number.isFinite));
    } else assert.equal(mesh.geometry, originals[i].geometry);
    assert.deepEqual(mesh.position.toArray(),[1,2,3]);
    assert.equal(originals[i].material.map,null);
    if (specs[i][2]) assert.equal(mesh.material.map,art[specs[i][2]]);
    else assert.equal(mesh.material,originals[i].material);
  });
});

test('roulette decoration keeps outcome meshes and hides only duplicate cabinet title', async(t) => {
  t.mock.method(THREE.TextureLoader.prototype,'loadAsync',async()=>new THREE.Texture());
  const root=new THREE.Group(), title=new THREE.Group(), outcome=new THREE.Group();
  title.name='Cabinet_title'; outcome.name='Outcome_1_x20';root.add(title,outcome);
  const art=await decorateRoulettePreview(root);
  assert.equal(title.visible,false);assert.equal(outcome.visible,true);assert.equal(art.children.length,5);
});

test('all four original files load as visual-only studies and invalid or missing assets fail', async(t) => {
  t.mock.method(THREE.TextureLoader.prototype,'loadAsync',async()=>new THREE.Texture());
  const urls=[];
  const loader=t.mock.method(GLTFLoader.prototype,'loadAsync',async(url)=>{
    urls.push(url); const scene=new THREE.Group();scene.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()));return {scene};
  });
  for(const [id,spec] of Object.entries(CASINO_ASSET_STUDIES)) {
    const {model,collider}=await buildCasinoAssetStudy(id);
    assert.equal(model.userData.visualOnly,true);assert.equal(model.scale.x,spec.scale);
    assert.ok(collider.x1>collider.x0);assert.equal(urls.at(-1),`/models/${spec.file}.glb`);
  }
  await assert.rejects(buildCasinoAssetStudy('invalid'),/Unknown/);
  loader.mock.mockImplementation(async()=>{throw new Error('missing model');});
  await assert.rejects(buildCasinoAssetStudy('slots'),/missing model/);
});

// @covers frontend/public/textures/casino/
// @covers frontend/scripts/optimize-casino-textures.py
test('casino loads bounded runtime textures while retaining the source artwork', async(t) => {
  const urls = [];
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async(url) => { urls.push(url); return new THREE.Texture(); });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async() => ({ scene: new THREE.Group() }));
  for (const id of Object.keys(CASINO_ASSET_STUDIES)) await buildCasinoAssetStudy(id);
  assert.ok(urls.length > 0);
  for (const url of urls) assert.match(url, /^\/textures\/casino\/runtime\/[^/]+\.webp$/);
  const directory = new URL('../public/textures/casino/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.png'))) {
    const source = readFileSync(new URL(name, directory));
    const image = readFileSync(new URL('runtime/' + name.replace('.png', '.webp'), directory));
    assert.equal(image.toString('ascii', 0, 4), 'RIFF');
    assert.equal(image.toString('ascii', 8, 16), 'WEBPVP8 ');
    const width = image.readUInt16LE(26) & 0x3fff, height = image.readUInt16LE(28) & 0x3fff;
    const sourceWidth = source.readUInt32BE(16), sourceHeight = source.readUInt32BE(20);
    assert.ok(width > 0 && height > 0 && width <= 768 && height <= 768, name + ' fits the upload budget');
    assert.ok(Math.abs(height - width * sourceHeight / sourceWidth) <= 1, name + ' preserves aspect ratio');
    assert.ok(image.length < source.length / 4, name + ' reduces download bytes');
  }
});
