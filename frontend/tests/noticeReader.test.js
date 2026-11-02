import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

test('notice reader shows full content and preserves read behavior', async (t) => {
  const chrome = process.env.CHROME_PATH || (process.platform === 'win32' && 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  if (!chrome || !existsSync(chrome)) return t.skip('Set CHROME_PATH to run the browser check');
  const script = `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { NoticesApp } from './src/components/PhoneNotices.jsx';
    import { noticeApi } from './src/api/noticeApi.js';
    const calls = [];
    const body = '전체 내용 '.repeat(80);
    noticeApi.list = async () => ({ items: [
      { id: 1, kind: 'NEW_ITEM', title: '새 물건', body, at: '2026-10-30T00:00:00Z', read: false },
      { id: 2, kind: 'LOTTO', title: '손님 공지', body: '손님 내용', at: '2026-10-30T00:00:00Z' }
    ], unread: 1, more: false });
    noticeApi.read = async id => calls.push(id);
    createRoot(document.getElementById('root')).render(React.createElement(NoticesApp, { engine: { refreshSocial() {} } }));
    const wait = () => new Promise(resolve => setTimeout(resolve, 100));
    (async () => { try {
      await wait();
      document.querySelector('.notice-row').click(); await wait();
      const dialog = document.querySelector('dialog');
      const full = dialog.open && dialog.querySelector('h2').textContent === '새 물건' && dialog.querySelector('.mail-reader-body').textContent === body;
      const read = document.querySelector('.notice-row').classList.contains('read') && calls.join(',') === '1';
      dialog.querySelector('button').click(); await wait();
      const closed = !document.querySelector('dialog');
      document.querySelectorAll('.notice-row')[1].click(); await wait();
      const guest = document.querySelector('dialog').open && calls.join(',') === '1';
      document.querySelector('dialog').dispatchEvent(new Event('cancel', { cancelable: true })); await wait();
      document.querySelector('.notice-row').click(); await wait();
      const reread = calls.join(',') === '1' && document.querySelector('dialog').open;
      document.body.dataset.result = JSON.stringify({ full, read, closed, guest, reread });
    } catch (error) { document.body.dataset.error = error.message; } })();
  `;
  const profile = mkdtempSync(join(tmpdir(), 'notice-reader-'));
  try {
    const bundle = await build({ stdin: { contents: script, resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'jsx' }, bundle: true, write: false, format: 'iife', target: 'chrome100', jsx: 'automatic', define: { 'import.meta.env': '{}' } });
    const fixture = join(profile, 'fixture.html');
    writeFileSync(fixture, `<!doctype html><div id="root"></div><script>${bundle.outputFiles[0].text}</script>`);
    const { stdout, stderr } = await promisify(execFile)(chrome, ['--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', pathToFileURL(fixture).href], { maxBuffer: 3 * 1024 * 1024 });
    const result = stdout.match(/data-result="([^"]+)"/)?.[1];
    assert.ok(result, `stdout: ${stdout}\nstderr: ${stderr}`);
    assert.deepEqual(JSON.parse(result.replaceAll('&quot;', '"')), { full: true, read: true, closed: true, guest: true, reread: true });
  } finally { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
