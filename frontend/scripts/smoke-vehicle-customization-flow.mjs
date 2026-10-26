// ============================================================
//  기존 자동차 꾸미기 전체 흐름 브라우저 스모크 (AI worker 없이 · Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080, QA 전용 DB) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173
//  실행: SMOKE_DB_CONTAINER=<QA 전용 postgres 컨테이너> node scripts/smoke-vehicle-customization-flow.mjs [--headless] [--shots dir] [--tag name]
//   1) 새 계정 → 차고 "기존 자동차 꾸미기" → 기본 차 받기 → (QA DB 에 벨을 넣고) 경차 사서 입히기
//   2) 기본값(초보 모드 · 기본 바퀴 · 지금 차체) → 색 · 마감 · 스티커 · 스티커 옮기기 → 3D 정면/옆/뒤 · 확대
//   3) 저장 안 하고 닫기 → 경고(취소하면 창 그대로) → 저장하고 장착
//   4) 섬에서 부르기 · 타기 · 달리기 · 도로 레이스 출발 → 같은 겉모습
//   5) 새로고침 · 재로그인 → 같은 디자인 · 같은 겉모습
//   6) 두 번째 계정(섬 WebSocket)이 A 차 모습을 같은 색으로 받음
//   7) 모바일 화면 · console 오류
//  코인은 QA 전용 DB 에만 넣는다. 결과는 JSON 한 줄씩. 하나라도 실패하면 종료 코드 1
// ============================================================
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const API = opt('api', 'http://localhost:18080');
const TAG = opt('tag', 'run');
const SHOTS = resolve(opt('shots', 'smoke-shots/vehicle-customization-flow'));
const HEADLESS = args.includes('--headless');
const DB = process.env.SMOKE_DB_CONTAINER || '';
const PORT = 9236;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ tag: TAG, name, pass, ...data })); };
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

// ---------- Chrome + CDP ----------
const profile = mkdtempSync(join(tmpdir(), 'vehicle-custom-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1440,900', '--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
const consoleErrors = [];
let dialogs = [];
let dialogAnswer = false;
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
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); return; }
    if (d.method === 'Page.javascriptDialogOpening') {
      dialogs.push(d.params.message);
      send('Page.handleJavaScriptDialog', { accept: dialogAnswer }).catch(() => {});
    }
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
async function open(url) {
  await send('Page.enable'); await send('Runtime.enable'); await send('Page.navigate', { url });
  try { await waitFor('window.__game && window.__game.api', 90000, 250); }
  catch (e) { console.error('page:', await evaluate('document.body?.innerText?.slice(0, 300)').catch(() => '?')); throw e; }
}
async function shot(name) {
  mkdirSync(SHOTS, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(SHOTS, `${TAG}-${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
// 한 요소만 찍기 (창 안에서 아래에 있는 3D 미리보기 등)
async function shotEl(name, sel) {
  const r = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; })()`);
  if (!r) return null;
  await sleep(250);
  mkdirSync(SHOTS, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 1 } });
  const file = join(SHOTS, `${TAG}-${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
const KEY = { KeyE: ['e', 69], KeyW: ['w', 87], KeyD: ['d', 68], KeyA: ['a', 65], KeyV: ['v', 86], Escape: ['Escape', 27] };
async function keyDown(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk, ...(key.length === 1 ? { text: key } : {}) }); }
async function keyUp(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk }); }
async function press(code) { await keyDown(code); await sleep(60); await keyUp(code); }
async function hold(codes, ms) { for (const c of codes) await keyDown(c); await sleep(ms); for (const c of codes) await keyUp(c); }
const click = (sel, text) => evaluate(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => ${text ? `e.textContent.includes(${JSON.stringify(text)})` : 'true'}); if (!b) return false; b.click(); return true; })()`);
const notice = () => evaluate(`document.querySelector('#garage .vc-notice')?.innerText ?? ''`);
const carState = () => evaluate(`(() => { const c = __game.car; const cu = c.body?.userData?.customization;
  return { visible: c.root.visible, parked: c.parked, driving: c.driving, x: c.pos.x, z: c.pos.z, heading: c.heading, bodyClass: c.tpl?.bodyClass ?? c.tpl?.code,
    bodyColor: cu?.bodyColor ?? null, secondaryColor: cu?.secondaryColor ?? null, finish: cu?.finish ?? null, decals: cu?.decals ?? null, blocked: c.body?.userData?.decalBlocked?.message ?? null, kind: c.body?.userData?.lookBody ? 'look' : 'colored',
    seatY: c.tpl?.attachment?.seat?.[1] ?? null, garage: !!document.querySelector('#garage') }; })()`);
const pageApi = (body) => evaluate(`(async () => { const api = await import('/src/vehicle/customizationApi.js'); const v = await import('/src/api/vehicleApi.js'); const m = await import('/src/api/vehicleModelApi.js'); ${body} })()`);

async function login(id) {
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js'); invalidateSession(); await call('POST', '/auth/login', { loginId: '${id}', password: 'custom-pass-1234' }); })()`);
}
async function enterIsland() {
  await open(URL_);
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
}
async function summonAndCheck(label, want) {
  await evaluate(`__game.api.closeGarage()`);
  await sleep(400);
  await press('KeyV');
  await waitFor('__game.car.parked && __game.car.body?.userData?.customization', 20000, 250).catch(() => {});
  await sleep(600);
  const cs = await carState();
  out(`${label}: 불러온 차 = 저장한 디자인`, cs.parked && cs.bodyColor === want.bodyColor && cs.finish === want.finish && cs.decals === want.decals,
    { bodyColor: cs.bodyColor, finish: cs.finish, decals: cs.decals, bodyClass: cs.bodyClass, blocked: cs.blocked, kind: cs.kind });
  return cs;
}

async function run() {
  await connect();
  await open(URL_);
  // ---------- 1) 새 계정 · 꾸미기 카드 · 기본 차 · 경차 ----------
  const id = 'vc' + randomUUID().replace(/-/g, '').slice(0, 14);
  await evaluate(`(async () => { const { call } = await import('/src/api/v1.js');
    await call('POST', '/auth/signup', { loginId: '${id}', password: 'custom-pass-1234', nickname: '꾸밈' + '${id}'.slice(2, 6) }); })()`);
  await login(id);
  await enterIsland();
  const playerId = await evaluate(`fetch('/api/v1/me', { credentials: 'include' }).then((r) => r.json()).then((m) => m.player.id)`);
  await evaluate("__game.api.openGarage('draw', 'dealer')");
  await waitFor('document.querySelectorAll(".vce-card").length === 2', 15000);
  await evaluate(`[...document.querySelectorAll('.vce-card')].find((c) => c.querySelector('b')?.textContent === '기존 자동차 꾸미기').click()`);
  await waitFor('document.querySelector("#garage .vc-grant button")', 15000)
    .catch(async (e) => { console.error('garage:', await evaluate('document.querySelector("#garage")?.innerText?.slice(0, 600)')); throw e; });
  await click('#garage .vc-grant button');
  await waitFor('document.querySelector("#garage .vc-main")', 20000, 200);
  out('기본 차 받기 → 꾸미기 열림 (AI 없이)', true, { id });

  let kei = null;
  if (DB) {
    sql(`UPDATE players SET coin_balance = 9000 WHERE id = '${playerId}'`);
    kei = await pageApi(`const car = (await v.myVehicles()).find((x) => x.appearanceKind === 'PROCEDURAL').assetId;
      const list = (await m.vehicleModels()).models; const k = list.filter((x) => !x.owned && x.price > 0).sort((a, b) => a.price - b.price)[0];
      const key = crypto.randomUUID(); const r1 = await m.purchaseVehicleModel(k.modelCode, key); const r2 = await m.purchaseVehicleModel(k.modelCode, key);
      await m.applyVehicleModel(car, k.modelCode);
      const after = (await v.myVehicles()).map((x) => [x.assetId.slice(0, 8), x.appearanceKind, x.bodyClass, x.modelCode]);
      return { car, model: k.modelCode, bodyClass: k.bodyClass, className: k.bodyClassName, price: k.price, after };`);
    const bal = Number(sql(`SELECT coin_balance FROM players WHERE id = '${playerId}'`));
    out('유료 차체 구매: 같은 키 재시도해도 한 번만 결제', bal === 9000 - kei.price, { ...kei, balance: bal });
    // 차고를 다시 열어 산 차체로 꾸미기
    await evaluate(`__game.api.closeGarage()`);
    await sleep(300);
    await evaluate(`__game.api.openGarage('custom')`);
    await waitFor('document.querySelector("#garage .vc-main") && document.querySelector("#garage .vc-stock-item")', 20000, 200)
      .catch(async (e) => { console.error('garage:', await evaluate('document.querySelector("#garage")?.innerText?.slice(0, 900)')); throw e; });
  } else out('유료 차체 구매 (스티커용)', false, { blocked: 'SMOKE_DB_CONTAINER 없음 — 기본 카트는 스티커를 붙일 수 없음' });

  // ---------- 2) 기본값 · 편집 ----------
  await waitFor('document.querySelector("#garage .vm-orbit-tools")', 15000, 200);
  const defaults = await evaluate(`(() => {
    const q = (s) => document.querySelector(s);
    const mode = [...document.querySelectorAll('#garage [aria-label="편집 모드"] [role=radio]')].find((b) => b.getAttribute('aria-checked') === 'true')?.textContent;
    const wheel = q('#garage [aria-label="바퀴 방식"] [aria-checked="true"]')?.textContent;
    const bodies = [...document.querySelectorAll('#garage .vc-bodies li b')].map((b) => b.textContent);
    const now = q('#garage .vc-bodies li.now b')?.textContent;
    const orbit = [...document.querySelectorAll('#garage .vm-orbit-tools button')].map((b) => b.textContent.trim());
    return { mode, wheel, bodies, now, orbit, decals: q('#garage .vc-section[aria-label="스티커"] h3 small')?.textContent ?? null };
  })()`);
  out('기본값: 초보 모드 · 기본 바퀴 · 지금 차체 표시 · 3D 미리보기 펼침', /초보/.test(defaults.mode) && /기본 바퀴/.test(defaults.wheel) && defaults.bodies.length >= 2 && defaults.now === (kei?.className ?? '오픈카') && defaults.orbit.length >= 6, defaults);
  const shotDefault = await shot('01-customize-defaults');

  // 3D 정면 · 옆 · 뒤 · 확대
  const views = [];
  for (const v of ['정면', '왼쪽 측면', '오른쪽 측면', '후면']) {
    await click('#garage .vm-orbit-tools button', v);
    await sleep(500);
    views.push(await shotEl(`02-view-${v.replace(/\s/g, '')}`, '#garage .vm-orbit'));
  }
  const pressed = await evaluate(`[...document.querySelectorAll('#garage .vm-orbit-tools button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)`);
  await click('#garage .vm-orbit-tools button[aria-label="확대"]'); await click('#garage .vm-orbit-tools button[aria-label="확대"]');
  await sleep(400);
  views.push(await shotEl('02-view-zoomed', '#garage .vm-orbit'));
  out('3D: 정면/옆/뒤 단추 · 고른 보기 aria-pressed · 확대', pressed.length === 1 && pressed[0] === '후면', { pressed, shots: views.length });

  // 색 · 마감 · 스티커
  await evaluate(`document.querySelectorAll('#garage .vc-swatch')[2].click()`);
  await click('#garage [aria-label="마감"] button', '메탈릭');
  const hasStock = await evaluate(`!!document.querySelector('#garage .vc-stock-item:not([disabled])')`);
  // 가운데가 꽉 찬 별 스티커 (끌기 시작점). 편집기가 지금 차체에 맞는 자리에 붙여야 한다
  const stockPick = hasStock ? { id: 'star-01', side: 'left' } : null;
  if (stockPick) {
    await click('#garage [aria-label="면"] [role=tab]', stockPick.side === 'left' ? '왼쪽 면' : '오른쪽 면');
    await sleep(200);
    await evaluate(`[...document.querySelectorAll('#garage .vc-stock-item')].find((b) => b.querySelector('img')?.src.includes('${stockPick.id}')).click()`);
  }
  await sleep(500);
  const fitWarn = await evaluate(`document.querySelector('#garage .vc-fit')?.innerText ?? null`);
  if (stockPick) out('새 스티커가 지금 차체에 맞는 자리에 붙음 (경고 없음)', fitWarn === null, { fitWarn });
  const want = { bodyColor: '#2E6BD8', secondaryColor: '#F5F5F5', finish: 'metallic', decals: stockPick ? 1 : 0 };
  out('색 · 마감 · 스티커 바꿈 (저장 안 한 편집 표시)', /저장 안 한 편집 있음/.test(await evaluate(`document.querySelector('#garage .vc-stage')?.innerText ?? ''`)), { want, stockPick });

  // ---------- 3) 저장 안 하고 닫기 → 경고 ----------
  dialogs = []; dialogAnswer = false;
  await click('#garage .shop-x');
  await sleep(500);
  const stillOpen = await evaluate(`!!document.querySelector('#garage')`);
  out('저장 전 이탈 경고: 취소하면 창 그대로', dialogs.length === 1 && /저장 안 한 꾸미기/.test(dialogs[0]) && stillOpen, { dialogs });
  dialogs = [];
  await evaluate(`document.querySelector('#garage .vc').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(300);
  out('Esc 로 닫기도 먼저 물어봄', dialogs.length === 1 && (await evaluate(`!!document.querySelector('#garage')`)), { dialogs });

  // 저장(중복 클릭) → 장착
  const before = await pageApi(`const car = (await v.myVehicles()).find((x) => x.appearanceKind === 'PROCEDURAL').assetId; const items = await api.listAllCustomizations(car);
    return { count: items.length, version: items.find((p) => p.active)?.version };`);
  // 같은 프레임에 두 번 누름: 두 번째는 저장 중이라 막혀야 함 (단추 글자가 정확히 "저장")
  await evaluate(`(() => { const b = [...document.querySelectorAll('#garage .vc-actions button')].find((e) => e.textContent.trim() === '저장'); b.click(); b.click(); })()`);
  await waitFor(`/저장했어요/.test(document.querySelector('#garage .vc-notice')?.innerText ?? '')`, 15000, 200)
    .catch(async (e) => { console.error('notice:', await notice(), '| busy:', await evaluate(`document.querySelector('#garage .vc p[role=status]')?.innerText ?? ''`)); throw e; });
  const afterSave = await pageApi(`const car = (await v.myVehicles()).find((x) => x.appearanceKind === 'PROCEDURAL').assetId; const items = await api.listAllCustomizations(car);
    return { car, count: items.length, names: items.map((p) => p.name), versions: items.map((p) => p.version), first: items.find((p) => p.data?.bodyColor === '${want.bodyColor}') ?? null };`);
  const x0 = afterSave.first?.data?.decals?.[0]?.x ?? null;
  out('저장을 두 번 눌러도 한 번만 저장 (version +1 · 꾸미기 수 그대로)', afterSave.count === before.count && !!afterSave.first && afterSave.first.version === before.version + 1,
    { before, count: afterSave.count, version: afterSave.first?.version });

  // 스티커 옮기기: 미리보기에서 끌기 → 저장하면 위치가 바뀜
  if (stockPick) {
    const box = await evaluate(`(() => { const c = document.querySelector('#garage .vc-stage svg'); c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    const d0 = afterSave.first.data.decals[0];
    const sx = box.x + box.w * d0.x, sy = box.y + box.h * d0.y;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 6; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx - i * 6, y: sy, button: 'left', buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sx - 36, y: sy, button: 'left', clickCount: 1 });
    await sleep(300);
    out('스티커 끌어 옮기기 → 저장 안 한 편집 · 여전히 차체에 맞음', /저장 안 한 편집 있음/.test(await evaluate(`document.querySelector('#garage .vc-stage')?.innerText ?? ''`)) && !(await evaluate(`document.querySelector('#garage .vc-fit')?.innerText ?? ''`)), { at: [Math.round(sx), Math.round(sy)] });
  }
  await evaluate(`document.querySelector('#garage .vc-actions .btn.big').click()`); // 장착 단추 (글자는 상태에 따라 저장하고 장착 · 장착하고 타기 · 다시 입히기)
  await waitFor(`/장착했어요/.test(document.querySelector('#garage .vc-notice')?.innerText ?? '')`, 20000, 200).catch(() => {});
  const equipNote = await notice();
  const saved = await pageApi(`const car = '${afterSave.car}'; const items = await api.listAllCustomizations(car); const a = items.find((p) => p.active);
    const w = await v.findWorld(); const act = await v.activeVehicle(w.id); return { active: a ? { id: a.customizationId, data: a.data, version: a.version } : null, equipped: act?.vehicleAssetId ?? null };`);
  const x1 = saved.active?.data?.decals?.[0]?.x ?? null;
  out('저장하고 장착: 장착 완료 표시 · 서버 장착 디자인 = 편집한 것', /장착했어요/.test(equipNote) && saved.equipped === afterSave.car && saved.active?.data.bodyColor === want.bodyColor && saved.active?.data.finish === want.finish,
    { note: equipNote, version: saved.active?.version });
  if (stockPick) out('스티커 위치 옮기기가 저장됨', x0 != null && x1 != null && Math.abs(x1 - x0) > 0.005, { x0, x1 });
  const shotSaved = await shot('03-saved-and-equipped');

  // ---------- 4) 섬: 부르기 · 타기 · 달리기 · 도로 레이스 ----------
  const parked = await summonAndCheck('섬', want);
  await press('KeyE'); await sleep(500);
  let cs = await carState();
  const boarded = cs.driving;
  const p0 = { x: cs.x, z: cs.z, h: cs.heading };
  await hold(['KeyW'], 2500);
  await hold(['KeyW', 'KeyA'], 900);
  cs = await carState();
  const moved = Math.hypot(cs.x - p0.x, cs.z - p0.z);
  out('타기 · 달리기 · 돌기 (겉모습 그대로 · 수치 정상)', boarded && moved > 1 && cs.heading !== p0.h && Number.isFinite(cs.x) && cs.bodyColor === want.bodyColor, { moved: +moved.toFixed(2), seatY: cs.seatY, parkedSeatY: parked.seatY });
  const shotDrive = await shot('04-driving');
  const race = await evaluate(`(() => { const ids = [...__game.roadRaces.courses.keys()]; const ok = __game.roadRaces.start(ids[0]); return { ok, course: ids[0] }; })()`);
  await sleep(1500);
  cs = await carState();
  out('도로 레이스 출발: 같은 차 · 같은 겉모습', race.ok && cs.driving && cs.bodyColor === want.bodyColor && cs.finish === want.finish && cs.decals === want.decals, { ...race, bodyColor: cs.bodyColor });
  const shotRace = await shot('05-road-race');
  await evaluate(`__game.roadRaces.abort?.('smoke')`);
  await sleep(300);
  await press('KeyE'); await sleep(500);

  // ---------- 5) 새로고침 · 재로그인 ----------
  await enterIsland();
  await summonAndCheck('새로고침 뒤', want);
  await evaluate(`(async () => { const { authApi } = await import('/src/api/authApi.js'); await authApi.logout(); })()`);
  await open(URL_);
  await login(id);
  await enterIsland();
  const relog = await pageApi(`const items = await api.listAllCustomizations('${afterSave.car}'); return items.find((p) => p.active)?.customizationId ?? null;`);
  out('재로그인 뒤 같은 디자인이 장착', relog === saved.active?.id, { relog });
  await summonAndCheck('재로그인 뒤', want);

  // ---------- 6) 두 번째 계정이 섬에서 A 차 모습을 받음 ----------
  const jar = new Map();
  let tokenB = null;
  const callB = async (method, path, body, idem) => {
    const headers = { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: new URL(URL_).origin };
    if (tokenB) headers[tokenB.headerName] = tokenB.token;
    if (idem) headers['Idempotency-Key'] = idem;
    const res = await fetch(API + '/api/v1' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text(); return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  tokenB = (await callB('GET', '/auth/csrf')).body;
  const idB = 'vd' + randomUUID().replace(/-/g, '').slice(0, 14);
  await callB('POST', '/auth/signup', { loginId: idB, password: 'custom-pass-1234', nickname: 'B' + idB.slice(2, 6) });
  await callB('POST', '/auth/login', { loginId: idB, password: 'custom-pass-1234' });
  tokenB = (await callB('GET', '/auth/csrf')).body;
  const carB = (await callB('POST', '/me/base-vehicle', null, randomUUID())).body?.vehicleAssetId;
  const msgs = [];
  const sock = new WebSocket(API.replace(/^http/, 'ws') + '/ws/island', { headers: { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: new URL(URL_).origin } });
  await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  sock.onmessage = (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } };
  sock.send(JSON.stringify({ t: 'hello', x: 0, y: 0, z: 0, yaw: 0, a: 'idle', vehicle: carB }));
  const carViews = (o) => (!o || typeof o !== 'object' ? [] : o.vehicleAssetId === afterSave.car && o.tpl ? [o] : Object.values(o).flatMap(carViews));
  let seen = null;
  for (let i = 0; i < 80 && !seen; i++) { seen = msgs.flatMap(carViews).find((v) => v.tpl?.look) ?? null; if (!seen) await sleep(100); }
  out('두 번째 계정: A 차 모습(색 · 마감 · 차종)이 같음', seen?.tpl?.look?.b?.toUpperCase() === want.bodyColor && seen?.tpl?.look?.f === want.finish && seen?.tpl?.bodyClass === (kei?.bodyClass ?? 'OPEN'),
    { look: seen?.tpl?.look ? { b: seen.tpl.look.b, s: seen.tpl.look.s, f: seen.tpl.look.f, art: !!seen.tpl.look.art } : null, bodyClass: seen?.tpl?.bodyClass });
  sock.close();

  // ---------- 7) 모바일 ----------
  await evaluate('__game.api.openGarage("custom")');
  await waitFor('document.querySelector("#garage .vc-main")', 20000, 200);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(1200);
  const mob = await evaluate(`(() => {
    const els = [...document.querySelectorAll('#garage .vm-orbit-tools .btn, #garage .vc-actions .btn, #garage .vc-bodies .btn')];
    const small = els.map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent.trim() || e.getAttribute('aria-label')).slice(0, 12), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((r) => r.w > 0 && (r.w < 44 || r.h < 44));
    return { small, overflowX: document.documentElement.scrollWidth > innerWidth };
  })()`);
  const shotMobile = await shot('06-customize-mobile');
  out('모바일: 새 조작 단추 44px · 가로 넘침 없음', mob.small.length === 0 && !mob.overflowX, mob);
  await send('Emulation.clearDeviceMetricsOverride');
  return [shotDefault, ...views, shotSaved, shotDrive, shotRace, shotMobile];
}

try {
  const shots = await run();
  out('console 오류 없음', consoleErrors.length === 0, { errors: consoleErrors.slice(0, 10) });
  console.log(JSON.stringify({ tag: TAG, summary: { pass: results.filter((x) => x.pass).length, fail: results.filter((x) => !x.pass).length }, shots }));
} catch (e) {
  out('스모크 중단', false, { error: String(e?.message || e).slice(0, 400), errors: consoleErrors.slice(0, 10) });
} finally {
  try { ws?.close(); } catch { /* */ }
  chrome.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 늦게 놓음 */ }
  process.exitCode = results.every((x) => x.pass) ? 0 : 1;
}
