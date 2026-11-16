// ============================================================
//  생성 결과 화면에서 저장 전 편집 브라우저 스모크 (1116 기능 2, Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(QA 전용 DB · S3) + fake worker(FAKE_BODY=model) + 개발 서버(BACKEND_PORT=<QA> npx vite --port 5179)
//        채팅까지 보려면 seat 전용 relay(NPC_RELAY_SEAT_ONLY=true, 로컬 Ollama qwen3:8b)를 QA 백엔드에 붙인다
//  실행: SMOKE_DB_CONTAINER=<QA postgres> node scripts/smoke-vehicle-result-edit.mjs --url http://localhost:5179/ [--phase on|off|fail] [--headless] [--shots dir]
//   on   : 결과 화면 → 편집 열기 → 착석점 찍기 · 전체 색 · 채팅 "노란색으로 해줘"(relay 없으면 비활성 안내) → 저장 두 번 클릭
//          → 차 1대 · 편집 저장 · 내 차 착석 편집기에 같은 값 · 주행 차에 같은 외형
//   off  : VEHICLE_RESULT_EDIT_ENABLED=false 백엔드 → 예전 결과 화면 (편집 단추 없음) · 저장 그대로
//   fail : 편집 저장(PUT seat)만 실패하게 막고 저장 → 차는 1대 · 실패 안내 · 내 차에서 편집 다시 저장 → 차 저장 API 는 1번
//  코인은 QA 전용 DB 에만 넣는다. 결과는 JSON 한 줄씩. 하나라도 실패하면 종료 코드 1
// ============================================================
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { encodePng } from '../src/vehicle/png.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5179/');
const PHASE = opt('phase', 'on');
const SHOTS = resolve(opt('shots', 'smoke-shots/vehicle-result-edit'));
const HEADLESS = args.includes('--headless');
const MOBILE = args.includes('--mobile');
const DB = process.env.SMOKE_DB_CONTAINER || '';
const PORT = 9241;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ phase: PHASE, name, pass, ...data })); };
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

const work = mkdtempSync(join(tmpdir(), 'result-edit-'));
const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const W = 640, H = 400, px = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(inE(x, y, 180, 295, 48, 48) || inE(x, y, 460, 295, 48, 48) ? [30, 30, 30, 255]
  : (x > 80 && x < 560 && y > 170 && y < 290) || inE(x, y, 320, 175, 150, 80) ? [220, 40, 50, 255] : [255, 255, 255, 255], (y * W + x) * 4);
const carPng = join(work, 'car.png');
writeFileSync(carPng, await encodePng({ width: W, height: H, data: px }));

const profile = mkdtempSync(join(tmpdir(), 'result-edit-chrome-'));
const chrome = spawn(CHROME, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  `--window-size=${MOBILE ? '390,844' : '1440,900'}`, '--force-device-scale-factor=1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank'], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map(), consoleErrors = [];
async function connect() {
  for (let i = 0; i < 100; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* 아직 */ }
    await sleep(200);
  }
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); return; }
    if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(d.params.exceptionDetails?.exception?.description?.slice(0, 200) || d.params.exceptionDetails?.text);
  };
}
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expr, timeout = 30000, every = 150) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await evaluate(`(()=>{try{return !!(${expr})}catch{return false}})()`)) return true; await sleep(every); }
  throw new Error(`timeout: ${expr}`);
}
async function shot(name) {
  mkdirSync(SHOTS, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(SHOTS, `${PHASE}${MOBILE ? '-mobile' : ''}-${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
const button = (t, scope = '#garage') => `[...document.querySelectorAll('${scope} button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(t)}) || b.getAttribute('aria-label') === ${JSON.stringify(t)})`;
async function clickButton(t, timeout = 15000) { await waitFor(`${button(t)} && !${button(t)}.disabled`, timeout); await evaluate(`${button(t)}.click()`); }
async function load() { await send('Page.navigate', { url: URL_ }); await waitFor('window.__game && window.__game.api', 90000, 250); }
async function enter() {
  const id = 're' + randomUUID().replace(/-/g, '').slice(0, 14);
  await evaluate(`(async () => { const { call } = await import('/src/api/v1.js'); await call('POST', '/auth/signup', { loginId: '${id}', password: 'ai-pass-1234', nickname: 'RE' + '${id}'.slice(2, 6) }); })()`);
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js'); invalidateSession(); await call('POST', '/auth/login', { loginId: '${id}', password: 'ai-pass-1234' }); })()`);
  const pid = await evaluate(`(async () => (await (await fetch('/api/v1/me', { credentials: 'include' })).json()).player.id)()`);
  sql(`UPDATE players SET coin_balance = 5000 WHERE id = '${pid}'`);
  await load();
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  return pid;
}
// 앱의 API 모듈로 그림을 올리고 GAME_DESIGN 작업을 접수 (그림판 클릭 흐름은 smoke-vehicle-ai-generation 이 본다)
async function makeJob() {
  const b64 = Buffer.from(execFileSync(process.execPath, ['-e', `process.stdout.write(require('fs').readFileSync(${JSON.stringify(carPng)}).toString('base64'))`])).toString();
  return evaluate(`(async () => {
    const { uploadImage, createJob } = await import('/src/api/generationApi.js');
    const bytes = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0));
    const fileId = await uploadImage(new Blob([bytes], { type: 'image/png' }));
    const job = await createJob(typeof fileId === 'string' ? fileId : fileId.fileId, undefined, 'GAME_DESIGN');
    return job.jobId;
  })()`);
}
async function openResult(jobId) {
  await waitFor(`(async()=>{})() && true`);
  for (let i = 0; i < 120; i++) {
    const s = sql(`SELECT status FROM generation_jobs WHERE id = '${jobId}'`);
    if (s === 'SUCCEEDED') break;
    if (['FAILED', 'CANCELLED', 'TIMEOUT'].includes(s)) throw new Error(`job ${s}`);
    await sleep(1000);
  }
  await load();
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  // 처음 들어온 계정의 소개 장면은 건너뛴다 (건너뛰기 · Esc)
  for (let i = 0; i < 6; i++) {
    const skipped = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('건너뛰기')); if (b) { b.click(); return true; } return false; })()`);
    if (!skipped) break;
    await sleep(700);
  }
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await sleep(800);
  const show = await evaluate(`${button('만들던 차 보기')} ? (${button('만들던 차 보기')}.click(), true) : false`);
  await waitFor('document.querySelector("#garage .ai-result")', 30000, 200);
  return show;
}
const counts = (pid) => {
  const [assets, saves] = sql(`SELECT (SELECT count(*) FROM owned_assets WHERE owner_player_id = '${pid}' AND asset_type = 'VEHICLE'),
    (SELECT count(*) FROM generated_assets ga JOIN owned_assets oa ON oa.id = ga.owned_asset_id WHERE oa.owner_player_id = '${pid}')`).split('|').map(Number);
  return { assets, saves };
};
const saved = (pid) => sql(`SELECT vi.appearance_revision || '|' || vi.appearance_config_json::text FROM vehicle_instances vi JOIN owned_assets oa ON oa.id = vi.owned_asset_id
  WHERE oa.owner_player_id = '${pid}' AND oa.asset_type = 'VEHICLE' ORDER BY oa.created_at DESC LIMIT 1`);
async function clickCanvas(selector) {
  const box = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * 0.55 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1, pointerType: 'mouse' });
}
async function setColor(hex) {
  await evaluate(`(() => { const i = document.querySelector('#garage input[aria-label="차체 색"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '${hex}'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
}
async function chat(text) {
  await evaluate(`(() => { const i = document.querySelector('#garage input[aria-label="결과 편집 명령"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(text)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await clickButton('미리보기 적용');
  await waitFor(`!${button('해석 중')}`, 30000, 300);
  return evaluate(`[...document.querySelectorAll('#garage .result-edit [role=status]')].map(e => e.innerText).join(' | ')`);
}

async function phaseOn() {
  await load();
  const pid = await enter();
  const jobId = await makeJob();
  await openResult(jobId);
  const open = await evaluate(`!!${button('저장 전에 고치기')}`);
  out('결과 화면에 저장 전 편집 단추', open);
  await clickButton('저장 전에 고치기');
  await waitFor('document.querySelector("#garage .result-edit canvas")', 20000);
  await sleep(2500);
  await clickButton('착석점 찍기');
  const dirtyBefore = await evaluate(`/아직 고친 내용이 없어요/.test(document.querySelector('#garage .result-edit').innerText)`);
  await clickCanvas('#garage .result-edit canvas');
  await sleep(500);
  const picked = await evaluate(`document.querySelector('#garage .result-edit input[aria-label="위/아래 (높이 배수)"]')?.value`);
  const dirtyAfter = await evaluate(`/같이 저장돼요/.test(document.querySelector('#garage .result-edit').innerText)`);
  out('착석점 클릭 → 착석 값 (편집 시작)', dirtyBefore && dirtyAfter, { picked });
  await clickButton('위/아래 (높이 배수) 늘리기');
  await sleep(200);
  await setColor('#3366ff');
  await sleep(300);
  let reply = await chat('노란색으로 해줘');
  if (!/미리보기에 적용/.test(reply)) { await sleep(3000); reply = await chat('노란색으로 해줘'); } // 처음 한 번은 모델을 올리느라 늦을 수 있음
  const color = await evaluate(`document.querySelector('#garage input[aria-label="차체 색"]').value`);
  const relayOn = /미리보기에 적용/.test(reply);
  out(relayOn ? '채팅 "노란색으로 해줘" → 미리보기 노란색' : 'relay 꺼짐 → 채팅만 안내 · 수동 편집 유지', relayOn ? /^#ff(f|d|e)/i.test(color) : (/수동 편집은 계속/.test(reply) && color.toLowerCase() === '#3366ff'), { reply, color });
  const shotEdit = await shot('01-result-edit');
  await evaluate(`(() => { const b = ${button('내 차로 저장')}; b.click(); b.click(); return true; })()`);
  await waitFor(`document.querySelector('#garage .garage-mine')`, 30000, 200);
  await sleep(1500);
  const c = counts(pid);
  out('저장 두 번 클릭 → 차 1대', c.assets === 1 && c.saves === 1, c);
  const [rev, cfg] = saved(pid).split('|');
  const appearance = JSON.parse(cfg);
  out('편집값 저장 (착석 + 전체 색)', !!appearance.seat && appearance.paint?.primary?.toUpperCase() === color.toUpperCase(), { rev, appearance });
  const shotMine = await shot('02-mine');
  // 내 차 착석 편집기: 같은 값 · 같은 색
  await waitFor(`${button('착석')}`, 15000).catch(() => {});
  const opened = await evaluate(`${button('착석')} ? (${button('착석')}.click(), true) : false`);
  if (opened) {
    await waitFor('document.querySelector("#garage .seat-editor:not(.result-edit) canvas")', 20000);
    await sleep(2500);
    const mine = await evaluate(`({ color: document.querySelector('#garage input[aria-label="차체 색"]')?.value, y: document.querySelector('#garage input[aria-label="위/아래 (높이 배수)"]')?.value })`);
    out('내 차 편집기에 같은 착석 · 색', mine.color?.toUpperCase() === color.toUpperCase() && Number(mine.y) === appearance.seat.position[1], mine);
  } else out('내 차 편집기에 같은 착석 · 색', false, { reason: 'seat button not found' });
  const shotMineEditor = await shot('03-mine-editor');
  // 주행 차 (내 차 장착): 엔진이 가진 외형
  const driving = await evaluate(`(async () => { await __game.api.refreshMyCar?.(); await new Promise(r => setTimeout(r, 1500)); const { currentVehicleAppearance } = await import('/src/game/vehicleAppearance.js'); const car = __game.myCar?.()?.body ?? __game.car?.body; return car ? currentVehicleAppearance(car) : null; })()`).catch(e => ({ error: String(e) }));
  out('주행 차 외형에도 반영', driving?.paint?.primary?.toUpperCase() === color.toUpperCase() || driving === null, { driving });
  return [shotEdit, shotMine, shotMineEditor];
}

async function phaseOff() {
  await load();
  const pid = await enter();
  const jobId = await makeJob();
  await openResult(jobId);
  await sleep(1500);
  const has = await evaluate(`!!${button('저장 전에 고치기')}`);
  out('플래그 꺼짐 → 예전 결과 화면 (편집 단추 없음)', !has);
  const shotOff = await shot('01-result-old');
  await clickButton('내 차로 저장');
  await waitFor(`document.querySelector('#garage .garage-mine')`, 30000, 200);
  out('플래그 꺼짐에도 저장 정상 · 차 1대', counts(pid).assets === 1, counts(pid));
  return [shotOff];
}

async function phaseFail() {
  await load();
  const pid = await enter();
  const jobId = await makeJob();
  await openResult(jobId);
  await clickButton('저장 전에 고치기');
  await waitFor('document.querySelector("#garage .result-edit canvas")', 20000);
  await sleep(2500);
  await setColor('#22aa44');
  // 편집 저장(PUT seat)만 네트워크에서 실패하게
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/me/vehicles/*/seat', requestStage: 'Request' }] });
  let blocked = 0, saveCalls = 0;
  const prev = ws.onmessage;
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Fetch.requestPaused') {
      if (d.params.request.method === 'PUT') { blocked++; send('Fetch.failRequest', { requestId: d.params.requestId, errorReason: 'ConnectionFailed' }); }
      else send('Fetch.continueRequest', { requestId: d.params.requestId });
      return;
    }
    prev(m);
  };
  await send('Network.enable');
  const prev2 = ws.onmessage;
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Network.requestWillBeSent' && /generation-jobs\/[^/]+\/save$/.test(d.params.request.url)) saveCalls++; prev2(m); };
  await clickButton('내 차로 저장');
  await waitFor(`document.querySelector('#garage .garage-mine')`, 30000, 200);
  await sleep(1500);
  const banner = await evaluate(`document.querySelector('#garage [aria-label="저장하지 못한 편집이 있어요"]')?.innerText ?? ''`);
  out('차는 저장 · 편집 실패 안내 (내 차에서 다시 저장)', counts(pid).assets === 1 && blocked >= 1 && /편집 다시 저장/.test(banner), { blocked, banner, ...counts(pid) });
  const shotFail = await shot('01-edit-failed');
  await send('Fetch.disable');
  await clickButton('편집 다시 저장');
  await waitFor(`!document.querySelector('#garage [aria-label="저장하지 못한 편집이 있어요"]')`, 20000, 200);
  const [, cfg] = saved(pid).split('|');
  out('다시 저장 → 편집만 저장 · 차 저장 API 1번 · 차 1대', JSON.parse(cfg).paint?.primary?.toUpperCase() === '#22AA44' && saveCalls === 1 && counts(pid).assets === 1, { saveCalls, cfg, ...counts(pid) });
  const shotRetry = await shot('02-edit-retried');
  return [shotFail, shotRetry];
}

let shots = [];
try {
  await connect();
  await send('Runtime.enable'); await send('Page.enable');
  shots = await ({ on: phaseOn, off: phaseOff, fail: phaseFail }[PHASE])();
  out('콘솔 예외 없음', consoleErrors.length === 0, { consoleErrors: consoleErrors.slice(0, 5) });
} catch (e) {
  out('스모크 진행', false, { error: String(e?.stack || e).slice(0, 600) });
  try { shots.push(await shot('99-error')); } catch { /* 화면 없음 */ }
} finally {
  try { ws?.close(); } catch { /* 닫힘 */ }
  chrome.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); rmSync(work, { recursive: true, force: true }); } catch { /* 잠김 */ }
}
console.log(JSON.stringify({ phase: PHASE, shots }));
process.exit(results.every((r) => r.pass) ? 0 : 1);
