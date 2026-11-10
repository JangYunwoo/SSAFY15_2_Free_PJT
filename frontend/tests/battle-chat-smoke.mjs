import assert from 'node:assert/strict';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5188')+'/tests/fixtures/battle-royale.html');await page.waitForFunction(()=>window.fixtureReady);
  const team=await page.evaluate(async()=>{await battleFixture.select('team-chat');const root=document.querySelector('.battle-chat'),input=root.querySelector('input');battleFixture.game.keyDown('Enter');input.value='엄호 부탁해요';input.form.requestSubmit();return{hidden:root.hidden,disabled:input.disabled,focused:document.activeElement===input,sent:battleFixture.sent.some(value=>value?.t==='chat')}});
  assert.deepEqual(team,{hidden:true,disabled:true,focused:false,sent:false});
  const solo=await page.evaluate(async()=>{await battleFixture.select('combat');const root=document.querySelector('.battle-chat');return{scope:root?.dataset.scope,disabled:root?.querySelector('input')?.disabled}});assert.deepEqual(solo,{scope:'off',disabled:true});
  const result=await page.evaluate(async()=>{await battleFixture.select('result');const root=document.querySelector('.battle-chat');return{scope:root?.dataset.scope,disabled:root?.querySelector('input')?.disabled}});assert.deepEqual(result,{scope:'off',disabled:true});
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,teamDisabled:true,soloDisabled:true,resultDisabled:true}));
}finally{await browser.close();}
