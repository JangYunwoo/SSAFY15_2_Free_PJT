import test from 'node:test';
import assert from 'node:assert/strict';
import {bindBlueprintUrls,publicationChanges} from '../../tools/fps/publish_blueprint_assets.mjs';

test('blueprint publication changes only known asset URLs and is idempotent',()=>{
 const records=[{id:'rifle',url:'/fps-assets/old.glb'},{id:'bow',url:'/fps-assets/bow-v2.glb'}];
 const before="damage: 25, assetUrl: '/fps-assets/old.glb',\ncharge: true, assetUrl: '/fps-assets/bow-v2.glb'";
 const expected="damage: 25, assetUrl: '/fps-assets/dongle-rifle-design-v1.glb',\ncharge: true, assetUrl: '/fps-assets/dongle-bow-design-v1.glb'";
 assert.equal(bindBlueprintUrls(before,records,{}),expected);
 assert.equal(bindBlueprintUrls(expected,records,{}),expected);
});

test('publication refuses missing or duplicate bindings',()=>{
 const records=[{id:'rifle',url:'/old.glb'}];
 for(const source of ['',"assetUrl: '/different.glb'","assetUrl: '/old.glb', assetUrl: '/old.glb'","assetUrl: '/old.glb', assetUrl: '/fps-assets/dongle-rifle-design-v1.glb'"]){
  assert.throws(()=>bindBlueprintUrls(source,records),/ambiguous or missing/);
 }
});

test('repeated publication leaves unchanged source files alone',()=>{
 assert.deepEqual(publicationChanges([{path:'weapons.js',current:'new URLs',next:'new URLs'},{path:'manifest.json',current:'new hashes',next:'new hashes'}]),[]);
 assert.deepEqual(publicationChanges([{path:'weapons.js',current:'old URLs',next:'new URLs'},{path:'manifest.json',current:undefined,next:'new hashes'}]),[{path:'weapons.js',contents:'new URLs'},{path:'manifest.json',contents:'new hashes'}]);
 assert.deepEqual(publicationChanges([{path:'weapons.js',current:'new URLs',next:'new URLs'},{path:'manifest.json',current:'old hashes',next:'new hashes'}]),[{path:'manifest.json',contents:'new hashes'}]);
});

test('explicit active overrides survive publication and are idempotent',()=>{
 const records=[{id:'bow',url:'/fps-assets/dongle-bow-v2.glb'},{id:'lob_bomb',url:'/fps-assets/dongle-lob_bomb-v3.glb'}];
 const archived="assetUrl: '/fps-assets/dongle-bow-design-v1.glb', assetUrl: '/fps-assets/dongle-lob_bomb-design-v1.glb'";
 const active="assetUrl: '/fps-assets/dongle-bow-v2.glb', assetUrl: '/fps-assets/dongle-lob_bomb-v4.glb'";
 assert.equal(bindBlueprintUrls(archived,records),active);
 assert.equal(bindBlueprintUrls(active,records),active);
 assert.throws(()=>bindBlueprintUrls(active+", assetUrl: '/fps-assets/dongle-bow-design-v1.glb'",records),/ambiguous/);
});


test('asset publication preserves evolved gameplay and hold configuration',()=>{
 const records=[{id:'lob_bomb',url:'/fps-assets/dongle-lob_bomb-v3.glb'}];
 const before="projectile: { throw: { releaseOnUp: true } }, damage: 90, assetUrl: '/fps-assets/dongle-lob_bomb-design-v1.glb', aimSensitivity: .002";
 const after=bindBlueprintUrls(before,records);
 assert.equal(after,before.replace('/fps-assets/dongle-lob_bomb-design-v1.glb','/fps-assets/dongle-lob_bomb-v4.glb'));
 assert.equal(bindBlueprintUrls(after,records),after);
});
