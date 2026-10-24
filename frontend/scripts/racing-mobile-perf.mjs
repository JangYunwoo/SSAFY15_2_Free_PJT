// ============================================================
//  레이싱 휴대폰 성능 스모크 (레이싱 리그 7단계 · Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: 개발 서버  npx vite --port 5181
//  실행: node scripts/racing-mobile-perf.mjs [--url http://localhost:5181/] [--headless] [--cpu 4] [--seconds 15]
//   휴대폰 가로(844×390 · 터치 · DPR 2) + CPU --cpu 배 느리게 로 실버 카트 랜덤 맵 · AI 5대를 기본 그래픽(?quality 없음)으로 띄우고
//   레이스 중 fps(세션 PerformanceMonitor) · 그래픽 수준 · 자동 조절(QualityGovernor) 단계 · 해상도 배율을 JSON 으로.
//   헤드리스는 GPU 가 없어 SwiftShader(CPU) 로 그리므로 실제 휴대폰보다 느리다 — 비교용 대리 값.
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5181/');
const HEADLESS = args.includes('--headless');
const CPU = Number(opt('cpu', 4));
const SECONDS = Number(opt('seconds', 15));
const PORT = 9239;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));

const profile = mkdtempSync(join(tmpdir(), 'racing-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=844,390', '--force-device-scale-factor=1', '--js-flags=--expose-gc', '--enable-precise-memory-info',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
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
async function waitFor(expr, timeout = 30000, every = 200) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await evaluate(`(()=>{try{return !!(${expr})}catch{return false}})()`)) return true; await sleep(every); }
  throw new Error(`timeout: ${expr}`);
}

let failed = false;
try {
  await connect();
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
  await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36' });
  if (CPU > 1) await send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await send('Page.enable');
  await send('Page.navigate', { url: `${URL_}?racing=random-silver-777&tier=silver&car=kart-red&ai=5&laps=3` });
  await waitFor(`window.racing && window.racing.race && window.racing.race.state === 'racing'`, 180000, 500);
  const start = await evaluate(`(async () => { const s = window.racing, q = await import('/src/racing/performance/Quality.ts'); return { quality: q.QUALITY.tier, touch: !!s.touch, governor: !!s.qualityGovernor }; })()`);
  const samples = [];
  for (let i = 0; i < SECONDS; i++) {
    await sleep(1000);
    samples.push(await evaluate(`(() => { const s = window.racing, p = s.perf.snapshot; return { fps: +p.fps.toFixed(1), pixelRatio: +(p.pixelRatio ?? 0).toFixed(2), shadows: s.renderer.shadowMap.enabled, postfx: !!s.postFx }; })()`));
  }
  const fps = samples.map((x) => x.fps).filter((x) => x > 0);
  const avg = fps.reduce((a, b) => a + b, 0) / Math.max(1, fps.length);
  const last = samples.at(-1);
  out({ cpuThrottle: CPU, ...start, samples: samples.map((x) => x.fps) });
  out({ summary: { avgFps: +avg.toFixed(1), minFps: Math.min(...fps), lastPixelRatio: last.pixelRatio, shadows: last.shadows, postfx: last.postfx, errors } });
  if (errors.length || !start.governor || !start.touch || start.quality !== 'low' || last.shadows || last.postfx) failed = true;
} catch (e) {
  failed = true; out({ error: String(e?.stack || e), errors });
} finally {
  try { chrome.kill(); } catch { /* 이미 꺼짐 */ }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 잡고 있음 */ }
  process.exit(failed ? 1 : 0);
}
