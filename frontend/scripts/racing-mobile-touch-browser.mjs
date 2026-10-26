// ============================================================
//  레이싱 휴대폰 조작 · FPS (레이싱 경험 7단계 출시 점검) — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 개발 서버  npx vite --port 5191   (손님으로 충분)
//  실행: node scripts/racing-mobile-touch-browser.mjs [--url http://localhost:5191/] [--headless] [--shots <폴더>]
//   휴대폰 가로 844×390 · 터치 · DPR 2: 실제 터치로 메뉴(홈 → 모드 → 클래스 → 차 → 디자인 → 맵 → 출발), 화면마다 가로 넘침 · 버튼 크기,
//   레이스: 화면 GAS 로 가속 · 두 손가락(GAS + 오른쪽)으로 꺾기, fps (CPU 1배 · 4배 느리게)
//  줄마다 JSON. 실패가 있으면 종료 코드 1.
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5191/');
const HEADLESS = args.includes('--headless');
const SHOTS = opt('shots', null);
const ROUNDS = Number(opt('rounds', 4));
const QUALITY = opt('quality', 'mid');
const PORT = 9259;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-mobile-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1280,800', '--force-device-scale-factor=1', '--js-flags=--expose-gc', '--enable-precise-memory-info',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
const errors = [];
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* 아직 안 떴음 */ }
    await sleep(200);
  }
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); }
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args?.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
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
const click = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);
// 레이스 중 Esc 는 확인 창이 먼저 뜬다 → 이 도우미의 Esc 는 '나가기'까지 (창이 뜨면 한 번 더)
const press = (code) => `window.dispatchEvent(new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, key: ${JSON.stringify(code)}, bubbles: true }))`;
const key = (code) => evaluate(`${press(code)}; if (${JSON.stringify(code)} === 'Escape' && document.querySelector('.rs-exit-confirm')) ${press(code)};`);
const on = (screen, t = 10000) => waitFor(`document.querySelector('.racing-center')?.dataset.screen === ${JSON.stringify(screen)}`, t);
const shot = async (file) => { if (!SHOTS) return; await sleep(500); const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(SHOTS, file), Buffer.from(data, 'base64')); };
const viewport = (w, h, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
const paddock = () => evaluate(`(() => { const p = __game.racing?.paddockInfo?.(); const el = document.querySelector('.rc-paddock');
  return p && { cls: p.cls, cars: p.cars, crew: p.crew, ready: p.ready, hidden: el?.hidden ?? null, lane: p.layout?.lane, crewSpots: p.layout?.crew?.map((c) => [+c.x.toFixed(2), +c.z.toFixed(2)]) }; })()`);
/** 패독 렌더러 정보 (PaddockScene 의 WebGLRenderer). */
const paddockMemory = () => evaluate(`(async () => { for (let i = 0; i < 3; i++) { gc(); await new Promise((r) => setTimeout(r, 100)); }
  const r = __game.racing?.paddock?.renderer; const m = r?.info.memory; return { heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), geometries: m?.geometries ?? null, textures: m?.textures ?? null }; })()`);
const fps = (ms = 3000) => evaluate(`(async () => { let n = 0; const t0 = performance.now(); await new Promise((r) => { const f = () => { n++; performance.now() - t0 < ${ms} ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); }); return +(n / ((performance.now() - t0) / 1000)).toFixed(1); })()`);

let failed = false;
const check = (ok, what, extra = {}) => { out({ check: what, ok: !!ok, ...extra }); if (!ok) failed = true; };
/** 실제 터치로 누르기 (가운데 한 점 · 시작 → 끝). */
async function tap(sel) {
  const r = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height }; })()`);
  if (!r) throw new Error(`no ${sel} on ${await evaluate(`document.querySelector('.racing-center')?.dataset.screen`)}`);
  await sleep(120);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(250);
  return r;
}
/** 화면 버튼 누르고 있기 (ms). */
async function hold(sel, ms) {
  const r = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y, id: 1 }] });
  await sleep(ms);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const layout = () => evaluate(`(() => { const btns = [...document.querySelectorAll('.racing-center button[data-act]')].filter((b) => b.offsetParent);
  const small = btns.filter((b) => { const r = b.getBoundingClientRect(); return r.height < 36 || r.width < 36; }).map((b) => b.dataset.act);
  return { screen: document.querySelector('.racing-center')?.dataset.screen, scrollW: document.documentElement.scrollWidth, w: innerWidth, small: small.slice(0, 6), smallCount: small.length, buttons: btns.length }; })()`);
const raceFps = (ms) => evaluate(`(async () => { let n = 0; const t0 = performance.now(); await new Promise((r) => { const f = () => { n++; performance.now() - t0 < ${ms} ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); }); return +(n / ((performance.now() - t0) / 1000)).toFixed(1); })()`);
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await send('Page.navigate', { url: new URL('?touch=1', URL_).href });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified')`);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('폰', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  // 메뉴를 손가락으로: 홈 → 모드 → 연습 → 클래스(카트) → 차 → 디자인 → 맵(섬 카트 코스 · AI 5 · 1랩) → 출발
  const screens = [];
  for (const [sel, scr] of [['[data-act="go-mode"]', 'mode'], ['[data-act="mode:practice"]', 'mode'], ['[data-act="next:class"]', 'class'], ['[data-act="tier:silver"]', 'class'], ['[data-act="next:car"]', 'car'], ['[data-act="next:design"]', 'design'], ['[data-act="next:map"]', 'map']]) {
    await tap(sel);
    await on(scr, 8000);
    screens.push(await layout());
  }
  await tap('[data-act^="track:seoul-isl-kart"]');
  await tap('[data-act="ai:5"]'); await tap('[data-act="laps:1"]');
  const mapLayout = await layout();
  screens.push(mapLayout);
  check(screens.every((s) => s.scrollW <= s.w), 'phone landscape: no horizontal scroll on any menu screen', { widths: screens.map((s) => `${s.screen}:${s.scrollW}`) });
  check(screens.every((s) => s.smallCount === 0), 'touch targets >= 36 px on every menu screen', { small: screens.filter((s) => s.smallCount).map((s) => [s.screen, s.small]) });
  await tap('[data-act="start"]');
  await on('race', 120000);
  await waitFor(`document.querySelector('.touch-ui .tc-gas')`, 20000);
  await waitFor(`__game.racing.session?.race?.state === 'racing'`, 20000, 200);
  // 휴대폰 기본 = 자동 가속: 출발 직후 손대지 않아도 나아감 (그대로 두면 첫 코너 벽에 붙어 멈추므로 바로 잼)
  await sleep(1200);
  const auto = await evaluate(`({ touchUi: !!document.querySelector('.racing-root.touch .touch-ui'), v: __game.racing.session.player.physics.forwardSpeed })`);
  check(auto.touchUi && auto.v > 3, 'touch UI shown and auto-throttle drives off the line', { speed: +auto.v.toFixed(1) });
  // 페달 모드: 리셋(↺)으로 제자리 → GAS 안 누르면 서 있고, GAS 를 누르면 가속
  await evaluate(`import('/src/racing/ui/DriveSettings.ts').then((m) => m.driveSettings.set({ throttle: 'manual' }))`);
  await waitFor(`getComputedStyle(document.querySelector('.tc-gas')).display !== 'none'`, 5000);
  await tap('.tc-small[aria-label="리셋"]').catch(() => evaluate(`__game.racing.session.touch.input.requestReset()`));
  await sleep(2500);
  const idle = await evaluate(`__game.racing.session.player.physics.forwardSpeed`);
  await hold('.tc-gas', 1500);
  const afterGas = await evaluate(`__game.racing.session.player.physics.forwardSpeed`);
  check(Math.abs(idle) < 1 && afterGas > idle + 3, 'manual mode: still without GAS, touch GAS accelerates', { idle: +idle.toFixed(1), after: +afterGas.toFixed(1) });
  await evaluate(`import('/src/racing/ui/DriveSettings.ts').then((m) => m.driveSettings.set({ throttle: 'auto' }))`);
  await tap('.tc-small[aria-label="리셋"]').catch(() => evaluate(`__game.racing.session.touch.input.requestReset()`));
  await sleep(1500);
  // 두 손가락: 자동 가속 + 오른쪽 → 꺾임
  const yaw0 = await evaluate(`(() => { const q = __game.racing.session.player.object3D.quaternion; return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)); })()`);
  await hold('.tc-right', 900);
  const yaw1 = await evaluate(`(() => { const q = __game.racing.session.player.object3D.quaternion; return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)); })()`);
  const turned = Math.abs(Math.atan2(Math.sin(yaw1 - yaw0), Math.cos(yaw1 - yaw0)));
  check(turned > 0.15, 'touch steer (right arrow) turns the kart', { turnedRad: +turned.toFixed(2) });
  if (SHOTS) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(SHOTS, 'mobile-race.png'), Buffer.from(data, 'base64')); }
  const fps1 = await raceFps(4000);
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await sleep(1500);
  const fps4 = await raceFps(6000);
  await send('Emulation.setCPUThrottlingRate', { rate: 1 });
  out({ step: 'mobile-fps', cpu1: fps1, cpu4: fps4 });
  check(fps1 >= 30 && fps4 >= 20, 'phone viewport fps (CPU x1 >= 30, CPU x4 >= 20)', { cpu1: fps1, cpu4: fps4 });
  out({ summary: { errors } });
  if (errors.length) failed = true;
} catch (e) {
  failed = true; out({ error: String(e?.stack || e), errors });
} finally {
  try { chrome.kill(); } catch { /* 이미 꺼짐 */ }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 잡고 있음 */ }
  process.exit(failed ? 1 : 0);
}
