// ============================================================
//  레이싱 리그 6b 브라우저 스모크 — 다이아 보상 F1 을 섬에서 (Chrome DevTools Protocol · 추가 의존성 없음)
//
//  준비: 개발 서버  npx vite --port 5181   (백엔드 없이 손님으로)
//  실행: node scripts/racing-f1-island-browser.mjs [--url http://localhost:5181/] [--headless]
//   1. 섬 입장 → 이번 판 차에 racing-f1 모델(서버와 같은 튜닝 · appearance.realModel f1)을 입힘 → 차체가 F1 GLB 인지
//   2. 차 부르기 → 타기 → W 3초 (+ 잠깐 핸들) → 움직였는지 · 최고 속도 · 물에 빠지지 않았는지
//   3. 다리 칸 위에 세워 W 2초 → 다리 위를 달렸는지
//   4. 그린 차 옆면 그림(가짜 그림)을 레이싱 4틀(카트 · 세단 · 스포츠 · F1)에 입혀 한 프레임 그림 → GL 에러 없음
//   콘솔 에러 · 예외가 하나라도 있으면 실패
// ============================================================
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5181/');
const HEADLESS = args.includes('--headless');
const PORT = 9238;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));

const profile = mkdtempSync(join(tmpdir(), 'racing-f1-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1280,720', '--force-device-scale-factor=1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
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
    } catch { /* 아직 */ }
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
// 운전: 키를 누른 채 ms 동안, 100ms 마다 속도 · 노면을 잰다 (tile 0 = 물, 6 = 다리)
const drive = (codes, ms) => evaluate(`(async () => {
  const c = __game.car, m = __game.world.map, rows = [];
  for (const k of ${JSON.stringify(codes)}) window.dispatchEvent(new KeyboardEvent('keydown', { code: k, key: k, bubbles: true }));
  const x0 = c.pos.x, z0 = c.pos.z;
  for (let t = 0; t < ${ms}; t += 100) {
    await new Promise((r) => setTimeout(r, 100));
    const [tx, tz] = m.t(c.pos.x, c.pos.z);
    rows.push({ v: c.v, tile: m.tile[m.i(tx, tz)], drive: __game.world.canDrive(c.pos.x, c.pos.z, 0.12) });
  }
  for (const k of ${JSON.stringify(codes)}) window.dispatchEvent(new KeyboardEvent('keyup', { code: k, key: k, bubbles: true }));
  return { moved: +Math.hypot(c.pos.x - x0, c.pos.z - z0).toFixed(1), vmax: +Math.max(...rows.map((r) => r.v)).toFixed(2),
    water: rows.filter((r) => r.tile === 0 && !r.drive).length, bridge: rows.filter((r) => r.tile === 6).length, driving: c.driving };
})()`);

let failed = false;
const check = (ok, what, detail) => { out({ check: what, ok, ...detail }); if (!ok) failed = true; };
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 90000, 250);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('레이서', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);

  // 1. racing-f1 모델 (서버 V20261023225247 과 같은 튜닝 · 외형 열쇠)
  const chassis = await evaluate(`(async () => {
    const { BODY_CLASSES, physicsFor } = await import('/src/game/vehicleModels.js');
    const physics = physicsFor(BODY_CLASSES.SPORTS.physics, { speed: 10, accel: 8 });
    const r = await __game.api.applyVehicleModel({ owned: true, modelCode: 'racing-f1', bodyClass: 'SPORTS', grade: { code: 'ELITE' }, physics, appearance: { realModel: 'f1' } });
    const c = __game.car, ch = c.body?.userData?.chassis ?? null;
    let meshes = 0; c.body?.traverse((o) => { if (o.isMesh) meshes++; });
    return { applied: r.applied, realModel: ch?.realModel ?? null, meshes, size: c.tpl.size, maxSpeed: c.tpl.physics.maxSpeed };
  })()`);
  check(chassis.applied && chassis.realModel === 'f1' && chassis.meshes >= 3, 'F1 차체', chassis);

  // 2. 차 부르기 → 타기 → 도로 달리기
  await evaluate('__game.api.callCar()');
  await sleep(500);
  await evaluate('__game.car.enter()');
  const road = await drive(['KeyW'], 3000);
  const turn = await drive(['KeyW', 'KeyA'], 800);
  check(road.driving && road.vmax > 5 && road.water === 0 && turn.water === 0, '도로 주행', { road, turn });

  // 3. 다리: 차가 달릴 수 있는 다리 칸 + 그 방향으로 6칸 앞까지 다리인 자리에 세움
  const spot = await evaluate(`(() => {
    const w = __game.world, m = w.map, c = __game.car;
    for (let x = -700; x < 700; x += 1) for (let z = -700; z < 700; z += 1) {
      const [tx, tz] = m.t(x, z);
      if (!m.inb(tx, tz) || m.tile[m.i(tx, tz)] !== 6 || !w.canDrive(x, z, 0.12)) continue;
      for (const h of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        let ok = c.fits(x, z, h);
        for (let s = 1; ok && s <= 6; s++) { const px = x + Math.sin(h) * s, pz = z + Math.cos(h) * s, [ax, az] = m.t(px, pz); ok = m.inb(ax, az) && m.tile[m.i(ax, az)] === 6 && w.canDrive(px, pz, 0.12); }
        if (ok) { c.place(x, z, h); c.enter(); return { x, z, h }; }
      }
    }
    return null;
  })()`);
  if (spot) {
    const bridge = await drive(['KeyW'], 2000);
    check(bridge.moved > 2 && bridge.bridge > 0 && bridge.water === 0, '다리 주행', { spot, bridge });
  } else check(false, '다리 주행', { reason: '달릴 수 있는 다리 칸을 못 찾음' });

  // 4. 레이싱 리그 4틀 + 그린 차 옆면 그림: 각 틀 차를 만들어 한 프레임 그림 (셰이더 컴파일)
  const looks = await evaluate(`(async () => {
    // 섬 · 레이싱과 같은 three 인스턴스 (vite 가 바꾼 deps 주소를 레이싱 모듈 소스에서 읽음)
    const src = await (await fetch('/src/racing/vehicle/cars/DrawnArt.ts')).text();
    const line = src.split('\\n').find((l) => l.startsWith('import') && l.includes('three.js'));
    const THREE = await import(line.slice(line.indexOf('"') + 1, line.lastIndexOf('"')));
    const { CARS, customCar } = await import('/src/racing/vehicle/cars/index.ts');
    const { loadF1Model } = await import('/src/racing/vehicle/cars/GltfF1Visual.ts');
    const { drawnArtFromSaved } = await import('/src/racing/vehicle/cars/DrawnArt.ts');
    await loadF1Model('/racing/');
    // 가짜 그림 16×8: 아래 반 영역 0(빨강) · 위는 가운데만(지붕) 영역 1(노랑), 나머지는 배경
    const W = 16, H = 8, labels = [], mask = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { labels.push(y < 4 ? 1 : 0); mask.push(y >= 4 || (x > 4 && x < 12) ? 1 : 0); }
    const rle = (a) => { const o = []; for (let i = 0; i < a.length;) { let n = 1; while (a[i + n] === a[i]) n++; o.push(a[i], n); i += n; } return o; };
    const mrle = (a) => { const o = []; let cur = 0, n = 0; for (const v of a) { if (v === cur) n++; else { o.push(n); cur = v; n = 1; } } o.push(n); return o; };
    const art = drawnArtFromSaved({ id: 'smoke', look: { regions: { 0: '#e04040', 1: '#ffd84a' }, pattern: { kind: 'dots', color: '#ffffff', region: 0, scale: 1 } },
      mesh: { aspect: 2, paint: { width: W, height: H, edge: 0, regions: [{ id: 0, color: '#e04040', soft: '#e04040' }, { id: 1, color: '#ffd84a', soft: '#ffd84a' }], labels: rle(labels), mask: mrle(mask) } } });
    if (!art || !art.image) throw new Error('art null');
    const livery = { color: 0xe04040, accent: 0xffd84a, pattern: { kind: 'dots', color: 0xffffff }, art };
    const renderer = __game.renderer, scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, 1.6, 0.1, 100);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2)); cam.position.set(6, 2, 0); cam.lookAt(0, 0.5, 0);
    const gl = renderer.getContext(), res = [];
    for (const body of ['kart', 'gt4', 'gt3', 'f1']) {
      const def = CARS.find((c) => c.spec.body === body);
      const v = customCar(def, null, livery).createVisual();
      scene.add(v.root);
      const target = new THREE.WebGLRenderTarget(320, 200);
      renderer.setRenderTarget(target); renderer.render(scene, cam); renderer.setRenderTarget(null);
      // 그림이 실제로 들어갔는지: 카트 · GT4 · GT3 = 옆면 그림 셰이더 재질 수 · F1 = 리버리에 그림
      let artMats = 0;
      v.root.traverse((o) => { for (const m of [].concat(o.material ?? [])) if (m.customProgramCacheKey?.().includes('-art')) artMats++; });
      res.push({ body, car: def.id, visual: v.constructor.name, art: body === 'f1' ? 'decal' : artMats, glError: gl.getError() });
      scene.remove(v.root); target.dispose();
    }
    return res;
  })()`);
  check(looks.length === 4 && looks.every((l) => l.glError === 0 && (l.body === 'f1' || l.art > 0)), '4틀 그린 외형', { looks });
  await sleep(500);
  check(errors.length === 0, '콘솔 에러 없음', { errors: errors.slice(0, 5) });
} catch (e) {
  failed = true;
  out({ error: e.message, errors: errors.slice(0, 5) });
} finally {
  try { ws?.close(); } catch { /* 닫힘 */ }
  chrome.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 잠김 */ }
}
out({ result: failed ? 'FAIL' : 'OK' });
process.exit(failed ? 1 : 0);
