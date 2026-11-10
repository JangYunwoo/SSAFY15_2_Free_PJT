import test from 'node:test';
import assert from 'node:assert/strict';
import {buildInputSha,canonicalBytes,expectedProofPaths,validateBuildProvenance} from '../../tools/fps/blueprint_provenance.mjs';
import {compareGlbs,sha256} from '../../tools/fps/verify_blueprint_assets.mjs';

function fixture(){
 const original={id:'rifle',sha256:'source-sha'},output=Buffer.from('built GLB');
 const design={id:'rifle',blend:'assets/fps/dongle-rifle-design-v1.blend',reference:'assets/fps/blueprints/rifle.png',referenceSha:'reference-sha',registration:{unitsPerPixel:[.001,.002]},materials:{jade:{color:[0,.3,.2]}},partrecipes:{shell:{kind:'contour',owner:'body',points:[[1,2],[3,4],[5,2]]}},retainedNodes:['sight'],retentionReasons:{sight:'original aiming landmark'}};
 const paths=expectedProofPaths('rifle',['Reload']);
 const files=new Map([
  ['tools/fps/build_blueprint_assets.py',Buffer.from('builder')],
  ['tools/fps/blueprint_provenance.py',Buffer.from('input contract')],
  [design.blend,Buffer.from('editable blend')],
  ...Object.entries(paths).map(([view,path])=>[path,Buffer.from(`render ${view}`)])
 ]);
 design.buildReport={sourceSha:original.sha256,outputSha:sha256(output),renderProof:paths,provenance:{schema:1,mode:'rendered',buildInputSha:buildInputSha(design,original.sha256),builderSha:sha256(files.get('tools/fps/build_blueprint_assets.py')),canonicalizerSha:sha256(files.get('tools/fps/blueprint_provenance.py')),sourceSha:original.sha256,outputSha:sha256(output),blend:{path:design.blend,sha256:sha256(files.get(design.blend))},renderProof:Object.fromEntries(Object.entries(paths).map(([view,path])=>[view,{path,sha256:sha256(files.get(path))}]))}};
 return {design,original,output,files,validate:()=>validateBuildProvenance(design,original,output,['Reload'],async path=>{assert.ok(files.has(path),`unexpected path ${path}`);return files.get(path);})};
}

test('publication accepts evidence bound to the current build and producer normalization',async()=>{
 const f=fixture();await f.validate();
 f.design.buildReport.provenance.mode='verified-existing';await f.validate();
 Object.assign(f.design,{renderCameras:{side:{}},retiredNodes:[],fitReport:{fit:1},masks:{side:'derived'}});
 Object.assign(f.design.partrecipes.shell,{animationOwner:'weapon',visibilityOwner:'weapon',originalNodeIndex:3,originalMeshSlot:2,localFrame:'derived',motionOwners:['weapon']});
 await f.validate();
});

test('publication rejects changed authoring inputs without rebuilding',async()=>{
 const mutations=[
  d=>{d.registration.unitsPerPixel[0]*=10;},
  d=>{d.partrecipes.shell.points[0][0]+=1;},
  d=>{d.partrecipes.shell.owner='magazine';},
  d=>{d.partrecipes.shell.animationOwner='magazine';},
  d=>{d.materials.jade.color[0]=.2;},
  d=>{d.retainedNodes=[];},
  d=>{d.retentionReasons.sight='another reason';},
  d=>{d.referenceSha='another reference';}
 ];
 for(const mutate of mutations){const f=fixture();mutate(f.design);await assert.rejects(f.validate,/build inputs changed/);}
});

test('publication rejects substituted reference paths and changed proof bytes',async()=>{
 const reference=fixture();
 for(const view of Object.keys(reference.design.buildReport.renderProof))reference.design.buildReport.renderProof[view]=reference.design.reference;
 await assert.rejects(reference.validate,/render proof paths changed/);
 const swapped=fixture();swapped.design.buildReport.renderProof.side='.audit/fps-blueprint-pilot-bow-side.png';
 await assert.rejects(swapped.validate,/render proof paths changed/);
 const changed=fixture();changed.files.set(changed.design.buildReport.renderProof.side,Buffer.from('modified PNG'));
 await assert.rejects(changed.validate,/render proof changed: side/);
 const missing=fixture();delete missing.design.buildReport.provenance.renderProof.side;
 await assert.rejects(missing.validate,/render proof views changed/);
});

test('publication rejects changed blend, output, source, builder, or missing provenance',async()=>{
 for(const [path,pattern] of [['assets/fps/dongle-rifle-design-v1.blend',/editable blend changed/],['tools/fps/build_blueprint_assets.py',/builder changed/],['tools/fps/blueprint_provenance.py',/input contract changed/]]){
  const f=fixture();f.files.set(path,Buffer.from('changed'));await assert.rejects(f.validate,pattern);
 }
 const output=fixture();output.output[0]^=1;await assert.rejects(output.validate,/provenance output changed/);
 const source=fixture();source.original.sha256='changed';await assert.rejects(source.validate,/build inputs changed/);
 const missing=fixture();delete missing.design.buildReport.provenance;await assert.rejects(missing.validate,/missing build provenance/);
 const unrendered=fixture();unrendered.design.buildReport.provenance.mode='unrendered';await assert.rejects(unrendered.validate,/no rendered evidence/);
});

test('canonical encoding is stable across numeric spelling, key order and UTF-8 keys',()=>{
 const vector={'한글':[1,1e-7,-0,true,null,'é'],a:1.5};
 const expected='7b73313a61643ff800000000000073363aed959ceab8805b643ff0000000000000643e7ad7f29abcaf48640000000000000000746e73323ac3a95d7d';
 assert.equal(canonicalBytes(vector).toString('hex'),expected);
 assert.equal(canonicalBytes({'한글':[1.0,.0000001,0,true,null,'é'],a:1.5}).toString('hex'),expected);
 assert.equal(canonicalBytes({a:1.5,'한글':[1,.0000001,0,true,null,'é']}).toString('hex'),expected);
 assert.throws(()=>canonicalBytes({a:Infinity}),/nonfinite/);
 const f=fixture(),before=buildInputSha(f.design,f.original.sha256);
 f.design.partrecipes.second={kind:'contour',owner:'body'};
 const ordered=buildInputSha(f.design,f.original.sha256);
 assert.notEqual(ordered,before);
 f.design.partrecipes=Object.fromEntries(Object.entries(f.design.partrecipes).reverse());
 assert.notEqual(buildInputSha(f.design,f.original.sha256),ordered);
});

test('preservation rejects a changed default scene or root scene list',()=>{
 const original={json:{nodes:[{name:'weapon'}],animations:[],scene:0,scenes:[{nodes:[0]}]},bin:Buffer.alloc(0)};
 assert.deepEqual(compareGlbs(original,structuredClone(original)),[]);
 for(const mutation of [json=>{json.scene=1;},json=>{json.scenes[0].nodes=[];},json=>{delete json.scenes;}]){
  const changed=structuredClone(original);mutation(changed.json);
  assert.match(compareGlbs(original,changed).join('\n'),/original scene roots or default scene changed/);
 }
});
