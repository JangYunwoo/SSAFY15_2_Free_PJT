#!/usr/bin/env node
// ============================================================
//  브라우저 렌더링 측정 (문종빈/1108/4 중단계 4-1) — 서버 부하 숫자와 섞지 않는다.
//  실제 Chrome 을 원격 디버깅(CDP)으로 열어 게임(dev 서버)에 로그인한 사람 한 명으로 들어가 같은 자리 · 같은 창 크기에서
//  requestAnimationFrame 간격을 모은다. 봇(다른 사람)은 따로 realtime.mjs 로 띄워 둔다. 의존성 없음 (Node 22+ WebSocket).
//
//  사용: node tools/perf/browser-fps.mjs --app http://localhost:5173 --api http://localhost:18080 --seconds 60 \
//          --label fps-150-r1 --out docs/perf/results/…/browser/fps-150-r1.json [--headed] [--chrome <경로>] [--x 0 --z 0]
//  결과: 평균 FPS · 하위 1% FPS(가장 느린 1% 프레임 평균의 역수) · frame time p50/p95/p99/max · long task 수 ·
//        JS heap · renderer.info(draw call · 삼각형) · 보이는 다른 사람 수 · WebGL 렌더러 이름 · 화면 캡처
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** rAF 간격(ms) 목록 → 평균 FPS · 하위 1% FPS · frame time 분위수 */
export function frameStats(deltas) {
  const d = deltas.filter((x) => Number.isFinite(x) && x > 0);
  if (!d.length) return { frames: 0, avgFps: null, low1Fps: null, p50Ms: null, p95Ms: null, p99Ms: null, maxMs: null, over33Pct: null };
  const sorted = [...d].sort((a, b) => a - b);
  const q = (p) => +sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(2);
  const total = d.reduce((a, b) => a + b, 0);
  const worst = sorted.slice(Math.floor(sorted.length * 0.99));
  const worstAvg = worst.reduce((a, b) => a + b, 0) / worst.length;
  return {
    frames: d.length,
    avgFps: +((d.length / total) * 1000).toFixed(1),
    low1Fps: +(1000 / worstAvg).toFixed(1),
    p50Ms: q(0.5), p95Ms: q(0.95), p99Ms: q(0.99), maxMs: +sorted[sorted.length - 1].toFixed(2),
    over33Pct: +((d.filter((x) => x > 33.4).length / d.length) * 100).toFixed(2),
  };
}

const CHROMES = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) await main();

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
    return acc;
  }, []));
  const APP = (args.app ?? 'http://localhost:5173').replace(/\/$/, '');
  const API = (args.api ?? 'http://localhost:18080').replace(/\/$/, '');
  const SECONDS = Number(args.seconds ?? 60);
  const SETTLE_S = Number(args.settle ?? 15);
  const LABEL = args.label ?? 'fps';
  const OUT = args.out;
  const W = Number(args.width ?? 1600), H = Number(args.height ?? 900);
  const X = Number(args.x ?? 0), Z = Number(args.z ?? 0);
  const PORT = Number(args.port ?? 9333);
  const chrome = args.chrome ?? CHROMES.find((p) => existsSync(p));
  if (!chrome) throw new Error('Chrome 을 찾지 못했습니다 (--chrome 경로)');

  // 1) 측정용 계정 (봇과 같은 방식: 가입 → 로그인). 측정 서버는 prod 설정이라 세션 쿠키에 Secure 가 붙어
  //    http 페이지에서는 브라우저가 버린다 → CDP 로 같은 쿠키를 Secure 없이 페이지 주소(--app, CORS 허용 주소여야 함)에 넣는다
  const loginId = `fps${Date.now().toString(36)}`.slice(0, 20);
  const password = 'perf-password-1';
  const sr = await fetch(`${API}/api/v1/auth/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId, password, nickname: loginId.slice(-8) }) });
  await sr.text();
  const lr = await fetch(`${API}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId, password }) });
  const cookies = (lr.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0].split('='));
  await lr.text();
  if (!lr.ok || !cookies.length) throw new Error(`측정 계정 로그인 실패 가입=${sr.status} 로그인=${lr.status}`);

  // 2) Chrome
  const profile = mkdtempSync(join(tmpdir(), 'fps-chrome-'));
  const flags = [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, '--no-first-run', '--no-default-browser-check',
    '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    ...(args.headed === 'true' ? [] : ['--headless=new']), 'about:blank'];
  const proc = spawn(chrome, flags, { stdio: 'ignore' });
  let page;
  try {
    let targets = null;
    for (let k = 0; k < 40 && !targets; k++) { await sleep(250); targets = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => null); }
    const target = targets?.find((t) => t.type === 'page');
    if (!target) throw new Error('Chrome 디버깅 포트에 붙지 못했습니다');
    page = await cdp(target.webSocketDebuggerUrl);
    const pageErrors = [];
    page.on('Runtime.exceptionThrown', (p) => pageErrors.push(String(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text).slice(0, 300)));
    page.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') pageErrors.push(p.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)); });
    page.on('Network.responseReceived', (p) => { if (p.response.status >= 400) pageErrors.push(`HTTP ${p.response.status} ${p.response.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 120)}`); });
    await page.send('Runtime.enable');
    await page.send('Network.enable');
    for (const [name, ...v] of cookies) await page.send('Network.setCookie', { name, value: v.join('='), url: APP + '/', path: '/' });
    await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.enable');
    await page.send('Page.navigate', { url: APP + '/' });

    // 3) 게임이 뜰 때까지 (dev 빌드 window.__game). 첫 화면에서 들어가기 단추가 있으면 누른다
    const evalJs = async (expression) => (await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
    let ready = false;
    const clicks = [];
    const until = Date.now() + Number(args['ready-timeout'] ?? 120) * 1000;
    while (Date.now() < until) {
      ready = await evalJs(`!!(window.__game && window.__game.player && window.__game.renderer)`);
      if (ready && await evalJs(`!!window.__game.state && window.__game.state.mode === 'world'`)) break;
      // 첫 화면은 "Enter 시작": 실제 키 입력으로 누른다
      if (await evalJs(`window.__game?.state?.mode ?? null`) === 'title') {
        for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      }
      // 새 계정은 모습 고르기(make) → 첫 안내가 뜬다. 정해진 순서대로 단추를 하나씩 누른다 (이름 중복 확인 → 다음 → 완성 → 닫기)
      const hit = await evalJs(`(() => {
        const bs = [...document.querySelectorAll('button')].filter((x) => !x.disabled && x.offsetParent);
        const order = [/중복 확인/, /^\s*다음/, /출발/, /섬으로|시작하기|들어가기|입장/, /건너뛰기|Skip|닫기|확인|알겠어요|좋아요/];
        for (const re of order) {
          const b = bs.find((x) => re.test(x.textContent || '') && !(re.source === '중복 확인' && x.dataset.fpsClicked));
          if (b) { if (re.source === '중복 확인') b.dataset.fpsClicked = '1'; const r = b.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; const top = document.elementFromPoint(x, y); return { x, y, text: b.textContent.trim().slice(0, 20), top: top === b || b.contains(top) ? 'self' : (top?.className || top?.tagName || '').toString().slice(0, 40) }; }
        }
        return null;
      })()`);
      // 실제 마우스 입력으로 누른다 (React 단추가 합성 click 을 무시하는 경우가 있어)
      if (hit) clicks.push(`${hit.text}@${hit.top}`);
      if (hit) for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: hit.x, y: hit.y, button: 'left', clickCount: 1 });
      await sleep(2000);
    }
    const mode = await evalJs(`window.__game?.state?.mode ?? null`);
    if (!ready || mode !== 'world') {
      const shot = await page.send('Page.captureScreenshot', { format: 'png' });
      if (OUT) { mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT.replace(/\.json$/, '.fail.png'), Buffer.from(shot.data, 'base64')); }
      const body = await evalJs(`document.body?.innerText?.slice(0, 400) ?? ''`);
      throw new Error(`게임 월드에 들어가지 못했습니다 (ready=${ready} mode=${mode}) 화면글자=${JSON.stringify(body)} 오류=${JSON.stringify(pageErrors.slice(0, 8))} 누른단추=${JSON.stringify(clicks.slice(-6))}`);
    }
    // 4) 같은 자리 · 같은 카메라
    await evalJs(`window.__game.warp(${X}, ${Z}); true`);
    await sleep(SETTLE_S * 1000);
    // 5) 측정
    const raw = await evalJs(`new Promise((resolve) => {
      const deltas = []; let last = performance.now(); let longTasks = 0; const end = last + ${SECONDS * 1000};
      let po = null; try { po = new PerformanceObserver((l) => { longTasks += l.getEntries().length; }); po.observe({ type: 'longtask', buffered: false }); } catch {}
      const step = (t) => { deltas.push(t - last); last = t; if (t < end) requestAnimationFrame(step); else {
        po?.disconnect();
        const g = window.__game; const info = g.renderer.info;
        let gl = null; try { const ctx = g.renderer.getContext(); const ext = ctx.getExtension('WEBGL_debug_renderer_info'); gl = ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER); } catch {}
        const others = g.others?.list?.size ?? g.others?.size ?? null;
        resolve({ deltas, longTasks, jsHeapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
          render: { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures },
          others, gl, dpr: window.devicePixelRatio, viewport: [innerWidth, innerHeight] });
      } };
      requestAnimationFrame((t) => { last = t; requestAnimationFrame(step); });
    })`);
    const shot = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
    const result = {
      label: LABEL, app: APP, seconds: SECONDS, settleS: SETTLE_S, position: { x: X, z: Z }, window: [W, H], headed: args.headed === 'true',
      chrome: chrome.split(/[\\/]/).pop(), ...frameStats(raw.deltas), longTasks: raw.longTasks, jsHeapMB: raw.jsHeapMB, render: raw.render,
      othersVisible: raw.others, webglRenderer: raw.gl, dpr: raw.dpr, viewport: raw.viewport, at: new Date().toISOString(),
    };
    console.log(JSON.stringify(result, null, 2));
    if (OUT) {
      mkdirSync(dirname(OUT), { recursive: true });
      writeFileSync(OUT, JSON.stringify(result, null, 2));
      writeFileSync(OUT.replace(/\.json$/, '.jpg'), Buffer.from(shot.data, 'base64'));
    }
  } finally {
    page?.close();
    proc.kill();
  }
  process.exit(0);
}

/** 아주 작은 CDP 클라이언트 */
async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map(); const listeners = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method) for (const f of listeners.get(m.method) ?? []) f(m.params); if (m.id && wait.has(m.id)) { const { res, rej } = wait.get(m.id); wait.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } };
  return {
    send: (method, params = {}) => new Promise((res, rej) => { const n = ++id; wait.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); }),
    on: (method, f) => listeners.set(method, [...(listeners.get(method) ?? []), f]),
    close: () => { try { ws.close(); } catch { } },
  };
}
