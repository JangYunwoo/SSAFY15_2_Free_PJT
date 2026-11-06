import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.PLAYWRIGHT_MODULE || 'C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
const { chromium } = await import(isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const base = process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5279';
const root = resolve(import.meta.dirname, '../../docs/evidence/fps-impact-20261103');
const ids = ['laser_smg', 'laser_rifle', 'laser_lmg'];
const browsers = [], pages = [];
const report = { passed: false, timestamp: new Date().toISOString(), method: 'Independent Chrome processes, UI and synthetic isolated mouse and keyboard input, read-only DEV hooks. Captures require visual review. No state or clock injection. Hardware gamepad and audio are untested.', checks: [], errors: [], samples: {} };
for (const area of ['game', 'online']) await mkdir(resolve(root, area), { recursive: true });
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log('PASS', name); };
const wait = (p, fn, arg, timeout = 30000) => p.waitForFunction(fn, arg, { timeout, polling: 15 });
const beams = row => row.shots.continuousBeams || [];
const impacts = row => row.shots.continuousImpacts || [];
const point = p => Array.isArray(p) ? p : p && [p.x, p.y, p.z];
const distance = (a, b) => { a = point(a); b = point(b); return a && b && a.length === 3 && b.length === 3 && [...a, ...b].every(Number.isFinite) ? Math.hypot(...a.map((x, i) => x - b[i])) : Infinity; };
async function open(entry, area) {
 const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH, args: ['--no-proxy-server'] }); browsers.push(browser);
 const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
 await context.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
 const p = await context.newPage(); pages.push({ p, area });
 p.on('pageerror', e => report.errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
 await p.goto(`${base}/${entry}.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
 await wait(p, () => !!(window.fpsOnline || window.fpsPrototype), null, 60000); return p;
}
async function mouse(p, button, down) { await p.evaluate(({ button, down }) => (down ? document.querySelector('canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button, buttons: down ? (button === 2 ? 2 : 1) : 0, bubbles: true })), { button, down }); }
async function turn(p, dx, dy) { await p.evaluate(({ dx, dy }) => document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: dx, movementY: dy })), { dx, dy }); }
async function look(p, yaw, pitch) {
 for (let i = 0; i < 30; i++) {
  const v = await p.evaluate(() => (window.fpsOnline || window.fpsPrototype).view());
  const dyaw = Math.atan2(Math.sin(yaw - v.yaw), Math.cos(yaw - v.yaw)), dpitch = pitch - v.pitch;
  if (Math.abs(dyaw) < .003 && Math.abs(dpitch) < .003) return;
  await turn(p, Math.max(-40, Math.min(40, -dyaw / .002)), Math.max(-40, Math.min(40, -dpitch / .002)));
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
 }
 throw Error(`Could not aim at ${yaw}, ${pitch}`);
}
async function menu(p, id, online = false) {
 await p.keyboard.press('Escape'); await wait(p, () => (window.fpsOnline || window.fpsPrototype).mode === 'pause');
 await p.locator(`[data-weapon-choice="${id}"]`).click(); await p.getByRole('button', { name: online ? '계속 대전하기' : '계속 연습하기', exact: true }).click();
 await wait(p, id => { const app = window.fpsOnline || window.fpsPrototype, s = app.snapshot(), a = window.fpsOnline ? s.players.find(x => x.id === app.playerId)?.actor : s; return a?.rifle.weaponId === id && a.rifle.phase === 'ready' && app.weapon().weaponId === id; }, id);
}
async function record(p, ms) { await p.evaluate(ms => { window.__impactRows = []; window.__impactDone = false; const start = performance.now(); function frame(t) { const app = window.fpsOnline || window.fpsPrototype; window.__impactRows.push({ t: t - start, shots: structuredClone(app.weapon().shots || {}) }); if (t - start < ms) requestAnimationFrame(frame); else window.__impactDone = true; } requestAnimationFrame(frame); }, ms); }
async function rows(p) { await wait(p, () => window.__impactDone, null, 10000); return p.evaluate(() => window.__impactRows); }
function validImpact(i, b, kind) {
 const n = point(i.normal), e = point(i.endpoint), pos = point(i.position);
 return i.kind === kind && i.actorId === b.actorId && i.weaponId === b.weaponId && i.source === b.source && n?.length === 3 && n.every(Number.isFinite) && Math.abs(Math.hypot(...n) - 1) < .01 && e?.length === 3 && pos?.length === 3 && distance(e, b.endpoint) < .005 && distance(pos, e.map((x, j) => x + .003 * n[j])) < .005 && i.sparkCount === 6 && i.smokeCount === 2 && i.hotspotSize > 0 && i.reducedMotion === false;
}
function inspect(label, data, id, source, kind = 'surface') {
 const active = data.filter(r => beams(r).some(b => b.weaponId === id && b.source === source && b.contact?.kind === kind));
 check(`${label} has sampled ${kind} beams`, active.length > 2);
 check(`${label} every contact matches current beam`, active.every(r => { const bs = beams(r).filter(b => b.weaponId === id && b.source === source && b.contact?.kind === kind); return bs.every(b => { const found = impacts(r).filter(i => i.actorId === b.actorId); return found.length === 1 && validImpact(found[0], b, kind); }) && new Set(impacts(r).map(i => i.actorId)).size === impacts(r).length && r.shots.continuousImpactCounts?.hotspots > 0 && r.shots.continuousImpactCounts?.sparks > 0 && r.shots.continuousImpactCounts?.wisps > 0; }));
 return active.map(r => impacts(r).find(i => i.weaponId === id && i.source === source && i.kind === kind));
}
async function clearCheck(p, label, limit) {
 const data = await rows(p); report.samples[label] = data;
 const clear = r => !beams(r).length && !impacts(r).length && Object.values(r.shots.continuousImpactCounts || {}).every(x => x === 0) && !!r.shots.continuousImpactCounts;
 const n = data.findIndex(clear); check(`${label} clears within ${limit}ms and stays clear`, n >= 0 && data[n].t <= limit && data.slice(n).every(clear));
}
async function wall(p, id, area, peer) {
 await look(p, .45, 0); await record(p, 900); if (peer) await record(peer, 900); await mouse(p, 0, true);
 await wait(p, id => (window.fpsOnline || window.fpsPrototype).weapon().shots.continuousImpacts?.some(i => i.weaponId === id && i.kind === 'surface'), id);
 for (let i = 0; i < 6; i++) { await turn(p, 20, 0); await p.waitForTimeout(100); }
 await p.screenshot({ path: resolve(root, area, `${id}-held-hip.png`) });
 if (peer) await peer.screenshot({ path: resolve(root, area, `${id}-observer-held-hip.png`) });
 const local = await rows(p); report.samples[`${area}-${id}`] = local; const anchors = inspect(`${area} ${id}`, local, id, 'local');
 check(`${area} ${id} impact tracks more than one metre`, anchors.some(i => distance(anchors[0].position, i.position) > 1));
 if (peer) { const remote = await rows(peer); report.samples[`observer-${id}`] = remote; const remoteAnchors = inspect(`observer ${id}`, remote, id, 'remote'); check(`observer ${id} impact moves`, remoteAnchors.some(i => distance(remoteAnchors[0].position, i.position) > 1)); }
 await record(p, 450); if (peer) await record(peer, 450); await mouse(p, 0, false);
 await clearCheck(p, `${area}-${id}-release`, 200); if (peer) await clearCheck(peer, `observer-${id}-release`, 300);
 await look(p, .45, .8); await mouse(p, 0, true);
 await wait(p, () => { const s = (window.fpsOnline || window.fpsPrototype).weapon().shots; return s.continuousBeams?.length === 1 && s.continuousBeams[0].contact?.kind === 'miss' && s.continuousImpacts?.length === 0; });
 check(`${area} ${id} sky miss retains beam without impact`, true);
 await look(p, .45, 0); await wait(p, () => (window.fpsOnline || window.fpsPrototype).weapon().shots.continuousImpacts?.some(i => i.kind === 'surface'));
 check(`${area} ${id} wall impact returns`, true); await mouse(p, 0, false);
}
async function lifecycle(p) {
 await menu(p, 'laser_smg'); await look(p, .45, 0); await mouse(p, 0, true);
 await wait(p, () => fpsPrototype.weapon().shots.continuousImpacts?.length > 0); await record(p, 350); await p.keyboard.press('KeyR'); await mouse(p, 0, false);
 await clearCheck(p, 'game-reload', 200);
}
try {
 const p = await open('fps-prototype', 'game'); await p.getByRole('button', { name: '사격장 들어가기', exact: true }).click(); await wait(p, () => fpsPrototype.locked);
 for (const id of ids) { await menu(p, id); await wall(p, id, 'game'); }
 await lifecycle(p); await browsers[0].close();
 const a = await open('fps-online', 'online'), b = await open('fps-online', 'online');
 await a.locator('[name=name]').fill('검증 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click(); await wait(a, () => fpsOnline.mode === 'waiting');
 await b.locator('[name=name]').fill('검증 B'); await b.locator('[name=code]').fill((await a.evaluate(() => fpsOnline.snapshot())).roomCode); await b.getByRole('button', { name: '참가하기', exact: true }).click();
 for (const q of [a, b]) { await wait(q, () => fpsOnline.mode === 'ready'); await q.bringToFront(); await q.getByRole('button', { name: '대전 들어가기', exact: true }).click(); await wait(q, () => fpsOnline.locked && fpsOnline.mode === 'playing'); }
 await a.bringToFront(); if (!await a.evaluate(() => fpsOnline.locked)) await a.getByRole('button', { name: '계속 대전하기', exact: true }).click();
 await b.keyboard.press('Escape'); await wait(b, () => !fpsOnline.locked && fpsOnline.mode === 'pause'); await a.bringToFront(); check('observer is unlocked', !await b.evaluate(() => fpsOnline.locked));
 await look(a, .45, 0);
 for (const id of ids) { await menu(a, id, true); await wall(a, id, 'online', b); }
 await menu(a, 'laser_smg', true); await look(a, 0, 0); const targetId = await b.evaluate(() => fpsOnline.playerId);
 await record(a, 300); await record(b, 300); await mouse(a, 0, true);
 await wait(a, targetId => fpsOnline.weapon().shots.continuousImpacts?.some(i => i.kind === 'victim' && i.contact?.targetId === targetId), targetId, 1500);
 await a.screenshot({ path: resolve(root, 'online', 'victim-local.png') }); await b.screenshot({ path: resolve(root, 'online', 'victim-observer.png') }); await mouse(a, 0, false);
 const local = await rows(a), remote = await rows(b); report.samples.victimLocal = local; report.samples.victimObserver = remote;
 const victim = local.flatMap(r => impacts(r).filter(i => i.kind === 'victim' && i.contact?.targetId === targetId).map(i => ({ i, b: beams(r).find(b => b.actorId === i.actorId) })));
 check('victim contact has target and valid geometry', victim.some(({ i, b }) => b && validImpact(i, b, 'victim')));
 check('no browser errors', report.errors.length === 0); report.passed = true;
} catch (e) { report.failure = e.stack; process.exitCode = 1; for (const [i, { p, area }] of pages.entries()) if (!p.isClosed()) await p.screenshot({ path: resolve(root, area, `failure-${Date.now()}-${i}.png`) }).catch(() => {}); }
finally { const output = JSON.stringify(report, null, 2); await writeFile(resolve(root, 'impact-check.json'), output); await writeFile(resolve(root, `impact-check-${Date.now()}.json`), output); for (const b of browsers) await b.close().catch(() => {}); console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, errors: report.errors, failure: report.failure })); }
