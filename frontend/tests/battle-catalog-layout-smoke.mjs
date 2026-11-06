import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-proxy-server']});
const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
await mkdir('.audit/catalog-layout',{recursive:true});
try{
 await page.goto('http://127.0.0.1:5174/tests/fixtures/battle-ui-gallery.html');
 for(const [width,height] of [[1600,1100],[1280,720],[390,844]]){
  await page.setViewportSize({width,height});const samples=[];
  for(const view of ['entry','practice','catalog','history']){
   await page.locator('.gallery-toolbar [data-view='+view+']').click();
   await page.evaluate(()=>window.scrollTo(0,0));const sample=await page.locator('#miniOverlay > section').evaluate(root=>{
    const origin=root.getBoundingClientRect();const box=e=>{const r=e.getBoundingClientRect();return [r.x-origin.x,r.y-origin.y,r.width,r.height]};
    return {frame:box(root),title:box(root.querySelector('h2')).slice(0,2),nav:box(root.querySelector('nav[aria-label="게임 화면"]')),buttons:[...root.querySelectorAll('nav[aria-label="게임 화면"]>button')].map(box),overflow:root.scrollWidth-root.clientWidth};
   });samples.push(sample);assert.ok(sample.overflow<=1);
   if(view==='catalog'){
    await page.locator('[data-weapon=bow]').click();assert.match(await page.locator('.battle-catalog-detail h3').innerText(),/활/);
    assert.equal(await page.locator('nav[aria-label="게임 설정과 나가기"] button').count(),2);
    await page.screenshot({path:'.audit/catalog-layout/catalog-'+width+'.png'});
   }
  }
  const base=samples[0];for(const s of samples.slice(1))for(const key of ['frame','title','nav','buttons'])assert.ok(s[key].flat().every((v,i)=>Math.abs(v-base[key].flat()[i])<2),width+' '+key+' matches');
  console.log(width+'x'+height+' all four tabs match frame/title/sidebar/button positions; catalog selection passed');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
