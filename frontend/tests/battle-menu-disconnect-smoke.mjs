import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--use-angle=d3d11']});
const page=await browser.newPage({viewport:{width:1280,height:720}});
page.on('pageerror',error=>console.error('Browser error: '+error.message));
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5219')+'/tests/fixtures/battle-royale.html');
  await page.waitForFunction(()=>window.fixtureReady,null,{timeout:90000});
  await page.evaluate(()=>{battleFixture.select('combat');const g=battleFixture.game;g.connection='offline';g.connectionLostAt=Date.now();g.client.want=true;g.pauseFirstPerson();g.paintConnection();});
  const menu=page.getByRole('dialog',{name:'개인 메뉴',exact:true});
  assert.equal(await menu.getByRole('button',{name:'계속하기',exact:true}).isDisabled(),true,'Disconnected menu must not offer resume');
  assert.equal(await menu.evaluate(el=>el.contains(document.activeElement)&&!document.activeElement.disabled&&document.activeElement.getClientRects().length>0),true,'Recovery menu focuses a visible enabled control');
  await page.evaluate(()=>{const g=battleFixture.game;g.connectionLostAt=Date.now()-31000;g.client.want=false;g.paintConnection();});
  assert.doesNotMatch(await menu.locator('.battle-menu-notice').innerText(),/경기는 계속/,'Stale room must not claim it is still playing');
  await page.evaluate(()=>battleFixture.game.resumeBattleMenu());
  assert.equal(await menu.isVisible(),true,'Resume action must preserve the recovery menu while offline');
  assert.equal(await page.evaluate(()=>!!document.pointerLockElement),false);
  await page.evaluate(()=>{const g=battleFixture.game;g.connection='online';g.paintConnection();});
  assert.equal(await menu.getByRole('button',{name:'계속하기',exact:true}).isEnabled(),true,'Recovered connection restores resume');
  assert.match(await menu.locator('.battle-menu-notice').innerText(),/경기는 계속/);
  console.log('PASS: disconnected resume blocked; recovery menu preserved; online resume restored');
}finally{await browser.close();}
