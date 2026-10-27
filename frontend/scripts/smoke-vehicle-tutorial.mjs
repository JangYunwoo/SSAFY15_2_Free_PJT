// ============================================================
//  자동차 매장 안내 브라우저 스모크 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080, QA 전용 DB) + 개발 서버(5173)
//  실행: SMOKE_DB_CONTAINER=<QA 전용 postgres 컨테이너> node scripts/smoke-vehicle-tutorial.mjs [--headless] [--shots dir]
//   1) G 키 차고: 안내가 뜨지 않고 매장 안내 단추도 없음
//   2) 매장 대화 진입: 안내 1/4, 다음 · 이전 · 키보드, G 키 차고 기능 설명
//   3) Esc 는 안내만 닫음 (차고 창은 그대로) → 브라우저 공통 버전 키 기록 · 다시 열어도 안 뜸
//   4) 매장 안내 단추로 다시 보기 · 마지막 장 차고 보기 · 새로고침/다른 계정에도 자동 재표시 없음
//   5) 좁은 화면(390px)에서도 창 안에 들어옴
//  결과는 JSON 한 줄씩. 하나라도 실패하면 종료 코드 1
// ============================================================
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { encodePng } from '../src/vehicle/png.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const SHOTS = resolve(opt('shots', 'smoke-shots/vehicle-tutorial'));
const HEADLESS = args.includes('--headless');
const DB = process.env.SMOKE_DB_CONTAINER || '';
const PORT = 9244;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ name, pass, ...data })); };
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

const work = mkdtempSync(join(tmpdir(), 'own-'));
const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
async function picture(name, rgb) {
  const W = 640, H = 400, px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = [255, 255, 255, 255];
    if ((x > 80 && x < 560 && y > 170 && y < 290) || inE(x, y, 320, 175, 150, 80)) c = [...rgb, 255];
    if (inE(x, y, 180, 295, 48, 48) || inE(x, y, 460, 295, 48, 48)) c = [30, 30, 30, 255];
    px.set(c, (y * W + x) * 4);
  }
  const file = join(work, name);
  writeFileSync(file, await encodePng({ width: W, height: H, data: px }));
  return file;
}

const profile = mkdtempSync(join(tmpdir(), 'own-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1440,900', '--force-device-scale-factor=1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
const consoleErrors = [];
async function connect() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* 아직 안 떴음 */ }
    await sleep(200);
  }
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); return; }
    if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(d.params.exceptionDetails?.exception?.description?.slice(0, 200) || d.params.exceptionDetails?.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleErrors.push(d.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
  };
}
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expr, timeout = 30000, every = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await evaluate(`(()=>{try{return !!(${expr})}catch{return false}})()`)) return true; await sleep(every); }
  throw new Error(`timeout: ${expr}`);
}
async function shot(name, sel = null) {
  mkdirSync(SHOTS, { recursive: true });
  let clip;
  if (sel) clip = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'start' }); const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: Math.min(b.height, 900), scale: 1 }; })()`);
  await sleep(300);
  const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
  const file = join(SHOTS, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
async function press(code, key, vk) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk, text: key });
  await sleep(60);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk });
}
const button = (t) => `[...document.querySelectorAll('#garage button')].find((b) => b.textContent.trim().replace(/^✓ /, '').startsWith(${JSON.stringify(t)}))`;
async function clickButton(t, timeout = 15000) { await waitFor(`${button(t)} && !${button(t)}.disabled`, timeout); await evaluate(`${button(t)}.click()`); }
const tabs = () => evaluate(`[...document.querySelectorAll('#garage .garage-tabs button')].map((b) => b.textContent.trim().replace(/\\s*\\(\\d+\\)$/, ''))`);
const coins = () => evaluate(`document.querySelector('#garage .shop-coins b')?.textContent`);
async function setFile(sel, file) {
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
  await send('DOM.setFileInputFiles', { nodeId, files: [file] });
}

// 그림 올리기: 새 그림이 판 자리에 뜰 때까지 (앞서 올린 그림이 남아 있으면 바뀔 때까지) 기다린다
async function uploadDrawing(file) {
  const before = await evaluate(`document.querySelector('#garage .drawn-upload img')?.src ?? ''`);
  await setFile('#garage .garage-draw-side input[type=file]', file);
  await waitFor(`(document.querySelector('#garage .drawn-upload img')?.src ?? '') !== ${JSON.stringify(before)} && document.querySelector('#garage .drawn-upload img')?.complete`, 10000);
}

async function load() { await send('Page.navigate', { url: URL_ }); await waitFor('window.__game && window.__game.api', 90000, 250); }
async function login(id) {
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js'); invalidateSession(); await call('POST', '/auth/login', { loginId: '${id}', password: 'own-pass-1234' }); })()`);
  await load();
  const me = await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); return me; })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  // 확인 창은 "예" (지우기 · 유료 저장) — 몇 번 물었는지 센다
  await evaluate(`window.__asked = []; window.confirm = (m) => { window.__asked.push(m); return true; }`);
  return me.player.id;
}
const closeGarage = async () => { await evaluate('__game.api.closeGarage()'); await sleep(300); };

async function run() {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await load();
  const signup = async (id) => evaluate(`(async () => { const { call } = await import('/src/api/v1.js'); await call('POST', '/auth/signup', { loginId: '${id}', password: 'own-pass-1234', nickname: '안내' + '${id}'.slice(2, 6) }); })()`);
  const id = 'tu' + randomUUID().replace(/-/g, '').slice(0, 14);
  await signup(id);
  await login(id);
  const card = `document.querySelector('#garage .vct')`;
  const cardText = () => evaluate(`${card}?.innerText ?? null`);

  // ---------- 1) G 키: 안 뜸 ----------
  await evaluate('document.querySelector("canvas")?.focus()');
  await press('KeyG', 'g', 71);
  await waitFor('document.querySelector("#garage")', 10000);
  await sleep(1500);
  out('G 키 차고: 안내가 뜨지 않고 매장 안내 단추도 없음', !(await evaluate(`!!${card}`)) && !(await evaluate(`!!${button('❔ 매장 안내')}`)), {});
  await closeGarage();

  // ---------- 2) 매장에서 처음 ----------
  await evaluate(`__game.api.openGarage('mine', 'showroom')`);
  await waitFor(card, 15000, 200);
  await sleep(400);
  const first = await cardText();
  const focus = await evaluate(`document.activeElement?.id`);
  out('매장 대화 진입: 안내 1/4 · G 키 차고 기능 · 초점이 제목', /1\s*\/\s*4/.test(first) && /G 키/.test(first) && /내 차/.test(first) && focus === 'showroom-tutorial-title', { first, focus });
  const shot1 = await shot('01-tutorial-first', '#garage .vct');
  const texts = [first];
  for (let k = 0; k < 3; k++) { await evaluate(`${button('다음')}.click()`); await sleep(200); texts.push(await cardText()); }
  const all = texts.join('\n');
  out('다음으로 4장까지 · 마지막 장에 차고 보기 · 기존 제작 안내 없음', /4\s*\/\s*4/.test(texts[3]) && !!(await evaluate(`!!${button('차고 보기')}`))
    && /꾸미기/.test(all) && /성능 상점/.test(all) && !/새 차 만들기|AI로 새 자동차|그린 탈것/.test(all), { last: texts[3] });
  await evaluate(`${button('이전')}.click()`); await sleep(150);
  const back = await cardText();
  await evaluate(`document.getElementById('showroom-tutorial-title').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(150);
  out('이전 · 화살표 키로 넘기기', /3\s*\/\s*4/.test(back) && /4\s*\/\s*4/.test(await cardText()), {});
  const shot2 = await shot('02-tutorial-last', '#garage .vct');

  // ---------- 3) Esc ----------
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(400);
  const stored = await evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('seoulisland.carShowroomTutorial')).map((k) => k + '=' + localStorage.getItem(k))`);
  out('Esc: 안내만 닫힘 (차고 창 그대로) · 브라우저 공통 버전 키 기록', !(await evaluate(`!!${card}`)) && (await evaluate('!!document.querySelector("#garage")')) && stored.length === 1 && /\.v1=done$/.test(stored[0]), { stored });
  await closeGarage();
  await evaluate(`__game.api.openGarage('mine', 'showroom')`);
  await waitFor('document.querySelector("#garage .garage-tabs")', 15000, 200);
  await sleep(1500);
  out('다시 열어도 안 뜸', !(await evaluate(`!!${card}`)), {});

  // ---------- 4) 다시 보기 · 새로고침 · 다른 계정 ----------
  await evaluate(`${button('❔ 매장 안내')}.click()`);
  await waitFor(card, 5000, 100);
  for (let k = 0; k < 3; k++) { await evaluate(`${button('다음')}.click()`); await sleep(100); }
  await evaluate(`${button('차고 보기')}.click()`);
  await sleep(300);
  out('매장 안내 단추로 다시 보기 → 차고 보기로 닫힘', !(await evaluate(`!!${card}`)) && (await evaluate('!!document.querySelector("#garage .garage-tabs")')), {});
  await login(id);
  await evaluate(`__game.api.openGarage('mine', 'showroom')`);
  await waitFor('document.querySelector("#garage .garage-tabs")', 15000, 200);
  await sleep(1500);
  out('새로고침 · 재로그인 뒤에도 안 뜸', !(await evaluate(`!!${card}`)), {});
  await closeGarage();
  const id2 = 'tv' + randomUUID().replace(/-/g, '').slice(0, 14);
  await signup(id2);
  await login(id2);
  await evaluate(`__game.api.openGarage('mine', 'showroom')`);
  await waitFor('document.querySelector("#garage .garage-tabs")', 15000, 200);
  await sleep(500);
  out('다른 계정도 같은 브라우저에서는 자동으로 다시 안 뜸', !(await evaluate(`!!${card}`)), {});
  await evaluate(`${button('❔ 매장 안내')}.click()`);
  await waitFor(card, 5000, 100);

  // ---------- 5) 좁은 화면 ----------
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await sleep(800);
  const fit = await evaluate(`(() => { const b = document.querySelector('#garage .vct').getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: innerWidth, h: innerHeight, scroll: document.documentElement.scrollWidth }; })()`);
  out('390px 화면: 카드가 화면 안 · 가로 넘침 없음', fit.left >= 0 && fit.right <= fit.w && fit.top >= 0 && fit.bottom <= fit.h && fit.scroll <= fit.w, fit);
  const shot3 = await shot('03-tutorial-phone');
  return [shot1, shot2, shot3];
}

try {
  if (!DB) throw new Error('SMOKE_DB_CONTAINER 가 필요해요');
  const shots = await run();
  out('console 오류 없음', consoleErrors.length === 0, { errors: consoleErrors.slice(0, 10) });
  console.log(JSON.stringify({ summary: { pass: results.filter((x) => x.pass).length, fail: results.filter((x) => !x.pass).length }, shots }));
} catch (e) {
  out('스모크 중단', false, { error: String(e?.message || e).slice(0, 400), errors: consoleErrors.slice(0, 10) });
} finally {
  try { ws?.close(); } catch { /* */ }
  chrome.kill();
  await sleep(500);
  for (const d of [profile, work]) { try { rmSync(d, { recursive: true, force: true }); } catch { /* */ } }
  process.exitCode = results.every((x) => x.pass) ? 0 : 1;
}
