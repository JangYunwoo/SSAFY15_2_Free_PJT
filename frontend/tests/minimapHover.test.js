import test from 'node:test';
import assert from 'node:assert/strict';
import {pickMinimapHover,attachMinimapHover} from '../src/game/minimapHover.js';
const items=[{name:'광화문',kind:'구조물',x:80,y:80,radius:10},{name:'보리',kind:'NPC',x:82,y:80,radius:10},{name:'친구',kind:'친구',x:80,y:82,radius:10}];
test('hover picks nearby visible objects, deduplicates labels and caps overlap details',()=>{
 assert.deepEqual(pickMinimapHover(items,{x:80,y:80},160,160).map(i=>i.name),['광화문','보리','친구']);
 assert.equal(pickMinimapHover([...items,items[0]],{x:80,y:80},160,160).length,3);
 assert.deepEqual(pickMinimapHover(items,{x:120,y:120},160,160),[]);
 const corner=[{name:'corner',kind:'NPC',x:3,y:3,radius:8}];
 assert.equal(pickMinimapHover(corner,{x:3,y:3},160,160).length,0);
 assert.equal(pickMinimapHover(corner,{x:3,y:3},160,160,false).length,1);
 assert.equal(pickMinimapHover([{name:'offscreen',kind:'NPC',x:-1,y:80,radius:30}],{x:1,y:80},160,160).length,0);
});
function fixture(){
 const tip={hidden:true,textContent:'',className:'',setAttribute(){},remove(){this.removed=true;}};
 const canvas=new EventTarget();Object.assign(canvas,{width:320,height:320,title:'지도 열기',getBoundingClientRect:()=>({left:10,top:20,width:160,height:160}),ownerDocument:{createElement:()=>tip,defaultView:new EventTarget()},parentElement:{appendChild(){}}});
 const move=(props={})=>canvas.dispatchEvent(Object.assign(new Event('pointermove'),{clientX:90,clientY:100,buttons:0,pointerType:'mouse',...props}));
 return {tip,canvas,move};
}
test('canvas hover handles DPR, moving targets, drag, touch, leave and cleanup without taking map clicks',()=>{
 const {tip,canvas,move}=fixture(),hover=attachMinimapHover(canvas);
 let clicks=0;canvas.addEventListener('pointerdown',()=>clicks++);
 hover.setMarkers([{name:'<img src=x>',kind:'플레이어',x:160,y:160,radius:12}]);move();
 assert.equal(tip.hidden,false);assert.equal(tip.textContent,'<img src=x> · 플레이어');assert.equal(canvas.title,'');
 hover.setMarkers([{name:'보리',kind:'NPC',x:160,y:160,radius:12}]);assert.equal(tip.textContent,'보리 · NPC');
 hover.setMarkers([{name:'보리',kind:'NPC',x:200,y:160,radius:12}]);assert.equal(tip.hidden,true);
 hover.setMarkers([{name:'집',kind:'구조물',x:160,y:160,radius:12}]);move({buttons:1});assert.equal(tip.hidden,true);
 move({pointerType:'touch'});assert.equal(tip.hidden,true);
 move();canvas.dispatchEvent(new Event('pointerdown'));assert.equal(clicks,1);assert.equal(tip.hidden,true);
 move();canvas.dispatchEvent(new Event('pointerleave'));assert.equal(tip.hidden,true);assert.equal(canvas.title,'지도 열기');
 move();canvas.ownerDocument.defaultView.dispatchEvent(new Event('blur'));assert.equal(tip.hidden,true);
 hover.dispose();move();assert.equal(tip.removed,true);assert.equal(tip.hidden,true);
});
