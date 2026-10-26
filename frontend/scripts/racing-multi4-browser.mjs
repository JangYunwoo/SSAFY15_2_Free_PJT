// ============================================================
//  레이싱 멀티 4명 완주 (레이싱 경험 7단계 출시 점검) — Chrome DevTools Protocol · 브라우저 컨텍스트 4개 = 회원 4명
//
//  준비: 백엔드 + 개발 서버  BACKEND_PORT=<포트> npx vite --port 5191
//  실행: node scripts/racing-multi4-browser.mjs [--url http://localhost:5191/] [--headless]
//   A 가 친선방(카트 · 섬 카트 코스 · 4명 · 1랩)을 만들고 B · C · D 가 방 목록에서 참가 · 준비 → 출발 → 네 명 모두 결승
//   (이 테스트에서만 각자 차를 레이싱 라인 AI 가 운전) → 네 화면의 서버 결과 · 맵 · 차 수가 같은지, 순위대로 경험치(11 - 순위), 맵 랭킹에 넷 다.
//  줄마다 JSON. 콘솔 에러 · 실패가 있으면 종료 코드 1.
// ============================================================
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5191/');
const HEADLESS = args.includes('--headless');
const SHOTS = opt('shots', null);
const ROUNDS = Number(opt('rounds', 5));
const PORT = 9257;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-multi4-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1280,800', '--force-device-scale-factor=1', '--js-flags=--expose-gc', '--enable-precise-memory-info',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });

let ws, seq = 0;
const pending = new Map();
const pages = new Map(); // sessionId → page
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
      ws = new WebSocket(v.webSocketDebuggerUrl);
      await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
      break;
    } catch { /* 아직 안 떴음 */ }
    await sleep(200);
  }
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); return; }
    const p = d.sessionId && pages.get(d.sessionId);
    if (!p) return;
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') p.errors.push(d.params.args?.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Runtime.exceptionThrown') p.errors.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
  };
}
const raw = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

/** 브라우저 컨텍스트 하나 = 쿠키 따로 (회원 한 명). */
const press = (code) => `window.dispatchEvent(new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, key: ${JSON.stringify(code)}, bubbles: true }))`;
async function openPage(name) {
  const { browserContextId } = await raw('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await raw('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await raw('Target.attachToTarget', { targetId, flatten: true });
  const p = {
    name, errors: [],
    send: (method, params) => raw(method, params, sessionId),
    async eval(expr) {
      const r = await raw('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      return r.result.value;
    },
    async waitFor(expr, timeout = 30000, every = 100) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) { if (await p.eval(`(()=>{try{return !!(${expr})}catch{return false}})()`)) return true; await sleep(every); }
      throw new Error(`${name} timeout: ${expr} (screen ${await p.screen().catch(() => '?')})`);
    },
    click: (sel) => p.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no ' + ${JSON.stringify(sel)} + ' on ' + document.querySelector('.racing-center')?.dataset.screen); if (el.disabled) throw new Error('disabled ' + ${JSON.stringify(sel)}); el.click(); return true; })()`),
    // 레이스 중 Esc 는 확인 창이 먼저 → 창이 뜨면 한 번 더 (= 나가기)
    key: (code) => p.eval(`${press(code)}; if (${JSON.stringify(code)} === 'Escape' && document.querySelector('.rs-exit-confirm')) ${press(code)};`),
    screen: () => p.eval(`document.querySelector('.racing-center')?.dataset.screen ?? null`),
    async on(screen, timeout = 10000) { await p.waitFor(`document.querySelector('.racing-center')?.dataset.screen === ${JSON.stringify(screen)}`, timeout); },
    async shot(file) {
      if (!SHOTS) return;
      await sleep(400);
      const { data } = await raw('Page.captureScreenshot', { format: 'png' }, sessionId);
      writeFileSync(join(SHOTS, file), Buffer.from(data, 'base64'));
    },
    async viewport(width, height, mobile = false) {
      await raw('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }, sessionId);
    },
  };
  p.close = async () => { pages.delete(sessionId); await raw('Target.closeTarget', { targetId }); };
  pages.set(sessionId, p);
  await p.send('Page.enable');
  await p.send('Runtime.enable');
  await p.viewport(1280, 800);
  return p;
}

/** 섬 입장 (회원이면 가입 · 로그인 뒤 save.member). */
async function boot(p, { member = false, flow = 'unified' } = {}) {
  await p.send('Page.navigate', { url: URL_ });
  await p.waitFor('window.__game && window.__game.api', 120000, 250);
  await p.eval(`localStorage.setItem('seoulisland.racing.flow', ${JSON.stringify(flow)})`);
  if (member) {
    const nick = await p.eval(`(async () => {
      const uid = 'f' + Math.random().toString(36).slice(2, 9);
      const { authApi } = await import('/src/api/authApi.js'); // 앱과 같은 CSRF · 세션 처리
      await authApi.signup({ loginId: 'k' + uid, password: 'testpassword1', nickname: uid });
      await authApi.login({ loginId: 'k' + uid, password: 'testpassword1' });
      __game.save.member = true; __game.save.authenticated = true;
      return uid;
    })()`);
    p.nick = nick;
  }
  await p.eval(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld(${JSON.stringify(p.name)}, defaultLook()); })()`);
  await p.waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1000);
}

async function enterCenter(p) {
  await p.eval('__game.enterRacing()');
  await p.on('home', 30000);
}
async function leaveCenter(p) {
  for (let i = 0; i < 6 && (await p.eval(`!!document.querySelector('.racing-root')`)); i++) { await p.key('Escape'); await sleep(400); }
  await p.waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 10000);
}
/** 레이스 화면 fps (3초 rAF) · 메모리. */
const raceStats = (p) => p.eval(`(async () => {
  let n = 0; const t0 = performance.now(); await new Promise((r) => { const f = () => { n++; performance.now() - t0 < 3000 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); });
  const s = __game.racing?.session;
  return { fps: +(n / ((performance.now() - t0) / 1000)).toFixed(1), heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1),
    car: s?.car?.id ?? s?.player?.def?.id ?? null, track: s?.track?.name ?? null, racers: s?.race?.racers?.length ?? null };
})()`);
const dataset = (p) => p.eval(`({ ...document.querySelector('.racing-center')?.dataset })`);
const acts = (p, prefix) => p.eval(`[...document.querySelectorAll('[data-act^="${prefix}"]')].map((e) => e.dataset.act.slice(${prefix.length}))`);

let failed = false;
const check = (ok, what, extra = {}) => { out({ check: what, ok: !!ok, ...extra }); if (!ok) failed = true; };
/** 이 테스트에서만: 내 차를 레이싱 라인 AI 가 운전 (사람 대신 끝까지 달리게, 게임 코드는 그대로). */
const autopilot = (p, seed) => p.eval(`(async () => { const s = __game.racing.session; const { AIDriver } = await import('/src/racing/race/AIDriver.ts');
  const ai = new AIDriver(s.player, s.racingLine, s.track, { pace: 0.9, lane: 0, aggression: 0.3, seed: ${seed} });
  const poll = s.input.poll.bind(s.input); s.input.poll = () => { const r = poll(); return { input: ai.update(1 / 60, s.vehicles), actions: r.actions }; }; return true; })()`);
try {
  await connect();
  const P = [];
  for (const name of ['A', 'B', 'C', 'D']) { const p = await openPage(name); await boot(p, { member: true }); P.push(p); }
  const [a, ...rest] = P;
  // A: 친선방 만들기 (카트 · 섬 카트 코스 · 4명 · 1랩)
  await enterCenter(a);
  await a.click('[data-act="go-multi"]'); await a.on('multi');
  await a.waitFor(`document.querySelector('[data-act="mnew:FRIENDLY"]')`, 15000);
  await a.click('[data-act="mnew:FRIENDLY"]'); await a.on('class');
  await a.click('[data-act="tier:silver"]');
  await a.click('[data-act="next:car"]'); await a.on('car');
  await a.click('[data-act="next:design"]'); await a.on('design');
  await a.click('[data-act="next:map"]'); await a.on('map');
  const track = await a.eval(`document.querySelector('[data-act^="track:seoul-isl-kart"]').dataset.act.slice(6)`);
  await a.click(`[data-act="track:${track}"]`);
  await a.click('[data-act="mcap:4"]'); await a.click('[data-act="mlaps:1"]');
  await a.click('[data-act="mcreate"]'); await a.on('lobby', 15000);
  const roomId = await a.eval(`__game.racing.room.room.id`);
  // B · C · D: 방 목록 → 참가 → 준비
  for (const p of rest) {
    await enterCenter(p);
    await p.click('[data-act="go-multi"]'); await p.on('multi');
    await p.waitFor(`document.querySelector('[data-act="mtier:silver"]')`, 15000);
    await p.click('[data-act="mtier:silver"]');
    await p.waitFor(`document.querySelector('[data-act="mjoin:${roomId}"]')`, 15000);
    await p.click(`[data-act="mjoin:${roomId}"]`); await p.on('car');
    await p.click('[data-act="next:design"]'); await p.click('[data-act="next:map"]'); await p.on('map');
    await p.click('[data-act="mjoin-go"]'); await p.on('lobby', 15000);
    await p.click('[data-act="lready"]');
  }
  await a.waitFor(`__game.racing.room.room.players.filter((p) => !p.ai).length === 4 && document.querySelector('[data-act="lstart"]') && !document.querySelector('[data-act="lstart"]').disabled`, 20000)
    .catch(async (e) => { for (const p of P) out({ who: p.name, room: await p.eval(`(() => { const r = __game.racing?.room?.room; return r && { id: r.id, cap: r.capacity ?? r.cap, players: r.players.map((x) => [x.nickname, x.ai, x.ready]) , screen: document.querySelector('.racing-center')?.dataset.screen, start: document.querySelector('[data-act="lstart"]')?.disabled }; })()`) }); throw e; });
  check(true, '4 members in one room, all ready');
  await a.click('[data-act="lstart"]');
  for (const p of P) await p.on('race', 120000);
  for (const [i, p] of P.entries()) await autopilot(p, i + 3);
  // 멈춘 차 없음: 3명은 가려진 탭(같은 창의 뒤 탭)이라 rAF 가 멈춰도 워커 박자로 달리고 보냄 → 모든 화면에서 모든 차가 움직임
  await P[0].waitFor(`__game.racing.session?.race?.state === 'racing'`, 30000, 200);
  await sleep(4000);
  const where = (p) => p.eval(`__game.racing.session.vehicles.map((v) => [v.position.x, v.position.z])`);
  const before = await Promise.all(P.map(where));
  await sleep(2500);
  const after = await Promise.all(P.map(where));
  const moved = before.map((b, i) => b.map((xz, k) => +Math.hypot(after[i][k][0] - xz[0], after[i][k][1] - xz[1]).toFixed(1)));
  const hidden = await Promise.all(P.map((p) => p.eval('document.hidden')));
  out({ step: 'moving', hidden, moved });
  check(moved.every((row) => row.length === 4 && row.every((m) => m > 5)), 'every car moves on every screen (incl. hidden tabs) — no frozen cars', { moved });
  // 모두 결승까지 (카트 섬 코스 1랩 ≈ 30초 + 출발 신호)
  for (const p of P) await p.waitFor(`__game.racing.room?.room?.results?.length === 4`, 180000, 500);
  const views = [];
  for (const p of P) views.push(await p.eval(`(() => { const r = __game.racing.room.room; return { results: r.results.map((x) => [x.nickname, x.rank, x.finishTime === null ? null : +x.finishTime.toFixed(2)]).sort((x, y) => x[1] - y[1]), racers: __game.racing.session?.race?.racers?.length ?? null, mapId: r.mapId }; })()`));
  out({ step: 'results', views: views.map((v) => v.results) });
  check(views.every((v) => JSON.stringify(v.results) === JSON.stringify(views[0].results)), 'all 4 clients see the same server results (rank · time)');
  check(views[0].results.every((x) => x[2] !== null), 'all 4 finished');
  check(views.every((v) => v.racers === 4 && v.mapId === track), 'same map and 4 cars on every client');
  // 경험치: 서버 순위 1위 10점 · 한 순위마다 1점씩
  for (const [i, p] of P.entries()) {
    const nick = p.nick;
    const rank = views[0].results.find((x) => x[0] === nick)?.[1];
    const xp = await p.eval(`import('/src/api/racingLeagueApi.js').then((m) => m.racingLeagueApi.profile()).then((x) => x.xp?.xp ?? null)`);
    check(xp === 11 - rank, `${'ABCD'[i]}: rank ${rank} → XP ${11 - rank}`, { xp });
  }
  // 랭킹: 그 맵 보드에 4명 모두 (친선방 기록도 맵 기록)
  const board = await a.eval(`import('/src/api/racingLeagueApi.js').then((m) => m.racingLeagueApi.mapRankings('silver', ${JSON.stringify(track)}, 'all')).then((x) => x.items.map((r) => r.nickname))`);
  check(P.every((p) => board.includes(p.nick)), 'map ranking lists all 4 racers', { board });
  for (const p of P) await p.shot?.(`multi-${p.name}.png`);
  const errorsAll = [...pages.values()].flatMap((p) => p.errors.map((e) => `${p.name}: ${e}`));
  out({ summary: { errors: errorsAll } });
  if (errorsAll.length) failed = true;
} catch (e) {
  failed = true;
  out({ error: String(e?.stack || e), errors: [...pages.values()].flatMap((p) => p.errors.map((x) => `${p.name}: ${x}`)) });
} finally {
  try { chrome.kill(); } catch { /* 이미 꺼짐 */ }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 잡고 있음 */ }
  process.exit(failed ? 1 : 0);
}
