// ============================================================
//  카트 레이스 브라우저 E2E · 성능 측정 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: 백엔드(예: 18080) + 개발 서버  BACKEND_PORT=18080 npx vite (5173 · 백엔드 CORS 허용 origin)
//  실행: node scripts/kart-browser.mjs [e2e|tracks|perf|memory|all] [--url http://localhost:5179/] [--headless] [--repeat 20]
//   items  multi 와 같은 가짜 방을 아이템전으로: 아이템 받음 · Q 사용 · 맞으면 감속·회전
//   multi  백엔드 없이 · 페이지 안 가짜 방: 대기실 → 준비·출발 → 카운트다운 잠금 → 위치 보고·보간·snap → 서버 결과
//   ghost  손님 · 백엔드 없이: 타임어택 완주 → 그 판 고스트로 다시 달림 · 다른 버전 고스트는 숨김
//   circuit 손님 · 백엔드 없이: 출발 전 ✏️ 서킷 그리기 → 꼬인 선은 거절 · 타원은 서킷 완성 → 그 서킷으로 3바퀴 완주 → 저장 없음 (--shots <dir> 면 화면 저장)
//   circuit-hand 손님 · 카메라 없이: 공용 HandInput 에 가짜 손 랜드마크를 흘려 ✋ 손으로 그리기 → 검지로 한 바퀴 → 자동 마무리 → 서킷 완성
//   dev    손님 · 백엔드 없이: ?kart=speed:TIME_ATTACK&skipcd 로 바로 경기 → F2 패널 · ] gate 순간이동 · L 마지막 바퀴 → 완주해도 기록 없음(debug)
//   tracks 손님 · 백엔드 없이: 트랙 3 × 모드 3 (그랑프리·타임어택 완주 → 결과 · 연습 1바퀴 뒤 나가기 → 저장 없음)
//   e2e    1) 회원: 진입 → 출발 전 대기(자동 출발) → countdown 3.0초 → 3바퀴 완주 → 상세 기록 저장 → 결과 표시
//          2) GLB 실패 → 기본 카트로 시작 → 완주
//          3) 같은 기록 재전송 → 기록 1개 · 보상 원장 1개 · 같은 응답
//   perf   warm-up 1 + 측정 3: 진입→첫 조작 가능 프레임 · RAF frame time (평균 FPS · 1000/p99)
//   memory warm-up 2 + baseline 5 → repeat 경기 → terminal 5 (JS heap median · renderer.info geometry/texture)
//   looks  14단계: 꾸민 외형(보조색 · 스티커 · 등급 휠) 카트를 들어갔다 나오기 repeat 번 → geometry · texture · heap 그대로
//  자동 운전은 개발 빌드 전용 mini.autopilot (kart.js) 에 kartAI.scriptedPlayer 를 넣어서 함
//  결과는 JSON 한 줄씩 stdout 에. docs/performance/kart-benchmark-profile.md 에 옮겨 적음
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const mode = args.find((a) => !a.startsWith('--')) || 'e2e';
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const HEADLESS = args.includes('--headless');
const REPEAT = Number(opt('repeat', 20));
const SHOTS = opt('shots', null);
const PORT = 9233;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));

// ---------- Chrome + CDP ----------
const profile = mkdtempSync(join(tmpdir(), 'kart-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1920,1080', '--force-device-scale-factor=1', '--js-flags=--expose-gc', '--enable-precise-memory-info',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* 아직 안 떴음 */ }
    await sleep(200);
  }
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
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
async function open(url) { await send('Page.enable'); await send('Page.navigate', { url }); await waitFor('window.__game && window.__game.api', 60000, 250); }

// ---------- 페이지 안 도우미 ----------
const member = () => evaluate(`(async () => {
  const id = 'kb' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  const post = (p, b) => fetch('/api/v1' + p, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const s = await post('/auth/signup', { loginId: id, password: 'smoke-pass-1234', nickname: '카트' + id.slice(2, 6) });
  const l = await post('/auth/login', { loginId: id, password: 'smoke-pass-1234' });
  return { id, signup: s.status, login: l.status };
})()`);
// 카트 미니게임으로 들어가서 (외형 바꿔치기 선택) 키보드로 시작 · 자동 운전 연결
const enterKart = (appearance = undefined) => evaluate(`(async () => {
  const { scriptedPlayer } = await import('/src/game/minigames/kartAI.js');
  const { rng } = await import('/src/game/rng.js');
  const t0 = performance.now();
  __game.enter('kart');
  const m = __game.mini;
  ${appearance === undefined ? '' : `m.bodyPrep = null; m.ctx.kart.appearance = () => (${JSON.stringify(appearance)});`}
  m.autopilot = scriptedPlayer(rng(7));
  // 출발 전 대기(lobby)가 되면 바로 출발 (retry · 옵션 변경 뒤에도). window.__kartHold = true 면 lobby 에 머묾
  window.__kartAutoGo ||= setInterval(() => { const g = __game.mini; if (!window.__kartHold && g?.meta?.id === 'kart' && g.state === 'lobby') g.go(); }, 30);
  const btn = document.querySelector('.game-intro [data-on="0"]');
  btn ? btn.click() : m.start();
  return { t0 };
})()`);
const raceDone = () => waitFor('__game.mini.state === "done"', 120000, 250);
const lastResult = () => evaluate(`(() => { const m = __game.mini; return {
  marks: m.perf.marks, frames: m.perf.frames.length, record: m.kartRecord && { state: m.kartRecord.state, raceId: m.kartRecord.raceId, key: m.kartRecord.key, body: m.kartRecord.body, response: m.kartRecord.response, error: m.kartRecord.error },
  body: { source: m.bodyResult.source, reason: m.bodyResult.reason }, summary: m.kartRecord?.summary, resultShown: !!document.querySelector('#resultScreen'), saveText: document.querySelector('#kartSave')?.dataset.state || null } })()`);

async function e2e() {
  await open(URL_);
  const who = await member(); out({ step: 'member', ...who });
  await open(URL_); // 새 세션 쿠키로 회원 상태 읽기
  await waitFor('__game.save.member && __game.save.authenticated', 20000);
  // 1) 진입 → countdown → 완주 → 상세 저장 → 결과
  await enterKart();
  await waitFor('__game.mini.state === "countdown"', 10000, 20);
  const cdStart = await evaluate('performance.now()');
  await waitFor('__game.mini.state === "play"', 15000, 10);
  const cdEnd = await evaluate('performance.now()');
  await raceDone();
  await waitFor('document.querySelector("#kartSave")?.dataset.state === "saved"', 20000);
  const r1 = await lastResult();
  const ok1 = r1.record.state === 'saved' && r1.summary.checkpointCount === 24 && !r1.summary.dnf && r1.resultShown && r1.record.response.replay === false;
  out({ scenario: 1, pass: ok1, countdownSeconds: +((cdEnd - cdStart) / 1000).toFixed(3), finishTime: r1.summary.finishTime, rank: r1.summary.finishRank, reward: r1.record.response?.reward, body: r1.body });
  // 3) 같은 기록 재전송 → 같은 응답 · 원장 1줄
  const replay = await evaluate(`(async () => { const { kartRaceApi } = await import('/src/api/kartRaceApi.js'); const rec = __game.mini.kartRecord;
    const a = await kartRaceApi.submit(rec.body, rec.key), b = await kartRaceApi.submit(rec.body, rec.key);
    const tx = await (await fetch('/api/v1/me/coin-transactions?size=50', { credentials: 'include' })).json();
    const wallet = await (await fetch('/api/v1/me/wallet', { credentials: 'include' })).json();
    return { same: JSON.stringify({ ...a, replay: false }) === JSON.stringify(rec.response) && a.replay && b.replay, ledger: tx.items.filter((t) => t.reasonType === 'GAME_REWARD').length, balance: wallet.coinBalance, total: rec.response.reward.totalCoins }; })()`);
  out({ scenario: 3, pass: replay.same && replay.ledger === 1 && replay.balance === replay.total, ...replay });
  // 2) GLB 실패 → 기본 카트 → 완주
  await evaluate('__game.api.retry()');
  await sleep(300);
  await evaluate(`(() => { const m = __game.mini; m.bodyPrep = null; m.ctx.kart.appearance = () => ({ vehicleId: 'missing', modelUrl: '/no-such-model.glb', bodyColor: '#3366ff' }); m.leave(); m.chosen = true; m.start(); })()`);
  await raceDone();
  const r2 = await lastResult();
  out({ scenario: 2, pass: r2.body.source === 'fallback' && r2.body.reason !== 'not-prepared' && !r2.summary.dnf && r2.summary.checkpointCount === 24, body: r2.body, finishTime: r2.summary.finishTime });
  return [ok1, replay.same, r2.body.source === 'fallback'];
}

// ---------- 내가 그린 서킷 (손님 · 백엔드 없이) ----------
//  캔버스에 pointer 이벤트로 선을 그림 → 판정 문구 · 버튼 상태 확인 → 달리기 → 자동 운전 3바퀴 → 기록 state 'custom'
const shot = async (name) => {
  if (!SHOTS) return;
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
};
const drawOnCanvas = (points) => evaluate(`(() => {
  const c = document.querySelector('.kart-draw-canvas'), r = c.getBoundingClientRect(), pts = ${JSON.stringify(points)};
  const ev = (type, [x, y]) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: r.left + x * r.width, clientY: r.top + y * r.height }));
  ev('pointerdown', pts[0]); for (const p of pts.slice(1)) ev('pointermove', p); ev('pointerup', pts[pts.length - 1]);
  return { status: document.querySelector('.kart-draw-status').textContent, cls: document.querySelector('.kart-draw-status').className, useDisabled: document.querySelector('.kart-draw .btn.green').disabled, chips: [...document.querySelectorAll('.kart-draw-card span')].map((s) => s.textContent) };
})()`);
async function circuit() {
  await open(URL_);
  await evaluate(`(async () => { const { prefs } = await import('/src/game/prefs.js'); prefs.set('kart.mode', 'GRAND_PRIX'); (await import('/src/game/creations.js')).creations.clearGuest(); })()`);
  await evaluate('window.__kartHold = true');
  await enterKart();
  await waitFor('__game.mini.state === "lobby" && document.querySelector("#kartDrawBtn")', 15000, 20);
  await evaluate('document.querySelector("#kartDrawBtn").click()');
  await waitFor('__game.mini.state === "draw" && document.querySelector(".kart-draw-canvas")', 5000, 20);
  await sleep(1500);
  const paused = await evaluate('__game.mini.state'); // 그리는 동안 출발하지 않음
  // 8자: 꼬임 → 거절
  const eight = Array.from({ length: 160 }, (_, i) => { const a = (i / 160) * Math.PI * 2; return [0.5 + 0.38 * Math.sin(a), 0.5 + 0.3 * Math.sin(2 * a)]; });
  const bad = await drawOnCanvas(eight);
  await shot('circuit-crossed');
  // 물결 타원: 서킷 완성
  const loop = Array.from({ length: 220 }, (_, i) => { const a = (i / 200) * Math.PI * 2, r = 1 + 0.18 * Math.sin(4 * a); return [0.5 + 0.38 * r * Math.cos(a), 0.5 + 0.3 * r * Math.sin(a)]; });
  const good = await drawOnCanvas(loop);
  await shot('circuit-built');
  await evaluate('document.querySelector(".kart-draw .btn.green").click()');
  await waitFor('__game.mini.state === "lobby"', 5000, 20);
  await evaluate('window.__kartHold = false');
  await waitFor('__game.mini.state === "play"', 15000, 20);
  const ui = await evaluate(`(async () => ({ track: __game.mini.race.track.id, karts: __game.mini.race.karts.length, btn: document.querySelector('#kartTrackBtn')?.textContent, saved: (await (await import('/src/game/creations.js')).creations.list(null, 'kart-circuit')).length > 0 }))()`);
  await sleep(4000);
  await shot('circuit-racing');
  await raceDone();
  await sleep(1200);
  const res = await lastResult();
  await shot('circuit-result');
  const pass = paused === 'draw' && bad.cls.includes('bad') && bad.useDisabled && good.cls.includes('good') && !good.useDisabled && good.chips.length >= 4
    && ui.track === 'custom' && ui.karts === 4 && ui.saved && res.record.state === 'custom' && res.summary.checkpointCount === 24 && !res.summary.dnf;
  out({ circuit: { pass, paused, crossed: bad.status, built: good.status, chips: good.chips, ui, state: res.record.state, finishTime: res.summary.finishTime, rank: res.summary.finishRank } });
  return [pass];
}

// 카메라 대신 가짜 손: 검지만 편 손으로 타원을 그림 (tests/handPen.test.js 의 랜드마크 흉내와 같은 모양)
async function circuitHand() {
  await open(URL_);
  await evaluate(`(async () => { const { prefs } = await import('/src/game/prefs.js'); prefs.set('kart.mode', 'GRAND_PRIX'); (await import('/src/game/creations.js')).creations.clearGuest(); })()`);
  await evaluate('window.__kartHold = true');
  await enterKart();
  await waitFor('__game.mini.state === "lobby" && document.querySelector("#kartDrawBtn")', 15000, 20);
  await evaluate(`(() => {
    const h = __game.mini.camCtl.hands;
    h.start = async () => { h.running = true; };
    h.stop = () => { h.running = false; };
    window.__fakeHand = null;
    Object.defineProperty(h, 'fresh', { configurable: true, get: () => (window.__fakeHand ? [window.__fakeHand] : []) });
    const hand = (index, others, tx, ty) => {
      const lm = Array.from({ length: 21 }, () => ({ x: tx, y: ty + 0.3 }));
      [[5, index], [9, others], [13, others], [17, others]].forEach(([b, open], f) => {
        const x = tx + (f - 1) * 0.03;
        lm[b] = { x, y: ty + 0.18 }; lm[b + 1] = { x, y: ty + 0.12 }; lm[b + 2] = { x, y: open ? ty + 0.06 : ty + 0.16 }; lm[b + 3] = open ? { x, y: ty } : { x, y: ty + 0.2 };
      });
      return lm;
    };
    let i = 0;
    window.__fakeTimer = setInterval(() => {
      // 0~5: 손 편 채 대기 · 6~: 검지로 타원 (자동 마무리될 때까지)
      const a = ((i - 6) / 120) * Math.PI * 2, wob = 1 + 0.15 * Math.sin(3 * a);
      const lm = i < 6 ? hand(true, true, 0.5, 0.3) : hand(true, false, 0.5 + 0.25 * wob * Math.cos(a), 0.47 + 0.2 * wob * Math.sin(a));
      window.__fakeHand = { lm, seenT: performance.now(), shape: 'open' };
      i++;
    }, 33);
  })()`);
  await evaluate('document.querySelector("#kartDrawBtn").click()');
  await waitFor('document.querySelector(".kart-draw-canvas")', 5000, 20);
  await evaluate('[...document.querySelectorAll(".kart-draw .btn")].find((b) => b.textContent.includes("손으로 그리기")).click()');
  await sleep(2500);
  const mid = await evaluate(`({ hand: document.querySelector('.kart-draw').classList.contains('hand'), cam: !!document.querySelector('.kart-draw-cam canvas'), status: document.querySelector('.kart-draw-status').textContent })`);
  await shot('circuit-hand-drawing');
  await waitFor('document.querySelector(".kart-draw-status.good, .kart-draw-status.bad")', 15000, 50);
  await evaluate('clearInterval(window.__fakeTimer); window.__fakeHand = null');
  await sleep(300);
  await shot('circuit-hand-built');
  const res = await evaluate(`({ status: document.querySelector('.kart-draw-status').textContent, cls: document.querySelector('.kart-draw-status').className, useDisabled: document.querySelector('.kart-draw .btn.green').disabled, chips: [...document.querySelectorAll('.kart-draw-card span')].map((s) => s.textContent) })`);
  await evaluate('document.querySelector(".kart-draw .btn.green").click()');
  await waitFor('__game.mini.state === "lobby"', 10000, 20);
  await evaluate('window.__kartHold = false');
  const track = await evaluate('__game.mini.race.track.id');
  const pass = mid.hand && mid.cam && res.cls.includes('good') && !res.useDisabled && track === 'custom';
  out({ circuitHand: { pass, mid, built: res.status, chips: res.chips, track } });
  return [pass];
}

// ---------- 개발 도구 (kartDebug.js): URL 설정 · 패널 · 순간이동 · 바퀴 점프 → 기록 없음 ----------
async function dev() {
  const base = URL_.replace(/[?#].*$/, '');
  await open(`${base}?kart=speed:TIME_ATTACK&skipcd`);
  await evaluate('__game.enter("kart")');
  await waitFor('__game.mini.state === "play"', 15000, 20); // 소개 · 대기 · 카운트다운 없이
  const setup = await evaluate(`({ track: __game.mini.race.track.id, mode: __game.mini.setup.mode.id })`);
  await evaluate('__game.mini.keyDown("F2")');
  await sleep(400);
  const panel = await evaluate('document.querySelector(".kart-dev:not([hidden])")?.textContent || ""');
  const C = await evaluate('__game.mini.race.track.gates.length');
  for (let i = 0; i < C; i++) await evaluate('__game.mini.keyDown("BracketRight")');
  await evaluate('__game.mini.keyDown("KeyL")');
  const warped = await evaluate(`({ next: __game.mini.me.race.nextCheckpoint, lap: __game.mini.me.race.lap, debug: __game.mini.record.debug })`);
  await shot('dev-panel');
  await evaluate('__game.mini.keyDown("KeyO")'); // 자동 주행으로 finish 를 지남
  await raceDone();
  await sleep(1200);
  const res = await lastResult();
  const pass = setup.track === 'speed' && setup.mode === 'TIME_ATTACK' && /checksum/.test(panel) && warped.next === C && warped.lap === 2 && warped.debug
    && res.record.state === 'debug' && !res.summary.dnf && res.saveText === 'debug';
  out({ dev: { pass, setup, warped, panel: panel.split(String.fromCharCode(10))[0], state: res.record.state, finishTime: res.summary.finishTime } });
  return [pass];
}

// ---------- 15단계: 트랙 3개 × 모드 3개 (손님 · 백엔드 없이) ----------
//  그랑프리·타임어택은 3바퀴 자동 완주 → 결과 화면(손님 기록). 연습은 1바퀴 뒤 quit → 저장 없음
async function tracks() {
  await open(URL_);
  const ok = [];
  for (const track of ['rookie', 'technical', 'speed']) for (const mode of ['GRAND_PRIX', 'TIME_ATTACK', 'PRACTICE']) {
    await evaluate(`(async () => { const { prefs } = await import('/src/game/prefs.js'); prefs.set('kart.track', ${JSON.stringify(track)}); prefs.set('kart.mode', ${JSON.stringify(mode)}); })()`);
    if (await evaluate('!!__game.mini && __game.mini.state === "done"')) { await evaluate('__game.api.exitMini?.()'); await sleep(400); }
    await enterKart();
    await waitFor('__game.mini.state === "play"', 15000, 20);
    const ui = await evaluate(`({ track: __game.mini.race.track.id, karts: __game.mini.race.karts.length, btn: document.querySelector('#kartTrackBtn')?.textContent, mode: document.querySelector('#kartModeBtn')?.textContent, visible: __game.mini.groups.filter((g) => g.visible).length })`);
    let res;
    if (mode === 'PRACTICE') {
      await waitFor('__game.mini.me.race.lap >= 1', 120000, 250);
      await evaluate('__game.mini.quit()');
      await sleep(300);
      res = await evaluate(`(() => { const r = __game.mini.kartRecord; return { state: r?.state, body: r?.body, summary: r?.summary }; })()`);
      ok.push(res.state === 'practice' && ui.karts === 1);
    } else {
      await raceDone();
      await waitFor('document.querySelector("#kartSave")?.dataset.state === "guest"', 10000);
      res = await lastResult();
      const pass = res.record.state === 'guest' && res.summary.checkpointCount === 24 && !res.summary.dnf && res.record.body.trackId === track && res.record.body.mode === mode
        && ui.karts === (mode === 'GRAND_PRIX' ? 4 : 1) && ui.visible === ui.karts && (mode === 'GRAND_PRIX' || res.summary.finishRank === 1);
      ok.push(pass);
      await evaluate('__game.api.exitMini?.()'); await sleep(400);
    }
    out({ track, mode, pass: ok.at(-1), ui, finishTime: res.summary?.finishTime ?? null, rank: res.summary?.finishRank ?? null, bestLap: res.summary?.bestLapTime ?? null, state: res.record?.state ?? res.state });
  }
  return ok;
}

// ---------- 17단계: 타임어택 고스트 (손님 · 백엔드 없이 · 서버 응답 자리에 방금 판의 고스트를 넣음) ----------
async function ghost() {
  await open(URL_);
  await evaluate(`(async () => { const { prefs } = await import('/src/game/prefs.js'); prefs.set('kart.track', 'technical'); prefs.set('kart.mode', 'TIME_ATTACK'); })()`);
  await enterKart();
  await raceDone();
  const first = await evaluate(`(() => { const r = __game.mini.kartRecord; return { ghost: r.ghost, time: r.summary.finishTime }; })()`);
  const okBody = !!first.ghost && first.ghost.inputs.length > 0 && /^[0-9a-f]{8}$/.test(first.ghost.checksum);
  out({ scenario: 'ghost-body', pass: okBody, inputs: first.ghost?.inputs.length, finishTick: first.ghost?.finishTick, time: first.time });
  // 같은 트랙 다시: 고스트를 불러와 미리 돌려 보고(checksum) 같이 달림
  await evaluate(`(() => { const m = __game.mini; const g = ${JSON.stringify({ ...(first.ghost || {}), nickname: '나', mine: true, finishTime: first.time })}; m.ctx.kart.ghost = async () => g; })()`);
  await evaluate('__game.api.retry()');
  await waitFor('__game.mini.state === "play"', 15000, 20);
  await sleep(3000);
  const mid = await evaluate(`(() => { const m = __game.mini; return { run: !!m.ghostRun, visible: m.ghostGroup.visible, info: m.ghostInfo, gTick: m.ghostRun?.race.tick, tick: m.race.tick, gx: m.ghostGroup.position.x, px: m.groups[0].position.x, hits: m.race.events.filter((e) => e.type === 'kartHit').length }; })()`);
  out({ scenario: 'ghost-replay', pass: mid.run && mid.visible && Math.abs(mid.gTick - mid.tick) <= 1 && mid.hits === 0, ...mid });
  await raceDone();
  // 버전이 다른 고스트는 보이지 않음
  await evaluate(`(() => { const m = __game.mini; const g = ${JSON.stringify({ ...(first.ghost || {}), simVersion: 999, nickname: '옛 버전', mine: false, finishTime: first.time })}; m.ctx.kart.ghost = async () => g; })()`);
  await evaluate('__game.api.retry()');
  await waitFor('__game.mini.state === "play"', 15000, 20);
  await sleep(1500);
  const old = await evaluate(`({ run: !!__game.mini.ghostRun, visible: __game.mini.ghostGroup.visible, info: __game.mini.ghostInfo })`);
  out({ scenario: 'ghost-version', pass: !old.run && !old.visible && old.info?.skipped === 'version', ...old });
  return [okBody, mid.run && mid.visible, !old.run];
}

// ---------- 18단계: 멀티 레이스 화면 흐름 (백엔드 없이 · 페이지 안 가짜 방이 서버 메시지를 흉내) ----------
//  대기실(방 만들기 버튼) → 가짜 방 waiting → 준비 · 출발 → countdown(입력 잠금) → racing(위치 보고 · 다른 카트 보간 · snap) → finished(서버 순위 결과)
async function multi(kind = 'RANKED') {
  await open(URL_);
  await evaluate(`(async () => { const { prefs } = await import('/src/game/prefs.js'); prefs.set('kart.track', 'rookie'); prefs.set('kart.mode', 'MULTI'); })()`);
  await evaluate(`(async () => {
    const { getTrack } = await import('/src/game/minigames/kartTracks.js');
    const tr = getTrack('rookie');
    window.__fakeRoom = { sent: [], phase: 'waiting', bIdx: 0 };
    const F = window.__fakeRoom;
    const view = () => ({ id: 'room1', name: '스모크 방', kind: '${kind}', events: F.events || [], track: 'rookie', capacity: 4, phase: F.phase, host: 'me', me: 'me', serverTime: Date.now(), countdown: F.phase === 'countdown' ? 1 : 0, elapsed: F.elapsed || 0,
      players: [{ id: 'me', nickname: '나', item: F.item || null, slot: 0, spectator: false, ready: F.ready || false, connected: true, x: 0, z: 0, h: 0, v: 0, lap: 0, rank: F.myRank || 1, finished: !!F.myFinished, finishTime: F.myFinished ? 40 : 0, dnf: false, factor: 1 },
        { id: 'b', nickname: '친구', slot: 1, spectator: false, ready: true, connected: true, x: tr.pts[F.bIdx].x, z: tr.pts[F.bIdx].z, h: Math.atan2(tr.tan[F.bIdx].x, tr.tan[F.bIdx].z), v: 12, lap: 0, rank: 2, finished: false, finishTime: 0, dnf: F.phase === 'finished', factor: 1 }] });
    __game.enter('kart');
    __game.mini.ctx.kart.member = () => true;
    __game.mini.ctx.kart.multiClientFactory = (cbs) => { F.cbs = cbs; return {
      mine: async () => null, list: async () => [], close() {}, leave: async () => {},
      create: async () => { F.created = true; cbs.onRoom(view()); }, join: async () => {},
      ready: (on) => { F.ready = on; cbs.onRoom(view()); }, start: () => { F.phase = 'countdown'; cbs.onRoom(view()); setTimeout(() => { F.phase = 'racing'; F.t0 = Date.now(); }, 1000); },
      position: (m) => { F.sent.push(m); }, useItem: () => { F.used = (F.used || 0) + 1; F.item = null; }, connect() {} }; };
    F.timer = setInterval(() => { if (!F.cbs || !F.created) return; if (F.phase === 'racing') { F.bIdx = (F.bIdx + 2) % tr.N; F.elapsed = (Date.now() - F.t0) / 1000; } F.cbs.onRoom(view()); }, 100);
  })()`);
  await enterKart();
  await waitFor('__game.mini.state === "lobby"', 15000, 20);
  await waitFor('document.querySelector("#kartMulti button")', 10000);
  const lobby = await evaluate(`[...document.querySelectorAll('#kartMulti button')].map((b) => b.textContent)`);
  await evaluate(`[...document.querySelectorAll('#kartMulti button')].find((b) => b.textContent.includes(${JSON.stringify(kind === 'ITEM' ? '아이템전' : '랭킹전')})).click()`);
  await waitFor(`[...document.querySelectorAll('#kartMulti button')].some((b) => b.textContent === '준비')`, 5000);
  await evaluate(`[...document.querySelectorAll('#kartMulti button')].find((b) => b.textContent === '준비').click()`);
  await waitFor(`[...document.querySelectorAll('#kartMulti button')].some((b) => b.textContent === '출발')`, 5000);
  const p0 = await evaluate('({ x: __game.mini.me.position.x, z: __game.mini.me.position.z })');
  await evaluate(`[...document.querySelectorAll('#kartMulti button')].find((b) => b.textContent === '출발').click()`);
  await waitFor('__game.mini.multi.phase === "countdown" && __game.mini.state === "play"', 5000, 20);
  await sleep(500);
  const p1 = await evaluate('({ x: __game.mini.me.position.x, z: __game.mini.me.position.z, sent: __fakeRoom.sent.length })');
  await waitFor('__game.mini.multi.racing', 5000, 20);
  await sleep(2500);
  const run = await evaluate(`({ sent: __fakeRoom.sent.length, lastSeq: __fakeRoom.sent.at(-1)?.seq, moved: Math.hypot(__game.mini.me.position.x - ${p0.x}, __game.mini.me.position.z - ${p0.z}), remote: __game.mini.groups[1].visible, rx: __game.mini.groups[1].position.x, hud: document.querySelector('.kart-rank')?.textContent })`);
  // 19단계 아이템전: 서버가 아이템을 주고(got) · Q 로 쓰면 서버에 보냄 · 맞음(hit) 이벤트로 감속 · 회전
  let items = null;
  if (kind === 'ITEM') {
    await evaluate(`(() => { __fakeRoom.item = 'MISSILE'; __fakeRoom.events = [{ id: 1, type: 'got', who: 'me', item: 'MISSILE' }]; })()`);
    await sleep(400);
    const hudItem = await evaluate(`document.querySelector('.kart-rank')?.textContent`);
    await evaluate(`__game.mini.keyDown('KeyQ')`);
    const v0 = await evaluate('Math.hypot(__game.mini.me.velocity.x, __game.mini.me.velocity.z)');
    await evaluate(`(() => { __fakeRoom.events = [...__fakeRoom.events, { id: 2, type: 'hit', who: 'b', target: 'me', seconds: 1.2 }]; })()`);
    await sleep(300);
    const after = await evaluate(`({ v: Math.hypot(__game.mini.me.velocity.x, __game.mini.me.velocity.z), phase: __game.mini.me.drift.phase, used: __fakeRoom.used || 0 })`);
    items = { hudItem, used: after.used, v0, v1: after.v, phase: after.phase, pass: /미사일/.test(hudItem) && after.used === 1 && (after.phase === 'SPIN' || after.v < v0 * 0.6) };
  }
  // snap: 서버가 되돌리라고 함
  await evaluate(`__fakeRoom.cbs.onSnap({ t: 'snap', x: ${p0.x}, z: ${p0.z}, h: 0 })`);
  const snapped = await evaluate(`Math.hypot(__game.mini.me.position.x - ${p0.x}, __game.mini.me.position.z - ${p0.z}) < 2`);
  await evaluate(`(() => { __fakeRoom.myFinished = true; __fakeRoom.phase = 'finished'; })()`);
  await waitFor('__game.mini.state === "done"', 8000, 50);
  const result = await evaluate(`({ rows: __game.mini.resultRows(), title: __game.mini.meta.resultTitle, state: __game.mini.kartRecord?.state })`);
  await evaluate('clearInterval(__fakeRoom.timer)');
  const pass = (!items || items.pass) && lobby.some((t) => t.includes('랭킹전')) && Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.01 && p1.sent === 0 && run.sent >= 20 && run.moved > 3 && run.remote && snapped && result.state === 'multi' && result.rows.length === 3;
  out({ scenario: kind === 'ITEM' ? 'items' : 'multi', pass, items, lobby, countdownLocked: Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.01, run, snapped, result });
  return [pass];
}

// ---------- 성능 ----------
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
async function oneRace() {
  // RAF frame time 은 페이지 안에서 직접 잼 (engine 의 0.05초 clamp 와 무관)
  // 14단계: 앞 경기의 'done' 상태에서 시작해도 바로 멈추지 않게, 이번 경기의 play 를 본 뒤 done 이 되면 멈춤
  await evaluate(`(() => { window.__rafTimes = []; let last = null, seen = false; const loop = (t) => { const st = __game.mini?.state; if (st === 'play') { seen = true; if (last != null) __rafTimes.push(t - last); } last = t; if (!(seen && st === 'done')) requestAnimationFrame(loop); }; requestAnimationFrame(loop); })()`);
  const t0 = await evaluate('performance.now()');
  await evaluate('__game.api.retry()'); // 결과 화면 닫고 같은 판 다시 (engine.retry)
  await waitFor('__game.mini.state === "play"', 15000, 10);
  await raceDone();
  const r = await evaluate(`({ frames: __rafTimes, marks: __game.mini.perf.marks })`);
  const avg = 1000 / (r.frames.reduce((a, b) => a + b, 0) / r.frames.length), low = 1000 / pct(r.frames, 99);
  // 14단계: 순수 로딩(start → ready) · countdown(ready → 첫 조작) · 외형 준비(bodyStart → bodyReady) 를 따로
  return { entryToControllable: (r.marks.controllable - r.marks.start) / 1000, loadingSec: (r.marks.ready - r.marks.start) / 1000, countdownSec: (r.marks.controllable - (r.marks.go ?? r.marks.ready)) / 1000,
    bodySec: r.marks.bodyReady != null && r.marks.bodyStart != null ? (r.marks.bodyReady - r.marks.bodyStart) / 1000 : null, startCall: t0, avgFps: avg, low1: low, frames: r.frames.length };
}
async function perf() {
  await open(URL_);
  await enterKart(); await raceDone(); // warm-up 1
  const runs = [];
  for (let i = 0; i < 3; i++) { await evaluate('__game.mini.autopilot ||= null'); runs.push(await oneRace()); out({ perfRun: i + 1, ...runs.at(-1) }); }
  const entry = await (async () => { const t = []; for (const r of runs) t.push(r.entryToControllable); return median(t); })();
  out({ perf: { entryMedianSec: entry, loadingMedianSec: median(runs.map((r) => r.loadingSec)), countdownMedianSec: median(runs.map((r) => r.countdownSec)), avgFpsMedian: median(runs.map((r) => r.avgFps)), low1Median: median(runs.map((r) => r.low1)), gl: await evaluate(`(() => { const gl = document.createElement('canvas').getContext('webgl'); const d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()`) } });
}
async function sample() {
  const gc = await evaluate('typeof gc === "function"');
  if (gc) await evaluate('gc()');
  await sleep(300);
  return evaluate(`({ heap: performance.memory?.usedJSHeapSize ?? null, geometries: __game.renderer.info.memory.geometries, textures: __game.renderer.info.memory.textures, gc: typeof gc === 'function' })`);
}
async function memory() {
  await open(URL_);
  await enterKart(); await raceDone(); await oneRace(); // warm-up 2
  const base = []; for (let i = 0; i < 5; i++) { await oneRace(); base.push(await sample()); }
  for (let i = 0; i < REPEAT; i++) { await oneRace(); if ((i + 1) % 5 === 0) out({ repeat: i + 1 }); }
  const term = []; for (let i = 0; i < 5; i++) { await oneRace(); term.push(await sample()); }
  const m = (arr, k) => median(arr.map((x) => x[k]));
  const res = { gcAvailable: base[0].gc, baseline: { heap: m(base, 'heap'), geometries: m(base, 'geometries'), textures: m(base, 'textures') }, terminal: { heap: m(term, 'heap'), geometries: m(term, 'geometries'), textures: m(term, 'textures') }, raw: { base, term } };
  res.heapGrowthPct = ((res.terminal.heap - res.baseline.heap) / res.baseline.heap) * 100;
  out({ memory: res });
}

// ---------- 14단계: 꾸민 외형 카트를 들어갔다 나오기를 반복해도 geometry · texture · heap 이 늘지 않음 ----------
const LOOK = {
  vehicleId: '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d', bodyColor: '#2266cc', secondaryColor: '#ffcc00', finish: 'metallic', wheelId: 'hub:RARE', parts: [], modelUrl: null,
  decals: [{ ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.5, y: 0.66, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }],
  procedural: { vehicleAssetId: '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d', appearanceKind: 'PROCEDURAL', glbUrl: null,
    vehicleTemplate: { code: 'seoul-car', version: 1, model: { modelCode: 'suv-rare', bodyClass: 'SUV', grade: { code: 'RARE' } } },
    activeCustomization: { customizationId: '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d', vehicleAssetId: '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d', templateCode: 'seoul-car', templateVersion: 1, version: 1, active: true, decalFiles: [],
      data: { version: 1, vehicleAssetId: '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d', templateCode: 'seoul-car', templateVersion: 1, bodyColor: '#2266CC', secondaryColor: '#FFCC00', finish: 'metallic', source: 'manual',
        decals: [{ ref: { kind: 'stock', stockId: 'star-01' }, side: 'left', x: 0.5, y: 0.66, scale: 0.1, rotation: 0, flipX: false, opacity: 1 }] } } },
};
async function lookOnce() {
  await evaluate(`(async () => {
    __game.enter('kart');
    const m = __game.mini;
    m.ctx.kart.appearance = () => (${JSON.stringify(LOOK)});
    m.bodyPrep = null; // enter 때 이미 준비했으면 이 외형으로 다시
    const r = await m.prepareBody();
    window.__lookSource = r.source; window.__lookApplied = r.applied;
    __game.api.exitMini();
  })()`);
  await waitFor('__game.mini.bodyPrep === null', 15000, 50);
  return evaluate('({ source: window.__lookSource, applied: window.__lookApplied })');
}
async function looks() {
  await open(URL_);
  const first = await lookOnce(); await lookOnce(); // warm-up 2 (첫 결과로 외형 확인)
  const base = []; for (let i = 0; i < 5; i++) { await lookOnce(); base.push(await sample()); }
  for (let i = 0; i < REPEAT; i++) { await lookOnce(); if ((i + 1) % 10 === 0) out({ lookRepeat: i + 1 }); }
  const term = []; for (let i = 0; i < 5; i++) { await lookOnce(); term.push(await sample()); }
  const m = (arr, k) => median(arr.map((x) => x[k]));
  const res = { first, baseline: { heap: m(base, 'heap'), geometries: m(base, 'geometries'), textures: m(base, 'textures') }, terminal: { heap: m(term, 'heap'), geometries: m(term, 'geometries'), textures: m(term, 'textures') } };
  res.heapGrowthPct = ((res.terminal.heap - res.baseline.heap) / res.baseline.heap) * 100;
  res.pass = first.source === 'procedural' && res.terminal.geometries <= res.baseline.geometries + 2 && res.terminal.textures <= res.baseline.textures + 2 && res.heapGrowthPct < 5;
  out({ looks: res });
  return [res.pass];
}

try {
  await connect();
  await send('Runtime.enable');
  if (mode === 'e2e' || mode === 'all') { const r = await e2e(); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'dev') { const r = await dev(); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'tracks') { const r = await tracks(); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'circuit') { const r = await circuit(); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'circuit-hand') { const r = await circuitHand(); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'looks') { const r = await looks(); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'ghost') { const r = await ghost(); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'multi') { const r = await multi(); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'items') { const r = await multi('ITEM'); if (r.includes(false)) process.exitCode = 1; }
  if (mode === 'perf' || mode === 'all') await perf();
  if (mode === 'memory' || mode === 'all') await memory();
} catch (e) { console.error(`✖ ${e.message}`); process.exitCode = 1; }
finally { try { ws?.close(); } catch { /* 닫힘 */ } chrome.kill(); await sleep(500); try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome 이 아직 잡고 있음 */ } }
