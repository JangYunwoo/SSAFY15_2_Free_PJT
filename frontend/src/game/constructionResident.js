import {Avatar} from './character.js';

// 캐릭터의 공유 도형·옷 텍스처는 서울섬에서도 사용한다. 현장에서는 도형 복사본만 소유한다.
export function createConstructionResident(look){
  const avatar=new Avatar(look,{height:1.7}),geometries=new Map();
  avatar.root.traverse(object=>{
    if(!object.geometry)return;
    if(!geometries.has(object.geometry))geometries.set(object.geometry,object.geometry.clone());
    object.geometry=geometries.get(object.geometry);
  });
  let disposed=false;
  return {avatar,root:avatar.root,
    carryPosition:[0,avatar.chestY(.65),avatar.frontZ()+.25],
    animate(dt,time,{moving=false,working=false,carrying=false}={}){
      if(disposed)return;
      avatar.animate(dt,time,{moving,work:working});
      if(avatar.handProp)avatar.handProp.visible=!working&&!carrying;
      if(carrying&&!working){
        for(const key of ['armL','armR'])avatar.joints[key].rotation.x=-.85;
        for(const key of ['elbowL','elbowR'])if(avatar.joints[key])avatar.joints[key].rotation.x=-.5;
      }
    },
    dispose(){if(disposed)return;disposed=true;avatar.dispose();for(const geometry of geometries.values())geometry.dispose();}
  };
}
