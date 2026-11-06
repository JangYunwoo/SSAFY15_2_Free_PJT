import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.PLAYWRIGHT_MODULE || 'C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
const { chromium } = await import(isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const base = process.env.FPS_CONTACT_URL || 'http://127.0.0.1:5279';
const output = resolve(process.env.FPS_CONTACT_OUTPUT || '../docs/evidence/fps-contact-20261103/attempt');
await mkdir(output, { recursive: true });
const report = { passed: false, method: 'Two isolated Chromium processes, real room service and DOM controls, native keyboard and mouse input. DEV snapshots are read only. Screenshots require visual review.', checks: [], errors: [], samples: {} };
const browsers = [], pages = [];
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log('PASS', name); };
const wait = (p, fn, arg, timeout = 30000) => p.waitForFunction(fn, arg, { timeout, polling: 15 });
const state = p => p.evaluate(() => (window.fpsOnline || window.fpsPrototype).snapshot());
const actor = p => p.evaluate(() => { const a = window.fpsOnline || window.fpsPrototype, s = a.snapshot(); return window.fpsOnline ? s.players.find(x => x.id === a.playerId).actor : s; });
const shot = (p, down) => down ? p.mouse.down() : p.mouse.up();
const capture = (p, name) => p.screenshot({ path: resolve(output, `${name}.png`) });
async function open(entry, reducedMotion = false) {
 const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH, args: ['--no-proxy-server'] }); browsers.push(browser);
 const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
 const p = await context.newPage(); pages.push(p);
 p.setDefaultTimeout(30000);
 p.on('pageerror', e => report.errors.push(`page: ${e.message}`));
 p.on('console', m => { if (m.type() === 'error') report.errors.push(`console: ${m.text()}`); });
 p.on('response', r => { if (r.status() >= 400) report.errors.push(`HTTP ${r.status()} ${r.url()}`); });
 await p.goto(`${base}/${entry}.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
 await wait(p, () => !!(window.fpsOnline || window.fpsPrototype), null, 60000); return p;
}
async function record(p, label, action, duration = 1300) {
 const cdp = await p.context().newCDPSession(p), writes = []; let frame = 0;
 cdp.on('Page.screencastFrame', e => { writes.push(writeFile(resolve(output, `${label}-${String(frame++).padStart(3, '0')}.jpg`), Buffer.from(e.data, 'base64'))); cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}); });
 await p.evaluate(() => { window.__contactSamples = []; window.__contactRecording = true; const tick = () => { if (!window.__contactRecording) return; const a = window.fpsOnline || window.fpsPrototype; window.__contactSamples.push({ view: a.view(), weapon: a.weapon(), state: a.snapshot() }); requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
 await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 70, everyNthFrame: 12, maxWidth: 960, maxHeight: 540 });
 try { await action(); await p.waitForTimeout(duration); } finally { await cdp.send('Page.stopScreencast'); await Promise.all(writes); await cdp.detach(); }
 const samples = await p.evaluate(() => { window.__contactRecording = false; return window.__contactSamples; });
 report.samples[label] = samples;
 check(`${label} captured rendered frames`, frame > 2 && samples.length > 2);
 return samples;
}
async function sensitivity(p, ads) {
 if (ads) { await p.mouse.down({ button: 'right' }); await p.waitForTimeout(700); }
 const mouse = p._contactMouse || { x: 640, y: 360 };
 await p.mouse.move(mouse.x, mouse.y); await p.waitForTimeout(100);
 const before = await p.evaluate(() => fpsPrototype.view()); mouse.x += 12; mouse.y += 8; p._contactMouse = mouse;
 await p.mouse.move(mouse.x, mouse.y); await p.waitForTimeout(100);
 const after = await p.evaluate(() => ({ view: fpsPrototype.view(), fov: fpsPrototype.weapon().camera.fov }));
 const gain = ads ? .0013 : .002;
 check(`${ads ? 'bow ADS' : 'hip'} native mouse gain and FOV`, Math.abs(after.view.yaw - before.yaw + 12 * gain) < .001 && Math.abs(after.view.pitch - before.pitch + 8 * gain) < .001 && Math.abs(after.fov - (ads ? 62 : 78)) < .01);
 if (ads) { await p.mouse.up({ button: 'right' }); await p.waitForTimeout(700); }
}
const xyz = v => Array.isArray(v) ? v : [v.x, v.y, v.z];
const displacement = (a, b) => Math.hypot(...xyz(a).map((v, i) => v - xyz(b)[i]));
const fixedView = samples => { const v = samples[0]?.view; return v && samples.every(x => Math.abs(x.view.yaw-v.yaw) < 1e-6 && Math.abs(x.view.pitch-v.pitch) < 1e-6 && Math.abs(x.weapon.camera.fov-samples[0].weapon.camera.fov) < 1e-6); };
async function look(p, yaw, pitch) {
 for (let i = 0; i < 60; i++) {
  const v = await p.evaluate(() => (window.fpsOnline || window.fpsPrototype).view());
  const dyaw = Math.atan2(Math.sin(yaw - v.yaw), Math.cos(yaw - v.yaw)), dpitch = pitch - v.pitch;
  if (Math.abs(dyaw) < .003 && Math.abs(dpitch) < .003) return;
  const dx = Math.round(Math.max(-40, Math.min(40, -dyaw / .002))), dy = Math.round(Math.max(-40, Math.min(40, -dpitch / .002)));
  const mouse = p._contactMouse || { x: 640, y: 360 }; mouse.x += dx; mouse.y += dy; p._contactMouse = mouse;
  await p.mouse.move(mouse.x, mouse.y);
  await p.evaluate(() => new Promise(requestAnimationFrame));
 }
 throw Error(`Could not aim at ${yaw}, ${pitch}`);
}
async function select(p, id, online = false) {
 await p.bringToFront();
 if (await p.evaluate(() => (window.fpsOnline || window.fpsPrototype).mode === 'playing')) await p.keyboard.press('Escape');
 await wait(p, () => (window.fpsOnline || window.fpsPrototype).mode === 'pause');
 await p.locator(`[data-weapon-choice="${id}"]`).click();
 await p.getByRole('button', { name: online ? '계속 대전하기' : '계속 연습하기', exact: true }).click();
 await wait(p, id => { const a = window.fpsOnline || window.fpsPrototype, s = a.snapshot(), x = window.fpsOnline ? s.players.find(p => p.id === a.playerId)?.actor : s; return a.locked && x?.rifle.weaponId === id && x.rifle.phase === 'ready' && a.weapon().weaponId === id; }, id);
 await p.waitForTimeout(500);
}
async function cancel(p, online = false) {
 const before = await actor(p); await shot(p, true);
 await wait(p, () => { const a = window.fpsOnline || window.fpsPrototype, s = a.snapshot(); return (window.fpsOnline ? s.players.find(p => p.id === a.playerId).actor : s).rifle.phase === 'charging'; });
 await p.keyboard.press('Escape'); await wait(p, () => (window.fpsOnline || window.fpsPrototype).mode === 'pause');
 await shot(p, false); await p.waitForTimeout(250);
 const after = await actor(p);
 check(`${online ? 'online' : 'offline'} pause cancels charge without a shot`, after.rifle.magazine === before.rifle.magazine && after.stats.shots === before.stats.shots);
 await p.getByRole('button', { name: online ? '계속 대전하기' : '계속 연습하기', exact: true }).click();
 await wait(p, () => (window.fpsOnline || window.fpsPrototype).locked);
}
async function launch(p, id, charge = .99) {
 await shot(p, true); if (id === 'bow') await wait(p, charge => { const a = window.fpsOnline || window.fpsPrototype, s = a.snapshot(); return (window.fpsOnline ? s.players.find(p => p.id === a.playerId).actor : s).rifle.chargeProgress >= charge; }, charge);
 await shot(p, false);
 await wait(p, id => (window.fpsOnline || window.fpsPrototype).snapshot().projectiles?.some(x => x.weaponId === id), id, 3000);
 return (await state(p)).projectiles.find(x => x.weaponId === id);
}
try {
 const p = await open('fps-prototype');
 await p.getByRole('button', { name: '사격장 들어가기', exact: true }).click(); await wait(p, () => fpsPrototype.locked);
 for (const id of ['bow', 'ricochet_disc', 'lob_bomb']) { await select(p, id); check(`${id} model loaded`, (await p.evaluate(() => fpsPrototype.weapon())).weaponId === id); await capture(p, `offline-${id}-model`); }
 await select(p, 'bow'); await sensitivity(p, false); await sensitivity(p, true); await cancel(p); await look(p, 0, .06);
 const before = await actor(p); await shot(p, true);
 await wait(p, () => fpsPrototype.snapshot().rifle.phase === 'charging'); await capture(p, 'bow-charge-start');
 await wait(p, () => fpsPrototype.snapshot().rifle.chargeProgress >= .4); await capture(p, 'bow-charge-half');
 await wait(p, () => fpsPrototype.snapshot().rifle.chargeProgress >= .99); await capture(p, 'bow-charge-full');
 const charged = await actor(p);
 check('bow charge preserves ammunition and shots', charged.rifle.magazine === before.rifle.magazine && charged.stats.shots === before.stats.shots);
 check('bow charge progress UI exists', await p.locator('[data-charge]').count() > 0 && await p.locator('[data-charge]').isVisible());
 const targetBefore = (await state(p)).targets.find(x => x.z === -8);
 await shot(p, false); await wait(p, () => fpsPrototype.snapshot().projectiles?.some(x => x.weaponId === 'bow'), null, 3000);
 const arrow = (await state(p)).projectiles.find(x => x.weaponId === 'bow'); report.samples.arrow = arrow;
 const speed = Math.hypot(arrow.velocity.x, arrow.velocity.y, arrow.velocity.z);
 check('fully charged arrow has physical flight speed', speed >= 18 && speed <= 42.1);
 check('arrow launch does not instantly damage target', (await state(p)).targets.find(x => x.id === targetBefore.id).hp === targetBefore.hp);
 await capture(p, 'bow-release-flight');
 await wait(p, id => fpsPrototype.snapshot().targets.find(x => x.id === id).hp < fpsPrototype.snapshot().targets.find(x => x.id === id).maxHp, targetBefore.id, 3000);
 check('arrow reaches the target after flight', true);
 await select(p, 'ricochet_disc'); await look(p, -Math.PI / 2, 0);
 let disc; const discFrames = await record(p, 'disc-bounce', async () => { disc = await launch(p, 'ricochet_disc'); check('disc initially travels east', disc.velocity.x > 0); await wait(p, id => fpsPrototype.snapshot().projectiles?.some(x => x.id === id && x.velocity.x < 0), disc.id, 5000); check('disc reflects from east wall', true); }, 500); check('disc contact leaves camera fixed', fixedView(discFrames));
 const bounce = discFrames.flatMap(x => x.weapon.projectiles.effects).find(x => x.type === 'bounce');
 check('east wall cue carries incoming direction and opposing surface normal', bounce && bounce.incoming[0] > .9 && bounce.normal[0] < -.9);
 await select(p, 'lob_bomb'); await look(p, 0, 0);
 await p.keyboard.down('KeyW'); await wait(p, () => fpsPrototype.snapshot().player.z <= 1.3, null, 10000); await p.keyboard.up('KeyW'); await look(p, 0, 0);
 await wait(p, id => fpsPrototype.snapshot().targets.find(x => x.id === id)?.alive, targetBefore.id, 15000);
 const hp = (await state(p)).targets.find(x => x.id === targetBefore.id).hp;
 const bombFrames = await record(p, 'bomb-explosion', async () => { await launch(p, 'lob_bomb'); await p.waitForTimeout(650); check('bomb contact does not cause immediate damage', (await state(p)).targets.find(x => x.id === targetBefore.id).hp === hp); await wait(p, ({ id, hp }) => fpsPrototype.snapshot().targets.find(x => x.id === id).hp < hp, { id: targetBefore.id, hp }, 3000); check('bomb damages target after fuse', true); }, 1000); check('bomb effect leaves camera fixed', fixedView(bombFrames));
 const explosion = bombFrames.flatMap(x => x.weapon.projectiles.effects).filter(x => x.type === 'explosion');
 check('explosion shows flash, fire and later smoke', explosion.some(x => x.phase === 'flash' && x.layers.includes('flash') && x.layers.includes('fire')) && explosion.some(x => x.phase === 'smoke' && x.layers.includes('smoke')));
 await select(p, 'bow'); await look(p, -Math.PI / 2, 0);
 await p.keyboard.down('KeyW'); await wait(p, () => fpsPrototype.snapshot().player.x > 14, null, 8000); await p.keyboard.up('KeyW');
 for (const [label, yaw] of [['head-on', -Math.PI / 2], ['oblique', -1.1]]) {
  await look(p, yaw, .03); const before = (await p.evaluate(() => fpsPrototype.weapon().projectiles.embedded)).map(x => x.id);
  const frames = await record(p, `wall-${label}`, async () => { await launch(p, 'bow'); await wait(p, before => fpsPrototype.weapon().projectiles.embedded?.some(x => !x.targetType && !before.includes(x.id)), before, 4000); }, 300);
  check(`${label} wall impact leaves camera fixed`, fixedView(frames)); await capture(p, `wall-${label}-near`);
  const wallArrow = (await p.evaluate(() => fpsPrototype.weapon().projectiles.embedded)).find(x => !x.targetType && !before.includes(x.id));
  await p.keyboard.down('KeyA'); await p.waitForTimeout(450); await p.keyboard.up('KeyA');
  const viewer = (await state(p)).player, vx = wallArrow.contact.x - viewer.x, vz = wallArrow.contact.z - viewer.z;
  await look(p, Math.atan2(-vx, -vz), Math.atan2(wallArrow.contact.y - viewer.y - viewer.eyeHeight, Math.hypot(vx, vz)));
  await capture(p, `wall-${label}-side`);
 }
 await look(p, 0, 0); await p.keyboard.down('KeyW'); await wait(p, () => fpsPrototype.snapshot().player.z < -15, null, 8000); await p.keyboard.up('KeyW');
 await select(p, 'ricochet_disc'); await look(p, -.8, 0);
 await record(p, 'disc-near-corner', async () => { await launch(p, 'ricochet_disc'); await wait(p, () => fpsPrototype.weapon().projectiles.effects?.some(x => x.type === 'bounce'), null, 4000); }, 400);
 await select(p, 'lob_bomb'); await look(p, -1.1, -.7);
 await record(p, 'bomb-near', async () => { await launch(p, 'lob_bomb'); await wait(p, () => fpsPrototype.weapon().projectiles.effects?.some(x => x.type === 'explosion'), null, 4000); }, 1100);
 await browsers[0].close();
 const reduced = await open('fps-prototype', true);
 await reduced.getByRole('button', { name: '사격장 들어가기', exact: true }).click(); await wait(reduced, () => fpsPrototype.locked);
 await select(reduced, 'lob_bomb'); await look(reduced, 0, -.7);
 const reducedFrames = await record(reduced, 'reduced-bomb', async () => { await launch(reduced, 'lob_bomb'); await wait(reduced, () => fpsPrototype.weapon().projectiles.effects?.some(x => x.type === 'explosion'), null, 5000); }, 700);
 check('reduced motion explosion leaves camera fixed', fixedView(reducedFrames));
 const reducedEffects = reducedFrames.flatMap(x => x.weapon.projectiles.effects).filter(x => x.type === 'explosion');
 check('reduced motion keeps static smoke without flash, fire or debris', reducedEffects.length > 2 && reducedEffects.every(x => x.layers.includes('smoke') && !x.layers.some(name => ['flash', 'fire', 'debris'].includes(name)) && displacement(x.position, reducedEffects[0].position) < 1e-6)); await reduced.context().browser().close();
 const a = await open('fps-online'), b = await open('fps-online');
 await a.locator('[name=name]').fill('투사체 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click(); await wait(a, () => fpsOnline.mode === 'waiting');
 await b.locator('[name=name]').fill('투사체 B'); await b.locator('[name=code]').fill((await state(a)).roomCode); await b.getByRole('button', { name: '참가하기', exact: true }).click();
 for (const q of [a, b]) { await wait(q, () => fpsOnline.mode === 'ready'); await q.bringToFront(); await q.getByRole('button', { name: '대전 들어가기', exact: true }).click(); await wait(q, () => fpsOnline.locked); }
 await a.bringToFront();
 await select(a, 'bow', true); await cancel(a, true);
 await look(a, 0, 0); await a.keyboard.down('KeyW'); await wait(a, () => fpsOnline.snapshot().players.find(x => x.id === fpsOnline.playerId).actor.player.z < -2, null, 8000); await a.keyboard.up('KeyW');
 const room = await state(a), myId = await a.evaluate(() => fpsOnline.playerId), peer = room.players.find(x => x.id !== myId), me = room.players.find(x => x.id === myId);
 const dx = peer.actor.player.x - me.actor.player.x, dz = peer.actor.player.z - me.actor.player.z, dist = Math.hypot(dx, dz);
 await look(a, Math.atan2(-dx, -dz), Math.atan2(peer.actor.player.y + 1 - (me.actor.player.y + me.actor.player.eyeHeight), dist) + .5 * 12 * dist / (42 * 42));
 const hpBefore = peer.hp, life = peer.lifeId;
 const partialSpeed = 18 + 24 * .45;
 await look(a, Math.atan2(-dx, -dz), Math.atan2(peer.actor.player.y + 1 - (me.actor.player.y + me.actor.player.eyeHeight), dist) + .5 * 12 * dist / (partialSpeed * partialSpeed));
 const onlineArrow = await launch(a, 'bow', .35);
 check('online launch does not instantly damage peer', (await state(a)).players.find(x => x.id === peer.id).hp === hpBefore);
 await wait(b, id => fpsOnline.snapshot().projectiles?.some(x => x.id === id), onlineArrow.id, 3000);
 await wait(a, ({ id, hp }) => { const x = fpsOnline.snapshot().players.find(p => p.id === id); return x.hp > 0 && x.hp < hp; }, { id: peer.id, hp: hpBefore }, 5000);
 await wait(a, id => fpsOnline.weapon().projectiles.embedded?.some(x => x.targetType === 'player' && x.targetId === id), peer.id, 3000);
 const embedded = await a.evaluate(id => fpsOnline.weapon().projectiles.embedded.find(x => x.targetId === id), peer.id);
 report.samples.onlineEmbedded = embedded; await capture(a, 'online-embedded-before');
 await b.bringToFront(); await b.keyboard.down('KeyW'); await b.waitForTimeout(350); await b.keyboard.up('KeyW');
 await a.bringToFront(); await a.waitForTimeout(250);
 const translated = await a.evaluate(id => fpsOnline.weapon().projectiles.embedded.find(x => x.id === id), embedded.id);
 check('embedded arrow moves with victim', translated && displacement(embedded.tip, translated.tip) > .3);
 await b.bringToFront(); await b.mouse.move(700, 360); await b.mouse.move(800, 360); await b.keyboard.down('KeyC'); await b.waitForTimeout(400);
 await a.bringToFront();
 await wait(a, id => fpsOnline.weapon().projectiles.embedded?.some(x => x.id === id), embedded.id, 2000);
 const moved = await a.evaluate(id => fpsOnline.weapon().projectiles.embedded.find(x => x.id === id), embedded.id);
 report.samples.onlineEmbeddedMoved = moved; await capture(a, 'online-embedded-move-turn-crouch');
 check('embedded arrow remains attached after victim turns and crouches', !!moved && displacement(translated.tip, moved.tip) > .05);
 await b.keyboard.up('KeyC'); await b.waitForTimeout(150);
 const current = await state(a), attacker = current.players.find(x => x.id === myId), victim = current.players.find(x => x.id === peer.id);
 const x = victim.actor.player.x - attacker.actor.player.x, z = victim.actor.player.z - attacker.actor.player.z, distance = Math.hypot(x,z);
 await look(a, Math.atan2(-x, -z), Math.atan2(victim.actor.player.y + 1 - (attacker.actor.player.y + attacker.actor.player.eyeHeight), distance) + .5 * 12 * distance / (42 * 42));
 await launch(a, 'bow');
 await wait(b, id => fpsOnline.snapshot().players.find(x => x.id === id).hp === 0, peer.id, 5000);
 await wait(a, id => !fpsOnline.weapon().projectiles.embedded?.some(x => x.targetType === 'player' && x.targetId === id), peer.id, 3000);
 check('death clears victim arrows', true); await capture(a, 'online-embedded-death-cleanup');
 await wait(b, ({ id, life }) => { const p = fpsOnline.snapshot().players.find(x => x.id === id); return p.lifeId > life && p.hp === 100; }, { id: peer.id, life }, 15000);
 check('respawn does not restore prior-life arrows', !(await a.evaluate(id => fpsOnline.weapon().projectiles.embedded.some(x => x.targetType === 'player' && x.targetId === id), peer.id)));
 await capture(a, 'online-embedded-respawn-cleanup');
 for (const id of ['ricochet_disc', 'lob_bomb']) {
  await select(a, id, true); check(`server accepts ${id} selection`, (await actor(a)).rifle.weaponId === id);
  const flying = await launch(a, id);
  await wait(b, projectileId => fpsOnline.snapshot().projectiles?.some(x => x.id === projectileId), flying.id, 3000);
  check(`both clients receive the same ${id} flight`, true);
  await capture(a, `online-${id}-local`); await capture(b, `online-${id}-observer`);
 }
 for (const q of [a, b]) { await q.bringToFront(); if (await q.evaluate(() => fpsOnline.mode === 'playing')) { await q.keyboard.press('Escape'); await wait(q, () => fpsOnline.mode === 'pause'); } await q.getByRole('button', { name: '방 나가기', exact: true }).click(); await wait(q, () => fpsOnline.mode === 'lobby'); }
 check('both players leave the waiting room', true); check('no browser or HTTP errors', report.errors.length === 0); report.passed = true;
} catch (error) {
 report.failure = error.stack; process.exitCode = 1;
 report.failureState = await Promise.all(pages.filter(p => !p.isClosed()).map(p => p.evaluate(() => { const a = window.fpsOnline || window.fpsPrototype; return a ? { state: a.snapshot(), weapon: a.weapon(), view: a.view(), mode: a.mode } : null; }).catch(() => null)));
 for (const [i, p] of pages.entries()) if (!p.isClosed()) await capture(p, `failure-${i}`).catch(() => {});
} finally {
 await writeFile(resolve(output, 'contact-check.json'), JSON.stringify(report, null, 2));
 for (const browser of browsers) await browser.close().catch(() => {});
 console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, errors: report.errors, failure: report.failure }, null, 2));
}


