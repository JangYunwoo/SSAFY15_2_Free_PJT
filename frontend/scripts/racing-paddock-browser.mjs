// ============================================================
//  레이싱 센터 준비 공간(PaddockScene) 브라우저 스모크 — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 개발 서버  npx vite --port 5191   (손님으로 충분)
//  실행: node scripts/racing-paddock-browser.mjs [--url http://localhost:5191/] [--headless] [--shots <폴더>] [--rounds 4]
//   1. 클래스 4개(카트 · GT4 · GT3 · F1)마다 클래스 · 차 화면: 패독 준비(차 3~6대 실제 모델) · 사람 수 · 배치 규칙 · 스크린샷 (데스크톱 · 휴대폰)
//   2. 출발 → 카운트다운 · 레이스 중 패독이 숨고 그리지 않는지(사람 0) · 레이스 fps
//   3. 클래스를 돌며 왕복 rounds 번 → 패독 렌더러 geometry · texture · heap 이 계속 늘지 않는지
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
const PORT = 9243;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-paddock-chrome-'));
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
const CLASSES = [['silver', 'kart'], ['gold', 'gt4'], ['platinum', 'gt3'], ['diamond', 'f1']];
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified'); localStorage.setItem('f1:quality', ${JSON.stringify(QUALITY)})`);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('패독', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1000);
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  await waitFor(`__game.racing.paddockInfo()?.ready`, 30000, 200);
  await shot('0-home.png');
  check((await paddock()).hidden === false, 'paddock visible on home (no circuit-outline backdrop)', await paddock());
  await click('[data-act="go-mode"]'); await on('mode');
  await click('[data-act="mode:practice"]');
  await click('[data-act="quality:' + QUALITY + '"]').catch(() => {});
  await click('[data-act="next:class"]'); await on('class');
  for (const [tier, cls] of CLASSES) {
    await click(`[data-act="tier:${tier}"]`);
    await waitFor(`__game.racing.paddockInfo()?.cls === ${JSON.stringify(cls)} && __game.racing.paddockInfo()?.ready`, 60000, 200);
    await sleep(600);
    const p = await paddock();
    out({ step: `class-${cls}`, ...p });
    check(p.cars >= 3 && p.cars <= 6, `${cls}: 3~6 parked cars of the class`, { cars: p.cars });
    check(p.crew >= p.cars, `${cls}: helmeted drivers beside cars`, { crew: p.crew });
    check(p.crewSpots.every(([, z]) => z < p.lane.zMin || z > p.lane.zMax), `${cls}: nobody in pit lane`);
    const carIds = await evaluate(`(() => { const s = __game.racing.paddock; return [s.hero, ...s.cars].map((v) => v?.constructor?.name); })()`);
    check(carIds.every((n) => n && !/Parametric/.test(n)), `${cls}: real car models (no fallback shapes)`, { visuals: [...new Set(carIds)] });
    await shot(`1-class-${cls}.png`);
    await click('[data-act="next:car"]'); await on('car');
    await shot(`2-car-${cls}.png`);
    if (cls === 'gt3' || cls === 'kart') {
      await viewport(390, 844, true); await sleep(900); await shot(`2-car-${cls}-mobile.png`);
      await viewport(1280, 800); await sleep(600);
    }
    await click('[data-act="next:class"]'); await on('class');
  }
  // 카트로 출발 → 레이스 중 패독 숨김 · 사람이 레이스 장면에 없음
  await click('[data-act="tier:silver"]');
  await click('[data-act="next:car"]'); await click('[data-act="next:design"]'); await click('[data-act="next:map"]'); await on('map');
  await click('[data-act="ai:3"]'); await click('[data-act="laps:1"]');
  await click('[data-act="start"]');
  await on('race', 90000);
  const inRace = await paddock();
  const raceFps = await fps();
  // 패독 그리기 멈춤(rAF 없음) · 패독 사람은 패독 장면에만 (레이스 장면은 RacingSession 따로)
  const idle = await evaluate(`__game.racing.paddock.raf === 0`);
  out({ step: 'race', hidden: inRace.hidden, raceFps, paddockIdle: idle });
  check(inRace.hidden === true && idle, 'paddock hidden and not rendering during countdown/race');
  check(raceFps > 30, 'race fps (paddock not rendering behind)', { raceFps });
  await shot('3-race.png');
  await key('Escape'); await on('home', 10000).catch(async () => { await on('result', 5000); await key('Escape'); });
  // 왕복: 클래스를 돌며 패독 다시 만들기 → 렌더러 메모리 · heap
  const rows = [];
  for (let i = 1; i <= ROUNDS; i++) {
    for (const [tier, cls] of CLASSES) {
      await evaluate(`(() => { const c = __game.racing; c.selection.tier = ${JSON.stringify(tier)}; c.selection.carId = c.selection.carId; c.show('class'); })()`);
      await click(`[data-act="tier:${tier}"]`).catch(() => {});
      await waitFor(`__game.racing.paddockInfo()?.cls === ${JSON.stringify(cls)} && __game.racing.paddockInfo()?.ready`, 60000, 200);
    }
    const m = await paddockMemory();
    rows.push({ round: i, ...m }); out(rows.at(-1));
  }
  const menuFps = await fps();
  const g = rows.at(-1).geometries - rows[0].geometries, t = rows.at(-1).textures - rows[0].textures, hgrow = rows.at(-1).heapMB - rows[0].heapMB;
  check(g <= 0 && t <= 0 && hgrow < 25, 'class switching: paddock geometry/texture/heap flat', { geoGrowth: g, texGrowth: t, heapGrowthMB: +hgrow.toFixed(1) });
  check(menuFps > 30, 'paddock menu fps', { menuFps, quality: QUALITY });
  await key('Escape'); await key('Escape'); await key('Escape');
  await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000).catch(() => {});
  check(!(await evaluate(`!!document.querySelector('.rc-paddock')`)), 'paddock removed after leaving center');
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
