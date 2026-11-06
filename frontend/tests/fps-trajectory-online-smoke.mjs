import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.PLAYWRIGHT_MODULE || 'C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
const { chromium } = await import(isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const base = process.env.FPS_TRAJECTORY_URL || 'http://127.0.0.1:5286';
const output = resolve(process.env.FPS_TRAJECTORY_OUTPUT || '../docs/evidence/fps-trajectory-20261104/browser');
await mkdir(output, { recursive: true });
const report = { passed: false, method: 'Two independent Chrome processes, real HTTP and SSE, DOM room controls and keyboard/mouse input. Trusted host mousemove is isolated; explicit relative MouseEvents control aim. DEV hooks are read only.', checks: [], errors: [], samples: {} };
const browsers = [], pages = [];
const check = (name, condition) => { assert.ok(condition, name); report.checks.push(name); console.log('PASS', name); };
const wait = (page, fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout, polling: 15 });
const state = page => page.evaluate(() => fpsOnline.snapshot());
const own = page => page.evaluate(() => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor);
const button = (page, down) => page.evaluate(down => (down ? document.querySelector('#fps-canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button: 0, buttons: down ? 1 : 0, bubbles: true })), down);
const capture = (page, name) => page.screenshot({ path: resolve(output, `${name}.png`) });
async function open() {
 const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--no-proxy-server'] }); browsers.push(browser);
 const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' });
 await context.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
 const page = await context.newPage(); pages.push(page);
 page.on('pageerror', e => report.errors.push(e.message));
 page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
 page.on('response', r => { if (r.status() >= 400) report.errors.push(`HTTP ${r.status()} ${r.url()}`); });
 await page.goto(`${base}/fps-online.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
 await wait(page, () => !!window.fpsOnline, null, 60000);
 return page;
}
async function look(page, yaw, pitch = 0) {
 const current = await page.evaluate(() => fpsOnline.view());
 const delta = Math.atan2(Math.sin(yaw - current.yaw), Math.cos(yaw - current.yaw));
 await page.evaluate(({ dx, dy }) => document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: dx, movementY: dy })), { dx: -delta / .002, dy: (current.pitch - pitch) / .002 });
 await wait(page, ({ yaw, pitch }) => { const v = fpsOnline.view(); return Math.abs(Math.atan2(Math.sin(v.yaw-yaw), Math.cos(v.yaw-yaw))) < .004 && Math.abs(v.pitch-pitch) < .004; }, { yaw, pitch });
}
async function select(page, id) {
 await page.bringToFront();
 if (await page.evaluate(() => fpsOnline.mode === 'playing')) await page.keyboard.press('Escape');
 await wait(page, () => fpsOnline.mode === 'pause');
 await page.locator(`[data-weapon-choice="${id}"]`).click();
 await page.getByRole('button', { name: '계속 대전하기', exact: true }).click();
 await wait(page, id => { const a = fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId)?.actor; return fpsOnline.locked && a?.rifle.weaponId === id && a.rifle.phase === 'ready'; }, id);
}
async function observePeer(page) {
 await page.bringToFront();
 if (await page.evaluate(() => fpsOnline.mode === 'pause')) { await page.getByRole('button', { name: '계속 대전하기', exact: true }).click(); await wait(page, () => fpsOnline.locked); }
 const room = await state(page), id = await page.evaluate(() => fpsOnline.playerId);
 const me = room.players.find(p => p.id === id).actor.player, peer = room.players.find(p => p.id !== id).actor.player;
 await look(page, Math.atan2(-(peer.x-me.x), -(peer.z-me.z)), 0);
}
async function approach(page) {
 await page.bringToFront();
 for (let i = 0; i < 100; i++) {
  const room = await state(page), id = await page.evaluate(() => fpsOnline.playerId);
  const me = room.players.find(p => p.id === id).actor.player, peer = room.players.find(p => p.id !== id).actor.player;
  const dx = peer.x + 4.2 - me.x, dz = peer.z + 1.0 - me.z, distance = Math.hypot(dx, dz);
  if (distance < .4) return;
  await look(page, Math.atan2(-dx, -dz), 0);
  await page.keyboard.down('KeyW'); await page.waitForTimeout(Math.min(350, Math.max(35, distance * 120))); await page.keyboard.up('KeyW');
  await page.waitForTimeout(100);
 }
 throw Error('observer did not reach the side viewpoint');
}
async function record(page, name, action) {
 const session = await page.context().newCDPSession(page), writes = [];
 let count = 0; const frameTimes = [], markers = {};
 session.on('Page.screencastFrame', e => {
  if (count < 250) {
   const n = count++; frameTimes.push(Date.now());
   writes.push(writeFile(resolve(output, `${name}-${String(n).padStart(3, '0')}.jpg`), Buffer.from(e.data, 'base64')));
  }
  session.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
 });
 await session.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 2, maxWidth: 960, maxHeight: 540 });
 try { await action(label => { markers[label] = Date.now(); }); } finally { await session.send('Page.stopScreencast'); await Promise.all(writes); await session.detach(); }
 report.samples[`${name}Frames`] = count;
 report.samples[`${name}Timing`] = { frameTimes, markers };
 check(`${name} captures motion frames`, count >= 10);
}
async function leave(page) {
 await page.bringToFront();
 if (await page.evaluate(() => fpsOnline.mode === 'playing')) await page.keyboard.press('Escape');
 await wait(page, () => ['pause', 'result'].includes(fpsOnline.mode));
 await page.getByRole('button', { name: '방 나가기', exact: true }).click();
 await wait(page, () => fpsOnline.mode === 'lobby');
}
async function pauseCancel(page, id) {
 const before = await own(page); await button(page, true);
 await wait(page, id => id === 'bow' ? fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor.rifle.phase === 'charging' : fpsOnline.weapon().trajectory?.visible, id);
 await page.keyboard.press('Escape'); await wait(page, () => fpsOnline.mode === 'pause'); await button(page, false);
 await page.waitForTimeout(100);
 const after = await own(page);
 if (id === 'lob_bomb') check('bomb pause hides trajectory', !(await page.evaluate(() => fpsOnline.weapon().trajectory.visible)));
 check(`${id} pause cancels without spending ammunition or firing`, after.rifle.magazine === before.rifle.magazine && after.rifle.reserve === before.rifle.reserve && after.stats.shots === before.stats.shots);
 await page.getByRole('button', { name: '계속 대전하기', exact: true }).click(); await wait(page, () => fpsOnline.locked);
 const seq = await page.evaluate(() => fpsOnline.network().seq);
 await wait(page, seq => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).ack >= seq, seq);
}
try {
 const a = await open(), b = await open();
 await a.locator('[name=name]').fill('궤적 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click(); await wait(a, () => fpsOnline.mode === 'waiting');
 const code = (await state(a)).roomCode;
 await b.locator('[name=name]').fill('궤적 B'); await b.locator('[name=code]').fill(code); await b.getByRole('button', { name: '참가하기', exact: true }).click();
 for (const page of [a, b]) { await wait(page, () => fpsOnline.mode === 'ready'); await page.bringToFront(); await page.getByRole('button', { name: '대전 들어가기', exact: true }).click(); await wait(page, () => fpsOnline.locked); }
 check('two independent browsers join one room', (await state(b)).roomCode === code && await a.evaluate(() => fpsOnline.playerId) !== await b.evaluate(() => fpsOnline.playerId));
 await approach(b);
 for (const [shooter, observer, label] of [[a,b,'a-to-b'], [b,a,'b-to-a']]) {
  for (const id of ['bow', 'lob_bomb']) {
   await select(shooter, id); await observePeer(observer); await shooter.bringToFront();
   if (await shooter.evaluate(() => fpsOnline.mode === 'pause')) { await shooter.getByRole('button', { name: '계속 대전하기', exact: true }).click(); await wait(shooter, () => fpsOnline.locked); }
   await look(shooter, -.35, .15); await pauseCancel(shooter, id);
   const before = await own(shooter);
   await record(observer, `${label}-${id}`, async mark => {
    mark('press'); await button(shooter, true);
    await wait(shooter, id => id === 'bow' ? fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor.rifle.phase === 'charging' : fpsOnline.weapon().trajectory?.visible, id);
    const shooterId = await shooter.evaluate(() => fpsOnline.playerId);
    await wait(observer, ({ shooterId, id }) => fpsOnline.snapshot().players.find(p => p.id === shooterId)?.actor.rifle.phase === (id === 'bow' ? 'charging' : 'preparing'), { shooterId, id });
    await shooter.waitForTimeout(900);
    report.samples[`${label}-${id}-remote-hold`] = await observer.evaluate(id => ({ actor: fpsOnline.snapshot().players.find(p => p.id === id).actor, view: fpsOnline.weapon().remote.find(p => p.id === id) }), shooterId);
    if (id === 'bow') {
     await shooter.evaluate(() => document.querySelector('#fps-canvas').dispatchEvent(new MouseEvent('mousedown', { button: 2, buttons: 2, bubbles: true })));
     await shooter.waitForTimeout(800);
    }
    const aimBefore = await shooter.evaluate(() => fpsOnline.view());
    await shooter.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: 20, movementY: 0 })));
    await shooter.waitForTimeout(120);
    const aimAfter = await shooter.evaluate(() => ({ view: fpsOnline.view(), fov: fpsOnline.weapon().camera.fov }));
    check(`${label} ${id} held aim preserves sensitivity`, Math.abs((aimAfter.view.yaw - aimBefore.yaw) + (id === 'bow' ? .026 : .04)) < .002);
    if (id === 'bow') {
     check(`${label} bow ADS FOV remains 62`, Math.abs(aimAfter.fov - 62) < .1);
     await shooter.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true })));
    }
    await look(shooter, -.35, .15);
    const held = await own(shooter);
    check(`${label} ${id} hold spends no ammunition and fires no shot`, held.rifle.magazine === before.rifle.magazine && held.rifle.reserve === before.rifle.reserve && held.stats.shots === before.stats.shots);
    await capture(shooter, `${label}-${id}-before-aim`); await capture(observer, `${label}-${id}-remote-hold`);
    report.samples[`${label}-${id}-before`] = await shooter.evaluate(() => ({ view: fpsOnline.view(), weapon: fpsOnline.weapon() }));
    await look(shooter, .35, .30); await shooter.waitForTimeout(250);
    await capture(shooter, `${label}-${id}-after-aim`);
    report.samples[`${label}-${id}-after`] = await shooter.evaluate(() => ({ view: fpsOnline.view(), weapon: fpsOnline.weapon() }));
    if (id === 'lob_bomb') {
     const first = report.samples[`${label}-${id}-before`].weapon.trajectory, next = report.samples[`${label}-${id}-after`].weapon.trajectory;
     check(`${label} bomb has no trajectory during hold`, !first.visible && !next.visible);
    }
    mark('release'); await button(shooter, false);
    if (id === 'lob_bomb') await wait(shooter, () => !fpsOnline.weapon().trajectory.visible);
    await wait(shooter, n => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor.stats.shots === n + 1, before.stats.shots, 5000);
    const shot = (await state(shooter)).projectiles.find(p => p.weaponId === id);
    check(`${label} ${id} release launches in adjusted direction`, !!shot && shot.velocity.x < 0 && shot.velocity.y > 0);
    report.samples[`${label}-${id}-projectile`] = shot;
    await shooter.waitForTimeout(2400);
   });
  }
 }
 await select(a, 'lob_bomb'); await look(a, Math.PI, 0);
 await a.keyboard.down('KeyW'); await wait(a, () => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor.player.z > 18, null, 10000); await a.keyboard.up('KeyW');
 await button(a, true); await wait(a, () => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor.rifle.phase === 'preparing');
 await a.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
 report.samples.closeWall = await a.evaluate(() => ({ trajectory: fpsOnline.weapon().trajectory, camera: fpsOnline.weapon().camera, view: fpsOnline.view(), actor: fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor }));
 await capture(a, 'close-wall-guide');
 check('bomb guide remains hidden near the wall', !report.samples.closeWall.trajectory.visible);
 await a.keyboard.press('Escape'); await wait(a, () => fpsOnline.mode === 'pause'); await button(a, false);
 check('combined motion captures at least 60 frames', Object.entries(report.samples).filter(([key]) => key.endsWith('Frames')).reduce((total, [, count]) => total + count, 0) >= 60);
 for (const page of [a,b]) await leave(page);
 check('both players leave to lobby', true);
 await a.locator('[name=name]').fill('재입장 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click(); await wait(a, () => fpsOnline.mode === 'waiting');
 const newCode = (await state(a)).roomCode;
 await b.locator('[name=name]').fill('재입장 B'); await b.locator('[name=code]').fill(newCode); await b.getByRole('button', { name: '참가하기', exact: true }).click();
 for (const page of [a,b]) { await wait(page, () => fpsOnline.mode === 'ready'); await page.bringToFront(); await page.getByRole('button', { name: '대전 들어가기', exact: true }).click(); await wait(page, () => fpsOnline.locked); }
 check('both players can enter another room after leaving', (await state(b)).roomCode === newCode);
 for (const page of [a,b]) await leave(page);
 check('no browser or HTTP errors', report.errors.length === 0); report.passed = true;
} catch (error) {
 report.failure = error.stack; process.exitCode = 1;
 report.failureState = await Promise.all(pages.map(p => p.evaluate(() => ({ mode: fpsOnline.mode, state: fpsOnline.snapshot(), weapon: fpsOnline.weapon(), view: fpsOnline.view(), network: fpsOnline.network() })).catch(() => null)));
 for (const [i, page] of pages.entries()) await capture(page, `failure-${i}`).catch(() => {});
} finally {
 await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
 for (const browser of browsers) await browser.close().catch(() => {});
 console.log(JSON.stringify({ passed: report.passed, checks: report.checks, errors: report.errors, failure: report.failure }, null, 2));
}

