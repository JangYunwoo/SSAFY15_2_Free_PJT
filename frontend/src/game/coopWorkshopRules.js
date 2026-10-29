import { DOME_BOUNDS } from './coopDome.js';

export const WORKSHOP_SCALE = 4;
export const WORKSHOP_SPAWN = { x: 0, z: 11.2 };
export function workshopActivity(session, now, online = true) {
  const celebrate=session.phase==='CELEBRATE',touringTime=now<(session.tourEndsAt||session.resetAt||0);
  return {canMove:online&&(!celebrate||!touringTime)&&['WAITING','READY','PLAYING'].includes(session.status),
    touring:(session.status==='FINISHED'&&session.outcome==='SUCCESS'||celebrate)&&touringTime};
}
export function roomPoint(session, point) {
  const k=session.workshopScale || WORKSHOP_SCALE;
  return {x:(point.x-session.siteX)*k,z:(point.z-session.siteZ)*k};
}
export function serverPoint(session, point) {
  const k=session.workshopScale || WORKSHOP_SCALE;
  return {x:session.siteX+point.x/k,z:session.siteZ+point.z/k};
}
export function workshopStep(pos, dx, dz, scale=WORKSHOP_SCALE) {
  const radius=.38,b=DOME_BOUNDS;
  const blocked=(x,z)=>x>b.x0*scale-radius&&x<b.x1*scale+radius&&z>b.z0*scale-radius&&z<b.z1*scale+radius;
  const x=Math.max(-19,Math.min(19,pos.x+dx)),z=Math.max(-17,Math.min(17,pos.z+dz));
  const nx=blocked(x,pos.z)?pos.x:x;
  return {x:nx,z:blocked(nx,z)?pos.z:z};
}
export function workshopActions(session,myId) {
  const me=session?.players?.find(p=>p.playerId===myId);
  if(session?.status!=='PLAYING'||session.phase==='CELEBRATE'||!me||!me.online||me.left!=='NONE')return [];
  const actions=[];
  for(const slot of session.slots || []) {
    if(slot.by&&slot.by!==myId)continue;
    const need=(slot.required ?? session.costPerAssembly ?? 2)-(slot.stock||0);
    const deliver=me.carry>0&&need>0&&!slot.by;
    actions.push({...roomPoint(session,slot),kind:deliver?'coopDeliver':'coopAssemble',slot:slot.slot,task:slot.task,
      label:deliver?`작업 ${slot.slot+1} · 자재 놓기 (${Math.min(me.carry,need)}개)`:
        session.phase==='ROOF'?(slot.by?'함께 지붕 올리는 중 · E 유지':'지붕 올리기 · E 길게'):
        slot.by?(session.skillGame?'초록 구간에서 E / Space!':'조립 중… E를 누르고 있어요'):need>0?`작업 ${slot.slot+1} · 자재 ${need}개 필요`:`작업 ${slot.slot+1} · ${session.skillGame?'타이밍 조립 시작 (E)':'조립하기 (E 길게)'}`});
  }
  if(session.phase!=='ROOF'&&me.carry<(session.carryMax || 3))for(const m of session.materials || [])actions.push({...roomPoint(session,m),kind:'coopPick',materialId:m.id,label:'자재 줍기'});
  return actions;
}

// 지금 손에 든 자재와 준비 상태를 기준으로 다음 목표를 고른다.
export function workshopTarget(session,myId,position) {
  const actions=workshopActions(session,myId);
  const me=session?.players?.find(p=>p.playerId===myId);
  if(session?.slots?.some(s=>s.by===myId))return null;
  const ready=actions.filter(a=>{const slot=session.slots.find(s=>s.slot===a.slot);return a.kind==='coopAssemble'&&slot?.stock>=(slot?.required??session.costPerAssembly??2);});
  const choices=ready.length?ready:actions.filter(a=>me?.carry>0?a.kind==='coopDeliver':a.kind==='coopPick');
  return choices.reduce((best,a)=>!best||Math.hypot(a.x-position.x,a.z-position.z)<Math.hypot(best.x-position.x,best.z-position.z)?a:best,null);
}

// 건물 네 모서리를 연결한 짧은 경로에서 첫 목표를 선택한다. 화살표가 벽을 가리키지 않게 한다.
export function workshopWaypoint(start,target,scale=WORKSHOP_SCALE) {
  const b=DOME_BOUNDS,pad=.38,x0=b.x0*scale-pad,x1=b.x1*scale+pad,z0=b.z0*scale-pad,z1=b.z1*scale+pad;
  const nodes=[start,target,{x:x0,z:z0},{x:x1,z:z0},{x:x0,z:z1},{x:x1,z:z1}];
  function clear(a,b){
    // 열린 직사각형과 선분의 교차 구간 (모서리/외곽을 잇는 선분은 허용).
    let lo=0,hi=1;
    for(const [p,d,min,max]of[[a.x,b.x-a.x,x0+1e-5,x1-1e-5],[a.z,b.z-a.z,z0+1e-5,z1-1e-5]]){
      if(Math.abs(d)<1e-9){if(p<=min||p>=max)return true;continue;}
      const u=(min-p)/d,v=(max-p)/d;lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));
    }
    return lo>=hi;
  }
  const distance=nodes.map(()=>Infinity),previous=nodes.map(()=>-1),done=new Set();distance[0]=0;
  for(let i=0;i<nodes.length;i++){
    let current=-1;for(let j=0;j<nodes.length;j++)if(!done.has(j)&&(current<0||distance[j]<distance[current]))current=j;
    if(current<0||!Number.isFinite(distance[current])||current===1)break;done.add(current);
    for(let j=1;j<nodes.length;j++)if(j!==current&&clear(nodes[current],nodes[j])){
      const cost=distance[current]+Math.hypot(nodes[current].x-nodes[j].x,nodes[current].z-nodes[j].z);
      if(cost<distance[j]){distance[j]=cost;previous[j]=current;}
    }
  }
  let first=1;while(previous[first]>0)first=previous[first];
  return nodes[first];
}
