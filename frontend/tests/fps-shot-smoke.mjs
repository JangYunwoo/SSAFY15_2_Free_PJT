import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5279';
const root = resolve(process.env.FPS_SHOT_OUTPUT || '../docs/evidence/fps-shot-20261103');
const paths = { game: resolve(root, 'game'), online: resolve(root, 'online') };
await Promise.all(Object.values(paths).map(path => mkdir(path, { recursive: true })));
const browsers = [], pages = [];
const report = { passed: false, scope: process.env.FPS_ONLINE_ONLY ? 'online-only' : 'practice-and-online', method: 'Two independent Chromium processes, real page controls and keyboard, isolated synthetic relative mouse events, HTTP and SSE. requestAnimationFrame reads DEV snapshots only. No gameplay state, clock, health or ammunition injection. No hardware gamepad or audio hearing was tested.', checks: [], errors: [], samples: {} };
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log(`PASS ${name}`); };
const wait = (p, fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout, polling: 10 });
const weapon = p => p.evaluate(() => (window.fpsOnline || window.fpsPrototype).weapon());
const state = p => p.evaluate(() => (window.fpsOnline || window.fpsPrototype).snapshot());
async function open(entry, area) {
  console.log(`opening ${entry}`);
  const browser = await chromium.launch({ headless: true, args: ['--no-proxy-server'], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
  const page = await context.newPage(); pages.push({ page, area });
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
  await page.goto(`${base}/${entry}.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  console.log(`navigated ${entry}`);
  await wait(page, () => !!(window.fpsOnline || window.fpsPrototype));
  return page;
}
async function mouse(p, button, down) {
  await p.evaluate(({ button, down }) => (down ? document.querySelector('canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button, buttons: down ? (button === 2 ? 2 : 1) : 0, bubbles: true })), { button, down });
}
async function tap(p) { await mouse(p, 0, true); await mouse(p, 0, false); }
async function look(p, yaw, pitch, gain = .002) {
  const v = await p.evaluate(() => (window.fpsOnline || window.fpsPrototype).view());
  const delta = Math.atan2(Math.sin(yaw - v.yaw), Math.cos(yaw - v.yaw));
  await p.evaluate(({ dx, dy }) => document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: dx, movementY: dy })), { dx: -delta / gain, dy: (v.pitch - pitch) / gain });
}
async function equip(p, id) {
  await p.keyboard.press(`Digit${['rifle', 'smg', 'pistol', 'sniper', 'shotgun'].indexOf(id) + 1}`);
  await wait(p, id => { const app = window.fpsOnline || window.fpsPrototype, s = app.snapshot(), a = window.fpsOnline ? s.players.find(x => x.id === app.playerId)?.actor : s; return a?.rifle.weaponId === id && a.rifle.phase === 'ready'; }, id);
}
async function record(p, ms = 1000) {
  await p.evaluate(ms => {
    const token = (window.__shotToken || 0) + 1; window.__shotToken = token; window.__shotRows = [];
    const start = performance.now();
    function frame(t) {
      if (window.__shotToken !== token) return;
      const app = window.fpsOnline || window.fpsPrototype;
      const view = app.weapon(); window.__shotRows.push({ t: t - start, shots: view.shots, weapon: { blood: view.blood } });
      if (t - start < ms) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }, ms);
}
const rows = p => p.evaluate(() => window.__shotRows || []);
async function capture(p, area, name) { await p.screenshot({ path: resolve(paths[area], `${name}.png`) }); }
async function enter(p) {
  await wait(p, () => fpsOnline.mode === 'ready');
  await p.bringToFront(); await p.getByRole('button', { name: '대전 들어가기', exact: true }).click();
  await wait(p, () => fpsOnline.locked && fpsOnline.mode === 'playing');
}

try {
  if (!process.env.FPS_ONLINE_ONLY) {
  const p = await open('fps-prototype', 'game');
  await p.getByRole('button', { name: '사격장 들어가기', exact: true }).click();
  await wait(p, () => fpsPrototype.locked);
  for (const id of ['rifle', 'smg', 'pistol', 'sniper', 'shotgun']) {
    await equip(p, id); await look(p, .45, 0); await p.waitForTimeout(200);
    await record(p); const before = (await state(p)).stats.shots;
    await tap(p); await wait(p, n => fpsPrototype.snapshot().stats.shots > n, before);
    await p.waitForTimeout(100);
    const shotRows = await rows(p); report.samples[id] = shotRows;
    check(`${id} fires through the UI`, (await state(p)).stats.shots === before + 1);
    check(`${id} creates tracer and casing`, shotRows.some(r => r.shots?.tracers?.length && r.shots?.casings?.length));
    if (id === 'shotgun') check('shotgun creates eight tracers and one casing', shotRows.some(r => r.shots?.tracers?.filter(t => t.weaponId === 'shotgun').length === 8 && r.shots?.casings?.length === 1));
    await capture(p, 'game', `${id}-hip`);
    await p.waitForTimeout(1500);
  }
  await equip(p, 'rifle'); await mouse(p, 2, true); await wait(p, () => fpsPrototype.weapon().ads > .95);
  await look(p, 0, Math.atan2(1.1 - 1.6, 21), .00115); await p.waitForTimeout(100);
  await record(p); await tap(p); await p.waitForTimeout(120);
  const targetRows = await rows(p); report.samples.target = targetRows;
  check('target hit emits green blood', targetRows.some(r => r.weapon.blood?.droplets?.length));
  const hitTracer = targetRows.flatMap(r => r.shots?.tracers || []).find(t => t.contact?.kind === 'victim');
  check('target hit creates no wall mark for that attack', !!hitTracer && targetRows.every(r => !(r.shots?.impacts || []).some(i => i.attackId === hitTracer.attackId && i.actorId === hitTracer.actorId)));
  await capture(p, 'game', 'target-ads'); await mouse(p, 2, false);
  await p.waitForTimeout(1500); await look(p, 0, 1.4); await record(p); await tap(p); await p.waitForTimeout(100);
  const skyRows = await rows(p); report.samples.sky = skyRows;
  const skyTracer = skyRows.flatMap(r => r.shots?.tracers || []).find(t => t.weaponId === 'rifle');
  check('sky miss produces no impact', !!skyTracer && skyRows.every(r => !(r.shots?.impacts || []).some(i => i.attackId === skyTracer.attackId && i.actorId === skyTracer.actorId)));
  await capture(p, 'game', 'sky-miss');
  await p.waitForTimeout(1500); await equip(p, 'smg'); await look(p, .45, 0); await record(p, 4000);
  await mouse(p, 0, true); await p.waitForTimeout(2500); await mouse(p, 0, false); await p.waitForTimeout(150);
  const burstRows = await rows(p); report.samples.burst = burstRows;
  check('sustained fire creates effects', burstRows.some(r => r.shots?.tracers?.length && r.shots?.casings?.length));
  check('effects remain within reported capacities', burstRows.filter(r => r.shots?.counts && r.shots?.capacities).every(r => Object.entries(r.shots.counts).every(([key, n]) => r.shots.capacities[key] === undefined || n <= r.shots.capacities[key])));
  await capture(p, 'game', 'smg-burst'); await p.waitForTimeout(4000);
  const settled = (await weapon(p)).shots; report.samples.settled = settled;
  check('transient effects expire', !settled.tracers.length && !settled.casings.length && !settled.smoke.length);
  await equip(p, 'sniper'); await mouse(p, 2, true); await wait(p, () => fpsPrototype.weapon().ads > .95);
  await look(p, .4, 0, .00055); await record(p); await tap(p); await p.waitForTimeout(80);
  const scopedRows = await rows(p); report.samples.scoped = scopedRows;
  check('scoped sniper emits no floating casing or smoke', scopedRows.every(r => !(r.shots?.casings || []).some(x => x.weaponId === 'sniper') && !(r.shots?.smoke || []).some(x => x.weaponId === 'sniper')));
  check('sniper scopes through the UI', await p.locator('#fps-ui').evaluate(el => el.classList.contains('is-scoped')));
  await capture(p, 'game', 'sniper-scope'); await mouse(p, 2, false);
  await equip(p, 'rifle'); await look(p, .45, 0); await mouse(p, 0, true); await wait(p, () => fpsPrototype.weapon().shots?.casings?.length > 0);
  await p.keyboard.press('Escape'); await wait(p, () => fpsPrototype.mode === 'pause');
  await mouse(p, 0, false);
  const frozen = (await weapon(p)).shots; await p.waitForTimeout(400); const frozenLater = (await weapon(p)).shots;
  report.samples.pause = { frozen, frozenLater };
  check('pause freezes active effects', JSON.stringify(frozen) === JSON.stringify(frozenLater));
  await p.getByRole('button', { name: '계속 연습하기', exact: true }).click(); await wait(p, () => fpsPrototype.locked);
  await p.waitForTimeout(1800); check('effects resume after pause', !(await weapon(p)).shots.casings.length);
  for (const [width, height] of [[2560, 1080], [390, 844]]) {
    await p.setViewportSize({ width, height });
    check(`HUD fits ${width}x${height}`, await p.locator('.fps-hud').evaluate(root => [...root.querySelectorAll('.fps-score,.fps-weapon-slots,.fps-weapon')].every(n => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }) && document.documentElement.scrollWidth <= innerWidth));
    await capture(p, 'game', `hud-${width}x${height}`);
  }
  await browsers[0].close();
  }
  const a = await open('fps-online', 'online'), b = await open('fps-online', 'online');
  console.log('online pages opened');
  await a.locator('[name=name]').fill('발사 검사 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click(); await wait(a, () => fpsOnline.mode === 'waiting');
  await b.locator('[name=name]').fill('발사 검사 B'); await b.locator('[name=code]').fill((await state(a)).roomCode); await b.getByRole('button', { name: '참가하기', exact: true }).click();
  console.log('room joined');
  console.log('enter A'); await enter(a); console.log('enter B'); await enter(b); console.log('unlock B'); await b.keyboard.press('Escape'); await wait(b, () => !fpsOnline.locked); console.log('restore A'); await a.bringToFront(); if (!await a.evaluate(() => fpsOnline.locked)) await enter(a); console.log('entered');
  console.log('look'); await look(a, .45, 0); console.log('record A'); await record(a, 1800); console.log('record B'); await record(b, 1800); console.log('fire'); await tap(a); await a.waitForTimeout(500); console.log('retrieve');
  const local = await rows(a), remote = await rows(b); report.samples.onlineLocal = local; report.samples.onlineRemote = remote;
  check('online shooter emits local tracer', local.some(r => r.shots?.tracers?.some(t => t.source === 'local')));
  check('observer stays unlocked', !(await b.evaluate(() => fpsOnline.locked)));
  check('unlocked observer emits remote tracer', remote.some(r => r.shots?.tracers?.some(t => t.source === 'remote')));
  const ownTracer = local.flatMap(r => r.shots?.tracers || []).find(t => t.source === 'local');
  const peerTracer = remote.flatMap(r => r.shots?.tracers || []).find(t => t.source === 'remote' && t.attackId === ownTracer?.attackId && t.actorId === ownTracer?.actorId);
  check('remote tracer preserves authoritative endpoint', !!peerTracer && JSON.stringify(peerTracer.endpoint) === JSON.stringify(ownTracer.endpoint));
  check('remote rifle emits a casing and smoke', remote.some(r => (r.shots?.casings || []).some(x => x.source === 'remote' && x.attackId === ownTracer.attackId && x.actorId === ownTracer.actorId) && (r.shots?.smoke || []).some(x => x.source === 'remote' && x.attackId === ownTracer.attackId && x.actorId === ownTracer.actorId)));
  const peerEmission = remote.flatMap(r => r.shots?.tracers || []).filter(t => t.source === 'remote' && t.attackId === ownTracer?.attackId && t.actorId === ownTracer?.actorId);
  check('repeated snapshots do not re-emit the shot', peerEmission.length > 0 && peerEmission.every((t, i) => i === 0 || t.age >= peerEmission[i - 1].age));
  await capture(a, 'online', 'local'); await capture(b, 'online', 'remote');
  check('no browser errors', report.errors.length === 0); report.passed = true;
} catch (error) {
  report.failure = error.stack; process.exitCode = 1;
  for (const [i, { page, area }] of pages.entries()) if (!page.isClosed()) {
    report[`failureState${i}`] = await page.evaluate(() => { const app = window.fpsOnline || window.fpsPrototype; return { state: app?.snapshot(), weapon: app?.weapon(), mode: app?.mode, locked: app?.locked }; }).catch(() => null);
    await capture(page, area, `failure-${i}`).catch(() => {});
  }
} finally {
  await writeFile(resolve(root, 'shot-check.json'), JSON.stringify(report, null, 2));
  for (const browser of browsers) await browser.close().catch(() => {});
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks, errors: report.errors, failure: report.failure }, null, 2));
}
















