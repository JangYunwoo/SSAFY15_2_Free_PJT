// ============================================================
//  레이싱 AI 차 · 드라이버 (레이싱 경험 6단계) 브라우저 스모크 — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 개발 서버  npx vite --port 5191   (손님으로 충분)
//  실행: node scripts/racing-ai-browser.mjs [--url http://localhost:5191/] [--headless] [--shots <폴더>] [--quality mid]
//   클래스 4개마다 AI 9대 연습: 실제 클래스 모델 · 섬 주민 이름 · 이름표 · 리버리 4색 이상 · 카트 · GT 운전석에 주민 · GT 머리는 지붕 아래 · 가까이 찍기,
//   FPS (F1 몬차 · 카트 섬 코스, 차 10대 · 20대), 반복 레이스 3번 메모리 (heap · 섬 renderer geometry · texture)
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
const PORT = 9253;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-ai-chrome-'));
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
const CLASSES = [['silver', 'kart'], ['gold', 'gt4'], ['platinum', 'gt3'], ['diamond', 'f1']];
/** 연습 AI 레이스 시작 (ai 대 · 1랩), 맵은 그 클래스 첫 맵 또는 trackId. */
async function startRace(tier, ai, trackId = null) {
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  await click('[data-act="go-mode"]'); await on('mode');
  await click('[data-act="mode:practice"]');
  await click('[data-act="next:class"]'); await on('class');
  await click(`[data-act="tier:${tier}"]`);
  await click('[data-act="next:car"]'); await on('car');
  await click('[data-act="next:design"]'); await on('design');
  await click('[data-act="next:map"]'); await on('map');
  if (trackId) await click(`[data-act="track:${trackId}"]`);
  await click('[data-act="ai:9"]'); await click('[data-act="laps:1"]'); await click(`[data-act="quality:${QUALITY}"]`);
  if (ai !== 9) await evaluate(`(() => { __game.racing.selection.ai = ${ai}; })()`); // 화면 고르기는 9대까지 · 측정은 19대도
  await click('[data-act="start"]');
  await on('race', 120000);
  await waitFor(`__game.racing.session?.race?.state === 'racing'`, 20000, 200).catch(() => {});
  await sleep(1500);
}
async function leave() {
  for (let i = 0; i < 5 && (await evaluate(`!!document.querySelector('.racing-root')`)); i++) { await key('Escape'); await sleep(500); }
  await waitFor(`!document.querySelector('.racing-root') && __game.racing === null`, 15000).catch(() => {});
}
/** 장면을 지정 카메라로 그려 PNG (게임 멈춘 채). */
async function closeup(file, pickExpr) {
  if (!SHOTS) return;
  const data = await evaluate(`(() => { const s = __game.racing.session; s.setPaused(true); const cam = s.followCamera.camera.clone(); const pick = (${pickExpr});
    cam.position.copy(pick.from); cam.lookAt(pick.at); cam.fov = 38; cam.updateProjectionMatrix(); s.renderer.render(s.scene, cam); const url = s.renderer.domElement.toDataURL('image/png'); s.setPaused(false); return url; })()`);
  writeFileSync(join(SHOTS, file), Buffer.from(data.split(',')[1], 'base64'));
}
const sideView = (idx) => `(() => { const r = __game.racing.session.race.racers.filter((x) => !x.isPlayer)[${idx}]; const o = r.vehicle.object3D; const p = o.position.clone();
  const fwd = p.clone().set(0, 0, -1).applyQuaternion(o.quaternion); const side = p.clone().set(1, 0, 0).applyQuaternion(o.quaternion);
  return { at: p.clone().setY(p.y + 0.7), from: p.clone().addScaledVector(fwd, 3.2).addScaledVector(side, 2.4).setY(p.y + 1.6) }; })()`;
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified')`);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('관찰', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
  const hosts = await evaluate(`import('/src/game/npcs.js').then((m) => Object.values(m.HOSTS).map((h) => h.name))`);
  for (const [tier, cls] of CLASSES) {
    await startRace(tier, 9);
    const info = await evaluate(`(() => { const s = __game.racing.session; const ai = s.race.racers.filter((r) => !r.isPlayer);
      const visuals = [...new Set(ai.map((r) => r.vehicle.visual?.constructor?.name))];
      const seated = ai.filter((r) => { let n = 0; r.vehicle.object3D.traverse((o) => { if (o.userData?.head) n++; }); return n > 0; }).length;
      const colors = new Set(ai.map((r) => r.color)).size;
      const tags = s.aiDecor.entries.length;
      return { visuals, ai: ai.length, seated, colors, tags, names: ai.map((r) => r.name) }; })()`);
    // 지붕 검사는 따로 (THREE 없이: 머리 월드 높이 vs 차 지붕 월드 높이)
    const roof = await evaluate(`(() => { const s = __game.racing.session; let worst = -9;
      for (const r of s.race.racers.filter((x) => !x.isPlayer)) { const v = r.vehicle.visual; if (v?.roofY === undefined) continue; let seat = null; r.vehicle.object3D.traverse((o) => { if (o.userData?.head && !seat) seat = o; });
        if (!seat) continue; seat.updateWorldMatrix(true, true); let top = -1e9; seat.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); top = Math.max(top, bb.max.y); } });
        const roofWorld = v.root.localToWorld(v.seatPoint.clone().setY(v.roofY)).y; worst = Math.max(worst, top - roofWorld); }
      return +worst.toFixed(3); })()`);
    out({ step: `ai-${cls}`, ...info, headMinusRoof: roof });
    check(info.visuals.every((n) => n && !/^(Parametric\w*|FormulaCarVisual|KartVisual)$/.test(n)) && info.ai === 9, `${cls}: 9 AI cars, real class models`, { visuals: info.visuals });
    check(info.names.every((n) => hosts.includes(n)), `${cls}: AI racers are island residents`);
    check(info.tags === 9, `${cls}: name tag on every AI car`);
    check(info.colors >= 4, `${cls}: varied liveries (>=4 colours)`, { colors: info.colors });
    if (cls !== 'f1') check(info.seated === 9, `${cls}: resident driver seated in every AI car`, { seated: info.seated });
    if (cls === 'gt4' || cls === 'gt3') check(roof <= 0.02, `${cls}: driver head under the roof`, { headMinusRoof: roof });
    await closeup(`1-ai-${cls}.png`, sideView(0));
    await leave();
    await sleep(800);
  }
  // FPS: 차 10대 · 20대 (F1 몬차 · 카트 섬 코스)
  const perf = {};
  for (const [tier, track, n] of [['diamond', 'seoul-isl-f1-yongsan', 9], ['diamond', 'seoul-isl-f1-yongsan', 19], ['silver', null, 9], ['silver', null, 19]]) {
    await startRace(tier, n, track);
    await sleep(2000);
    const f = await fps(4000);
    const cars = await evaluate(`__game.racing.session.race.racers.length`);
    perf[`${tier}-${cars}`] = f;
    out({ step: 'fps', tier, cars, fps: f, quality: QUALITY });
    await leave();
    await sleep(800);
  }
  check(perf['diamond-10'] >= 55 && perf['silver-10'] >= 55, '10 cars ~60 fps (RTX 4050 target)', perf);
  check(perf['diamond-20'] >= 30 && perf['silver-20'] >= 30, '20 cars >= 30 fps', perf);
  // 반복 레이스 3번: 섬으로 돌아와서 heap · 섬 렌더러 geometry · texture
  const mem = [];
  for (let i = 1; i <= 3; i++) {
    await startRace('gold', 9);
    await sleep(1500);
    await leave();
    await sleep(1000);
    mem.push(await evaluate(`(async () => { for (let i = 0; i < 3; i++) { gc(); await new Promise((r) => setTimeout(r, 120)); } const m = __game.renderer.info.memory; return { heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), geometries: m.geometries, textures: m.textures }; })()`));
    out({ step: 'repeat', round: i, ...mem.at(-1) });
  }
  check(mem[2].heapMB - mem[0].heapMB < 25 && mem[2].geometries - mem[0].geometries <= 1 && mem[2].textures - mem[0].textures <= 1, '3 repeated races: no steady memory growth', { first: mem[0], last: mem[2] });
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
