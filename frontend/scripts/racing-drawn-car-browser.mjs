// ============================================================
//  내가 그린 차로 달리기 브라우저 점검 — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 개발 서버  npx vite --port 5191   (손님으로 충분)
//  실행: node scripts/racing-drawn-car-browser.mjs [--url http://localhost:5191/] [--headless] [--shots <폴더>]
//   카트 · GT4 · F1 에서 그린 차(옆모습 둥근 몸통)를 고르고 출발 → 그린 몸통(DrawnBodyVisual) · 보이는 바퀴 0, 옆에서 찍은 사진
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
const PORT = 9267;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-drawn-chrome-'));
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
async function closeup(file) {
  const data = await evaluate(`(() => { const s = __game.racing.session; s.setPaused(true); const o = s.player.object3D; const p = o.position.clone();
    const fwd = p.clone().set(0, 0, -1).applyQuaternion(o.quaternion); const side = p.clone().set(1, 0, 0).applyQuaternion(o.quaternion);
    const cam = s.followCamera.camera.clone(); cam.position.copy(p.clone().addScaledVector(fwd, 2.5).addScaledVector(side, 4.2).setY(p.y + 1.4)); cam.lookAt(p.clone().setY(p.y + 0.5)); cam.fov = 40; cam.updateProjectionMatrix();
    s.renderer.render(s.scene, cam); const url = s.renderer.domElement.toDataURL('image/png'); s.setPaused(false); return url; })()`);
  if (SHOTS) writeFileSync(join(SHOTS, file), Buffer.from(data.split(',')[1], 'base64'));
}
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified')`);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('그림차', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  for (const [tier, cls] of [['silver', 'kart'], ['gold', 'gt4'], ['diamond', 'f1']]) {
    await click('[data-act="go-mode"]'); await on('mode');
    await click('[data-act="mode:practice"]');
    await click('[data-act="next:class"]'); await on('class');
    await click(`[data-act="tier:${tier}"]`);
    await click('[data-act="next:car"]'); await on('car');
    await click('[data-act="next:design"]'); await on('design');
    // 그린 차(옆모습 둥근 몸통)를 고른 것처럼
    await evaluate(`(async () => { const { generateVehicle } = await import('/src/vehicle/drawing3d/generate.js');
      const w = 300, h = 200, data = new Uint8ClampedArray(w * h * 4).fill(255);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (((x - 150) / 130) ** 2 + ((y - 110) / 60) ** 2 <= 1) data.set([60, 140, 230, 255], (y * w + x) * 4);
      const model = await generateVehicle({ width: w, height: h, data }, { view: 'side' });
      __game.racing.selection.drawn = { id: 'qa-drawn', name: '테스트 그림', livery: null, shape: null, model }; return true; })()`);
    await click('[data-act="next:map"]'); await on('map');
    await click('[data-act="ai:0"]').catch(() => {}); await click('[data-act="laps:1"]').catch(() => {});
    await click('[data-act="start"]');
    await on('race', 120000);
    await sleep(2500);
    const info = await evaluate(`(() => { const v = __game.racing.session.player; const root = v.object3D; let wheels = 0, shownWheels = 0;
      const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
      root.traverse((o) => { if (o.isMesh && o.geometry?.type === 'CylinderGeometry') { wheels++; if (shown(o)) shownWheels++; } });
      return { visual: v.visual?.constructor?.name, drawnBody: !!root.getObjectByName('drawn-body'), wheels, shownWheels }; })()`);
    out({ step: cls, ...info });
    check(info.visual === 'DrawnBodyVisual' && info.drawnBody && info.shownWheels === 0, `${cls}: drawn car races with no wheels drawn`, info);
    await closeup(`drawn-${cls}.png`);
    await key('Escape'); await sleep(600); await key('Escape');
    await on('home', 15000).catch(async () => { await key('Escape'); await on('home', 15000); });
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
