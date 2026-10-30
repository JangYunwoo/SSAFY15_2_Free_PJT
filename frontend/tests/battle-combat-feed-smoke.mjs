import assert from 'node:assert/strict';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5188')+'/tests/fixtures/battle-royale.html');
  await page.waitForFunction(()=>window.fixtureReady);
  const killText=await page.evaluate(async()=>{await battleFixture.select('combat');return document.querySelector('.battle-kill-feed>li')?.innerText});
  assert.equal(killText,'참가자 b → 참가자 c · 라이플');
  await page.evaluate(()=>battleFixture.select('result'));
  assert.match(await page.locator('.battle-result-summary').innerText(),/참가자 b 우승/);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,killFeed:true,winner:true}));
}finally{await browser.close();}
