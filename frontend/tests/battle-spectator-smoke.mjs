import assert from 'node:assert/strict';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5188')+'/tests/fixtures/battle-royale.html');
  await page.waitForFunction(()=>window.fixtureReady);
  await page.evaluate(()=>battleFixture.select('spectator'));
  assert.equal(await page.locator('.battle-result').count(),0);
  assert.equal(await page.locator('.battle-spectator').innerText(),'관전 중 · 블루팀 · 블루 지우');
  assert.equal(await page.locator('.battle-hud').getAttribute('data-spectator-team'),'blue');
  assert.equal(await page.locator('.battle-hud').evaluate(node=>getComputedStyle(node,'::before').borderTopColor),'rgb(63, 130, 214)');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,identity:'관전 중 · 블루팀 · 블루 지우',team:'blue'}));
}finally{await browser.close();}
