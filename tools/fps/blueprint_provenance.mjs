import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {sha256} from './verify_blueprint_assets.mjs';

const derivedFields = new Set(['buildReport','renderCameras','retiredNodes','fitReport','masks']);
const derivedPartFields = new Set(['originalNodeIndex','originalMeshSlot','localFrame','motionOwners']);

export function canonicalBytes(value) {
 if(value === null)return Buffer.from('n');
 if(typeof value === 'boolean')return Buffer.from(value?'t':'f');
 if(typeof value === 'number'){
  if(!Number.isFinite(value))throw Error('build input contains a nonfinite number');
  const bytes=Buffer.alloc(9);bytes[0]=100;bytes.writeDoubleBE(value===0?0:value,1);return bytes;
 }
 if(typeof value === 'string'){
  const bytes=Buffer.from(value,'utf8');return Buffer.concat([Buffer.from(`s${bytes.length}:`),bytes]);
 }
 if(Array.isArray(value))return Buffer.concat([Buffer.from('['),...value.map(canonicalBytes),Buffer.from(']')]);
 if(typeof value === 'object'){
  const keys=Object.keys(value).sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b)));
  return Buffer.concat([Buffer.from('{'),...keys.flatMap(key=>[canonicalBytes(key),canonicalBytes(value[key])]),Buffer.from('}')]);
 }
 throw Error(`unsupported build input ${typeof value}`);
}

export function buildInputSha(design,sourceSha){
 const inputs=Object.fromEntries(Object.entries(design).filter(([key])=>!derivedFields.has(key)));
 inputs.materials=Object.entries(inputs.materials);
 inputs.partrecipes=Object.entries(inputs.partrecipes).map(([name,part])=>[name,{
  animationOwner:'weapon',visibilityOwner:'weapon',...Object.fromEntries(Object.entries(part).filter(([key])=>!derivedPartFields.has(key)))
 }]);
 return sha256(canonicalBytes({design:inputs,sourceSha}));
}

export function expectedProofPaths(id,clipNames){
 const clip=['Draw','Reload','Attack','Throw'].find(name=>clipNames.includes(name));
 assert.ok(clip,`${id}: no supported proof clip`);
 const views=['side','cosmetic-side','reverse','top','underside','front','three-quarter',`${clip}-0.5`,`${clip}-1.0`];
 return Object.fromEntries(views.map(view=>[view,`.audit/fps-blueprint-pilot-${id}-${view.toLowerCase()}.png`]));
}

export async function validateBuildProvenance(design,original,outputBytes,clipNames,read=readFile){
 const prefix=`${original.id}: `, report=design.buildReport, provenance=report?.provenance;
 assert.equal(design.id,original.id,prefix+'recipe ID changed');
 assert.equal(design.blend,`assets/fps/dongle-${original.id}-design-v1.blend`,prefix+'blend path changed');
 assert.equal(provenance?.schema,1,prefix+'missing build provenance');
 assert.ok(['rendered','verified-existing'].includes(provenance.mode),prefix+'build has no rendered evidence');
 assert.equal(provenance.buildInputSha,buildInputSha(design,original.sha256),prefix+'build inputs changed; rebuild required');
 assert.equal(provenance.builderSha,sha256(await read('tools/fps/build_blueprint_assets.py')),prefix+'builder changed; verification required');
 assert.equal(provenance.canonicalizerSha,sha256(await read('tools/fps/blueprint_provenance.py')),prefix+'input contract changed; verification required');
 assert.equal(provenance.sourceSha,original.sha256,prefix+'provenance source changed');
 assert.equal(report.sourceSha,original.sha256,prefix+'report source changed');
 assert.equal(provenance.outputSha,sha256(outputBytes),prefix+'provenance output changed');
 assert.equal(report.outputSha,provenance.outputSha,prefix+'report output changed');
 assert.deepEqual(provenance.blend,{path:design.blend,sha256:sha256(await read(design.blend))},prefix+'editable blend changed');
 const expected=expectedProofPaths(original.id,clipNames);
 assert.deepEqual(report.renderProof,expected,prefix+'render proof paths changed');
 assert.deepEqual(Object.keys(provenance.renderProof).sort(),Object.keys(expected).sort(),prefix+'render proof views changed');
 for(const [view,path] of Object.entries(expected)){
  assert.deepEqual(provenance.renderProof[view],{path,sha256:sha256(await read(path))},prefix+`render proof changed: ${view}`);
 }
}
