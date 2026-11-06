import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';
const selectionKey = index => index < 9 ? `Digit${index + 1}` : index === 9 ? 'Digit0' : 'KeyE';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = resolve(process.env.FPS_PRODUCTION_OUTPUT || '../docs/evidence/fps-expansion-20261103/production');
const base = process.env.FPS_PRODUCTION_URL || 'http://127.0.0.1:5278';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-proxy-server'], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const onlinePages = [];
const report = { passed: false, checks: [], errors: [], method: 'Production bundle and normal DOM controls only. No development hooks. Keyboard, pointer lock and synthetic mouse-button input; host native mouse movement isolated.' };
const check = (name, pass) => { assert.ok(pass, name); report.checks.push(name); };
const wait = predicate => page.waitForFunction(predicate, null, { timeout: 30000 });
page.on('pageerror', e => report.errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
await page.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
try {
  await page.goto(base + '/fps-prototype.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('[data-action=play]:not(:disabled)').waitFor();
  await page.bringToFront();
  await page.getByRole('button', { name: '사격장 들어가기', exact: true }).click();
  await wait(() => !!document.pointerLockElement);
  check('production enters pointer-locked play', await page.locator('#fps-ui').getAttribute('data-screen') === 'playing');
  for (const [index, id] of WEAPON_IDS.entries()) {
    const profile = WEAPONS[id], capacity = profile.magazineSize;
    await page.keyboard.press(selectionKey(index));
    await page.waitForFunction(id => document.querySelector('[data-weapon-slot].is-active')?.dataset.weaponSlot === id && !document.querySelector('#fps-ui').classList.contains('is-switching'), id);
    await page.waitForTimeout((profile.shotInterval + .1) * 1000);
    check(`${id} production HUD shows its resource`, profile.ammoMode === 'none' ? (await page.locator('[data-ammo]').textContent()).includes('∞') : Number(await page.locator('[data-ammo]').textContent()) === capacity);
    await page.locator('canvas').evaluate(c => { c.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true })); window.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true })); });
    if (profile.ammoMode === 'none') {
      await page.waitForTimeout(120);
      await page.screenshot({ path: resolve(output, `${id}-attack.png`) });
      await page.keyboard.press('KeyR');
      check(`${id} has no reload`, !await page.locator('#fps-ui').evaluate(n => n.classList.contains('is-reloading')));
      await page.waitForTimeout((profile.attackSeconds ?? profile.shotInterval) * 1000);
      continue;
    }
    await page.waitForFunction(n => Number(document.querySelector('[data-ammo]').textContent) === n - 1, capacity);
    await page.keyboard.press('KeyR');
    await wait(() => document.querySelector('#fps-ui').classList.contains('is-reloading'));
    await page.waitForTimeout(500);
    await page.screenshot({ path: resolve(output, `${id}-reload.png`) });
    await wait(() => !document.querySelector('#fps-ui').classList.contains('is-reloading'));
    check(`${id} production reload completes`, Number(await page.locator('[data-ammo]').textContent()) === capacity);
    await page.screenshot({ path: resolve(output, `${id}-hip.png`) });
    if (profile.aimMode === 'scope') {
      await page.locator('canvas').dispatchEvent('mousedown', { button: 2, bubbles: true });
      await wait(() => document.querySelector('#fps-ui').classList.contains('is-scoped'));
      await page.waitForTimeout(500);
      await page.screenshot({ path: resolve(output, `${id}-scope.png`) });
      await page.evaluate(() => dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true })));
      await wait(() => !document.querySelector('#fps-ui').classList.contains('is-scoped'));
      check(`${id} production scope enters and exits`, true);
    }
  }
  check('production has no development hooks', await page.evaluate(() => !window.fpsPrototype && !window.fpsOnline));
  for (const [width, height] of [[1280,720],[2560,1080],[390,844],[844,390]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(100);
    const fits = await page.locator('.fps-hud').evaluate(root => {
      const boxes = ['.fps-bottom-left','.fps-weapon'].map(s => root.querySelector(s).getBoundingClientRect());
      return boxes.every(r => r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight) && boxes[0].right <= boxes[1].left && document.documentElement.scrollWidth <= innerWidth;
    });
    check(`production HUD fits ${width}x${height}`, fits);
    await page.screenshot({ path: resolve(output, `hud-${width}x${height}.png`) });
  }
  await page.keyboard.press('Escape');
  check('weapon choices retain 44 pixel click targets', await page.locator('[data-weapon-choice]').evaluateAll(nodes => nodes.every(n => n.getBoundingClientRect().height >= 44)));
  check('production has no health panel', await page.locator('[data-hp],[data-health],.fps-duel-health').count() === 0);
  for (let i = 0; i < 2; i++) {
    const online = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    onlinePages.push(online);
    online.on('pageerror', e => report.errors.push(e.message));
    online.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
    await online.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
    await online.goto(base + '/fps-online.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await online.locator('[data-action=create]:not(:disabled)').waitFor();
  }
  const [a,b] = onlinePages;
  await a.locator('[name=name]').fill('배포 검증 A');
  await a.getByRole('button', { name: '방 만들기', exact: true }).click();
  await a.waitForFunction(() => document.getElementById('fps-ui').dataset.screen === 'waiting');
  const room = (await a.locator('[data-room-code]').textContent()).trim();
  await b.locator('[name=name]').fill('배포 검증 B'); await b.locator('[name=code]').fill(room);
  await b.getByRole('button', { name: '참가하기', exact: true }).click();
  await a.waitForFunction(() => document.getElementById('fps-ui').dataset.screen === 'ready');
  await a.bringToFront(); await a.getByRole('button', { name: '대전 들어가기', exact: true }).click();
  await a.waitForFunction(() => !!document.pointerLockElement);
  for (const [index,id] of WEAPON_IDS.entries()) {
    await a.keyboard.press(selectionKey(index));
    await a.waitForFunction(id => document.querySelector('[data-weapon-slot].is-active')?.dataset.weaponSlot === id && !document.querySelector('#fps-ui').classList.contains('is-switching'), id);
    check(`${id} production authority accepts selection`, true);
  }
  await a.keyboard.press('Digit4');
  await a.waitForFunction(() => document.querySelector('[data-weapon-slot].is-active')?.dataset.weaponSlot === 'sniper');
  await a.waitForTimeout(1300);
  await a.locator('canvas').dispatchEvent('mousedown', { button: 2, bubbles: true });
  await a.waitForTimeout(500);
  await a.locator('canvas').evaluate(c => { c.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true })); dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true })); });
  await a.waitForFunction(() => document.querySelector('[data-my-score]').textContent === '1');
  check('production online sniper yields one kill', true);
  await b.bringToFront();
  await b.waitForFunction(() => document.getElementById('fps-ui').dataset.screen === 'dead');
  check('production peer enters death screen', true);
  await b.screenshot({ path: resolve(output, 'online-death.png') });
  await b.waitForFunction(() => document.getElementById('fps-ui').dataset.screen === 'ready');
  check('production peer respawns', true);
  await a.bringToFront(); await a.keyboard.press('Escape');
  await a.waitForFunction(() => document.getElementById('fps-ui').dataset.screen === 'pause');
  await a.getByRole('button', { name: '방 나가기', exact: true }).click();
  await b.bringToFront();
  await b.getByRole('button', { name: '방 나가기', exact: true }).click();
  check('production clients leave their temporary room', true);
  check('production has no page or shader errors', report.errors.length === 0);
  report.passed = true;
} catch (e) { report.failure = e.stack; process.exitCode = 1; await page.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {}); for (const [i,p] of onlinePages.entries()) await p.screenshot({ path: resolve(output, `online-failure-${i}.png`) }).catch(() => {}); }
finally { await writeFile(resolve(output, 'production-check.json'), JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
