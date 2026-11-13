import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, '.runtime/chat-history');
await mkdir(output, { recursive: true });
await writeFile(resolve(output, 'fixture.html'), `<!doctype html><html lang="ko"><body>
<div id="root"></div><script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import ChatBox from '/src/components/ChatBox.jsx';
import {IslandNet} from '/src/game/net.js';
import {ui} from '/src/game/ui.js';
import '/src/styles/style.css';
ui.set({mode:'world', account:{id:'reader'}, net:{status:'online'}, chat:[], chatOpen:false});
const engine={openChat(){ui.set({chatOpen:true});},closeChat(){ui.set({chatOpen:false});},say(text){window.sent=text;},emote(){}};
window.worldKeys=0;
document.addEventListener('keydown',e=>{if(e.key==='q')window.worldKeys+=1;if(e.key==='Enter' && !e.target.closest('input,button') && !ui.get().chatOpen){e.preventDefault();engine.openChat();}});
window.net=new IslandNet({hello:()=>({}),pose:()=>null,on:{}});window.net.me='mReader';window.net.status('online');window.ui=ui;
createRoot(document.getElementById('root')).render(React.createElement(ChatBox,{engine}));
</script></body></html>`);

const emotes = (await readFile(resolve(root, 'src/game/others.js'), 'utf8')).match(/export const EMOTES = [^;]+;/)[0];
const server = await createServer({ root, cacheDir: resolve(output, `vite-cache-${process.pid}`),
  plugins: [{ name: 'chat-avatar-fixture', enforce: 'pre',
    resolveId(id) { if (id.endsWith('/game/others.js') || id === '../game/others.js') return '\0chat-emotes'; },
    load(id) { if (id === '\0chat-emotes') return emotes; },
  }],
  optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-dev-runtime'] },
  server: { host: '127.0.0.1', port: 5390, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ headless: true });
const report = { passed: false, checks: [], errors: [], kind: 'real React components with simulated network data' };
const check = (name) => report.checks.push(name);
try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(30000);
    page.on('pageerror', (error) => report.errors.push(error.message));
    await page.clock.install();
    await page.goto('http://127.0.0.1:5390/.runtime/chat-history/fixture.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#chatBox').waitFor();
    await page.evaluate(() => {
      for (let i = 1; i <= 31; i += 1) window.net.receive({ t: 'chat', id: 'mAuthor', name: '주민', text: `대화 ${i}`, at: Date.now() + i });
    });
    await page.locator('#chatBox li').last().waitFor();
    assert.equal(await page.locator('#chatBox li').count(), 8);
    await page.clock.fastForward(4999);
    assert.equal(await page.locator('#chatBox li').count(), 8);
    await page.clock.fastForward(1);
    await page.locator('#chatBox .chat-fading').waitFor();
    await page.clock.fastForward(400);
    assert.equal(await page.locator('#chatBox li').count(), 0);
    await page.keyboard.press('Enter');
    await page.locator('#chatBox.open input').waitFor();
    assert.equal(await page.locator('#chatBox li').count(), 30);
    assert.match(await page.locator('#chatBox li').first().innerText(), /대화 2/);
    assert.match(await page.locator('#chatBox li').last().innerText(), /대화 31/);
    await page.locator('#chatBox .chat-log').evaluate((el) => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll', { bubbles: true })); });
    const firstReport = page.locator('#chatBox .chat-report').first();
    const firstRow = page.locator('#chatBox li').first();
    await page.locator('#chatBox input').focus();
    await page.mouse.move(0, 0);
    assert.equal(await firstReport.evaluate((el) => getComputedStyle(el).opacity), '0');
    assert.equal(await firstReport.evaluate((el) => getComputedStyle(el).position), 'absolute');
    const compactWidth = (await firstRow.boundingBox()).width;
    assert.equal(await firstRow.evaluate((el) => {
      const style = getComputedStyle(el);
      return Math.abs(el.getBoundingClientRect().width - el.querySelector('.chat-say').getBoundingClientRect().width
        - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) < 1;
    }), true, 'hidden report action leaves no gap or reserved space');
    await firstRow.hover();
    assert.equal(await firstReport.evaluate((el) => getComputedStyle(el).opacity), '1');
    assert.equal(await firstReport.evaluate((el) => getComputedStyle(el).position), 'static');
    assert.ok((await firstRow.boundingBox()).width > compactWidth, 'report action occupies space only while shown');
    assert.equal(await page.locator('#chatBox .chat-report').nth(1).evaluate((el) => getComputedStyle(el).opacity), '0');
    await page.mouse.move(0, 0);
    assert.equal(await firstReport.evaluate((el) => getComputedStyle(el).opacity), '0');
    assert.ok(Math.abs((await firstRow.boundingBox()).width - compactWidth) < 1);
    await page.locator('#chatBox .chat-log').focus();
    await page.keyboard.press('Tab');
    assert.equal(await firstReport.evaluate((el) => document.activeElement === el && getComputedStyle(el).opacity === '1'), true);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => window.ui.get().report?.id), 'mAuthor');
    await page.evaluate(() => window.ui.set({ report: null }));
    check(`${viewport.width}x${viewport.height} report leaves no hidden space and appears on row hover or keyboard focus`);
    await page.locator('#chatBox input').focus();
    await page.locator('#chatBox .chat-say').first().click();
    assert.equal(await page.locator('#chatBox.open').count(), 1, 'reading a message keeps history open');
    await page.keyboard.press('q');
    assert.equal(await page.evaluate(() => window.worldKeys), 0, 'history focus owns keyboard input');
    await page.evaluate(() => window.net.receive({ t: 'chat', id: 'mAuthor', name: '주민', text: '새 대화', at: Date.now() }));
    assert.equal(await page.locator('#chatBox .chat-log').evaluate((el) => el.scrollTop), 0);
    const bounds = await page.locator('#chatBox').boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width + 1);
    await page.screenshot({ path: resolve(output, `game-${viewport.width}.png`) });
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#chatBox.open').count(), 0);
    await page.keyboard.press('Enter');
    await page.locator('#chatBox.open input').waitFor();
    assert.equal(await page.locator('#chatBox li').count(), 30);
    check(`${viewport.width}x${viewport.height} fade, Enter recall, 30-row cap, scroll retention, Escape and bounds`);
    await page.close();
  }

  const touchPage = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  touchPage.on('pageerror', (error) => report.errors.push(error.message));
  await touchPage.goto('http://127.0.0.1:5390/.runtime/chat-history/fixture.html', { waitUntil: 'domcontentloaded' });
  await touchPage.locator('#chatBox').waitFor();
  await touchPage.evaluate(() => {
    window.net.receive({ t: 'chat', id: 'mAuthor', name: '주민', text: '터치 신고 확인', at: Date.now() });
    window.ui.set({ chatOpen: true });
  });
  const touchReport = touchPage.locator('#chatBox .chat-report');
  await touchReport.waitFor();
  assert.equal(await touchReport.evaluate((el) => getComputedStyle(el).opacity), '1');
  await touchReport.tap();
  assert.equal(await touchPage.evaluate(() => window.ui.get().report?.id), 'mAuthor');
  check('touch devices retain visible, tappable report action');
  await touchPage.close();

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (error) => report.errors.push(error.message));
  const requests = [];
  let responseMode = 'normal';
  const entry = (id) => ({ id: String(id), playerId: '00000000-0000-4000-8000-000000000001', publicId: 'mAuthor',
    name: '테스트 주민', place: 'world', text: `저장된 대화 ${id}`, at: '2026-10-29T15:30:00Z' });
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    let body = {};
    if (url.pathname.endsWith('/dashboard')) body = null;
    if (url.pathname.endsWith('/chat-history')) {
      requests.push(Object.fromEntries(url.searchParams));
      if (responseMode === 'failure') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'NETWORK', message: '조회 실패 테스트' }) });
      body = responseMode === 'empty' ? { items: [], nextCursor: null }
        : url.searchParams.has('before') ? { items: [entry(1)], nextCursor: null } : { items: [entry(2)], nextCursor: '2' };
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:5390/admin/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '채팅 내역', exact: true }).click();
  await page.getByRole('heading', { name: '채팅 내역', exact: true }).waitFor();
  await page.getByText('저장된 대화 2', { exact: true }).waitFor();
  await page.getByLabel('시작일', { exact: true }).fill('2026-10-30');
  await page.getByLabel('종료일', { exact: true }).fill('2026-10-30');
  await page.getByRole('button', { name: '조회', exact: true }).click();
  await page.getByText('저장된 대화 2', { exact: true }).waitFor();
  assert.equal(requests.at(-1).from, '2026-10-29T15:00:00.000Z');
  assert.equal(requests.at(-1).to, '2026-10-30T15:00:00.000Z');
  responseMode = 'failure';
  await page.getByRole('button', { name: '더 보기', exact: true }).click();
  await page.getByText('조회 실패 테스트', { exact: true }).waitFor();
  assert.equal(await page.getByText('저장된 대화 2', { exact: true }).count(), 1);
  responseMode = 'normal';
  await page.getByRole('button', { name: '다시 시도', exact: true }).click();
  await page.getByText('저장된 대화 1', { exact: true }).waitFor();
  check('failed next page retains rows and retry loads the same cursor');
  await page.getByRole('button', { name: '조회', exact: true }).click();
  await page.getByRole('button', { name: '더 보기', exact: true }).waitFor();
  await page.getByLabel('시작일', { exact: true }).fill('2026-10-20');
  await page.getByRole('button', { name: '더 보기', exact: true }).click();
  await page.getByText('저장된 대화 1', { exact: true }).waitFor();
  assert.equal(requests.at(-1).from, '2026-10-29T15:00:00.000Z');
  assert.equal(requests.at(-1).before, '2');
  check('admin tab, KST inclusive dates and pagination retain submitted range');
  await page.screenshot({ path: resolve(output, 'admin-1280.png') });
  responseMode = 'empty';
  await page.getByRole('button', { name: '조회', exact: true }).click();
  await page.getByText(/채팅.*없/).waitFor();
  check('admin empty result');
  responseMode = 'failure';
  await page.getByRole('button', { name: '조회', exact: true }).click();
  await page.getByText('조회 실패 테스트', { exact: true }).waitFor();
  check('admin request failure');
  responseMode = 'normal';
  await page.getByRole('button', { name: '조회', exact: true }).click();
  await page.getByText('저장된 대화 2', { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: resolve(output, 'admin-390.png') });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  check('admin retry and mobile layout');
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.failure = error.stack;
  process.exitCode = 1;
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
  await browser.close();
  await server.close();
}
