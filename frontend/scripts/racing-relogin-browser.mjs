// ============================================================
//  레이싱 재로그인 복원 (레이싱 경험 7단계 출시 점검) — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 백엔드 + 개발 서버  BACKEND_PORT=<포트> npx vite --port 5191
//  실행: node scripts/racing-relogin-browser.mjs [--url http://localhost:5191/] [--headless]
//   회원으로 GT3 · 모델 · 맵 · 5랩 · AI 3대 출발 → 로그아웃 → 새로고침 → 다시 로그인 → 고른 것 · 서버 프로필(티어 · RP · 경험치) 그대로,
//   없어진 맵 · 차 저장값은 그 클래스 첫 것으로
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
const PORT = 9255;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-relogin-chrome-'));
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
const uid = 'g' + Math.random().toString(36).slice(2, 9);
const login = () => evaluate(`(async () => { const { authApi } = await import('/src/api/authApi.js');
  try { await authApi.signup({ loginId: 'k${uid}', password: 'testpassword1', nickname: '${uid}' }); } catch { /* 이미 있음 */ }
  await authApi.login({ loginId: 'k${uid}', password: 'testpassword1' }); __game.save.member = true; __game.save.authenticated = true; return true; })()`);
const readProfile = () => evaluate(`import('/src/api/racingLeagueApi.js').then((m) => m.racingLeagueApi.profile()).then((p) => ({ tier: p.tier, rp: p.rp, xp: p.xp?.xp ?? null, level: p.xp?.level ?? null }))`);
async function boot() {
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified')`);
  await login();
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('복원', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
}
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await boot();
  const before = await readProfile();
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  await click('[data-act="go-mode"]'); await on('mode');
  await click('[data-act="mode:practice"]');
  await click('[data-act="next:class"]'); await on('class');
  await click('[data-act="tier:platinum"]');
  await click('[data-act="next:car"]'); await on('car');
  const model = await evaluate(`document.querySelectorAll('[data-act^="model:"]')[2].dataset.act.slice(6)`);
  await click(`[data-act="model:${model}"]`);
  await click('[data-act="next:design"]'); await on('design');
  await click('[data-act="next:map"]'); await on('map');
  const track = await evaluate(`document.querySelectorAll('[data-act^="track:"]')[1].dataset.act.slice(6)`);
  await click(`[data-act="track:${track}"]`);
  await click('[data-act="laps:5"]'); await click('[data-act="ai:3"]'); await click('[data-act="quality:low"]');
  const picked = await evaluate(`(() => { const s = __game.racing.selection; return { tier: s.tier, carId: s.carId, trackId: s.trackId, laps: s.laps, ai: s.ai }; })()`);
  await click('[data-act="start"]');
  await on('race', 90000);
  await sleep(1500);
  await key('Escape');
  await on('home', 15000);
  await key('Escape');
  await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
  // 로그아웃 → 새로고침 → 다시 로그인
  await evaluate(`import('/src/api/authApi.js').then((m) => m.authApi.logout())`);
  await boot();
  const after = await readProfile();
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  const restored = await evaluate(`(() => { const s = __game.racing.selection; return { tier: s.tier, carId: s.carId, trackId: s.trackId, laps: s.laps, ai: s.ai }; })()`);
  out({ step: 'relogin', picked, restored, before, after });
  check(JSON.stringify(picked) === JSON.stringify(restored), 'last class · model · map · laps · AI restored after re-login', { picked, restored });
  check(before.tier === after.tier && before.rp === after.rp && before.xp === after.xp, 'server profile (tier · RP · XP) same after re-login', { before, after });
  // 없어진 맵 저장값 → 그 클래스 첫 맵으로 (삭제된 트랙 안전 fallback)
  await key('Escape');
  await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
  await sleep(1200); // 섬으로 돌아온 화면 전환이 끝난 뒤
  await evaluate(`(() => { const v = JSON.parse(localStorage.getItem('seoulisland.racing.last')); v.trackId = 'deleted-track-xyz'; v.carId = 'gt3-gone-car'; localStorage.setItem('seoulisland.racing.last', JSON.stringify(v)); })()`);
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  const fb = await evaluate(`(() => { const s = __game.racing.selection; return { tier: s.tier, carId: s.carId, trackId: s.trackId }; })()`);
  check(fb.tier === 'platinum' && fb.carId.startsWith('gt3-') && fb.trackId !== 'deleted-track-xyz', 'removed track/car falls back to class defaults', fb);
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
