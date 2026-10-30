import {LAB_STAGES,LAB_SUPPLIES} from './constructionLabRules.js';

export function labSupplyView(state){
  const stage=LAB_STAGES[state.stage],supply=LAB_SUPPLIES.find(s=>s.kind===stage.material);
  const held=state.carry.filter(kind=>kind===stage.material).length;
  const reserved=!!(state.manual||state.drop||state.crane?.loaded||state.roofAssembly);
  const remaining=reserved?0:Math.max(0,stage.cost-state.stock-held);
  return {supply,kind:stage.material,required:stage.cost,remaining,active:!state.done,
    showMarker:!state.done&&!reserved&&!state.operating&&remaining>0,
    label:`이번 공정 · ${supply.name}`,detail:reserved||state.stock>=stage.cost?'자재 준비 완료 · 작업 구역에서 설치하세요':remaining===0?'모은 자재를 노란 작업 구역에 놓으세요':`${supply.name} ${stage.cost}개 필요 · ${remaining}개 더 모으세요`};
}

// 적치장 모델은 그대로 두고 현재 재료만 밝게, 나머지는 옅게 표시한다.
export function highlightLabSupply(root,active){
  root.traverse(o=>{if(!o.isMesh)return;for(const m of [o.material].flat()){
    m.emissive?.set(active?'#ffd278':'#000000');if(m.emissive)m.emissiveIntensity=active?.22:0;
    m.transparent=!active;m.opacity=active?1:.48;m.depthWrite=active;
  }});
}

export function labSupplyLabelBottom(supply,work,sceneHeight){
  const overlap=supply.left<work.right&&supply.right>work.left&&supply.top<work.bottom+6&&supply.bottom>work.top-6;
  if(!overlap)return supply.bottom;
  const height=supply.bottom-supply.top,below=work.bottom+8+height;
  if(below<=sceneHeight-12)return below;
  const above=work.top-8;return above-height>=62?above:supply.bottom;
}
