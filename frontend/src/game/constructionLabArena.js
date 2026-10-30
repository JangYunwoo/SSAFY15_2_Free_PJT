import * as THREE from 'three';
import {buildCoopDome} from './coopDome.js';
import {LAB_ROUNDNESS,LAB_FOUNDATION_TOP,LAB_COLUMN_HEIGHT} from './constructionLabGeometry.js';

// 공용 맵 모델은 그대로 두고 체험판에서만 둥근 비율과 지면에 닿는 골조를 사용한다.
export function buildLabArena(){
  const dome=buildCoopDome({loadModel:null});
  const building=dome.root.getObjectByName('seoul-arena');
  building.scale.z=LAB_ROUNDNESS;building.position.z=.65*(LAB_ROUNDNESS-1);
  const columns=dome.pieces.filter(p=>p.object.geometry.parameters?.height===1.57);
  const columnSet=new Set(columns);
  // 지붕을 올리기 전에는 반대편 유리의 안쪽 면이 보인다. 외벽을 양면으로 그려 뒤쪽도 막는다.
  for(const piece of dome.pieces){
    const geometry=piece.object.geometry?.parameters;
    if(geometry?.openEnded===true&&geometry.height===1.48){
      piece.object.name='lab-glass-facade';piece.object.material.side=THREE.DoubleSide;
    }
  }
  for(const [i,piece] of columns.entries()){
    piece.from=.1+i/48*.35;piece.until=.1+(i+1)/48*.35;piece.object.name='lab-grounded-column';
    const mesh=piece.object,old=mesh.geometry.parameters;
    mesh.geometry.dispose();mesh.geometry=new THREE.BoxGeometry(old.width,LAB_COLUMN_HEIGHT/1.25,old.depth);
    piece.y=(LAB_FOUNDATION_TOP+LAB_COLUMN_HEIGHT/2)/1.25;
  }
  const original=dome.update;
  dome.update=(progress,working=[],time=0,complete=false)=>{
    original(progress,working,time,complete);
    // 부재가 위에서 떠 내려오는 대신 기초에서 자라며 시공량을 보여 준다.
    for(const p of dome.pieces){
      p.object.position.y=p.y;
      if(columnSet.has(p)){
        const f=Math.max(0,Math.min(1,(progress-p.from)/(p.until-p.from)));
        p.object.scale.y=f;
        p.object.position.y=(LAB_FOUNDATION_TOP+LAB_COLUMN_HEIGHT*f/2)/1.25;
      }
    }
  };
  dome.root.scale.setScalar(1.25);dome.root.position.z=-2;
  dome.update(0);return dome;
}
