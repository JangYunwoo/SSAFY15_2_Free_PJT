import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
};
const base = option('url', 'http://127.0.0.1:5174/casino-roulette-playtest.html');
const output = resolve(option('output', '../docs/evidence/casino-interior/roulette-runtime'));
const gameOnly = args.includes('--game-only');
const reportFile = 'browser-report.json';
const port = Number(option('port', '9362'));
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
const report = { capturedAt: new Date().toISOString(), base, viewport: [1600, 1000], designs: [], responsive: [], limitation: 'Real CasinoInterior, session controller and React betting component. Explicit in-memory test chip transport. Live authentication and wallet HTTP are not exercised.' };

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
    if (errors.length) throw new Error(errors.join('\n'));
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${expression}`);
}

async function viewport(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
}

async function screenshot(name) {
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(output, name), Buffer.from(data, 'base64'));
}


try {
  await connect();
  const target = await send('Target.createTarget', { url: 'about:blank' }, null);
  const attached = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }, null);
  sessionId = attached.sessionId;
  await send('Runtime.enable'); await send('Page.enable');
  const startedAt = Date.now();
  await send('Page.navigate', { url: `${base}?startedAt=${startedAt}` });
  await waitFor('window.wheelFixture?.room.rouletteSnapshot && document.querySelector("#playtest-sit")', 90000);
  await viewport(1440, 1000);
  const floor = await evaluate(`(() => { const f=wheelFixture; return { chairs:f.room.spots.filter(s=>s.kind==='roulette-seat').length, wheel:!!f.room.rouletteWheel, errors:f.room.assetErrors.length }; })()`);
  assert.deepEqual(floor, { chairs: 9, wheel: true, errors: 0 }); report.floor = floor;
  await evaluate('wheelFixture.resetClock();document.querySelector("#playtest-seat").value="9";document.querySelector("#playtest-sit").click()');
  await waitFor('document.querySelector("#playtest-error").textContent.includes("다른 주민")');
  assert.equal(await evaluate('wheelFixture.room.rouletteSeat==null'),true); report.occupiedSeatRejected=true;
  await evaluate('wheelFixture.warpSeat(1);document.querySelector("#view").focus()'); await sleep(150);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyE', key: 'e' }); await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyE', key: 'e' });
  await waitFor('document.querySelector(".floor-roulette-panel") && wheelFixture.room.rouletteSeat?.id===1');
  await evaluate('document.fonts.ready');
  const fonts=await evaluate(`({loaded:document.fonts.check('16px Jua','크림슨 룰렛'),families:['.floor-roulette-panel','.floor-roulette-brand','.floor-roulette-countdown strong','.floor-roulette-bet','.floor-wheel text'].map(selector=>({selector,family:getComputedStyle(document.querySelector(selector)).fontFamily}))})`);
  assert.equal(fonts.loaded,true); assert.ok(fonts.families.every(item=>item.family.includes('Jua'))); report.fonts=fonts;
  await screenshot('personal-panel-1440.png');
  const focused = await evaluate('document.activeElement?.id'); assert.equal(focused, 'floor-roulette-amount');
  await evaluate('document.querySelector("#floor-roulette-amount").select()');
  await send('Input.insertText',{text:'4995'});
  assert.equal(await evaluate('Array.from(document.querySelectorAll(".floor-roulette-chip-row button")).every(button=>button.disabled)'),true);
  report.balanceLimitDisablesAdditions=true;
  await evaluate('document.querySelector("#floor-roulette-amount").select()');
  await send('Input.insertText',{text:'100'});
  assert.ok(await evaluate('document.querySelector(".floor-roulette-outcome").textContent.includes("15초마다")'));
  assert.equal(await evaluate('document.querySelector(".floor-roulette-time-track").getAttribute("aria-valuemax")'),'15');
  assert.equal(await evaluate('document.querySelector("#floor-roulette-amount").value'),'100');
  await evaluate('document.querySelector(".floor-roulette-chip-row button:nth-child(1)").click()');
  assert.equal(await evaluate('document.querySelector("#floor-roulette-amount").value'),'110');
  await evaluate('document.querySelector(".floor-roulette-chip-row button:nth-child(2)").click()');
  assert.equal(await evaluate('document.querySelector("#floor-roulette-amount").value'),'210');
  assert.equal(await evaluate('!!document.querySelector(".floor-roulette-chip-row [aria-pressed]")'),false);
  report.chipAdditions=[100,110,210];
  await evaluate('document.querySelector(".floor-roulette-bet").click()');
  await waitFor('document.querySelector(".floor-roulette-bet").textContent==="베팅 완료"');
  const wager = await evaluate('wheelFixture.calls.find(c=>c.kind==="bet")');
  assert.equal(wager.amount, 210); assert.match(wager.key, /roulette-wheel-bet-test-1/); report.wager = wager;
  const before = await evaluate('wheelFixture.room.player.position.toArray()');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' }); await sleep(200); await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
  const after = await evaluate('wheelFixture.room.player.position.toArray()'); assert.ok(Math.abs(after[0]-before[0])<1e-6 && Math.abs(after[2]-before[2])<1e-6); report.movementBlocked = true;
  await viewport(390, 844); await screenshot('personal-panel-390.png');
  const responsive = await evaluate(`(() => {const p=document.querySelector('.floor-roulette-panel').getBoundingClientRect();return {left:p.left,right:p.right,width:innerWidth,scrollable:document.querySelector('.floor-roulette-panel').scrollHeight>document.querySelector('.floor-roulette-panel').clientHeight};})()`);
  assert.ok(responsive.left>=0 && responsive.right<=responsive.width); report.responsive = responsive;
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Escape', key: 'Escape' }); await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Escape', key: 'Escape' });
  await waitFor('!document.querySelector(".floor-roulette-panel") && !wheelFixture.room.rouletteSeat');
  const lifecycle = await evaluate('({lastSeat:wheelFixture.calls.filter(c=>c.kind==="seat").at(-1),leaveCount:wheelFixture.calls.filter(c=>c.kind==="leave").length})');
  assert.equal(lifecycle.lastSeat.seatNo, null); assert.equal(lifecycle.leaveCount, 0); report.lifecycle = lifecycle;
  assert.equal(await evaluate('document.activeElement.id'),'view'); report.focusRestored = true;
  const standingBefore = await evaluate('wheelFixture.room.player.position.toArray()');
  await send('Input.dispatchKeyEvent',{type:'keyDown',code:'KeyW',key:'w'}); await sleep(200); await send('Input.dispatchKeyEvent',{type:'keyUp',code:'KeyW',key:'w'});
  const standingAfter = await evaluate('wheelFixture.room.player.position.toArray()');
  assert.ok(Math.hypot(standingAfter[0]-standingBefore[0],standingAfter[2]-standingBefore[2])>.05); report.movementResumed = true;
  await viewport(1440, 1000);
  let spinStartedAt = Date.now()-1400, resultAt = spinStartedAt+5200;
  const spin = {phase:'SPINNING',roundNo:6,roundId:'shared-spin',bettingClosesAt:new Date(spinStartedAt).toISOString(),spinStartedAt:new Date(spinStartedAt).toISOString(),resultAt:new Date(resultAt).toISOString(),nextRoundAt:new Date(resultAt+800).toISOString(),segment:15,multiplier:10,recentResults:[5,4,3,2,1].map(roundNo=>({roundNo,multiplier:5,segment:7})),members:[],occupantCount:2,wager:null,payout:null};
  await evaluate(`wheelFixture.force(${JSON.stringify(spin)})`);
  const firstSession = sessionId;
  const secondTarget = await send('Target.createTarget', { url: 'about:blank' }, null);
  sessionId = (await send('Target.attachToTarget', { targetId: secondTarget.targetId, flatten: true }, null)).sessionId;
  await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `${base}?startedAt=${startedAt}` });
  await waitFor('window.wheelFixture?.room.rouletteSnapshot',90000);
  spinStartedAt=Date.now()-1400;resultAt=spinStartedAt+5200;
  Object.assign(spin,{spinStartedAt:new Date(spinStartedAt).toISOString(),resultAt:new Date(resultAt).toISOString(),nextRoundAt:new Date(resultAt+800).toISOString()});
  spin.lastSettlement={roundNo:1,wager:100,payout:500,multiplier:5,segment:7};
  await evaluate(`wheelFixture.force(${JSON.stringify(spin)}); wheelFixture.engine.sitRoulette(2)`);
  await waitFor('document.querySelector(".floor-roulette-panel")');
  await waitFor('document.querySelector(".floor-roulette-settlement").textContent.includes("순이익 +400칩")'); report.netProfitVisible = true;
  const recent=await evaluate(`Array.from(document.querySelectorAll('.floor-roulette-history li small')).map(el=>({text:el.textContent,size:getComputedStyle(el).fontSize}))`);
  assert.equal(recent.length,5);assert.ok(recent.every(item=>/^Round \d+$/.test(item.text)&&item.size==='12px'));report.recentLabels=recent;
  await viewport(390,844);await screenshot('round-labels-390.png');
  assert.equal(await evaluate('Array.from(document.querySelectorAll(".floor-roulette-history li small")).every(el=>el.scrollWidth<=el.clientWidth)'),true);report.mobileRoundLabelsFit=true;
  await viewport(1440,1000);
  const sampleTime = Date.now();
  const secondAngle = await evaluate(`wheelFixture.angleAt(${sampleTime})`);
  sessionId = firstSession;
  await send('Page.bringToFront');
  await evaluate(`wheelFixture.force(${JSON.stringify(spin)})`);
  const firstAngle = await evaluate(`wheelFixture.angleAt(${sampleTime})`);
  assert.ok(Math.abs(firstAngle-secondAngle)<1e-9); report.sharedAngle = {sampleTime,firstAngle,secondAngle};
  await sleep(Math.max(0,resultAt-Date.now())+100);
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const world = await evaluate(`({world:wheelFixture.room.rouletteWheel.rotation.z,expected:-wheelFixture.angleAt(Date.now())})`);
  assert.ok(Math.abs(world.world-world.expected)<1e-6); report.worldAngle = world;
  await screenshot('shared-world-wheel.png');
  assert.deepEqual(errors,[]); report.errors = errors; report.ok = true;
  console.log(JSON.stringify({ok:true,output,report}));
} catch(error) {
  report.ok=false;report.error=error.stack;report.errors=[...errors];console.error(error.stack);process.exitCode=1;
} finally {
  writeFileSync(join(output,reportFile),JSON.stringify(report,null,2));
  if(socket?.readyState===WebSocket.OPEN){await send('Browser.close',{},null).catch(()=>{});socket.close();}
  chrome.kill();
}
