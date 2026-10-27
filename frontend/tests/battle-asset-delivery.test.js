import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkBattleAssets} from '../scripts/check-battle-assets.mjs';

const frontend=fileURLToPath(new URL('../',import.meta.url));
test('a clean Git deployment includes every runtime glTF, buffer and shared texture',async()=>{
  const inventory=new Set(execFileSync('git',['ls-files','--','public/battle-assets'],{cwd:frontend,encoding:'utf8'}).trim().split(/\r?\n/).map(file=>file.replace(/^public\/battle-assets\//,'')));
  const files=await checkBattleAssets(path.join(frontend,'public/battle-assets'),{inventory});
  assert.equal(files.filter(file=>file.endsWith('.gltf')).length,20);
  assert.equal(files.filter(file=>file.endsWith('.bin')).length,20);
  assert.ok(files.some(file=>file.startsWith('exports/pbr/')));
});

test('the build check rejects a missing model, binary buffer or image even when the GLB master exists',async()=>{
  const root=await mkdtemp(path.join(tmpdir(),'battle-delivery-'));
  try{
    await mkdir(path.join(root,'exports/pbr'),{recursive:true});
    await writeFile(path.join(root,'exports/arena_layout.json'),JSON.stringify({environment:{kit:'exports/environment_kit.json'}}));
    await writeFile(path.join(root,'exports/environment_kit.json'),JSON.stringify({models:{house:{file:'exports/env_house.glb',runtimeFile:'exports/env_house.gltf'}}}));
    await writeFile(path.join(root,'exports/env_house.glb'),'master');
    await assert.rejects(checkBattleAssets(root),/env_house\.gltf/);
    await writeFile(path.join(root,'exports/env_house.gltf'),JSON.stringify({buffers:[{uri:'env_house.bin'}],images:[{uri:'pbr/paint.png'}]}));
    await assert.rejects(checkBattleAssets(root),/env_house\.bin/);
    await writeFile(path.join(root,'exports/env_house.bin'),new Uint8Array([1,2,3,4]));
    await assert.rejects(checkBattleAssets(root),/pbr\/paint\.png/);
    await writeFile(path.join(root,'exports/pbr/paint.png'),new Uint8Array([1]));
    assert.equal((await checkBattleAssets(root)).length,5);
  }finally{
    assert.equal(path.dirname(path.resolve(root)),path.resolve(tmpdir()));
    assert.ok(path.basename(root).startsWith('battle-delivery-'));
    await rm(root,{recursive:true,force:true});
  }
});
