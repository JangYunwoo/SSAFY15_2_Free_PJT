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
const base = option('url', 'http://127.0.0.1:5182/casino-slot-ui.html');
const output = resolve(option('output', '../docs/evidence/casino-slot-flow'));
const gameOnly = args.includes('--game-only');
const reportFile = 'browser-report.json';
const port = Number(option('port', '9396'));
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
const report = { capturedAt: new Date().toISOString(), base, viewport: [1600, 1000], designs: [], responsive: [], limitation: 'Actual SlotMachineView and slot session controller with explicit deterministic test chips. Production server draw and wallets are verified separately.' };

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



try{
 await connect();const target=await send('Target.createTarget',{url:'about:blank'},null);sessionId=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},null)).sessionId;
 await send('Runtime.enable');await send('Page.enable');await send('Page.bringToFront');await viewport(1440,1050);await send('Page.navigate',{url:base});
 await waitFor('window.__slotPreview?.state.phase==="READY"',60000);await evaluate('document.fonts.ready');
 report.candidates=[];
 for(const variant of ['A','B','C']){
  await evaluate(`document.querySelector('[data-candidate="${variant}"]').click()`);await waitFor(`window.__slotPreview?.variant==='${variant}'&&__slotPreview.state.phase==='READY'`);
  await screenshot(`slot-${variant}-ready.png`);
  const started=Date.now();await evaluate('document.querySelector(".slot-spin").click();document.querySelector(".slot-spin").click()');await waitFor('__slotPreview.state.phase==="RESULT"');
  const result=await evaluate('({phase:__slotPreview.state.phase,balance:__slotPreview.state.chipBalance,result:__slotPreview.state.result,text:document.querySelector(".slot-result").textContent,font:getComputedStyle(document.querySelector(".slot-digit")).fontFamily})');
  assert.equal(result.balance,5099);assert.equal(result.result.payout,100);assert.ok(result.text.includes('순이익 +99칩'));assert.ok(result.font.includes('Jua'));
  report.candidates.push({variant,elapsedMs:Date.now()-started,...result});await screenshot(`slot-${variant}-777.png`);
  await evaluate('document.querySelector(".slot-spin").click()');await waitFor('__slotPreview.state.phase==="RESULT"&&__slotPreview.state.result.payout===0');assert.equal(await evaluate('__slotPreview.state.chipBalance'),5098);
 }
 await evaluate('document.querySelector("[data-candidate=A]").click()');await waitFor('__slotPreview.variant==="A"&&__slotPreview.state.phase==="READY"');await viewport(390,844);await screenshot('slot-A-mobile.png');
 const mobile=await evaluate(`(()=>{const p=document.querySelector('.slot-panel').getBoundingClientRect();return{left:p.left,right:p.right,width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth};})()`);assert.equal(mobile.overflow,false);report.mobile=mobile;
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await waitFor('document.querySelector(".slot-footer input").checked');
 const began=Date.now();await evaluate('document.querySelector(".slot-spin").click()');await waitFor('__slotPreview.state.phase==="RESULT"');report.reducedMotionMs=Date.now()-began;assert.ok(report.reducedMotionMs<1000);await screenshot('slot-A-reduced.png');
 assert.deepEqual(errors,[]);report.errors=errors;report.ok=true;console.log(JSON.stringify({ok:true,output,candidates:report.candidates.map(c=>({variant:c.variant,elapsedMs:c.elapsedMs})),mobile,reducedMotionMs:report.reducedMotionMs}));
}catch(error){report.ok=false;report.error=error.stack;report.errors=errors;console.error(error.stack);process.exitCode=1;}finally{writeFileSync(join(output,reportFile),JSON.stringify(report,null,2));if(socket?.readyState===WebSocket.OPEN){await send('Browser.close',{},null).catch(()=>{});socket.close();}chrome.kill();}
