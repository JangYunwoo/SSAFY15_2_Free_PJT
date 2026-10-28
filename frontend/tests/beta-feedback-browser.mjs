// Run: node tests/beta-feedback-browser.mjs (PLAYWRIGHT_MODULE may point to an external installation).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
const bundle = await build({ bundle: true, write: false, jsx: 'automatic', format: 'iife', loader: { '.css': 'empty' },
  define: { 'import.meta': JSON.stringify({url: "http://127.0.0.1/test.js", env: {}}), 'process.env.NODE_ENV': '"test"' },
  stdin: { loader: 'jsx', resolveDir: root, contents: `
import React from 'react';
import { createRoot } from 'react-dom/client';
import WorldHud from './src/components/WorldHud.jsx';
import { ui } from './src/game/ui.js';
ui.set({ mode: 'world', account: { authenticated: true }, hint: false });
const engine = { resizeHud() {}, setCasinoTutorialOpen() {}, setTutorialDialogOpen() {},
  openPhone(app) { ui.set({ phone: { app } }); }, closePhone() { ui.set({ phone: null }); } };
createRoot(document.getElementById('root')).render(<>
  <canvas id="view" onClick={() => { const r = document.getElementById('root'); r.dataset.worldClicks = String(Number(r.dataset.worldClicks || 0) + 1); }} />
  <WorldHud engine={engine} mapRef={{ current: null }} visible={true} inside={false} />
</>);
` } });
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport }), errors = [];
    page.on('pageerror', e => {errors.push(e.message); console.error(e.message);}); page.setDefaultTimeout(5000);
    await page.route('**/*', route => route.abort());
    await page.setContent('<div id="root"></div>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const button = page.getByRole('button', { name: '🐞 디버그 신고', exact: true });
    await button.waitFor(); const box = await button.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0, 'report button is visible');
    // Real coordinates exercise browser hit testing and inherited pointer-events.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.getByRole('textbox', { name: '제목', exact: true }).waitFor();
    assert.equal(await page.locator('#root').getAttribute('data-world-clicks'), null, 'report click must not reach the world');
    await page.getByRole('button', { name: '폰 닫기 (P)', exact: true }).click();
    const worldPoint = await page.evaluate(() => {
      for (let y = 10; y < innerHeight; y += 20) for (let x = 10; x < innerWidth; x += 20) {
        if (document.elementFromPoint(x, y)?.id === 'view') return { x, y };
      }
    });
    assert.ok(worldPoint, 'world remains interactive outside HUD controls');
    await page.mouse.click(worldPoint.x, worldPoint.y);
    assert.equal(await page.locator('#root').getAttribute('data-world-clicks'), '1', 'empty HUD must pass clicks to the world');
    await button.focus(); await page.keyboard.press('Enter');
    await page.getByRole('textbox', { name: '제목', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(`PASS ${viewport.width}x${viewport.height}: pointer and keyboard open feedback; world clicks preserved`);
    await page.close();
  }
} finally { await browser.close(); }






