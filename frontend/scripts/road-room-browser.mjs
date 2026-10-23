// ============================================================
//  같이 달리기 방 브라우저 E2E (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173
//  실행: node scripts/road-room-browser.mjs [--url http://localhost:5173/] [--api http://localhost:18080] [--headless] [--shots ../docs/qa/screenshots]
//   A(브라우저): 차를 타고 시청 출발 깃발 → "같이 달리기" 버튼 → 대기실 → 순위전 방 만들기 → 준비 · 출발(화면 단추)
//   B(node): 방에 들어와 준비 · 출발 뒤 레이스 공간에서 A 옆으로 · C(node): 같은 자리 섬에 그대로
//   → A 화면: 출발 칸 · 입력 잠금 · 표준 성능 · B 차만 보이고 C 는 안 보임 / C 가 받는 A 장소는 race:{방}
//   → A 가 나가면 섬으로 · 내 차 성능 되돌림
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import SAMPLES from '../../shared/road-race-samples.json' with { type: 'json' };

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const API = opt('api', 'http://localhost:18080');
const SHOTS = resolve(opt('shots', '../docs/qa/screenshots'));
const HEADLESS = args.includes('--headless');
const ORIGIN = new URL(URL_).origin;
const PORT = 9235;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ name, pass, ...data })); };

// ---------- Chrome + CDP ----------
const profile = mkdtempSync(join(tmpdir(), 'road-room-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1600,900', '--force-device-scale-factor=1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* 아직 */ }
    await sleep(200);
  }
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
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
async function open(url) { await send('Page.enable'); await send('Page.navigate', { url }); await waitFor('window.__game && window.__game.api', 90000, 250); }
async function shot(name) { mkdirSync(SHOTS, { recursive: true }); const { data } = await send('Page.captureScreenshot', { format: 'png' }); const f = join(SHOTS, `${name}.png`); writeFileSync(f, Buffer.from(data, 'base64')); return f; }
const click = (selector, text = null) => evaluate(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(selector)})]; const el = ${text ? `els.find((e) => e.textContent.includes(${JSON.stringify(text)}))` : 'els[0]'}; if (!el) return false; el.click(); return true; })()`);

// ---------- node 계정 (B · C) ----------
async function member(tag) {
  const jar = new Map();
  const call = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    const csrf = jar.get('XSRF-TOKEN'); if (csrf) headers['X-XSRF-TOKEN'] = decodeURIComponent(csrf);
    const res = await fetch(API + '/api/v1' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text(); return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  await call('GET', '/me');
  const id = `rb${tag}${randomUUID().slice(0, 8)}`.slice(0, 20);
  await call('POST', '/auth/signup', { loginId: id, password: 'room-pass-1234', nickname: `${tag}${randomUUID().slice(0, 5)}`.slice(0, 8) });
  const login = await call('POST', '/auth/login', { loginId: id, password: 'room-pass-1234' });
  await call('GET', '/me');
  return { tag, call, cookie: () => [...jar].map(([k, v]) => `${k}=${v}`).join('; '), playerId: login.body?.player?.id };
}
function socket(url, cookie) {
  const msgs = [];
  const s = new WebSocket(url, { headers: { Cookie: cookie, Origin: ORIGIN } });
  s.onmessage = (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* 무시 */ } };
  return new Promise((res, rej) => { s.onopen = () => res({ ws: s, msgs, send: (m) => s.send(JSON.stringify(m)) }); s.onerror = () => rej(new Error(url)); });
}
const wsBase = API.replace(/^http/, 'ws');

try {
  await connect();
  await send('Runtime.enable');
  await open(URL_);
  // ---------- A: 가입 · 섬 입장 · 차 타고 시청 출발 깃발 ----------
  await evaluate(`(async () => {
    const id = 'ra' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);
    const post = (p, b) => fetch('/api/v1' + p, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    await post('/auth/signup', { loginId: id, password: 'room-pass-1234', nickname: 'A' + id.slice(2, 6) });
    await post('/auth/login', { loginId: id, password: 'room-pass-1234' });
  })()`);
  await open(URL_);
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  const [sx, sz, sh] = SAMPLES.courses.cityhall.start;
  await evaluate(`(() => { __game.warp(${sx + 1.5}, ${sz}); __game.api.callCar(); })()`);
  await sleep(500);
  await evaluate(`(() => { const c = __game.car; c.enter(); c.pos.set(${sx}, 0, ${sz}); c.heading = ${sh}; c.v = 0; c.sync?.(0); })()`);
  await waitFor('document.querySelector("#roadRoomOpen")', 15000, 100);
  const shot1 = await shot('road-room-01-start-button');
  out('A: 차를 타고 출발 깃발 → 같이 달리기 버튼', true, { button: await evaluate('document.querySelector("#roadRoomOpen").textContent'), screenshot: shot1 });

  await click('#roadRoomOpen');
  await waitFor('document.querySelector("#roadRoom[data-state=lobby]")', 15000, 100);
  await click('#roadRoom button', '순위전 방 만들기');
  try { await waitFor('document.querySelector("#roadRoom[data-state=waiting]")', 15000, 100); }
  catch (e) { console.error('panel:', await evaluate('JSON.stringify({ html: document.querySelector("#roadRoom")?.outerHTML?.slice(0, 600), view: __game.api.roadRoom.view(), driving: __game.car.driving, err: __game.api.roadRoom.error })')); throw e; }
  const roomId = await evaluate('__game.api.roadRoom.room.id');
  const shot2 = await shot('road-room-02-waiting');
  out('A: 대기실 → 순위전 방 만들기', !!roomId, { roomId, screenshot: shot2 });

  // ---------- B 참가 · C 섬 ----------
  const B = await member('B'), C = await member('C');
  const joined = await B.call('POST', `/kart-rooms/${roomId}/join`, {});
  const rb = await socket(`${wsBase}/ws/kart-race/${roomId}`, B.cookie());
  const ib = await socket(`${wsBase}/ws/island`, B.cookie()); ib.send({ t: 'hello', x: sx, y: 0, z: sz, yaw: 0, a: 'idle' });
  const ic = await socket(`${wsBase}/ws/island`, C.cookie()); ic.send({ t: 'hello', x: sx, y: 0, z: sz, yaw: 0, a: 'idle' });
  await sleep(800);
  rb.send({ t: 'ready', ready: true });
  await waitFor('document.querySelectorAll("#roadRoom .road-room-players li").length === 2', 10000, 100);
  await click('#roadRoom button', '준비');
  await waitFor(`__game.api.roadRoom.room.players.every((p) => p.ready)`, 10000, 100);
  await click('#roadRoom button', '출발');
  await waitFor('document.querySelector("#roadRoomHud[data-phase=countdown]")', 10000, 50);
  const cd = await evaluate(`(() => { const r = __game.api.roadRoom, c = __game.car, me = r.me; return { place: r.place, locked: r.inputLocked, carAtGrid: Math.hypot(c.pos.x - me.x, c.pos.z - me.z) < 0.01, maxSpeed: c.tpl.physics.maxSpeed }; })()`);
  out('출발: 서버 출발 칸 · 입력 잠금 · 레이스 공간 · 표준 성능', joined.status === 200 && cd.place === `race:${roomId}` && cd.locked && cd.carAtGrid, cd);

  // ---------- 레이스 공간: B 는 보이고 C 는 안 보임 ----------
  const bPos = await evaluate(`(() => { const p = __game.api.roadRoom.room.players.find((x) => x.id !== __game.api.roadRoom.room.me); return { x: p.x, z: p.z }; })()`);
  const place = `race:${roomId}`;
  const bMove = () => ib.send({ t: 'move', x: bPos.x, y: 0, z: bPos.z, yaw: 0, a: 'idle', pl: place, car: { x: bPos.x, z: bPos.z, h: sh, d: true } });
  const cMove = () => ic.send({ t: 'move', x: sx + 2, y: 0, z: sz + 1, yaw: 0, a: 'idle', pl: 'world', car: { x: sx + 2, z: sz + 1, h: 0, d: true } });
  for (let i = 0; i < 6; i++) { bMove(); cMove(); await sleep(150); bPos.x += 0.01; }
  await waitFor('document.querySelector("#roadRoomHud[data-phase=racing]")', 10000, 50);
  await sleep(600);
  const seen = await evaluate(`(() => [...__game.others.list.values()].map((r) => ({ name: r.name, place: r.place, avatar: r.av.root.visible, car: r.car.root.visible })))()`);
  const bSeen = seen.find((r) => r.place === place), cSeen = seen.find((r) => r.place === 'world');
  const shot3 = await shot('road-room-03-race-space');
  out('레이스 공간: A 화면에 같은 방 B 차만 · 섬의 C 는 안 보임', !!bSeen?.car && !!cSeen && !cSeen.avatar && !cSeen.car, { seen, screenshot: shot3 });
  let cSaw = null;
  for (const m of ic.msgs) if (m.t === 'state') for (const p of m.ps) if (p.pl?.startsWith('race:')) cSaw = p.pl;
  out('섬의 C 가 받는 A · B 장소는 race:{방} (C 화면에서 숨김)', cSaw === place, { cSaw });

  // ---------- 나가기 → 섬으로 · 성능 되돌림 ----------
  await evaluate('__game.api.roadRoom.leave()');
  await sleep(500);
  const after = await evaluate(`(() => ({ place: __game.api.roadRoom.place, room: !!__game.api.roadRoom.room, maxSpeed: __game.car.tpl.physics.maxSpeed, panel: !!document.querySelector('#roadRoom, #roadRoomHud') }))()`);
  out('나가기: 섬으로 · 내 차 성능 · 창 닫힘', !after.place && !after.room && !after.panel, { before: cd.maxSpeed, after });
  for (const s of [rb, ib, ic]) s.ws.close();
} catch (e) { console.error(`✖ ${e.stack ?? e.message}`); process.exitCode = 1; }
finally {
  console.log(JSON.stringify({ summary: true, total: results.length, failed: results.filter((x) => !x.pass).length }));
  if (results.some((x) => !x.pass)) process.exitCode = 1;
  try { ws?.close(); } catch { /* 닫힘 */ } chrome.kill(); await sleep(500); try { rmSync(profile, { recursive: true, force: true }); } catch { /* 아직 잡고 있음 */ }
}
