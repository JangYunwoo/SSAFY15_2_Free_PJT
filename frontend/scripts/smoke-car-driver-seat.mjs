// ============================================================
//  차에 탄 캐릭터 · 내린 차 브라우저 스모크 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173
//  실행: [SMOKE_DB_CONTAINER=<QA 전용 postgres>] [SMOKE_AI=1] node scripts/smoke-car-driver-seat.mjs [--headless] [--shots dir]
//   - 운전 중 캐릭터가 운전석에 앉아 보임 (차에 맞게 줄어 얼굴이 지붕 · 앞유리 위로) · 확대 스크린샷
//   - SMOKE_DB_CONTAINER 가 있으면 스포츠카(오픈형)로 · SMOKE_AI=1 이면 AI 차(지붕 있음)로도 (worker 필요)
//   - 다른 주민 운전자도 숨지 않고 같은 계산으로 앉음
//   - 내리면 차가 맵에서 사라지고(다시 타기 프롬프트 없음) V 로 다시 부르면 옴
//  결과는 JSON 한 줄씩. 하나라도 실패하면 종료 코드 1
// ============================================================
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const SHOTS = resolve(opt('shots', 'smoke-shots/car-driver-seat'));
const HEADLESS = args.includes('--headless');
const PORT = 9242;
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

const DB = process.env.SMOKE_DB_CONTAINER || '';
// 내 차 둘레만 확대해 찍기 (차 자리를 화면 좌표로 바꿔 자름)
async function closeUp(name) {
  const r = await evaluate(`(() => { const cam = __game.camera; if (!cam) return null; const v = __game.car.root.position.clone(); v.y += 0.2; v.project(cam);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight }; })()`);
  if (!r) return shot(name);
  const w = 260, h = 180;
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: Math.max(0, r.x - w / 2), y: Math.max(0, r.y - h / 2), width: w, height: h, scale: 2 } });
  mkdirSync(SHOTS, { recursive: true });
  const file = join(SHOTS, `${name}.png`); writeFileSync(file, Buffer.from(data, 'base64')); return file;
}
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();
const carInfo = () => evaluate(`(() => { const c = __game.car; const p = __game.player;
  return { visible: c.root.visible, parked: c.parked, driving: c.driving, playerVisible: p.visible, py: +p.position.y.toFixed(3), cy: +c.root.position.y.toFixed(3), it: !c.it.hidden }; })()`);
const avatarShown = () => evaluate(`(() => { let shown = 0, total = 0; __game.player.children.forEach((c) => { total++; if (c.visible) shown++; }); return { shown, total }; })()`);

async function run() {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }); // 앉은 캐릭터가 보이게 2배
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 90000, 250);
  const id = 'ds' + randomUUID().replace(/-/g, '').slice(0, 14);
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js');
    await call('POST', '/auth/signup', { loginId: '${id}', password: 'seat-pass-1234', nickname: '좌석' + '${id}'.slice(2, 6) });
    invalidateSession(); await call('POST', '/auth/login', { loginId: '${id}', password: 'seat-pass-1234' }); })()`);
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 90000, 250);
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  await sleep(500);
  await evaluate(`document.querySelector('.hint button, .tutorial-card button')?.click()`).catch(() => {});
  const shots = [];
  // 지붕 있는 차(스포츠카)로도: QA DB 에 냥을 넣고 사서 입힘
  if (DB && process.env.SMOKE_AI !== '1') { // AI 차 확인은 다른 계정으로 (차 보유 한도)
    const pid = await evaluate(`fetch('/api/v1/me', { credentials: 'include' }).then((r) => r.json()).then((m) => m.player.id)`);
    sql(`UPDATE players SET coin_balance = 9000 WHERE id = '${pid}'`);
    await evaluate(`(async () => { const m = await import('/src/api/vehicleModelApi.js'); const c = await import('/src/vehicle/customizationApi.js'); const v = await import('/src/api/vehicleApi.js');
      const car = (await c.grantBaseVehicle()).vehicleAssetId; const k = (await m.vehicleModels()).models.find((x) => x.bodyClass === 'SPORTS');
      await m.purchaseVehicleModel(k.modelCode); await m.applyVehicleModel(car, k.modelCode); const w = await v.findWorld(); await v.chooseVehicle(w.id, car); await __game.api.refreshMyCar?.(); })()`);
    await sleep(1500);
  }
  await press('KeyV');
  await waitFor('__game.car.parked', 20000, 200);
  await sleep(300);
  await press('KeyE');
  await waitFor('__game.car.driving', 10000, 200);
  await sleep(1500);
  const a = await avatarShown();
  out('운전 중 캐릭터가 보임 (몸 숨기지 않음)', a.shown > 0, a);
  shots.push(await shot('01-driving'));
  shots.push(await closeUp('01b-driving-closeup'));
  await hold('KeyW', 1200); await sleep(800);
  shots.push(await shot('02-open-moving'));
  for (let i = 0; i < 20 && Math.abs(await evaluate('__game.car.v')) > 0.2; i++) await hold('KeyS', 150);
  await press('KeyE');
  await sleep(800);
  // 지붕 있는 AI 차로도 (worker 가 떠 있을 때만): 그림 → AI 생성 → 저장 → 장착 → 타기
  if (DB && process.env.SMOKE_AI === '1') {
    for (let i = 0; i < 20 && Math.abs(await evaluate('__game.car.v')) > 0.2; i++) await hold('KeyS', 150);
    await press('KeyE'); await sleep(600);
    sql(`UPDATE players SET coin_balance = 2000 WHERE id = '${await evaluate(`fetch('/api/v1/me', { credentials: 'include' }).then((r) => r.json()).then((m) => m.player.id)`)}'`);
    const ok = await evaluate(`(async () => { const g = await import('/src/api/generationApi.js'); const v = await import('/src/api/vehicleApi.js');
      const W = 320, H = 200, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.fillStyle = '#2a6ed8'; x.fillRect(40, 85, 240, 60); x.beginPath(); x.ellipse(160, 88, 75, 40, 0, Math.PI, 0); x.fill();
      x.fillStyle = '#1e1e1e'; x.beginPath(); x.arc(90, 148, 24, 0, 7); x.fill(); x.beginPath(); x.arc(230, 148, 24, 0, 7); x.fill();
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      const f = await g.uploadImage(blob); const j = await g.createJob(f.fileId); const done = await g.watchJob(j.jobId).promise;
      if (done?.status !== 'SUCCEEDED') return { status: done?.status }; const saved = await g.saveJob(j.jobId);
      const w = await v.findWorld(); await v.chooseVehicle(w.id, saved.assetId); await __game.api.refreshMyCar?.(); return { ok: true }; })()`);
    out('AI 차 준비', !!ok?.ok, ok);
    // 넓은 광장 한가운데로 옮겨서 부름 (내린 자리가 좁을 수 있음)
    await evaluate(`__game.warp(0, 0)`); await sleep(500);
    await evaluate(`__game.api.callCar()`);
    await waitFor('__game.car.parked', 10000, 200).catch(() => {});
    // 주민 대화보다 차가 가깝게: 차 바로 옆으로 붙어서 E
    await evaluate(`(() => { const c = __game.car.pos; __game.warp(c.x + 0.4, c.z); })()`); await sleep(300);
    await press('KeyE'); await waitFor('__game.car.driving', 10000, 200); await sleep(1500);
    shots.push(await closeUp('04-ai-car-closeup'));
    for (let i = 0; i < 20 && Math.abs(await evaluate('__game.car.v')) > 0.2; i++) await hold('KeyS', 150);
    await press('KeyE'); await sleep(800);
  }
  // 다른 주민이 차를 몰 때도 운전석에 앉아 보임 (같은 계산 · 숨기지 않음)
  await evaluate(`(() => { const p = __game.player.position; const c = { x: p.x + 4, z: p.z + 2, h: 0.4, d: true };
    __game.others.add({ id: 'seat-qa', name: 'QA', look: null, x: c.x, y: 0.05, z: c.z, yaw: 0.4, a: 'sit', car: c, v: null }); })()`);
  await sleep(1500);
  const remote = await evaluate(`(() => { const r = __game.others.list.get('seat-qa'); if (!r) return null; let shown = 0; r.av.root.children.forEach((c) => { if (c.visible) shown++; });
    return { shown, scale: +r.av.root.scale.x.toFixed(3), carVisible: r.car?.root?.visible ?? null}; })()`);
  out('다른 주민 운전자도 보이고 차에 맞게 줄어 앉음', remote?.shown > 0 && remote.scale < 0.8 && remote.carVisible, remote ?? {});
  await evaluate(`__game.others.remove('seat-qa')`);
  const off = await carInfo();
  out('내리면 차가 맵에서 사라짐 (보이지 않음 · 다시 타기 안 뜸)', !off.visible && !off.parked && !off.it, off);
  shots.push(await shot('03-after-exit'));
  await press('KeyV');
  await waitFor('__game.car.parked', 20000, 200).catch(() => {});
  out('V 로 다시 부르면 옆에 옴', (await carInfo()).visible);
  return shots;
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
