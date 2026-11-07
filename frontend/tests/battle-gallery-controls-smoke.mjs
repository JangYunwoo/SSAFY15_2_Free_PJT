import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const {outputFiles}=await build({stdin:{contents:"import {createWeaponGallery} from './src/game/minigames/battleWeaponGallery.js'; window.disposeGallery=createWeaponGallery(document.querySelector('.battle-weapon-gallery'));",resolveDir:process.cwd()},bundle:true,write:false,format:'esm'});
const css=await readFile('src/styles/battle-weapon-gallery.css','utf8');
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('http://gallery.test/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<style>*{box-sizing:border-box}body{margin:0;background:#fff9e9}.battle-multi-entry-content{height:900px;--battle-font-title:sans-serif;--battle-line:#c8b996;--battle-primary:#38664b;--battle-focus:#245e83}.battle-multi-launch{height:260px}'+css+'</style><section class="battle-multiplayer-entry"><div class="battle-multi-entry-content"><div class="battle-multi-launch"></div><section class="battle-weapon-gallery"></section></div></section><script type="module" src="/gallery.js"></script>'});
  if(path==='/gallery.js')return route.fulfill({contentType:'text/javascript',body:outputFiles[0].text});
  try{return await route.fulfill({body:await readFile('public'+path),contentType:path.endsWith('.png')?'image/png':'application/octet-stream'});}catch{return route.fulfill({status:404,body:''});}
 });
 await page.goto('http://gallery.test/');
 const gallery=page.locator('.battle-weapon-gallery'),canvas=page.locator('canvas');
 await page.waitForFunction(()=>document.querySelector('.battle-gallery-status')?.hidden);
 assert.equal((await readFile('public/battle-assets/ui/buttons/ranger-gallery-arrow-v1.png'))[25],6,'button PNG retains its alpha channel');
 assert.deepEqual(await gallery.evaluate(e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.backgroundImage,s.borderTopWidth,s.boxShadow];}),['rgba(0, 0, 0, 0)','none','0px','none']);
 async function checkArrows(){
  const stage=await page.locator('.battle-gallery-stage').boundingBox(),prev=await page.locator('[data-gallery-prev]').boundingBox(),next=await page.locator('[data-gallery-next]').boundingBox();
  assert.ok(prev.x<stage.x+stage.width*.15&&next.x>stage.x+stage.width*.8);
  for(const button of [prev,next])assert.ok(Math.abs(button.y+button.height/2-(stage.y+stage.height/2))<2&&button.width>=44);
  assert.ok(await gallery.evaluate(e=>[...e.querySelectorAll('button img')].every(img=>img.complete&&img.naturalWidth>0)));
 }
 await checkArrows();
 const first=await gallery.getAttribute('data-weapon');
 await page.locator('[data-gallery-next]').click();assert.notEqual(await gallery.getAttribute('data-weapon'),first);
 await page.locator('[data-gallery-prev]').click();assert.equal(await gallery.getAttribute('data-weapon'),first);
 await canvas.focus();await canvas.press('ArrowRight');assert.notEqual(await gallery.getAttribute('data-weapon'),first);
 await canvas.press('ArrowLeft');await canvas.press('Enter');assert.equal(await gallery.getAttribute('data-inspect'),'true');
 await canvas.press('Escape');assert.equal(await gallery.getAttribute('data-inspect'),'false');
 await canvas.evaluate(e=>e.blur());
 await mkdir('.audit/gallery',{recursive:true});await page.screenshot({path:'.audit/gallery/controls-desktop.png'});
 await page.setViewportSize({width:390,height:844});await checkArrows();
 assert.ok(await gallery.evaluate(e=>e.scrollWidth<=e.clientWidth));
 await page.screenshot({path:'.audit/gallery/controls-mobile.png'});
 await gallery.locator('footer').scrollIntoViewIfNeeded();
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await page.locator('[data-gallery-next]').evaluate(e=>getComputedStyle(e).transitionDuration),'0s');
 await page.evaluate(()=>window.disposeGallery());assert.deepEqual(errors,[]);
 console.log('Transparent gallery, side arrows, assets, next/previous, keyboard, inspection, responsive layout and reduced motion passed.');
}finally{await browser.close();}
