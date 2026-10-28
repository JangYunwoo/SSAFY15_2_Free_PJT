import * as THREE from 'three';
import { Merger } from './city.js';
import { hanokHouse } from './hanokHouse.js';
import { FARM_ISLAND, FARM_PIER, FARM_TOWER } from './farmIsland.js';

export const EXTERIOR_NAMES = { FARM:'농장 빌딩 텃밭',FARM_ISLAND:'농장섬 전체',LAND:'빈 토지',HANOK:'기와 주택',COTTAGE:'정원 주택',LOFT:'테라스 주택',GARAGE:'차고',WORKSHOP:'정비소',APT_301:'하늘아파트 301호',APT_302:'하늘아파트 302호',APT_501:'하늘아파트 501호',OFFICE_601:'리프 오피스텔 601호',OFFICE_602:'리프 오피스텔 602호',APT_SONGPA:'송파 햇살아파트',OFFICE_SONGPA:'송파 별빛오피스텔',FARM_GARDEN:'작은 텃밭',FARM_RIVER:'물길 농지',FARM_FIELD:'너른 밭',FARM_ORCHARD:'과수 농지' };

// 한옥은 동글스울의 실제 한옥 생성기를 공유한다. 나머지는 기능별 건축 외관이다.
export function makePropertyExterior(style = 'HANOK') {
  const m = new Merger();
  if (style === 'FARM_ISLAND') {
    // 같은 섬 데이터로 선착장과 농장 빌딩을 축소 표시한다 (섬 밭 8구역은 V68 에서 농장 빌딩으로 옮김).
    const scale = .075;
    m.box(5.8,.07,5.4,'#9bc9ca',0,-.16,0);
    m.sphere(1,'#d9c99c',0,-.1,0,FARM_ISLAND.rx*scale,.18,FARM_ISLAND.rz*scale);
    m.sphere(1,'#a5bb7b',0,0,0,FARM_ISLAND.rx*scale*.9,.16,FARM_ISLAND.rz*scale*.9);
    m.box(.2,.08,.6,'#b18f66',0,.08,(FARM_PIER.shore-FARM_ISLAND.z)*scale-.2);
    m.box(.18,.03,3.7,'#dfcda4',0,.17,-.1);
    m.box(2.8,.03,.15,'#dfcda4',0,.17,.49);
    m.box(.9,.03,.55,'#e4d6b2',0,.17,-.75);
    const tx=(FARM_TOWER.x-FARM_ISLAND.x)*scale,tz=(FARM_TOWER.z-FARM_ISLAND.z)*scale;
    m.box(FARM_TOWER.w*scale,.5,FARM_TOWER.d*scale,'#f4efe2',tx,.42,tz);
    m.box(FARM_TOWER.w*scale+.04,.05,FARM_TOWER.d*scale+.04,'#6e9e3a',tx,.68,tz);
    return m.build(new THREE.MeshStandardMaterial({vertexColors:true,roughness:1}));
  }
  if (style === 'FARM') {
    // 농장 빌딩 텃밭: 층을 쌓은 빌딩 + 꼭대기 테라스의 4 × 4 텃밭 (층마다 텃밭 16개)
    m.box(4.8,.12,4,'#9fb580',0,.01,0);
    for (let f=0;f<3;f++) { m.box(3.4,.8,2.8,'#f4efe2',0,.5+f*.85,0); m.box(3.46,.08,2.86,'#6e9e3a',0,.92+f*.85,0); }
    for (let r=0;r<4;r++) for (let c=0;c<4;c++) {
      const x=-1.2+c*.8,z=-.95+r*.63,mine=r===1&&c===2;
      m.box(.62,.06,.46,mine?'#8a5a32':'#a5774c',x,2.99,z);
      m.box(.08,.12,.08,mine?'#ffd23f':'#78a266',x,3.07,z);
    }
    m.box(.9,.6,.5,'#f4efe2',0,3.25,-1.2);
    return m.build(new THREE.MeshStandardMaterial({vertexColors:true,roughness:1}));
  }
  m.box(4.8,.12,4,'#9fb580',0,.01,0);
  m.box(1.2,.04,1.6,'#dac7a6',0,.09,1.35);
  if (style.startsWith('FARM_')) {
    const orchard=style==='FARM_ORCHARD',river=style==='FARM_RIVER',field=style==='FARM_FIELD';
    const rows=orchard?2:field?5:3;
    for(let row=0;row<rows;row++) {
      const z=-1.3+row*(2.6/Math.max(rows-1,1));
      m.box(3.6,.1,.35,'#9a7852',0,.14,z);
      for(let column=0;column<(orchard?3:5);column++) {
        const x=-1.45+column*(2.9/(orchard?2:4));
        if(orchard) {
          m.box(.12,.65,.12,'#876343',x,.48,z);
          m.sphere(.44,'#7da164',x,1.05,z);
          m.sphere(.09,'#ce9560',x+.27,1.09,z+.2);
        } else {
          m.box(.04,.21,.04,'#6e8c52',x,.3,z);
          m.sphere(field?.12:.16,row%2?'#86aa66':'#648e5b',x-.08,.42,z);
          m.sphere(field?.12:.16,'#99b776',x+.08,.43,z);
        }
      }
    }
    for(const x of [-2.12,2.12]) for(const z of [-1.65,0,1.65])m.box(.08,.55,.08,'#a28864',x,.35,z);
    for(const x of [-2.12,2.12])m.box(.06,.06,3.3,'#ccb48d',x,.55,0);
    if(river) {m.box(.3,.03,3.4,'#8ab9c2',1.88,.14,0);m.box(.08,.08,3.4,'#d2c4a0',1.65,.17,0);}
    if(field) {m.box(.6,.45,.5,'#c6a775',1.75,.4,-1.55);m.box(.72,.06,.6,'#8c7353',1.75,.65,-1.55);}
    if(style==='FARM_GARDEN') {m.box(.6,.42,.06,'#f5e7be',-1.8,.82,1.65);m.box(.06,.7,.06,'#98754f',-1.8,.44,1.65);}
  } else if (style === 'LAND') {
    for (const x of [-2.1,2.1]) for (const z of [-1.7,1.7]) m.box(.1,.55,.1,'#926b4f',x,.35,z);
    m.box(3.5,.08,.08,'#d5b78c',0,.45,-1.7);
  } else if (style === 'HANOK') hanokHouse(m,0,-.25,0,3,2);
  else if (style.startsWith('APT_')) {
    // One shared apartment shell; the purchased unit is highlighted, not the whole building.
    const unit=style.slice(4),floor=Number(unit[0]),column=Number(unit[2])-1;
    m.box(3.5,5.5,2.4,'#e4dfcc',0,2.9,-.2);
    m.box(3.8,.22,2.65,'#637f82',0,5.75,-.2);
    m.box(.7,.8,.1,'#63817d',0,.5,1.05);
    for(let level=1;level<=5;level++) for(let col=0;col<2;col++) {
      const x=col===0?-.92:.92,y=.5+level*.87,selected=level===floor&&col===column;
      m.box(1.24,.72,.15,selected?'#e2ae62':'#869d9a',x,y,1.06);
      m.box(1.04,.53,.17,selected?'#ffe7a0':'#b5d5dc',x,y,1.1);
      m.box(1.38,.08,.45,selected?'#b07868':'#a5b9b2',x,y-.43,1.19);
      m.box(.04,.53,.2,'#f5f0df',x,y,1.16);
    }
    for(const x of [-2,2]) m.sphere(.32,'#739762',x,.4,1.4);
  } else if(style.startsWith('OFFICE_')) {
    const unit=style.slice(7),floor=Number(unit[0]),column=Number(unit[2])-1;
    m.box(4.6,.14,3.6,'#c8c4b1',0,.15,0);
    m.box(3.2,6,2.45,'#e6e2d2',-.2,3.2,-.2);
    m.box(.65,5.8,2.5,'#83a9a5',1.1,3.2,-.2);
    m.box(3.5,.2,2.7,'#607f79',-.2,6.25,-.2);
    m.box(.7,.85,.15,'#6b9895',-.2,.65,1.1);
    m.box(1.35,.12,.65,'#8da6a0',-.2,1.15,1.2);
    for(let level=1;level<=6;level++) for(let col=0;col<2;col++) {
      const x=-1+col*1.35,y=.6+level*.85,selected=level===floor&&col===column;
      m.box(1.08,.68,.12,selected?'#b49a66':'#6d9391',x,y,1.06);
      m.box(.94,.55,.14,selected?'#ffe2a0':'#b1d1d0',x,y,1.1);
      m.box(.04,.55,.17,'#ece7d6',x,y,1.15);
    }
    for(const z of [-.75,.35])m.box(.08,4.8,.65,'#accdc9',1.46,3.5,z);
    for(const x of [-1,.15,1]) {
      m.box(.45,.18,.45,'#ac9b78',x,6.44,-.3);
      m.sphere(.27,'#80a16b',x,6.75,-.3);
    }
    for(const x of [-1.8,1.85])m.sphere(.28,'#7c9b69',x,.45,1.45);
  } else if(style==='LOFT') {
    m.box(3.3,2.65,2.4,'#e8ded1',0,1.4,-.2);
    m.box(3.65,.18,2.7,'#697c74',0,2.8,-.2);
    m.box(1.4,1.3,1.45,'#f5edda',-.65,3.5,-.55);
    m.box(1.65,.16,1.7,'#768e82',-.65,4.2,-.55);
    m.box(2.5,1,.1,'#a9d0d9',0,1.7,1.06);
    m.box(.65,1.15,.12,'#806349',.8,.7,1.08);
    for(const x of [.6,1.5]) m.box(.06,.55,.08,'#6c806e',x,3.1,1.02);
    m.box(1.6,.07,.08,'#6c806e',1.05,3.37,1.02);
    m.sphere(.35,'#84a067',1.25,3.14,-.4);
  } else {
    const work = style === 'GARAGE' || style === 'WORKSHOP';
    m.box(3.5,1.7,2.4,work ? '#ced5d5' : '#f2e6ce',0,.95,-.2);
    if (style === 'COTTAGE') m.hanokRoof(3.95,2.85,.85,'#a65f4c',0,1.8,-.2);
    else m.box(3.85,.2,2.75,'#5c7985',0,1.87,-.2);
    if (work) {
      m.box(2.45,1.3,.06,'#56717d',-.15,.8,1.03);
      for (let y=.3;y<1.5;y+=.22) m.box(2.4,.035,.08,'#a0b1b6',-.15,y,1.07);
    } else {
      m.box(.7,1.25,.08,'#806349',.65,.74,1.04);
      m.box(1.15,.8,.08,'#b9dae0',-.8,1.05,1.04);

    }
    if (style === 'COTTAGE') for (const x of [-1.7,1.7]) m.sphere(.3,'#5b8f62',x,.4,1.4);
  }
  return m.build(new THREE.MeshStandardMaterial({vertexColors:true,roughness:1}));
}
