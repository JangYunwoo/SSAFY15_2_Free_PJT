import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5279';
const root = resolve(process.env.FPS_SWITCH_OUTPUT || '../docs/evidence/fps-switch-20261103');
const paths = { game: resolve(root, 'game'), online: resolve(root, 'online') };
await Promise.all(Object.values(paths).map(p => mkdir(p, { recursive: true })));
const ids = ['rifle', 'smg', 'pistol', 'sniper', 'shotgun', 'whip', 'bat', 'flamethrower'];
const browsers = [], pages = [];
const report = { passed: false, checks: [], errors: [], samples: {}, method: 'Independent Chromium processes, native UI and keyboard, synthetic mouse buttons, requestAnimationFrame recorder reading DEV snapshots and presentation. No gameplay state injection.' };
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log(`PASS ${name}`); };
const wait = (p, fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout, polling: 10 });
const actor = p => p.evaluate(() => window.fpsOnline ? fpsOnline.snapshot().players.find(x => x.id === fpsOnline.playerId).actor : fpsPrototype.snapshot());
const weapon = p => p.evaluate(() => (window.fpsOnline || window.fpsPrototype).weapon());
function registerPage(page, area) {
  pages.push({ page, area });
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
}
async function open(entry, area) {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
  const page = await context.newPage(); registerPage(page, area);
  await page.goto(`${base}/${entry}.html`);
  await wait(page, () => !!(window.fpsOnline || window.fpsPrototype));
  return page;
}
async function mouse(p, button, down) {
  await p.evaluate(({ button, down }) => (down ? document.querySelector('canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button, buttons: down ? (button === 2 ? 2 : 1) : 0, bubbles: true })), { button, down });
}
async function record(p, peerId = null) {
  await p.evaluate(peerId => {
    window.__switchRecording = [];
    const start = performance.now();
    function frame(t) {
      const app = window.fpsOnline || window.fpsPrototype, s = app.snapshot(), w = app.weapon();
      const a = window.fpsOnline ? s.players.find(x => x.id === (peerId || app.playerId))?.actor : s;
      const view = peerId ? w.remote.find(x => x.id === peerId) : w;
      window.__switchRecording.push({ t: t - start, rifle: a?.rifle, shots: a?.stats?.shots, view, switching: document.querySelector('#fps-ui')?.classList.contains('is-switching'), label: document.querySelector('[data-weapon-state]')?.textContent });
      if (t - start < 1500) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }, peerId);
}
const samples = p => p.evaluate(() => window.__switchRecording || []);
async function key(p, id) { await p.keyboard.press(`Digit${ids.indexOf(id) + 1}`); }
async function ready(p, id) {
  await wait(p, id => { const s = window.fpsOnline ? fpsOnline.snapshot().players.find(x => x.id === fpsOnline.playerId).actor : fpsPrototype.snapshot(); return s.rifle.weaponId === id && s.rifle.phase === 'ready'; }, id);
}
async function capture(p, area, name) { await p.screenshot({ path: resolve(paths[area], `${name}.png`) }); }
function verifySwitch(name, rows, from, to, requireHud = true) {
  const transitions = rows.filter(x => x.rifle?.phase === 'switching' && x.rifle.transition?.fromId === from && x.rifle.transition?.toId === to);
  const holster = transitions.filter(x => x.rifle.transition.progress < .5), equip = transitions.filter(x => x.rifle.transition.progress >= .5);
  check(`${name} observes holster and equip`, holster.length > 0 && equip.length > 0);
  check(`${name} changes weapon at midpoint`, holster.every(x => x.rifle.weaponId === from) && equip.every(x => x.rifle.weaponId === to));
  check(`${name} presentation reflects both stages`, holster.some(x => x.view?.motionPhase === 'holstering') && equip.some(x => x.view?.motionPhase === 'equipping'));
  if (requireHud) check(`${name} shows switching HUD and label`, transitions.some(x => x.switching && x.label));
}
function verifySmoothing(name, rows) {
  const active = rows.filter(x => x.rifle?.phase === 'switching' && x.view?.rifle?.transition && x.view?.parts?.equip_pivot);
  check(`${name} presentation obeys authoritative stage and lead bound`, active.length > 0 && active.every(x => {
    const raw = x.rifle.transition.progress, shown = x.view.rifle.transition.progress;
    return x.view.weaponId === x.rifle.weaponId && shown >= raw - 1e-6 && shown <= raw + .100001 && (raw >= .5 || shown <= .500001);
  }));
  const pairs = active.slice(1).map((x, i) => [active[i], x]).filter(([a, b]) => a.rifle.transition.progress === b.rifle.transition.progress && a.rifle.weaponId === b.rifle.weaponId);
  const changed = pairs.filter(([a, b]) => JSON.stringify([a.view.parts.equip_pivot.position, a.view.parts.equip_pivot.quaternion]) !== JSON.stringify([b.view.parts.equip_pivot.position, b.view.parts.equip_pivot.quaternion]));
  report.samples[`${name} smoothing`] = { repeatedProgressPairs: pairs.length, changedPivotPairs: changed.length };
  check(`${name} pivot advances between authoritative snapshots`, changed.length > 0);
}
async function enter(p) {
  await wait(p, () => fpsOnline.mode === 'ready');
  await p.bringToFront(); await p.getByRole('button', { name: '대전 들어가기', exact: true }).click();
  await wait(p, () => fpsOnline.locked && fpsOnline.mode === 'playing');
}
try {
  const p = await open('fps-prototype', 'game');
  await p.getByRole('button', { name: '사격장 들어가기', exact: true }).click();
  await wait(p, () => fpsPrototype.locked);
  let from = 'rifle';
  for (const to of [...ids.slice(1), 'rifle', 'smg', 'rifle']) {
    await record(p); await key(p, to);
    await wait(p, () => fpsPrototype.snapshot().rifle.phase === 'switching');
    if (to === 'smg' && from === 'rifle') await capture(p, 'game', 'holster');
    if (to === 'rifle' && from === 'smg') { await wait(p, () => fpsPrototype.snapshot().rifle.transition?.progress >= .5); await capture(p, 'game', 'equip'); }
    await ready(p, to); await p.waitForTimeout(50);
    const rows = await samples(p); report.samples[`game-${from}-${to}`] = rows;
    verifySwitch(`game ${from} to ${to}`, rows, from, to);
    check(`${to} active HUD slot`, await p.locator('[data-weapon-slot].is-active').getAttribute('data-weapon-slot') === to);
    from = to;
  }
  await record(p); await key(p, 'rifle'); await p.waitForTimeout(150);
  check('same weapon is a no-op', (await samples(p)).every(x => x.rifle?.phase !== 'switching'));
  const before = await actor(p);
  await record(p); await key(p, 'smg'); await wait(p, () => fpsPrototype.snapshot().rifle.phase === 'switching');
  for (let i = 0; i < 3; i++) { await mouse(p, 0, true); await mouse(p, 0, false); await p.keyboard.press('KeyR'); }
  await ready(p, 'smg');
  const blockedRows = await samples(p);
  check('fire and reload are blocked during switching', blockedRows.filter(x => x.rifle?.phase === 'switching').every(x => x.shots === before.stats.shots && (x.rifle.weaponId !== 'rifle' || x.rifle.magazine === before.rifle.magazine)));
  await key(p, 'rifle'); await ready(p, 'rifle');
  await record(p); await key(p, 'smg'); await wait(p, () => fpsPrototype.snapshot().rifle.phase === 'switching'); await key(p, 'pistol'); await key(p, 'sniper');
  await ready(p, 'sniper');
  const rapid = await samples(p); report.samples.rapid = rapid;
  check('latest rapid selection wins after current transition', rapid.some(x => x.rifle?.transition?.toId === 'smg') && rapid.some(x => x.rifle?.transition?.toId === 'sniper') && !rapid.some(x => x.rifle?.transition?.toId === 'pistol'));
  await key(p, 'rifle'); await ready(p, 'rifle');
  await mouse(p, 2, true); await wait(p, () => fpsPrototype.weapon().ads > .95);
  await record(p); await key(p, 'smg'); await wait(p, () => fpsPrototype.snapshot().rifle.phase === 'switching');
  await ready(p, 'smg'); await wait(p, () => fpsPrototype.weapon().ads > .95);
  check('held ADS suppressed then restored', (await samples(p)).some(x => x.rifle?.phase === 'switching' && x.switching && x.view?.ads < .95));
  await mouse(p, 2, false);
  await key(p, 'rifle'); await wait(p, () => fpsPrototype.snapshot().rifle.phase === 'switching');
  await p.keyboard.press('Escape'); await wait(p, () => fpsPrototype.mode === 'pause');
  const paused = (await actor(p)).rifle.transition; await p.waitForTimeout(350);
  check('pause freezes transition', JSON.stringify((await actor(p)).rifle.transition) === JSON.stringify(paused));
  await p.getByRole('button', { name: '계속 연습하기', exact: true }).click(); await ready(p, 'rifle');
  check('pause resumes transition', true);
  for (const [width, height] of [[1280, 720], [2560, 1080], [390, 844], [844, 390]]) {
    await p.setViewportSize({ width, height }); await key(p, from === 'rifle' ? 'smg' : 'rifle'); from = from === 'rifle' ? 'smg' : 'rifle';
    await wait(p, () => fpsPrototype.snapshot().rifle.phase === 'switching');
    const fits = await p.locator('.fps-hud').evaluate(root => [...root.querySelectorAll('.fps-score,.fps-weapon-slots,.fps-weapon')].every(n => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }) && document.documentElement.scrollWidth <= innerWidth);
    check(`switching HUD fits ${width}x${height}`, fits); await capture(p, 'game', `hud-${width}x${height}`); await ready(p, from);
  }
  await browsers[0].close();
  const a = await open('fps-online', 'online'), b = await open('fps-online', 'online');
  await a.locator('[name=name]').fill('교체 검사 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click(); await wait(a, () => fpsOnline.mode === 'waiting');
  await b.locator('[name=name]').fill('교체 검사 B'); await b.locator('[name=code]').fill((await a.evaluate(() => fpsOnline.snapshot())).roomCode); await b.getByRole('button', { name: '참가하기', exact: true }).click();
  await enter(a); await enter(b); await a.bringToFront();
  if (!await a.evaluate(() => fpsOnline.locked)) await enter(a);
  const id = await a.evaluate(() => fpsOnline.playerId);
  await record(a); await record(b, id); await key(a, 'smg');
  await wait(a, () => fpsOnline.snapshot().players.find(x => x.id === fpsOnline.playerId).actor.rifle.phase === 'switching');
  await capture(a, 'online', 'switching'); await ready(a, 'smg'); await b.waitForTimeout(150);
  const ownRows = await samples(a), peerRows = await samples(b); report.samples.onlineOwn = ownRows; report.samples.onlinePeer = peerRows;
  verifySwitch('online owner', ownRows, 'rifle', 'smg'); verifySwitch('online observer', peerRows, 'rifle', 'smg', false);
  verifySmoothing('online owner', ownRows); verifySmoothing('online observer', peerRows);
  await key(a, 'pistol'); await wait(a, () => fpsOnline.snapshot().players.find(x => x.id === fpsOnline.playerId).actor.rifle.phase === 'switching');
  await a.keyboard.press('Escape'); await a.waitForTimeout(900);
  check('online inactive input does not reverse transition target', (await actor(a)).rifle.weaponId === 'pistol');
  await b.bringToFront();
  if (!await b.evaluate(() => fpsOnline.locked && fpsOnline.mode === 'playing')) await enter(b);
  await ready(b, 'rifle');
  const idB = await b.evaluate(() => fpsOnline.playerId);
  const authStorage = await b.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
  const contextB = b.context();
  await key(b, 'bat');
  await wait(b, () => { const t = fpsOnline.snapshot().players.find(x => x.id === fpsOnline.playerId).actor.rifle.transition; return t && t.progress < .5; });
  await b.close();
  await wait(a, id => { const s = fpsOnline.snapshot(); return s.pausedForReconnect && s.players.find(x => x.id === id)?.actor.rifle.phase === 'switching'; }, idB, 5000);
  await a.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const pausedSample = () => a.evaluate(id => ({
    rifle: fpsOnline.snapshot().players.find(x => x.id === id)?.actor.rifle,
    transition: fpsOnline.snapshot().players.find(x => x.id === id)?.actor.rifle.transition,
    pivot: fpsOnline.weapon().remote.find(x => x.id === id)?.parts.equip_pivot,
    roomPaused: fpsOnline.snapshot().pausedForReconnect,
  }), idB);
  const frozenBefore = await pausedSample();
  await capture(a, 'online', 'reconnect-paused');
  await a.waitForTimeout(200);
  const frozenAfter = await pausedSample();
  report.samples.reconnect = { frozenBefore, frozenAfter };
  check('reconnect pause retains early rifle to bat switch', frozenBefore.roomPaused && frozenBefore.rifle?.weaponId === 'rifle' && frozenBefore.transition?.toId === 'bat' && frozenBefore.transition.progress < .5);
  check('reconnect pause freezes peer transition', JSON.stringify(frozenBefore.transition) === JSON.stringify(frozenAfter.transition));
  check('reconnect pause freezes observer pivot', !!frozenBefore.pivot && JSON.stringify(frozenBefore.pivot) === JSON.stringify(frozenAfter.pivot));
  await contextB.addInitScript(storage => { for (const [key, value] of Object.entries(storage)) sessionStorage.setItem(key, value); }, authStorage);
  const resumedB = await contextB.newPage(); registerPage(resumedB, 'online');
  await resumedB.goto(`${base}/fps-online.html`);
  await wait(resumedB, () => !!window.fpsOnline);
  report.samples.reconnect.resumedFirst = await a.evaluate(id => ({ room: fpsOnline.snapshot(), peer: fpsOnline.snapshot().players.find(x => x.id === id)?.actor.rifle }), idB);
  await wait(a, id => { const s = fpsOnline.snapshot(), peer = s.players.find(x => x.id === id); return !s.pausedForReconnect && peer?.actor.rifle.weaponId === 'bat' && peer.actor.rifle.phase === 'ready'; }, idB);
  await enter(resumedB);
  await resumedB.waitForTimeout(700);
  const resumed = await actor(resumedB);
  report.samples.reconnect.resumed = resumed.rifle;
  check('reconnected peer completes switch without reversing', resumed.rifle.weaponId === 'bat' && resumed.rifle.phase === 'ready' && !resumed.rifle.transition);
  await capture(a, 'online', 'reconnect-resumed');
  check('no browser errors', report.errors.length === 0); report.passed = true;
} catch (error) {
  report.failure = error.stack; process.exitCode = 1;
  for (const [i, { page, area }] of pages.entries()) if (!page.isClosed()) {
    report[`failureState${i}`] = await page.evaluate(() => { const app = window.fpsOnline || window.fpsPrototype; return { state: app?.snapshot(), weapon: app?.weapon(), mode: app?.mode, locked: app?.locked }; }).catch(() => null);
    await capture(page, area, `failure-${i}`).catch(() => {});
  }
} finally {
  await writeFile(resolve(root, 'switch-check.json'), JSON.stringify(report, null, 2));
  for (const browser of browsers) await browser.close().catch(() => {});
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, errors: report.errors, failure: report.failure }));
}



