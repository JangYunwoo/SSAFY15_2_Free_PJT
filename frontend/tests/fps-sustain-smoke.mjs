import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.PLAYWRIGHT_MODULE || 'C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
const { chromium } = await import(isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const base = process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5279';
const root = resolve(import.meta.dirname, '../../docs/evidence/fps-sustain-20261103');
const ids = ['laser_smg', 'laser_rifle', 'laser_lmg'];
const browsers = [], pages = [];
let networkFault=false;
const report = { passed: false, timestamp: new Date().toISOString(), method: 'Independent Chrome processes, UI and synthetic isolated mouse and keyboard input, read-only DEV hooks. No state or clock injection. Hardware gamepad and audio are untested.', checks: [], errors: [], samples: {} };
for (const area of ['game', 'online']) await mkdir(resolve(root, area), { recursive: true });
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log('PASS', name); };
const wait = (p, fn, arg, timeout = 30000) => p.waitForFunction(fn, arg, { timeout, polling: 15 });
const actor = p => p.evaluate(() => { const app = window.fpsOnline || window.fpsPrototype, s = app.snapshot(); return window.fpsOnline ? s.players.find(x => x.id === app.playerId)?.actor : s; });
async function open(entry, area) {
 const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH, args: ['--no-proxy-server'] }); browsers.push(browser);
 const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
 await context.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
 const p = await context.newPage(); pages.push({ p, area });
 p.on('pageerror', e => report.errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') { if(networkFault&&/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_FAILED/.test(m.text()))(report.expectedNetworkErrors??=[]).push(m.text());else report.errors.push(m.text()); } });
 await p.goto(`${base}/${entry}.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
 await wait(p, () => !!(window.fpsOnline || window.fpsPrototype), null, 60000); return p;
}
async function mouse(p, button, down) { await p.evaluate(({ button, down }) => (down ? document.querySelector('canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button, buttons: down ? (button === 2 ? 2 : 1) : 0, bubbles: true })), { button, down }); }
async function turn(p, dx, dy) { await p.evaluate(({ dx, dy }) => document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: dx, movementY: dy })), { dx, dy }); }
async function ready(p, id) { await wait(p, id => { const app = window.fpsOnline || window.fpsPrototype, s = app.snapshot(), a = window.fpsOnline ? s.players.find(x => x.id === app.playerId)?.actor : s; return a?.rifle.weaponId === id && a.rifle.phase === 'ready' && app.weapon().weaponId === id; }, id); }
async function menu(p, id, online = false) { await p.keyboard.press('Escape'); await wait(p, () => (window.fpsOnline || window.fpsPrototype).mode === 'pause'); await p.locator(`[data-weapon-choice="${id}"]`).click(); await p.getByRole('button', { name: online ? '계속 대전하기' : '계속 연습하기', exact: true }).click(); await ready(p, id); }
async function record(p, ms) { await p.evaluate(ms => { window.__sustainRows = []; window.__sustainDone = false; const start = performance.now(); function frame(t) { const app = window.fpsOnline || window.fpsPrototype, w = app.weapon(), s = app.snapshot(), a = window.fpsOnline ? s.players.find(x => x.id === app.playerId)?.actor : s; window.__sustainRows.push({ t: t - start, shots: structuredClone(w.shots || {}), actor: structuredClone(a), view: structuredClone(app.view()), serverTick:s.tick, paused:s.pausedForReconnect, network:app.network?.(), players:s.players?.map(q=>({id:q.id,ack:q.ack,acceptedSeq:q.acceptedSeq,hp:q.hp,beam:q.actor.beam,weaponId:q.actor.weaponId,phase:q.actor.rifle.phase})) }); if (t - start < ms) requestAnimationFrame(frame); else window.__sustainDone = true; } requestAnimationFrame(frame); }, ms); }
async function rows(p) { await wait(p, () => window.__sustainDone, null, 10000); return p.evaluate(() => window.__sustainRows); }
const beams = row => row.shots.continuousBeams || [];
const point = p => Array.isArray(p) ? p : p && [p.x, p.y, p.z];
const distance = (a, b) => { a = point(a); b = point(b); return a && b ? Math.hypot(...a.map((x, i) => x - b[i])) : 0; };
function inspect(label, data, id, source) {
 const active = data.filter(r => beams(r).some(b => b.weaponId === id && (!source || b.source === source)));
 check(`${label} has continuous beam`, active.length > 2);
 const first = data.indexOf(active[0]), last = data.indexOf(active.at(-1));
 check(`${label} every active interval frame has one beam per actor`, data.slice(first, last + 1).every(r => { const b = beams(r).filter(x => x.weaponId === id && (!source || x.source === source)); return b.length === 1 && new Set(beams(r).map(x => x.actorId)).size === beams(r).length; }));
 check(`${label} no pulse trail for sustained weapon`, data.every(r => !(r.shots.beams || []).some(b => b.weaponId === id)));
 const paths = active.map(r => beams(r).find(b => b.weaponId === id && (!source || b.source === source)));
 check(`${label} endpoint follows turning`, paths.some(b => distance(paths[0].endpoint, b.endpoint) > 1));
 check(`${label} finite centered path`, paths.every(b => Number.isFinite(b.length) && b.length > 0 && point(b.start)?.every(Number.isFinite) && point(b.endpoint)?.every(Number.isFinite)));
}
async function releaseCheck(p, label, limit) {
 await record(p, 450); await mouse(p, 0, false); const data = await rows(p); report.samples[`${label}-release`] = data;
 const firstClear = data.findIndex(r => beams(r).length === 0);
 check(`${label} clears within ${limit}ms and stays clear`, firstClear >= 0 && data[firstClear].t <= limit && data.slice(firstClear).every(r => beams(r).length === 0));
}
async function hold(p, id, area, peer) {
 const before = (await actor(p)).rifle.magazine;
 await record(p, 1300); if (peer) await record(peer, 1300); await mouse(p, 0, true);
 await wait(p, id => (window.fpsOnline || window.fpsPrototype).weapon().shots.continuousBeams?.some(b => b.weaponId === id), id);
 for (let i = 0; i < 6; i++) { await turn(p, 24, i % 2 ? -8 : 12); await p.waitForTimeout(100); }
 await p.screenshot({path:resolve(root,area,`${id}-held-hip.png`)});
 await mouse(p, 2, true); await p.waitForTimeout(120); await p.screenshot({ path: resolve(root, area, `${id}-held-ads.png`) }); await mouse(p, 2, false);
 const local = await rows(p); report.samples[`${area}-${id}`] = local; inspect(`${area} ${id}`, local, id, 'local');
 check(`${area} ${id} fired`, (await actor(p)).rifle.magazine < before);
 if (peer) { const remote = await rows(peer); report.samples[`peer-${id}`] = remote; inspect(`peer ${id}`, remote, id, 'remote'); }
 if (peer) { await record(peer, 500); await releaseCheck(p, `${area}-${id}`, 100); const remote = await rows(peer); report.samples[`peer-${id}-release`] = remote; const n = remote.findIndex(r => beams(r).length === 0); check(`peer ${id} release clears within 200ms and stays clear`, n >= 0 && remote[n].t <= 200 && remote.slice(n).every(r => beams(r).length === 0)); }
 else await releaseCheck(p, `${area}-${id}`, 100);
}
async function stopEdge(p, id, key, online = false) {
 await menu(p, id, online); await mouse(p, 0, true); await wait(p, id => (window.fpsOnline || window.fpsPrototype).weapon().shots.continuousBeams?.some(b => b.weaponId === id), id);
 await record(p, 300); await p.keyboard.press(key); const data = await rows(p); await mouse(p, 0, false); report.samples[`${online ? 'online' : 'game'}-${id}-${key}`] = data;
 const n = data.findIndex(r => beams(r).length === 0); check(`${online ? 'online' : 'game'} ${key} stops beam`, n >= 0 && data[n].t <= 100 && data.slice(n).every(r => beams(r).length === 0));
 if (key === 'KeyR') {
  check(`${online ? 'online' : 'game'} reload actually started`, data.some(r=>r.actor.rifle.phase==='reloading'));
  await ready(p,id);check(`${online ? 'online' : 'game'} cell reload recovers`,(await actor(p)).rifle.magazine>0);
 }
 if (key === 'Escape') { await p.getByRole('button', { name: online ? '계속 대전하기' : '계속 연습하기', exact: true }).click(); }
}
try {
 const p = await open('fps-prototype', 'game'); await p.getByRole('button', { name: '사격장 들어가기', exact: true }).click(); await wait(p, () => fpsPrototype.locked);
 for (const id of ids) { await menu(p, id); await hold(p, id, 'game'); }
 for (const key of ['KeyR', 'KeyQ', 'KeyE', 'Escape']) await stopEdge(p, 'laser_smg', key);
 await menu(p, 'laser_smg'); await mouse(p, 0, true); await wait(p, () => fpsPrototype.snapshot().rifle.magazine === 0, null, 4000); await wait(p, () => !(fpsPrototype.weapon().shots.continuousBeams || []).length, null, 200); check('empty cell stops beam within four seconds', true); await mouse(p, 0, false);
 await menu(p, 'laser_carbine'); await record(p, 700); await mouse(p, 0, true); await p.waitForTimeout(40); await mouse(p, 0, false); const pulse = await rows(p); report.samples.pulse = pulse; check('pulse carbine retains transient beam', pulse.some(r => (r.shots.beams || []).some(b => b.weaponId === 'laser_carbine')) && pulse.every(r => beams(r).length === 0));
 for(const [width,height] of [[1280,720],[2560,1080],[390,844],[844,390],[768,1024]]){
  await p.setViewportSize({width,height});await menu(p,'laser_lmg');
  check(`held weapon HUD fits ${width}x${height}`,await p.locator('.fps-hud').evaluate(root=>{const boxes=['.fps-bottom-left','.fps-weapon'].map(s=>root.querySelector(s).getBoundingClientRect());return boxes.every(r=>r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight)&&boxes[0].right<=boxes[1].left&&document.documentElement.scrollWidth<=innerWidth;}));
  await p.screenshot({path:resolve(root,'game',`hud-${width}x${height}.png`)});
 }
 await browsers[0].close();
 const a = await open('fps-online', 'online'), b = await open('fps-online', 'online');
 await a.locator('[name=name]').fill('검증 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click(); await wait(a, () => fpsOnline.mode === 'waiting');
 await b.locator('[name=name]').fill('검증 B'); await b.locator('[name=code]').fill((await a.evaluate(() => fpsOnline.snapshot())).roomCode); await b.getByRole('button', { name: '참가하기', exact: true }).click();
 for (const q of [a, b]) { await wait(q, () => fpsOnline.mode === 'ready'); await q.bringToFront(); await q.getByRole('button', { name: '대전 들어가기', exact: true }).click(); await wait(q, () => fpsOnline.locked && fpsOnline.mode === 'playing'); }
 await a.bringToFront(); if (!await a.evaluate(() => fpsOnline.locked)) await a.getByRole('button', { name: '계속 대전하기', exact: true }).click();
 await b.keyboard.press('Escape'); await wait(b, () => !fpsOnline.locked && fpsOnline.mode === 'pause'); await a.bringToFront(); check('observer is unlocked', !await b.evaluate(() => fpsOnline.locked));
 for (const id of ids) { await menu(a, id, true); await hold(a, id, 'online', b); }
 for (const key of ['KeyR', 'KeyQ', 'KeyE']) await stopEdge(a, 'laser_smg', key, true);
 await menu(a,'laser_rifle',true);await mouse(a,0,true);await wait(a,()=>fpsOnline.weapon().shots.continuousBeams.length>0);await wait(b,()=>fpsOnline.weapon().shots.continuousBeams.some(x=>x.source==='remote'));
 networkFault=true;await b.route('**/fps-api/rooms/**/events',route=>route.abort('failed'));await b.reload({waitUntil:'domcontentloaded'});
 await wait(a,()=>fpsOnline.snapshot().pausedForReconnect||fpsOnline.mode!=='playing');
 await wait(a,()=>fpsOnline.weapon().shots.continuousBeams.length===0);check('peer disconnect stops local and remote room beams',true);await mouse(a,0,false);
 await b.unroute('**/fps-api/rooms/**/events');await b.reload({waitUntil:'domcontentloaded'});await wait(a,()=>!fpsOnline.snapshot().pausedForReconnect,undefined,15000);await a.waitForTimeout(100);networkFault=false;
 check('reconnect does not revive released beam',!(await a.evaluate(()=>fpsOnline.weapon().shots.continuousBeams.length)));
 check('no browser errors', report.errors.length === 0); report.passed = true;
} catch (e) { report.failure = e.stack; process.exitCode = 1; for (const [i, { p, area }] of pages.entries()) if (!p.isClosed()) await p.screenshot({ path: resolve(root, area, `failure-${Date.now()}-${i}.png`) }).catch(() => {}); }
finally { const output = JSON.stringify(report, null, 2); await writeFile(resolve(root, 'sustain-check.json'), output); await writeFile(resolve(root, `sustain-check-${Date.now()}.json`), output); for (const b of browsers) await b.close().catch(() => {}); console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, errors: report.errors, failure: report.failure })); }
