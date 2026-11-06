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
const output = resolve(option('output', '../docs/evidence/casino-six-live'));
const worldRegressionsOnly = args.includes('--world-regressions-only');
const pointerGamesOnly = args.includes('--pointer-games-only');
const reportFile = pointerGamesOnly?'slot-roulette-pointer-report.json':worldRegressionsOnly?(args.includes('--skip-sofas')?'world-input-report.json':'world-regression-report.json'):'browser-report.json';
const port = Number(option('port', '9431'));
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
const report = { capturedAt: new Date().toISOString(), base, viewport: [1440,1000], entry: [], selections: [], rounds: [], limitations: ['Real login form, authenticated HTTP and island WebSocket. Existing development travel and player-position hooks only place the resident. Key E and all game actions run through the actual UI. No request interception, wallet mock, result mock, or clock override.'] };
const blackjackOnly=args.includes('--blackjack-only');
const pokerOnly=args.includes('--poker-only');
const lobbyOnly=args.includes('--lobby-only');
const cardroomsOnly=args.includes('--cardrooms-only')||blackjackOnly||pokerOnly||lobbyOnly;
if(cardroomsOnly&&existsSync(join(output,reportFile))){const previous=JSON.parse(readFileSync(join(output,reportFile),'utf8'));Object.assign(report,previous,{ok:false,error:undefined,[lobbyOnly?'lobbyCapturedAt':'cardroomsCapturedAt']:new Date().toISOString()});}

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
    const clicked=await evaluate(`(() => {const guide=document.querySelector('dialog.casino-tutorial[open] button[aria-label="튜토리얼 닫기"]');if(guide){guide.click();return true;}const reunion=document.querySelector('.story-reunion-skip');if(reunion&&!reunion.disabled){reunion.click();return true;}const story=document.querySelector('.main-story-celebration .btn.green');if(story&&!story.disabled){story.click();return true;}return false;})()`);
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
async function verifySharedHud(balance) {
  const chips=await evaluate(`import('/src/api/casinoChipApi.js').then(m=>m.casinoChipApi.balance())`);
  assert.equal(chips.chipBalance,balance,'cashier, slot and floor roulette use the lounge wallet');
  await waitFor(`document.querySelector('.casino-chip-hud')?.textContent.replace(/[^0-9]/g,'')===${JSON.stringify(String(balance))}`,10000);
}
async function button(text, root = 'body') {
  const query = `([...document.querySelectorAll(${JSON.stringify(root + ' button')})].find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled))`;
  await waitFor(query); await evaluate(`${query}.click()`);
}
async function serviceState(game) {
  return evaluate(`fetch('/api/v1/casino/${game}/me',{credentials:'include'}).then(async r=>{if(!r.ok)throw new Error(await r.text());if(r.status===204)return null;return r.json()})`);
}
async function openFromFloor(x, z, name) {
  await evaluate(`__game.interior.player.position.set(${x},0,${z});document.querySelector('canvas').focus()`);
  await waitFor(`document.body.textContent.includes('카지노 라운지 · 6종 게임 선택')`);
  await screenshot(`floor-${name}.png`); await key('KeyE','e');
  await waitFor(`document.querySelectorAll('.cl-game-card[aria-disabled="false"]').length===6`);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="other-game"]')`),false,'world E opens chooser after authenticated state loads');
  report.entry.push({ name, x, z, key: 'E', count: await evaluate(`document.querySelectorAll('.cl-game-card').length`) });
}
async function geometry(root) {
  return evaluate(`(()=>{const p=document.querySelector(${JSON.stringify(root)}),r=p.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight,font:getComputedStyle(p).fontFamily,seats:p.querySelectorAll('[data-seat]').length,headerControls:[...p.querySelectorAll(':scope > header button')].filter(b=>b.getClientRects().length).map(b=>{const r=b.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {text:b.textContent.trim(),clickable:hit===b||b.contains(hit)}}),buttons:[...p.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>({text:b.textContent.trim(),font:getComputedStyle(b).fontFamily}))}})()`);
}
function assertFits(value) {
  assert.ok(value.left>=-1&&value.right<=value.w+1&&value.top>=-1&&value.bottom<=value.h+1,JSON.stringify(value));
  assert.ok(value.font.includes('Jua'),value.font);
  assert.ok(value.headerControls.every(button=>button.clickable),JSON.stringify(value.headerControls));
  assert.ok(value.buttons.every(b=>b.font.includes('Jua')),JSON.stringify(value.buttons));
}
async function hiddenCards(root) {
  const cards=await evaluate(`([...document.querySelectorAll(${JSON.stringify(root+' [data-hidden="true"]')})].map(e=>({text:e.textContent,images:[...e.querySelectorAll('img')].map(i=>({src:i.getAttribute('src'),alt:i.alt})),label:e.getAttribute('aria-label')})))`);
  assert.ok(cards.every(c=>!/[2-9JQKA][♣♦♥♠]|[♣♦♥♠][2-9JQKA]/.test(c.text)),JSON.stringify(cards));
  assert.ok(cards.every(c=>c.images.every(i=>!/(?:cards?|deck)[/_.-](?:[0-9]|ace|king|queen|jack)/i.test(i.src))),JSON.stringify(cards));
  return cards;
}
async function tableGeometry(root) {
  const value=await evaluate(`(()=>{const p=document.querySelector(${JSON.stringify(root)}),content=p.querySelector('.poker-game-content,.blackjack-game-content'),own=p.querySelector('[data-seat="0"],[data-ring-seat="0"]'),arena=p.querySelector('.cardroom-arena,.cardroom-ring'),board=p.querySelector('.poker-board'),rect=e=>e.getBoundingClientRect().toJSON();return {content:rect(content),own:rect(own),arena:rect(arena),board:board?rect(board):null,viewportWidth:innerWidth,clientHeight:content.clientHeight,arenaHeight:arena.offsetHeight,scrollingSeatResults:[...p.querySelectorAll('.poker-seat-result,.blackjack-seat-result')].filter(e=>e.scrollHeight>e.clientHeight+1&&getComputedStyle(e).overflowY==='auto').length};})()`);
  assert.ok(value.own.top>=value.content.top-1&&value.own.bottom<=value.content.bottom+1,'own seat remains inside visible game content '+JSON.stringify(value));
  if(value.board&&value.viewportWidth>650)assert.ok(value.board.bottom<=value.own.top,'shared cards remain above my seat '+JSON.stringify(value));
  assert.equal(value.scrollingSeatResults,0,'seat results remain readable without nested scrollbars');
  return value;
}
async function cardMotion(root) {
  const samples=[];
  for(let frame=0;frame<7;frame++){
    samples.push(await evaluate(`([...document.querySelectorAll(${JSON.stringify(root+' .oa-card-deal')})].map(e=>({flip:Number(e.dataset.flip),transform:e.style.transform})))`));
    await sleep(90);
  }
  assert.ok(samples[0].length>0,'real dealt cards exist');
  return {samples,advanced:samples.some(s=>JSON.stringify(s)!==JSON.stringify(samples[0]))};
}
async function mouse(type,x,y,buttons=0){return send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'&&!buttons?'none':'left',buttons,clickCount:type==='mouseMoved'?0:1,pointerType:'mouse'});}
async function realClick(selector){
  await waitFor(`document.querySelector(${JSON.stringify(selector)})`);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',inline:'center'})`);await sleep(150);
  const point=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);return {x,y,hit:!!hit&&(hit===e||e.contains(hit)),target:hit?.className,pointer:getComputedStyle(e).pointerEvents};})()`);
  assert.ok(point.hit,'real mouse hit reaches '+selector+' '+JSON.stringify(point));
  await mouse('mouseMoved',point.x,point.y);await mouse('mousePressed',point.x,point.y,1);await mouse('mouseReleased',point.x,point.y);return point;
}
async function placeResident(x,z){await evaluate(`__game.interior.player.position.set(${x},0,${z});document.querySelector('canvas').focus()`);await sleep(350);}
async function dragCanvas(){await evaluate(`document.querySelector('canvas').addEventListener('pointerdown',e=>{window.__casinoDragPointerId=e.pointerId},{once:true})`);await mouse('mouseMoved',700,650);await mouse('mousePressed',700,650,1);await mouse('mouseMoved',750,620,1);await sleep(150);return evaluate(`(()=>{const c=document.querySelector('canvas');return {pointerId:window.__casinoDragPointerId,grabbing:c.classList.contains('grabbing'),captured:c.hasPointerCapture(window.__casinoDragPointerId)};})()`);}
async function closeLounge(){for(let i=0;i<3;i++){if(!await evaluate(`!!document.querySelector('[data-testid="lounge-shell"]')`))break;await key('Escape','Escape');await sleep(150);}await waitFor(`!document.querySelector('[data-testid="lounge-shell"]')`);}
async function worldRegressions(){
  report.regressions={};
  for(const [name,x] of [['left',-3],['carpet',0],['inside-carpet',2]]){
    await placeResident(x,12);await screenshot('regression-'+name+'-no-entry.png');
    assert.equal(await evaluate(`document.body.textContent.includes('카지노 라운지 · 6종 게임 선택')`),false,name+' has no lounge E prompt');
    await key('KeyE','e');await sleep(250);assert.equal(await evaluate(`!!document.querySelector('[data-testid="lounge-shell"]')`),false,name+' E does not open chooser');
  }
  report.regressions.leftNoEntry=true;report.regressions.carpetNoEntry=true;
  await placeResident(20,12);await waitFor(`document.body.textContent.includes('카지노 라운지 · 6종 게임 선택')`);
  report.regressions.heldDragBefore=await dragCanvas();assert.ok(report.regressions.heldDragBefore.grabbing&&report.regressions.heldDragBefore.captured,'real held mouse captures canvas before E');
  await key('KeyE','e');await waitFor(`document.querySelectorAll('.cl-game-card[aria-disabled="false"]').length===6`);
  report.regressions.afterOpen=await evaluate(`(()=>{const c=document.querySelector('canvas');return {grabbing:c.classList.contains('grabbing'),captured:c.hasPointerCapture(window.__casinoDragPointerId),pointer:getComputedStyle(document.querySelector('.casino-lounge')).pointerEvents};})()`);
  assert.equal(report.regressions.afterOpen.grabbing,false);assert.equal(report.regressions.afterOpen.captured,false);assert.equal(report.regressions.afterOpen.pointer,'auto');
  await mouse('mouseReleased',750,620);report.regressions.heldDragClick=await realClick('[data-testid="game-sicbo"]');await waitFor(`document.querySelector('[data-testid="bet-start"]')`);await screenshot('regression-drag-real-click.png');await closeLounge();
  await placeResident(20,12);report.regressions.lostCaptureBefore=await dragCanvas();
  await evaluate(`document.querySelector('canvas').releasePointerCapture(window.__casinoDragPointerId)`);await mouse('mouseMoved',760,620,1);await sleep(200);
  report.regressions.lostCaptureAfter=await evaluate(`({grabbing:document.querySelector('canvas').classList.contains('grabbing'),captured:document.querySelector('canvas').hasPointerCapture(window.__casinoDragPointerId)})`);assert.equal(report.regressions.lostCaptureAfter.grabbing,false);assert.equal(report.regressions.lostCaptureAfter.captured,false);await mouse('mouseReleased',750,620);
  await key('KeyE','e');await waitFor(`document.querySelectorAll('.cl-game-card[aria-disabled="false"]').length===6`);report.regressions.lostCaptureClick=await realClick('[data-testid="game-roulette"]');await waitFor(`document.querySelector('[data-testid="bet-start"]')`);await screenshot('regression-lostcapture-real-click.png');await closeLounge();
  await placeResident(20,12);await dragCanvas();
  report.regressions.blurTrigger='DOM blur event dispatch. Headless target activation does not emit native window blur.';
  await evaluate(`window.dispatchEvent(new Event('blur'))`);await sleep(150);
  report.regressions.blurAfter=await evaluate(`({grabbing:document.querySelector('canvas').classList.contains('grabbing'),captured:document.querySelector('canvas').hasPointerCapture(window.__casinoDragPointerId)})`);assert.equal(report.regressions.blurAfter.grabbing,false);assert.equal(report.regressions.blurAfter.captured,false);await mouse('mouseReleased',750,620);
  await key('KeyE','e');await waitFor(`document.querySelectorAll('.cl-game-card[aria-disabled="false"]').length===6`);report.regressions.blurClick=await realClick('[data-testid="game-baccarat"]');await waitFor(`document.querySelector('[data-testid="bet-start"]')`);await screenshot('regression-blur-real-click.png');await closeLounge();
  report.regressions.otherRealChoices=[];
  for(const [game,expected,close] of [['blackjack','[data-testid="bet-start"]',null],['poker','.poker-panel','.poker-close'],['blackjack-table','.blackjack-panel','.blackjack-close']]){
    await placeResident(3,12);await key('KeyE','e');await waitFor(`document.querySelectorAll('.cl-game-card[aria-disabled="false"]').length===6`);
    const point=await realClick('[data-testid="game-'+game+'"]');await waitFor(`document.querySelector(${JSON.stringify(expected)})`);report.regressions.otherRealChoices.push({game,...point});
    if(close){await realClick(close);await waitFor(`!document.querySelector(${JSON.stringify(expected)})`);}else await closeLounge();
  }
  report.regressions.sofas=[];
  if(!args.includes('--skip-sofas')){
  const sofas=await evaluate(`__game.interior.spots.filter(s=>s.kind==='casino-sofa').map(s=>({id:s.id,x:s.x,z:s.z,seat:s.seat}))`);assert.equal(sofas.length,6,'six actual sofa cushions have sit interaction');
  for(const sofa of sofas){
    await placeResident(sofa.x,sofa.z);await key('KeyE','e');await waitFor(`!!__game.interior.sofaSeat`);await sleep(600);
    const seated=await evaluate(`({seat:__game.interior.sofaSeat,position:__game.interior.player.position.toArray(),lounge:!!document.querySelector('[data-testid="lounge-shell"]')})`);assert.equal(seated.lounge,false,'sofa E takes priority over chooser');
    await screenshot('regression-'+sofa.id+'-seated.png');await key('KeyE','e');await waitFor(`!__game.interior.sofaSeat`);await sleep(500);
    const stood=await evaluate(`(()=>{const r=__game.interior,p=r.player.position;return {position:p.toArray(),walkable:r.canWalk(p.x,p.z)}})()`);assert.ok(stood.walkable,'sofa stands at collision-free floor');report.regressions.sofas.push({id:sofa.id,seated,stood});
  }
  await screenshot('regression-sofa-standing.png');
  }
  report.regressions.wallet=await snapshot();report.regressions.noWagers=true;assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,regressions:true,sofas:report.regressions.sofas.length,output}));
}
async function pointerGames(){
  report.pointerGames=[];
  for (const [kind, selector, close] of [
    ['slot','.slot-overlay','.slot-close'],
    ['roulette-seat','.floor-roulette-overlay','.floor-roulette-close'],
  ]) {
    await waitFor(`__game.interior.spots.some(s=>s.kind===${JSON.stringify(kind)})`,45000);
    const spot=await evaluate(`__game.interior.spots.find(s=>s.kind===${JSON.stringify(kind)})`);
    assert.ok(spot,kind+' interaction exists');
    await placeResident(spot.x,spot.z);
    const before=await dragCanvas();
    assert.ok(before.grabbing&&before.captured,kind+' starts with real held canvas pointer');
    await key('KeyE','e');await waitFor(`document.querySelector(${JSON.stringify(selector)})`,45000);
    const pointer=await evaluate(`(()=>{const c=document.querySelector('canvas'),e=document.querySelector(${JSON.stringify(selector)});return {grabbing:c.classList.contains('grabbing'),captured:c.hasPointerCapture(window.__casinoDragPointerId),events:getComputedStyle(e).pointerEvents};})()`);
    assert.equal(pointer.grabbing,false,kind+' releases camera drag');
    assert.equal(pointer.captured,false,kind+' releases pointer capture');
    assert.equal(pointer.events,'auto',kind+' modal accepts pointer input');
    await mouse('mouseReleased',750,620);
    await sleep(500);
    if(await evaluate(`!!document.querySelector('dialog.casino-tutorial[open] button[aria-label="튜토리얼 닫기"]')`)) {
      await realClick('dialog.casino-tutorial[open] button[aria-label="튜토리얼 닫기"]');
    }
    await screenshot(`${kind}-open-desktop.png`);
    if(kind==='roulette-seat') {
      report.rouletteHeader=await evaluate(`(()=>{const p=document.querySelector('.floor-roulette-panel'),g=p.querySelector('.floor-roulette-guide'),l=p.querySelector('.floor-roulette-leave'),s=p.querySelector('.floor-roulette-seat');return {scrollX:p.scrollWidth>p.clientWidth,scrollY:p.scrollHeight>p.clientHeight,guideInHeader:!!g?.closest('header'),leaveBeforeSeat:l?.getBoundingClientRect().right<=s.getBoundingClientRect().left,footer:!!p.querySelector('footer')};})()`);
      assert.equal(report.rouletteHeader.scrollX,false,'roulette has no horizontal overflow');
      assert.equal(report.rouletteHeader.scrollY,false,'roulette fits desktop without vertical scroll');
      assert.equal(report.rouletteHeader.guideInHeader,true,'guide is in upper right header');
      assert.equal(report.rouletteHeader.leaveBeforeSeat,true,'stand control is left of seat label');
      assert.equal(report.rouletteHeader.footer,false,'unneeded bottom strip removed');
    }
    const click=await realClick(close);
    await waitFor(`!document.querySelector(${JSON.stringify(selector)})`,45000);
    report.pointerGames.push({kind,pointer,click});
    await screenshot(`regression-${kind}-mouse-close.png`);
  }
  assert.deepEqual(errors,[]);
}
try {
  const account=JSON.parse(readFileSync(accountsFile,'utf8')).accounts.find(a=>a.role==='browser1');
  assert.ok(account,'real resident account exists');
  await connect(); await createClient(account,1); await dismissGuides();
  await evaluate(`localStorage.setItem('casino-lounge-settings',JSON.stringify({sound:false,fast:false,reduced:false}));__game.shop('casino')`);
  await waitFor(`__game.state.mode==='interior'&&__game.interior?.kind==='casino'`,90000);
  await dismissGuides();
  if(pointerGamesOnly){await pointerGames();report.ok=true;}else if(worldRegressionsOnly){await worldRegressions();report.ok=true;}else{
  await openFromFloor(3,12,'right-near-carpet'); await screenshot('hub-desktop.png');
  report.hub=await geometry('.casino-lounge'); assertFits(report.hub);
  report.hub.columns=await evaluate(`getComputedStyle(document.querySelector('.cl-six-games')).gridTemplateColumns.split(' ').length`);assert.equal(report.hub.columns,3);
  report.choices=await evaluate(`([...document.querySelectorAll('.cl-game-card')].map(e=>({id:e.dataset.testid,label:e.getAttribute('aria-label'),disabled:e.getAttribute('aria-disabled'),tab:e.tabIndex})))`);
  assert.deepEqual(report.choices.map(c=>c.id).sort(),['game-sicbo','game-roulette','game-baccarat','game-blackjack','game-poker','game-blackjack-table'].sort());
  await key('Escape','Escape'); await waitFor(`!document.querySelector('[data-testid="lounge-shell"]')`);
  await openFromFloor(20,12,'right');
  await key('Escape','Escape'); await waitFor(`!document.querySelector('[data-testid="lounge-shell"]')`);
  await evaluate(`__game.leaveShop()`); await waitFor(`__game.state.mode==='world'`);
  await evaluate(`__game.warp(__game.player.position.x+12,__game.player.position.z+12)`); await sleep(500);
  await key('KeyE','e'); await sleep(300);
  report.outsideNoLounge=await evaluate(`!document.querySelector('[data-testid="lounge-shell"]')`); assert.ok(report.outsideNoLounge);
  await evaluate(`__game.shop('casino')`); await waitFor(`__game.state.mode==='interior'&&__game.interior?.kind==='casino'`); await dismissGuides(); await openFromFloor(20,12,'reentry');
  await evaluate(`Array.from(document.querySelectorAll('.cl-top-actions button')).find(b=>b.textContent==='설정').click()`); await waitFor(`document.querySelector('.cl-dialog')`);
  report.settings=await geometry('.cl-dialog'); assertFits(report.settings); await screenshot('settings.png'); await key('Escape','Escape');
  if(args.includes('--layout-only')) {
    for(const game of ['sicbo','roulette','baccarat','blackjack']) {
      await click('game-'+game);await waitFor(`document.querySelector('.cl-header-game-controls')`);
      assert.equal(await evaluate(`!!document.querySelector('.cl-table-heading')`),false);
      assert.equal(await evaluate(`document.querySelector('.cl-header-game-controls').nextElementSibling.textContent`),'설정');
      if(args.includes('--bet-position')) {
        const target={sicbo:'big',roulette:'red',baccarat:'banker',blackjack:'hand'}[game];
        await click('chip-100');await click('bet-'+target);await click('bet-'+target);
        const positions=await evaluate(`(()=>{const e=document.querySelector('[data-testid="bet-${target}"]'),n=e.querySelector('.cl-bet-stack'),label=e.querySelector('span'),r=x=>x.getBoundingClientRect();return {text:n.textContent,stackLeft:r(n).left,labelRight:r(label).right};})()`);
        assert.match(positions.text,/200/);assert.ok(positions.stackLeft>=positions.labelRight,game+' bet amount appears to the right of label');
        await screenshot(game+'-bet-position.png');await click('bet-clear');
      }
      if(args.includes('--warning-layout')) {
        await click('chip-1000');await click('bet-'+({sicbo:'big',roulette:'red',baccarat:'banker',blackjack:'hand'}[game]));
        const layout=await evaluate(`(()=>{const w=document.querySelector('.cl-insufficient').getBoundingClientRect(),d=document.querySelector('.cl-draft').getBoundingClientRect(),a=document.querySelector('.cl-control-actions').getBoundingClientRect();return {w:{left:w.left,right:w.right,top:w.top,bottom:w.bottom},d:{right:d.right},a:{left:a.left,top:a.top,bottom:a.bottom}}})()`);
        assert.ok(layout.w.left>=layout.d.right&&layout.w.right<=layout.a.left&&layout.w.top<layout.a.bottom,game+' warning sits between balance and actions');
        await screenshot(game+'-warning.png');await click('bet-clear');
      }
      await screenshot(game+'-layout.png');
      await button('규칙과 배당','.cl-header-game-controls');await waitFor(`document.querySelector('.cl-dialog')`);await key('Escape','Escape');
      await evaluate(`document.querySelector('[aria-label="카지노 로비로"]').click()`);
    }
    writeFileSync(join(output,'layout-report.json'),JSON.stringify({ok:true,games:4,errors}));
    await send('Browser.close',{},null);process.exit(0);
  }
  const before=await snapshot();if(!cardroomsOnly)report.before=before;let balance=before.wallet.balance;
  for(const [game,target] of cardroomsOnly?[]:[['sicbo','big'],['roulette','red'],['baccarat','banker'],['blackjack','hand']]) {
    await click('game-'+game); report.selections.push(game); await waitFor(`document.querySelector('[data-testid="bet-start"]')`);
    await button('규칙과 배당','.cl-header-game-controls'); await waitFor(`document.querySelector('.cl-dialog')`); const rule=await geometry('.cl-dialog'); assertFits(rule); await screenshot(`${game}-rules.png`); await key('Escape','Escape');
    await click('chip-100'); await click('bet-'+target); await click('bet-start'); await sleep(500); await screenshot(`${game}-deal.png`);
    if(game==='sicbo'||game==='roulette') {
      assert.equal(await evaluate(`document.querySelector('dialog.cl-presentation')?.matches(':modal')`),true,game+' reveal uses browser top layer');
      await key('Escape','Escape');
      assert.equal(await evaluate(`!!document.querySelector('[data-testid="lounge-shell"]')`),true,game+' Escape only skips the reveal');
    }
    if(game==='blackjack') {
      await waitFor(`document.querySelector('[data-testid="round-result"]')||document.querySelector('[data-testid="action-STAND"]:not(:disabled)')`);
      if(await evaluate(`!!document.querySelector('[data-testid="action-STAND"]:not(:disabled)')`)) await click('action-STAND');
    }
    await waitFor(`document.querySelector('[data-testid="round-result"]')`,35000); await screenshot(`${game}-result.png`);
    assert.equal(await evaluate(`document.querySelector('dialog.cl-presentation')?.matches(':modal')`),true,game+' settlement uses browser top layer');
    const resultLayout=await evaluate(`(()=>{const d=document.querySelector('.cl-result-footer details'),a=document.querySelector('.cl-result-actions'),r=e=>e.getBoundingClientRect();return {detailTop:r(d).top,actionsTop:r(a).top,detailRight:r(d).right,actionsLeft:r(a).left};})()`);
    assert.ok(Math.abs(resultLayout.detailTop-resultLayout.actionsTop)<2&&resultLayout.actionsLeft>=resultLayout.detailRight,game+' settlement actions align right beside detail toggle');
    const current=await snapshot(),round=current.history[game][0];
    assert.equal(round.wagerTotal,100); assert.equal(current.wallet.balance,balance-round.wagerTotal+round.payoutTotal); balance=current.wallet.balance;
    await verifySharedHud(balance);
    report.rounds.push({game,id:round.id,wager:round.wagerTotal,payout:round.payoutTotal,balance,hudMatched:true});console.log(`${game} real settlement verified.`);await click('other-game');
  }
  if(lobbyOnly){
    await viewport(390,844);await sleep(300);await screenshot('hub-mobile.png');
    report.hubMobileWindow=await geometry('.cl-modal-window');assertFits(report.hubMobileWindow);
    await click('game-blackjack-table');await waitFor(`document.querySelector('.blackjack-panel')`);await sleep(400);await screenshot('blackjack-table-mobile-lobby-final.png');
    report.blackjackLobbyFinal=await geometry('.blackjack-panel');assertFits(report.blackjackLobbyFinal);
    report.feedbackHidden=await evaluate(`getComputedStyle(document.querySelector('.beta-feedback-button')).display==='none'`);assert.ok(report.feedbackHidden);
    report.blackjackBackColor=await evaluate(`getComputedStyle(document.querySelector('.blackjack-panel .cardroom-back')).backgroundColor`);
    console.log('Final blackjack lobby mobile controls and hidden feedback button verified without a wager.');
  }else{
  if(!blackjackOnly){
  let pokerWalletBefore=balance;
  await click('game-poker'); report.selections.push('poker'); await waitFor(`document.querySelector('.poker-panel')`);
  let poker=await serviceState('poker');
  if(poker) { await button('방 나가기','.poker-panel'); await waitFor(`document.querySelector('.poker-solo-start')`); }
  await screenshot('poker-lobby.png');
  pokerWalletBefore=(await snapshot()).wallet.balance;
  await button('혼자 플레이','.poker-panel'); await waitFor(`document.querySelector('.poker-panel .cardroom-ring')`);
  const pokerBuyIn=await snapshot();
  const pokerRoomAfterJoin=await serviceState('poker');assert.equal(pokerRoomAfterJoin.buyIn,1000);
  assert.equal(pokerBuyIn.wallet.balance,pokerWalletBefore-1000,'poker buy-in debits the shared casino wallet once');
  assert.equal(pokerRoomAfterJoin.chipBalance,pokerBuyIn.wallet.balance);
  report.pokerMotion=await cardMotion('.poker-panel');
  if(await evaluate(`!![...document.querySelectorAll('.poker-actions button')].find(b=>b.textContent==='게임 시작'&&!b.disabled)`))await button('게임 시작','.poker-panel');
  await waitFor(`document.querySelector('.poker-actions').textContent.includes('폴드')`);
  report.pokerEarly=await serviceState('poker');
  assert.ok(report.pokerEarly.players.filter(p=>p.id!==report.pokerEarly.me).every(p=>p.cards.length===0),'real poker response does not disclose opponent cards');
  report.pokerHidden=await hiddenCards('.poker-panel .poker-seat:not(.me)');
  assert.ok(await evaluate(`([...document.querySelectorAll('.poker-seat:not(.me) .oa-card-front')].every(e=>!e.textContent.trim()))`),'opponent hidden card markup has no face ranks');
  await screenshot('poker-deal.png');
  const pokerStarted=Date.now(); let pokerActions=0;
  while(Date.now()-pokerStarted<150000) {
    poker=await serviceState('poker'); if(poker.phase==='showdown')break;
    const clicked=await evaluate(`(()=>{const b=[...document.querySelectorAll('.poker-actions button')].find(b=>/^(체크|콜)/.test(b.textContent)&&!b.disabled);if(b){b.click();return true;}return false;})()`);
    if(clicked)pokerActions++; await sleep(300);
  }
  assert.equal(poker.phase,'showdown','real poker completes'); assert.ok(pokerActions>0,'poker uses actual check/call controls');
  assert.ok(await evaluate(`document.querySelectorAll('.poker-panel [data-ring-seat]').length`)>=2,'holdem seats only the players at the table'); await sleep(1000); await screenshot('poker-showdown.png');
  report.poker={phase:poker.phase,hand:poker.hand,actions:pokerActions,board:poker.board,awards:poker.awards,buyIn:1000,walletBefore:pokerWalletBefore,walletAfterBuyIn:pokerBuyIn.wallet.balance,tableStack:poker.players.find(p=>p.id===poker.me)?.chips};
  console.log(`Poker real showdown verified after ${pokerActions} UI check/call actions.`);
  await viewport(1280,800);await sleep(300);await screenshot('poker-desktop-1280.png');report.pokerShortDesktop=await geometry('.poker-panel');assertFits(report.pokerShortDesktop);report.pokerShortTable=await tableGeometry('.poker-panel');
  await button('？ 도움말','.poker-panel'); await waitFor(`document.querySelector('#pokerHelp')`); report.pokerHelp=await geometry('#pokerHelp'); assertFits(report.pokerHelp); await screenshot('poker-help.png'); await button('×','#pokerHelp');
  await viewport(390,844); await sleep(400); report.pokerMobile=await geometry('.poker-panel'); assertFits(report.pokerMobile); await screenshot('poker-mobile.png');report.pokerMobileTable=await tableGeometry('.poker-panel');
  await button('‹ 게임 목록','.poker-panel'); await waitFor(`document.querySelectorAll('.cl-game-card').length===6`); await screenshot('hub-mobile.png'); report.hubMobile=await geometry('.casino-lounge');assertFits(report.hubMobile);
  const pokerReturned=await snapshot();
  assert.equal(pokerReturned.wallet.balance,pokerWalletBefore-1000+report.poker.tableStack,'leaving poker credits the final table stack to the same casino wallet');
  balance=pokerReturned.wallet.balance;report.poker.walletAfterLeave=balance;
  report.hubMobile.columns=await evaluate(`getComputedStyle(document.querySelector('.cl-six-games')).gridTemplateColumns.split(' ').length`);assert.equal(report.hubMobile.columns,2);
  }
  if(!pokerOnly){
  await viewport(1440,1000); await click('game-blackjack-table'); report.selections.push('blackjack-table'); await waitFor(`document.querySelector('.blackjack-panel')`);
  let blackjack=await serviceState('blackjack');if(blackjack){await button('방 나가기','.blackjack-panel');await waitFor(`document.querySelector('.blackjack-intro')`);}
  await screenshot('blackjack-table-lobby.png');
  await button('AI와 혼자 플레이','.blackjack-panel'); await waitFor(`document.querySelector('.cardroom-ring')`);
  if(await evaluate(`!![...document.querySelectorAll('.blackjack-actions button')].find(b=>b.textContent==='게임 시작'&&!b.disabled)`))await button('게임 시작','.blackjack-panel');
  await waitFor(`document.querySelector('#blackjack-bet')`);
  const beforeBet=await serviceState('blackjack'); assert.equal(beforeBet.chipBalance,balance,'table blackjack sees the wallet left by poker'); await button('베팅','.blackjack-panel'); await waitFor(`document.querySelector('.blackjack-actions').textContent.includes('스탠드')||document.querySelector('.blackjack-table-heading').textContent.includes('판 종료')`,45000);
  report.blackjackEarly=await serviceState('blackjack');report.blackjackHidden=await hiddenCards('.blackjack-panel');
  report.blackjackMotion=await cardMotion('.blackjack-panel');
  if(report.blackjackEarly.phase==='PLAYING')assert.equal(report.blackjackEarly.dealerCards.length,1,'dealer hole card absent from real response');
  await screenshot('blackjack-table-deal.png');
  if(await evaluate(`!![...document.querySelectorAll('.blackjack-actions button')].find(b=>b.textContent==='스탠드'&&!b.disabled)`))await button('스탠드','.blackjack-panel');
  await waitFor(`document.querySelector('.blackjack-table-heading').textContent.includes('판 종료')`,45000);blackjack=await serviceState('blackjack');assert.equal(blackjack.phase,'COMPLETE');
  assert.equal(await evaluate(`document.querySelectorAll('.blackjack-panel [data-ring-seat]').length`),blackjack.members.length);
  const me=blackjack.members.find(m=>m.playerId===blackjack.me);report.blackjack={phase:blackjack.phase,beforeBalance:beforeBet.chipBalance,afterBalance:blackjack.chipBalance,me,dealerCards:blackjack.dealerCards};
  console.log('Blackjack table real settlement verified.');
  assert.equal(Number(blackjack.chipBalance),Number(beforeBet.chipBalance)-Number(me.wager)+Number(me.payout),'real blackjack shared chip balance follows wager and payout');
  balance=blackjack.chipBalance;assert.equal((await snapshot()).wallet.balance,balance,'lounge reflects table blackjack settlement');await sleep(1000);await screenshot('blackjack-table-result.png');
  await viewport(1280,800);await sleep(300);await screenshot('blackjack-table-desktop-1280.png');report.blackjackShortTable=await tableGeometry('.blackjack-panel');
  await button('？ 도움말','.blackjack-panel'); await waitFor(`document.querySelector('#blackjackHelp')`);report.blackjackHelp=await geometry('#blackjackHelp');assertFits(report.blackjackHelp);await screenshot('blackjack-help.png');await button('×','#blackjackHelp');
  await viewport(390,844);await sleep(400);report.blackjackMobile=await geometry('.blackjack-panel');assertFits(report.blackjackMobile);await screenshot('blackjack-table-mobile.png');report.blackjackMobileTable=await tableGeometry('.blackjack-panel');
  await button('‹ 게임 목록','.blackjack-panel');await waitFor(`document.querySelectorAll('.cl-game-card').length===6`);assert.equal(await serviceState('blackjack'),null,'return to hub leaves blackjack room');
  }
  }
  report.after=await snapshot();assert.equal(report.after.wallet.balance,balance);
  if(!lobbyOnly)await verifySharedHud(balance);
  await send('Page.reload',{ignoreCache:true},sessionId);await waitFor(`document.querySelector('#view')`);
  report.afterReload=await snapshot();assert.equal(report.afterReload.wallet.balance,balance,'all six games keep the same wallet after reload');
  if(!lobbyOnly)assert.equal(new Set(report.selections).size,cardroomsOnly?(blackjackOnly||pokerOnly?1:2):6);
  assert.deepEqual(errors,[]);report.ok=true;
  console.log(JSON.stringify({ok:true,selections:report.selections,poker:report.poker?.phase,blackjack:report.blackjack?.phase,output}));
  }
} catch(error) {
  report.ok=false;report.error=error.stack;console.error(error.stack);await screenshot('failure.png').catch(()=>{});
} finally {
  report.javascriptErrors=errors;writeFileSync(join(output,reportFile),JSON.stringify(report,null,2));
  if(worldRegressionsOnly&&!report.ok){socket?.close();chrome.unref();console.log(`Failed regression Chrome preserved on ${port}.`);}else{if(socket?.readyState===WebSocket.OPEN){await send('Browser.close',{},null).catch(()=>{});socket.close();}chrome.kill();}if(!report.ok)process.exitCode=1;
}
