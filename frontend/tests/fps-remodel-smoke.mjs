import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.PLAYWRIGHT_MODULE || 'C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
const { chromium } = await import(isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const base = process.env.FPS_REMODEL_URL || 'http://127.0.0.1:5279';
const output = resolve(process.env.FPS_REMODEL_OUTPUT || '../docs/evidence/fps-remodel-browser');
await mkdir(output, { recursive: true });
const report = { passed: false, checks: [], errors: [], assets: [], samples: {}, method: 'Real DOM and input, read-only DEV snapshots and rendered CDP frames. Visual frames require human review.' };
const browsers = [], pages = [];
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log('PASS', name); };
const wait = (p, fn, arg, timeout = 30000) => p.waitForFunction(fn, arg, { timeout, polling: 10 });
const state = p => p.evaluate(() => (window.fpsOnline || window.fpsPrototype).snapshot());
const actor = p => p.evaluate(() => { const a = window.fpsOnline || window.fpsPrototype, s = a.snapshot(); return window.fpsOnline ? s.players.find(x => x.id === a.playerId).actor : s; });
const shot = (p, down) => p.evaluate(down => (down ? document.querySelector('canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button: 0, buttons: down ? 1 : 0, bubbles: true })), down);
const capture = (p, name) => p.screenshot({ path: resolve(output, `${name}.png`) });
async function open(entry) {
 const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH, args: ['--no-proxy-server'] }); browsers.push(browser);
 const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
 await context.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
 const p = await context.newPage(); pages.push(p); p.setDefaultTimeout(30000);
 p.on('pageerror', e => report.errors.push(`page: ${e.message}`));
 p.on('console', m => { if (m.type() === 'error') report.errors.push(`console: ${m.text()}`); });
 p.on('response', r => { if (r.status() >= 400) report.errors.push(`HTTP ${r.status()} ${r.url()}`); if (/dongle-(bow|ricochet_disc|lob_bomb)-v2\.glb/.test(r.url())) report.assets.push({ url: r.url(), status: r.status() }); });
 await p.goto(`${base}/${entry}.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
 await wait(p, () => !!(window.fpsOnline || window.fpsPrototype), null, 60000); return p;
}
async function select(p, id, online = false) {
 await p.bringToFront();
 if (await p.evaluate(() => (window.fpsOnline || window.fpsPrototype).mode === 'playing')) await p.keyboard.press('Escape');
 await wait(p, () => (window.fpsOnline || window.fpsPrototype).mode === 'pause');
 await p.locator(`[data-weapon-choice="${id}"]`).click();
 await p.getByRole('button', { name: online ? '계속 대전하기' : '계속 연습하기', exact: true }).click();
 await wait(p, id => { const a = window.fpsOnline || window.fpsPrototype, s = a.snapshot(), x = window.fpsOnline ? s.players.find(v => v.id === a.playerId)?.actor : s; return a.locked && x?.rifle.weaponId === id && x.rifle.phase === 'ready' && a.weapon().weaponId === id; }, id);
 await p.waitForTimeout(400);
}
async function record(p, action, duration = 900) {
 await p.evaluate(() => {
  const a = window.fpsOnline || window.fpsPrototype; window.__remodelSamples = []; window.__remodelRecording = true;
  const tick = () => { if (!window.__remodelRecording) return; const s = a.snapshot(), actor = window.fpsOnline ? s.players.find(x => x.id === a.playerId)?.actor : s; window.__remodelSamples.push({ time: performance.now(), actor, projectiles: s.projectiles, weapon: a.weapon(), view: a.view() }); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
 });
 const cdp = await p.context().newCDPSession(p); let frame = 0; const writes = [];
 cdp.on('Page.screencastFrame', event => { const index = frame++; writes.push(writeFile(resolve(output, `${action.name}-${String(index).padStart(3, '0')}.jpg`), Buffer.from(event.data, 'base64'))); cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {}); });
 await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 65, everyNthFrame: 2, maxWidth: 960, maxHeight: 540 });
 await action.run(); await p.waitForTimeout(duration);
 await cdp.send('Page.stopScreencast'); await Promise.all(writes); await cdp.detach();
 return p.evaluate(() => { window.__remodelRecording = false; return window.__remodelSamples; });
}
const stableView = samples => {
 const views = samples.map(x => ({ ...x.view, fov: x.weapon.camera?.fov })).filter(v => v.yaw !== undefined);
 return views.length > 2 && views.every(v => Math.abs(v.yaw - views[0].yaw) < 1e-6 && Math.abs(v.pitch - views[0].pitch) < 1e-6 && Math.abs(v.fov - views[0].fov) < 1e-6);
};
async function sensitivity(p, ads) {
 if (ads) { await p.locator('canvas').dispatchEvent('mousedown', { button: 2, bubbles: true }); await p.waitForTimeout(600); }
 const before = await p.evaluate(() => fpsPrototype.view()), gain = ads ? .0013 : .002;
 await p.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 12, movementY: 8, bubbles: true })));
 await wait(p, ({ before, gain }) => { const v = fpsPrototype.view(); return Math.abs(v.yaw - before.yaw + 12 * gain) < 1e-6 && Math.abs(v.pitch - before.pitch + 8 * gain) < 1e-6; }, { before, gain });
 check(`${ads ? 'ADS' : 'hip'} retains original mouse gain and FOV`, Math.abs((await p.evaluate(() => fpsPrototype.weapon().camera.fov)) - (ads ? 62 : 78)) < 1e-6);
 await p.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: -12, movementY: -8, bubbles: true })));
 if (ads) { await p.evaluate(() => dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true }))); await p.waitForTimeout(600); }
}
async function bow(p, threshold, ads) {
 await select(p, 'bow');
 if (ads) { await p.evaluate(() => document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown', { button: 2, buttons: 2, bubbles: true }))); await p.waitForTimeout(500); }
 const label = `bow-${ads ? 'ads' : 'hip'}-${threshold < .9 ? 'partial' : 'full'}`;
 await capture(p, `${label}-ready`); const before = await actor(p);
 const samples = await record(p, { name: label, run: async () => { await shot(p, true); await wait(p, n => fpsPrototype.snapshot().rifle.chargeProgress >= n, threshold); await shot(p, false); } }, 550); report.samples[label] = samples;
 const recovery = samples.filter(x => x.weapon.animation?.bowRelease);
 const drawn = samples.filter(x => x.actor.rifle.phase === 'charging').at(-1)?.weapon;
 check(`${label} shot spends exactly one round`, (await actor(p)).rifle.magazine === before.rifle.magazine - 1 && (await actor(p)).stats.shots === before.stats.shots + 1);
 check(`${label} release preserves actual draw`, recovery.length > 0 && drawn && recovery[0].weapon.animation.drawProgress <= drawn.animation.drawProgress + .12 && recovery[0].weapon.animation.bowRelease.drawProgress <= drawn.animation.drawProgress + .12);
 check(`${label} arrow hides and returns`, recovery.some(x => x.weapon.animation.arrowVisible === false) && samples.some(x => x.weapon.animation.arrowVisible === true && !x.weapon.animation.bowRelease));
 check(`${label} view remains fixed`, stableView(samples));
 if (ads) await p.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true })));
}
async function throwWeapon(p, id, online = false) {
 await select(p, id, online); const label = `${online ? 'online' : 'hip'}-${id}`; await capture(p, `${label}-ready`);
 const before = await actor(p), oldIds = new Set((await state(p)).projectiles.map(x => x.id));
 const samples = await record(p, { name: label, run: async () => { await shot(p, true); await shot(p, false); } }, 1000); report.samples[label] = samples;
 const prep = samples.filter(x => x.actor.rifle.phase === 'throwing' && !x.actor.rifle.throwReleased);
 const launched = samples.filter(x => x.actor.rifle.throwReleased);
 check(`${label} prepares before spending or spawning`, prep.length > 0 && prep.every(x => x.actor.rifle.magazine === before.rifle.magazine && x.actor.stats.shots === before.stats.shots && !x.projectiles.some(v => v.weaponId === id && !oldIds.has(v.id))));
 check(`${label} releases exactly once`, launched.some(x => x.actor.rifle.magazine === before.rifle.magazine - 1 && x.actor.stats.shots === before.stats.shots + 1 && x.projectiles.some(v => v.weaponId === id && !oldIds.has(v.id))));
 const poses = samples.filter(x => x.actor.rifle.phase === 'throwing').map(x => x.weapon.parts?.action_pivot?.position).filter(Boolean);
 check(`${label} action pivot moves`, poses.length > 2 && poses.some(v => Math.hypot(...v.map((n, i) => n - poses[0][i])) > .01));
 check(`${label} view remains fixed`, stableView(samples));
}
try {
 const p = await open('fps-prototype'); await p.getByRole('button', { name: '사격장 들어가기', exact: true }).click(); await wait(p, () => fpsPrototype.locked);
 for (const id of ['bow', 'ricochet_disc', 'lob_bomb']) { await select(p, id); await capture(p, `${id}-ready`); }
 await select(p, 'bow'); await sensitivity(p, false); await sensitivity(p, true);
 for (const threshold of [.3, .99]) for (const ads of [false, true]) await bow(p, threshold, ads);
 for (const id of ['ricochet_disc', 'lob_bomb']) {
  await throwWeapon(p, id);
  await select(p, id); const before = await actor(p);
  await shot(p, true);
  await wait(p, () => fpsPrototype.snapshot().rifle.phase === 'throwing' && !fpsPrototype.snapshot().rifle.throwReleased);
  await p.keyboard.press('Escape'); await shot(p, false);
  await wait(p, () => fpsPrototype.mode === 'pause'); await p.waitForTimeout(300); const after = await actor(p);
  check(`${id} immediate pause cancels without spending`, after.rifle.magazine === before.rifle.magazine && after.stats.shots === before.stats.shots);
 }
 check('all V2 asset responses succeeded', ['bow', 'ricochet_disc', 'lob_bomb'].every(id => report.assets.some(a => a.url.includes(`dongle-${id}-v2.glb`) && a.status === 200)));
 if (process.env.FPS_REMODEL_ONLINE === '1') {
  const a = await open('fps-online'), b = await open('fps-online');
  await a.locator('[name=name]').fill('Remodel A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click(); await wait(a, () => fpsOnline.mode === 'waiting');
  await b.locator('[name=name]').fill('Remodel B'); await b.locator('[name=code]').fill((await state(a)).roomCode); await b.getByRole('button', { name: '참가하기', exact: true }).click();
  for (const q of [a, b]) { await wait(q, () => fpsOnline.mode === 'ready'); await q.bringToFront(); await q.getByRole('button', { name: '대전 들어가기', exact: true }).click(); await wait(q, () => fpsOnline.locked); }
  const idA = await a.evaluate(() => fpsOnline.playerId);
  for (const id of ['ricochet_disc', 'lob_bomb']) {
   await b.evaluate(id => { window.__observerFrames = []; window.__observerRecording = true; const tick = () => { if (!window.__observerRecording) return; const s = fpsOnline.snapshot(); window.__observerFrames.push({ actor: s.players.find(p => p.id === id)?.actor, model: fpsOnline.weapon().remote.find(p => p.id === id), projectiles: s.projectiles }); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }, idA);
   await throwWeapon(a, id, true);
   const observed = await b.evaluate(() => { window.__observerRecording = false; return window.__observerFrames; }); report.samples[`observer-${id}`] = observed;
   check(`observer receives ${id} preparation and release`, observed.some(s => s.actor?.rifle.phase === 'throwing' && !s.actor.rifle.throwReleased) && observed.some(s => s.actor?.rifle.throwReleased && s.projectiles.some(p => p.weaponId === id && p.actorId === idA)));
   check(`observer samples ${id} action pose`, observed.some(s => s.model?.parts?.action_pivot?.position.some(v => Math.abs(v) > .01)));
  }
  for (const q of [a, b]) { await q.bringToFront(); if (await q.evaluate(() => fpsOnline.mode === 'playing')) await q.keyboard.press('Escape'); await q.getByRole('button', { name: '방 나가기', exact: true }).click(); await wait(q, () => fpsOnline.mode === 'lobby'); }
  check('both clients leave to lobby', true);
 }
 check('no browser or HTTP errors', report.errors.length === 0); report.passed = true;
} catch (error) {
 report.failure = error.stack; process.exitCode = 1;
 report.failureState = await Promise.all(pages.filter(p => !p.isClosed()).map(p => p.evaluate(() => { const a = window.fpsOnline || window.fpsPrototype; return a ? { state: a.snapshot(), weapon: a.weapon(), view: a.view(), mode: a.mode } : null; }).catch(() => null)));
 for (const [i, p] of pages.entries()) if (!p.isClosed()) await capture(p, `failure-${i}`).catch(() => {});
} finally {
 await writeFile(resolve(output, 'remodel-check.json'), JSON.stringify(report, null, 2));
 for (const browser of browsers) await browser.close().catch(() => {});
 console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, errors: report.errors, failure: report.failure }, null, 2));
}
