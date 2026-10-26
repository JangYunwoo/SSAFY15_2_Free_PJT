// ============================================================
//  레이싱 센터 차 고르기(3단계) 브라우저 스모크 — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 개발 서버  npx vite --port 5191   (손님으로 충분)
//  실행: node scripts/racing-selector-browser.mjs [--url http://localhost:5191/] [--headless] [--shots <폴더>]
//   클래스 4개마다 차 화면: 큰 3D 미리보기(실제 모델) · 모델 카드 3D 사진 · 색 고르기 버튼 없음 · 수치 막대 5 · 장단점 2+2,
//   정면 · 측면 · 후면 · 끌어서 돌리기 · 휠 확대, 모델 바꾸기 → 고른 차 · 패독 고른 차가 따라옴. 카트 = 섬 기본 카트 차체.
//   디자인 → 맵 → Esc 로 돌아와도 고른 모델 그대로. 맵 화면 Enter = 출발. 휴대폰 크기 스크린샷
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
const PORT = 9249;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-selector-chrome-'));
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
const CLASSES = [['silver', 'kart', 1], ['gold', 'gt4', 3], ['platinum', 'gt3', 3], ['diamond', 'f1', 10]];
const pv = () => evaluate(`(() => { const p = __game.racing.preview; return p ? { ...p.state(), visual: p.visual?.constructor?.name ?? null } : null; })()`);
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified')`);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('고르기', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  await click('[data-act="go-mode"]'); await on('mode');
  await click('[data-act="mode:practice"]');
  await click('[data-act="next:class"]'); await on('class');
  for (const [tier, cls, nModels] of CLASSES) {
    await click(`[data-act="tier:${tier}"]`);
    await click('[data-act="next:car"]'); await on('car');
    await waitFor(`__game.racing.preview?.state().key.startsWith(__game.racing.selection.carId + '|')`, 60000, 200);
    await waitFor(`document.querySelectorAll('img.rc-thumb.ready').length === document.querySelectorAll('img.rc-thumb').length`, 90000, 300);
    const ui = await evaluate(`({ models: document.querySelectorAll('[data-act^="model:"]').length, colorButtons: document.querySelectorAll('[data-act^="car:"]').length,
      pros: document.querySelectorAll('.rc-pro li').length, cons: document.querySelectorAll('.rc-con li').length, bars: document.querySelectorAll('.rc-vbar').length,
      thumbs: [...document.querySelectorAll('img.rc-thumb')].filter((i) => i.naturalWidth > 0).length, stars: document.querySelector('.rc-stars')?.textContent })`);
    const p0 = await pv();
    out({ step: `car-${cls}`, ...ui, preview: p0 });
    check(ui.models === nModels && ui.colorButtons === 0, `${cls}: ${nModels} model cards, no color step`, ui);
    check(ui.pros === 2 && ui.cons === 2 && ui.bars === 5, `${cls}: 5 stat bars + 2 pros + 2 cons`);
    check(ui.thumbs === nModels, `${cls}: every card has a real 3D thumbnail`, { thumbs: ui.thumbs });
    check(p0.visual && !/Parametric|FormulaCar/.test(p0.visual) && (cls !== 'kart' || p0.visual === 'IslandKartVisual'), `${cls}: preview is the real model`, { visual: p0.visual });
    // 보기: 정면 · 측면 · 후면 · 끌기 · 휠
    await click('[data-act="pview:side"]'); await sleep(900);
    const side = await pv();
    await click('[data-act="pview:front"]'); await sleep(900);
    const front = await pv();
    check(!front.autoRotate && Math.abs(Math.atan2(Math.sin(front.yaw - side.yaw), Math.cos(front.yaw - side.yaw))) > 1.2, `${cls}: front/side views turn the car`, { side: side.yaw, front: front.yaw });
    await shot(`1-car-${cls}-front.png`);
    await evaluate(`(() => { const c = document.querySelector('.rc-preview-big canvas'); const r = c.getBoundingClientRect(); const o = { bubbles: true, pointerId: 7, clientY: r.top + r.height / 2 };
      c.dispatchEvent(new PointerEvent('pointerdown', { ...o, clientX: r.left + 40 })); c.dispatchEvent(new PointerEvent('pointermove', { ...o, clientX: r.left + 200 })); c.dispatchEvent(new PointerEvent('pointerup', { ...o, clientX: r.left + 200 }));
      c.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true })); })()`);
    const dragged = await pv();
    check(Math.abs(dragged.yaw - front.yaw) > 0.3 && dragged.zoom < 1, `${cls}: drag rotates, wheel zooms`, { yaw: dragged.yaw, zoom: dragged.zoom });
    await click('[data-act="pview:auto"]');
    // 모델 바꾸기 (여럿인 클래스) → 고른 차 · 패독 고른 차
    if (nModels > 1) {
      const target = await evaluate(`document.querySelectorAll('[data-act^="model:"]')[${nModels - 1}].dataset.act.slice(6)`);
      await click(`[data-act="model:${target}"]`); await on('car');
      await waitFor(`__game.racing.preview?.state().key.startsWith(__game.racing.selection.carId + '|')`, 30000, 200);
      const sel = await evaluate(`({ carId: __game.racing.selection.carId, selected: document.querySelector('.rc-model.selected')?.dataset.act })`);
      check(sel.selected === `model:${target}`, `${cls}: picking a model card selects it`, sel);
      await waitFor(`__game.racing.paddock?.heroKey?.startsWith(__game.racing.selection.carId)`, 30000, 200);
      check(true, `${cls}: paddock hero follows the picked model`);
    }
    if (cls === 'gt3' || cls === 'kart') { await viewport(390, 844, true); await sleep(1200); await shot(`2-car-${cls}-mobile.png`); await viewport(1280, 800); await sleep(500); }
    // 디자인 → 맵 → Esc Esc → 차 화면: 고른 것 그대로
    const before = await evaluate(`__game.racing.selection.carId`);
    await click('[data-act="next:design"]'); await on('design');
    await click('[data-act="next:map"]'); await on('map');
    await key('Escape'); await on('design'); await key('Escape'); await on('car');
    check((await evaluate(`__game.racing.selection.carId`)) === before, `${cls}: selection kept across design/map and Esc back`);
    await click('[data-act="next:class"]'); await on('class');
  }
  // 키보드: 맵 화면 Enter = 출발 (카트: 섬 기본 카트 차체 · 내 캐릭터가 앉음)
  await click('[data-act="tier:silver"]'); await click('[data-act="next:car"]'); await click('[data-act="next:design"]'); await click('[data-act="next:map"]'); await on('map');
  await click('[data-act="ai:3"]'); await click('[data-act="laps:1"]');
  await key('Enter');
  await on('race', 90000);
  await sleep(1500);
  const kart = await evaluate(`(() => { const s = __game.racing.session; return { racers: s.race.racers.length, visuals: [...new Set(s.vehicles.map((v) => v.visual?.constructor?.name ?? v.object3D?.children?.[0]?.constructor?.name))] }; })()`);
  out({ step: 'race-kart', ...kart });
  await shot('3-race-kart.png');
  await key('Escape');
  await sleep(800);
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
