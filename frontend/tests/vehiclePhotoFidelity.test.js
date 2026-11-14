import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toonify } from '../src/game/myVehicle.js';
import { createJob } from '../src/api/generationApi.js';
import { invalidateSession } from '../src/api/v1.js';
import { resultView, failureView } from '../src/vehicle/generationUx.js';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

test('real GLB fixture retains known linear COLOR_0 through loader and game material setup',async()=>{
  const data=readFileSync(new URL('./fixtures/vehicle-photo-linear.glb',import.meta.url));
  const gltf=await new Promise((resolve,reject)=>new GLTFLoader().parse(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'',resolve,reject));
  toonify(gltf.scene);let seen=0;
  gltf.scene.traverse(mesh=>{if(!mesh.isMesh)return;seen++;assert.equal(mesh.material.isMeshStandardMaterial,true);
    const color=mesh.geometry.attributes.color;assert.ok(Math.abs(color.getX(0)-.03310476657)<1e-7);assert.ok(Math.abs(color.getZ(0)-.60382733886)<1e-7);
  });
  assert.equal(seen,1);
});

test('photo marker keeps source PBR and linear vertex colours with horizon patch; legacy keeps toon',()=>{
  for(const mode of ['vertex-color-projection-v2','hunyuan-paint-albedo-v1']) {
    const scene=new THREE.Group();scene.userData.seoulislandVehicle={contract:'seoulisland-vehicle-v3',generationMode:'REALISTIC_PHOTO',materialMode:mode};
    const geometry=new THREE.BoxGeometry();const colors=new Float32Array(geometry.attributes.position.count*3).fill(.13);
    geometry.setAttribute('color',new THREE.BufferAttribute(colors.slice(),3));
    const texture=new THREE.Texture();const material=new THREE.MeshStandardMaterial({map:texture,vertexColors:true,roughness:.67,metalness:.2});
    const mesh=new THREE.Mesh(geometry,material);scene.add(mesh);toonify(scene);
    assert.equal(mesh.material.isMeshStandardMaterial,true);assert.equal(mesh.material.map,texture);
    assert.equal(mesh.material.roughness,.67);assert.equal(mesh.material.metalness,.2);
    assert.notEqual(mesh.material,material);assert.equal(mesh.material.defines.NO_GRADE,'');
    assert.deepEqual(geometry.attributes.color.array,colors);
    assert.equal(geometry.userData.softened,undefined);
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    mesh.material.onBeforeCompile(shader);assert.ok(shader.uniforms.uCurve);
    assert.equal(mesh.material.clone().defines.NO_GRADE,'');
  }
  const legacy=new THREE.Group(),mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());legacy.add(mesh);toonify(legacy);
  assert.equal(mesh.material.isMeshToonMaterial,true);
});

test('multi-view confirmation is sent explicitly and false is never treated as missing',async t=>{
  invalidateSession();const bodies=[];
  t.mock.method(globalThis,'fetch',async(_url,options)=>{bodies.push(JSON.parse(options.body));return new Response('{}',{status:202});});
  await createJob([{fileId:'one',viewRole:'FRONT'},{fileId:'two',viewRole:'RIGHT'}],'key','REALISTIC_PHOTO',true);
  await createJob('one','other','GAME_DESIGN',false);
  assert.equal(bodies[0].sameSubjectConfirmed,true);assert.equal(bodies[1].sameSubjectConfirmed,false);
});

test('photo result distinguishes projection, texture, unknown history and template substitution',()=>{
  const job={mode:'REALISTIC_PHOTO',artifact:{validationReport:{generation:{materialMode:'vertex-color-projection-v2'}}}};
  assert.match(resultView(job).photoNote,/별도 texture 합성.*사용하지/);
  job.artifact.validationReport.generation.materialMode='hunyuan-paint-albedo-v1';assert.match(resultView(job).photoNote,/정확한 복원은 보장하지/);
  delete job.artifact.validationReport.generation.materialMode;assert.match(resultView(job).photoNote,/확인되지/);
  job.artifact.validationReport.generation.fallbackUsed=true;assert.equal(resultView(job).template,true);
  for(const code of ['INPUT_BACKGROUND_REMOVAL_FAILED','INPUT_PHOTO_SUBJECT_TOO_SMALL','INPUT_PHOTO_EDGE_CONTACT','INPUT_COLOR_PROFILE_INVALID']) {
    const view=failureView({status:'FAILED',errorCode:code});assert.equal(view.kind,'input');assert.equal(view.canRetry,false);
  }
});
