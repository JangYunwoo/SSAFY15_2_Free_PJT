// ============================================================
//  내 자동차 만들기 진입 화면 브라우저 스모크 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: QA 백엔드(18080) + 개발 서버  BACKEND_PORT=18080 npx vite --port 5173
//  실행: node scripts/smoke-vehicle-creation-entry.mjs --phase <offline|online|flag-off> [--headless] [--shots dir]
//   offline  : worker 없이. 두 카드 · AI 카드 막힘(이유 표시) · 꾸미기 진입 · 차 없는 사용자 기본 차 받기 · 키보드 · 모바일
//   online   : worker(fake provider)가 떠 있을 때. AI 카드 → 그리기 탭(AI 단추 보임) · 뒤로 · 다시 열면 처음 화면
//   flag-off : 백엔드를 VEHICLE_CREATION_FLOW_ENABLED=false 로 띄웠을 때. 예전 차고(그리기 탭부터)
//  결과는 JSON 한 줄씩 stdout 에. 하나라도 실패하면 종료 코드 1
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const PHASE = opt('phase', 'offline');
const SHOTS = resolve(opt('shots', 'smoke-shots/vehicle-creation-entry'));
const HEADLESS = args.includes('--headless');
const PORT = 9235;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const out = (name, pass, data = {}) => { results.push({ name, pass }); console.log(JSON.stringify({ phase: PHASE, name, pass, ...data })); };

// ---------- Chrome + CDP ----------
const profile = mkdtempSync(join(tmpdir(), 'vehicle-entry-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1440,900', '--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
const consoleErrors = [];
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
  const file = join(SHOTS, `${PHASE}-${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}
const VK = { Tab: 9, Enter: 13, Escape: 27 };
const key = async (k, code = k) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: VK[k] ?? 0, ...(k === 'Enter' ? { text: String.fromCharCode(13) } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: VK[k] ?? 0 });
};

// 새 계정으로 가입 · 로그인 → 섬 입장 (vehicle-release-browser 와 같은 길)
async function enterAsNewAccount() {
  await open(URL_);
  const r = await evaluate(`(async () => {
    const id = 've' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);
    // 앱의 API 도우미를 쓴다 (CSRF 토큰을 붙여 준다)
    const { call } = await import('/src/api/v1.js');
    await call('POST', '/auth/signup', { loginId: id, password: 'entry-pass-1234', nickname: '진입' + id.slice(2, 6) });
    await call('POST', '/auth/login', { loginId: id, password: 'entry-pass-1234' });
    return { id, login: 200 };
  })()`);
  await open(URL_);
  await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
  await waitFor('__game.others.me.id', 30000, 250);
  return r;
}
const openGarage = async () => { await evaluate("__game.api.openGarage('draw', 'dealer')"); await waitFor('document.querySelector("#garage")', 10000); };
const closeGarage = async () => { await evaluate('__game.api.closeGarage()'); await waitFor('!document.querySelector("#garage")', 5000); };
const state = () => evaluate(`(() => {
  const g = document.querySelector('#garage');
  const cards = [...document.querySelectorAll('.vce-card')].map((c) => ({ title: c.querySelector('b')?.textContent, disabled: c.getAttribute('aria-disabled') === 'true', text: c.innerText }));
  const cur = g?.querySelector('.garage-tabs [aria-current="page"]')?.textContent?.trim() ?? null;
  const green = g?.querySelector('.garage-tabs .btn.green')?.textContent?.trim() ?? null;
  const ai = [...document.querySelectorAll('#garage button')].find((b) => b.textContent.includes('AI로 정교하게'));
  return { open: !!g, cards, currentTab: cur, greenTab: green, hasHomeTab: !!g && [...g.querySelectorAll('.garage-tabs .btn')].some((b) => b.textContent.includes('만드는 방식')),
    custom: !!document.querySelector('#garage .vc'), grant: !!document.querySelector('#garage .vc-grant'), aiButton: ai ? { disabled: ai.disabled } : null,
    focused: document.activeElement?.querySelector?.('b')?.textContent ?? document.activeElement?.textContent?.slice(0, 30) };
})()`);
const clickCard = (title) => evaluate(`[...document.querySelectorAll('.vce-card')].find((c) => c.querySelector('b')?.textContent === ${JSON.stringify(title)})?.click()`);
const clickTab = (label) => evaluate(`[...document.querySelectorAll('#garage .garage-tabs .btn')].find((b) => b.textContent.includes(${JSON.stringify(label)}))?.click()`);

async function offline() {
  const acc = await enterAsNewAccount();
  out('새 계정 섬 입장', acc.login === 200, { login: acc.login });
  const opts = await evaluate(`fetch('/api/v1/vehicle-creation/options', { credentials: 'include' }).then((r) => r.json())`);
  out('options: worker 없음 → ai.available=false', opts.flowEnabled === true && opts.ai.available === false, { opts });

  await openGarage();
  await waitFor('document.querySelectorAll(".vce-card").length === 2 && !document.querySelector(".vce-card")?.innerText.includes("확인하는 중")', 10000);
  let s = await state();
  out('진입: 두 카드 · 처음 탭 "만드는 방식"', s.cards.length === 2 && s.currentTab === '만드는 방식', { titles: s.cards.map((c) => c.title), currentTab: s.currentTab });
  const ai = s.cards[0];
  out('AI 카드: 비용 · 예상 시간 · 이미지 안내', /100 벨/.test(ai.text) && /약 1분/.test(ai.text) && /그림이나 사진이 필요/.test(ai.text), { text: ai.text });
  out('AI 서비스 불가: AI 카드 막힘 + 이유', ai.disabled && /쉬고 있어요/.test(ai.text));
  out('꾸미기 카드: AI 필요 없음 · 기본 차 안내(차 없음)', !s.cards[1].disabled && /AI 생성이 필요 없어서/.test(s.cards[1].text) && /기본 차를 무료로/.test(s.cards[1].text), { text: s.cards[1].text });
  out('키보드: 열면 첫 카드에 초점', s.focused === 'AI로 새 자동차 만들기', { focused: s.focused });
  const shotDesktop = await shot('01-entry-desktop');

  await clickCard('AI로 새 자동차 만들기');
  await sleep(300);
  s = await state();
  out('AI 불가 상태에서 AI 카드를 눌러도 그대로', s.currentTab === '만드는 방식' && s.cards.length === 2);

  // 키보드: Tab → 꾸미기 카드, Enter → 꾸미기 탭
  await key('Tab');
  s = await state();
  const tabOk = s.focused === '기존 자동차 꾸미기';
  await key('Enter');
  await waitFor('document.querySelector("#garage .vc")', 10000);
  s = await state();
  out('키보드: Tab · Enter 로 꾸미기 진입', tabOk && s.currentTab === '꾸미기' && s.custom, { focusedAfterTab: tabOk, currentTab: s.currentTab });
  await waitFor('document.querySelector("#garage .vc-grant") || document.querySelector("#garage .vc-vehicle")', 15000);
  s = await state();
  out('차 없는 사용자: 기본 차 받기 단추', s.grant);
  const shotGrant = await shot('02-customize-no-vehicle');
  await evaluate(`document.querySelector('#garage .vc-grant button').click()`);
  await waitFor('document.querySelector("#garage .vc-vehicle:not(.locked)")', 20000, 200);
  out('AI 없이 기본 차 받고 꾸미기 열림', true);
  await waitFor('document.querySelector("#garage .vc-main")', 20000, 200);
  const shotCustom = await shot('03-customize-opened-without-ai');
  out('꾸미기 편집기(색 · 스티커) 표시', !!(await evaluate('document.querySelector("#garage .vc-main") && 1')));

  // 뒤로 → 처음 화면, 선택 상태가 꼬이지 않음
  await clickTab('만드는 방식');
  await waitFor('document.querySelectorAll(".vce-card").length === 2', 5000);
  await waitFor('!document.querySelectorAll(".vce-card")[1].innerText.includes("기본 차를 무료로")', 5000).catch(() => {});
  s = await state();
  out('뒤로(만드는 방식 탭) → 두 카드, 꾸미기 카드 안내 갱신', s.currentTab === '만드는 방식' && !/기본 차를 무료로/.test(s.cards[1].text));
  out('고른 탭은 색 말고 aria-current · 밑줄로도 표시', s.currentTab === s.greenTab);

  // Escape: 차고 닫기 → 다시 열면 처음 화면
  await key('Escape');
  await waitFor('!document.querySelector("#garage")', 5000).catch(() => {});
  const closed = !(await state()).open;
  if (!closed) await closeGarage();
  await openGarage();
  await waitFor('document.querySelectorAll(".vce-card").length === 2', 5000);
  s = await state();
  out('Escape 로 닫기 · 다시 열면 처음 화면', closed && s.currentTab === '만드는 방식', { closedByEscape: closed });

  // 모바일
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(600);
  const m = await evaluate(`(() => {
    const els = [...document.querySelectorAll('#garage .vce-card, #garage .garage-tabs .btn, #garage .shop-x')];
    const small = els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent.trim().slice(0, 12), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((r) => r.w < 44 || r.h < 44);
    const cards = [...document.querySelectorAll('.vce-card')].map((c) => c.getBoundingClientRect());
    return { small, overflowX: document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('#garage .panel')].some((p) => p.scrollWidth > p.clientWidth + 1),
      stacked: cards.length === 2 && cards[1].top >= cards[0].bottom - 1 };
  })()`);
  const shotMobile = await shot('04-entry-mobile');
  out('모바일: 카드 세로 배치 · 가로 넘침 없음 · 터치 44px', m.stacked && !m.overflowX && m.small.length === 0, m);
  await send('Emulation.clearDeviceMetricsOverride');

  // 접근 가능한 이름
  const names = await evaluate(`[...document.querySelectorAll('#garage button')].filter((b) => !(b.getAttribute('aria-label') || b.textContent.trim())).length`);
  out('조작 요소 모두 이름 있음', names === 0, { unnamed: names });
  return { shots: [shotDesktop, shotGrant, shotCustom, shotMobile] };
}

async function online() {
  const acc = await enterAsNewAccount();
  out('새 계정 섬 입장', acc.login === 200);
  await openGarage();
  await waitFor('document.querySelectorAll(".vce-card").length === 2 && document.querySelector(".vce-card").getAttribute("aria-disabled") === "false"', 15000);
  let s = await state();
  out('worker 있음: AI 카드 열림', !s.cards[0].disabled && !/쉬고 있어요/.test(s.cards[0].text) && /100 벨/.test(s.cards[0].text));
  const shotEntry = await shot('01-entry-ai-available');
  await clickCard('AI로 새 자동차 만들기');
  await waitFor('[...document.querySelectorAll("#garage button")].some((b) => b.textContent.includes("AI로 정교하게"))', 10000);
  s = await state();
  out('AI 경로: 그리기 탭 · AI 단추 보이고 눌림', s.currentTab === '그리기' && s.aiButton && !s.aiButton.disabled, { aiButton: s.aiButton });
  const shotDraw = await shot('02-ai-path-draw');
  await clickTab('만드는 방식');
  await waitFor('document.querySelectorAll(".vce-card").length === 2', 5000);
  out('AI 경로에서 뒤로', (await state()).currentTab === '만드는 방식');
  await clickCard('기존 자동차 꾸미기');
  await waitFor('document.querySelector("#garage .vc")', 10000);
  out('worker 있을 때도 꾸미기 진입', (await state()).currentTab === '꾸미기');
  // 다른 탭을 정해서 여는 길은 그대로 (레이스 HUD → 성능 상점)
  await closeGarage();
  await evaluate(`__game.api.openGarage('shop')`);
  await waitFor('document.querySelector("#garage")', 5000);
  out('성능 상점으로 바로 여는 길은 그대로', (await state()).currentTab === '성능 상점');
  await closeGarage();
  return { shots: [shotEntry, shotDraw] };
}

async function flagOff() {
  const acc = await enterAsNewAccount();
  out('새 계정 섬 입장', acc.login === 200);
  const opts = await evaluate(`fetch('/api/v1/vehicle-creation/options', { credentials: 'include' }).then((r) => r.json())`);
  out('options: flowEnabled=false', opts.flowEnabled === false, { opts });
  await openGarage();
  await waitFor('[...document.querySelectorAll("#garage .garage-tabs .btn")].length >= 4', 5000);
  await sleep(800);
  const s = await state();
  out('flag OFF: 예전 차고(그리기 탭 · 만드는 방식 탭 없음 · 카드 없음)', s.greenTab === '그리기' && !s.hasHomeTab && s.cards.length === 0, { greenTab: s.greenTab, hasHomeTab: s.hasHomeTab });
  return { shots: [await shot('01-legacy-garage')] };
}

try {
  await connect();
  const r = await { offline, online, 'flag-off': flagOff }[PHASE]();
  out('console 오류 없음', consoleErrors.length === 0, { errors: consoleErrors.slice(0, 10) });
  console.log(JSON.stringify({ phase: PHASE, summary: { pass: results.filter((x) => x.pass).length, fail: results.filter((x) => !x.pass).length }, shots: r?.shots }));
} catch (e) {
  out('스모크 중단', false, { error: String(e?.message || e).slice(0, 300), errors: consoleErrors.slice(0, 10) });
} finally {
  try { ws?.close(); } catch { /* */ }
  chrome.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 늦게 놓음 */ }
  process.exitCode = results.every((x) => x.pass) ? 0 : 1;
}
