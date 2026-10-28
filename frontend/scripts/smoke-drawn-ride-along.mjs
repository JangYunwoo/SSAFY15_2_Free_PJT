// ============================================================
//  그린 탈것 같이 타기 브라우저 스모크 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080, QA 전용 DB) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173
//  실행: SMOKE_DB_CONTAINER=<QA 전용 postgres 컨테이너> node scripts/smoke-drawn-ride-along.mjs [--headless] [--shots dir]
//   1) 운전자 A(브라우저): 그림 올리기 → 3D 탈것 만들기 → 저장하고 섬에서 타기 → E 로 탐
//   2) 친구 B(node · 섬 WebSocket): QA DB 에서 친구로 맺고 A 차 옆에서 ride.ask
//   3) A 화면에 동승 요청 → Y 수락 → B 가 ride 알림(운전자 A · 동승자 B) · A 화면에 "같이 타고 있어요"
//   4) A 가 달리면 B 는 그 탈것 자리를 따라감 (서버가 정한 자리) → B 가 ride.leave 로 내림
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
const API = opt('api', 'http://localhost:18080');
const SHOTS = resolve(opt('shots', 'smoke-shots/drawn-ride-along'));
const HEADLESS = args.includes('--headless');
const DB = process.env.SMOKE_DB_CONTAINER || '';
const PORT = 9237;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ name, pass, ...data })); };
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

// 노란 자동차 옆모습 그림 (바퀴 둘)
const work = mkdtempSync(join(tmpdir(), 'drawn-ride-'));
const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const W = 640, H = 400, px = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let c = [255, 255, 255, 255];
  if ((x > 80 && x < 560 && y > 170 && y < 290) || inE(x, y, 320, 175, 150, 80)) c = [250, 200, 40, 255];
  if (inE(x, y, 180, 295, 48, 48) || inE(x, y, 460, 295, 48, 48)) c = [30, 30, 30, 255];
  px.set(c, (y * W + x) * 4);
}
const carPng = join(work, 'car.png');
writeFileSync(carPng, await encodePng({ width: W, height: H, data: px }));

// ---------- Chrome + CDP ----------
const profile = mkdtempSync(join(tmpdir(), 'drawn-ride-chrome-'));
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
const KEY = { KeyE: ['e', 69], KeyW: ['w', 87], KeyY: ['y', 89], KeyV: ['v', 86] };
async function keyDown(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk, text: key }); }
async function keyUp(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk }); }
async function press(code) { await keyDown(code); await sleep(60); await keyUp(code); }
async function hold(code, ms) { await keyDown(code); await sleep(ms); await keyUp(code); }
const button = (text) => `[...document.querySelectorAll('#garage button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)})`;
async function clickButton(text, timeout = 15000) { await waitFor(`${button(text)} && !${button(text)}.disabled`, timeout); await evaluate(`${button(text)}.click()`); }

// 친구 B: node 에서 가입 · 로그인(CSRF) → 섬 WebSocket
async function friendB() {
  const jar = new Map();
  let token = null;
  const call = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: new URL(URL_).origin };
    if (token) headers[token.headerName] = token.token;
    const res = await fetch(API + '/api/v1' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text(); return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  token = (await call('GET', '/auth/csrf')).body;
  const id = 'rb' + randomUUID().replace(/-/g, '').slice(0, 14);
  await call('POST', '/auth/signup', { loginId: id, password: 'ride-pass-1234', nickname: 'B' + id.slice(2, 6) });
  await call('POST', '/auth/login', { loginId: id, password: 'ride-pass-1234' });
  token = (await call('GET', '/auth/csrf')).body;
  const me = (await call('GET', '/me')).body;
  return { jar, me, cookie: () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
}

async function run() {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 90000, 250);
  // ---------- 1) 운전자 A ----------
  const idA = 'ra' + randomUUID().replace(/-/g, '').slice(0, 14);
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js');
    await call('POST', '/auth/signup', { loginId: '${idA}', password: 'ride-pass-1234', nickname: 'A' + '${idA}'.slice(2, 6) });
    invalidateSession(); await call('POST', '/auth/login', { loginId: '${idA}', password: 'ride-pass-1234' }); })()`);
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 90000, 250);
  const meA = await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); return me; })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await waitFor('document.querySelector("#garage")', 10000);
  // 새 화면이면 처음 탭이 "만드는 방식" → 그리기 탭으로
  await evaluate(`[...document.querySelectorAll('#garage .garage-tabs .btn')].find((b) => b.textContent.trim() === '그리기')?.click()`);
  await waitFor('document.querySelector("#garage input[type=file]")', 10000);
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#garage input[type=file]' });
  await send('DOM.setFileInputFiles', { nodeId, files: [carPng] });
  await waitFor('document.querySelector("#garage .drawn-upload img")', 10000);
  await clickButton('3D 탈것 만들기');
  await clickButton('꾸미기 완료', 30000); // 만든 뒤 모양 · 색칠 · 바퀴 단계를 지나야 타기 단추가 나옴
  await evaluate(`window.confirm = () => false`);
  await clickButton('💾 저장하고 섬에서 타기', 30000)
    .catch(async (e) => { console.error('garage:', await evaluate(`document.querySelector('#garage')?.innerText?.slice(0, 800)`)); throw e; });
  await waitFor('!document.querySelector("#garage")', 30000);
  await waitFor('__game.car.parked', 20000, 200);
  await press('KeyE');
  await waitFor('__game.car.driving', 10000, 200);
  const carA = await evaluate(`(() => { const c = __game.car; return { x: c.pos.x, z: c.pos.z, body: c.body?.name ?? null, chassis: c.tpl?.code ?? null }; })()`);
  const selected = DB ? sql(`SELECT count(*) FROM player_drawn_vehicle_selections WHERE player_id = '${meA.player.id}'`) : '?';
  out('A: 그린 탈것 저장 · 소환 · 운전', carA.body === 'drawn-vehicle-body' && selected === '1', { ...carA, selected });

  // ---------- 2) 친구 B ----------
  if (!DB) { out('친구 맺기', false, { blocked: 'SMOKE_DB_CONTAINER 없음' }); return []; }
  const B = await friendB();
  sql(`INSERT INTO friendships(requester_id, addressee_id, status, accepted_at) VALUES ('${meA.player.id}', '${B.me.player.id}', 'ACCEPTED', now())`);
  // A 화면이 친구 목록을 다시 받게 (같이 타기 프롬프트는 친구 차에만)
  const msgs = [];
  const sock = new WebSocket(API.replace(/^http/, 'ws') + '/ws/island', { headers: { Cookie: B.cookie(), Origin: new URL(URL_).origin } });
  await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  sock.onmessage = (e) => { if (typeof e.data === 'string') { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } } };
  sock.send(JSON.stringify({ t: 'hello', x: carA.x + 2, y: 0, z: carA.z, yaw: 0, a: 'idle' }));
  const until = async (f, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = f(); if (v) return v; await sleep(100); } return null; };
  const welcome = await until(() => msgs.find((m) => m.t === 'welcome'));
  const aId = await evaluate('__game.others.me.id');
  const seenA = welcome?.players?.find?.((p) => p.id === aId);
  out('B 가 섬에 들어와 A 의 그린 탈것을 봄 (dv)', !!seenA?.dv?.id, { dv: seenA?.dv ?? null });

  // ---------- 3) 타기 요청 → 수락 ----------
  sock.send(JSON.stringify({ t: 'ride.ask', to: aId }));
  const denied = await until(() => msgs.find((m) => m.t === 'ride.denied'), 2500);
  out('그린 탈것이라 거절되지 않음', !denied, { denied: denied?.reason ?? null });
  await waitFor('document.querySelector(".car-ride-req")', 10000, 200).catch(() => {});
  const reqShown = await evaluate(`document.querySelector('.car-ride-req')?.innerText ?? null`);
  const shotReq = await shot('01-ride-request');
  await press('KeyY');
  const on = await until(() => msgs.find((m) => m.t === 'ride' && m.rider));
  await waitFor('document.querySelector(".car-ride-pill")', 10000, 200).catch(() => {});
  const pill = await evaluate(`document.querySelector('.car-ride-pill')?.innerText ?? null`);
  out('A 화면에 동승 요청 → Y 수락 → B 탑승', !!reqShown && on?.driver === aId && on?.rider === welcome?.you, { reqShown, ride: on ? { driver: on.driver, rider: on.rider } : null });
  out('A 화면에 "같이 타고 있어요" 표시', /같이 타고 있어요/.test(pill ?? ''), { pill });
  const shotOn = await shot('02-riding-together');

  // ---------- 4) 달리면 B 도 따라감 ----------
  const before = await evaluate(`({ x: __game.car.pos.x, z: __game.car.pos.z })`);
  await hold('KeyW', 2500);
  const after = await evaluate(`({ x: __game.car.pos.x, z: __game.car.pos.z, driving: __game.car.driving })`);
  out('B 를 태우고 달림', after.driving && Math.hypot(after.x - before.x, after.z - before.z) > 1, { moved: +Math.hypot(after.x - before.x, after.z - before.z).toFixed(2) });
  sock.send(JSON.stringify({ t: 'ride.leave' }));
  const off = await until(() => msgs.find((m) => m.t === 'ride' && !m.rider && m !== on), 8000);
  await sleep(800);
  const pillAfter = await evaluate(`document.querySelector('.car-ride-pill')?.innerText ?? null`);
  out('B 가 내리면 A 화면 표시도 사라짐', !!off && !pillAfter, { off: !!off, pillAfter });
  sock.close();
  return [shotReq, shotOn];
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
  for (const d of [profile, work]) { try { rmSync(d, { recursive: true, force: true }); } catch { /* 크롬이 늦게 놓음 */ } }
  process.exitCode = results.every((x) => x.pass) ? 0 : 1;
}
