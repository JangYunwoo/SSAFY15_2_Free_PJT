import {readFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const defaultRoot=fileURLToPath(new URL('../public/battle-assets/',import.meta.url));

/** Follow the environment files actually requested by the runtime, including glTF dependencies. */
export async function checkBattleAssets(assetRoot=defaultRoot,{inventory}={}){
  const root=path.resolve(assetRoot),files=new Set();
  const requireFile=async relative=>{
    const absolute=path.resolve(root,relative);
    if(!absolute.startsWith(root+path.sep))throw new Error(`Invalid battle asset path: ${relative}`);
    if(files.has(relative))return absolute;
    if(inventory&&!inventory.has(relative))throw new Error(`Battle runtime file is missing from deployment: ${relative}`);
    const info=await stat(absolute).catch(()=>null);
    if(!info?.isFile()||!info.size)throw new Error(`Battle runtime file is missing or empty: ${relative}`);
    files.add(relative);return absolute;
  };
  const json=async relative=>JSON.parse(await readFile(await requireFile(relative),'utf8'));
  const layout=await json('exports/arena_layout.json');
  if(!layout.environment?.kit)return [...files];
  const kit=await json(layout.environment.kit);
  for(const [name,model]of Object.entries(kit.models)){
    const file=model.runtimeFile||`exports/env_${name}.glb`;
    const absolute=await requireFile(file);
    let document;
    if(file.endsWith('.gltf'))document=JSON.parse(await readFile(absolute,'utf8'));
    else if(file.endsWith('.glb')){
      const bytes=await readFile(absolute);
      if(bytes.length<20||bytes.readUInt32LE(0)!==0x46546c67)throw new Error(`Invalid battle GLB: ${file}`);
      document=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString('utf8'));
    }else throw new Error(`Unsupported battle model: ${file}`);
    for(const resource of [...(document.buffers||[]),...(document.images||[])]){
      if(!resource.uri||resource.uri.startsWith('data:'))continue;
      if(/^[a-z][a-z0-9+.-]*:|^\//i.test(resource.uri))throw new Error(`Battle model has an external dependency: ${file} -> ${resource.uri}`);
      const relative=path.posix.normalize(path.posix.join(path.posix.dirname(file),decodeURIComponent(resource.uri)));
      await requireFile(relative);
    }
  }
  return [...files].sort();
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const files=await checkBattleAssets(process.argv[2]||defaultRoot);
    console.log(`Battle environment delivery: ${files.length} runtime files and dependencies verified.`);
  }catch(error){console.error(error.message);process.exitCode=1;}
}
