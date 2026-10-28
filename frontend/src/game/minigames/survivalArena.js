import * as THREE from 'three';
import { Merger } from '../city.js';
import { toonMat } from '../toon.js';
import { signTexture } from '../textures.js';
import { buildHongdaePlayground } from '../hongdaePlayground.js';
import {rubberCourtTexture,arenaMuralTexture} from './survivalArenaTextures.js';
import { survivalArenaLayout } from './survivalArenaLayout.js';

// Horizontal scenery expands for co-op; solid cover retains its authoritative size.
export function buildSurvivalArena(scene, { multiplayer = false } = {}) {
  const layout = survivalArenaLayout(multiplayer), scale = layout.scale;
  const root = new THREE.Group(); root.name = 'hongdae-survival-arena';
  root.scale.set(scale,1,scale); root.userData.arenaHalf = layout.half;
  const M = new Merger();
  const plane = (texture, w, h, x, y, z, ry = 0, floor = false) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), toonMat({ map: texture }));
    mesh.position.set(x, y, z); mesh.rotation.set(floor ? -Math.PI / 2 : 0, ry, 0); root.add(mesh); return mesh;
  };
  M.box(49,.18,51,'#b7c9a2',0,-.23,-2);
  M.box(32,.08,30,'#e4d8c2',0,-.1,0);
  // Expanded coral rubber court, with a cream walking ring and coloured play markings.
  M.box(28, .12, 28, '#eadac7', 0, -.09, 0);
  M.box(25.8, .025, 25.8, '#f2967a', 0, -.0125, 0);
  plane(rubberCourtTexture(),25.8,25.8,0,.003,0,0,true);
  for (const s of [-1, 1]) {
    M.box(23.6, .012, .12, '#fff1c9', 0, .008, s * 11.8);
    M.box(.12, .012, 23.6, '#fff1c9', s * 11.8, .008, 0);
  }
  for (let i = 0; i < 7; i++) {
    const x = i % 2 ? -.5 : .5, z = 5.2 + i * .72;
    M.box(.72, .012, .6, ['#ffdf75', '#a7d9e6', '#bcb0e2'][i % 3], x, .014, z);
  }
  for (const [x,z,r,c] of [[-8,-4,1.25,'#a9d9c0'],[8,2,1.5,'#ffdc75'],[-7,7,1.05,'#a6cbe2'],[6,-8,1.15,'#baa8db']]) M.cyl(r,r,.014,c,x,.012,z,32);
  // Boundary walls sit outside the authoritative +/-13 play area.
  for (const [x,z,ry] of [[0,-13.45,0],[-13.45,0,Math.PI/2],[13.45,0,-Math.PI/2],[0,13.45,Math.PI]]) {
    M.box(27.2,1.7,.26,'#d9d4cc',x,.85,z,ry);
    M.box(27.35,.1,.36,'#b9b2a8',x,1.75,z,ry);
    for(let u=-13;u<=13;u+=3.25){
      const px=x+Math.cos(ry)*u,pz=z-Math.sin(ry)*u;
      M.box(.22,1.82,.38,'#c3b8a6',px,.91,pz,ry);M.box(.3,.09,.46,'#f1dfbf',px,1.86,pz,ry);
    }
    M.box(27.1,.16,.33,'#b6a592',x,.08,z,ry);
    plane(arenaMuralTexture(3 + Math.round(x + z + 30)),26.6,1.5,x+Math.sin(ry)*.14,.86,z+Math.cos(ry)*.14,ry);
  }
  // Solid play blocks match the selected layout and server bullet height (1.38).
  for (const [i,cover] of layout.covers.entries()) {
    const c = {x:cover.x/scale,z:cover.z/scale};
    const color = ['#9fc0d8','#8fd19e','#e5b36c','#c4a6d8'][i % 4];
    M.box(1.5/scale,1.2,1.5/scale,color,c.x,.6,c.z); M.box(1.58/scale,.12,1.58/scale,'#fff2cf',c.x,1.2,c.z);
    // Metal straps and corner caps stay inside the existing cover silhouette.
    for(const side of [-1,1]){
      M.box(.09/scale,1.08,1.51/scale,'#6f8791',c.x+side*.55/scale,.62,c.z);
      M.box(1.51/scale,.08,.08/scale,'#6f8791',c.x,.23,c.z+side*.72/scale);
      M.box(.11/scale,.1,.03/scale,'#efdfbb',c.x+side*.55/scale,1.03,c.z+.77/scale);
    }
    for (const side of [-1,1]) {
      M.box(.32/scale,.3,.022/scale,'#fff6dc',c.x+side*.36/scale,.65,c.z+.76/scale);
      M.box(.12/scale,.12,.028/scale,color,c.x+side*.36/scale,.65,c.z+.78/scale);
    }
  }
  // Reuse the island's actual towers, bridge, slide and curved steps behind the north wall.
  const playground = new THREE.Group(); playground.name = 'hongdae-original-playground';
  playground.position.set(0,1.05,-19.6); playground.scale.setScalar(2.2);
  const parkM = new Merger();
  buildHongdaePlayground({M:parkM,col(){},colC(){},sign(){},add:o=>playground.add(o),world:{},l:{x:0,z:0}});
  playground.add(parkM.build()); root.add(playground);
  M.box(15.3,1.05,13,'#c8b59b',0,.5,-19.6);
  M.box(15.5,.1,13.2,'#eadbc5',0,1,-19.6);
  // Bench seats, lamps and neighbourhood silhouettes stay beyond the battle boundary.
  for (const x of [-15.4,15.4]) for (const z of [-8,5]) {
    M.box(.65,.12,2.5,'#c98a50',x,.55,z); M.box(.12,.7,2.5,'#c98a50',x+Math.sign(x)*.28,.86,z);
    for (const dz of [-.85,.85]) M.box(.5,.5,.12,'#665958',x,.25,z+dz);
  }
  for (const x of [-14.2,14.2]) for (const z of [-14.2,14.2]) {
    M.cyl(.075,.1,3.7,'#4c5560',x,1.85,z,10);
    M.box(.5,.1,.5,'#4c5560',x,3.72,z); M.sphere(.22,'#fff3cf',x,3.97,z);
  }
  const shops=[[-18,-17,5,6,'#dbb3a0','DRAW STUDIO'],[18,-16,5,5,'#b3c6ce','VINYL & COFFEE'],[-19,0,5,4,'#d4b4c5','PAINT CLUB'],[19,2,5,5.5,'#a9c9be','홍대 아트상점']];
  for (const [x,z,w,h,c,name] of shops) {
    M.box(w,h,6,c,x,h/2,z);M.box(w+.35,.22,6.3,'#737e8a',x,h+.1,z);
    M.box(w+.18,.13,6.12,'#ead8bd',x,2.75,z);
    // Side elevations remain detailed from the overview and while circling the court.
    for(const sz of [-1,1]){
      for(const u of [-1.35,0,1.35])for(let y=1.45;y<h-.5;y+=1.65){
        M.box(.92,.94,.06,'#e7d6bb',x+u,y,z+sz*3.04);
        M.box(.76,.77,.08,'#65828a',x+u,y,z+sz*3.08);
        M.box(.055,.78,.09,'#e7d6bb',x+u,y,z+sz*3.12);
        M.box(1,.07,.2,'#d8c8ae',x+u,y-.49,z+sz*3.09);
      }
    }
    M.box(w+.1,.35,.12,'#8e9b99',x,h+.18,z+3.02);
    M.box(w+.1,.35,.12,'#8e9b99',x,h+.18,z-3.02);
    const ry=x<0?Math.PI/2:-Math.PI/2;
    const facade=(w0,h0,d,col,u,y,depth=2.54)=>M.box(w0,h0,d,col,x+Math.cos(ry)*u+Math.sin(ry)*depth,y,z-Math.sin(ry)*u+Math.cos(ry)*depth,ry);
    // Windows face the court, with sills, mullions and striped shop canopies.
    for(const u of [-1.55,0,1.55])for(let y=3.85;y<h-.2;y+=1.35){
      facade(1.12,1.02,.09,'#f0dfc6',u,y);facade(.94,.83,.11,'#547c87',u,y,2.6);
      facade(.055,.84,.13,'#d9d1b8',u,y,2.63);facade(1.2,.07,.25,'#ead8bd',u,y-.54,2.63);
    }
    facade(4.55,1.7,.12,'#5b6e76',0,1.25);facade(.12,1.7,.16,'#d6c6b1',0,1.25,2.64);
    facade(4.9,.18,.9,'#efce9e',0,2.45,2.85);
    for(let u=-2.1;u<2.2;u+=.6)facade(.3,.2,.95,c==='#d4b4c5'?'#a18cb7':'#699f94',u,2.44,2.86);
    const sign=plane(signTexture(name,{w:512,h:96,bg:'#364b58',fg:'#ffe7b3',size:32}),4.6,.65,x+Math.sin(ry)*2.7,3.02,z+Math.cos(ry)*2.7,ry);
    sign.name='hongdae-shop-sign';
    M.box(1.1,.6,.85,'#bbc1bc',x+.6,h+.48,z+.7);M.box(.8,.07,.65,'#7d8c8d',x+.6,h+.82,z+.7);
    for(let i=0;i<5;i++)M.box(.09,.08,.66,'#6c8084',x+.3+i*.15,h+.87,z+.7);
  }
  // Small planted pockets and warm festival lights frame the play area, outside its bounds.
  for(const [x,z]of [[-15.6,-5],[15.6,6],[-12.4,15.5],[12.4,15.5]]){
    M.box(1.5,.45,1.2,'#c8ac8c',x,.23,z);M.box(1.25,.07,.95,'#7a6952',x,.47,z);
    M.cyl(.12,.17,1.65,'#a38260',x,1.28,z,8);
    for(const [dx,dy,dz,r,c]of [[0,2.55,0,.86,'#91b77d'],[-.48,2.18,.1,.64,'#a9c58d'],[.46,2.26,-.1,.64,'#7da879']])M.sphere(r,c,x+dx,dy,z+dz,1,1,.85);
  }
  for(let i=0;i<20;i++){
    const x=-13+i*1.37,x1=x+1.37,y=4.3-Math.sin(i/19*Math.PI)*.65,y1=4.3-Math.sin((i+1)/19*Math.PI)*.65;
    M.box(Math.hypot(x1-x,y1-y),.025,.025,'#696f73',(x+x1)/2,(y+y1)/2,-13.8,0,0,Math.atan2(y1-y,x1-x));
    if(i%2===0){M.cyl(.035,.035,.18,'#696f73',x,y-.09,-13.8,6);M.sphere(.12,i%4?'#ffdc91':'#c8dcb7',x,y-.23,-13.8);}
  }
  // Large wall lettering faces into the arena, with original graffiti colours around it.
  plane(signTexture('HONGDAE · DRAW & SURVIVE',{w:1024,h:128,bg:'#314353',fg:'#ffe7af',size:48}),8.8,.7,0,1.05,-13.25);
  M.box(9.15,.91,.11,'#d9c3a0',0,1.05,-13.33);
  const batch = M.build(); batch.name = 'hongdae-arena-static'; batch.receiveShadow = true; root.add(batch);
  scene.add(root); return root;
}
