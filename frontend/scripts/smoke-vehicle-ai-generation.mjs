// ============================================================
//  AI로 새 자동차 만들기 · 장애 복구 브라우저 스모크 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080, QA 전용 DB) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173
//  실행: SMOKE_DB_CONTAINER=<QA 전용 postgres 컨테이너> node scripts/smoke-vehicle-ai-generation.mjs --phase <online|offline> [--headless] [--shots dir]
//   online  (worker 켜짐 · fake provider · FAKE_DELAY_SECONDS 로 단계를 볼 수 있게):
//     확인 화면(비용 · 시간 · 형식 · 환불 규칙) → 빠른 두 번 클릭에도 작업 · 차감 1번 → 5단계 진행 → 결과(원본과 3D · 방향 단추)
//     → 새로고침 뒤 결과 복원(원본은 서버 주소) → 빈 그림 → 입력 실패 문구 + 환불 → 원장 합계
//   offline (worker 꺼짐): 대기 중 작업 · 계정 전환 뒤 다른 계정에 안 보임 · 돌아오면 이어 보기 · 취소 → 환불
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
const URL_ = opt('url', 'http://localhost:5173/');
const PHASE = opt('phase', 'online');
const SHOTS = resolve(opt('shots', 'smoke-shots/vehicle-ai-generation'));
const HEADLESS = args.includes('--headless');
const DB = process.env.SMOKE_DB_CONTAINER || '';
const PORT = 9239;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ phase: PHASE, name, pass, ...data })); };
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

// 그림: 노란 자동차 옆모습 · 아무것도 없는 흰 판
const work = mkdtempSync(join(tmpdir(), 'ai-gen-'));
const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
function picture(paint) {
  const W = 640, H = 400, px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(paint(x, y), (y * W + x) * 4);
  return encodePng({ width: W, height: H, data: px });
}
const carPng = join(work, 'car.png'), blankPng = join(work, 'blank.png');
writeFileSync(carPng, await picture((x, y) => (inE(x, y, 180, 295, 48, 48) || inE(x, y, 460, 295, 48, 48) ? [30, 30, 30, 255]
  : (x > 80 && x < 560 && y > 170 && y < 290) || inE(x, y, 320, 175, 150, 80) ? [220, 40, 50, 255] : [255, 255, 255, 255])));
writeFileSync(blankPng, await picture(() => [255, 255, 255, 255]));

// ---------- Chrome + CDP ----------
const profile = mkdtempSync(join(tmpdir(), 'ai-gen-chrome-'));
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
  const file = join(SHOTS, `${PHASE}-${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`);
const button = (t) => `[...document.querySelectorAll('#garage button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(t)}))`;
async function clickButton(t, timeout = 15000) { await waitFor(`${button(t)} && !${button(t)}.disabled`, timeout); await evaluate(`${button(t)}.click()`); }

async function load() { await send('Page.navigate', { url: URL_ }); await waitFor('window.__game && window.__game.api', 90000, 250); }
async function account() {
  const id = 'ag' + randomUUID().replace(/-/g, '').slice(0, 14);
  await evaluate(`(async () => { const { call } = await import('/src/api/v1.js'); await call('POST', '/auth/signup', { loginId: '${id}', password: 'ai-pass-1234', nickname: 'AI' + '${id}'.slice(2, 6) }); })()`);
  return id;
}
async function login(id) {
  await evaluate(`(async () => { const { call, invalidateSession } = await import('/src/api/v1.js'); invalidateSession(); await call('POST', '/auth/login', { loginId: '${id}', password: 'ai-pass-1234' }); })()`);
  await load();
  const me = await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); return me; })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  return me.player.id;
}
async function logout() {
  await evaluate(`(async () => { const { authApi } = await import('/src/api/authApi.js'); await authApi.logout(); })()`);
  await load();
}
async function openAi() {
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await waitFor('document.querySelectorAll(".vce-card").length === 2 && document.querySelector(".vce-card").getAttribute("aria-disabled") === "false"', 20000, 200);
  await evaluate(`[...document.querySelectorAll('.vce-card')].find((c) => c.querySelector('b')?.textContent === 'AI로 새 자동차 만들기').click()`);
  await waitFor('document.querySelector("#garage input[type=file]")', 10000);
}
async function uploadAndAsk(file) {
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#garage input[type=file]' });
  await send('DOM.setFileInputFiles', { nodeId, files: [file] });
  await waitFor('document.querySelector("#garage .drawn-upload img")', 10000);
  await clickButton('AI로 정교하게 만들기');
  await waitFor('document.querySelector("#garage .ai-confirm")', 10000);
}
const confirmDouble = () => evaluate(`(() => { const b = ${button('AI로 만들기')}; b.click(); b.click(); return true; })()`);
const ledger = (pid) => {
  const [jobs, charges, refunded, captured, held] = sql(`SELECT (SELECT count(*) FROM generation_jobs WHERE requester_player_id = '${pid}'), count(*), count(*) FILTER (WHERE status = 'REFUNDED'), count(*) FILTER (WHERE status = 'CAPTURED'), count(*) FILTER (WHERE status = 'HELD') FROM generation_charges WHERE player_id = '${pid}'`).split('|').map(Number);
  const balance = Number(sql(`SELECT coin_balance FROM players WHERE id = '${pid}'`));
  // 생성 비용 원장: 정산 행이 가리키는 차감 · 환불 거래만 더함 (환불 거래는 reason_type REFUND)
  const legs = Number(sql(`SELECT coalesce(sum(t.amount), 0) FROM generation_charges c JOIN coin_transactions t ON t.id IN (c.debit_transaction_id, c.refund_transaction_id) WHERE c.player_id = '${pid}'`));
  return { jobs, charges, refunded, captured, held, balance, legs };
};

async function online() {
  await load();
  const id = await account();
  const pid = await login(id);
  sql(`UPDATE players SET coin_balance = 500 WHERE id = '${pid}'`);
  await login(id); // 화면 잔액도 서버 값으로 다시 받음
  await evaluate(`__game.api.closeGarage?.()`);
  await openAi();
  await uploadAndAsk(carPng);
  const ask = await text('#garage .ai-confirm');
  out('만들기 전 확인: 그림 · 비용 · 시간 · 형식 · 권장/피할 그림 · 환불 규칙',
    /100 냥/.test(ask) && /약 1분/.test(ask) && /PNG · JPEG · WebP/.test(ask) && /피해 주세요/.test(ask) && /돌려드려요/.test(ask) && !!(await evaluate(`document.querySelector('#garage .ai-confirm img')?.src`)), { ask });
  const shotAsk = await shot('01-confirm');
  await confirmDouble();
  await waitFor('document.querySelector("#garage .ai-steps") || document.querySelector("#garage .ai-result")', 20000, 100);
  await sleep(1500);
  const steps = await text('#garage .ai-progress');
  const shotSteps = steps ? await shot('02-steps') : null;
  const l1 = ledger(pid);
  out('빠르게 두 번 눌러도 작업 1개 · 차감 1번', l1.jobs === 1 && l1.charges === 1 && l1.balance === 400, l1);
  out('진행: 5단계 중 지금 단계 · 서버 진행률 (내부 이름 없음)', !steps || (/이미지 확인 중/.test(steps) && /안전 검사 중/.test(steps) && !/hunyuan|GLB|worker|mesh/i.test(steps)), { steps });
  await waitFor('document.querySelector("#garage .ai-result .veh-preview canvas")', 90000, 300);
  await sleep(1500);
  const result = await evaluate(`(() => { const r = document.querySelector('#garage .ai-result'); return { text: r.innerText, original: r.querySelector('img.ai-original')?.src ?? null,
    views: [...r.querySelectorAll('.vm-orbit-tools button')].map((b) => b.textContent) }; })()`);
  out('결과: 원본과 3D 비교 · 정면/옆/뒤 · 바퀴 자리 · 저장 · 다시 만들기 · 꾸미기로', !!result.original && result.views.length === 4 && /기본 바퀴/.test(result.text) && /저장하고 꾸미기/.test(result.text) && /다시 만들기/.test(result.text) && /기존 자동차 꾸미기로/.test(result.text),
    { views: result.views, template: /기본 차체에 그림을 적용/.test(result.text) });
  await evaluate(`${button('후면')}?.click()`);
  await sleep(800);
  const shotResult = await shot('03-result');
  const l2 = ledger(pid);
  out('성공 작업: 확정 1 · 환불 0', l2.captured === 1 && l2.refunded === 0 && l2.balance === 400, l2);

  // 새로고침 뒤 복원 (원본은 서버 주소)
  await load();
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await waitFor('document.querySelector("#garage .ai-result")', 20000, 200);
  const restored = await evaluate(`document.querySelector('#garage .ai-result img.ai-original')?.src ?? null`);
  out('새로고침 뒤 결과 복원 · 원본은 서버 주소', !!restored && restored.startsWith('http') && !restored.startsWith('blob:'), { restored: restored?.slice(0, 60) });

  // 입력 실패 → 문구 · 환불
  await clickButton('다시 만들기');
  await waitFor('document.querySelector("#garage input[type=file]")', 10000);
  await uploadAndAsk(blankPng);
  await clickButton('AI로 만들기');
  await waitFor('document.querySelector("#garage .ai-failure")', 90000, 300);
  await sleep(1500);
  const fail = await text('#garage .ai-failure');
  const shotFail = await shot('04-input-failure-refund');
  const l3 = ledger(pid);
  out('입력 실패: 그림 고치는 방법 · 다시 시도 없음 · 환불 표시', /자동차를 찾지 못했어요/.test(fail) && /그림 고치기/.test(fail) && !/다시 시도/.test(fail) && /100 냥을 돌려드렸어요/.test(fail) && /바로 탈것 만들기/.test(fail), { fail });
  await waitFor(`document.querySelector('#garage .shop-coins b')?.textContent === '400'`, 8000, 200).catch(() => {});
  out('화면 냥도 서버 잔액(400)', Number((await text('#garage .shop-coins b'))?.replace(/,/g, '')) === 400, { shown: Number((await text('#garage .shop-coins b'))?.replace(/,/g, '')) });
  out('원장: 차감 2 · 환불 1 · 잔액 400 · 원장 합 -100', l3.charges === 2 && l3.refunded === 1 && l3.captured === 1 && l3.held === 0 && l3.balance === 400 && l3.legs === -100, l3);
  return [shotAsk, shotSteps, shotResult, shotFail].filter(Boolean);
}

// 방금 멈춘 worker: 최근 활동 기록만 남아 있어 AI 카드는 열리지만 작업을 가져가지 않음 (QA DB 에만)
const stalledWorker = () => sql(`INSERT INTO worker_heartbeats(worker_id, first_seen_at, last_seen_at, last_action) VALUES ('smoke-stalled', now(), now(), 'IDLE')
  ON CONFLICT (worker_id) DO UPDATE SET last_seen_at = now()`);
async function offline() {
  stalledWorker();
  await load();
  const other = await account();
  const id = await account();
  const pid = await login(id);
  sql(`UPDATE players SET coin_balance = 500 WHERE id = '${pid}'`);
  await login(id); // 화면 잔액도 서버 값으로 다시 받음
  stalledWorker();
  await openAi();
  await uploadAndAsk(carPng);
  await clickButton('AI로 만들기');
  await waitFor('document.querySelector("#garage .ai-steps")', 20000, 200);
  await sleep(1500);
  const q = await text('#garage .ai-progress');
  out('worker 없음: 대기 중(1단계 · 차례를 기다리는 중) · 바로 취소 안내', /차례를 기다리는 중/.test(q) && /바로 멈추고/.test(q), { q });
  const shotQueue = await shot('01-queued');
  out('대기 중 차감 1 (HELD)', ledger(pid).held === 1);

  // 계정 전환: 다른 계정에는 이 작업이 보이지 않음
  await logout();
  await login(other);
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await waitFor('document.querySelectorAll(".vce-card").length === 2', 15000, 200);
  await sleep(2000);
  const leak = await evaluate(`!!document.querySelector('#garage .ai-steps, #garage .ai-result, #garage .ai-failure')`);
  out('계정 전환: 다른 계정 화면에 이전 계정 작업 없음', !leak && (await evaluate(`[...document.querySelectorAll('#garage .garage-tabs [aria-current]')].map((b) => b.textContent).join()`)) === '만드는 방식');
  await evaluate(`__game.api.closeGarage()`);

  // 돌아오면 이어 보기 → 취소 → 환불
  await logout();
  await login(id);
  stalledWorker();
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await waitFor('document.querySelector("#garage .ai-steps")', 20000, 200);
  out('재로그인 뒤 진행 중 작업 이어 보기', true);
  await clickButton('만들기 취소');
  await waitFor('document.querySelector("#garage .ai-failure")', 20000, 200);
  await sleep(1500);
  const c = await text('#garage .ai-failure');
  const shotCancel = await shot('02-cancelled-refund');
  const l = ledger(pid);
  out('취소: "취소했어요" · 100 냥 환불 표시', /취소했어요/.test(c) && /100 냥을 돌려드렸어요/.test(c), { c });
  await waitFor(`document.querySelector('#garage .shop-coins b')?.textContent === '500'`, 8000, 200).catch(() => {});
  out('화면 냥도 환불된 잔액(500)', Number((await text('#garage .shop-coins b'))?.replace(/,/g, '')) === 500, { shown: Number((await text('#garage .shop-coins b'))?.replace(/,/g, '')) });
  out('원장: 차감 1 · 환불 1 · 잔액 500 · 원장 합 0', l.charges === 1 && l.refunded === 1 && l.balance === 500 && l.legs === 0, l);
  return [shotQueue, shotCancel];
}

try {
  if (!DB) throw new Error('SMOKE_DB_CONTAINER 가 필요해요 (QA 전용 DB 에 코인을 넣고 원장을 확인)');
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  const shots = await (PHASE === 'offline' ? offline() : online());
  out('console 오류 없음', consoleErrors.length === 0, { errors: consoleErrors.slice(0, 10) });
  console.log(JSON.stringify({ phase: PHASE, summary: { pass: results.filter((x) => x.pass).length, fail: results.filter((x) => !x.pass).length }, shots }));
} catch (e) {
  out('스모크 중단', false, { error: String(e?.message || e).slice(0, 400), errors: consoleErrors.slice(0, 10) });
} finally {
  try { ws?.close(); } catch { /* */ }
  chrome.kill();
  await sleep(500);
  for (const d of [profile, work]) { try { rmSync(d, { recursive: true, force: true }); } catch { /* 크롬이 늦게 놓음 */ } }
  process.exitCode = results.every((x) => x.pass) ? 0 : 1;
}
