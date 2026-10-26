// ============================================================
//  차 타고 길 안내 · 자동 이동 브라우저 스모크 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173
//  실행: node scripts/smoke-car-navigation.mjs [--headless] [--shots dir]
//   1) 새 계정 → 섬 → V 로 차 부르기 → E 로 타기
//   2) 차에 탄 채 "길 안내": 차 길(mode car) · 하늘색 점선 · "차로 약 N초" 안내
//   3) "자동 이동": 키를 누르지 않아도 차가 길을 따라 달려 도착하면 멈추고 안내가 끝남
//   4) 자동 운전 중 W → 직접 운전으로 바뀌고 안내는 계속
//   5) 차에서 내리면 같은 목적지로 걷기 안내가 이어짐 · 걷다가 차를 타면 차 길 안내로 이어짐
//  결과는 JSON 한 줄씩. 하나라도 실패하면 종료 코드 1
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const SHOTS = resolve(opt('shots', 'smoke-shots/car-navigation'));
const HEADLESS = args.includes('--headless');
const PORT = 9238;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ name, pass, ...data })); };

const profile = mkdtempSync(join(tmpdir(), 'car-nav-chrome-'));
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
async function shot(name) {
  mkdirSync(SHOTS, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(SHOTS, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
const KEY = { KeyE: ['e', 69], KeyW: ['w', 87], KeyS: ['s', 83], KeyV: ['v', 86] };
async function keyDown(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk, text: key }); }
async function keyUp(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk }); }
async function press(code) { await keyDown(code); await sleep(60); await keyUp(code); }
async function hold(code, ms) { await keyDown(code); await sleep(ms); await keyUp(code); }
const nav = () => evaluate(`(() => { const n = __game.navigation, c = __game.car, hud = document.querySelector('.navigation-hud');
  return { mode: n?.mode ?? (n ? 'walk' : null), automatic: !!n?.automatic, place: n?.place?.name ?? null, points: n?.path?.length ?? 0,
    hud: hud?.innerText ?? null, driving: c.driving, x: c.pos.x, z: c.pos.z, v: c.v, px: __game.player.position.x, pz: __game.player.position.z }; })()`);
async function stopCar() { for (let i = 0; i < 30 && Math.abs((await nav()).v) > 0.2; i++) await hold('KeyS', 150); }

async function run() {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 90000, 250);
  const id = 'cn' + randomUUID().replace(/-/g, '').slice(0, 14);
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js');
    await call('POST', '/auth/signup', { loginId: '${id}', password: 'nav-pass-1234', nickname: '길' + '${id}'.slice(2, 6) });
    invalidateSession(); await call('POST', '/auth/login', { loginId: '${id}', password: 'nav-pass-1234' }); })()`);
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 90000, 250);
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  await sleep(500);

  // ---------- 1) 차 부르기 · 타기 ----------
  await press('KeyV');
  await waitFor('__game.car.parked', 20000, 200);
  await press('KeyE');
  await waitFor('__game.car.driving', 10000, 200);
  out('차 부르기 · 타기', true);

  // 목적지 후보: 차에서 40~140 떨어진 장소 중 차 길이 나오는 것
  const places = await evaluate(`(() => { const c = __game.car.pos; const all = new Map(); for (const q of ['역', '공원', '광장', '시장', '궁', '타워', '다리', '집', '카페', '학교', '병원', '문']) for (const p of __game.api.searchMap(q)) all.set(p.id, p);
    return [...all.values()].map((p) => ({ id: p.id, name: p.name, d: Math.hypot(p.x - c.x, p.z - c.z) }))
    .filter((p) => p.id && p.d > 40 && p.d < 140).sort((a, b) => a.d - b.d).slice(0, 12); })()`);
  let target = null;
  for (const p of places) {
    const r = await evaluate(`(() => { const r = __game.api.startNavigation(${JSON.stringify(p.id)}); return { ok: !!r?.ok, reason: r?.reason ?? null }; })()`);
    if (r.ok) { target = p; break; }
  }
  out('차에 탄 채 길 안내 시작 (차 길)', !!target, { target, tried: places.length });
  if (!target) return [];

  // ---------- 2) 길 안내 ----------
  await sleep(600);
  let n = await nav();
  out('차 길 안내: mode car · 점선 · "차로 약 N초"', n.mode === 'car' && !n.automatic && n.points > 10 && /차로 약 \d+초/.test(n.hud ?? '') && /길 안내/.test(n.hud ?? ''), { hud: n.hud, points: n.points });
  const shotGuide = await shot('01-car-guidance');

  // ---------- 3) 자동 이동 ----------
  await evaluate(`__game.api.stopNavigation()`);
  await evaluate(`__game.api.startAutoWalk(${JSON.stringify(target.id)})`);
  await sleep(500);
  n = await nav();
  const start = { x: n.x, z: n.z };
  out('자동 이동 시작: "자동 운전" 표시', n.mode === 'car' && n.automatic && /자동 운전/.test(n.hud ?? ''), { hud: n.hud });
  await sleep(3000);
  const mid = await nav();
  const movedNoKeys = Math.hypot(mid.x - start.x, mid.z - start.z);
  out('키를 누르지 않아도 차가 달림', movedNoKeys > 3 && mid.driving, { moved: +movedNoKeys.toFixed(1), v: +mid.v.toFixed(2) });
  const shotAuto = await shot('02-auto-driving');
  let arrived = false, last = mid;
  for (let i = 0; i < 180 && !arrived; i++) { await sleep(500); last = await nav(); arrived = !last.mode; }
  if (!arrived) console.error('stuck debug:', JSON.stringify(await evaluate(`(() => { const n = __game.navigation, c = __game.car; if (!n) return null;
    const pts = n.path; let best = 0, bd = 1e9; pts.forEach((p, i) => { const d = Math.hypot(p.x - c.pos.x, p.z - c.pos.z); if (d < bd) { bd = d; best = i; } });
    const ahead = pts.slice(best, best + 12).map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1), fits: c.fits(p.x, p.z), drive: __game.world.canDrive?.(p.x, p.z), surf: __game.world.map.surfaceAt(p.x, p.z) }));
    return { car: [+c.pos.x.toFixed(2), +c.pos.z.toFixed(2), +c.heading.toFixed(2)], idx: best, of: pts.length, dist: +bd.toFixed(2), auto: n.automatic, ahead }; })()`)));
  out('도착하면 멈추고 안내가 끝남', arrived && Math.abs(last.v) < 0.5 && last.driving && Number.isFinite(last.x), { v: +last.v.toFixed(2), at: [+last.x.toFixed(1), +last.z.toFixed(1)] });
  const shotArrive = await shot('03-arrived');

  // ---------- 4) 자동 운전 중 W → 직접 운전 ----------
  const back = places.find((p) => p.id !== target.id);
  let took = null;
  for (const p of [back, ...places].filter(Boolean)) {
    const r = await evaluate(`(() => { const r = __game.api.startAutoWalk(${JSON.stringify(p.id)}); return !!r?.ok; })()`);
    if (r) { took = p; break; }
  }
  if (took) {
    await sleep(1500);
    await hold('KeyW', 400);
    await sleep(300);
    n = await nav();
    out('자동 운전 중 W → 직접 운전 · 안내는 계속', n.mode === 'car' && !n.automatic && /길 안내/.test(n.hud ?? ''), { hud: n.hud });
  } else out('자동 운전 중 W → 직접 운전', false, { reason: '두 번째 목적지 없음' });

  // ---------- 5) 내리면 걷기 안내로 · 걷다가 타면 차 길로 ----------
  await stopCar();
  await press('KeyE');
  await waitFor('!__game.car.driving', 8000, 200).catch(() => {});
  await sleep(800);
  n = await nav();
  out('차에서 내리면 같은 목적지로 걷기 안내', !n.driving && n.mode === 'walk' && /걸어서/.test(n.hud ?? ''), { mode: n.mode, hud: n.hud });
  const shotWalk = await shot('04-walking-after-exit');
  await press('KeyE'); // 차 옆이라 다시 탐
  await waitFor('__game.car.driving', 8000, 200).catch(() => {});
  await sleep(800);
  n = await nav();
  out('걷기 안내 중 차를 타면 차 길 안내로', n.driving && n.mode === 'car' && /차로/.test(n.hud ?? ''), { mode: n.mode, hud: n.hud });
  await evaluate(`__game.api.stopNavigation()`);
  return [shotGuide, shotAuto, shotArrive, shotWalk];
}

try {
  const shots = await run();
  out('console 오류 없음', consoleErrors.length === 0, { errors: consoleErrors.slice(0, 10) });
  console.log(JSON.stringify({ summary: { pass: results.filter((x) => x.pass).length, fail: results.filter((x) => !x.pass).length }, shots }));
} catch (e) {
  out('스모크 중단', false, { error: String(e?.message || e).slice(0, 400), errors: consoleErrors.slice(0, 10) });
} finally {
  try { ws?.close(); } catch { /* */ }
  chrome.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 늦게 놓음 */ }
  process.exitCode = results.every((x) => x.pass) ? 0 : 1;
}
