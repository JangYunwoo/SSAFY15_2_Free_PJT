// ============================================================
//  13단계 출시 검증: 차량 생태계 브라우저 E2E · 성능 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173  (백엔드 CORS 허용 origin)
//  실행: node scripts/vehicle-release-browser.mjs [--url http://localhost:5173/] [--api http://localhost:18080] [--headless] [--shots ../docs/qa/screenshots]
//   1) 계정 A(브라우저): 가입 → 첫 차 → 디자인 저장 · 장착 → 꾸미기 창 · 디자인 장터 스크린샷
//   2) 키보드: 꾸미기 창 단추 이름 · Tab 이동 · 장터 펼치기(Enter)
//   3) 계정 B(node WebSocket): 같은 섬에 A 옆으로 → A 화면에 B 차(산 디자인 색) → 스크린샷
//   4) 성능: 다른 차 0대 / 10대 FPS · JS heap · renderer geometry/texture
//   5) 반복 로드: 같은 GLB 차 10대 × 20번 들어왔다 나감 → GLB 요청 1번 · geometry/texture 원래대로
//   6) 깨진 GLB · 깨진 외형 → 기본 차로
//  결과는 JSON 한 줄씩 stdout 에 (docs/qa/vehicle-release-report.md 에 옮겨 적음)
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const API = opt('api', 'http://localhost:18080');
const SHOTS = resolve(opt('shots', '../docs/qa/screenshots'));
const HEADLESS = args.includes('--headless');
const PORT = 9234;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ name, pass, ...data })); };

// ---------- Chrome + CDP ----------
const profile = mkdtempSync(join(tmpdir(), 'vehicle-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1600,900', '--force-device-scale-factor=1', '--js-flags=--expose-gc', '--enable-precise-memory-info',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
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
    } catch { /* 아직 안 떴음 */ }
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
async function open(url) {
  await send('Page.enable'); await send('Page.navigate', { url });
  try { await waitFor('window.__game && window.__game.api', 90000, 250); }
  catch (e) { console.error('page:', await evaluate('document.body?.innerText?.slice(0, 300)').catch(() => '?')); throw e; }
}
async function shot(name) {
  mkdirSync(SHOTS, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(SHOTS, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
const VK = { Tab: 9, Enter: 13, Escape: 27 };
const key = async (k, code = k) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: VK[k] ?? 0, ...(k === 'Enter' ? { text: String.fromCharCode(13) } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: VK[k] ?? 0 });
};


// ---------- 페이지 안 도우미 ----------
const DESIGN = (color) => `{ version: 1, vehicleAssetId: car, templateCode: 'seoul-car', templateVersion: 1, bodyColor: '${color}', secondaryColor: '#FFFFFF', finish: 'glossy', source: 'manual',
  decals: [{ ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.5, y: 0.66, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }] }`;
const fps = (ms = 3000) => evaluate(`(async () => {
  const t = []; const end = performance.now() + ${ms};
  await new Promise((done) => { const f = (now) => { t.push(now); now < end ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); });
  const d = t.slice(1).map((v, i) => v - t[i]).sort((a, b) => a - b);
  const avg = d.reduce((a, b) => a + b, 0) / d.length;
  globalThis.gc?.();
  const info = __game.world.renderer?.info ?? __game.renderer?.info;
  return { fps: +(1000 / avg).toFixed(1), p99ms: +d[Math.floor(d.length * 0.99)].toFixed(1), heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1),
    geometries: info?.memory.geometries, textures: info?.memory.textures, calls: info?.render.calls };
})()`);
const addCars = (n, v) => evaluate(`(() => { const p = __game.player.position;
  for (let i = 0; i < ${n}; i++) __game.others.add({ id: 'qa' + i, name: 'QA' + i, look: null,
    x: p.x + 3 + (i % 5) * 3, y: 0, z: p.z + 4 + Math.floor(i / 5) * 5, yaw: 0, a: 'idle', v: (${v})(i) });
  return __game.others.list.size; })()`);
const removeCars = (n) => evaluate(`(() => { for (let i = 0; i < ${n}; i++) __game.others.remove('qa' + i); return __game.others.list.size; })()`);
const PROC = `(i) => ({ vehicleAssetId: 'qa-car-' + i, glb: null, seq: Date.now(), tpl: { bodyClass: ['OPEN','KEI','SEDAN','SUV','SPORTS'][i % 5], grade: 'RARE',
  look: { b: '#' + (0x224466 + i * 0x101010).toString(16).slice(-6).toUpperCase(), s: '#FFFFFF', f: 'metallic', k: 'qa' + i } } })`;

async function accountA() {
  const r = await evaluate(`(async () => {
    const id = 'vq' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);
    const post = (p, b) => fetch('/api/v1' + p, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    await post('/auth/signup', { loginId: id, password: 'release-pass-1234', nickname: '검증' + id.slice(2, 6) });
    const l = await post('/auth/login', { loginId: id, password: 'release-pass-1234' });
    return { id, login: l.status };
  })()`);
  await open(URL_);
  // 새로고침 뒤 같은 세션으로 섬에 들어감 (e2e-drawn-vehicle 과 같은 길: 안내 화면 없이 바로 플레이)
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  r.joined = true;
  return r;
}

async function journeyA() {
  const r = await evaluate(`(async () => {
    const api = await import('/src/vehicle/customizationApi.js');
    const v = await import('/src/api/vehicleApi.js');
    const car = (await api.grantBaseVehicle()).vehicleAssetId;
    const saved = await api.createCustomization({ vehicleAssetId: car, name: '출시 검증', data: ${DESIGN('#C61E32')}, activate: true });
    const world = await v.findWorld(); await v.chooseVehicle(world.id, car);
    (await import('/src/game/ui.js')).ui.set({ garage: { tab: 'custom' } });
    return { car, active: saved.active };
  })()`);
  await waitFor('document.querySelector(".vc-market")', 20000, 200);
  await evaluate('document.querySelector(".vc-market").open = true');
  await waitFor('document.querySelector(".vc-market-list") || document.querySelector(".vc-market .garage-note")', 10000, 200);
  await sleep(800);
  const file = await shot('01-customization-and-design-market');
  out('A: 첫 차 · 디자인 저장 · 장착 · 꾸미기 창 · 디자인 장터', !!r.car && r.active, { car: r.car.slice(0, 8), screenshot: file });
  return r;
}

async function keyboard() {
  const a11y = await evaluate(`(() => {
    const root = document.querySelector('.vc-market').closest('[class*="garage"]') ?? document.body;
    const buttons = [...root.querySelectorAll('button, input, summary, [role="radio"], [role="tab"]')].filter((b) => !b.hidden && b.type !== 'hidden');
    const unnamed = buttons.filter((b) => !(b.textContent.trim() || b.getAttribute('aria-label') || b.getAttribute('title') || b.placeholder || b.labels?.length)).map((b) => b.outerHTML.slice(0, 80));
    return { focusable: buttons.length, unnamed };
  })()`);
  await evaluate('document.querySelector(".vc-market summary").focus(); document.querySelector(".vc-market").open = false');
  await key('Enter');
  await sleep(200);
  const opened = await evaluate('document.querySelector(".vc-market").open');
  const seen = new Set();
  let inside = 0;
  await evaluate('document.querySelector(".vc-market").closest("[class*=garage]").querySelector("button").focus()');
  for (let i = 0; i < 12; i++) {
    await key('Tab');
    const f = await evaluate('(() => { const a = document.activeElement; return { name: a?.textContent?.trim().slice(0, 20) || a?.getAttribute("aria-label") || a?.tagName, inside: !!a?.closest("[class*=garage]") }; })()');
    seen.add(f.name); if (f.inside) inside++;
  }
  out('키보드: 단추 이름 · 장터 Enter 로 펼치기 · Tab 이동', a11y.unnamed.length === 0 && opened && seen.size >= 6 && inside === 12, { ...a11y, enterOpens: opened, tabInsidePanel: inside, tabStops: [...seen] });
}

async function remoteB(carA) {
  // 계정 B 는 node 에서: 가입 · 첫 차 · 파랑 디자인 장착 → 섬 WebSocket 으로 A 옆에
  const jar = new Map();
  const call = async (method, path, body, idem) => {
    const headers = { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: new URL(URL_).origin };
    const csrf = jar.get('XSRF-TOKEN'); if (csrf) headers['X-XSRF-TOKEN'] = decodeURIComponent(csrf);
    if (idem) headers['Idempotency-Key'] = idem;
    const res = await fetch(API + '/api/v1' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text(); return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  await call('GET', '/me');
  const id = 'vb' + randomUUID().replace(/-/g, '').slice(0, 14);
  await call('POST', '/auth/signup', { loginId: id, password: 'release-pass-1234', nickname: 'B' + id.slice(2, 6) });
  await call('POST', '/auth/login', { loginId: id, password: 'release-pass-1234' });
  await call('GET', '/me');
  const car = (await call('POST', '/me/base-vehicle', null, randomUUID())).body.vehicleAssetId;
  const data = Function('car', `return ${DESIGN('#2266CC')}`)(car);
  const made = await call('POST', '/customizations', { vehicleAssetId: car, name: 'B 파랑', data, activate: true }, randomUUID());
  const worlds = (await call('GET', '/worlds')).body?.items ?? [];
  const world = worlds.find((w) => w.code === 'seoul-island') ?? worlds[0];
  await call('PUT', `/me/worlds/${world.id}/active-vehicle`, { vehicleAssetId: car });
  const pos = await evaluate('(() => { const p = __game.player.position; return { x: p.x, z: p.z }; })()');
  const sock = new WebSocket(API.replace(/^http/, 'ws') + '/ws/island', { headers: { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: new URL(URL_).origin } });
  await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  sock.send(JSON.stringify({ t: 'hello', x: pos.x + 4, y: 0, z: pos.z + 3, yaw: 1.2, a: 'idle', vehicle: car }));
  const shown = await waitFor(`[...__game.others.list.values()].some((r) => r.car.vehicleId === '${car}' && r.car.body)`, 20000, 250).catch(() => false);
  const debug = await evaluate(`(() => [...__game.others.list.values()].map((r) => ({ id: r.id, vehicleId: r.car.vehicleId, key: r.car.key, look: r.car.tpl?.look ?? null })))()`);
  const color = await evaluate(`(() => { const r = [...__game.others.list.values()].find((x) => x.car.vehicleId === '${car}');
    return r?.car.body?.userData.customization?.bodyColor ?? null; })()`);
  await evaluate(`import('/src/game/ui.js').then(({ ui }) => ui.set({ garage: null }))`);
  await sleep(1500);
  const file = await shot('02-two-accounts-remote-look');
  out('두 계정: A 화면에 B 차가 B 의 장착 디자인 색으로', !!shown && made.status === 201 && color === '#2266CC', { bodyColor: color, screenshot: file, others: debug });
  sock.close();
  return carA;
}

async function performanceAndLoads() {
  const base = await fps();
  await addCars(10, PROC);
  await sleep(1500);
  const ten = await fps();
  await removeCars(10);
  out('성능: 다른 차 0대 → 10대', ten.fps >= Math.min(30, base.fps * 0.8), { zero: base, ten });

  // 같은 GLB 차 10대가 20번 들어왔다 나감 (주소는 매번 새 서명처럼 쿼리만 다름)
  const GLB = `(i) => ({ vehicleAssetId: 'qa-glb', glb: '/models/king_sejong_statue.glb?sig=' + Math.random(), seq: Date.now(), tpl: { bodyClass: 'SUV', grade: 'COMMON' } })`;
  await evaluate('performance.clearResourceTimings(); performance.setResourceTimingBufferSize(5000)');
  await addCars(10, GLB); await sleep(3000); await removeCars(10);
  const first = await fps(1000);
  for (let round = 0; round < 20; round++) { await addCars(10, GLB); await sleep(150); await removeCars(10); }
  await sleep(500);
  const after = await fps(1000);
  const glbRequests = await evaluate(`performance.getEntriesByType('resource').filter((e) => e.name.includes('king_sejong_statue.glb')).length`);
  out('반복 로드: 같은 GLB 차 10대 × 20번 → GLB 한 번만 받음 · geometry/texture 원래대로', glbRequests === 1 && after.geometries <= first.geometries + 2 && after.textures <= first.textures + 2,
    { glbRequests, first: { geometries: first.geometries, textures: first.textures, heapMB: first.heapMB }, after: { geometries: after.geometries, textures: after.textures, heapMB: after.heapMB } });

  // 깨진 GLB · 깨진 외형 → 기본 차
  await addCars(2, `(i) => i === 0 ? { vehicleAssetId: 'qa-broken', glb: '/models/does-not-exist.glb', tpl: { bodyClass: 'SEDAN', grade: 'COMMON' } }
    : { vehicleAssetId: 'qa-badlook', glb: null, tpl: { bodyClass: 'KEI', grade: 'RARE', look: { b: 'red', s: 42, f: 'chrome' } } }`);
  await sleep(2500);
  const fallback = await evaluate(`(() => [...__game.others.list.values()].filter((r) => r.id === 'qa0' || r.id === 'qa1').map((r) => ({ id: r.id, body: !!r.car.body, chassis: r.car.body?.userData.chassis?.bodyClass ?? null, model: r.car.modelId })))()`);
  await removeCars(2);
  out('깨진 GLB · 깨진 외형 → 그 차종 기본 차', fallback.length === 2 && fallback.every((f) => f.body && !f.model), { fallback });
}

try {
  await connect();
  await send('Runtime.enable');
  await open(URL_);
  const a = await accountA();
  out('A: 가입 · 로그인', a.login === 200, a);
  const r = await journeyA();
  await keyboard();
  await remoteB(r.car);
  await performanceAndLoads();
} catch (e) { console.error(`✖ ${e.stack ?? e.message}`); process.exitCode = 1; }
finally {
  console.log(JSON.stringify({ summary: true, total: results.length, failed: results.filter((x) => !x.pass).length }));
  if (results.some((x) => !x.pass)) process.exitCode = 1;
  try { ws?.close(); } catch { /* 닫힘 */ } chrome.kill(); await sleep(500); try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome 이 아직 잡고 있음 */ }
}
