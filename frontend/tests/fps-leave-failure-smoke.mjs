import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = resolve(process.env.FPS_LEAVE_FAILURE_OUTPUT || '../docs/evidence/fps-leave-20261103/failure-ui');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-proxy-server'], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const report = { passed: false, checks: [], console: [], httpErrors: [], requestsFailed: [], method: 'Production DOM only. One leave transport failure deliberately injected with route.abort. Expected browser network error retained. Fresh room creation and successful leave use the real server.' };
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); };
const screen = value => page.waitForFunction(value => document.querySelector('#fps-ui').dataset.screen === value, value);
page.on('console', message => { if (message.type() === 'error') report.console.push({ text: message.text(), location: message.location() }); });
page.on('pageerror', error => report.console.push({ text: error.message, unhandled: true }));
page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ status: response.status(), url: response.url() }); });
page.on('requestfailed', request => report.requestsFailed.push({ url: request.url(), failure: request.failure() }));
try {
  await page.goto((process.env.FPS_LEAVE_URL || 'http://127.0.0.1:5278') + '/fps-online.html');
  await page.locator('[data-action=create]:not(:disabled)').waitFor();
  await page.getByRole('button', { name: '방 만들기', exact: true }).click();
  await screen('waiting');
  await page.route('**/fps-api/rooms/*/leave', route => route.abort('failed'));
  await page.getByRole('button', { name: '방 나가기', exact: true }).click();
  await screen('lobby');
  await page.locator('[data-action=create]:not(:disabled)').waitFor();
  check('failed leave retains its message in lobby', (await page.locator('.fps-error').textContent()).includes('방 나가기를 완료하지 못했어요'));
  check('failed leave clears local saved session', await page.evaluate(() => sessionStorage.getItem('dongle-fps-duel-v1') === null));
  await page.locator('.fps-error').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(output, 'failed-leave-lobby.png') });
  await page.unroute('**/fps-api/rooms/*/leave');
  await page.getByRole('button', { name: '방 만들기', exact: true }).click();
  await screen('waiting');
  check('fresh create remains usable after failed leave', await page.locator('.fps-error').textContent() === '');
  await page.getByRole('button', { name: '방 나가기', exact: true }).click();
  await screen('lobby');
  check('successful leave clears the failure message', await page.locator('.fps-error').textContent() === '');
  check('only the injected leave transport fails', report.requestsFailed.filter(request => request.failure?.errorText !== 'net::ERR_ABORTED').every(request => request.url.endsWith('/leave') && request.failure?.errorText === 'net::ERR_FAILED') && report.requestsFailed.some(request => request.url.endsWith('/leave') && request.failure?.errorText === 'net::ERR_FAILED'));
  check('no HTTP errors or unhandled exceptions', report.httpErrors.length === 0 && !report.console.some(entry => entry.unhandled));
  await page.screenshot({ path: resolve(output, 'recovered-lobby.png') });
  report.passed = true;
} catch (error) { report.failure = error.stack; process.exitCode = 1; }
finally {
  await writeFile(resolve(output, 'failure-ui-check.json'), JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify(report, null, 2));
}
