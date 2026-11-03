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
const base = option('url', 'http://127.0.0.1:5183/');
const output = resolve(option('output', '../docs/evidence/casino-panels'));
const gameOnly = args.includes('--game-only');
const loungeRegression = args.includes('--lounge-regression');
const reportFile = 'production-panels-report.json';
const port = Number(option('port', '9416'));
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
const report = { capturedAt: new Date().toISOString(), base, viewport: [1600, 1100], designs: [], limitation: 'Real production components with fixture-only API responses. Lounge settlement uses explicit fixture API responses. No backend requests.' };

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



const panels = [
  { id: 'lounge', root: '.casino-lounge', header: '.cl-top' },
  { id: 'floor', root: '.floor-roulette-panel', header: '.floor-roulette-header' },
  { id: 'slot', root: '.slot-panel', header: '.slot-header' },
  { id: 'blackjack', root: '.blackjack-panel', header: '.blackjack-header', help: '.blackjack-help-toggle', drawer: '.blackjack-help-drawer' },
  { id: 'poker', root: '.poker-panel', header: '.poker-header', help: '.poker-help-toggle', drawer: '.poker-help-drawer' },
  { id: 'roulette', root: '.roulette-panel', header: '.roulette-header' },
  { id: 'exchange', root: '#shopPanel', header: '#shopPanel > .shop-head' },
  { id: 'tutorial', root: '.casino-tutorial', header: '.casino-tutorial-speaker' },
];
async function click(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await sleep(150);
}
async function measure(selector) {
  return evaluate(`(() => { const el=document.querySelector(${JSON.stringify(selector)}), s=getComputedStyle(el), r=el.getBoundingClientRect(); return { background:s.backgroundColor, image:s.backgroundImage, font:s.fontFamily, clip:s.clipPath, overflow:s.overflowY, scrollHeight:el.scrollHeight, clientHeight:el.clientHeight, rect:{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}, viewport:[innerWidth,innerHeight] }; })()`);
}
function fits(item, label) {
  assert.ok(item.rect.x >= -1 && item.rect.right <= item.viewport[0] + 1 && item.rect.y >= -1 && item.rect.bottom <= item.viewport[1] + 1, `${label} fits viewport ${JSON.stringify(item.rect)}`);
}
async function open(panel) {
  await send('Page.navigate', { url: new URL(`tests/fixtures/casino-panels-live.html?panel=${panel.id}`, base).href });
  await waitFor(`document.querySelector(${JSON.stringify(panel.root)}) && window.casinoFixture`);
  await evaluate('document.fonts.ready');
  await sleep(400);
}
async function capturePopup(name, selector) {
  const item = await measure(selector);
  fits(item, name);
  assert.ok(item.font.includes('Jua'), `${name} keeps Jua`);
  if (item.scrollHeight > item.clientHeight + 2) assert.ok(['auto','scroll'].includes(item.overflow), `${name} scrolls`);
  await screenshot(`${name}.png`);
  return item;
}
try {
  await connect();
  const target = await send('Target.createTarget', { url: 'about:blank' }, null);
  sessionId = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }, null)).sessionId;
  await send('Runtime.enable'); await send('Page.enable');
  report.panels = [];
  for (const panel of loungeRegression ? [] : panels) {
    await viewport(1440, 1000);
    await open(panel);
    if (panel.id === 'lounge') {
      await evaluate('localStorage.setItem("casino-lounge-settings", JSON.stringify({sound:false,fast:true,reduced:true}))');
      await waitFor('document.querySelector("[data-testid=lounge-wallet]").textContent.includes("10,000")');
    }
    if (['poker','blackjack'].includes(panel.id)) await waitFor(`!document.querySelector(${JSON.stringify(panel.root + ' .primary')}).disabled`);
    if (panel.id === 'exchange') await waitFor('document.querySelectorAll(".casino-exchange-row").length===2');
    const desktop = await measure(panel.root), header = await measure(panel.header);
    assert.equal(desktop.background, panel.id === 'lounge' ? 'rgb(24, 28, 26)' : 'rgb(32, 35, 34)', `${panel.id} charcoal body`);
    assert.ok(header.background === 'rgb(56, 27, 36)' || header.image.includes('56, 27, 36'), `${panel.id} burgundy header ${JSON.stringify(header)}`);
    assert.ok(desktop.font.includes('Jua'), `${panel.id} Jua font`);
    const button = await evaluate(`(() => { const b=[...document.querySelectorAll(${JSON.stringify(panel.root + ' button:not(:disabled)')})].find(b=>!b.classList.contains('casino-tutorial-text')); const s=getComputedStyle(b); return {clip:s.clipPath,font:s.fontFamily}; })()`);
    assert.ok(button.clip.startsWith('polygon('), `${panel.id} enamel button`);
    await screenshot(`${panel.id}-desktop.png`);
    await viewport(390, 844);
    const mobile = await measure(panel.root);
    fits(mobile, `${panel.id} mobile`);
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false, `${panel.id} no horizontal page overflow`);
    await screenshot(`${panel.id}-mobile.png`);
    const entry = { id: panel.id, desktop, header, button, mobile };
    if (panel.id === 'roulette') {
      entry.close = await evaluate(`(() => { const b=document.querySelector('.roulette-close'); return {font:getComputedStyle(b).fontSize,before:getComputedStyle(b,'::before').transform,after:getComputedStyle(b,'::after').content}; })()`);
      assert.ok(parseFloat(entry.close.font) > 0, 'roulette close displays its text');
      assert.equal(entry.close.before, 'none', 'roulette close inner border is not rotated');
      assert.equal(entry.close.after, 'none', 'roulette close old pseudo cross is removed');
    }
    if (panel.help) {
      await click(panel.help);
      entry.help = await capturePopup(`${panel.id}-help-mobile`, panel.drawer);
      await evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      await waitFor(`!document.querySelector(${JSON.stringify(panel.drawer)})`);
      assert.equal(await evaluate(`document.activeElement.matches(${JSON.stringify(panel.help)})`), true, `${panel.id} help returns focus`);
    }
    if (panel.id === 'lounge') {
      await click('[aria-label="사운드 및 모션 설정"]');
      entry.settings = await capturePopup('lounge-settings-mobile', '.cl-dialog');
      await click('.cl-dialog [aria-label="닫기"]');
      await click('[data-testid=game-roulette]');
      await click('.cl-header-game-controls button');
      entry.rules = await capturePopup('lounge-rules-mobile', '.cl-dialog');
      await click('.cl-dialog [aria-label="닫기"]');
      await click('[data-testid=bet-red]');
      await click('[data-testid=bet-start]');
      await waitFor('document.querySelector("[data-testid=round-result]")');
      entry.result = await measure('.cl-result');
      assert.ok(entry.result.font.includes('Jua'));
      await evaluate('document.querySelector("[data-testid=round-result]").scrollIntoView({block:"center"})');
      await screenshot('lounge-result-mobile.png');
      await viewport(1440, 1000);
      await evaluate('document.querySelector("[data-testid=round-result]").scrollIntoView({block:"center"})');
      await screenshot('lounge-result-desktop.png');
    }
    entry.requests = await evaluate('window.casinoFixture');
    assert.equal(entry.requests.blocked.length, 0, `${panel.id} no unexpected API calls`);
    report.panels.push(entry);
  }
  for (const scenario of ['connectionError', 'lowBalance', 'retry', 'chips']) {
    await send('Page.navigate', { url: new URL(`tests/fixtures/casino-panels-live.html?panel=lounge&${scenario}`, base).href });
    await waitFor('window.casinoFixture && document.querySelector(".cl-top")');
    if (scenario === 'connectionError') {
      await waitFor('document.querySelector(".cl-empty")');
      assert.equal(await evaluate('document.querySelector(".cl-empty").textContent.includes("연습")'), false);
    } else {
      await waitFor('document.querySelector("[data-testid=game-roulette]").getAttribute("aria-disabled") === "false"');
      await click('[aria-label="사운드 및 모션 설정"]');
      assert.equal(await evaluate('document.querySelector(".cl-dialog").textContent.includes("연습")'), false);
      await click('.cl-dialog [aria-label="닫기"]');
      await click('[data-testid=game-roulette]');
      if (scenario === 'lowBalance') {
        assert.ok(await evaluate('document.querySelector(".cl-insufficient").textContent.includes("최소 10칩")'));
        assert.equal(await evaluate('document.querySelector(".cl-insufficient").textContent.includes("연습")'), false);
      } else if (scenario === 'chips') {
        assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".cl-chip span"), e => e.textContent)'), ['10', '50', '100', '1,000']);
        for (const value of [10, 50, 100, 1000]) {
          await click(`[data-testid=chip-${value}]`);
          await click('[data-testid=bet-red]');
          assert.equal(await evaluate('document.querySelector(".cl-draft strong").textContent'), value.toLocaleString('ko-KR'));
          await click('[data-testid=bet-clear]');
        }
        await screenshot('lounge-chip-values.png');
        await click('[data-testid=chip-10]');
        await click('[data-testid=bet-red]');
        await click('[data-testid=chip-50]');
        await click('[data-testid=bet-red]');
        await click('[data-testid=bet-start]');
        await waitFor('document.querySelector("[data-testid=round-result]")');
        assert.ok(await evaluate('document.querySelector("[data-testid=lounge-wallet]").textContent.includes("9,940")'));
      } else {
        await click('[data-testid=bet-red]'); await click('[data-testid=bet-start]');
        await waitFor('document.querySelector(".cl-error button")');
        await click('.cl-error button');
        await waitFor('document.querySelector("[data-testid=round-result]")');
        const commands = await evaluate('window.casinoFixture.commands');
        assert.equal(commands.length, 2); assert.equal(commands[0].key, commands[1].key);
        assert.equal(commands[0].player, 'fixture-player');
        assert.ok(await evaluate('document.querySelector("[data-testid=lounge-wallet]").textContent.includes("9,900")'));
      }
    }
    assert.deepEqual(await evaluate('window.casinoFixture.blocked'), []);
  }
  await viewport(390, 844);
  await open({ id: 'market', root: '.market-tutorial' });
  report.market = { root: await measure('.market-tutorial'), speaker: await measure('.casino-tutorial-speaker'), button: await measure('.casino-tutorial-bottom button') };
  assert.notEqual(report.market.root.background, 'rgb(32, 35, 34)', 'ordinary market keeps its original panel');
  assert.equal(report.market.speaker.background, 'rgb(46, 113, 130)', 'ordinary market keeps its teal speaker');
  assert.equal(report.market.button.clip, 'none', 'ordinary market keeps rounded controls');
  await screenshot('market-negative-mobile.png');
  assert.deepEqual(errors, [], 'no browser errors');
  report.ok = true;
  console.log(JSON.stringify({ ok: true, output, panels: report.panels.length, negativeControl: 'market tutorial' }));
} catch (error) {
  report.ok = false; report.error = error.stack; console.error(error.stack);
} finally {
  report.javascriptErrors = errors;
  writeFileSync(join(output, reportFile), JSON.stringify(report, null, 2));
  if (socket?.readyState === WebSocket.OPEN) { await send('Browser.close', {}, null).catch(() => {}); socket.close(); }
  chrome.kill();
  if (!report.ok) process.exitCode = 1;
}
