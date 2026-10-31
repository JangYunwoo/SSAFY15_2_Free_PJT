import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
};
const base = option('url', 'http://127.0.0.1:5182/');
const output = resolve(option('output', '../docs/evidence/casino-slot-flow/live'));
const gameOnly = args.includes('--game-only');
const reportFile = 'browser-report.json';
const port = Number(option('port', '9397'));
const chromePath = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
].find(existsSync);
assert.ok(chromePath, 'Chrome executable exists');
mkdirSync(output, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'casino-design-chrome-'));
const chrome = spawn(chromePath, [
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--headless=new', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--window-size=1600,1000', '--force-device-scale-factor=1',
  'about:blank',
], { stdio: 'ignore', windowsHide: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pending = new Map();
const errors = [];
let socket, sequence = 0, sessionId, pausedResponse = null;
const report = { capturedAt: new Date().toISOString(), base, viewport: [1600, 1000], designs: [], responsive: [], limitation: 'Actual main game, real login forms, isolated authenticated browser contexts, real roulette HTTP and island WebSocket. Travel uses the existing development shop/warp hook; no mocked wallet, result, or clock.' };

async function connect() {
  for (let retry = 0; retry < 60; retry++) {
    try {
      const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      socket = new WebSocket(info.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
      break;
    } catch { await sleep(200); }
  }
  assert.ok(socket, 'Chrome debug endpoint starts');
  socket.onmessage = ({ data }) => {
    const packet = JSON.parse(data);
    if (packet.id) {
      const item = pending.get(packet.id);
      if (!item) return;
      pending.delete(packet.id); clearTimeout(item.timer);
      if (packet.error) item.reject(new Error(packet.error.message));
      else item.resolve(packet.result);
    } else if (packet.method === 'Fetch.requestPaused' && pausedResponse) { void pausedResponse(packet); } else if (packet.sessionId === sessionId) {
      if (packet.method === 'Runtime.exceptionThrown') errors.push(packet.params.exceptionDetails.exception?.description ?? packet.params.exceptionDetails.text);
      if (packet.method === 'Runtime.consoleAPICalled' && packet.params.type === 'error') errors.push(packet.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
  };
}

function send(method, params = {}, target = sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 45000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params, ...(target ? { sessionId: target } : {}) }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function waitFor(expression, timeout = 60000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(`(() => { try { return !!(${expression}); } catch { return false; } })()`)) return;

    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${expression}`);
}

async function viewport(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
}

async function screenshot(name) {
  await send('Page.bringToFront');
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(output, name), Buffer.from(data, 'base64'));
}



const accountsFile = resolve(option('accounts', '../backend/.runtime/roulette-e2e-accounts.json'));
const state = () => evaluate(`(() => {const g=__game,s=g.interior?.rouletteSnapshot;return {mode:g.state.mode,member:g.save.member,authenticated:g.save.authenticated,playerId:g.save.playerId,online:g.net.online,seat:g.interior?.rouletteSeat?.id,round:s&&{roundId:s.roundId,roundNo:s.roundNo,phase:s.phase,serverNow:s.serverNow,bettingClosesAt:s.bettingClosesAt,resultAt:s.resultAt,nextRoundAt:s.nextRoundAt,segment:s.segment,multiplier:s.multiplier,wager:s.wager,payout:s.payout,chipBalance:s.chipBalance,mySeatNo:s.mySeatNo,occupantCount:s.occupantCount,members:s.members,lastSettlement:s.lastSettlement},font:document.querySelector('.floor-roulette-panel')&&getComputedStyle(document.querySelector('.floor-roulette-panel')).fontFamily};})()`);
async function key(code,keyName=code) { await send('Input.dispatchKeyEvent',{type:'keyDown',code,key:keyName}); await send('Input.dispatchKeyEvent',{type:'keyUp',code,key:keyName}); }
async function fill(selector,value) { await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`); await send('Input.insertText',{text:value}); }
async function dismissGuides() {
  for(let pass=0;pass<8;pass++) {
    const clicked=await evaluate(`(() => {const guide=document.querySelector('dialog.casino-tutorial[open] button[aria-label="튜토리얼 닫기"]');if(guide){guide.click();return true;}const story=document.querySelector('.main-story-celebration .btn.green');if(story&&!story.disabled){story.click();return true;}return false;})()`);
    if(!clicked)break;
    await sleep(200);
  }
}
async function createClient(account,index) {
  const context=await send('Target.createBrowserContext',{},null);
  const target=await send('Target.createTarget',{url:'about:blank',browserContextId:context.browserContextId},null);
  sessionId=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},null)).sessionId;
  await send('Runtime.enable');await send('Page.enable');await send('Network.enable');await send('Page.bringToFront');await viewport(1440,1000);
  await send('Page.navigate',{url:base});
  await waitFor('window.__game && document.querySelector("#titleScreen")',180000);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='아이디 로그인').click()`);
  await waitFor('document.querySelector("#authScreen input[autocomplete=username]")');
  await fill('#authScreen input[autocomplete=username]',account.loginId);
  await fill('#authScreen input[type=password]',account.password);
  await evaluate('document.querySelector(".auth-form").requestSubmit()');
  await waitFor('__game.save.member && __game.save.authenticated && ["world","make"].includes(__game.state.mode)',90000);
  if(await evaluate('__game.state.mode==="make"')) {
    for(let step=0;step<6;step++) {
      await evaluate(`(() => {const buttons=Array.from(document.querySelectorAll('#makeScreen .make-foot button,#makeScreen .make-nav button,#makeScreen button.btn'));const next=buttons.find(b=>/다음|이사|출발|시작/.test(b.textContent)&&!b.disabled);if(next)next.click();else __game.api.enterWorld(__game.save.data.name,__game.save.data.look);})()`);
      await sleep(250);if(await evaluate('__game.state.mode==="world"'))break;
    }
  }
  await waitFor('__game.state.mode==="world" && __game.net.online',90000);
  await dismissGuides();
  await screenshot(`login-${index}.png`);
  console.log(`Resident ${index} signed in through the real login form.`);
  return {sessionId,context:context.browserContextId,index};
}
async function enterCasino(client) {
  sessionId=client.sessionId;await send('Page.bringToFront');
  await evaluate(`__game.shop('casino')`);
  await waitFor('__game.state.mode==="interior" && __game.interior?.kind==="casino" && __game.interior.rouletteSnapshot && __game.interior.rouletteWheel && __game.interior.spots.filter(s=>s.kind==="roulette-seat").length===9',90000);
  await evaluate('__game.interior.ready');
  const s=await state();assert.equal(s.authenticated,true);assert.equal(s.online,true);assert.ok(s.round.chipBalance>=200);
  client.initialBalance=s.round.chipBalance;client.playerId=s.playerId;return s;
}
async function chair(client,seatNo) {
  sessionId=client.sessionId;await send('Page.bringToFront');
  await dismissGuides();
  await evaluate(`(() => {const room=__game.interior,seat=room.spots.find(s=>s.kind==='roulette-seat'&&s.seatNo===${seatNo});room.player.position.set(seat.x+1.1,0,seat.z);room.view.overview=false;document.querySelector('#view').focus();})()`);
  await waitFor(`document.querySelector('#prompt')?.textContent.includes('룰렛 ${seatNo}번')`,10000);
  await key('KeyE','e');
  await sleep(250);
  await dismissGuides();
}
async function wager(client,amount,roundId) {
  sessionId=client.sessionId;await send('Page.bringToFront');
  await waitFor(`__game.interior.rouletteSnapshot.roundId===${JSON.stringify(roundId)} && document.querySelector('.floor-roulette-amount input:not(:disabled)')`,10000);
  await evaluate(`(() => {const input=document.querySelector('.floor-roulette-amount input');input.focus();input.select();})()`);
  await send('Input.insertText',{text:String(amount)});
  await evaluate('document.querySelector(".floor-roulette-wager").requestSubmit()');
  await waitFor(`__game.interior.rouletteSnapshot.wager===${amount} && document.querySelector('.floor-roulette-bet').textContent==='베팅 완료'`,10000);
  const s=await state();assert.equal(s.round.roundId,roundId);assert.equal(s.round.chipBalance,client.initialBalance-amount);client.amount=amount;
  await screenshot(`wager-${client.index}.png`);return s;
}
const slotState=()=>evaluate(`(()=>{const s=window.__slotStore?.get().casino;return s&&{kind:s.kind,phase:s.phase,reels:s.reels,result:s.result,spinId:s.spinId,chipBalance:s.chipBalance,wager:s.wager,jackpot:s.jackpot,recoverable:s.recoverable,error:s.error,balanceVerified:s.balanceVerified};})()`);
const chipHud=()=>evaluate(`(()=>{const el=document.querySelector('.casino-chip-hud');return el&&{text:el.textContent.trim(),label:el.getAttribute('aria-label'),imageLoaded:el.querySelector('img')?.naturalWidth>0,right:el.getBoundingClientRect().right,viewport:innerWidth};})()`);
try{
 const data=JSON.parse(readFileSync(accountsFile,'utf8'));const account=data.accounts.find(a=>a.role==='browser1');assert.ok(account);
 await connect();const client=await createClient(account,1);report.enter=await enterCasino(client);
 await waitFor(`document.querySelector('.casino-chip-hud')?.textContent.includes(${JSON.stringify(report.enter.round.chipBalance.toLocaleString())})`,12000);
 report.chipHud={enter:await chipHud()};assert.ok(report.chipHud.enter.imageLoaded);assert.ok(report.chipHud.enter.right<=report.chipHud.enter.viewport);await screenshot('casino-chip-hud.png');
 await viewport(390,844);report.chipHud.mobile=await chipHud();assert.ok(report.chipHud.mobile.right<=390);await screenshot('casino-chip-hud-mobile.png');await viewport(1440,1000);
 await evaluate(`Promise.all(['ui','sfx'].map(name=>{const path='/src/game/'+name+'.js';const loaded=performance.getEntriesByType('resource').map(r=>r.name).filter(url=>new URL(url).pathname===path).at(-1);return import(loaded||path);})).then(([{ui},{sfx}])=>{window.__slotStore=ui;window.__slotProbe={requests:[],activeSound:0,reelStops:[]};const native=window.fetch;window.fetch=(input,options)=>{if(String(input).endsWith('/casino/slots/spins'))__slotProbe.requests.push({key:options?.headers?.['Idempotency-Key']});return native(input,options);};const original=sfx.slotSpin;sfx.slotSpin=(...args)=>{const handle=original(...args);__slotProbe.activeSound++;let stopped=false;const stop=handle.stop.bind(handle),stopReel=handle.stopReel.bind(handle);return{...handle,stop(){if(!stopped){stopped=true;__slotProbe.activeSound--;}return stop();},stopReel(index){__slotProbe.reelStops.push(index);return stopReel(index);}};};})`);
 await evaluate(`(()=>{const room=__game.interior,spot=room.spots.find(s=>s.kind==='slot'),b=spot.footprint[0];room.player.position.set((b.x0+b.x1)/2,0,b.z1+.6);document.querySelector('#view').focus();})()`);
 await waitFor('document.querySelector("#prompt")?.textContent.includes("777 슬롯머신")');await key('KeyE','e');await waitFor('document.querySelector(".slot-panel")&&!__slotStore.get().casino.loading');await dismissGuides();
 const initial=await slotState();assert.equal(initial.kind,'slot');assert.equal(initial.wager,1);assert.equal(initial.jackpot,100);assert.ok(initial.balanceVerified);report.initial=initial;await screenshot('slot-ready.png');
 await evaluate('document.querySelector(".slot-spin").click();document.querySelector(".slot-spin").click()');
 await waitFor('__slotStore.get().casino.phase==="RESULT"&&__slotStore.get().casino.balanceVerified');
 const first=await slotState(),wallet=await evaluate(`fetch('/api/v1/casino/chips',{credentials:'include'}).then(r=>r.json())`);
 assert.equal(first.chipBalance,initial.chipBalance-1+first.result.payout);assert.equal(wallet.chipBalance,first.chipBalance);assert.deepEqual(first.reels,first.result.reels);assert.equal(await evaluate('__slotProbe.requests.length'),1);assert.equal(await evaluate('__slotProbe.activeSound'),0);
 await waitFor(`document.querySelector('.casino-chip-hud')?.textContent.includes(${JSON.stringify(first.chipBalance.toLocaleString())})`);report.chipHud.afterSpin=await chipHud();
 report.first={...first,wallet};await screenshot('slot-result.png');console.log('Real slot spin and chip settlement passed.');
 let dropped=false,upstreamStatus=null;pausedResponse=async packet=>{const p=packet.params;if(!dropped){dropped=true;upstreamStatus=p.responseStatusCode;await send('Fetch.failRequest',{requestId:p.requestId,errorReason:'ConnectionClosed'},packet.sessionId);}else await send('Fetch.continueResponse',{requestId:p.requestId},packet.sessionId);};
 await send('Fetch.enable',{patterns:[{urlPattern:'*/api/v1/casino/slots/spins',requestStage:'Response'}]});await evaluate('document.querySelector(".slot-spin").click()');
 await waitFor('__slotStore.get().casino.phase==="ERROR"&&__slotStore.get().casino.recoverable');await send('Fetch.disable');pausedResponse=null;assert.equal(upstreamStatus,201);const failed=await slotState();await screenshot('slot-result-recovery.png');
 await evaluate('document.querySelector(".slot-spin").click()');await waitFor('__slotStore.get().casino.phase==="RESULT"&&__slotStore.get().casino.balanceVerified');
 const recovered=await slotState(),keys=await evaluate('__slotProbe.requests.map(r=>r.key)');assert.equal(keys.length,3);assert.equal(keys[1],keys[2]);assert.notEqual(keys[0],keys[1]);
 assert.equal(recovered.chipBalance,first.chipBalance-1+recovered.result.payout);report.recovery={upstreamStatus,failed,recovered,keys};await screenshot('slot-recovered.png');console.log('A dropped committed response was recovered with the same key and exactly one chip charge.');
 await waitFor(`document.querySelector('.casino-chip-hud')?.textContent.includes(${JSON.stringify(recovered.chipBalance.toLocaleString())})`);report.chipHud.afterRecovery=await chipHud();
 await viewport(390,844);await screenshot('slot-live-mobile.png');assert.equal(await evaluate('document.querySelector(".slot-panel").getBoundingClientRect().right<=innerWidth'),true);report.mobileFits=true;
 await viewport(1440,1000);await evaluate('document.querySelector(".slot-spin").click()');await waitFor('__slotStore.get().casino.phase==="SPINNING"');
 await evaluate(`import('/src/api/authApi.js').then(({authApi})=>authApi.logout())`);
 await evaluate(`import('/src/api/casinoSlotApi.js').then(({casinoSlotApi})=>casinoSlotApi.status().catch(()=>{}))`);
 await waitFor('!__game.save.authenticated&&!__slotStore.get().casino');assert.equal(await evaluate('__slotProbe.activeSound'),0);report.expiredSoundStopped=true;
 report.javascriptErrors=errors;report.ok=true;console.log(JSON.stringify({ok:true,output,initial:initial.chipBalance,firstBalance:first.chipBalance,firstPayout:first.result.payout,recoveredBalance:recovered.chipBalance,expiredSoundStopped:true}));
}catch(error){report.ok=false;report.error=error.stack;report.javascriptErrors=errors;console.error(error.stack);if(socket?.readyState===WebSocket.OPEN){report.failure=await slotState().catch(()=>null);await screenshot('slot-failure.png').catch(()=>{});}}finally{writeFileSync(join(output,reportFile),JSON.stringify(report,null,2));if(socket?.readyState===WebSocket.OPEN){await send('Browser.close',{},null).catch(()=>{});socket.close();}chrome.kill();if(!report.ok)process.exitCode=1;}
