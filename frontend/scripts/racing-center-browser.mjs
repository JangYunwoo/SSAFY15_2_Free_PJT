// ============================================================
//  레이싱 센터 브라우저 스모크 (레이싱 리그 1단계 · Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: 개발 서버  npx vite --port 5181   (백엔드 없이 손님으로)
//  실행: node scripts/racing-center-browser.mjs [--url http://localhost:5181/] [--headless] [--repeat 10]
//   섬 입장 → 레이싱 센터 → 예전 메뉴(홈 → 모드 연습 → 차 → 설정 → 맵 → 출발, flags.ts legacy) → 연습 몇 초 → Esc 결과 → 홈 → Esc 섬으로
//   를 repeat 번. 매번: 섬 HUD 가 숨었는지 · 레이싱 화면이 하나뿐인지 · 섬으로 돌아오면 레이싱 DOM 이 남지 않았는지,
//   그리고 gc 뒤 JS heap · 섬 renderer.info(geometry · texture) 를 줄마다 JSON 으로.
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5181/');
const HEADLESS = args.includes('--headless');
const REPEAT = Number(opt('repeat', 10));
const PORT = 9237;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));

const profile = mkdtempSync(join(tmpdir(), 'racing-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1280,720', '--force-device-scale-factor=1', '--js-flags=--expose-gc', '--enable-precise-memory-info',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
const errors = [];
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
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); }
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args?.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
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
const click = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);
// 레이스 중 Esc 는 확인 창이 먼저 뜬다 → 이 도우미의 Esc 는 '나가기'까지 (창이 뜨면 한 번 더)
const press = (code) => `window.dispatchEvent(new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, key: ${JSON.stringify(code)}, bubbles: true }))`;
const key = (code) => evaluate(`${press(code)}; if (${JSON.stringify(code)} === 'Escape' && document.querySelector('.rs-exit-confirm')) ${press(code)};`);
const screen = () => evaluate(`document.querySelector('.racing-center')?.dataset.screen ?? null`);
const measure = () => evaluate(`(async () => { for (let i = 0; i < 3; i++) { gc(); await new Promise((r) => setTimeout(r, 100)); }
  const info = __game.renderer.info.memory; return { heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), geometries: info.geometries, textures: info.textures }; })()`);

let failed = false;
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 90000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'legacy')`); // 예전 화면 순서 (공통 흐름은 racing-flow-browser.mjs)
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('레이서', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
  const base = await measure();
  out({ step: 'island', ...base });
  const rows = [];
  for (let i = 1; i <= REPEAT; i++) {
    await evaluate('__game.enterRacing()');
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 30000);
    const hud = await evaluate(`({ islandHud: !!document.querySelector('#clock, #phoneBtn') && [...document.querySelectorAll('#clock, #phoneBtn')].some((e) => e.offsetParent !== null), canvas: getComputedStyle(document.querySelector('#view')).visibility })`);
    // 홈 → 모드(연습) → 차 → 맵 → 설정 → 출발
    await click('[data-act="go-mode"]');
    await click('[data-act="mode:practice"]');
    await click('[data-act="next:car"]');
    await click('[data-act="next:settings"]');
    await click('[data-act="ai:0"]'); // 혼자 연습 (손님 기본은 AI 5대 레이스)
    await click('[data-act="quality:low"]');
    await click('[data-act="next:map"]');
    await click('[data-act="start"]');
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'race'`, 90000, 200);
    await sleep(1500);
    const inRace = await evaluate(`({ sessions: document.querySelectorAll('.racing-root.in-center').length, canvases: document.querySelectorAll('.racing-canvas').length })`);
    await key('Escape'); // 세션 → 연습 결과
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'result'`, 5000);
    await key('Escape'); // 결과 → 홈
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 5000);
    await key('Escape'); // 홈 → 섬
    await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
    await sleep(800);
    const m = await measure();
    const row = { round: i, ...m, ...inRace, ...hud, left: await evaluate(`document.querySelectorAll('.racing-root').length`) };
    rows.push(row); out(row);
    if (row.islandHud || row.canvas !== 'hidden' || row.sessions !== 1 || row.canvases !== 1 || row.left !== 0) { failed = true; out({ fail: 'ui overlap / leftover', row }); }
  }
  // 차고(2b): 최고속도 +4 → 합계 200 · 추천대로 → 균형, 그린 차 무늬(가짜 선택)로 연습 출발 → 셰이더 오류 없음
  await evaluate('__game.enterRacing()');
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 30000);
  await click('[data-act="go-garage"]');
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'garage'`, 5000);
  await click('[data-act="stat:topSpeed"][data-d="2"]');
  await click('[data-act="stat:topSpeed"][data-d="2"]');
  const statsUp = await evaluate(`__game.racing.currentStats()`);
  await click('[data-act="recommend"]');
  const statsRec = await evaluate(`__game.racing.currentStats()`);
  await evaluate(`(() => { __game.racing.selection.drawn = { id: 'smoke', name: '스모크', livery: { color: 0x2266dd, accent: 0xffffff, pattern: { kind: 'stripes', color: 0xffd23f, scale: 1 } }, shape: null }; })()`);
  for (const sel of ['[data-act="go-mode"]', '[data-act="mode:practice"]', '[data-act="next:car"]', '[data-act="next:settings"]', '[data-act="ai:0"]', '[data-act="next:map"]', '[data-act="start"]']) await click(sel);
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'race'`, 90000, 200);
  await sleep(1500);
  await key('Escape');
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'result'`, 5000);
  await key('Escape');
  await key('Escape');
  await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  await sleep(800);
  out({ step: 'garage', statsUp, statsRec, errors: errors.length });
  if (statsUp.topSpeed !== 44 || sum(statsUp) !== 200 || statsRec.topSpeed !== 40 || sum(statsRec) !== 200) failed = true;
  // AI 레이스도 한 번: 출발 → 레이스 화면 → Esc 기권 → 홈 → 섬
  await evaluate('__game.enterRacing()');
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 30000);
  for (const sel of ['[data-act="go-mode"]', '[data-act="mode:practice"]', '[data-act="next:car"]', '[data-act="next:settings"]', '[data-act="ai:3"]', '[data-act="laps:1"]', '[data-act="next:map"]', '[data-act="start"]']) await click(sel);
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'race'`, 90000, 200);
  await sleep(2000);
  const race = await evaluate(`({ racers: document.querySelector('.racing-root.in-center') && window.__game.racing?.session?.race?.racers.length, items: !!window.__game.racing?.session?.arcade || !!document.querySelector('.racing-item') })`);
  await key('Escape');
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 5000);
  await key('Escape');
  await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
  out({ step: 'ai-race', ...race });
  if (race.racers !== 4) failed = true;
  // 실버 아케이드(7단계): 아이템 상자 · 아이템 칸 · E 로 쓰기. AI 레이스(위)에는 아이템이 없어야 함
  if (race.items) failed = true;
  await sleep(800);
  await evaluate('__game.enterRacing()');
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 30000);
  for (const sel of ['[data-act="go-mode"]', '[data-act="mode:arcade"]', '[data-act="next:car"]', '[data-act="next:settings"]', '[data-act="ai:3"]', '[data-act="laps:1"]', '[data-act="quality:low"]', '[data-act="next:map"]', '[data-act="map:random"]', '[data-act="start"]']) await click(sel);
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'race'`, 90000, 200);
  await waitFor(`__game.racing?.session?.race?.state === 'racing'`, 15000, 200);
  await evaluate(`(() => { const a = __game.racing.session.arcade; const i = a.race.racers.findIndex((r) => r.isPlayer); a.items.cars[i].item = 'booster'; })()`);
  await sleep(300);
  const slotBefore = await evaluate(`document.querySelector('.racing-item')?.textContent ?? null`);
  await key('KeyE');
  await sleep(12000);
  const arcade = await evaluate(`(() => { const s = __game.racing.session, a = s.arcade; return { tier: s.tier.id, boxes: a.items.boxes.length, slotBefore: ${JSON.stringify('')} , ...a.stats }; })()`);
  arcade.slotBefore = slotBefore;
  await key('Escape');
  await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 5000);
  await key('Escape');
  await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
  out({ step: 'arcade', ...arcade, errors: errors.length });
  if (arcade.tier !== 'silver' || arcade.boxes !== 9 || arcade.slotBefore !== '🚀' || arcade.uses < 1) failed = true;
  // 랜덤 맵(3a): 시드 직접 입력 → 연습 출발 / 오늘의 서킷 → 연습 출발. 맵 이름 · 콘솔 에러 확인
  for (const [kind, expect] of [['random', '랜덤 서킷 #424242'], ['daily', '오늘의 서킷']]) {
    await sleep(800);
    await evaluate('__game.enterRacing()');
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 30000);
    for (const sel of ['[data-act="go-mode"]', '[data-act="mode:practice"]', '[data-act="next:car"]', '[data-act="next:settings"]', '[data-act="ai:0"]', '[data-act="quality:low"]', '[data-act="next:map"]', `[data-act="map:${kind}"]`]) await click(sel);
    if (kind === 'random') await evaluate(`(() => { const el = document.querySelector('.rc-seed'); el.value = '424242'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await click('[data-act="start"]');
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'race'`, 90000, 200);
    await sleep(1500);
    const name = await evaluate(`__game.racing?.session?.track?.name ?? null`);
    await key('Escape');
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'result'`, 5000);
    await key('Escape');
    await key('Escape');
    await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
    out({ step: `map-${kind}`, name, errors: errors.length });
    if (!String(name).startsWith(expect)) failed = true;
  }
  // 서울섬 지도 코스(7단계 · 내놓는 맵): 골드 → 용산 시가지 서킷 연습 출발. 맵 이름 · 맵 목록이 티어마다 바뀌는지
  {
    await sleep(800);
    await evaluate('__game.enterRacing()');
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'home'`, 30000);
    for (const sel of ['[data-act="go-mode"]', '[data-act="mode:practice"]', '[data-act="next:car"]', '[data-act="tier:gold"]', '[data-act="next:settings"]', '[data-act="ai:0"]', '[data-act="quality:low"]', '[data-act="next:map"]']) await click(sel);
    const list = await evaluate(`[...document.querySelectorAll('[data-act^="track:"]')].map((e) => e.dataset.act.slice(6))`);
    for (const sel of ['[data-act="track:seoul-isl-gt4-yongsan"]', '[data-act="start"]']) await click(sel);
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'race'`, 90000, 200);
    await sleep(1500);
    const name = await evaluate(`__game.racing?.session?.track?.name ?? null`);
    await key('Escape');
    await waitFor(`document.querySelector('.racing-center')?.dataset.screen === 'result'`, 5000);
    await key('Escape');
    await key('Escape');
    await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
    out({ step: 'map-seoul', list, name, errors: errors.length });
    if (name !== '용산 시가지 서킷' || list.length !== 8 || !list.every((id) => id.startsWith('seoul-isl-'))) failed = true;
  }
  // 메모리: 뒤쪽 절반 평균이 앞쪽 절반 평균보다 10MB 넘게 크면(계속 쌓임) 실패
  const half = Math.floor(rows.length / 2), avg = (a) => a.reduce((s, r) => s + r.heapMB, 0) / a.length;
  const growth = rows.length >= 4 ? +(avg(rows.slice(half)) - avg(rows.slice(0, half))).toFixed(1) : 0;
  const warm = rows[Math.min(2, rows.length - 1)]; // 처음 두 번은 섬 쪽 첫 생성(캐릭터 다시 만들기 등)이 섞임
  const geoGrowth = rows.at(-1).geometries - warm.geometries, texGrowth = rows.at(-1).textures - warm.textures;
  out({ summary: { baseHeapMB: base.heapMB, firstMB: rows[0].heapMB, lastMB: rows.at(-1).heapMB, halfGrowthMB: growth, geoGrowth, texGrowth, errors } });
  if (growth > 10 || geoGrowth > 0 || texGrowth > 0 || errors.length) failed = true;
} catch (e) {
  failed = true; out({ error: String(e?.stack || e), errors, screen: await screen().catch(() => null) });
} finally {
  try { chrome.kill(); } catch { /* 이미 꺼짐 */ }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 잡고 있음 */ }
  process.exit(failed ? 1 : 0);
}
