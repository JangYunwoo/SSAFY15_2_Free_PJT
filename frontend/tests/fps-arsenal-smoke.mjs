import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = resolve('../docs/evidence/fps-arsenal-20261103/arsenal');
await mkdir(output, { recursive: true });
const base = process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5279';
const browsers = [], pages = [];
const report = { passed: false, method: 'Real UI, keyboard, browser pointer lock and HTTP/SSE in two independent Chrome processes. Synthetic relative mouse/button events isolate host mouse movement. Read-only snapshots; no position, health, combat or clock injection.', checks: [], errors: [], captures: {} };
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log(`PASS ${name}`); };
const wait = (page, predicate, arg) => page.waitForFunction(predicate, arg, { timeout: 30000, polling: 15 });
async function open(entry, online = false) {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
  const page = await context.newPage(); pages.push(page);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
  await page.goto(`${base}/${entry}.html`);
  await wait(page, online ? () => !!window.fpsOnline : () => !!window.fpsPrototype);
  return page;
}
async function mouse(page, button, down) {
  await page.evaluate(({ button, down }) => (down ? document.querySelector('canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button, bubbles: true })), { button, down });
}
async function tap(page) { await mouse(page, 0, true); await mouse(page, 0, false); }
const state = page => page.evaluate(() => (window.fpsOnline || window.fpsPrototype).snapshot());
const own = page => page.evaluate(() => { const s = fpsOnline.snapshot(); return s.players.find(p => p.id === fpsOnline.playerId); });
async function capture(page, name) {
  report.captures[name] = await page.evaluate(() => { const app = window.fpsOnline || window.fpsPrototype; return { state: app.snapshot(), weapon: app.weapon(), view: app.view() }; });
  await page.screenshot({ path: resolve(output, `${name}.png`) });
}
async function look(page, yaw, pitch, gain) {
  const current = await page.evaluate(() => (window.fpsOnline || window.fpsPrototype).view());
  const delta = Math.atan2(Math.sin(yaw - current.yaw), Math.cos(yaw - current.yaw));
  await page.evaluate(({ dx, dy }) => document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: dx, movementY: dy })), { dx: -delta / gain, dy: (current.pitch - pitch) / gain });
}
async function aimPeer(page) {
  const s = await state(page), id = await page.evaluate(() => fpsOnline.playerId);
  const a = s.players.find(p => p.id === id).actor.player, b = s.players.find(p => p.id !== id).actor.player;
  const dx = b.x - a.x, dz = b.z - a.z, dy = b.y + b.eyeHeight * .6 - a.y - a.eyeHeight;
  await look(page, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), .00115);
}
async function equip(page, id) {
  await page.keyboard.press({ rifle: 'Digit1', smg: 'Digit2', pistol: 'Digit3' }[id]);
  await wait(page, id => (window.fpsOnline ? fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor : fpsPrototype.snapshot()).rifle.weaponId === id, id);
  await wait(page, id => (window.fpsOnline || fpsPrototype).weapon().weaponId === id, id);
  await page.waitForTimeout(260);
}
async function enter(page) {
  await wait(page, () => fpsOnline.mode === 'ready');
  await page.getByRole('button', { name: '대전 들어가기', exact: true }).click();
  await wait(page, () => fpsOnline.locked && fpsOnline.mode === 'playing');
}
try {
  const practice = await open('fps-prototype');
  await practice.locator('[data-weapon-choice=smg]').click();
  await practice.getByRole('button', { name: '사격장 들어가기', exact: true }).click();
  await wait(practice, () => fpsPrototype.locked && fpsPrototype.snapshot().rifle.weaponId === 'smg');
  check('practice menu selection reaches simulation and model', (await practice.evaluate(() => fpsPrototype.weapon())).weaponId === 'smg');
  await mouse(practice, 2, true);
  await wait(practice, () => fpsPrototype.weapon().ads === 1);
  for (const id of ['rifle', 'smg', 'pistol']) {
    await equip(practice, id);
    const before = await practice.evaluate(() => ({ view: fpsPrototype.view(), weapon: fpsPrototype.weapon() }));
    check(`${id} retains full ADS and centered sights after switching`, before.weapon.ads === 1 && before.weapon.sights.every(s => Math.abs(s[0]) < .001 && Math.abs(s[1]) < .001));
    await capture(practice, `${id}-ads`);
    await mouse(practice, 2, false); await wait(practice, () => fpsPrototype.weapon().ads === 0);
    await capture(practice, `${id}-hip`);
    const ammo = (await state(practice)).rifle.magazine;
    await tap(practice); await wait(practice, n => fpsPrototype.snapshot().rifle.magazine === n - 1, ammo);
    check(`${id} fires and HUD names equipped weapon`, (await practice.locator('[data-weapon-slot].is-active').getAttribute('data-weapon-slot')) === id);
    await practice.keyboard.press('KeyR');
    await wait(practice, () => fpsPrototype.snapshot().rifle.phase === 'reloading' && fpsPrototype.snapshot().rifle.reloadProgress > .3);
    await capture(practice, `${id}-reload`);
    await wait(practice, () => fpsPrototype.snapshot().rifle.phase === 'ready');
    check(`${id} reload conserves ammunition`, (await state(practice)).rifle.magazine === ammo && (await state(practice)).rifle.reserve === { rifle: 149, smg: 159, pistol: 71 }[id]);
    await mouse(practice, 2, true); await wait(practice, () => fpsPrototype.weapon().ads === 1);
  }
  await equip(practice, 'rifle');
  const p = (await state(practice)).player;
  await look(practice, 0, Math.atan2(1.1 - p.y - p.eyeHeight, 21), .00115);
  await tap(practice);
  await wait(practice, () => fpsPrototype.weapon().blood.droplets.length > 0);
  await capture(practice, 'practice-green-hit');
  check('practice accepted hit emits green droplets', (await practice.evaluate(() => fpsPrototype.weapon())).blood.droplets.length > 0);
  await practice.waitForTimeout(1500);
  check('green impact effects expire', (await practice.evaluate(() => fpsPrototype.weapon())).blood.droplets.length === 0);
  await browsers[0].close();

  const a = await open('fps-online', true), b = await open('fps-online', true);
  await a.locator('[name=name]').fill('무기 검사 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click();
  await wait(a, () => fpsOnline.mode === 'waiting');
  await b.locator('[name=name]').fill('무기 검사 B'); await b.locator('[name=code]').fill((await state(a)).roomCode);
  await b.getByRole('button', { name: '참가하기', exact: true }).click();
  await enter(a); await enter(b); await equip(b, 'smg');
  for (const [index, id] of ['smg', 'pistol', 'rifle'].entries()) {
    await equip(a, id); await mouse(a, 2, true); await aimPeer(a);
    const hp = (await own(b)).hp, ammo = (await own(a)).actor.rifle.magazine;
    await mouse(a, 0, true);
    if (id === 'pistol') await a.waitForTimeout(700);
    else await mouse(a, 0, false);
    await wait(b, hp => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).hp < hp, hp);
    await mouse(a, 0, false);
    check(`${id} authoritative damage reaches peer`, (await own(b)).hp === hp - { rifle: 25, smg: 18, pistol: 34 }[id]);
    if (id === 'pistol') check('holding pistol trigger fires exactly once', (await own(a)).actor.rifle.magazine === ammo - 1);
    await wait(b, () => document.getElementById('fps-ui').classList.contains('has-damage'));
    check(`${id} local victim edge splatter appears`, await b.locator('.fps-duel-damage i').count() === 8);
    if (id !== 'pistol') {
      await wait(a, () => fpsOnline.weapon().blood.droplets.length > 0);
      await capture(a, `${id}-online-green-hit`); await capture(b, `${id}-victim-green`);
    }
    const peerId = await b.evaluate(() => fpsOnline.playerId);
    await wait(b, ({ id, peerId }) => fpsOnline.weapon().remote.find(p => p.id !== peerId)?.weaponId === id, { id, peerId });
    check(`${id} remote model matches authoritative selection`, true);
    const life = (await own(b)).lifeId;
    while ((await own(b)).hp > 0) {
      await aimPeer(a); await tap(a); await a.waitForTimeout(id === 'pistol' ? 270 : 190);
    }
    await wait(a, n => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).kills === n, index + 1);
    check(`${id} produces a server death`, (await own(b)).hp === 0);
    await mouse(a, 2, false);
    if (index < 2) {
      await wait(b, life => { const p = fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId); return p.lifeId > life && p.hp === 100; }, life);
      check('respawn retains selected SMG and refills its magazine', (await own(b)).actor.rifle.weaponId === 'smg' && (await own(b)).actor.rifle.magazine === 32);
      if (!await b.evaluate(() => fpsOnline.locked)) await enter(b);
    }
  }
  await wait(a, () => fpsOnline.mode === 'result'); await wait(b, () => fpsOnline.mode === 'result');
  await a.getByRole('button', { name: '재경기 동의', exact: true }).click();
  await b.getByRole('button', { name: '재경기 동의', exact: true }).click();
  await wait(a, () => fpsOnline.snapshot().epoch === 2);
  check('rematch resets all inventories and selection', (await state(a)).players.every(p => p.hp === 100 && p.kills === 0 && p.actor.rifle.weaponId === 'rifle' && p.actor.inventory.smg.magazine === 32 && p.actor.inventory.pistol.magazine === 12));
  for (const page of [a, b]) check('online HTML contains no health bar or HP readout', await page.locator('.fps-duel-health,[data-health],[data-hp]').count() === 0);
  check('no browser runtime or shader errors', report.errors.length === 0);
  report.passed = true;
} catch (error) {
  report.failure = error.stack; process.exitCode = 1;
  for (const [i, page] of pages.entries()) if (!page.isClosed()) await page.screenshot({ path: resolve(output, `failure-${i}.png`) }).catch(() => {});
} finally {
  await writeFile(resolve(output, 'arsenal-check.json'), JSON.stringify(report, null, 2));
  for (const browser of browsers) await browser.close().catch(() => {});
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks, errors: report.errors, failure: report.failure }, null, 2));
}
