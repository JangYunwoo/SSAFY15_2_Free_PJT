import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = resolve(process.env.FPS_MOUSE_EVIDENCE || '../docs/evidence/fps-mouse-20261102');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const page = await browser.newPage({ viewport: { width:1280, height:720 } });
const report = { passed:false, method:'Browser with controlled animation timestamps, relative MouseEvent input and navigator gamepad fixture. Native host mousemove is isolated in the harness. Observes actual Three.js camera rotation. No physical mouse or game state injection.', cases:[], errors:[] };
page.on('pageerror', error => report.errors.push(error.message));
await page.addInitScript(() => {
  addEventListener('mousemove', event => { if (event.isTrusted) event.stopImmediatePropagation(); }, true);
  const callbacks = [];
  const requestLock = HTMLCanvasElement.prototype.requestPointerLock;
  window.fpsMouseProbe = {
    lockRequests: [],
    pad: { axes:[0,0,0,0], buttons:Array.from({length:17}, () => ({pressed:false})) },
    renderAt(time) { const pending=callbacks.splice(0); for(const callback of pending) callback(time); },
  };
  window.requestAnimationFrame = callback => { callbacks.push(callback); return callbacks.length; };
  HTMLCanvasElement.prototype.requestPointerLock = function(options) {
    window.fpsMouseProbe.lockRequests.push(options || {});
    return requestLock.call(this, options);
  };
  Object.defineProperty(navigator, 'getGamepads', { configurable:true, value:() => [window.fpsMouseProbe.pad] });
});
const frame = time => page.evaluate(time => window.fpsMouseProbe.renderAt(time), time);
const view = () => page.evaluate(() => window.fpsPrototype.view());
const near = (a,b) => Math.abs(a-b)<1e-8;
function record(name, actual, expected, passed) { report.cases.push({name,actual,expected,passed}); }
try {
  await page.goto((process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5277') + '/fps-prototype.html');
  await page.waitForFunction(() => !!window.fpsPrototype?.view, null, {polling:20,timeout:30000});
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.fpsPrototype.locked, null, {polling:20,timeout:10000});
  await frame(1000);
  await frame(1004);
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:12,movementY:-3})));
  await frame(1008);
  const immediate=await view();
  record('mouse look appears on a render frame before the next physics tick', immediate, {yaw:-.024,pitch:.006}, near(immediate.yaw,-.024)&&near(immediate.pitch,.006));
  await frame(1012);
  const settled=await view();
  await page.evaluate(() => { fpsMouseProbe.pad.axes[2]=.8; fpsMouseProbe.pad.axes[3]=.4; fpsMouseProbe.pad.axes[0]=1; fpsMouseProbe.pad.buttons[7].pressed=true; });
  await frame(1028);
  const mixed=await view();
  const gameplay=await page.evaluate(() => fpsPrototype.snapshot());
  record('mouse mode ignores connected gamepad look and gameplay', {yaw:mixed.yaw,pitch:mixed.pitch,x:gameplay.player.x,shots:gameplay.stats.shots}, {yaw:settled.yaw,pitch:settled.pitch,x:0,shots:0}, near(mixed.yaw,settled.yaw)&&near(mixed.pitch,settled.pitch)&&Math.abs(gameplay.player.x)<.001&&gameplay.stats.shots===0);
  const requests=await page.evaluate(() => fpsMouseProbe.lockRequests);
  record('mouse capture requests unadjusted movement', requests[0], {unadjustedMovement:true}, requests[0]?.unadjustedMovement===true);
  await page.evaluate(() => { fpsMouseProbe.pad.axes.fill(0); fpsMouseProbe.pad.buttons[7].pressed=false; });
  const beforeFlick=await view();
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:1000,movementY:0})));
  await frame(1032);
  const flick=await view();
  record('fast intentional mouse turn is not clipped',flick.yaw,beforeFlick.yaw-2,near(flick.yaw,beforeFlick.yaw-2));
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:-1000,movementY:0})));
  await frame(1036);
  const returned=await view();
  record('reverse mouse motion returns to the same angle',returned.yaw,beforeFlick.yaw,near(returned.yaw,beforeFlick.yaw));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => fpsPrototype.mode==='pause',null,{polling:20});
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:700,movementY:400})));
  await frame(1052);
  const paused=await view();
  record('unlocked menu movement never rotates the view',paused.yaw,returned.yaw,near(paused.yaw,returned.yaw));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => fpsPrototype.locked,null,{polling:20});
  await frame(2000);
  const resumed=await view();
  record('resuming does not replay menu mouse motion',resumed.yaw,returned.yaw,near(resumed.yaw,returned.yaw));
  await page.screenshot({path:resolve(output,'mouse-check.png')});
  record('browser has no unhandled errors', report.errors, [], report.errors.length===0);
  report.passed=report.cases.every(item=>item.passed);
  for(const item of report.cases)console.log(`${item.passed?'PASS':'FAIL'} ${item.name}`);
  assert.ok(report.passed,'FPS mouse regressions');
} catch(error) {
  report.failure=error.stack;
  throw error;
} finally {
  await writeFile(resolve(output,'mouse-check.json'),JSON.stringify(report,null,2));
  await browser.close();
}
