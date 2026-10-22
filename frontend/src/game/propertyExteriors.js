import * as THREE from 'three';
import { Merger } from './city.js';
import { hanokHouse } from './hanokHouse.js';

export const EXTERIOR_NAMES = { LAND:'빈 토지',HANOK:'한옥',COTTAGE:'정원 주택',GARAGE:'차고',WORKSHOP:'정비소',SHOP:'골목 상점' };

// 한옥은 서울섬의 실제 한옥 생성기를 공유한다. 나머지는 기능별 건축 외관이다.
export function makePropertyExterior(style = 'HANOK') {
  const m = new Merger();
  m.box(4.8,.12,4,'#9fb580',0,.01,0);
  m.box(1.2,.04,1.6,'#dac7a6',0,.09,1.35);
  if (style === 'LAND') {
    for (const x of [-2.1,2.1]) for (const z of [-1.7,1.7]) m.box(.1,.55,.1,'#926b4f',x,.35,z);
    m.box(3.5,.08,.08,'#d5b78c',0,.45,-1.7);
  } else if (style === 'HANOK') hanokHouse(m,0,-.25,0,3,2);
  else {
    const work = style === 'GARAGE' || style === 'WORKSHOP';
    m.box(3.5,1.7,2.4,work ? '#ced5d5' : '#f2e6ce',0,.95,-.2);
    if (style === 'COTTAGE') m.hanokRoof(3.95,2.85,.85,'#a65f4c',0,1.8,-.2);
    else m.box(3.85,.2,2.75,style === 'SHOP' ? '#ad6571' : '#5c7985',0,1.87,-.2);
    if (work) {
      m.box(2.45,1.3,.06,'#56717d',-.15,.8,1.03);
      for (let y=.3;y<1.5;y+=.22) m.box(2.4,.035,.08,'#a0b1b6',-.15,y,1.07);
    } else {
      m.box(.7,1.25,.08,'#806349',.65,.74,1.04);
      m.box(1.15,.8,.08,'#b9dae0',-.8,1.05,1.04);
      if (style === 'SHOP') {
        for (let i=0;i<7;i++) m.box(.5,.12,.65,i%2 ? '#f8e8d3' : '#ad6571',-1.5+i*.5,1.5,1.3);
      }
    }
    if (style === 'COTTAGE') for (const x of [-1.7,1.7]) m.sphere(.3,'#5b8f62',x,.4,1.4);
  }
  return m.build(new THREE.MeshStandardMaterial({vertexColors:true,roughness:1}));
}
