import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {compareGlbs,parseGlb,sha256} from './verify_blueprint_assets.mjs';
import {validateBuildProvenance} from './blueprint_provenance.mjs';

export const activeAssetOverrides = Object.freeze({ bow: '/fps-assets/dongle-bow-v2.glb', lob_bomb: '/fps-assets/dongle-lob_bomb-v4.glb' });

export function bindBlueprintUrls(source, records, overrides = activeAssetOverrides) {
 let result=source;
 for(const record of records){
  const next=`assetUrl: '${overrides[record.id] ?? `/fps-assets/dongle-${record.id}-design-v1.glb`}'`;
  const candidates=[...new Set([record.url, `/fps-assets/dongle-${record.id}-design-v1.glb`, overrides[record.id]].filter(Boolean))].map(url=>`assetUrl: '${url}'`);
  const present=candidates.flatMap(binding=>Array(result.split(binding).length-1).fill(binding));
  if(present.length!==1)throw Error(`ambiguous or missing asset binding: ${record.id}`);
  result=result.replace(present[0],next);
 }
 return result;
}

export function publicationChanges(files){
 return files.filter(file=>file.current!==file.next).map(({path,next})=>({path,contents:next}));
}

async function main(){
 const inventory=JSON.parse(await readFile('assets/fps/blueprint-inventory.json','utf8'));
 assert.equal(inventory.records.length,31);
 const sourcePath='frontend/src/game/fps/weapons.js';
 const source=await readFile(sourcePath,'utf8');
 const weapons=[];
 for(const original of inventory.records){
  const recipe=`assets/fps/dongle-${original.id}-design-v1.json`;
  const recipeBytes=await readFile(recipe),design=JSON.parse(recipeBytes.toString('utf8'));
  const bytes=await readFile(design.glb), oldBytes=await readFile(original.path), image=await readFile(design.reference);
  assert.equal(sha256(oldBytes),original.sha256,`${original.id} original changed`);
  assert.equal(design.sourceGlb,original.path);
  assert.equal(design.glb,`frontend/public/fps-assets/dongle-${original.id}-design-v1.glb`);
  assert.equal(design.reference,`assets/fps/blueprints/${original.id}.png`);
  assert.equal(design.referenceSha,sha256(image));
  assert.equal(design.buildReport.outputSha,sha256(bytes));
  assert.deepEqual(design.buildReport.centralSightRayOccluders,[]);
  const before=parseGlb(oldBytes),after=parseGlb(bytes);
  assert.deepEqual(compareGlbs(before,after),[],original.id);
  assert.deepEqual(after.json.nodes,before.json.nodes);
  assert.deepEqual(after.bin.subarray(0,before.bin.length),before.bin);
  assert.ok(design.buildReport.partTopology.every(part=>part.closed&&part.volume>0&&part.nonManifoldEdges===0));
  await validateBuildProvenance(design,original,bytes,after.json.animations.map(clip=>clip.name));
  weapons.push({id:original.id,path:`/fps-assets/dongle-${original.id}-design-v1.glb`,glb:design.glb,sha256:sha256(bytes),bytes:bytes.length,recipe,recipeSha:sha256(recipeBytes),reference:design.reference,referenceSha:design.referenceSha,blend:design.blend,original:original.path,originalSha:original.sha256,clips:after.json.animations.map(clip=>clip.name),newTriangles:design.buildReport.newTriangles});
 }
 const next=bindBlueprintUrls(source,inventory.records);
 assert.equal(next.replace(/assetUrl:\s*'[^']*'/g,"assetUrl: '<URL>'"),source.replace(/assetUrl:\s*'[^']*'/g,"assetUrl: '<URL>'"),'publication changes only asset URLs');
 const manifest={schema:1,scope:'Blueprint-derived exterior mesh replacement. All original nodes and animation resources preserved.',weapons};
 if(process.argv.includes('--apply')){
  const manifestPath='assets/fps/blueprint-manifest.json';
  const currentManifest=await readFile(manifestPath,'utf8').catch(error=>{if(error.code==='ENOENT')return undefined;throw error;});
  const changes=publicationChanges([{path:manifestPath,current:currentManifest,next:JSON.stringify(manifest,null,2)+'\n'},{path:sourcePath,current:source,next}]);
  for(const change of changes)await writeFile(change.path,change.contents);
 }
 console.log(JSON.stringify({mode:process.argv.includes('--apply')?'applied':'validated-only',weapons:weapons.length,clips:weapons.reduce((sum,weapon)=>sum+weapon.clips.length,0),bytes:weapons.reduce((sum,weapon)=>sum+weapon.bytes,0)}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error(error.message);process.exitCode=1;});
