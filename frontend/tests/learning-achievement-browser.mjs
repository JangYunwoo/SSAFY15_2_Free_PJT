// @covers frontend/src/styles/style.css
// @covers frontend/public/fonts/
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const bundle = await build({ bundle: true, write: false, jsx: 'automatic', format: 'iife', define: { 'import.meta': JSON.stringify({url:'http://localhost/test.js',env:{}}), 'process.env.NODE_ENV': '"test"' }, stdin: { loader: 'jsx', resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LearningApp } from './src/components/PhoneLearning.jsx';
import { learningApi } from './src/api/learningApi.js';
import { ui } from './src/game/ui.js';
import { prefs } from './src/game/prefs.js';
import { i18n } from './src/i18n.js';
i18n.set(window.locale || 'ko');
prefs.set('sound.off', window.muted);
window.tones = [];
window.AudioContext = class {
  state = 'running'; currentTime = 0; destination = {};
  createOscillator() { return { type: '', frequency: { setValueAtTime(value) { window.tones.push(value); }, exponentialRampToValueAtTime() {} }, connect(node) { return node; }, start() {}, stop() {} }; }
  createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
};
ui.set({ account: { id: 'p1' }, phone: { app: 'learning', onsite: true } });
const state = { title: '프로젝트 입문자', developmentXp: 480, incomeBonusPercent: 5, serverNow: new Date().toISOString(), daily: { earnedAndReserved: 20, cap: 200, remaining: 180 }, options: [], session: { id: 's1', status: 'COMPLETED', durationMinutes: 30, rewardXp: 20 } };
learningApi.state = async () => state;
learningApi.claim = async () => ({ ...state, session: null, title: '주니어 개발자', developmentXp: 500, incomeBonusPercent: 10, claimedXp: 20, titleChanged: window.changeTitle });
createRoot(document.getElementById('root')).render(<LearningApp engine={{}} />);
` } });
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path === '/') { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<link rel="stylesheet" href="/fonts/game-fonts.css"><link rel="stylesheet" href="/style.css"><div class="panel" id="reference"><button class="btn green">참고</button></div><div id="root"></div>'); return; }
    const file = path === '/style.css' ? new URL('../src/styles/style.css', import.meta.url)
      : path.startsWith('/fonts/') ? new URL(`../public${path}`, import.meta.url) : null;
    if (!file) { response.writeHead(404).end(); return; }
    const content = await readFile(file);
    response.writeHead(200, { 'Content-Type': path.endsWith('.css') ? 'text/css' : 'font/woff2' }).end(content);
  } catch { response.writeHead(404).end(); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
try {
  for (const { changed, muted = false, closeWithEscape = false, viewport } of [{ changed: false, viewport: { width: 1440, height: 900 } }, { changed: true, viewport: { width: 1440, height: 900 } }, { changed: true, muted: true, viewport: { width: 390, height: 844 } }, { changed: true, closeWithEscape: true, viewport: { width: 390, height: 844 } }]) {
    const page = await browser.newPage({ viewport });
    await page.goto(origin);
    await page.evaluate((value) => { window.changeTitle = value.changed; window.muted = value.muted; }, { changed, muted });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByText('수입 보너스 +5%').waitFor();
    await page.getByRole('button', { name: '경험치 수령' }).click();
    await page.getByText('수입 보너스 +10%').first().waitFor();
    const dialog = page.getByRole('dialog', { name: '새로운 칭호를 얻었어요!' });
    assert.equal(await dialog.count(), changed ? 1 : 0);
    assert.deepEqual(await page.evaluate(() => window.tones), muted ? [] : changed ? [880, 1175, 1568] : [988, 1319]);
    if (changed) {
      assert.equal(await dialog.getByText('🏅 주니어 개발자').count(), 1);
      assert.equal(await dialog.getByText('수입 보너스 +10%').count(), 1);
      assert.match(await dialog.innerText(), /카지노와 로또는 제외/);
      await page.evaluate(() => document.fonts.ready);
      const card = page.locator('.learning-achievement-card');
      assert.equal(await card.evaluate((el) => getComputedStyle(el).animationName), 'ftIn');
      await card.evaluate(async (el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      assert.equal(await card.evaluate((el) => getComputedStyle(el).animationName), 'none');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await card.evaluate(async (el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
      const styles = await page.evaluate(() => {
        const card = document.querySelector('.learning-achievement-card');
        const button = card.querySelector('button');
        const reference = document.querySelector('#reference');
        const props = (el) => { const s = getComputedStyle(el); return { font: s.fontFamily, weight: s.fontWeight, shadow: s.boxShadow, filter: s.filter, transform: s.transform }; };
        return { card: props(card), title: props(card.querySelector('h2')), button: props(button), reference: props(reference), referenceButton: props(reference.querySelector('button')), loaded: document.fonts.check('400 16px Jua', '확인') };
      });
      assert.equal(styles.loaded, true);
      assert.match(styles.card.font, /Jua/);
      assert.equal(styles.card.font, styles.reference.font);
      assert.equal(styles.title.weight, '400');
      assert.equal(styles.button.font, styles.referenceButton.font);
      assert.equal(styles.button.weight, styles.referenceButton.weight);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.learning-achievement-card h2' });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      assert.ok(fonts.some((font) => font.isCustomFont && font.familyName === 'Jua' && font.glyphCount > 0), JSON.stringify(fonts));
      const theme = await page.evaluate(() => {
        document.body.classList.add('dusk');
        const color = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
        return { card: color('.learning-achievement-card'), reference: color('#reference') };
      });
      assert.equal(theme.card, theme.reference);
      await page.evaluate(() => document.body.classList.remove('dusk'));
      if (process.env.LEARNING_CAPTURE_DIR) {
        await mkdir(process.env.LEARNING_CAPTURE_DIR, { recursive: true });
        await page.screenshot({ path: `${process.env.LEARNING_CAPTURE_DIR}/learning-ui-matched-${viewport.width}.png` });
      }

      const button = dialog.getByRole('button', { name: '확인' });
      await button.hover();
      assert.equal(await button.evaluate((el) => getComputedStyle(el).filter), 'brightness(1.04)');
      await page.mouse.down();
      await page.waitForTimeout(120);
      const pressed = await button.evaluate((el) => ({ transform: getComputedStyle(el).transform, shadow: getComputedStyle(el).boxShadow }));
      assert.equal(pressed.transform, 'matrix(1, 0, 0, 1, 0, 2)');
      assert.notEqual(pressed.shadow, styles.button.shadow);
      if (process.env.LEARNING_CAPTURE_DIR) await page.screenshot({ path: `${process.env.LEARNING_CAPTURE_DIR}/learning-ui-pressed-${viewport.width}.png` });
      await page.mouse.move(0, 0);
      await page.mouse.up();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), '확인');
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), '확인');
      if (closeWithEscape) await page.keyboard.press('Escape'); else await button.click();
      assert.equal(await dialog.count(), 0);
      assert.deepEqual(await page.evaluate(() => window.tones), muted ? [] : closeWithEscape ? [880, 1175, 1568] : [880, 1175, 1568, 660]);
    }
    await page.close();
  }
  const english = await browser.newPage();
  await english.goto(origin);
  await english.evaluate(() => { window.changeTitle = true; window.locale = 'en'; });
  await english.addScriptTag({ content: bundle.outputFiles[0].text });
  await english.getByRole('button', { name: 'Claim XP' }).click();
  const englishDialog = english.getByRole('dialog', { name: 'You earned a new title!' });
  await englishDialog.waitFor();
  assert.equal(await englishDialog.getByText('Income bonus +10%').count(), 1);
  assert.match(await englishDialog.innerText(), /Casinos and lottery are excluded/);
  await englishDialog.getByRole('button', { name: 'Confirm' }).click();
  assert.equal(await englishDialog.count(), 0);
  await english.close();
} finally { await browser.close(); await new Promise((resolve) => server.close(resolve)); }
