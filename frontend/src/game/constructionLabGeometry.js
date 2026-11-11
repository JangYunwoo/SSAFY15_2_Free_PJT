import teamSpec from '../../../shared/construction-team.json' with {type:'json'};
export const LAB_TEAM_STEEL_TARGETS=teamSpec.steelTargets;
// 별도 테스트판의 둥근 외형·철골·충돌이 공유하는 치수.
export const LAB_ROUNDNESS=1.12;
export const LAB_FOUNDATION_TOP=.35;
export const LAB_COLUMN_TOP=(1.57+1.57/2)*1.25;
export const LAB_COLUMN_HEIGHT=LAB_COLUMN_TOP-LAB_FOUNDATION_TOP;
export const labColumnPosition=i=>{
  const a=i*Math.PI*2/48;
  return {x:Math.cos(a)*2.79*1.25,z:-2.8125+Math.sin(a)*2.79*.61*1.25*LAB_ROUNDNESS};
};
export const labFrameHeight=y=>y-LAB_FOUNDATION_TOP;
export const labJobSlots=jobs=>jobs===1?[1]:jobs===2?[0,2]:jobs===6?[0,1,2,3,4,5]:[0,1,2];

export const LAB_ROOF={base:2.335*1.25,halfHeight:.25,halfX:3.6,halfZ:2.5,stagingX:4.3};
