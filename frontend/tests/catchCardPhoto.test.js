import test from'node:test';
import assert from'node:assert/strict';
import{catchCardHtml}from'../src/fishdex/fishArt.js';
import{WorldSeaFishing}from'../src/game/worldSeaFishing.js';

test('catch cards use the same refreshed species photo as the dex and retain names and catch details',()=>{
 const html=catchCardHtml({speciesCode:'COMMON_OCTOPUS',shape:'octopus',name:'참문어<',lengthCm:42,grade:'A',salePrice:120},0);
 assert.match(html,/data-catch-photo src="\/fish\/COMMON_OCTOPUS\.webp\?v=arm-crown-2"/);
 assert.match(html,/alt="참문어&lt;"/);assert.match(html,/42cm/);assert.match(html,/120냥/);
 assert.match(html,/data-catch-fallback hidden/);
 assert.match(catchCardHtml({code:'SEA_BREAM',name:'참돔'}),/SEA_BREAM\.webp\?v=natural-1/);
 for(const speciesCode of[null,'bad/path','<img>']){
  const fallback=catchCardHtml({speciesCode,shape:'octopus',name:'문어'});
  assert.doesNotMatch(fallback,/<img /);assert.match(fallback,/<svg /);
 }
});

test('image errors show the fallback for that card without modifying a newer catch card',()=>{
 let error;
 const fallback={hidden:true};const photo={hidden:false,nextElementSibling:fallback,addEventListener(type,fn,options){assert.equal(type,'error');assert.equal(options.once,true);error=fn;}};
 const fishing=Object.create(WorldSeaFishing.prototype);
 fishing.caught=0;fishing.cardEl={innerHTML:'',hidden:true,querySelector:()=>photo};
 fishing.showCard({speciesCode:'COMMON_OCTOPUS',shape:'octopus',name:'참문어'});
 assert.equal(fishing.cardEl.hidden,false);
 const newer={hidden:true};fishing.cardEl={querySelector:()=>newer};
 error();assert.equal(photo.hidden,true);assert.equal(fallback.hidden,false);assert.equal(newer.hidden,true);
});
