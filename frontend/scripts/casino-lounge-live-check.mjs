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
const output = resolve(option('output', '../docs/evidence/casino-lounge'));
const gameOnly = args.includes('--game-only');
const reportFile = 'browser-report.json';
const port = Number(option('port', '9403'));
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

const selector=id=>`[data-testid="${id}"]`;
async function click(id){await waitFor(`document.querySelector(${JSON.stringify(selector(id))})&&!document.querySelector(${JSON.stringify(selector(id))}).disabled`);await evaluate(`document.querySelector(${JSON.stringify(selector(id))}).click()`);}
async function snapshot(){return evaluate(`fetch('/api/v1/casino/lounge/state',{credentials:'include'}).then(async r=>{if(!r.ok)throw new Error(await r.text());return r.json()})`);}
try {
 const account=JSON.parse(readFileSync(accountsFile,'utf8')).accounts.find(a=>a.role==='browser1');
 await connect();await createClient(account,1);await dismissGuides();
 await evaluate(`__game.shop('casino')`);await waitFor(`__game.state.mode==='interior'`);await evaluate(`__game.api.openCasinoLounge()`);
 await waitFor(`document.querySelector('[data-testid="game-sicbo"]')||document.querySelector('[data-testid="other-game"]')`);if(await evaluate(`!!document.querySelector('[data-testid="other-game"]')`))await click('other-game');await screenshot('lobby-desktop.png');
 report.before=await snapshot();let balance=report.before.wallet.balance;report.rounds=[];
 for(const [game,target] of [['sicbo','big'],['roulette','red'],['baccarat','banker'],['blackjack','hand']]){
  await click('game-'+game);await click('chip-100');await click('bet-'+target);await evaluate(`document.querySelector('[data-testid="bet-start"]').click();document.querySelector('[data-testid="bet-start"]').click()`);
  if(game==='blackjack'){
   await waitFor(`document.querySelector('[data-testid="round-result"]')||document.querySelector('[data-testid="action-STAND"]:not(:disabled)')`);
   if(await evaluate(`!!document.querySelector('[data-testid="action-STAND"]:not(:disabled)')`))await click('action-STAND');
  }
  await waitFor(`document.querySelector('[data-testid="round-result"]')`,30000);await screenshot(game+'-result.png');
  const state=await snapshot(),round=state.history[game][0];assert.equal(round.game,game);assert.equal(round.wagerTotal,100);assert.equal(state.wallet.balance,balance-round.wagerTotal+round.payoutTotal);assert.equal(round.net,round.payoutTotal-round.wagerTotal);balance=state.wallet.balance;report.rounds.push(round);
  await click('other-game');
 }
 await viewport(390,844);await screenshot('lobby-mobile.png');await click('game-roulette');await screenshot('roulette-mobile.png');
 report.mobile=await evaluate(`(()=>{const ids=['chip-100','bet-start','bet-undo','bet-clear'];return ids.map(id=>{const r=document.querySelector('[data-testid="'+id+'"]').getBoundingClientRect();return{id,left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:innerWidth,h:innerHeight};});})()`);for(const b of report.mobile){assert.ok(b.left>=0&&b.right<=b.w+1&&b.top>=0&&b.bottom<=b.h+1,JSON.stringify(b));}
 report.after=await snapshot();assert.equal(report.after.wallet.balance,balance);assert.equal(report.after.wallet.dailyAvailable,false);
 await send('Page.navigate',{url:new URL('casino-lounge.html',base).href});await waitFor(`document.querySelector('[data-testid="round-result"]')`);const restored=await snapshot();assert.equal(restored.wallet.balance,balance);assert.equal(restored.lastRound.id,report.after.lastRound.id);report.reloadPreserved=true;
 await click('practice-toggle');await waitFor(`document.querySelector('[data-testid="lounge-wallet"]').textContent.includes('10,000')`);assert.equal((await snapshot()).wallet.balance,balance);report.practiceIsolated=true;await screenshot('practice-mobile.png');
 report.ok=true;console.log(JSON.stringify({ok:true,rounds:report.rounds.map(r=>({game:r.game,wager:r.wagerTotal,payout:r.payoutTotal})),mobile:report.mobile,output}));
}catch(error){report.ok=false;report.error=error.stack;console.error(error.stack);await screenshot('failure.png').catch(()=>{});}finally{report.javascriptErrors=errors;writeFileSync(join(output,reportFile),JSON.stringify(report,null,2));if(socket?.readyState===WebSocket.OPEN){await send('Browser.close',{},null).catch(()=>{});socket.close();}chrome.kill();if(!report.ok)process.exitCode=1;}
