import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {RESIDENCES,residenceDoor} from '../frontend/src/data/residences.js';

// The frontend remains canonical; the server consumes this checked artifact.
export function agentHomeEntrances(){return {version:1,buildings:RESIDENCES.map(b=>({code:b.code,name:b.name,...residenceDoor(b),yaw:b.rotY??0}))};}
if(process.argv[1] && fileURLToPath(import.meta.url)===fs.realpathSync(process.argv[1])){
  const target=new URL('../shared/agent-home-entrances.json',import.meta.url),text=JSON.stringify(agentHomeEntrances(),null,2)+'\n';
  if(process.argv.includes('--check')){if(fs.readFileSync(target,'utf8')!==text)throw new Error('Residential entrances changed: run node scripts/export-agent-home-entrances.mjs');}
  else fs.writeFileSync(target,text);
}
