import {CRANE_PIVOT} from './constructionCrane.js';
import {LAB_ROOF} from './constructionLabGeometry.js';

// buildLabCrane의 받침·격자 기둥·운전실 외곽. 붐과 카운터웨이트는
// 최대 인양 높이 6.1m보다 위에 있으며, 지붕과 겹치는 고정 구조물을 검사한다.
export const LAB_CRANE_SOLIDS=[
  {part:'base',x0:-.7,x1:.7,z0:-.7,z1:.7,y0:0,y1:.3},
  {part:'mast',x0:-.35,x1:.35,z0:-.4,z1:.35,y0:.3,y1:7},
  {part:'cabin',x0:-.05,x1:.95,z0:.095,z1:.945,y0:5.45,y1:6.24},
].map(b=>({...b,x0:b.x0+CRANE_PIVOT.x,x1:b.x1+CRANE_PIVOT.x,z0:b.z0+CRANE_PIVOT.z,z1:b.z1+CRANE_PIVOT.z}));

export function roofCraneContact(p){
  for(const box of LAB_CRANE_SOLIDS){
    if(p.height+LAB_ROOF.halfHeight<=box.y0+1e-7||p.height-LAB_ROOF.halfHeight>=box.y1-1e-7)continue;
    const dx=Math.max(box.x0-p.x,0,p.x-box.x1),dz=Math.max(box.z0-p.z,0,p.z-box.z1);
    if((dx/LAB_ROOF.halfX)**2+(dz/LAB_ROOF.halfZ)**2<1-1e-7)return box.part;
  }
  return null;
}

// 승강 경로의 첫 접촉에서 멈춘다. 기둥을 높은 바닥으로 취급해 위로 튀지 않는다.
export function constrainRoofHoist(crane,previous,pose){
  const start=previous.height,end=crane.height;
  const steps=Math.max(1,Math.ceil(Math.abs(end-start)/.025));let safe=0;
  for(let i=1;i<=steps;i++){
    const t=i/steps;
    if(roofCraneContact({...pose,height:start+(end-start)*t})){
      let lo=safe,hi=t;
      for(let n=0;n<16;n++){const mid=(lo+hi)/2;if(roofCraneContact({...pose,height:start+(end-start)*mid}))hi=mid;else lo=mid;}
      crane.height=start+(end-start)*lo;crane.hoist=0;return true;
    }
    safe=t;
  }
  return false;
}
