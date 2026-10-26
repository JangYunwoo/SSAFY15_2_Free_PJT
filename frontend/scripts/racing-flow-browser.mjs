// ============================================================
//  레이싱 센터 공통 흐름 브라우저 스모크 (혼자 · 멀티 같은 클래스 → 차 → 디자인 → 맵, flags.ts)
//  Chrome DevTools Protocol · 추가 의존성 없음. 브라우저 컨텍스트 2개 = 회원 2명.
//
//  준비: 백엔드(빈 DB) + 개발 서버  BACKEND_PORT=<포트> npx vite --port 5191
//  실행: node scripts/racing-flow-browser.mjs [--url http://localhost:5191/] [--headless] [--shots <폴더>]
//   1. 손님 · 공통 흐름 연습: 모드 → 클래스 → 차 → 디자인 → 맵 → 출발 → 레이스 fps → Esc (화면마다 스크린샷, 휴대폰 크기도)
//   2. 회원 A 공통 흐름 랭크전: 서버 티켓(assistProfile 포함) → 레이스 → Esc 기권 → RP 결과
//   3. A 멀티 친선방 만들기(골드 · 남산) · B 방 목록에서 참가 → 대기실 2명. 혼자 · 멀티 클래스 · 차 목록이 같은지
//   4. 플래그 끔(localStorage legacy): 예전 화면으로 연습 출발 · 예전 방 만들기
//   (QA_PG_CONTAINER=<빈 QA DB 컨테이너> 이면 B 에게 그린 디자인 하나를 넣고, A 화면의 B 차가 그 색인지 = 원격 외형)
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
const PORT = 9241;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-flow-chrome-'));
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
try {
  await connect();

  // 1. 손님 · 공통 흐름 연습 (데스크톱 + 휴대폰 크기 스크린샷)
  const g = await openPage('손님');
  await boot(g);
  await enterCenter(g);
  check((await dataset(g)).flow === 'unified', 'flag default unified');
  await g.shot('1-home.png');
  await g.click('[data-act="go-mode"]'); await g.on('mode');
  await g.click('[data-act="mode:practice"]');
  await g.click('[data-act="next:class"]'); await g.on('class');
  const soloClasses = await acts(g, 'tier:');
  await g.shot('2-class.png');
  await g.click('[data-act="tier:gold"]');
  await g.click('[data-act="next:car"]'); await g.on('car');
  // 3단계: 색 대신 모델 카드 (GT4 3가지)
  const soloCars = await acts(g, 'model:');
  await g.click(`[data-act="model:${soloCars[1]}"]`);
  await g.shot('3-car.png');
  await g.click('[data-act="next:design"]'); await g.on('design');
  await g.waitFor(`document.querySelector('.rc-preview-slot canvas')`, 15000);
  await sleep(2500); // 3D 미리보기 그리기
  await g.shot('4-design.png');
  check((await dataset(g)).appearance === 'class-default' && (await dataset(g)).performanceModel === 'gt4-standard', 'design: class default look, gt4 standard model', await dataset(g));
  await g.click('[data-act="next:map"]'); await g.on('map');
  const soloTracks = await acts(g, 'track:');
  await g.shot('5-map.png');
  for (const [w, h, tag] of [[390, 844, 'mobile'], [1280, 800, 'desktop']]) {
    await g.viewport(w, h, tag === 'mobile');
    if (tag === 'mobile') {
      const fit = await g.eval(`({ scrollW: document.documentElement.scrollWidth, w: innerWidth, start: (() => { const r = document.querySelector('.rc-start').getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; })() })`);
      check(fit.scrollW <= fit.w && fit.start, 'mobile: no horizontal scroll, start button inside', fit);
      await g.shot('5-map-mobile.png');
      await g.click('[data-act="back"]'); await g.on('design'); await sleep(1500); await g.shot('4-design-mobile.png');
      await g.click('[data-act="back"]'); await g.on('car'); await g.shot('3-car-mobile.png');
      await g.click('[data-act="back"]'); await g.on('class'); await g.shot('2-class-mobile.png');
      await g.click('[data-act="next:car"]'); await g.click('[data-act="next:design"]'); await g.click('[data-act="next:map"]'); await g.on('map');
    }
  }
  await g.click('[data-act="track:seoul-isl-gt4-yongsan"]');
  await g.click('[data-act="quality:low"]');
  await g.key('Enter'); // 맵 화면 Enter = 출발
  await g.on('race', 90000);
  await sleep(2000);
  const soloRace = await raceStats(g);
  out({ step: 'solo-practice', ...soloRace });
  await g.shot('6-race.png');
  check(soloRace.track && soloRace.fps > 0, 'solo practice race running', soloRace);
  await leaveCenter(g);

  // 1b. 공통 흐름 왕복 (디자인 화면 3D 미리보기 포함) — 섬 renderer · heap 이 계속 늘지 않는지
  const measure = () => g.eval(`(async () => { for (let i = 0; i < 3; i++) { gc(); await new Promise((r) => setTimeout(r, 100)); }
    const m = __game.renderer.info.memory; return { heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), geometries: m.geometries, textures: m.textures }; })()`);
  const loop = [];
  for (let i = 1; i <= ROUNDS; i++) {
    await enterCenter(g);
    for (const [sel, scr] of [['go-mode', 'mode'], ['mode:practice', 'mode'], ['next:class', 'class'], ['next:car', 'car'], ['next:design', 'design']]) { await g.click(`[data-act="${sel}"]`); await g.on(scr); }
    await g.waitFor(`document.querySelector('.rc-preview-slot canvas')`, 15000);
    await sleep(800);
    await g.click('[data-act="next:map"]'); await g.on('map');
    await g.click('[data-act="ai:0"]'); await g.click('[data-act="quality:low"]'); await g.click('[data-act="start"]');
    await g.on('race', 90000);
    await sleep(1200);
    if (i === 1) {
      // Esc 한 번 = 확인 창 (멈춤) · Enter = 계속 달리기 · Esc 두 번 = 나가기
      const one = `window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }))`;
      await g.eval(one);
      const asked = await g.eval(`({ dialog: !!document.querySelector('.rs-exit-confirm [role="alertdialog"]'), screen: document.querySelector('.racing-center')?.dataset.screen })`);
      check(asked.dialog && asked.screen === 'race', 'race Esc: first press asks before leaving (no forfeit by accident)', asked);
      await g.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true }))`);
      check(!(await g.eval(`!!document.querySelector('.rs-exit-confirm')`)) && (await g.screen()) === 'race', 'race Esc: Enter closes the dialog and keeps racing');
    }
    await g.key('Escape'); await g.on('result', 10000);
    await leaveCenter(g);
    await sleep(800);
    const row = { round: i, ...(await measure()) };
    loop.push(row); out(row);
  }
  const half = Math.floor(loop.length / 2), avg = (xs) => xs.reduce((s, r) => s + r.heapMB, 0) / xs.length;
  const warm = loop[Math.min(1, loop.length - 1)];
  const loopSum = { halfGrowthMB: +(avg(loop.slice(half)) - avg(loop.slice(0, half))).toFixed(1), geoGrowth: loop.at(-1).geometries - warm.geometries, texGrowth: loop.at(-1).textures - warm.textures };
  // 섬 쪽 ±1 은 주민 · 소품 스트리밍 잡음 (main 에서도 나옴) → 2 이상 · 10MB 이상만 실패
  check(loopSum.halfGrowthMB <= 10 && loopSum.geoGrowth <= 1 && loopSum.texGrowth <= 1, 'unified round trips: no steady growth', loopSum);
  await g.close(); // 다른 탭과 GPU 를 나눠 fps 가 흐려지지 않게

  // 2. 회원 A: 공통 흐름 랭크전 (서버 티켓 · 서버 맵) → Esc 기권 → RP 결과
  const a = await openPage('A');
  await boot(a, { member: true });
  await enterCenter(a);
  await a.waitFor(`document.querySelector('[data-act="mode:ranked"]') || (document.querySelector('[data-act="go-mode"]') && __game.racing.profile)`, 15000);
  await a.click('[data-act="go-mode"]'); await a.on('mode');
  await a.waitFor(`document.querySelector('[data-act="mode:ranked"]')`, 15000);
  await a.click('[data-act="mode:ranked"]');
  await a.click('[data-act="next:class"]'); await a.on('class');
  const rankedClasses = await acts(a, 'tier:');
  await a.click('[data-act="next:car"]'); await a.click('[data-act="next:design"]'); await a.click('[data-act="next:map"]'); await a.on('map');
  check((await a.eval(`document.querySelector('.rc-body').textContent.includes('서버가')`)), 'ranked map screen says server picks');
  await a.click('[data-act="quality:low"]');
  await a.click('[data-act="start"]');
  await a.on('race', 90000);
  await sleep(1500);
  const rankedRace = await raceStats(a);
  out({ step: 'ranked', rankedClasses, ...rankedRace, record: await a.eval(`__game.racing.record?.state`) });
  check(await a.eval(`__game.racing.record?.state === 'ready'`), 'ranked ticket accepted by server (class/car/assist combo)');
  await a.key('Escape');
  await a.on('result', 10000);
  await a.waitFor(`document.querySelector('.rc-body').textContent.includes('RP')`, 15000);
  await a.shot('7-ranked-result.png');
  check(true, 'ranked forfeit result with RP');
  await a.click('[data-act="home"]'); await a.on('home');

  // 3. A 친선방 만들기 (골드 · 남산) — 혼자와 같은 클래스 · 차 · 맵 화면
  await a.click('[data-act="go-multi"]'); await a.on('multi');
  await a.waitFor(`!document.querySelector('.rc-body .rc-loading')`, 15000);
  await a.shot('8-multi.png');
  await a.click('[data-act="mnew:FRIENDLY"]'); await a.on('class');
  const multiClasses = await acts(a, 'tier:');
  check(JSON.stringify(multiClasses) === JSON.stringify(soloClasses), 'same class list solo vs multi', { soloClasses, multiClasses });
  await a.click('[data-act="tier:gold"]');
  await a.click('[data-act="next:car"]'); await a.on('car');
  const multiCars = await acts(a, 'model:');
  check(JSON.stringify(multiCars) === JSON.stringify(soloCars), 'same model list solo vs multi', { n: multiCars.length });
  await a.click(`[data-act="model:${multiCars[2]}"]`);
  const pickedCar = await a.eval(`__game.racing.selection.carId`);
  await a.click('[data-act="next:design"]'); await a.on('design');
  check((await dataset(a)).playType === 'multiplayer', 'playType multiplayer in room flow');
  await a.click('[data-act="next:map"]'); await a.on('map');
  const multiTracks = await acts(a, 'track:');
  check(JSON.stringify(multiTracks) === JSON.stringify(soloTracks), 'same track list solo vs multi', { multiTracks });
  await a.click('[data-act="track:seoul-isl-gt4-yongsan"]');
  await a.click('[data-act="mcap:2"]');
  await a.shot('9-room-map.png');
  await a.click('[data-act="mcreate"]');
  await a.on('lobby', 15000);
  const roomA = await a.eval(`(() => { const r = __game.racing.room.room; return { id: r.id, tier: r.tier, mapId: r.mapId, me: r.players.find((p) => p.id === r.me) }; })()`);
  out({ step: 'room-created', ...roomA });
  check(roomA.tier === 'gold' && roomA.mapId === 'seoul-isl-gt4-yongsan' && roomA.me.carId === pickedCar, 'room created with picked class, model, map', { carId: roomA.me.carId, pickedCar });

  // B: 방 목록 → 참가 (방 클래스로 잠긴 차 → 디자인 → 맵 확인 → 참가)
  const b = await openPage('B');
  await boot(b, { member: true });
  // 원격 외형: B 의 그린 디자인 (QA DB 에 바로, 서버가 소유를 검사) → B 가 그 디자인으로 참가
  const QA_PG = process.env.QA_PG_CONTAINER;
  const B_COLOR = 0x22aa66;
  if (QA_PG) {
    const bId = await b.eval(`fetch('/api/v1/me', { credentials: 'include' }).then((r) => r.json()).then((j) => j.player?.id ?? j.id)`);
    const sql = `WITH op AS (INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (gen_random_uuid(), '${bId}', 'SEED', 'seed-' || gen_random_uuid(), repeat('0', 64), 'COMMITTED') RETURNING id)
      INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) SELECT gen_random_uuid(), '${bId}', '스모크 차', 1, '{}', '{}', 'open-common', op.id FROM op RETURNING id;`;
    const drawnId = execFileSync('docker', ['exec', QA_PG, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tA', '-c', sql]).toString().trim().split(/\s+/)[0];
    b.drawnId = drawnId;
    out({ step: 'b-design', drawnId });
  }
  await enterCenter(b);
  if (b.drawnId) await b.eval(`(() => { __game.racing.selection.drawn = { id: ${JSON.stringify(b.drawnId)}, name: '스모크 차', livery: { color: ${B_COLOR}, accent: 0xffffff, pattern: null }, shape: null }; })()`);
  await b.click('[data-act="go-multi"]'); await b.on('multi');
  await b.waitFor(`document.querySelector('[data-act="mtier:gold"]')`, 15000);
  await b.click('[data-act="mtier:gold"]');
  await b.waitFor(`document.querySelector('[data-act="mjoin:${roomA.id}"]')`, 15000);
  await b.click(`[data-act="mjoin:${roomA.id}"]`); await b.on('car');
  check((await acts(b, 'model:')).length === soloCars.length && !(await b.eval(`!!document.querySelector('[data-act="next:class"]')`)), 'join: class locked to room class');
  await b.click('[data-act="next:design"]'); await b.click('[data-act="next:map"]'); await b.on('map');
  await b.shot('10-join-map.png');
  await b.click('[data-act="mjoin-go"]');
  await b.on('lobby', 15000);
  await a.waitFor(`__game.racing.room.room.players.filter((p) => !p.ai).length === 2`, 15000);
  if (QA_PG) {
    const seen = await a.eval(`__game.racing.room.room.players.find((p) => p.id !== __game.racing.room.room.me)?.livery?.color ?? null`);
    check(seen === B_COLOR, 'remote player design colour reaches the other client (room view)', { seen });
  }
  await b.shot('11-lobby.png');
  check(true, 'B joined A room via list (lobby has 2 humans)');
  // 다 같이 출발: B 준비 → A 출발 → 둘 다 레이스 화면 (멀티 레이스 시작 · 원격 차)
  await b.click('[data-act="lready"]');
  await a.waitFor(`document.querySelector('[data-act="lstart"]') && !document.querySelector('[data-act="lstart"]').disabled`, 10000);
  await a.click('[data-act="lstart"]');
  await a.on('race', 90000); await b.on('race', 90000);
  await sleep(2500);
  const netA = await raceStats(a), netB = await raceStats(b);
  out({ step: 'net-race', a: netA, b: netB });
  check(netA.track === netB.track && netA.racers === netB.racers, 'net race: same track & grid on both');
  if (QA_PG) {
    // A 화면의 B 차 도장 색 = B 디자인 색
    const painted = await a.eval(`(() => { const s = __game.racing.session; const me = s.player; let hit = false;
      for (const v of s.vehicles) { if (v === me) continue; v.object3D.traverse((o) => { const m = o.material; for (const x of (Array.isArray(m) ? m : m ? [m] : [])) if (x.color && x.color.getHex() === ${B_COLOR}) hit = true; }); }
      return hit; })()`);
    check(painted, 'remote car painted in its owner design colour on the other client');
  }
  await b.shot('12-net-race.png');
  await leaveCenter(a); await leaveCenter(b);

  // 4. 플래그 끔: 예전 화면 (연습 · 방 만들기)
  await b.eval(`localStorage.setItem('seoulisland.racing.flow', 'legacy')`);
  await enterCenter(b);
  check((await dataset(b)).flow === 'legacy', 'flag off → legacy');
  await b.click('[data-act="go-mode"]'); await b.on('mode');
  await b.click('[data-act="mode:practice"]');
  await b.click('[data-act="next:car"]'); await b.on('car');
  check(await b.eval(`!!document.querySelector('[data-act="tier:gold"]')`), 'legacy car screen has tier chips');
  await b.click('[data-act="next:settings"]'); await b.on('settings');
  await b.click('[data-act="quality:low"]');
  await b.click('[data-act="next:map"]'); await b.on('map');
  await b.click('[data-act="start"]');
  await b.on('race', 90000);
  await sleep(1500);
  out({ step: 'legacy-practice', ...(await raceStats(b)) });
  await b.key('Escape'); // 예전 흐름: AI 레이스 기권 → 홈
  await b.on('home', 10000);
  await b.click('[data-act="go-multi"]'); await b.on('multi');
  await b.waitFor(`document.querySelector('[data-act="mkind:FRIENDLY"]')`, 15000);
  await b.click('[data-act="mcap:2"]');
  await b.click('[data-act="mcreate"]');
  await b.on('lobby', 15000);
  check(true, 'legacy room create still works');
  await leaveCenter(b);

  const errors = [...pages.values()].flatMap((p) => p.errors.map((e) => `${p.name}: ${e}`));
  out({ summary: { errors } });
  if (errors.length) failed = true;
} catch (e) {
  failed = true;
  out({ error: String(e?.stack || e), errors: [...pages.values()].flatMap((p) => p.errors.map((x) => `${p.name}: ${x}`)) });
} finally {
  try { chrome.kill(); } catch { /* 이미 꺼짐 */ }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 잡고 있음 */ }
  process.exit(failed ? 1 : 0);
}
