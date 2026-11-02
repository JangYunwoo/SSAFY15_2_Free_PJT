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
const output = resolve(option('output', '../docs/evidence/casino-panels'));
const gameOnly = args.includes('--game-only');
const reportFile = 'browser-report.json';
const port = Number(option('port', '9415'));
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
const report = { capturedAt: new Date().toISOString(), base, viewport: [1600, 1100], designs: [], limitation: 'Isolated panel and popup candidates; no wallet connection.' };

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



try {
 await connect();const target=await send('Target.createTarget',{url:'about:blank'},null);sessionId=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},null)).sessionId;
 await send('Runtime.enable');await send('Page.enable');await viewport(1600,1100);
 for(const design of ['a','b','c']){
  await send('Page.navigate',{url:new URL('design-studies/casino-panels/index.html?design='+design,base).href});await waitFor('document.querySelector("main")?.children.length>0');await sleep(600);await evaluate('document.fonts.ready');await screenshot('candidate-'+design+'.png');
  const font=await evaluate('({body:getComputedStyle(document.body).fontFamily,loaded:[...document.fonts].some(f=>f.family.includes("Jua")&&f.status==="loaded"),overflow:document.documentElement.scrollWidth>innerWidth})');
  assert.ok(font.loaded,'Jua loaded');assert.equal(font.overflow,false);report.designs.push({design,font});
  for(const kind of ['result','rules','settings','exit']){
   await evaluate(`document.querySelector('[data-modal="${kind}"]').focus();document.querySelector('[data-modal="${kind}"]').click()`);
   await waitFor('document.querySelector("dialog[open]")');
   assert.equal(await evaluate('document.querySelector("dialog[open]").contains(document.activeElement)'),true,'modal focus');
   if(kind==='settings') {const before=await evaluate('document.querySelector("dialog[open] [data-setting]").checked');await evaluate('document.querySelector("dialog[open] [data-setting]").click()');assert.equal(await evaluate('document.querySelector("dialog[open] [data-setting]").checked'),!before);}
   if(kind==='result')await screenshot('popup-'+design+'.png');
   await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await waitFor('!document.querySelector("dialog[open]")');
   assert.equal(await evaluate(`document.activeElement.dataset.modal`),kind,'focus restored');
  }

 }
 await send('Page.navigate',{url:new URL('design-studies/casino-panels/index.html?compare=1',base).href});await waitFor('document.querySelector("main")?.children.length>0');await sleep(600);await viewport(1600,1550);await screenshot('comparison.png');
 await viewport(390,844);await send('Page.navigate',{url:new URL('design-studies/casino-panels/index.html?design=a',base).href});await waitFor('document.querySelector("main")?.children.length>0');await sleep(600);await screenshot('mobile-a.png');
 await evaluate(`document.querySelector('[data-modal="settings"]').click()`);await waitFor('document.querySelector("dialog[open]")');await screenshot('mobile-popup.png');
 report.modalFits=await evaluate('(()=>{const r=document.querySelector("dialog[open]").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()');assert.equal(report.modalFits,true);
 report.overflow=await evaluate('document.documentElement.scrollWidth>innerWidth');assert.equal(report.overflow,false);assert.deepEqual(errors,[]);report.ok=true;console.log(JSON.stringify({ok:true,output}));
}catch(error){report.ok=false;report.error=error.stack;console.error(error.stack);}finally{report.javascriptErrors=errors;writeFileSync(join(output,reportFile),JSON.stringify(report,null,2));if(socket?.readyState===WebSocket.OPEN){await send('Browser.close',{},null).catch(()=>{});socket.close();}chrome.kill();if(!report.ok)process.exitCode=1;}
