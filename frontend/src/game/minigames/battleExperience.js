import {battleCategory} from './battleModel.js';

/** Clone only local avatar materials, leaving opponents and world materials untouched. */
export function localBodyFade(root){
  const meshes=[],materials=new Map();let cloned=false;
  const prepare=()=>{root.traverse(mesh=>{if(!mesh.material)return;const original=mesh.material;
    const list=[].concat(original).map(material=>{if(!materials.has(material))materials.set(material,material.clone());return materials.get(material);});
    meshes.push({mesh,original});mesh.material=Array.isArray(original)?list:list[0];});cloned=true;};
  return {root,set(value){const opacity=Math.max(0,Math.min(1,value));if(!cloned&&opacity>=1)return;if(!cloned)prepare();
    for(const [original,material] of materials){const transparent=original.transparent||opacity<.999;if(material.transparent!==transparent){material.transparent=transparent;material.needsUpdate=true;}material.opacity=original.opacity*opacity;material.depthWrite=original.depthWrite&&opacity>.98;}},
    dispose(){for(const {mesh,original} of meshes)mesh.material=original;for(const material of materials.values())material.dispose();meshes.length=0;materials.clear();cloned=false;}};
}
export function upgradeKeyChoice(code,choices=[]){return /^Digit[123]$/.test(code)?choices[Number(code.at(-1))-1]||null:null;}
export function damageRecapText(recap){
  const reason={combat:'교전 중 탈락',zone:'자기장 피해로 탈락',leave:'경기에서 나갔어요',survived:'이번 판 받은 피해',unknown:'탈락'}[recap?.cause]||'최근 피격';
  const rows=(recap?.entries||[]).slice(-8).reverse().map(entry=>{
    const weapon=entry.cause==='zone'?'자기장':entry.weapon==='melee'?'맨손':battleCategory(entry.weapon)?.name||'알 수 없는 공격';
    const seconds=Math.max(0,(recap.at||0)-entry.at).toFixed(1);
    return `${seconds}초 전 · ${weapon}${Number.isFinite(entry.distance)?' · 약 '+entry.distance+'m':''} · -${Number(entry.damage.toFixed(1))} HP`;
  });return {reason,rows};
}
