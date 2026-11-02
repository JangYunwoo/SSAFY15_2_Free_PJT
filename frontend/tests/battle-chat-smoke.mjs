import assert from 'node:assert/strict';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto((process.env.BATTLE_PREVIEW_URL||'http://127.0.0.1:5188')+'/tests/fixtures/battle-royale.html');await page.waitForFunction(()=>window.fixtureReady);
  const team=await page.evaluate(async()=>{await battleFixture.select('team-chat');const root=document.querySelector('.battle-chat'),input=root?.querySelector('input');battleFixture.game.keyDown('Enter');const focused=document.activeElement===input;input.value='엄호 부탁해요';input.form.requestSubmit();return{scope:root?.dataset.scope,title:root?.querySelector('header strong')?.textContent,message:root?.querySelector('li span')?.textContent,disabled:input?.disabled,focused,sent:battleFixture.sent.findLast(value=>value?.t==='chat')?.text}});
  assert.deepEqual(team,{scope:'team',title:'블루팀 채팅',message:'같이 안전지대로 가요',disabled:false,focused:true,sent:'엄호 부탁해요'});
  const solo=await page.evaluate(async()=>{await battleFixture.select('combat');const root=document.querySelector('.battle-chat');return{scope:root?.dataset.scope,disabled:root?.querySelector('input')?.disabled}});assert.deepEqual(solo,{scope:'off',disabled:true});
  const result=await page.evaluate(async()=>{await battleFixture.select('result');const root=document.querySelector('.battle-chat');return{scope:root?.dataset.scope,disabled:root?.querySelector('input')?.disabled}});assert.deepEqual(result,{scope:'all',disabled:false});
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,team:true,soloDisabled:true,resultAll:true}));
}finally{await browser.close();}
