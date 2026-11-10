import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = resolve(process.env.FPS_MOTION_OUTPUT || '../docs/evidence/fps-arsenal-20261103/motion');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const report = { passed:false, method:'Keyboard and UI input with synthetic canvas mouse-button events. Trusted host mouse movement is suppressed to isolate headless pointer lock. Snapshots are read-only. No gameplay state or clock injection.', checks:[], captures:{}, errors:[] };
const check = (name, value) => { assert.ok(value, name); report.checks.push(name); };
const different = (a,b) => a.some((x,i) => Math.abs(x-b[i]) > 1e-5);
const near = (a,b,tolerance=1e-5) => a.every((x,i) => Math.abs(x-b[i]) < tolerance);
let page, context;
async function setup(reducedMotion) {
  context = await browser.newContext({viewport:{width:1440,height:900},reducedMotion});
  await context.addInitScript(() => addEventListener('mousemove', event => { if (event.isTrusted) event.stopImmediatePropagation(); }, true));
  page = await context.newPage();
  page.on('pageerror', e => report.errors.push(e.message));
  await page.goto((process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5278') + '/fps-prototype.html');
  await page.waitForFunction(() => !!window.fpsPrototype?.weapon(), null, {timeout:30000});
  await page.getByRole('button', {name:/사격장 들어가기|계속 연습하기/}).click();
  await page.waitForFunction(() => window.fpsPrototype.locked);
  await page.waitForTimeout(450);
}
const weapon = () => page.evaluate(() => fpsPrototype.weapon());
const state = () => page.evaluate(() => fpsPrototype.snapshot());
const view = () => page.evaluate(() => fpsPrototype.view());
async function button(button, down) {
  await page.evaluate(({button,down}) => (down ? document.querySelector('canvas') : window).dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', {button,bubbles:true})), {button,down});
}
async function fire() { await page.evaluate(() => { const c=document.querySelector('canvas'); c.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true})); window.dispatchEvent(new MouseEvent('mouseup',{button:0,bubbles:true})); }); }
async function capture(name) { const data = {weapon:await weapon(), snapshot:await state(), view:await view()}; report.captures[name]=data; await page.screenshot({path:resolve(output,`${name}.png`)}); return data; }
async function reloadAt(name, progress) {
  await fire();
  await page.waitForFunction(() => fpsPrototype.snapshot().rifle.magazine < 30);
  await page.keyboard.press('KeyR');
  await page.waitForFunction(p => fpsPrototype.snapshot().rifle.phase === 'reloading' && fpsPrototype.snapshot().rifle.reloadProgress >= p, progress, {polling:10});
  const result = await capture(name);
  await page.waitForFunction(() => fpsPrototype.snapshot().rifle.phase === 'ready', null, {timeout:5000});
  return result;
}
try {
  await setup('no-preference');
  const hip = await capture('01-hip');
  const image = await page.screenshot();
  const visiblePixels = await page.evaluate(async data => {
    const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(img.width * .2, img.height * .2, img.width * .6, img.height * .6).data;
    let visible = 0;
    for (let i = 0; i < pixels.length; i += 4) if (Math.max(pixels[i],pixels[i+1],pixels[i+2]) > 55) visible++;
    return visible / (pixels.length / 4);
  }, image.toString('base64'));
  report.visiblePixelFraction = visiblePixels;
  check('3D scene is visible in the central viewport', visiblePixels > .01);
  const beforeAdsView = await view();
  await button(2,true);
  await page.waitForFunction(() => fpsPrototype.weapon().ads === 1);
  const ads = await capture('02-ads');
  check('ADS aligns both sights to the screen center', ads.weapon.sights.every(p => Math.abs(p[0]) < .02 && Math.abs(p[1]) < .02));
  check('ADS does not rotate world camera', near([ads.view.yaw,ads.view.pitch],[beforeAdsView.yaw,beforeAdsView.pitch]));
  await button(2,false);
  await page.waitForFunction(() => fpsPrototype.weapon().ads === 0);
  await page.keyboard.down('KeyW'); await page.keyboard.down('Shift'); await page.waitForTimeout(500);
  const sprint = await capture('03-sprint');
  check('sprint changes rifle pose', different(sprint.weapon.rotation,hip.weapon.rotation));
  await page.keyboard.up('Shift'); await page.keyboard.up('KeyW');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !fpsPrototype.snapshot().player.grounded);
  await capture('04-jump');
  await page.waitForFunction(() => fpsPrototype.snapshot().player.grounded);
  await capture('05-land');
  const shots = (await state()).stats.shots;
  const beforeShot = await view();
  await fire();
  await page.waitForFunction(n => fpsPrototype.snapshot().stats.shots > n, shots);
  const shot = await capture('06-fire');
  check('short click fires exactly one shot', shot.snapshot.stats.shots === shots + 1);
  check('firing does not change camera yaw', Math.abs(shot.view.yaw-beforeShot.yaw) < 1e-5);
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => fpsPrototype.snapshot().rifle.phase === 'reloading' && fpsPrototype.snapshot().rifle.reloadProgress >= .08, null, {polling:10});
  const reach = await capture('07-reach');
  await page.keyboard.press('Escape'); await page.waitForFunction(() => fpsPrototype.mode === 'pause' && !fpsPrototype.locked);
  const frozen = await state(), frozenWeapon = await weapon();
  await page.waitForTimeout(300);
  check('pause freezes simulation and reload pose', (await state()).tick === frozen.tick && near((await weapon()).parts.magazine.position,frozenWeapon.parts.magazine.position));
  await page.getByRole('button',{name:/계속 연습하기/}).click(); await page.waitForFunction(() => fpsPrototype.locked);
  await page.waitForFunction(() => fpsPrototype.snapshot().rifle.phase === 'ready');
  const rest = await weapon();
  const extract = await reloadAt('08-extract', .30);
  const insert = await reloadAt('09-insert', .55);
  const bolt = await reloadAt('10-bolt', .80);
  await page.waitForTimeout(200);
  const final = await capture('11-rest');
  check('reload moves the magazine without hand or arm parts', different(extract.weapon.parts.magazine.position,rest.parts.magazine.position) && !extract.weapon.parts.hand_support && !extract.weapon.parts.hand_right);
  check('reload returns the magazine and reload pivot to rest', near(final.weapon.parts.magazine.position,rest.parts.magazine.position) && near(final.weapon.parts.reload_pivot.quaternion,rest.parts.reload_pivot.quaternion));
  check('reload captures show distinct progress', reach.weapon.rifle.progress < extract.weapon.rifle.progress && extract.weapon.rifle.progress < insert.weapon.rifle.progress && insert.weapon.rifle.progress < bolt.weapon.rifle.progress);
  await context.close();
  await setup('reduce');
  const reducedRest = await weapon();
  await page.keyboard.down('KeyW'); await page.keyboard.down('Shift'); await page.waitForTimeout(500);
  const reducedSprint = await capture('12-reduced-sprint');
  check('reduced motion suppresses sprint decoration', near(reducedSprint.weapon.root,reducedRest.root) && near(reducedSprint.weapon.rotation,reducedRest.rotation));
  await page.keyboard.up('Shift'); await page.keyboard.up('KeyW');
  await button(2,true); await page.waitForFunction(() => fpsPrototype.weapon().ads === 1);
  check('reduced motion retains ADS', (await weapon()).ads === 1);
  await button(2,false); await page.waitForFunction(() => fpsPrototype.weapon().ads === 0);
  await fire(); await page.waitForFunction(() => fpsPrototype.snapshot().rifle.magazine < 30);
  const reducedShot = await weapon();
  check('reduced motion suppresses decorative bolt recoil', near(reducedShot.parts.bolt.position,reducedRest.parts.bolt.position));
  await page.keyboard.press('KeyR'); await page.waitForFunction(() => fpsPrototype.snapshot().rifle.reloadProgress >= .30, null, {polling:10});
  const reducedReload = await capture('13-reduced-reload');
  check('reduced motion retains magazine reload animation', different(reducedReload.weapon.parts.magazine.position,reducedRest.parts.magazine.position));
  check('no uncaught browser errors', report.errors.length === 0);
  report.passed = true;
} catch (error) {
  report.failure = error.stack;
  if (page) await page.screenshot({path:resolve(output,'failure.png')}).catch(() => {});
  process.exitCode = 1;
} finally {
  await writeFile(resolve(output,'motion-check.json'),JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify(report,null,2));
}
