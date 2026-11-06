import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getWeapon } from '../src/game/fps/weapons.js';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.FPS_LEAVE_URL || 'http://127.0.0.1:5278';
const output = resolve(process.env.FPS_LEAVE_OUTPUT || '../docs/evidence/fps-leave-20261103/browser');
await mkdir(output, { recursive: true });
const browsers = [], pages = [];
const report = { passed: false, checks: [], errors: [], httpErrors: [], requests: [], failures: [], method: 'Two independent Chrome processes. Normal DOM, keyboard, pointer lock and mouse input with native host mousemove isolated. Leave responses delayed 120ms after real server processing to exercise teardown ordering. No game state, credentials or clock injection. All console errors and HTTP errors retained.' };
let phase = 'opening';
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log(`PASS ${name}`); };
const screen = (page, value) => page.waitForFunction(value => document.querySelector('#fps-ui').dataset.screen === value, value, { timeout: 30000 });
async function open(name) {
  const browser = await chromium.launch({ headless: true, args: ['--no-proxy-server'], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  browsers.push(browser);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  pages.push(page);
  page.on('console', message => { if (message.type() === 'error') report.errors.push({ name, phase, text: message.text(), location: message.location() }); });
  page.on('pageerror', error => report.errors.push({ name, phase, text: error.message }));
  page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ name, phase, status: response.status(), url: response.url() }); });
  page.on('request', request => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/fps-api/rooms')) return;
    report.requests.push({ name, phase, method: request.method(), path: url.pathname, time: Date.now() });
  });
  await page.addInitScript(() => addEventListener('mousemove', event => { if (event.isTrusted) event.stopImmediatePropagation(); }, true));
  await page.route('**/fps-api/rooms/*/leave', async route => {
    const response = await route.fetch();
    await new Promise(resolve => setTimeout(resolve, 120));
    await route.fulfill({ response });
  });
  await page.goto(base + '/fps-online.html', { waitUntil: 'domcontentloaded' });
  await page.locator('[data-action=create]:not(:disabled)').waitFor();
  await page.locator('[name=name]').fill(name);
  return page;
}
async function create(page) {
  await page.bringToFront();
  await page.getByRole('button', { name: '방 만들기', exact: true }).click();
  await screen(page, 'waiting');
  return (await page.locator('[data-room-code]').textContent()).trim();
}
async function join(page, code) {
  await page.bringToFront();
  await page.locator('[name=code]').fill(code);
  await page.getByRole('button', { name: '참가하기', exact: true }).click();
  await screen(page, 'ready');
}
async function enter(page) {
  await page.bringToFront();
  await page.getByRole('button', { name: '대전 들어가기', exact: true }).click();
  await page.waitForFunction(() => !!document.pointerLockElement);
  await screen(page, 'playing');
}
async function leave(page, label) {
  phase = label;
  await page.bringToFront();
  if (await page.evaluate(() => !!document.pointerLockElement)) { await page.keyboard.press('Escape'); await screen(page, 'pause'); }
  await page.getByRole('button', { name: '방 나가기', exact: true }).click();
  await screen(page, 'lobby');
  await page.locator('[data-action=create]:not(:disabled)').waitFor();
  check(`${label} returns to usable lobby`, await page.locator('.fps-error').textContent() === '');
  check(`${label} clears saved room`, await page.evaluate(() => sessionStorage.getItem('dongle-fps-duel-v1') === null));
  check(`${label} releases pointer lock`, await page.evaluate(() => !document.pointerLockElement));
}
async function shoot(page) {
  await page.locator('canvas').evaluate(canvas => {
    canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }));
  });
}
try {
  const a = await open('퇴장 검증 A'), b = await open('퇴장 검증 B');
  check('production exposes no development hooks', await a.evaluate(() => !window.fpsOnline && !window.fpsPrototype));
  phase = 'waiting-room';
  const waitingCode = await create(a);
  await leave(a, 'waiting leave');
  await a.reload();
  await a.locator('[data-action=create]:not(:disabled)').waitFor();
  check('reload does not resume a departed waiting room', await a.locator('#fps-ui').getAttribute('data-screen') === 'lobby');

  phase = 'first-match';
  const firstCode = await create(a);
  check('recreation receives a fresh room code', firstCode !== waitingCode);
  await join(b, firstCode);
  await screen(a, 'ready');
  await enter(a);
  await a.keyboard.down('KeyW'); await a.waitForTimeout(150); await a.keyboard.up('KeyW');
  await shoot(a);
  await a.waitForFunction(() => Number(document.querySelector('[data-ammo]').textContent) < 30);
  check('first match accepts movement and shot input', report.requests.some(request => request.path === `/fps-api/rooms/${firstCode}/inputs`));
  await leave(a, 'active host leave');
  await screen(b, 'result');
  check('remaining peer sees the normal result', (await b.locator('[data-result]').textContent()).includes('내가 이겼어요'));
  await leave(b, 'peer result leave');

  phase = 'rejoined-match';
  const secondCode = await create(b);
  await join(a, secondCode);
  await screen(b, 'ready');
  check('both browsers rejoin a new match with roles reversed', secondCode !== firstCode);
  await enter(b);
  await b.keyboard.press('Digit4');
  await b.waitForFunction(() => document.querySelector('[data-weapon-slot].is-active')?.dataset.weaponSlot === 'sniper' && !document.querySelector('#fps-ui').classList.contains('is-switching'));
  await b.locator('canvas').dispatchEvent('mousedown', { button: 2, bubbles: true });
  await b.waitForTimeout(500);
  for (let kill = 1; kill <= 3; kill++) {
    await shoot(b);
    await b.waitForFunction(kill => Number(document.querySelector('[data-my-score]').textContent) === kill, kill);
    if (kill < 3) {
      await screen(a, 'dead');
      check(`rejoined match death ${kill} is visible`, true);
      await a.screenshot({ path: resolve(output, `rejoined-death-${kill}.png`) });
      await screen(a, 'ready');
      check(`rejoined match respawn ${kill} completes`, true);
      const rifle = getWeapon('sniper');
      await b.evaluate(dy => document.dispatchEvent(new MouseEvent('mousemove', { movementY: dy, bubbles: true })), .004 * rifle.cameraRecoil / rifle.aimSensitivity);
      await b.waitForTimeout(1100);
    }
  }
  await screen(a, 'result'); await screen(b, 'result');
  check('rejoined match completes at three kills', (await b.locator('[data-result]').textContent()).includes('내가 이겼어요'));
  await a.bringToFront(); await a.getByRole('button', { name: '재경기 동의', exact: true }).click();
  await a.waitForFunction(() => document.querySelector('[data-action=rematch]').disabled);
  check('one rematch vote retains result screen', await a.locator('#fps-ui').getAttribute('data-screen') === 'result');
  await b.bringToFront(); await b.getByRole('button', { name: '재경기 동의', exact: true }).click();
  await screen(a, 'ready'); await screen(b, 'ready');
  check('both votes restart the match and reset scores', await b.locator('[data-my-score]').textContent() === '0' && await a.locator('[data-peer-score]').textContent() === '0');
  await enter(b);
  await shoot(b);
  await b.waitForFunction(() => Number(document.querySelector('[data-ammo]').textContent) < 30);
  check('rematch accepts new gameplay input', true);
  await leave(b, 'active rejoined leave');
  await screen(a, 'result');
  await leave(a, 'final result leave');
  phase = 'post-leave-observation';
  await a.waitForTimeout(750);
  for (const [index, page] of pages.entries()) {
    await page.screenshot({ path: resolve(output, `final-lobby-${index}.png`) });
    await page.reload();
    await page.locator('[data-action=create]:not(:disabled)').waitFor();
    check(`browser ${index + 1} stays in lobby after reload`, await page.locator('#fps-ui').getAttribute('data-screen') === 'lobby');
  }
  const departed = new Set();
  let inputAfterLeave = false;
  for (const request of report.requests) {
    const match = request.path.match(/\/rooms\/([^/]+)\/(inputs|leave|events)$/);
    if (!match) continue;
    const key = request.name + ':' + match[1];
    if (match[2] === 'leave') departed.add(key);
    else if (departed.has(key)) inputAfterLeave = true;
  }
  check('departed sessions issue no later input or stream requests', !inputAfterLeave);
  check('no HTTP errors in either browser', report.httpErrors.length === 0);
  check('no console or unhandled errors in either browser', report.errors.length === 0);
  report.passed = true;
} catch (error) {
  report.failures.push({ phase, error: error.stack }); process.exitCode = 1;
  for (const [index, page] of pages.entries()) await page.screenshot({ path: resolve(output, `failure-${index}.png`) }).catch(() => {});
} finally {
  await writeFile(resolve(output, 'leave-check.json'), JSON.stringify(report, null, 2));
  for (const browser of browsers) await browser.close().catch(() => {});
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks, errors: report.errors, httpErrors: report.httpErrors, failures: report.failures }, null, 2));
}
