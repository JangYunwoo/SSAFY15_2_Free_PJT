import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
// @covers frontend/src/components/AuthScreen.jsx

test('password recovery shows the issued password and asks the player to change it before playing', { timeout: 60_000 }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const bundle = await build({
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
    define: { 'process.env.NODE_ENV': '"test"', 'import.meta.env': '{}' },
    plugins: [{ name: 'silent-audio', setup(builder) {
      builder.onLoad({ filter: /[/\\]game[/\\]sfx\.js$/ }, () => ({ contents: 'export const sfx = { click() {}, miss() {}, gold() {} };' }));
    } }],
    stdin: { loader: 'jsx', resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
      import React, { useState } from 'react';
      import { createRoot } from 'react-dom/client';
      import AuthScreen from './src/components/AuthScreen.jsx';
      function Harness() {
        const [mode, setMode] = useState('find');
        return <AuthScreen mode={mode} onMode={setMode} onBack={() => {}} onDone={() => {}} />;
      }
      createRoot(document.getElementById('root')).render(<Harness />);
    ` },
  });
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  try {
    const page = await browser.newPage();
    let attempts = 0;
    await page.route('**/*', async (route) => {
      if (!route.request().url().endsWith('/api/v1/auth/password-reset')) {
        return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' });
      }
      assert.deepEqual(route.request().postDataJSON(), { nickname: '주민', email: 'me@example.com' });
      attempts += 1;
      return route.fulfill({ status: attempts === 1 ? 400 : 200, contentType: 'application/json', body: JSON.stringify(attempts === 1
        ? { code: 'INVALID_REQUEST', message: '닉네임과 이메일이 일치하지 않아요.' }
        : { temporaryPassword: 'A7mP2kR9xB4q' }) });
    });
    await page.goto('http://127.0.0.1/password-reset-test');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByLabel('닉네임', { exact: true }).fill(' 주민 ');
    await page.getByLabel('이메일', { exact: true }).fill('me@example.com');
    await page.getByRole('button', { name: '비밀번호 초기화', exact: true }).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByRole('alert').textContent(), '닉네임과 이메일이 일치하지 않아요.');
    assert.equal(await page.getByRole('status').count(), 0);
    await page.getByRole('button', { name: '비밀번호 초기화', exact: true }).click();
    await page.getByRole('status').waitFor();
    assert.match(await page.getByRole('status').textContent(), /임시 비밀번호는 A7mP2kR9xB4q 입니다/);
    assert.match(await page.getByRole('status').textContent(), /비밀번호를 변경하고 플레이해 주세요/);
    assert.equal(await page.getByLabel('비밀번호', { exact: true }).inputValue(), '');
    assert.equal(attempts, 2);
  } finally {
    await browser.close();
  }
});
