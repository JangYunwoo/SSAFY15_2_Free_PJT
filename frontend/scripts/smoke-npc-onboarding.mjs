import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const url = option('url', 'http://localhost:5173/');
const shots = resolve(option('shots', 'smoke-shots/npc-onboarding'));
const chromePath = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const port = 9256;
const profile = mkdtempSync(join(tmpdir(), 'npc-onboarding-'));
const chrome = spawn(chromePath, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--window-size=1440,900', ...(args.includes('--headless') ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
let socket;
let sequence = 0;
const pending = new Map();
const failures = [];

async function connect() {
  for (let i = 0; i < 100; i += 1) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = pages.find((item) => item.type === 'page');
      if (page) { socket = new WebSocket(page.webSocketDebuggerUrl); await new Promise((resolveOpen, reject) => { socket.onopen = resolveOpen; socket.onerror = reject; }); break; }
    } catch { /* Chrome is still starting. */ }
    await sleep(200);
  }
  if (!socket) throw new Error('Chrome DevTools connection failed');
  socket.onmessage = (message) => {
    const data = JSON.parse(message.data);
    if (data.id && pending.has(data.id)) { const task = pending.get(data.id); pending.delete(data.id); data.error ? task.reject(new Error(data.error.message)) : task.resolve(data.result); }
    if (data.method === 'Runtime.exceptionThrown') failures.push(data.params.exceptionDetails?.text || 'runtime exception');
    if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') failures.push(data.params.args.map((item) => item.value || item.description || '').join(' '));
  };
}
const send = (method, params = {}) => new Promise((resolveSend, reject) => { const id = ++sequence; pending.set(id, { resolve: resolveSend, reject }); socket.send(JSON.stringify({ id, method, params })); });
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(expression, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await evaluate(`(()=>{try{return !!(${expression})}catch{return false}})()`)) return; await sleep(150); }
  throw new Error(`Timed out: ${expression}`);
}
async function capture(name) {
  mkdirSync(shots, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const path = join(shots, `${name}.png`);
  writeFileSync(path, Buffer.from(data, 'base64'));
  return path;
}
async function mutation(path) {
  return evaluate(`(async()=>{const {call}=await import('/src/api/v1.js');return call('POST','${path}');})()`);
}

try {
  await connect(); await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url }); await waitFor('window.__game?.api', 90000);
  const loginId = `ob${randomUUID().replaceAll('-', '').slice(0, 14)}`;
  await evaluate(`(async()=>{const {call}=await import('/src/api/v1.js');await call('POST','/auth/signup',{loginId:'${loginId}',password:'onboarding-pass-1234',nickname:'온보딩테스트'});await call('POST','/auth/login',{loginId:'${loginId}',password:'onboarding-pass-1234'});})()`);
  await send('Page.reload'); await waitFor('window.__game?.api', 90000);
  const initial = await evaluate(`fetch('/api/v1/me/onboarding',{credentials:'include'}).then(r=>r.json())`);
  if (initial.status !== 'NOT_STARTED' || initial.currentStep !== 'MEET_KIMSSAFY') throw new Error(`unexpected initial snapshot: ${JSON.stringify(initial)}`);
  await evaluate('__game.api.tutorialQuit()');
  await waitFor(`document.querySelector('.onboarding-card')?.textContent.includes('김싸피')`);
  const firstShot = await capture('01-not-started');
  const active = await mutation('/me/onboarding/start');
  if (active.status !== 'ACTIVE' || active.currentStep !== 'CREATE_VEHICLE') throw new Error(`unexpected active snapshot: ${JSON.stringify(active)}`);
  await evaluate(`(async()=>{const m=await import('/src/game/npcOnboarding.js');await m.npcOnboarding.refresh();})()`);
  await waitFor(`document.querySelector('.onboarding-card')?.textContent.includes('차고')`);
  const activeShot = await capture('02-create-vehicle');
  const skipped = await mutation('/me/onboarding/skip');
  if (skipped.status !== 'SKIPPED') throw new Error('skip failed');
  const restarted = await mutation('/me/onboarding/restart');
  if (restarted.status !== 'ACTIVE' || restarted.currentStep !== 'CREATE_VEHICLE') throw new Error('restart failed');
  console.log(JSON.stringify({ pass: true, assertions: 8, screenshots: [firstShot, activeShot], consoleErrors: failures }));
  if (failures.length) process.exitCode = 1;
} catch (error) {
  console.error(JSON.stringify({ pass: false, error: String(error?.message || error), consoleErrors: failures }));
  process.exitCode = 1;
} finally {
  socket?.close();
  chrome.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Chrome can retain its profile briefly on Windows. */ }
}
