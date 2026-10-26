// ============================================================
//  레이싱 화면 순위 = 서버 순위 (AI 가 서버 AI 기록대로 들어오는지) 브라우저 점검 — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 개발 서버  npx vite --port 5191 (백엔드 프록시)
//  실행: node scripts/racing-rank-match-browser.mjs [--url http://localhost:5191/] [--headless]
//   회원으로 AI 레이스(카트 2랩 AI 5 · GT4 1랩 AI 9 · F1 1랩 AI 5): 출발 티켓의 서버 AI 기록이 AI 마다 붙고,
//   AI 가 그 시각 ±2초 안에 결승선을 지나며, 화면 순위(내 앞에 들어온 AI + 1) = 결과 화면 = 서버 순위
//  줄마다 JSON. 실패가 있으면 종료 코드 1.
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5191/');
const HEADLESS = args.includes('--headless');
const SHOTS = opt('shots', null);
const ROUNDS = Number(opt('rounds', 4));
const QUALITY = opt('quality', 'mid');
const PORT = 9265;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-rankmatch-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1280,800', '--force-device-scale-factor=1', '--js-flags=--expose-gc', '--enable-precise-memory-info',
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
const on = (screen, t = 10000) => waitFor(`document.querySelector('.racing-center')?.dataset.screen === ${JSON.stringify(screen)}`, t);
const shot = async (file) => { if (!SHOTS) return; await sleep(500); const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(SHOTS, file), Buffer.from(data, 'base64')); };
const viewport = (w, h, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
const paddock = () => evaluate(`(() => { const p = __game.racing?.paddockInfo?.(); const el = document.querySelector('.rc-paddock');
  return p && { cls: p.cls, cars: p.cars, crew: p.crew, ready: p.ready, hidden: el?.hidden ?? null, lane: p.layout?.lane, crewSpots: p.layout?.crew?.map((c) => [+c.x.toFixed(2), +c.z.toFixed(2)]) }; })()`);
/** 패독 렌더러 정보 (PaddockScene 의 WebGLRenderer). */
const paddockMemory = () => evaluate(`(async () => { for (let i = 0; i < 3; i++) { gc(); await new Promise((r) => setTimeout(r, 100)); }
  const r = __game.racing?.paddock?.renderer; const m = r?.info.memory; return { heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), geometries: m?.geometries ?? null, textures: m?.textures ?? null }; })()`);
const fps = (ms = 3000) => evaluate(`(async () => { let n = 0; const t0 = performance.now(); await new Promise((r) => { const f = () => { n++; performance.now() - t0 < ${ms} ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); }); return +(n / ((performance.now() - t0) / 1000)).toFixed(1); })()`);

let failed = false;
const check = (ok, what, extra = {}) => { out({ check: what, ok: !!ok, ...extra }); if (!ok) failed = true; };
const uid = 'r' + Math.random().toString(36).slice(2, 9);
const login = () => evaluate(`(async () => { const { authApi } = await import('/src/api/authApi.js');
  try { await authApi.signup({ loginId: 'k${uid}', password: 'testpassword1', nickname: '${uid}' }); } catch { /* 이미 있음 */ }
  await authApi.login({ loginId: 'k${uid}', password: 'testpassword1' }); __game.save.member = true; __game.save.authenticated = true; return true; })()`);
/** 이 테스트에서만: 내 차를 레이싱 라인 AI 가 운전 (게임 코드는 그대로). */
const autopilot = (pace) => evaluate(`(async () => { const s = __game.racing.session; const { AIDriver } = await import('/src/racing/race/AIDriver.ts');
  const ai = new AIDriver(s.player, s.racingLine, s.track, { pace: ${pace}, lane: 0, aggression: 0.3, seed: 11 });
  const poll = s.input.poll.bind(s.input); s.input.poll = () => { const r = poll(); return { input: ai.update(1 / 60, s.vehicles), actions: r.actions }; }; return true; })()`);
// [클래스, 랩, 내 페이스(autopilot), AI 수]: 내 페이스를 바꿔 중간 순위가 나오게
const RACES = [['silver', 2, 0.9, 5], ['gold', 1, 0.86, 9], ['diamond', 1, 0.97, 5]];
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified')`);
  await login();
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('순위', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  for (const [tier, laps, pace, aiN] of RACES) {
    await click('[data-act="go-mode"]'); await on('mode');
    await click('[data-act="mode:practice"]');
    await click('[data-act="next:class"]'); await on('class');
    await click(`[data-act="tier:${tier}"]`);
    await click('[data-act="next:car"]'); await on('car');
    await click('[data-act="next:design"]'); await on('design');
    await click('[data-act="next:map"]'); await on('map');
    const track = await evaluate(`document.querySelector('[data-act^="track:"]').dataset.act.slice(6)`);
    await click(`[data-act="track:${track}"]`);
    await click(`[data-act="ai:${aiN}"]`); await click(`[data-act="laps:${laps}"]`); await click('[data-act="quality:low"]');
    await click('[data-act="start"]');
    await on('race', 120000);
    const sched = await evaluate(`__game.racing.session.scheduleInfo()`);
    check(sched.length === aiN, `${tier}: every AI car got a server finish time`, { n: sched.length });
    await autopilot(pace);
    // 내 차 결승 → 서버 결과 · 모든 AI 결승
    await waitFor(`__game.racing.session.race.state === 'finished'`, 600000, 500);
    await waitFor(`__game.racing.record?.state === 'saved' || __game.racing.record?.state === 'error'`, 30000, 300);
    await waitFor(`__game.racing.session.scheduleInfo().every((x) => x.finish !== null)`, 240000, 500).catch(() => {});
    const res = await evaluate(`(() => { const s = __game.racing.session; const me = s.race.racers.find((r) => r.isPlayer);
      const pos = s.race.standings ? s.race.standings().indexOf(me) + 1 : null;
      return { mine: +me.finishTime.toFixed(3), clientPos: __game.racing.result?.position ?? pos, server: __game.racing.record?.response?.finishRank ?? null, state: __game.racing.record?.state, msg: __game.racing.record?.message ?? null,
        ai: s.scheduleInfo().map((x) => ({ name: x.name, target: +x.target.toFixed(2), finish: x.finish === null ? null : +x.finish.toFixed(2) })),
        head: document.querySelector('.rc-place')?.textContent }; })()`);
    const errs = res.ai.filter((x) => x.finish !== null).map((x) => Math.abs(x.finish - x.target));
    out({ step: tier, track, ...res, maxErr: Math.max(...errs).toFixed(2) });
    check(res.state === 'saved', `${tier}: record saved`, { msg: res.msg });
    check(res.ai.every((x) => x.finish !== null) && Math.max(...errs) < 2, `${tier}: every AI crosses the line within 2 s of its server time`, { maxErr: Math.max(...errs) });
    // 결과 화면 순위 = 서버 순위 (공식 시각) · 실제로 결승선을 지난 순서(내 앞에 들어온 AI 수 + 1)도 같음
    const seenAhead = res.ai.filter((x) => x.finish !== null && x.finish < res.mine).length + 1;
    check(res.clientPos === res.server && res.head?.startsWith(`${res.server}위`), `${tier}: result screen place = server place`, { client: res.clientPos, server: res.server, head: res.head });
    check(seenAhead === res.server, `${tier}: cars that crossed the line before me = server place - 1`, { seen: seenAhead, server: res.server });
    await click('[data-act="home"]').catch(() => key('Escape'));
    await on('home', 20000);
  }
  out({ summary: { errors } });
  if (errors.length) failed = true;
} catch (e) {
  failed = true; out({ error: String(e?.stack || e), errors });
} finally {
  try { chrome.kill(); } catch { /* 이미 꺼짐 */ }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 잡고 있음 */ }
  process.exit(failed ? 1 : 0);
}
