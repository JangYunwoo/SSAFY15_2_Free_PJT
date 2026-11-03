import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildCasinoAssetStudy } from './casinoAssetStudy.js';

export const CASINO_FLOOR_ASSETS = Object.freeze([
  { id: 'slots', x: 8, z: -12.3 },
  { id: 'slots', x: 15.5, z: -12.3 },
  { id: 'holdem', x: 14.8, z: -4, turn: Math.PI / 2 },
  { id: 'holdem', x: 7.2, z: -4, turn: -Math.PI / 2 },
  { id: 'blackjack', x: 14.5, z: 5 },
].map(Object.freeze));
export const TABLE_ROULETTE_POSITION = Object.freeze({ x: 6.3, z: 7 });

export function createRouletteCloth(canvas) {
  canvas.width=1200;canvas.height=600;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#123c69';ctx.fillRect(0,0,1200,600);
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 34px Georgia';ctx.lineWidth=3;
  const redNumbers=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
  ctx.fillStyle='#16765d';ctx.fillRect(5,35,55,375);ctx.fillStyle='#fff2cb';ctx.fillText('0',32,222);
  for(let row=0;row<3;row++) for(let col=0;col<12;col++) {
    const x=60+col*90,y=35+row*125;
    const number=col*3+3-row;
    ctx.fillStyle=redNumbers.has(number)?'#a32334':'#19202b';ctx.fillRect(x,y,90,125);
    ctx.strokeStyle='#d7bb7a';ctx.strokeRect(x,y,90,125);
    ctx.fillStyle='#fff2cb';ctx.fillText(String(number),x+45,y+62);
  }
  ctx.font='26px Georgia';
  ['1st 12','2nd 12','3rd 12'].forEach((label,i)=>{
    ctx.strokeRect(60+i*360,410,360,90);ctx.fillText(label,240+i*360,455);
  });
  ctx.font='24px Georgia';ctx.fillText('CRIMSON  •  ROULETTE',600,555);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

export function buildCasinoAccents(woodMap, clothMap) {
  const root = new THREE.Group(); root.name = 'casino-new-decor';
  const gold = new THREE.MeshStandardMaterial({color:'#d1ae67',metalness:.65,roughness:.3});
  const dark = new THREE.MeshStandardMaterial({color:'#201b25',roughness:.45});
  const wine = new THREE.MeshStandardMaterial({color:'#661f35',roughness:.85});
  const blue = new THREE.MeshStandardMaterial({color:'#133c69',roughness:.94});
  const ivory = new THREE.MeshStandardMaterial({color:'#f1e3ba',roughness:.5});
  const wood = new THREE.MeshStandardMaterial({map:woodMap,roughness:.3,metalness:.06});
  const red = new THREE.MeshStandardMaterial({color:'#b32833',roughness:.5});
  const green = new THREE.MeshStandardMaterial({color:'#16765d',roughness:.5});
  function add(parent, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);
    mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  function box(parent,w,h,d,material,x,y,z) {return add(parent,new RoundedBoxGeometry(w,h,d,3,.05),material,x,y,z);}
  function cylinder(parent,r1,r2,h,material,x,y,z) {return add(parent,new THREE.CylinderGeometry(r1,r2,h,48),material,x,y,z);}
  function ring(parent,r,tube,material,x,y,z) {
    const mesh=add(parent,new THREE.TorusGeometry(r,tube,8,96),material,x,y,z);mesh.rotation.x=-Math.PI/2;return mesh;
  }
  const table=new THREE.Group();table.name='casino-horizontal-roulette';
  table.position.set(TABLE_ROULETTE_POSITION.x,0,TABLE_ROULETTE_POSITION.z);root.add(table);
  for(const z of [-1.9,1.9]) {
    cylinder(table,.55,.75,.18,dark,0,.09,z);cylinder(table,.25,.4,1.05,gold,0,.65,z);
  }
  box(table,4.8,.3,6.5,dark,0,1.25,0);
  box(table,4.68,.055,6.37,gold,0,1.42,0);
  box(table,4.48,.045,6.17,blue,0,1.465,0);
  // An actual shallow 3D bowl and separate spindle, not a flat roulette picture.
  cylinder(table,1.65,1.5,.22,wood,0,1.61,-1.35);
  ring(table,1.55,.11,wood,0,1.76,-1.35);
  ring(table,1.62,.025,gold,0,1.79,-1.35);
  cylinder(table,1.38,1.38,.035,dark,0,1.745,-1.35);
  const pocketCount=37;
  for(let i=0;i<pocketCount;i++) {
    const angle=i*Math.PI*2/pocketCount;
    const pocket=box(table,.17,.035,.28,i===0?green:i%2?red:dark,Math.sin(angle)*1.19,1.78,-1.35+Math.cos(angle)*1.19);
    pocket.rotation.y=angle;
    const divider=box(table,.012,.045,.29,gold,Math.sin(angle+.085)*1.19,1.79,-1.35+Math.cos(angle+.085)*1.19);
    divider.rotation.y=angle+.085;
  }
  cylinder(table,.25,.99,.25,wood,0,1.89,-1.35);
  ring(table,1.04,.018,gold,0,1.79,-1.35);
  cylinder(table,.09,.18,.62,gold,0,2.23,-1.35);
  add(table,new THREE.SphereGeometry(.13,20,16),ivory,0,2.59,-1.35);
  box(table,.76,.065,.065,gold,0,2.43,-1.35);
  box(table,.065,.065,.76,gold,0,2.43,-1.35);
  add(table,new THREE.SphereGeometry(.065,16,12),ivory,.98,1.86,-2.03);
  const cloth=add(table,new THREE.PlaneGeometry(4,2),new THREE.MeshStandardMaterial({map:clothMap,roughness:1}),0,1.495,1.5);
  cloth.rotation.x=-Math.PI/2;
  const chipColors=[wine,ivory,blue,green];
  for(let i=0;i<8;i++) for(let level=0;level<4+i%4;level++) {
    const x=i<4?-1.98:1.98,z=-2.4+(i%4)*.4;
    cylinder(table,.12,.12,.045,chipColors[i%4],x,1.53+level*.048,z);
    ring(table,.115,.006,ivory,x,1.55+level*.048,z);
  }
  const placard=box(table,.48,.65,.04,gold,1.95,1.85,1.1);placard.rotation.x=-.15;
  box(table,.38,.48,.045,wine,1.95,1.86,1.13).rotation.x=-.15;
  for(let i=0;i<3;i++) box(table,.25,.025,.02,ivory,1.95,1.78+i*.09,1.18);

  const colliders=[{x0:3.9,x1:8.7,z0:3.75,z1:10.25}];
  for(const [x,z] of [[19,-8.2],[19,12.2],[4.1,-14]]) {
    const plant=new THREE.Group();plant.name='casino-gilded-planter';plant.position.set(x,0,z);root.add(plant);
    cylinder(plant,.48,.32,.85,dark,0,.43,0);ring(plant,.47,.035,gold,0,.86,0);
    cylinder(plant,.055,.08,1.1,gold,0,1.35,0);
    for(let i=0;i<10;i++) {
      const a=i*Math.PI*2/10;
      const leaf=add(plant,new THREE.SphereGeometry(1,12,8),green,Math.cos(a)*.42,1.8+(i%2)*.3,Math.sin(a)*.42);
      leaf.scale.set(.16,.65,.06);leaf.rotation.set(Math.cos(a)*.55,0,-Math.sin(a)*.55);
    }
    colliders.push({shape:'circle',x,z,radius:.52});
  }
  const lounge=new THREE.Group();lounge.name='casino-cocktail-table';lounge.position.set(13,0,12.4);root.add(lounge);
  cylinder(lounge,.55,.65,.1,dark,0,.05,0);cylinder(lounge,.09,.16,1.2,gold,0,.68,0);
  cylinder(lounge,.77,.77,.12,dark,0,1.3,0);ring(lounge,.76,.025,gold,0,1.36,0);
  for(const side of [-1,1]) {
    cylinder(lounge,.35,.4,.1,dark,side*1.5,.05,0);
    cylinder(lounge,.075,.12,.65,gold,side*1.5,.4,0);
    cylinder(lounge,.4,.4,.18,wine,side*1.5,.82,0);
    cylinder(lounge,.065,.04,.19,ivory,side*.28,1.46,0);
    colliders.push({shape:'circle',x:13+side*1.5,z:12.4,radius:.42});
  }
  colliders.push({shape:'circle',x:13,z:12.4,radius:.8});
  root.userData.visualOnly=true;
  return {root,colliders};
}

export async function buildCasinoFloorLayout(scene) {
  const models=await Promise.all(CASINO_FLOOR_ASSETS.map(async(spec)=>{
    const {model}=await buildCasinoAssetStudy(spec.id);model.position.set(spec.x,0,spec.z);
    model.rotation.y=spec.turn ?? 0;
    model.name=`casino-floor-${spec.id}-${spec.x}`;return model;
  }));
  const wood=await new THREE.TextureLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}textures/casino/runtime/roulette-walnut-v1.webp`);
  wood.colorSpace=THREE.SRGBColorSpace;wood.anisotropy=4;
  const decor=buildCasinoAccents(wood,createRouletteCloth(document.createElement('canvas')));
  const root=new THREE.Group();root.name='casino-complete-floor';root.userData.visualOnly=true;
  const colliders=models.map(model=>{
    const box=new THREE.Box3().setFromObject(model);
    root.add(model);return {x0:box.min.x,x1:box.max.x,z0:box.min.z,z1:box.max.z};
  });
  root.add(decor.root);scene.add(root);
  root.userData.floorColliders=[...colliders,...decor.colliders];
  return {root,colliders:[...colliders,...decor.colliders]};
}
