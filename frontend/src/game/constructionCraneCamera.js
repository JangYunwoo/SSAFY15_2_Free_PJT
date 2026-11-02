import * as THREE from 'three';
import {CRANE_PIVOT} from './constructionCrane.js';

// 붐 바로 뒤의 카메라는 하중을 내려다볼 때 붐을 관통한다. 측면 상단으로 옮기고
// 하중과 건물 착지면을 모두 프레임 안에 넣어 운전 중 목표를 놓치지 않게 한다.
export function craneCameraPose(cargo,target,angle,aspect=1) {
  const focus=new THREE.Vector3((cargo.x+target.x)/2,(cargo.height+target.y)/2,(cargo.z+target.z)/2);
  const span=Math.hypot(cargo.x-target.x,cargo.z-target.z,cargo.height-target.y)/2+1+(cargo.radius||0);
  const vertical=52*Math.PI/360,horizontal=Math.atan(Math.tan(vertical)*Math.max(.3,aspect));
  const cargoPoint=new THREE.Vector3(cargo.x,cargo.height,cargo.z),targetPoint=new THREE.Vector3(target.x,target.y,target.z);
  const boom=new THREE.Box3(new THREE.Vector3(0,6.825,-.2),new THREE.Vector3(12,7.175,.2));
  const mast=new THREE.Box3(new THREE.Vector3(CRANE_PIVOT.x-.36,0,CRANE_PIVOT.z-.36),new THREE.Vector3(CRANE_PIVOT.x+.36,7,CRANE_PIVOT.z+.36));
  const local=p=>new THREE.Vector3((p.x-CRANE_PIVOT.x)*Math.cos(angle)+(p.z-CRANE_PIVOT.z)*Math.sin(angle),p.y,-(p.x-CRANE_PIVOT.x)*Math.sin(angle)+(p.z-CRANE_PIVOT.z)*Math.cos(angle));
  const clear=(position,endpoint)=>{const start=local(position),end=local(endpoint),direction=end.clone().sub(start),distance=direction.length();const hit=new THREE.Ray(start,direction.normalize()).intersectBox(boom,new THREE.Vector3());const mastHit=new THREE.Ray(position,endpoint.clone().sub(position).normalize()).intersectBox(mast,new THREE.Vector3());return (!hit||hit.distanceTo(start)>=distance-.1)&&(!mastHit||mastHit.distanceTo(position)>=distance-.1);};
  let position;
  for(const side of [2.5,-2.5,4,-4,6,-6]){
    position=new THREE.Vector3(CRANE_PIVOT.x+Math.cos(angle)*1.2-Math.sin(angle)*side,8.6,CRANE_PIVOT.z+Math.sin(angle)*1.2+Math.cos(angle)*side);
    const direction=position.clone().sub(focus).normalize();
    const distance=Math.max(position.distanceTo(focus),span/Math.sin(Math.min(vertical,horizontal)));
    position.copy(focus).addScaledVector(direction,distance);position.y=Math.max(8.6,position.y);
    if(clear(position,cargoPoint)&&clear(position,targetPoint)&&clear(position,focus))break;
  }
  return {position,focus,fov:52};
}
