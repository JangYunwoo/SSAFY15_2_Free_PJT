// ============================================================
//  레이싱 GT4 · GT3 · F1 차량 시각 검수 갤러리 (레이싱 경험 7단계 출시 점검) — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 개발 서버  npx vite --port 5191   (손님으로 충분)
//  실행: node scripts/racing-vehicle-gallery-browser.mjs [--url http://localhost:5191/] [--headless] --shots <폴더>
//   클래스마다 모든 모델을 큰 미리보기로 정면 · 측면 · 후면 찍어 gallery-<클래스>.png 한 장으로 모음 (사람 눈 검수용).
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
const PORT = 9261;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-gallery-chrome-'));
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
const CLASSES = [['gold', 'gt4', 3], ['platinum', 'gt3', 3], ['diamond', 'f1', 10]];
const VIEWS = ['front', 'side', 'rear'];
/** 큰 미리보기 칸만 잘라 찍기 (2배). */
const clip = async () => {
  const r = await evaluate(`(() => { const b = document.querySelector('.rc-preview-big').getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; })()`);
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 2 } });
  return data;
};
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified')`);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('검수', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  await click('[data-act="go-mode"]'); await on('mode');
  await click('[data-act="mode:practice"]');
  await click('[data-act="next:class"]'); await on('class');
  const sheets = {};
  for (const [tier, cls, n] of CLASSES) {
    await click(`[data-act="tier:${tier}"]`);
    await click('[data-act="next:car"]'); await on('car');
    const ids = await evaluate(`[...document.querySelectorAll('[data-act^="model:"]')].map((b) => [b.dataset.act.slice(6), b.querySelector('b, strong, .rc-model-name, h4')?.textContent?.trim() || b.textContent.trim().split('\\n')[0]])`);
    check(ids.length === n, `${cls}: ${n} models listed`, { count: ids.length });
    sheets[cls] = [];
    for (const [id, label] of ids) {
      await click(`[data-act="model:${id}"]`); await on('car');
      await waitFor(`__game.racing.preview?.state().key.startsWith(__game.racing.selection.carId + '|') && __game.racing.preview?.state().ready !== false`, 60000, 200);
      const visual = await evaluate(`__game.racing.preview.visual?.constructor?.name ?? null`);
      check(visual && !/Parametric|FormulaCar/.test(visual), `${cls} ${id}: real model in preview`, { visual });
      const row = { id, label: label.slice(0, 24), shots: [] };
      for (const v of VIEWS) {
        await evaluate(`__game.racing.preview.setView(${JSON.stringify(v)}); __game.racing.preview.setZoom(0.75)`);
        await sleep(1100);
        row.shots.push(await clip());
      }
      sheets[cls].push(row);
      out({ step: 'model', cls, id, visual });
    }
    await click('[data-act="next:class"]'); await on('class');
  }
  // 클래스마다 한 장 (모델 × 정면 · 측면 · 후면)
  if (SHOTS) {
    for (const [cls, rows] of Object.entries(sheets)) {
      const html = `<body style="margin:0;background:#eee;font:14px sans-serif">${rows.map((r) => `<div style="display:flex;align-items:center;gap:4px;margin:2px"><div style="width:120px">${r.label}<br><small>${r.id}</small></div>${r.shots.map((s) => `<img src="data:image/png;base64,${s}" style="width:300px">`).join('')}</div>`).join('')}</body>`;
      await evaluate(`(() => { document.open(); document.write(${JSON.stringify(html)}); document.close(); return true; })()`);
      await sleep(800);
      const size = await evaluate(`({ w: document.body.scrollWidth, h: document.body.scrollHeight })`);
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.w, height: size.h, scale: 1 } });
      writeFileSync(join(SHOTS, `gallery-${cls}.png`), Buffer.from(data, 'base64'));
    }
  }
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
