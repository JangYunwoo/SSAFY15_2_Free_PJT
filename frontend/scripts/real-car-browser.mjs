// ============================================================
//  실제 차 모델 브라우저 점검 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173  (docs/qa/vehicle-release-report.md "다시 돌리는 법")
//  실행: node scripts/real-car-browser.mjs [--url http://localhost:5173/] [--db-container seoulisland-release-qa-pg] [--headless] [--shots ../docs/qa/screenshots]
//   1) 받아 둔 실제 차 모델 열쇠 · 상점 차종 칸(오픈카 ~ 슈퍼카)마다 카드 · 스크린샷
//   2) 계정 A 실버 GT · 계정 B 로쏘 V12 를 사서 입힘 → 내 차 차체가 그 모델인가
//   3) A 운전: V 부르기 → E 타기 → W 2.5초 → 움직였나
//   4) 브라우저 두 개: 서로의 화면에 상대 차가 같은 모델로 보이나
//   5) 래핑: 옆면 템플릿 body 마스크가 실제 차 칠하는 면(옆에서 레이) 위에만 있는가 · 편집기 · 섬 스크린샷
//  코인은 QA DB 에서 직접 채운다 (--db-container 의 Postgres · QA 전용 DB 에만 쓸 것)
//  결과는 JSON 한 줄씩 stdout 에
// ============================================================
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const DB = opt('db-container', 'seoulisland-release-qa-pg');
const SHOTS = resolve(opt('shots', '../docs/qa/screenshots'));
const HEADLESS = args.includes('--headless');
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ name, pass, ...data })); };

// ---------- Chrome + CDP (브라우저마다 프로필 따로 = 계정 따로) ----------
async function browser(port) {
  const profile = mkdtempSync(join(tmpdir(), 'real-car-chrome-'));
  const proc = spawn(CHROME, [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--window-size=1400,850', '--force-device-scale-factor=1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
    ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
  ], { stdio: 'ignore' });
  let ws = null, seq = 0;
  const pending = new Map();
  for (let i = 0; i < 60 && !ws; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); }
    } catch { ws = null; /* 아직 안 떴음 */ }
    if (!ws) await sleep(250);
  }
  ws.onmessage = (m) => { const d = JSON.parse(m.data); const p = pending.get(d.id); if (p) { pending.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, timeout = 30000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (await ev(`(()=>{try{return !!(${expr})}catch{return false}})()`)) return true; await sleep(200); }
    throw new Error(`timeout: ${expr}`);
  };
  const shot = async (name) => {
    mkdirSync(SHOTS, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const file = join(SHOTS, `${name}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  };
  const KEYS = { KeyV: ['v', 86], KeyE: ['e', 69], KeyW: ['w', 87] };
  const key = (type, code) => send('Input.dispatchKeyEvent', { type, code, key: KEYS[code][0], windowsVirtualKeyCode: KEYS[code][1] });
  const tap = async (code) => { await key('keyDown', code); await sleep(60); await key('keyUp', code); };
  const hold = async (code, ms) => { await key('keyDown', code); await sleep(ms); await key('keyUp', code); };
  await send('Runtime.enable'); await send('Page.enable');
  const close = async () => { try { ws.close(); } catch { /* 닫힘 */ } proc.kill(); await sleep(300); try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome 이 아직 잡고 있음 */ } };
  return { ev, waitFor, shot, tap, hold, close, send };
}

// ---------- 페이지 안 도우미 ----------
async function join_(b, tag) {
  await b.send('Page.navigate', { url: URL_ });
  await b.waitFor('window.__game && window.__game.api', 90000);
  const id = tag + Math.random().toString(36).slice(2, 12);
  await b.ev(`(async () => {
    const post = (p, body) => fetch('/api/v1' + p, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    await post('/auth/signup', { loginId: '${id}', password: 'real-car-pass-1234', nickname: '${tag}' + '${id}'.slice(2, 6) });
    await post('/auth/login', { loginId: '${id}', password: 'real-car-pass-1234' });
    const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json();
    await __game.api.adoptAccount(me); await __game.api.continueGame();
  })()`);
  await b.waitFor('__game.others.me.id', 30000);
  return id;
}
const fillCoins = () => execFileSync('docker', ['exec', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-c', 'UPDATE players SET coin_balance = 100000']);

// 첫 차 받기 → 섬 차로 고르기 → 이 모델 사서 입히기
const wearModel = (b, modelCode) => b.ev(`(async () => {
  const api = await import('/src/vehicle/customizationApi.js');
  const v = await import('/src/api/vehicleApi.js');
  const m = await import('/src/api/vehicleModelApi.js');
  const car = (await api.grantBaseVehicle()).vehicleAssetId;
  const world = await v.findWorld(); await v.chooseVehicle(world.id, car);
  await __game.api.refreshMyCar?.();
  const model = (await m.vehicleModels()).models.find((x) => x.modelCode === '${modelCode}');
  if (!model) return { car, applied: false };
  if (!model.owned) await m.purchaseVehicleModel('${modelCode}');
  const r = await __game.api.applyVehicleModel({ ...model, owned: true });
  return { car, applied: !!r?.applied, chassis: !!r?.chassis };
})()`);
const myCar = (b) => b.ev(`(() => { const c = __game.car; return { driving: c.driving, chassis: c.body?.userData?.chassis ?? null, x: c.pos.x, z: c.pos.z }; })()`);
const remotes = (b) => b.ev(`(() => [...__game.others.list.values()].map((r) => ({ name: r.name, vehicleId: r.car?.vehicleId ?? null, realModel: r.car?.body?.userData?.chassis?.realModel ?? null })))()`);

const SHOP = [['OPEN', '오픈카'], ['KEI', '경차'], ['SEDAN', '세단'], ['SUV', 'SUV'], ['SPORTS', '스포츠카'], ['SUPER', '슈퍼카']];

async function shop(A) {
  const keys = await A.ev(`import('/src/game/realCars.js').then((m) => Object.keys(m.REAL_CAR_MODELS).filter((k) => m.realModelKey('SPORTS', k) === k))`);
  const want = await A.ev(`import('/src/game/realCars.js').then((m) => Object.keys(m.REAL_CAR_MODELS))`);
  out('실제 차 모델을 다 받아 둠', keys.length === want.length, { keys });
  await A.ev(`import('/src/game/ui.js').then(({ ui }) => ui.set({ garage: { tab: 'shop' } }))`);
  await A.waitFor('document.querySelector(".vc-chip")', 15000);
  const cards = {};
  for (const [cls, name] of SHOP) {
    await A.ev(`[...document.querySelectorAll('.vc-chip')].find((b) => b.textContent.trim() === '${name}')?.click()`);
    await sleep(1000);
    cards[cls] = await A.ev(`[...document.querySelectorAll('article')].map((a) => a.innerText.split(String.fromCharCode(10)).slice(0, 2).join(' '))`);
    if (cls === 'SUPER') await A.shot('real-car-01-shop-super');
  }
  await A.ev(`import('/src/game/ui.js').then(({ ui }) => ui.set({ garage: null }))`);
  out('상점: 차종 칸마다 모델 카드 · 슈퍼카 칸', SHOP.every(([c]) => cards[c].length > 0), { cards });
}

async function wearAndDrive(A, B) {
  const a = await wearModel(A, 'super-silver-gt'), b = await wearModel(B, 'super-rosso-v12');
  await sleep(1500);
  const mine = await myCar(A);
  out('사서 입히기: A 실버 GT · B 로쏘 V12', a.applied && b.applied && mine.chassis?.realModel === 'silver-gt', { a, b, chassis: mine.chassis });
  await A.tap('KeyV'); await sleep(1500);
  await A.tap('KeyE'); await sleep(800);
  const before = await myCar(A);
  await A.hold('KeyW', 2500); await sleep(300);
  const after = await myCar(A);
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  out('운전: V 부르기 → E 타기 → W', after.driving && moved > 2, { moved: +moved.toFixed(2), screenshot: await A.shot('real-car-02-drive') });
  return { a, b };
}

async function twoBrowsers(A, B, cars) {
  const p = await A.ev('(() => ({ x: __game.car.pos.x, z: __game.car.pos.z }))()');
  await B.ev(`__game.warp(${p.x + 5}, ${p.z + 3})`);
  await sleep(4000);
  const onA = await remotes(A), onB = await remotes(B);
  const seenOnA = onA.find((r) => r.vehicleId === cars.b.car), seenOnB = onB.find((r) => r.vehicleId === cars.a.car);
  out('두 브라우저: 서로 상대 차가 같은 모델', seenOnA?.realModel === 'rosso-v12' && seenOnB?.realModel === 'silver-gt',
    { onA, onB, screenshot: await B.shot('real-car-03-remote-on-b') });
}

// 옆면 템플릿 body 마스크 vs 실제 차 칠하는 면 (옆에서 8 px 간격 레이)
async function wrap(A, carId) {
  const overlap = await A.ev(`(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { loadTemplate } = await import('/src/vehicle/template.js');
    const { chassisTemplateFor } = await import('/src/vehicle/chassisSides.js');
    const { makeChassisBody } = await import('/src/game/vehicleChassis.js');
    const { REAL_CAR_MODELS, CLASS_DEFAULT } = await import('/src/game/realCars.js');
    const base = await loadTemplate(), res = {};
    const classOf = (k) => Object.entries(CLASS_DEFAULT).find(([, v]) => v === k)?.[0] ?? 'SPORTS';
    for (const real of Object.keys(REAL_CAR_MODELS)) {
      const cls = classOf(real), t = chassisTemplateFor(cls, base, real), W = 1024, H = 512, P = t.manifest.projection;
      const body = makeChassisBody(cls, '#ffffff', { realModel: real }); body.updateMatrixWorld(true);
      const meshes = []; body.traverse((o) => o.isMesh && meshes.push(o));
      const ray = new THREE.Raycaster(), from = new THREE.Vector3(), dir = new THREE.Vector3(-1, 0, 0);
      let both = 0, maskOnly = 0, realOnly = 0;
      for (let py = 4; py < H; py += 8) for (let px = 4; px < W; px += 8) {
        ray.set(from.set(3, P.yFromV.origin + (py / H) * P.yFromV.span, P.zFromU.origin + (px / W) * P.zFromU.span), dir);
        const tag = ray.intersectObjects(meshes, false)[0]?.object.userData.meshTag;
        const paint = tag === 'body' || tag === 'secondary', mask = t.masks.body.data[(py * W + px) * 4 + 3] > 0;
        if (mask && paint) both++; else if (mask) maskOnly++; else if (paint) realOnly++;
      }
      res[real] = { cls, iou: +(both / (both + maskOnly + realOnly)).toFixed(3), maskOffCar: +(maskOnly / (both + maskOnly)).toFixed(3), carOffMask: +(realOnly / (both + realOnly)).toFixed(3) };
    }
    return res;
  })()`);
  // 마스크(스티커가 그려지는 곳)가 차 밖 · 창 · 몰딩에 걸리면 안 된다. 차 중 마스크 밖은 바퀴 아치 · 범퍼 · 등(보호 구역)이라 남는다
  const worst = Math.max(...Object.values(overlap).map((o) => o.maskOffCar));
  out('래핑: 옆면 마스크가 실제 차 칠하는 면 위에만 (차 밖 ≤ 2%)', worst <= 0.02, { worstMaskOffCar: worst, overlap });
  const saved = await A.ev(`(async () => {
    const api = await import('/src/vehicle/customizationApi.js');
    const d = (x, y, s, id) => ({ ref: { kind: 'stock', stockId: id }, side: 'left', x, y, scale: s, rotation: 0, flipX: false, opacity: 1 });
    const data = { version: 1, vehicleAssetId: '${carId}', templateCode: 'seoul-car', templateVersion: 1, bodyColor: '#3366CC', secondaryColor: '#FFFFFF', finish: 'matte', source: 'manual',
      decals: [d(0.5, 0.62, 0.3, 'star-01'), d(0.5, 0.74, 0.35, 'stripe-01')] };
    try { await api.createCustomization({ vehicleAssetId: '${carId}', name: '래핑 점검', data, activate: true }); await __game.api.refreshMyCar?.(); return true; }
    catch (e) { return e.code ?? e.message; }
  })()`);
  await A.ev(`import('/src/game/ui.js').then(({ ui }) => ui.set({ garage: { tab: 'custom' } }))`);
  await sleep(4000);
  await A.ev(`document.querySelector('[class*=garage] canvas')?.scrollIntoView({ block: 'center' })`);
  await sleep(800);
  const editor = await A.shot('real-car-04-wrap-editor');
  await A.ev(`import('/src/game/ui.js').then(({ ui }) => ui.set({ garage: null }))`);
  await sleep(2000);
  out('래핑: 꾸미기 저장 · 편집기 · 섬 스크린샷', saved === true, { saved, editor, island: await A.shot('real-car-05-wrap-island') });
}

let A = null, B = null;
try {
  A = await browser(9251); B = await browser(9252);
  await join_(A, 'ra'); await join_(B, 'rb');
  fillCoins();
  await shop(A);
  const cars = await wearAndDrive(A, B);
  await twoBrowsers(A, B, cars);
  await A.tap('KeyE'); await sleep(500); // 내려서 꾸미기
  await wrap(A, cars.a.car);
} catch (e) { console.error(`✖ ${e.stack ?? e.message}`); process.exitCode = 1; }
finally {
  console.log(JSON.stringify({ summary: true, total: results.length, failed: results.filter((x) => !x.pass).length }));
  await A?.close(); await B?.close();
}
