import {labMastery} from './constructionLabMastery.js';
// 각 공정의 실제 완료 비율로 외형을 복원한다. 숙련도와 무관하게 공정 끝은 동일하다.
export function labBuildingProgress(state){
  if(state.done)return 1;
  const jobs=state.team?(state.stage===1?6:3):labMastery(state.masteryClears,state.masteryXP).jobs;
  const ratio=Math.max(0,Math.min(1,(Number.isFinite(state.built)?state.built:0)/jobs));
  if(state.stage===0)return ratio*.1;
  if(state.stage===1)return .1+ratio*.35;
  if(state.stage===2)return .45+ratio*.37;
  if(state.stage===3)return .82; // 조립 중에는 열린 지붕, 크레인 안착 후에 완성한다.
  return 0;
}
