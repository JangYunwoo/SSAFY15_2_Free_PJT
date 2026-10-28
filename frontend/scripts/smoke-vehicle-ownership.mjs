// ============================================================
//  탈것 보유 규칙 브라우저 스모크 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080, QA 전용 DB) + 개발 서버(5173) + fake worker (GENERATION_PROVIDER=fake)
//  실행: SMOKE_DB_CONTAINER=<QA 전용 postgres 컨테이너> node scripts/smoke-vehicle-ownership.mjs [--headless] [--shots dir]
//   1) G 키 차고: 내 차 고르기만 (그리기 · 만드는 방식 탭 없음 · 매장 안내)
//   2) 자동차 매장 → 만들기: AI 300냥 · 그린 탈것 저장 200냥 (확인 창) · 잔액이 서버 값
//   3) 내 차 목록: AI 차 · 그린 탈것에 원본 그림 · 등급 · 등급별 대수 줄 (일반 2/5)
//   4) 일반 5대면 그린 탈것 저장 거절(등급 한도 문구) · 냥 그대로
//   5) AI 차 지우기: 확인 → 목록에서 빠짐 · 환불 없음 · 기본 차는 지우기 버튼 없음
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
const SHOTS = resolve(opt('shots', 'smoke-shots/vehicle-ownership'));
const HEADLESS = args.includes('--headless');
const DB = process.env.SMOKE_DB_CONTAINER || '';
const PORT = 9243;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ name, pass, ...data })); };
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

const work = mkdtempSync(join(tmpdir(), 'own-'));
const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
async function picture(name, rgb) {
  const W = 640, H = 400, px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = [255, 255, 255, 255];
    if ((x > 80 && x < 560 && y > 170 && y < 290) || inE(x, y, 320, 175, 150, 80)) c = [...rgb, 255];
    if (inE(x, y, 180, 295, 48, 48) || inE(x, y, 460, 295, 48, 48)) c = [30, 30, 30, 255];
    px.set(c, (y * W + x) * 4);
  }
  const file = join(work, name);
  writeFileSync(file, await encodePng({ width: W, height: H, data: px }));
  return file;
}

const profile = mkdtempSync(join(tmpdir(), 'own-chrome-'));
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
  if (sel) clip = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'start' }); const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: Math.min(b.height, 900), scale: 1 }; })()`);
  await sleep(300);
  const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
  const file = join(SHOTS, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
async function press(code, key, vk) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk, text: key });
  await sleep(60);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk });
}
const button = (t) => `[...document.querySelectorAll('#garage button')].find((b) => b.textContent.trim().replace(/^✓ /, '').startsWith(${JSON.stringify(t)}))`;
async function clickButton(t, timeout = 15000) { await waitFor(`${button(t)} && !${button(t)}.disabled`, timeout); await evaluate(`${button(t)}.click()`); }
const tabs = () => evaluate(`[...document.querySelectorAll('#garage .garage-tabs button')].map((b) => b.textContent.trim().replace(/\\s*\\(\\d+\\)$/, ''))`);
const coins = () => evaluate(`document.querySelector('#garage .shop-coins b')?.textContent`);
async function setFile(sel, file) {
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
  await send('DOM.setFileInputFiles', { nodeId, files: [file] });
}

// 그림 올리기: 새 그림이 판 자리에 뜰 때까지 (앞서 올린 그림이 남아 있으면 바뀔 때까지) 기다린다
async function uploadDrawing(file) {
  const before = await evaluate(`document.querySelector('#garage .drawn-upload img')?.src ?? ''`);
  await setFile('#garage .garage-draw-side input[type=file]', file);
  await waitFor(`(document.querySelector('#garage .drawn-upload img')?.src ?? '') !== ${JSON.stringify(before)} && document.querySelector('#garage .drawn-upload img')?.complete`, 10000);
}

async function load() { await send('Page.navigate', { url: URL_ }); await waitFor('window.__game && window.__game.api', 90000, 250); }
async function login(id) {
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js'); invalidateSession(); await call('POST', '/auth/login', { loginId: '${id}', password: 'own-pass-1234' }); })()`);
  await load();
  const me = await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); return me; })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  // 확인 창은 "예" (지우기 · 유료 저장) — 몇 번 물었는지 센다
  await evaluate(`window.__asked = []; window.confirm = (m) => { window.__asked.push(m); return true; }`);
  return me.player.id;
}
const closeGarage = async () => { await evaluate('__game.api.closeGarage()'); await sleep(300); };

async function run() {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await load();
  const id = 'ow' + randomUUID().replace(/-/g, '').slice(0, 14);
  await evaluate(`(async () => { const { call } = await import('/src/api/v1.js'); await call('POST', '/auth/signup', { loginId: '${id}', password: 'own-pass-1234', nickname: '차주' + '${id}'.slice(2, 6) }); })()`);
  const pid = await login(id);
  sql(`UPDATE players SET coin_balance = 1000 WHERE id = '${pid}'`);
  await login(id);
  await evaluate(`(async () => { const { call } = await import('/src/api/v1.js'); await call('POST', '/me/base-vehicle', null, crypto.randomUUID()); })()`);
  const aiPng = await picture('ai.png', [40, 110, 220]);
  const drawnPng = await picture('drawn.png', [230, 80, 60]);

  // ---------- 1) G 키 → 내 차 고르기 ----------
  await evaluate('document.querySelector("canvas")?.focus()');
  await press('KeyG', 'g', 71);
  await waitFor('document.querySelector("#garage")', 10000);
  await sleep(800);
  const gTabs = await tabs();
  const gText = await evaluate(`document.querySelector('#garage').innerText`);
  out('G 키: 내 차 탭으로 열림 · 그리기 · 만드는 방식 탭 없음 · 매장 안내', !gTabs.includes('그리기') && !gTabs.includes('만드는 방식') && gTabs.includes('내 차')
    && /자동차 매장/.test(gText) && !(await evaluate('!!document.querySelector("#garage canvas.draw-canvas, #garage .garage-draw-boards")')), { tabs: gTabs });
  const shotG = await shot('01-g-key-mine', '#garage .panel');
  await closeGarage();

  // ---------- 2) 매장 → AI 300냥 ----------
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await waitFor('document.querySelectorAll(".vce-card").length === 2 && document.querySelector(".vce-card").getAttribute("aria-disabled") === "false"', 20000, 200);
  const dTabs = await tabs();
  out('매장에서 열면 만드는 방식 · 그리기 탭', dTabs.includes('만드는 방식') && dTabs.includes('그리기'), { tabs: dTabs });
  await evaluate(`[...document.querySelectorAll('.vce-card')].find((c) => c.querySelector('b')?.textContent === 'AI로 새 자동차 만들기').click()`);
  await waitFor('document.querySelector("#garage input[type=file]")', 10000);
  await setFile('#garage input[type=file]', aiPng);
  await waitFor('document.querySelector("#garage .drawn-upload img")', 10000);
  await clickButton('AI로 정교하게 만들기');
  const confirmText = await evaluate(`document.querySelector('#garage').innerText`);
  out('AI 확인 화면에 300냥', /300/.test(confirmText), {});
  await clickButton('AI로 만들기');
  await waitFor('document.querySelector("#garage .ai-result")', 120000, 300);
  await sleep(800);
  await clickButton('저장하고 꾸미기');
  await waitFor(`document.querySelector('#garage .paint-editor') || document.querySelectorAll('#garage .garage-card-wrap[data-asset]').length > 1`, 30000, 300);
  await sleep(600);
  const afterAi = Number(sql(`SELECT coin_balance FROM players WHERE id = '${pid}'`));
  out('AI 제작 300냥 (1000 → 700)', afterAi === 700, { coinBalance: afterAi });

  // ---------- 2b) 그린 탈것 200냥 ----------
  await evaluate(`[...document.querySelectorAll('#garage .garage-tabs button')].find((b) => b.textContent.trim() === '그리기').click()`);
  await clickButton('한 대 더 만들기', 10000); // 방금 저장한 AI 결과 화면 → 새 판
  await waitFor('document.querySelector("#garage .garage-draw-side input[type=file]")', 10000);
  await evaluate(`[...document.querySelectorAll('#garage .drawn-view [role=radio]')].find((b) => /앞/.test(b.textContent) && !/옆/.test(b.textContent))?.click()`);
  await sleep(200);
  await uploadDrawing(drawnPng);
  await clickButton('3D 탈것 만들기');
  await clickButton('꾸미기 완료', 60000);
  await waitFor(`${button('💾 저장 (200냥)')}`, 60000, 300);
  out('그린 탈것 저장 단추에 200냥', true, {});
  await evaluate(`window.__asked = []`);
  await clickButton('💾 저장 (200냥)');
  await waitFor(`/저장했어요/.test(document.querySelector('#garage .drawn-save-note')?.textContent ?? '')`, 30000, 300);
  const asked = await evaluate('window.__asked');
  const afterDrawn = Number(sql(`SELECT coin_balance FROM players WHERE id = '${pid}'`));
  out('저장 전 200냥 확인 창 · 200냥 차감 (700 → 500) · 화면 냥도 서버 값', asked.length === 1 && /200냥/.test(asked[0]) && afterDrawn === 500 && (await coins()) === '500',
    { asked, coinBalance: afterDrawn, shown: await coins() });

  // ---------- 3) 내 차 목록: 원본 그림 · 등급 · 대수 ----------
  await closeGarage();
  await press('KeyG', 'g', 71);
  await waitFor('document.querySelector("#garage .garage-grades")', 15000, 200);
  await waitFor('document.querySelectorAll("#garage .garage-source").length >= 2', 15000, 200).catch(() => {});
  await sleep(1500);
  const list = await evaluate(`(() => { const g = document.querySelector('#garage .garage-grades')?.innerText;
    const imgs = [...document.querySelectorAll('#garage .garage-source')].map((i) => ({ ok: i.complete && i.naturalWidth > 0, alt: i.alt }));
    const del = document.querySelectorAll('#garage .garage-delete').length, cars = document.querySelectorAll('#garage .garage-card-wrap[data-asset]').length;
    return { grades: g, imgs, del, cars }; })()`);
  out('내 차 목록: AI 차 · 그린 탈것에 원본 그림 (불러와짐)', list.imgs.length >= 2 && list.imgs.every((i) => i.ok), list);
  out('등급별 대수 줄: 일반 3/5 (기본 차 + AI 차 + 그린 탈것)', /일반\s*3\s*\/\s*5/.test(list.grades ?? ''), { grades: list.grades });
  out('지우기 단추: AI 차만 (기본 차 없음)', list.cars === 2 && list.del === 1, list);
  const shotList = await shot('02-mine-list', '#garage .panel');
  const shotCard = await shot('02b-ai-card', '#garage .garage-list > .garage-card-wrap[data-asset]');

  // ---------- 4) 일반 5대 → 저장 거절 ----------
  for (let i = 0; i < 2; i++) {
    sql(`WITH op AS (INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (gen_random_uuid(), '${pid}', 'SEED', 'seed-${i}-' || gen_random_uuid(), repeat('0', 64), 'COMMITTED') RETURNING id)
      INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) SELECT gen_random_uuid(), '${pid}', '채움', 1, '{}', '{}', 'open-common', id FROM op`);
  }
  await closeGarage();
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await waitFor('document.querySelector("#garage .garage-tabs")', 10000);
  await evaluate(`[...document.querySelectorAll('#garage .garage-tabs button')].find((b) => b.textContent.trim() === '그리기').click()`);
  await waitFor('document.querySelector("#garage .garage-draw-side input[type=file]")', 10000);
  await uploadDrawing(drawnPng);
  await clickButton('3D 탈것 만들기');
  await clickButton('꾸미기 완료', 60000);
  await clickButton('💾 저장 (200냥)', 20000);
  await waitFor(`document.querySelector('#garage .drawn-save-note.error')`, 30000, 300);
  const refused = await evaluate(`document.querySelector('#garage .drawn-save-note')?.textContent`);
  const afterRefuse = Number(sql(`SELECT coin_balance FROM players WHERE id = '${pid}'`));
  out('일반 5대면 저장 거절 · 등급 한도 문구 · 냥 그대로', /일반 등급 탈것은 5대까지/.test(refused ?? '') && afterRefuse === 500, { refused, coinBalance: afterRefuse });
  const shotFull = await shot('03-grade-full', '#garage .panel');

  // ---------- 5) AI 차 지우기 ----------
  await closeGarage();
  await press('KeyG', 'g', 71);
  await waitFor('document.querySelector("#garage .garage-delete")', 15000, 200);
  await sleep(600);
  await evaluate(`window.__asked = []; document.querySelector('#garage .garage-delete').click()`);
  await waitFor(`/지웠어요/.test(document.querySelector('#garage')?.innerText ?? '')`, 15000, 200);
  await sleep(1200);
  const gone = await evaluate(`({ asked: window.__asked, cars: document.querySelectorAll('#garage .garage-card-wrap[data-asset]').length, del: document.querySelectorAll('#garage .garage-delete').length,
    grades: document.querySelector('#garage .garage-grades')?.innerText })`);
  const afterDelete = Number(sql(`SELECT coin_balance FROM players WHERE id = '${pid}'`));
  out('지우기: 환불 없음 확인 창 → 목록에서 빠짐 · 일반 4/5 · 냥 그대로', /돌려받지 못해요/.test(gone.asked[0] ?? '') && gone.cars === 1 && gone.del === 0 && /일반\s*4\s*\/\s*5/.test(gone.grades ?? '') && afterDelete === 500,
    { ...gone, coinBalance: afterDelete });
  const shotDeleted = await shot('04-after-delete', '#garage .panel');
  return [shotG, shotList, shotCard, shotFull, shotDeleted];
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
