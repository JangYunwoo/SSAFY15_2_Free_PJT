import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-proxy-server','--disable-renderer-backgrounding']});
const page=await browser.newPage({viewport:{width:920,height:660}});
page.setDefaultTimeout(150000);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5174')+'/battle-play.html',{waitUntil:'domcontentloaded'});
  for(const [label,selector] of [['플레이','.battle-multiplayer-entry'],['무기','.battle-weapon-catalog'],['연습','.battle-workbench'],['경기 기록','.battle-history-r1']]){
    if(label!=='플레이')await page.getByRole('button',{name:label,exact:true}).click();
    assert.equal(await page.locator(selector).evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(255, 249, 233)',label);
  }
  await page.getByRole('button',{name:'플레이',exact:true}).click();
  await page.locator('[data-request=open-create]').click();
  const dialog=page.getByRole('dialog'),map=dialog.locator('select[name=mapId]');
  assert.deepEqual(await map.locator('option').evaluateAll(options=>options.map(option=>option.value)),['garden','aurora','classic']);
  await map.selectOption('classic');await dialog.getByRole('button',{name:'취소',exact:true}).click();
  assert.equal(await page.locator('.battle-multi-entry-content select[name=mapId]').count(),0);
  assert.equal(await page.getByRole('button',{name:/그림 편집|총 제작/}).count(),0);
  const lobbyUrl=page.url(),documentId=await page.evaluate(()=>performance.timeOrigin);
  for(const [mapId,weapon] of [['classic','shotgun'],['aurora','bow'],['garden','pistol']]){
    await page.getByRole('button',{name:'무기',exact:true}).click();
    const map=page.locator('select[name=practiceMap]');
    if(mapId==='classic')assert.equal(await map.inputValue(),'classic');
    else await map.selectOption(mapId);
    await page.locator('.battle-catalog-list [data-weapon='+weapon+']').click();
    const firstSlot=page.locator('.battle-practice-slot[data-practice-slot="0"]');
    if(await firstSlot.getAttribute('data-weapon'))await firstSlot.click();
    await firstSlot.click();
    await page.getByRole('button',{name:'이 무기로 연습하기',exact:true}).click();
    await page.waitForFunction(()=>window.fpsPrototype?.locked && fpsPrototype.mode==='playing',null,{timeout:120000});
    assert.equal(await page.evaluate(()=>fpsPrototype.map().id),mapId);
    assert.equal(await page.evaluate(()=>fpsPrototype.snapshot().weaponId),weapon);
    assert.equal(await page.locator('.fps-battle-map').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(33, 63, 57)');
    assert.equal(await page.locator('iframe').count(),0);
    const before=await page.evaluate(()=>fpsPrototype.snapshot().player);
    await page.keyboard.down('KeyW');await page.waitForFunction(p=>{const v=fpsPrototype.snapshot().player;return Math.hypot(v.x-p.x,v.z-p.z)>.2;},before);await page.keyboard.up('KeyW');
    await page.mouse.down();await page.waitForTimeout(weapon==='bow'?1000:180);await page.mouse.up();
    await page.waitForFunction(()=>fpsPrototype.snapshot().stats.shots>0);
    if(mapId==='classic'&&process.env.GUEST_PRACTICE_SCREENSHOT)await page.screenshot({path:process.env.GUEST_PRACTICE_SCREENSHOT});
    await page.evaluate(()=>document.exitPointerLock());
    await page.getByRole('button',{name:'멀티플레이 메인으로',exact:true}).click();
    await page.locator('[data-request=open-browser]').waitFor();
    assert.equal(page.url(),lobbyUrl);assert.equal(await page.evaluate(()=>performance.timeOrigin),documentId);
    console.log(mapId,weapon,'same-document movement, shot, lobby return passed');
  }
  assert.deepEqual(errors,[]);
}catch(error){
  const loading=await page.locator('.battle-entry-loading[open]').allTextContents();
  throw new Error([error.message,...loading,...errors].join('\n'),{cause:error});
}finally{await browser.close();}
