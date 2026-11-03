import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

// @covers frontend/src/main.jsx
// @covers frontend/src/App.jsx
// @covers frontend/src/components/TitleScreen.jsx
// @covers frontend/src/components/AuthScreen.jsx
// @covers frontend/src/lib/ga.js
// @covers frontend/src/lib/passwordResetLink.js
test('reset entry removes the bearer token before analytics and engine startup, then submits it from memory', async (t) => {
  const chrome = process.env.CHROME_PATH || (process.platform === 'win32' && 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  if (!chrome || !existsSync(chrome)) return t.skip('Set CHROME_PATH to run the browser check');
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const bundle = await build({
    entryPoints: [join(root, 'src/main.jsx')], bundle: true, write: false, format: 'iife',
    jsx: 'automatic', loader: { '.css': 'empty' },
    define: { 'import.meta': '{"env":{"VITE_GA_MEASUREMENT_ID":"G-RESET-TEST"}}' },
    plugins: [{ name: 'isolate-auth-entry', setup(b) {
      b.onResolve({ filter: /./ }, (args) => {
        if (args.importer.endsWith('App.jsx') && args.path.includes('/components/') && !args.path.endsWith('/TitleScreen.jsx')) {
          return { path: args.path, namespace: 'empty-component' };
        }
        if (/\/(Portrait|Credits)\.jsx$/.test(args.path)) return { path: args.path, namespace: 'empty-component' };
        if (args.path.endsWith('/engine.js')) return { path: 'engine', namespace: 'auth-test' };
        if (args.path.endsWith('/sfx.js')) return { path: 'sfx', namespace: 'auth-test' };
        if (args.path.endsWith('/racing/dev.ts')) return { path: 'racing', namespace: 'auth-test' };
      });
      b.onLoad({ filter: /./, namespace: 'empty-component' }, () => ({ contents: 'export default function Empty() { return null; }' }));
      b.onLoad({ filter: /./, namespace: 'auth-test' }, ({ path }) => ({ resolveDir: root, contents: path === 'engine' ? `
        import { ui } from './src/game/ui.js';
        export async function createEngine() {
          window.entryProbe.engineUrl = location.href;
          window.entryProbe.returnToTitle = async () => {
            ui.set({ mode: 'world' });
            await new Promise(resolve => setTimeout(resolve, 50));
            ui.set({ mode: 'title' });
            await new Promise(resolve => setTimeout(resolve, 50));
          };
          await new Promise(resolve => setTimeout(resolve, 50));
          ui.set({ mode: 'title' });
          return { saved() { return null; }, dispose() {} };
        }
      ` : path === 'sfx' ? 'export const sfx = new Proxy({}, { get: () => () => {} });' : 'export function startDevRacing() {}' }));
    } }],
  });
  const dir = mkdtempSync(join(tmpdir(), 'password-reset-entry-'));
  let browser;
  try {
    const fixture = join(dir, 'fixture.html');
    writeFileSync(fixture, `<!doctype html><div id="root"></div><script>
      window.entryProbe = { requests: [], storageWrites: [] };
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        entryProbe.storageWrites.push([key, value]);
        return originalSetItem.call(this, key, value);
      };
      document.head.appendChild = (element) => {
        if (element.src?.includes('googletagmanager')) entryProbe.gaUrl = location.href;
        return element;
      };
      window.fetch = async (url, options = {}) => {
        entryProbe.requests.push({ url, body: options.body });
        if (url.endsWith('/auth/csrf')) return new Response(JSON.stringify({ headerName: 'X-CSRF-TOKEN', token: 'csrf-test' }));
        if (url.endsWith('/password-reset/confirm')) return new Response(null, { status: 204 });
        return new Response(JSON.stringify({ enabled: false }));
      };
      window.addEventListener('error', event => { document.body.dataset.error = event.message; });
    </script><script>${bundle.outputFiles[0].text}</script><script>
      const wait = () => new Promise(resolve => setTimeout(resolve, 50));
      (async () => { try {
        for (let n = 0; n < 40 && !document.querySelector('#authScreen input'); n++) await wait();
        entryProbe.title = document.querySelector('#authScreen h1')?.textContent;
        for (const input of document.querySelectorAll('input[type=password]')) {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'newpassword123');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await wait();
        }
        document.querySelector('form')?.requestSubmit();
        await wait();
        await entryProbe.returnToTitle();
        entryProbe.returnedToMenu = !!document.querySelector('#titleScreen');
        entryProbe.url = location.href;
        entryProbe.storage = [...Object.entries(localStorage), ...Object.entries(sessionStorage)];
        document.body.dataset.result = JSON.stringify(entryProbe);
      } catch (error) { document.body.dataset.error = error.message; } })();
    </script>`);
    browser = await chromium.launch({ executablePath: chrome, headless: true, timeout: 20_000 });
    for (const suffix of ['?campaign=mail&resetToken=legacy-secret#help', '?campaign=mail#resetToken=fragment-secret']) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(pathToFileURL(fixture).href + suffix, { waitUntil: 'domcontentloaded', timeout: 20_000 });
      await page.waitForFunction(() => document.body.dataset.result, null, { timeout: 10_000 });
      const result = await page.evaluate(() => JSON.parse(document.body.dataset.result));
      assert.deepEqual(errors, []);
      assert.equal(result.title, '새 비밀번호');
      assert.equal(result.returnedToMenu, true);
      for (const observed of [result.gaUrl, result.engineUrl, result.url]) {
        assert.ok(observed, 'analytics and engine both ran');
        assert.doesNotMatch(observed, /resetToken|secret/);
        assert.match(observed, /campaign=mail/);
      }
      if (suffix.includes('legacy')) assert.match(result.url, /#help$/);
      const request = result.requests.find(({ url }) => url.endsWith('/password-reset/confirm'));
      assert.deepEqual(JSON.parse(request?.body || '{}'), {
        token: suffix.includes('legacy') ? 'legacy-secret' : 'fragment-secret', password: 'newpassword123',
      });
      assert.doesNotMatch(JSON.stringify([result.storageWrites, result.storage]), /resetToken|secret/);
      await page.close();
    }
  } finally {
    await browser?.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
