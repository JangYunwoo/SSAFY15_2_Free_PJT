import {canvasTexture,graffitiTexture} from '../textures.js';
import {rng} from '../rng.js';

export function rubberCourtTexture(){
 const c=document.createElement('canvas');c.width=c.height=1024;const g=c.getContext('2d'),random=rng(89);
 g.fillStyle='#ec987e';g.fillRect(0,0,1024,1024);
 // Fine rubber grain and softened mat seams, all baked into one surface.
 for(let i=0;i<15000;i++){g.fillStyle=i%2?'rgba(118,65,53,.08)':'rgba(255,236,202,.18)';const s=1+random()*2;g.fillRect(random()*1024,random()*1024,s,s);}
 g.strokeStyle='rgba(113,65,49,.14)';g.lineWidth=1;
 for(let i=1;i<16;i++){g.beginPath();g.moveTo(i*64,0);g.lineTo(i*64,1024);g.moveTo(0,i*64);g.lineTo(1024,i*64);g.stroke();}
 g.save();g.translate(510,420);g.rotate(-.12);g.textAlign='center';g.font='900 90px sans-serif';g.fillStyle='rgba(255,239,208,.28)';g.fillText('DRAW & SURVIVE',0,0);g.font='700 23px sans-serif';g.fillText('H O N G D A E   P L A Y G R O U N D',0,40);g.restore();
 return canvasTexture(c);
}
export function arenaMuralTexture(seed){
 const c=document.createElement('canvas');c.width=1536;c.height=128;const g=c.getContext('2d'),random=rng(seed);
 g.fillStyle='#d8d1c1';g.fillRect(0,0,c.width,c.height);
 for(let i=0;i<4;i++){const t=graffitiTexture(seed+i,{w:384,h:128,words:['DRAW','홍대','PLAY','SEOUL']});g.drawImage(t.image,i*384,0);t.dispose();}
 // Stencilled concrete blocks, scuffs and drainage stains around the artwork.
 g.strokeStyle='rgba(93,85,80,.15)';g.lineWidth=1;
 for(let y=24;y<128;y+=24){g.beginPath();g.moveTo(0,y);g.lineTo(1536,y);g.stroke();for(let x=(y/24%2)*48;x<1536;x+=96){g.beginPath();g.moveTo(x,y-24);g.lineTo(x,y);g.stroke();}}
 for(let i=0;i<260;i++){g.fillStyle='rgba(107,90,76,.12)';g.fillRect(random()*1536,random()*128,2+random()*12,1+random()*3);}
 return canvasTexture(c);
}
