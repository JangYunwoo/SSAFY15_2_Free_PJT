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
const output = resolve(option('output', '../docs/evidence/casino-interior/roulette-live-game'));
const gameOnly = args.includes('--game-only');
const reportFile = 'browser-report.json';
const port = Number(option('port', '9388'));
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
let socket, sequence = 0, sessionId;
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
    } else if (packet.sessionId === sessionId) {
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
try {
  assert.ok(existsSync(accountsFile),'dedicated local test credentials exist');
  const accountData=JSON.parse(readFileSync(accountsFile,'utf8'));
  const accounts=accountData.browserAccounts ?? accountData.browser ?? (Array.isArray(accountData)?accountData.filter(a=>String(a.purpose??a.role??a.kind??'').includes('browser')):accountData.accounts?.filter(a=>String(a.purpose??a.role??a.kind??'').includes('browser')));
  assert.equal(accounts?.length,2,'two dedicated browser accounts are available');
  await connect();
  const first=await createClient(accounts[0],1),second=await createClient(accounts[1],2);
  report.login=[{index:1,playerId:first.playerId},{index:2,playerId:second.playerId}];
  report.enter=[await enterCasino(first),await enterCasino(second)];
  report.login=[{index:1,playerId:first.playerId},{index:2,playerId:second.playerId}];
  await chair(first,7);await waitFor('document.querySelector(".floor-roulette-panel") && __game.interior.rouletteSeat?.id===7');
  await chair(second,7);await sleep(1000);
  assert.equal(await evaluate('!!document.querySelector(".floor-roulette-panel")'),false,'the second player cannot claim the occupied chair');
  assert.equal(await evaluate('__game.interior.rouletteSeat==null'),true);report.exclusiveSeat=true;
  await chair(second,8);await waitFor('document.querySelector(".floor-roulette-panel") && __game.interior.rouletteSeat?.id===8');
  console.log('Both residents are seated in the actual game; the occupied-chair request was rejected.');
  sessionId=first.sessionId;
  await waitFor(`__game.interior.rouletteSnapshot.phase==='BETTING' && Date.parse(__game.interior.rouletteSnapshot.bettingClosesAt)-Date.parse(__game.interior.rouletteSnapshot.serverNow)>7000`,60000);
  const round=(await state()).round;report.round={id:round.roundId,number:round.roundNo,bettingClosesAt:round.bettingClosesAt,resultAt:round.resultAt};
  report.bets=[await wager(first,100,round.roundId),await wager(second,200,round.roundId)];
  sessionId=first.sessionId;await send('Page.bringToFront');
  await waitFor(`__game.interior.rouletteSnapshot.roundId===${JSON.stringify(round.roundId)} && __game.interior.rouletteSnapshot.phase==='SPINNING'`,40000);
  const spin1=await state();sessionId=second.sessionId;
  await waitFor(`__game.interior.rouletteSnapshot.roundId===${JSON.stringify(round.roundId)} && __game.interior.rouletteSnapshot.phase==='SPINNING'`,10000);
  const spin2=await state();
  assert.equal(spin1.round.roundId,spin2.round.roundId);assert.equal(spin1.round.segment,spin2.round.segment);assert.equal(spin1.round.multiplier,spin2.round.multiplier);
  report.sharedSpin={roundId:spin1.round.roundId,segment:spin1.round.segment,multiplier:spin1.round.multiplier};
  console.log(`The real server started round ${round.roundNo}; both clients received the same sector.`);
  const results=[];
  for(const client of [first,second]) {
    sessionId=client.sessionId;await send('Page.bringToFront');
    await waitFor(`__game.interior.rouletteSnapshot.lastSettlement?.roundNo===${round.roundNo} && document.querySelector('.floor-roulette-settlement')?.textContent.includes('순이익')`,30000);
    const s=await state(),settlement=s.round.lastSettlement;
    assert.equal(settlement.wager,client.amount);assert.equal(settlement.payout,client.amount*settlement.multiplier);
    assert.equal(s.round.chipBalance,client.initialBalance-client.amount+settlement.payout);
    await evaluate('document.fonts.ready');assert.ok(s.font.includes('Jua'));
    await screenshot(`settlement-${client.index}.png`);
    const serverBalance=await evaluate(`fetch('/api/v1/casino/chips',{credentials:'include'}).then(r=>r.json())`);
    assert.equal(serverBalance.chipBalance,s.round.chipBalance);
    results.push({playerId:client.playerId,seat:client.index===1?7:8,initialBalance:client.initialBalance,amount:client.amount,settlement,chipBalance:s.round.chipBalance,font:s.font,serverBalance});
  }
  assert.equal(results[0].settlement.segment,results[1].settlement.segment);assert.equal(results[0].settlement.multiplier,results[1].settlement.multiplier);report.settlements=results;
  for(const client of [first,second]) {
    sessionId=client.sessionId;await send('Page.bringToFront');await key('Escape','Escape');
    await waitFor('!document.querySelector(".floor-roulette-panel") && !__game.interior.rouletteSeat');
    await evaluate('__game.leaveShop()');await waitFor('__game.state.mode==="world"');
  }
  report.errors=errors;report.ok=true;console.log(JSON.stringify({ok:true,output,roundNo:round.roundNo,multiplier:report.sharedSpin.multiplier,settlements:results.map(r=>({amount:r.amount,payout:r.settlement.payout,balance:r.chipBalance}))}));
} catch(error) {
  report.ok=false;report.error=error.stack;report.errors=[...errors];console.error(error.stack);process.exitCode=1;
  if(socket?.readyState===WebSocket.OPEN&&sessionId) { report.failureState=await state().catch(()=>null);await screenshot('failure.png').catch(()=>{}); }
} finally {
  writeFileSync(join(output,reportFile),JSON.stringify(report,null,2));
  if(socket?.readyState===WebSocket.OPEN){await send('Browser.close',{},null).catch(()=>{});socket.close();}
  chrome.kill();
}
