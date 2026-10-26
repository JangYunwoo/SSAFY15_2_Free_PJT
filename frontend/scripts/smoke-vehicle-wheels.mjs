// ============================================================
//  바퀴 선택 정책 브라우저 스모크 (4단계 · Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080, QA 전용 DB) + 개발 서버(5173)
//        worker: FAKE_BODY=model GENERATION_PROVIDER=fake (바퀴가 차체와 한 몸인 AI 차체 · 바퀴 자리 표시)
//  실행: SMOKE_DB_CONTAINER=<QA 전용 postgres 컨테이너> node scripts/smoke-vehicle-wheels.mjs [--headless] [--shots dir]
//   1) AI 로 차 만들기 → 결과 화면 바퀴 고르기: 세 방식 · 자동 선택 이유 · 기본 바퀴로 바꾸면 미리보기에 바로
//   2) 기본 바퀴로 저장 → 섬에서 부르기: 바퀴 한 벌(기본 바퀴 4 · 템플릿 바퀴 숨김) · 성능 · 좌석 그대로
//   3) 재로그인 뒤 같은 바퀴 · 두 번째 계정이 받은 외형 w · 그 외형으로 그린 다른 주민 차도 기본 바퀴 4
//   4) 도로 레이스 출발해도 같은 차 · 내 차 > 색 바꾸기에서 생성된 바퀴로 바꾸면 섬 차도 바로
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
const SHOTS = resolve(opt('shots', 'smoke-shots/vehicle-wheels'));
const HEADLESS = args.includes('--headless');
const DB = process.env.SMOKE_DB_CONTAINER || '';
const PORT = 9241;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ name, pass, ...data })); };
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

const work = mkdtempSync(join(tmpdir(), 'wheels-'));
const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const W = 640, H = 400, px = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let c = [255, 255, 255, 255];
  if ((x > 80 && x < 560 && y > 170 && y < 290) || inE(x, y, 320, 175, 150, 80)) c = [40, 110, 220, 255];
  if (inE(x, y, 180, 295, 48, 48) || inE(x, y, 460, 295, 48, 48)) c = [30, 30, 30, 255];
  px.set(c, (y * W + x) * 4);
}
const carPng = join(work, 'car.png');
writeFileSync(carPng, await encodePng({ width: W, height: H, data: px }));

const profile = mkdtempSync(join(tmpdir(), 'wheels-chrome-'));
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
  if (sel) clip = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height, scale: 1 }; })()`);
  await sleep(200);
  const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
  const file = join(SHOTS, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
const KEY = { KeyE: ['e', 69], KeyW: ['w', 87], KeyS: ['s', 83], KeyV: ['v', 86] };
async function keyDown(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk, text: key }); }
async function keyUp(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk }); }
async function press(code) { await keyDown(code); await sleep(60); await keyUp(code); }
async function hold(code, ms) { await keyDown(code); await sleep(ms); await keyUp(code); }
const button = (t) => `[...document.querySelectorAll('#garage button')].find((b) => b.textContent.trim().replace(/^✓ /, '').startsWith(${JSON.stringify(t)}))`;
async function clickButton(t, timeout = 15000) { await waitFor(`${button(t)} && !${button(t)}.disabled`, timeout); await evaluate(`${button(t)}.click()`); }
const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`);

async function load() { await send('Page.navigate', { url: URL_ }); await waitFor('window.__game && window.__game.api', 90000, 250); }
async function login(id) {
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js'); invalidateSession(); await call('POST', '/auth/login', { loginId: '${id}', password: 'wheel-pass-1234' }); })()`);
  await load();
  const me = await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); return me; })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  return me.player.id;
}
// 차(또는 다른 주민 차)의 바퀴: 기본 바퀴(몸통 안) 수 · 섬 템플릿 바퀴 보이는 수
const wheelsOf = (expr) => `(() => { const c = ${expr}; if (!c?.body) return null; let def = 0, marked = 0;
  c.body.traverse((o) => { if (o.userData?.seoulislandDefaultWheel) def++; if (o.isMesh && o.geometry?.attributes?._si_wheel_0) marked++; });
  return { defaultWheels: def, templateVisible: (c.wheels ?? []).filter((w) => w.visible).length, markedMeshes: marked }; })()`;
const myCar = () => evaluate(`(() => { const w = ${wheelsOf('__game.car')}; const c = __game.car; return { ...w, parked: c.parked, driving: c.driving, maxSpeed: c.tpl?.physics?.maxSpeed, seat: c.tpl?.attachment?.seat, size: c.tpl?.size }; })()`);
async function summon() {
  await evaluate('__game.api.closeGarage()');
  await sleep(300);
  await press('KeyV');
  await waitFor('__game.car.parked', 20000, 200);
  await sleep(800);
}

async function run() {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  // 3D 미리보기를 2배 픽셀로 (바퀴 둘레 · 숨긴 자리 경계가 스크린샷에 보이게) — 렌더러가 만들어지기 전에
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  await load();
  const id = 'wh' + randomUUID().replace(/-/g, '').slice(0, 14);
  await evaluate(`(async () => { const { call } = await import('/src/api/v1.js'); await call('POST', '/auth/signup', { loginId: '${id}', password: 'wheel-pass-1234', nickname: '바퀴' + '${id}'.slice(2, 6) }); })()`);
  const pid = await login(id);
  sql(`UPDATE players SET coin_balance = 500 WHERE id = '${pid}'`);
  await login(id);

  // ---------- 1) AI 로 만들기 → 결과 화면 바퀴 고르기 ----------
  await evaluate("__game.api.openGarage('draw', 'dealer')");
  await waitFor('document.querySelectorAll(".vce-card").length === 2 && document.querySelector(".vce-card").getAttribute("aria-disabled") === "false"', 20000, 200);
  await evaluate(`[...document.querySelectorAll('.vce-card')].find((c) => c.querySelector('b')?.textContent === 'AI로 새 자동차 만들기').click()`);
  await waitFor('document.querySelector("#garage input[type=file]")', 10000);
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#garage input[type=file]' });
  await send('DOM.setFileInputFiles', { nodeId, files: [carPng] });
  await waitFor('document.querySelector("#garage .drawn-upload img")', 10000);
  await clickButton('AI로 정교하게 만들기');
  await clickButton('AI로 만들기');
  await waitFor('document.querySelector("#garage .ai-result .wheel-choice [role=radiogroup]")', 90000, 300);
  await sleep(1500);
  const panel = await evaluate(`(() => { const p = document.querySelector('#garage .wheel-choice');
    return { enabled: [...p.querySelectorAll('[role=radio]')].filter((b) => !b.disabled).map((b) => b.textContent.replace('✓ ', '')), checked: p.querySelector('[aria-checked=true]')?.textContent, text: p.innerText }; })()`);
  out('결과 화면: 세 방식 · 자동 선택 기본 · 자동 결과 이유', panel.enabled.length === 3 && /자동 선택/.test(panel.checked) && /생성된 바퀴가 안정적이어서|기본 바퀴를 사용해요/.test(panel.text), panel);
  await evaluate(`${button('왼쪽 측면')}?.click()`);
  await sleep(1200);
  const shotAuto = await shot('01-result-auto', '#garage .ai-compare figure:nth-child(2) .veh-preview');
  await clickButton('안정적인 기본 바퀴');
  await sleep(1000);
  const picked = await evaluate(`document.querySelector('#garage .wheel-choice [aria-checked=true]')?.textContent`);
  const shotDefault = await shot('02-result-default-wheels', '#garage .ai-compare figure:nth-child(2) .veh-preview');

  out('기본 바퀴를 고르면 미리보기에 바로 (선택 표시 ✓)', /✓ 안정적인 기본 바퀴/.test(picked), { picked });

  // ---------- 2) 저장 → 섬 ----------
  await clickButton('저장하고 꾸미기');
  await waitFor(`!document.querySelector('#garage .ai-result') || /내 차가 됐어요|벨을 내고/.test(document.querySelector('#garage')?.innerText ?? '')`, 30000, 300).catch(() => {});
  await sleep(1500);
  const asset = await evaluate(`(async () => { const v = await import('/src/api/vehicleApi.js'); const list = await v.myVehicles(); const car = list.find((x) => x.appearanceKind !== 'PROCEDURAL') ?? list[0];
    return { assetId: car?.assetId, appearance: car?.appearance, revision: car?.appearanceRevision }; })()`);
  out('저장: 서버 외형에 바퀴 방식 default', asset.appearance?.wheels === 'default', asset);
  await evaluate(`(async () => { const v = await import('/src/api/vehicleApi.js'); const w = await v.findWorld(); await v.chooseVehicle(w.id, '${asset.assetId}'); await __game.api.refreshMyCar?.(); })()`).catch(() => {});
  await summon();
  let c = await myCar();
  out('섬: 바퀴 한 벌 (기본 바퀴 4 · 템플릿 바퀴 0)', c.defaultWheels === 4 && c.templateVisible === 0, c);
  const perf = { maxSpeed: c.maxSpeed, seat: c.seat, size: c.size };
  const shotIsland = await shot('03-island-default-wheels');

  // ---------- 3) 재로그인 · 두 번째 계정 · 다른 주민 차 ----------
  await evaluate(`(async () => { const { authApi } = await import('/src/api/authApi.js'); await authApi.logout(); })()`);
  await load();
  await login(id);
  await summon();
  c = await myCar();
  out('재로그인 뒤 같은 바퀴 · 성능 · 좌석 · 크기 그대로', c.defaultWheels === 4 && c.templateVisible === 0 && JSON.stringify({ maxSpeed: c.maxSpeed, seat: c.seat, size: c.size }) === JSON.stringify(perf), c);

  const jar = new Map();
  let token = null;
  const callB = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: new URL(URL_).origin };
    if (token) headers[token.headerName] = token.token;
    const res = await fetch(API + '/api/v1' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const ck of res.headers.getSetCookie?.() ?? []) { const [kv] = ck.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
  };
  token = (await callB('GET', '/auth/csrf')).body;
  const idB = 'wb' + randomUUID().replace(/-/g, '').slice(0, 14);
  await callB('POST', '/auth/signup', { loginId: idB, password: 'wheel-pass-1234', nickname: 'B' + idB.slice(2, 6) });
  await callB('POST', '/auth/login', { loginId: idB, password: 'wheel-pass-1234' });
  const msgs = [];
  const sock = new WebSocket(API.replace(/^http/, 'ws') + '/ws/island', { headers: { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: new URL(URL_).origin } });
  await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  sock.onmessage = (e) => { if (typeof e.data === 'string') { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } } };
  sock.send(JSON.stringify({ t: 'hello', x: 0, y: 0, z: 0, yaw: 0, a: 'idle' }));
  const views = (o) => (!o || typeof o !== 'object' ? [] : o.vehicleAssetId === asset.assetId && o.app ? [o] : Object.values(o).flatMap(views));
  let seen = null;
  for (let i = 0; i < 80 && !seen; i++) { seen = msgs.flatMap(views)[0] ?? null; if (!seen) await sleep(100); }
  out('두 번째 계정이 받은 A 차 외형: w = default', seen?.app?.w === 'default', { app: seen?.app ?? null });
  // 같은 차 정보로 다른 주민 차를 그려 봄 (다른 주민 화면과 같은 RemoteCar 코드)
  if (seen) {
    await evaluate(`(() => { const p = __game.player.position; __game.others.add({ id: 'wheel-qa', name: 'QA', look: null, x: p.x + 4, y: 0, z: p.z + 4, yaw: 0, a: 'idle', v: ${JSON.stringify(seen)} }); })()`);
    await waitFor(`(() => { const r = __game.others.list.get('wheel-qa'); let d = 0; r?.car?.body?.traverse((o) => { if (o.userData?.seoulislandDefaultWheel) d++; }); return d > 0; })()`, 20000, 250).catch(() => {});
    const remote = await evaluate(wheelsOf(`__game.others.list.get('wheel-qa')?.car`));
    out('다른 주민 차도 같은 바퀴 (기본 바퀴 4 · 템플릿 0)', remote?.defaultWheels === 4 && remote?.templateVisible === 0, remote ?? {});
    await evaluate(`__game.others.remove('wheel-qa')`);
  } else out('다른 주민 차도 같은 바퀴', false, { reason: '외형을 받지 못함' });

  // ---------- 4) 레이스 · 생성된 바퀴로 바꾸기 ----------
  await press('KeyE');
  await waitFor('__game.car.driving', 10000, 200);
  const race = await evaluate(`(() => { const ids = [...__game.roadRaces.courses.keys()]; return __game.roadRaces.start(ids[0]); })()`);
  await sleep(1500);
  c = await myCar();
  out('도로 레이스: 같은 차 · 같은 바퀴', race && c.driving && c.defaultWheels === 4 && c.templateVisible === 0, c);
  const shotRace = await shot('04-road-race');
  await evaluate(`__game.roadRaces.abort?.('smoke')`);
  for (let i = 0; i < 20 && Math.abs(await evaluate('__game.car.v')) > 0.2; i++) await hold('KeyS', 150);
  await press('KeyE');
  await waitFor('!__game.car.driving', 8000, 200).catch(() => {});

  await evaluate(`__game.api.openGarage('mine')`);
  await waitFor(`[...document.querySelectorAll('#garage .garage-paint')].length > 0`, 15000, 200);
  await evaluate(`document.querySelector('#garage .garage-paint').click()`);
  await waitFor('document.querySelector("#garage .paint-editor .wheel-choice [role=radiogroup]")', 20000, 200);
  await sleep(1200);
  await clickButton('생성된 바퀴 유지');
  await clickButton('바퀴 저장');
  await waitFor(`/바퀴를 저장했어요/.test(document.querySelector('#garage .paint-editor')?.innerText ?? '')`, 15000, 200);
  const changed = await (async () => { for (let i = 0; i < 50; i++) { const m = msgs.filter((x) => x.t === 'vehicle-appearance' && x.vehicleAssetId === asset.assetId).pop(); if (m) return m; await sleep(100); } return null; })();
  await sleep(800);
  c = await myCar();
  out('생성된 바퀴로 바꿔 저장 → 섬 차 바로 바뀜 (기본 바퀴 0 · 템플릿 0 · GLB 바퀴)', c.defaultWheels === 0 && c.templateVisible === 0, c);
  out('두 번째 계정에도 새 외형 (w = generated)', changed?.app?.w === 'generated', { app: changed?.app ?? null });
  const shotEditor = await shot('05-editor-generated', '#garage .paint-editor');
  sock.close();
  return [shotAuto, shotDefault, shotIsland, shotRace, shotEditor];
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
