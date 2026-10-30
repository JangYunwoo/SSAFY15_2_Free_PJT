import * as THREE from 'three';

export function buildLabWorkMarker(){
  const root=new THREE.Group();root.name='active-work-location';
  const mat=(color,opacity=1)=>new THREE.MeshBasicMaterial({color,transparent:true,opacity,depthTest:false,depthWrite:false,side:THREE.DoubleSide});
  const ring=new THREE.Mesh(new THREE.TorusGeometry(1.06,.065,6,48),mat('#ffcc52'));ring.rotation.x=Math.PI/2;ring.position.y=.04;
  const outline=new THREE.Mesh(new THREE.RingGeometry(1.16,1.21,48),mat('#fff9df'));outline.rotation.x=-Math.PI/2;outline.position.y=.045;
  const glow=new THREE.Mesh(new THREE.CircleGeometry(.96,48),mat('#ffcf63',.18));glow.rotation.x=-Math.PI/2;glow.position.y=.025;
  const pin=new THREE.Mesh(new THREE.ConeGeometry(.25,.48,4),mat('#ffbd39'));pin.rotation.z=Math.PI;pin.position.y=1.35;
  const stem=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,.12,0),new THREE.Vector3(0,1.05,0)]),new THREE.LineDashedMaterial({color:'#ffe18a',dashSize:.13,gapSize:.09,depthTest:false,depthWrite:false,transparent:true,opacity:.9}));stem.computeLineDistances();
  root.add(glow,outline,ring,stem,pin);root.traverse(o=>{o.renderOrder=18;o.castShadow=o.receiveShadow=false;});
  return {root,ring,outline,glow,pin,key:null,changedAt:0};
}

export function updateLabWorkMarker(marker,{x,y,z,time,key,visible=true}){
  if(marker.key!==key){marker.key=key;marker.changedAt=time;}
  marker.root.position.set(x,y,z);marker.root.visible=visible;
  const fresh=time-marker.changedAt<2.5,pulse=1+Math.sin(time*(fresh?7:3))*(fresh?.12:.05);
  marker.ring.scale.setScalar(pulse);marker.outline.scale.setScalar(1+(pulse-1)*.5);
  marker.glow.material.opacity=fresh?.23+.08*Math.sin(time*7):.16;
  marker.pin.position.y=1.35+Math.sin(time*3)*.12;
}

export function labWorkMarkerText(state,stage){
  const job=`${state.built+1}/${stage.jobs}`;
  if(state.manual)return `시공 중 · ${job}`;
  if(state.crane?.loaded||state.drop)return `납품 완료 · ${job}`;
  if(state.stock>=stage.cost)return `${stage.method==='tamp'?'E를 유지해 작업 진행':'자재 준비 완료'} · ${job}`;
  return `${state.built?'다음 자재 놓을 곳':'자재 놓을 곳'} · ${job} (${state.stock}/${stage.cost})`;
}

export function labWorkMarkerScreenPosition(point,width,height,labelWidth){
  const half=Math.min(labelWidth/2,Math.max(0,width/2-10));
  return {left:Math.max(half+10,Math.min(width-half-10,(point.x*.5+.5)*width)),
    top:Math.max(62,Math.min(Math.max(62,height-65),(-point.y*.5+.5)*height))};
}
