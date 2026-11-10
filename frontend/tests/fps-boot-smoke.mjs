import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { WEAPONS } from '../src/game/fps/weapons.js';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const output = resolve(process.env.FPS_BOOT_OUTPUT || '../docs/evidence/fps-arsenal-20261103/boot');
await mkdir(output, { recursive: true });
const report = { passed: false, method: 'Delay the real GLB fetch, dispatch pagehide while loading, then release or abort the fetch. No game state injection.', cases: [] };
try {
  for (const entry of ['fps-prototype', 'fps-online']) for (const succeeds of [true, false]) {
    const context = await browser.newContext();
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let release;
    const waiting = page.waitForRequest(request => request.url().endsWith(WEAPONS.rifle.assetUrl));
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**' + WEAPONS.rifle.assetUrl, async route => {
      await gate;
      if (succeeds) await route.continue(); else await route.abort();
    });
    await page.goto(`${process.env.FPS_PREVIEW_URL || 'http://127.0.0.1:5278'}/${entry}.html`);
    await waiting;
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')));
    release();
    if (succeeds) await page.waitForResponse(response => response.url().endsWith(WEAPONS.rifle.assetUrl));
    await page.waitForTimeout(600);
    const result = await page.evaluate(() => ({ empty: document.getElementById('fps-ui').childElementCount === 0, booted: !!(window.fpsPrototype || window.fpsOnline) }));
    assert.equal(result.empty, true);
    assert.equal(result.booted, false);
    assert.deepEqual(errors, []);
    report.cases.push({ entry, succeeds, ...result, errors });
    await context.close();
  }
  report.passed = true;
} catch (error) { report.failure = error.stack; process.exitCode = 1; }
finally {
  await writeFile(resolve(output, 'boot-check.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify(report, null, 2));
}
