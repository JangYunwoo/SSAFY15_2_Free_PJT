import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5279';
const root = resolve(process.env.FPS_EXPANSION_OUTPUT || '../docs/evidence/fps-expansion-20261103');
const paths = { offline: resolve(root, 'offline'), online: resolve(root, 'online') };
await Promise.all(Object.values(paths).map(path => mkdir(path, { recursive: true })));
const weapons = {
  rifle: { key: 1, interval: .1 }, smg: { key: 2, interval: .08 }, pistol: { key: 3, interval: .22 },
  sniper: { key: 4, interval: 1.2, reload: 2.6, magazine: 3, reserve: 25 },
  shotgun: { key: 5, interval: .85, reload: 2.4, magazine: 8, reserve: 40 },
  whip: { key: 6, interval: .55, damage: 45 }, bat: { key: 7, interval: .8, damage: 65 },
  flamethrower: { key: 8, interval: .1, reload: 3, magazine: 100, reserve: 300 },
};
const browsers = [], pages = [];
const report = { passed: false, checks: [], errors: [], method: 'Independent Chromium processes, native UI and keyboard, synthetic relative mouse input, read-only game snapshots. No gameplay state injection.' };
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); console.log(`PASS ${name}`); };
const wait = (page, fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout, polling: 15 });
const state = page => page.evaluate(() => (window.fpsOnline || window.fpsPrototype).snapshot());
const weapon = page => page.evaluate(() => (window.fpsOnline || window.fpsPrototype).weapon());
const own = page => page.evaluate(() => { const s = fpsOnline.snapshot(); return s.players.find(p => p.id === fpsOnline.playerId); });
const actor = async page => (await page.evaluate(() => !!window.fpsOnline)) ? (await own(page)).actor : await state(page);
async function open(entry, area) {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => addEventListener('mousemove', e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true));
  const page = await context.newPage(); pages.push({ page, area });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
  await page.goto(`${base}/${entry}.html`);
  await wait(page, () => !!(window.fpsOnline || window.fpsPrototype));
  return page;
}
async function mouse(page, button, down) {
  await page.evaluate(({ button, down }) => (down ? document.querySelector('canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', { button, buttons: down ? (button === 2 ? 2 : 1) : 0, bubbles: true })), { button, down });
}
async function tap(page) { await mouse(page, 0, true); await mouse(page, 0, false); }
async function equip(page, id) {
  await page.keyboard.press(`Digit${weapons[id].key}`);
  await wait(page, id => (window.fpsOnline ? fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor : fpsPrototype.snapshot()).rifle.weaponId === id && (window.fpsOnline ? fpsOnline.snapshot().players.find(p=>p.id===fpsOnline.playerId).actor : fpsPrototype.snapshot()).rifle.phase === 'ready' && (window.fpsOnline || fpsPrototype).weapon().weaponId === id, id);
  await page.waitForTimeout((weapons[id].interval + .1) * 1000);
}
async function look(page, yaw, pitch = 0, gain = .002) {
  const current = await page.evaluate(() => (window.fpsOnline || window.fpsPrototype).view());
  const delta = Math.atan2(Math.sin(yaw - current.yaw), Math.cos(yaw - current.yaw));
  await page.evaluate(({ dx, dy }) => document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: dx, movementY: dy })), { dx: -delta / gain, dy: (current.pitch - pitch) / gain });
}
async function walk(page, x, z) {
  for (let i = 0; i < 100; i++) {
    const p = (await actor(page)).player, distance = Math.hypot(x - p.x, z - p.z);
    if (distance < .18) return;
    await look(page, Math.atan2(-(x - p.x), -(z - p.z)));
    await page.keyboard.down('KeyW'); await page.waitForTimeout(Math.min(160, Math.max(35, distance / 5 * 700))); await page.keyboard.up('KeyW');
    if (await page.evaluate(() => !!window.fpsOnline)) {
      const seq = await page.evaluate(() => fpsOnline.network().seq);
      await wait(page, seq => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).ack >= seq, seq);
    }
    await page.waitForTimeout(70);
  }
  throw new Error(`walk to ${x},${z} exceeded 100 steps: ${JSON.stringify((await actor(page)).player)}`);
}
async function aim(page, target, gain = .002) {
  const p = (await actor(page)).player, dx = target.x - p.x, dz = target.z - p.z;
  await look(page, Math.atan2(-dx, -dz), Math.atan2(target.y - p.y - p.eyeHeight, Math.hypot(dx, dz)), gain);
}
async function aimPeer(page, ads = false, head = false) {
  const s = await state(page), id = await page.evaluate(() => fpsOnline.playerId), peer = s.players.find(p => p.id !== id).actor.player;
  await aim(page, { x: peer.x, y: peer.y + peer.eyeHeight * (head ? 1 : .6), z: peer.z }, ads ? ((await weapon(page)).weaponId === 'sniper' ? .00055 : .00115) : .002);
}
async function capture(page, area, name) { await page.screenshot({ path: resolve(paths[area], `${name}.png`) }); }
async function enter(page) {
  await wait(page, () => fpsOnline.mode === 'ready');
  await page.bringToFront(); await page.getByRole('button', { name: '대전 들어가기', exact: true }).click();
  await wait(page, () => fpsOnline.locked && fpsOnline.mode === 'playing');
}
async function hud(page, area) {
  for (const [width, height] of [[1280, 720], [2560, 1080], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
    const fits = await page.locator('.fps-hud').evaluate(root => {
      const nodes = [...root.querySelectorAll('.fps-score,.fps-duel-score,.fps-weapon-slots,.fps-weapon')];
      return nodes.length >= 3 && nodes.every(node => { const r = node.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }) && document.documentElement.scrollWidth <= innerWidth;
    });
    check(`${area} HUD fits ${width}x${height}`, fits); await capture(page, area, `hud-${width}x${height}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  check(`${area} has no health bars`, await page.locator('.fps-duel-health,[data-health],[data-hp]').count() === 0);
}
async function peerWeapon(observer, id) {
  await wait(observer, id => fpsOnline.weapon().remote.some(p => p.weaponId === id), id);
  check(`peer sees ${id}`, true);
}
async function waitRespawn(page, life) {
  await wait(page, life => { const p = fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId); return p.lifeId > life && p.hp === 100; }, life);
  if (!await page.evaluate(() => fpsOnline.locked)) await enter(page);
}
async function death(page, targetId, kills) {
  await wait(page, ({ targetId, kills }) => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).kills === kills && fpsOnline.snapshot().events.some(e => e.type === 'death' && e.targetId === targetId), { targetId, kills });
  const events = (await state(page)).events.filter(e => e.type === 'death' && e.targetId === targetId);
  check(`kill ${kills} recorded once`, events.length === kills && new Set(events.map(e => e.eventId)).size === events.length);
}
try {
  const practice = await open('fps-prototype', 'offline');
  await practice.getByRole('button', { name: '사격장 들어가기', exact: true }).click();
  await wait(practice, () => fpsPrototype.locked);
  for (const id of Object.keys(weapons)) {
    await equip(practice, id);
    check(`${id} key selects HUD and model`, await practice.locator('[data-weapon-slot].is-active').getAttribute('data-weapon-slot') === id);
    await capture(practice, 'offline', `${id}-hip`);
  }
  for (const id of ['sniper', 'shotgun', 'whip', 'bat', 'flamethrower']) {
    await equip(practice, id); await mouse(practice, 2, true); await practice.waitForTimeout(500);
    const w = await weapon(practice);
    if (id === 'sniper' || id === 'shotgun') {
      check(`${id} aims`, w.ads === 1); await capture(practice, 'offline', `${id}-ads`);
      if (id === 'sniper') check('sniper scope has 28 degree FOV and overlay', Math.abs(w.camera.fov - 28) < .1 && await practice.locator('.is-scoped').count() > 0);
    } else check(`${id} cannot ADS`, w.ads === 0);
    await mouse(practice, 2, false); await practice.waitForTimeout(350);
    if (id === 'sniper') {
      await equip(practice, 'rifle'); await mouse(practice, 2, true);
      await wait(practice, () => fpsPrototype.weapon().ads === 1);
      check('rifle restores 58 degree FOV', Math.abs((await weapon(practice)).camera.fov - 58) < .1);
      await mouse(practice, 2, false); await practice.waitForTimeout(350);
      await equip(practice, id);
    }
    if (id === 'whip' || id === 'bat') {
      await walk(practice, 0, id === 'whip' ? -4 : -6); await aim(practice, { x: 0, y: 1.1, z: -8 });
      const before = (await state(practice)).stats.shots;
      await mouse(practice, 0, true);
      await wait(practice, () => fpsPrototype.snapshot().rifle.phase === 'attacking' && fpsPrototype.snapshot().rifle.attackProgress > 0);
      await capture(practice, 'offline', `${id}-attack`);
      await practice.waitForTimeout((weapons[id].interval + .2) * 1000); await mouse(practice, 0, false);
      const s = await state(practice);
      check(`${id} held trigger attacks once`, s.stats.shots === before + 1);
      check(`${id} has infinite ammo`, s.rifle.magazine === null && s.rifle.reserve === null && (await practice.locator('[data-ammo]').innerText()).includes('∞'));
      await practice.keyboard.press('KeyR'); await practice.waitForTimeout(150);
      check(`${id} cannot reload`, (await state(practice)).rifle.phase !== 'reloading');
      await practice.waitForTimeout(3100);
    } else {
      if (id === 'flamethrower') { await walk(practice, 0, -4); await aim(practice, { x: 0, y: 1.1, z: -8 }); }
      const before = (await state(practice)).rifle;
      check(`${id} starts with expected ammunition`, before.magazine === weapons[id].magazine && before.reserve === weapons[id].reserve);
      await mouse(practice, 0, true);
      if (id === 'flamethrower') {
        await wait(practice, () => fpsPrototype.weapon().flames.flames.length > 0);
        const effects = (await weapon(practice)).flames;
        check('flame effects are finite', JSON.stringify(effects).indexOf('null') === -1 && effects.flames.length > 0 && Array.isArray(effects.sparks));
        await capture(practice, 'offline', 'flamethrower-active');
      }
      await practice.waitForTimeout(id === 'flamethrower' ? 350 : 50); await mouse(practice, 0, false);
      await wait(practice, n => fpsPrototype.snapshot().rifle.magazine < n, before.magazine);
      const fired = (await state(practice)).rifle.magazine;
      if (id === 'sniper') {
        await mouse(practice, 2, true);
        await wait(practice, () => fpsPrototype.weapon().ads === 1);
      }
      await practice.keyboard.press('KeyR'); await wait(practice, () => fpsPrototype.snapshot().rifle.phase === 'reloading');
      if (id === 'sniper') {
        await wait(practice, () => !document.getElementById('fps-ui').classList.contains('is-scoped'));
        const before = await practice.evaluate(() => fpsPrototype.view().yaw);
        await practice.evaluate(() => dispatchEvent(new MouseEvent('mousemove', { movementX: 10, movementY: 0, bubbles: true })));
        await wait(practice, yaw => Math.abs(fpsPrototype.view().yaw - yaw + .02) < 1e-6, before);
        check('sniper held aim reload exits scope and restores hip sensitivity', true);
        await mouse(practice, 2, false);
      }
      await capture(practice, 'offline', `${id}-reload`);
      await wait(practice, () => fpsPrototype.snapshot().rifle.phase === 'ready');
      const after = (await state(practice)).rifle;
      check(`${id} reload conserves ammunition`, after.magazine === before.magazine && after.reserve === before.reserve - (before.magazine - fired));
      if (id === 'flamethrower') { await practice.waitForTimeout(1500); check('flame effects expire after release', (await weapon(practice)).flames.flames.length === 0); }
    }
  }
  await hud(practice, 'offline'); await browsers[0].close();
  const a = await open('fps-online', 'online'), b = await open('fps-online', 'online');
  await a.locator('[name=name]').fill('확장 검사 A'); await a.getByRole('button', { name: '방 만들기', exact: true }).click();
  await wait(a, () => fpsOnline.mode === 'waiting');
  await b.locator('[name=name]').fill('확장 검사 B'); await b.locator('[name=code]').fill((await state(a)).roomCode); await b.getByRole('button', { name: '참가하기', exact: true }).click();
  await enter(a); await enter(b);
  const idB = await b.evaluate(() => fpsOnline.playerId);
  for (const [index, id] of ['sniper', 'shotgun', 'whip'].entries()) {
    await equip(a, id); await peerWeapon(b, id);
    if (id !== 'sniper') await walk(a, 0, -10.5);
    const life = (await own(b)).lifeId;
    if (id === 'sniper') { await mouse(a, 2, true); await a.waitForTimeout(400); }
    const swings = id === 'whip' ? 3 : 1;
    for (let i = 0; i < swings; i++) {
      const hp = (await own(b)).hp; await aimPeer(a, id === 'sniper'); await tap(a);
      await wait(b, hp => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).hp < hp, hp);
      if (id === 'whip') check(`whip hit ${i + 1} deals 45`, (await own(b)).hp === Math.max(0, hp - 45));
      if (i + 1 < swings) await a.waitForTimeout((weapons[id].interval + .1) * 1000);
    }
    await mouse(a, 2, false); await death(a, idB, index + 1);
    if (index < 2) await waitRespawn(b, life);
  }
  await wait(a, () => fpsOnline.mode === 'result'); await wait(b, () => fpsOnline.mode === 'result');
  await a.getByRole('button', { name: '재경기 동의', exact: true }).click(); await b.getByRole('button', { name: '재경기 동의', exact: true }).click();
  await wait(a, () => fpsOnline.snapshot().epoch === 2); await enter(a); await enter(b);
  await equip(a, 'bat'); await peerWeapon(b, 'bat'); await walk(a, 0, -11.2);
  let life = (await own(b)).lifeId;
  for (let i = 0; i < 2; i++) {
    const hp = (await own(b)).hp; await aimPeer(a); await tap(a);
    await wait(b, hp => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).hp < hp, hp);
    check(`bat hit ${i + 1} deals 65`, (await own(b)).hp === Math.max(0, hp - 65));
    if (!i) await a.waitForTimeout(900);
  }
  await death(a, idB, 1); await waitRespawn(b, life);
  await equip(a, 'flamethrower'); await peerWeapon(b, 'flamethrower');
  await walk(a, 0, 1); await walk(a, 4, 1); await walk(b, 4, -4.3);
  await b.keyboard.down('KeyC');
  await wait(b, () => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor.player.stance === 'crouched');
  await aimPeer(a);
  const coveredHp = (await own(b)).hp, coveredFuel = (await own(a)).actor.rifle.magazine;
  await mouse(a, 0, true); await a.waitForTimeout(350);
  await capture(a, 'online', 'flame-cover'); await mouse(a, 0, false); await a.waitForTimeout(180);
  check('flame consumes fuel while solid cover blocks a crouched peer', (await own(a)).actor.rifle.magazine < coveredFuel && (await own(b)).hp === coveredHp);
  const coveredShot = (await state(a)).events.filter(e => e.type === 'shot' && e.weaponId === 'flamethrower').at(-1);
  check('flame visual distance stops at cover', coveredShot && coveredShot.distance < 5);
  await b.keyboard.up('KeyC');
  await wait(b, () => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).actor.player.stance === 'standing');
  await aimPeer(a, false, true);
  const hp = (await own(b)).hp, fuel = (await own(a)).actor.rifle.magazine;
  await mouse(a, 0, true); await wait(b, hp => fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId).hp < hp, hp);
  await capture(a, 'online', 'flamethrower'); await mouse(a, 0, false);
  check('flamethrower spends fuel and damages peer', (await own(a)).actor.rifle.magazine < fuel && (await own(b)).hp < hp);
  await a.waitForTimeout(180);
  const stoppedShots = (await own(a)).actor.stats.shots;
  await a.waitForTimeout(300);
  check('flame stops authoritative pulses after release', (await own(a)).actor.stats.shots === stoppedShots);
  await hud(a, 'online'); check('no browser errors', report.errors.length === 0); report.passed = true;
} catch (error) {
  report.failure = error.stack; process.exitCode = 1;
  for (const [i, { page, area }] of pages.entries()) if (!page.isClosed()) {
    report[`failureState${i}`] = await page.evaluate(() => { const app = window.fpsOnline || window.fpsPrototype; return { state: app?.snapshot(), weapon: app?.weapon(), view: app?.view(), mode: app?.mode, locked: app?.locked }; }).catch(() => null);
    await capture(page, area, `failure-${i}`).catch(() => {});
  }
} finally {
  await writeFile(resolve(root, 'expansion-check.json'), JSON.stringify(report, null, 2));
  for (const browser of browsers) await browser.close().catch(() => {});
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, errors: report.errors, failure: report.failure }));
}
