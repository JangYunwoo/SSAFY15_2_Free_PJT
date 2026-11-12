import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9475', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'casino-reveal-'))}`, '--no-first-run', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket, session, id = 0;
const pending = new Map();
try {
  let endpoint;
  for (let i = 0; i < 80; i++) { try { endpoint = await (await fetch('http://127.0.0.1:9475/json/version')).json(); break; } catch { await pause(150); } }
  assert.ok(endpoint, 'Chrome starts');
  socket = new WebSocket(endpoint.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = ({ data }) => { const message = JSON.parse(data); if (message.id && pending.has(message.id)) { const call = pending.get(message.id); pending.delete(message.id); clearTimeout(call.timer); message.error ? call.reject(new Error(JSON.stringify(message.error))) : call.resolve(message.result); } };
  const send = (method, params = {}, target = session) => new Promise((resolve, reject) => { const key = ++id, timer = setTimeout(() => { pending.delete(key); reject(new Error(`CDP timeout: ${method}`)); }, 20000); pending.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method, params, ...(target ? { sessionId: target } : {}) })); });
  const evaluate = async expression => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails)); return result.result.value; };
  const waitFor = async (expression, label) => { for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await pause(100); } throw new Error(`Timed out: ${label}`); };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  session = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:5189/tests/fixtures/casino-panels-live.html?panel=lounge' });
  await waitFor('!!window.casinoFixture', 'fixture');
  await evaluate(`localStorage.setItem('casino-lounge-settings', JSON.stringify({sound:false,fast:false,reduced:false}))`);
  for (const mode of ['normal', 'skip']) for (const game of ['sicbo', 'roulette', 'baccarat', 'blackjack']) {
    await send('Page.navigate', { url: 'http://127.0.0.1:5189/tests/fixtures/casino-panels-live.html?panel=lounge' });
    await waitFor(`document.querySelector('[data-testid="game-${game}"]')?.getAttribute('aria-disabled')==='false'`, `${game} ready`);
    await evaluate(`document.querySelector('[data-testid="game-${game}"]').click()`);
    await waitFor('!!document.querySelector(".cl-bet:not(:disabled)")', `${game} betting`);
    await evaluate(`document.querySelector('.cl-bet:not(:disabled)').click()`);
    await waitFor(`document.querySelector('[data-testid="bet-start"]')?.disabled===false`, `${game} wager`);
    await evaluate(`document.querySelector('[data-testid="bet-start"]').click()`);
    await waitFor(`document.querySelector('.cl-wallet strong')?.textContent==='—'`, `${game} hides balance`);
    assert.equal(await evaluate(`document.querySelector('.cl-wallet').disabled`), true);
    assert.equal(await evaluate(`document.querySelector('.cl-wallet').getAttribute('aria-label').includes('9,999')`), false);
    if (mode === 'skip') {
      if (game === 'sicbo' || game === 'roulette') await evaluate(`document.querySelector('.cl-presentation-heading button').click()`);
      else await evaluate(`document.querySelector('.cl-header-game-controls button:last-child').click()`);
    }
    await waitFor(`document.querySelector('.cl-wallet strong')?.textContent==='9,999'`, `${game} reveals balance`);
    assert.equal(await evaluate(`document.querySelector('.cl-wallet').disabled`), false);
  }
  console.log('Four game reveals hide wallet and exchange until skip or completion.');
} finally { socket?.close(); chrome.kill(); }
