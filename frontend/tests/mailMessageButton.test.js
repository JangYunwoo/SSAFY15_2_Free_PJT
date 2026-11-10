import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

test('friend acceptance mail displays the message action on two intended lines', async (t) => {
  const chrome = process.env.CHROME_PATH || (process.platform === 'win32' && 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  if (!chrome || !existsSync(chrome)) return t.skip('Set CHROME_PATH to run the browser check');
  const script = `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { MailApp } from './src/components/PhoneMail.jsx';
    import { mailApi } from './src/api/mailApi.js';
    import { ui } from './src/game/ui.js';
    import { i18n } from './src/i18n.js';
    i18n.set('ko'); // 한국어 버튼 글자를 본다 (브라우저 언어와 상관없이)
    ui.set({ account: { id: 1 } });
    mailApi.list = async () => ({ items: [{ id: 1, kind: 'FRIEND_ACCEPTED', title: '친구가 됐어요', body: '친구 신청을 받았어요', at: '2026-10-30T00:00:00Z', read: true, data: { playerId: 42, nickname: '친구' } }], unread: 0, more: false });
    let destination;
    createRoot(document.getElementById('root')).render(React.createElement(MailApp, { engine: { openDm(value) { destination = value; } } }));
    const wait = () => new Promise(resolve => setTimeout(resolve, 100));
    (async () => { try {
      await wait(); document.querySelector('.mail-row').click(); await wait();
      const button = document.querySelector('.mail-reader .green');
      const first = button.querySelector('span');
      const lines = first.textContent === '💬 메시지' && getComputedStyle(first).whiteSpace === 'nowrap' && first.nextElementSibling?.tagName === 'BR' && button.lastChild.textContent === '보내기';
      button.click(); await wait();
      document.body.dataset.result = JSON.stringify({ lines, destination, closed: !document.querySelector('dialog') });
    } catch (error) { document.body.dataset.error = error.message; } })();
  `;
  const dir = mkdtempSync(join(tmpdir(), 'mail-message-'));
  try {
    const bundle = await build({ stdin: { contents: script, resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'jsx' }, bundle: true, write: false, format: 'iife', target: 'chrome100', jsx: 'automatic', define: { 'import.meta.env': '{}' } });
    const fixture = join(dir, 'fixture.html');
    writeFileSync(fixture, `<!doctype html><div id="root"></div><script>${bundle.outputFiles[0].text}</script>`);
    const { stdout, stderr } = await promisify(execFile)(chrome, ['--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${dir}`, '--virtual-time-budget=5000', '--dump-dom', pathToFileURL(fixture).href], { maxBuffer: 3 * 1024 * 1024 });
    const result = stdout.match(/data-result="([^"]+)"/)?.[1];
    assert.ok(result, `stdout: ${stdout}\nstderr: ${stderr}`);
    assert.deepEqual(JSON.parse(result.replaceAll('&quot;', '"')), { lines: true, destination: { playerId: 42, nickname: '친구' }, closed: true });
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
